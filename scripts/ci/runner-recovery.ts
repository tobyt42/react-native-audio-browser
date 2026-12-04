import { setTimeout as sleep } from 'node:timers/promises'

// Each attempt that GitHub cannot place on a runner waits about 15 minutes
// before it is cancelled, so the time window, not this cap, normally ends
// recovery. The cap only guards against a runaway loop; GitHub allows 50
// attempts per run.
export const maxAttempts = 30
const hour = 60 * 60 * 1000
export const recoveryWindowMs = 5 * hour
// The gate starts at the push, about 15 minutes before recovery does, and must
// outlast recovery's final rerun. GitHub-hosted jobs stop at 6 hours.
export const gateWindowMs = 5.75 * hour
const maxRetryDelayMs = 4 * 60_000
const acquisitionError =
  'The job was not acquired by Runner of type hosted even after multiple attempts'

type Run = {
  id: number
  path: string
  event: string
  head_branch: string
  head_sha: string
  status: string
  conclusion: string | null
  run_attempt: number
  updated_at: string
  pull_requests?: { number: number }[]
}
type Job = {
  id: number
  name: string
  conclusion: string | null
  steps?: unknown[] | null
  labels: string[]
  check_run_url: string
}
type Annotation = { message: string }
export type Api = (path: string, method?: string) => Promise<any>
type MonitorOptions = {
  now?: () => number
  wait?: (ms: number) => Promise<void>
  log?: (message: string) => void
}

// No checkout of the failed run, artifacts, or dependencies is needed. The
// privileged recovery workflow executes only code from the default branch.
export function githubApi(repository: string, token: string): Api {
  return async (path, method = 'GET') => {
    const response = await fetch(
      `https://api.github.com/repos/${repository}/${path}`,
      {
        method,
        headers: {
          'Accept': 'application/vnd.github+json',
          'Authorization': `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28'
        },
        signal: AbortSignal.timeout(30_000)
      }
    )
    if (!response.ok)
      throw new Error(`GitHub ${method} ${path}: ${response.status}`)
    const body = await response.text()
    return body ? JSON.parse(body) : null
  }
}

async function pages(api: Api, path: string, key?: string) {
  const items = []
  for (let page = 1; ; page++) {
    const data = await api(
      `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`
    )
    const batch = key ? data[key] : data
    items.push(...batch)
    if (batch.length < 100) return items
  }
}

export async function retryJobs(
  api: Api,
  run: Run
): Promise<Job[] | undefined> {
  if (
    run.status !== 'completed' ||
    !['failure', 'cancelled'].includes(run.conclusion ?? '') ||
    run.run_attempt >= maxAttempts
  )
    return

  const jobs: Job[] = await pages(
    api,
    `actions/runs/${run.id}/jobs?filter=latest`,
    'jobs'
  )
  const unsuccessful = jobs.filter(
    (job) => !['success', 'skipped'].includes(job.conclusion ?? '')
  )
  // Do not retry a run that also contains a genuine test/build failure.
  if (!unsuccessful.length) return
  for (const job of unsuccessful) {
    if (job.steps?.length || !job.labels.includes('macos-26')) return
    const checkId = job.check_run_url.split('/').at(-1)
    const annotations: Annotation[] = await pages(
      api,
      `check-runs/${checkId}/annotations`
    )
    if (
      !annotations.some((annotation) =>
        annotation.message.includes(acquisitionError)
      )
    )
      return
  }
  return unsuccessful
}

export function retryAt(run: Run) {
  return (
    Date.parse(run.updated_at) +
    Math.min(60_000 * 2 ** (run.run_attempt - 1), maxRetryDelayMs)
  )
}

export async function isCurrent(api: Api, run: Run) {
  if (run.event === 'pull_request') {
    // Query the base repository's PR API, including for fork PRs. Never fetch
    // or execute code from the PR in this privileged workflow.
    // GitHub can omit pull_requests on fork runs. Fall back to the PRs
    // associated with the head commit; only an open, matching head qualifies.
    const prs = run.pull_requests?.length
      ? run.pull_requests
      : await pages(api, `commits/${run.head_sha}/pulls`)
    for (const pr of prs) {
      const current = await api(`pulls/${pr.number}`)
      if (current.state === 'open' && current.head.sha === run.head_sha)
        return true
    }
    return false
  }
  const head = await api(`commits/${encodeURIComponent(run.head_branch)}`)
  return head.sha === run.head_sha
}

export async function recover(
  api: Api,
  runId: number,
  { now = Date.now, wait = sleep, log = console.log }: MonitorOptions = {}
) {
  const deadline = now() + recoveryWindowMs
  let submittedAttempt = 0
  while (now() < deadline) {
    const run: Run = await api(`actions/runs/${runId}`)
    if (!(await isCurrent(api, run))) {
      log(`Run ${runId}: superseded or closed; stopping recovery`)
      return
    }
    // A rerun request can return before the updated attempt becomes visible.
    if (run.status === 'completed' && run.run_attempt > submittedAttempt) {
      const jobs = await retryJobs(api, run)
      if (!jobs) {
        log(
          `Run ${runId}: ${run.conclusion}; no runner-acquisition retry available`
        )
        return
      }
      if (now() >= retryAt(run)) {
        // Recheck after inspection to avoid restarting a superseded run or a
        // manual rerun that began while its annotations were being read.
        const current: Run = await api(`actions/runs/${runId}`)
        if (!(await isCurrent(api, run))) return
        if (
          current.status !== 'completed' ||
          current.run_attempt !== run.run_attempt
        )
          continue
        await api(`actions/runs/${runId}/rerun-failed-jobs`, 'POST')
        submittedAttempt = run.run_attempt
        log(
          `Run ${runId}: retry ${run.run_attempt}/${maxAttempts - 1} requested for ${jobs.map((job) => job.name).join(', ')}`
        )
      }
    }
    await wait(30_000)
  }
  throw new Error(`Run ${runId}: runner recovery exceeded five hours`)
}

export async function waitForTest(
  api: Api,
  sha: string,
  { now = Date.now, wait = sleep, log = console.log }: MonitorOptions = {}
) {
  const deadline = now() + gateWindowMs
  while (now() < deadline) {
    const head = await api('commits/main')
    if (head.sha !== sha)
      throw new Error(
        'main has advanced; refusing to release a superseded commit'
      )
    const { workflow_runs: runs } = await api(
      `actions/workflows/test.yml/runs?branch=main&event=push&head_sha=${sha}&per_page=1`
    )
    const run: Run | undefined = runs[0]
    if (run?.status === 'completed') {
      if (run.conclusion === 'success') {
        log('Test succeeded')
        return
      }
      if (!(await retryJobs(api, run))) {
        throw new Error(
          `Test concluded '${run.conclusion}'; refusing to release`
        )
      }
      log(`Test attempt ${run.run_attempt}: waiting for runner recovery`)
    } else {
      log(`Test ${run?.status ?? 'not yet started'}`)
    }
    await wait(30_000)
  }
  throw new Error(
    'Timed out waiting for Test and runner recovery after five hours 45 minutes'
  )
}
