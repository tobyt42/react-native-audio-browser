import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Api } from './runner-recovery.ts'
import {
  gateWindowMs,
  githubApi,
  isCurrent,
  maxAttempts,
  recover,
  recoveryWindowMs,
  retryAt,
  retryJobs,
  waitForTest
} from './runner-recovery.ts'

const failure =
  'The job was not acquired by Runner of type hosted even after multiple attempts'
const run = {
  id: 42,
  path: '.github/workflows/test.yml',
  event: 'push',
  head_branch: 'main',
  head_sha: 'abc',
  status: 'completed',
  conclusion: 'failure',
  run_attempt: 1,
  updated_at: '2026-12-03T19:28:54Z'
}
const ios = {
  id: 7,
  name: 'iOS (swift test)',
  conclusion: 'cancelled',
  steps: null,
  labels: ['macos-26'],
  check_run_url: 'https://api.github.com/repos/owner/repo/check-runs/70'
}
function fixture() {
  let current = { ...run }
  let head = 'abc'
  let time = Date.parse(run.updated_at)
  const requests: { path: string; method?: string; time: number }[] = []
  const api: Api = vi.fn(async (path, method) => {
    requests.push({ path, method, time })
    if (path === 'actions/runs/42') return { ...current }
    if (path === 'commits/main') return { sha: head }
    if (path.startsWith('actions/workflows/test.yml/runs?'))
      return { workflow_runs: [{ ...current }] }
    if (path.startsWith('actions/runs/42/jobs?')) return { jobs: [ios] }
    if (path.startsWith('check-runs/70/annotations?'))
      return [{ message: failure }]
    if (path === 'actions/runs/42/rerun-failed-jobs' && method === 'POST') {
      current = {
        ...current,
        status: 'queued',
        run_attempt: current.run_attempt + 1
      }
      return null
    }
    throw new Error(`Unexpected API request: ${method ?? 'GET'} ${path}`)
  })
  const options = {
    now: () => time,
    wait: async (ms: number) => {
      time += ms
    },
    log: vi.fn()
  }
  return {
    api,
    requests,
    options,
    current: () => current,
    setRun: (patch: Partial<typeof run>) => {
      current = { ...current, ...patch }
    },
    setHead: (sha: string) => {
      head = sha
    }
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('runner-acquisition classification', () => {
  it('recognizes the cancelled, zero-step macOS job from the actual failure', async () => {
    expect(await retryJobs(fixture().api, run)).toEqual([ios])
  })
  it.each([
    { status: 'in_progress' },
    { conclusion: 'success' },
    { run_attempt: maxAttempts }
  ])('does not retry ineligible runs: %j', async (patch) => {
    const { api } = fixture()
    expect(await retryJobs(api, { ...run, ...patch })).toBeUndefined()
    expect(api).not.toHaveBeenCalled()
  })
  it.each(['pull_request', 'workflow_dispatch'])(
    'supports %s runs',
    async (event) => {
      expect(await retryJobs(fixture().api, { ...run, event })).toEqual([ios])
    }
  )
  it.each([
    { steps: [{ conclusion: 'failure' }] },
    { labels: ['ubuntu-latest'] }
  ])('does not retry started jobs or other runners: %j', async (patch) => {
    const api: Api = async () => ({ jobs: [{ ...ios, ...patch }] })
    expect(await retryJobs(api, run)).toBeUndefined()
  })
  it('requires the acquisition error, not a capacity notice or manual cancellation', async () => {
    const api: Api = async (path) =>
      path.startsWith('check-runs/')
        ? [
            {
              message:
                'Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.'
            }
          ]
        : { jobs: [ios] }
    expect(await retryJobs(api, run)).toBeUndefined()
  })
  it('preserves passing jobs and retries multiple unavailable macOS jobs together', async () => {
    const api: Api = async (path) =>
      path.startsWith('check-runs/')
        ? [{ message: failure }]
        : { jobs: [{ ...ios, conclusion: 'success' }, ios, { ...ios, id: 8 }] }
    expect(await retryJobs(api, run)).toHaveLength(2)
  })
  it('does not retry mixed infrastructure and real failures', async () => {
    const api: Api = async (path) =>
      path.startsWith('check-runs/')
        ? [{ message: failure }]
        : { jobs: [ios, { ...ios, steps: [{}] }] }
    expect(await retryJobs(api, run)).toBeUndefined()
  })
  it('paginates annotations', async () => {
    const { api } = fixture()
    const paginated: Api = async (path) =>
      path.startsWith('check-runs/')
        ? path.endsWith('page=1')
          ? Array.from({ length: 100 }, () => ({ message: 'notice' }))
          : [{ message: failure }]
        : api(path)
    expect(await retryJobs(paginated, run)).toEqual([ios])
  })
})

describe('recovery monitor', () => {
  it('backs off and keeps monitoring a rerun until success', async () => {
    const f = fixture()
    const wait = async (ms: number) => {
      await f.options.wait(ms)
      if (f.current().run_attempt === 2)
        f.setRun({ status: 'completed', conclusion: 'success' })
    }
    await recover(f.api, 42, { ...f.options, wait })
    const posts = f.requests.filter((r) => r.method === 'POST')
    expect(posts).toHaveLength(1)
    expect(posts[0]!.path).toBe('actions/runs/42/rerun-failed-jobs')
    expect(posts[0]!.time).toBe(retryAt(run))
  })
  it('retries up to the attempt cap with delays capped at four minutes', async () => {
    const f = fixture()
    const wait = async (ms: number) => {
      await f.options.wait(ms)
      if (f.current().status === 'queued') {
        f.setRun({
          status: 'completed',
          updated_at: new Date(f.options.now()).toISOString()
        })
      }
    }
    await recover(f.api, 42, { ...f.options, wait })
    const posts = f.requests.filter((r) => r.method === 'POST')
    expect(posts).toHaveLength(maxAttempts - 1)
    const gaps = posts.map(
      (post, i) =>
        post.time - (posts[i - 1]?.time ?? Date.parse(run.updated_at))
    )
    expect(gaps.slice(0, 5)).toEqual([
      60_000, 150_000, 270_000, 270_000, 270_000
    ])
    expect(f.current().run_attempt).toBe(maxAttempts)
  })
  it('keeps retrying for the whole window when every attempt waits 15 minutes for a runner', async () => {
    const f = fixture()
    let queuedAt = 0
    const wait = async (ms: number) => {
      await f.options.wait(ms)
      if (f.current().status === 'queued') {
        queuedAt ||= f.options.now()
        if (f.options.now() - queuedAt >= 15 * 60_000) {
          queuedAt = 0
          f.setRun({
            status: 'completed',
            updated_at: new Date(f.options.now()).toISOString()
          })
        }
      }
    }
    await expect(recover(f.api, 42, { ...f.options, wait })).rejects.toThrow(
      'exceeded five hours'
    )
    const posts = f.requests.filter((r) => r.method === 'POST')
    // The six attempts that ran out on 2026-12-04 spanned about two hours.
    expect(posts.length).toBeGreaterThanOrEqual(14)
    expect(f.current().run_attempt).toBeLessThan(maxAttempts)
    // The release gate, which starts ~15 minutes earlier, must still be
    // waiting when the last rerun requested in the window concludes.
    expect(gateWindowMs).toBeGreaterThanOrEqual(
      15 * 60_000 + recoveryWindowMs + 20 * 60_000
    )
  })
  it('does not submit twice while GitHub still reports the old attempt', async () => {
    const f = fixture()
    let posts = 0
    const api: Api = async (path, method) => {
      if (method === 'POST') {
        posts++
        return null
      }
      return f.api(path, method)
    }
    const wait = async (ms: number) => {
      await f.options.wait(ms)
      if (posts && f.options.now() >= retryAt(run) + 90_000) {
        f.setRun({ run_attempt: 2, conclusion: 'success' })
      }
    }
    await recover(api, 42, { ...f.options, wait })
    expect(posts).toBe(1)
  })
  it('stops when the branch advances', async () => {
    const f = fixture()
    f.setHead('new')
    await recover(f.api, 42, f.options)
    expect(f.requests.some((r) => r.method === 'POST')).toBe(false)
  })
  it('checks PR state and head instead of main, including fork PRs', async () => {
    const api: Api = vi.fn(async () => ({
      state: 'open',
      head: { sha: 'abc' }
    }))
    expect(
      await isCurrent(api, {
        ...run,
        event: 'pull_request',
        pull_requests: [{ number: 9 }]
      })
    ).toBe(true)
    expect(api).toHaveBeenCalledWith('pulls/9')
    expect(
      await isCurrent(async () => ({ state: 'closed', head: { sha: 'abc' } }), {
        ...run,
        event: 'pull_request',
        pull_requests: [{ number: 9 }]
      })
    ).toBe(false)
  })
  it('has a hard time limit even if GitHub never picks up the rerun', async () => {
    const f = fixture()
    await expect(recover(f.api, 42, f.options)).rejects.toThrow(
      'exceeded five hours'
    )
  })
  it('finds fork PRs when GitHub omits pull_requests from the run', async () => {
    const api: Api = vi.fn(async (path) =>
      path.startsWith('commits/')
        ? [{ number: 9 }]
        : { state: 'open', head: { sha: 'abc' } }
    )
    expect(
      await isCurrent(api, { ...run, event: 'pull_request', pull_requests: [] })
    ).toBe(true)
    expect(api).toHaveBeenCalledWith('commits/abc/pulls?per_page=100&page=1')
    expect(api).toHaveBeenCalledWith('pulls/9')
  })
  it('stops if the PR has a newer head', async () => {
    expect(
      await isCurrent(async () => ({ state: 'open', head: { sha: 'new' } }), {
        ...run,
        event: 'pull_request',
        pull_requests: [{ number: 9 }]
      })
    ).toBe(false)
  })
  it('checks a manual run against its own branch', async () => {
    const api: Api = vi.fn(async () => ({ sha: 'abc' }))
    expect(
      await isCurrent(api, {
        ...run,
        event: 'workflow_dispatch',
        head_branch: 'feature/ios'
      })
    ).toBe(true)
    expect(api).toHaveBeenCalledWith('commits/feature%2Fios')
  })
  it('rechecks the branch immediately before submitting a retry', async () => {
    const f = fixture()
    let headReads = 0
    const api: Api = async (path, method) => {
      if (path === 'commits/main' && ++headReads === 4) return { sha: 'new' }
      return f.api(path, method)
    }
    await recover(api, 42, f.options)
    expect(f.requests.some((r) => r.method === 'POST')).toBe(false)
  })
})

describe('release gate', () => {
  it('waits through infrastructure failure and a queued rerun, then succeeds', async () => {
    const f = fixture()
    let polls = 0
    const wait = async (ms: number) => {
      await f.options.wait(ms)
      if (++polls === 1) f.setRun({ status: 'queued', run_attempt: 2 })
      else f.setRun({ status: 'completed', conclusion: 'success' })
    }
    await waitForTest(f.api, 'abc', { ...f.options, wait })
    expect(polls).toBe(2)
    expect(f.requests.some((r) => r.method === 'POST')).toBe(false)
  })
  it('fails when retries are exhausted', async () => {
    const f = fixture()
    f.setRun({ run_attempt: maxAttempts })
    await expect(waitForTest(f.api, 'abc', f.options)).rejects.toThrow(
      'refusing to release'
    )
  })
  it('fails immediately on a real test failure', async () => {
    const f = fixture()
    const api: Api = async (path, method) =>
      path.startsWith('actions/runs/42/jobs?')
        ? { jobs: [{ ...ios, steps: [{}] }] }
        : f.api(path, method)
    await expect(waitForTest(api, 'abc', f.options)).rejects.toThrow(
      'refusing to release'
    )
  })
  it('refuses a superseded release', async () => {
    const f = fixture()
    f.setHead('new')
    await expect(waitForTest(f.api, 'abc', f.options)).rejects.toThrow(
      'superseded'
    )
  })
  it('times out if recovery never starts', async () => {
    const f = fixture()
    await expect(waitForTest(f.api, 'abc', f.options)).rejects.toThrow(
      'five hours 45 minutes'
    )
    expect(f.options.now()).toBe(Date.parse(run.updated_at) + gateWindowMs)
  })
})

it('accepts GitHub rerun responses with an empty 201 body', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 201 }))
  )
  expect(
    await githubApi('owner/repo', 'test-token')(
      'actions/runs/42/rerun-failed-jobs',
      'POST'
    )
  ).toBeNull()
})

it('reports API errors without exposing the token or response body', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('sensitive error body', { status: 403 }))
  )
  await expect(
    githubApi('owner/repo', 'test-token')('actions/runs/42')
  ).rejects.toThrow('GitHub GET actions/runs/42: 403')
})

it('subscribes to every workflow using macos-26', () => {
  const directory = new URL('../../.github/workflows/', import.meta.url)
  const recovery = readFileSync(
    new URL('runner-recovery.yml', directory),
    'utf8'
  )
  const subscribed = /workflows: \[([^\]]+)\]/
    .exec(recovery)![1]!
    .split(',')
    .map((name) => name.trim())
  for (const file of readdirSync(directory)) {
    const source = readFileSync(new URL(file, directory), 'utf8')
    if (!/^\s*runs-on: macos-26\s*$/m.test(source)) continue
    const name = /^name: (.+)$/m.exec(source)![1]!
    expect(subscribed).toContain(name)
  }
})
