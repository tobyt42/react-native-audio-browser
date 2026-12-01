/**
 * The Upstream Base: the upstream stable tag most recently merged into fork
 * `main`. See FORK.md.
 */
import { execFileSync } from 'node:child_process'
import { FORK_REPO } from './forkIdentity.ts'

export const UPSTREAM_REPO = 'radio-garden/react-native-audio-browser'

/** An upstream stable tag. Pre-releases (`v1.1.0-next.3`) and the fork's own
 * `tobyt-v*` tags do not match. */
const STABLE = /^v(\d+)\.(\d+)\.(\d+)$/

const versionOf = (tag: string) => STABLE.exec(tag)?.slice(1).map(Number)

/** The newest stable upstream tag among `tags`, by version. */
export function findUpstreamBase(tags: string[]): string | undefined {
  let newest: { tag: string; version: number[] } | undefined
  for (const tag of tags) {
    const version = versionOf(tag)
    if (version && (!newest || compare(version, newest.version) > 0)) {
      newest = { tag, version }
    }
  }
  return newest?.tag
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/** The line the release notes of `forkTag` open with. */
export function upstreamBaseNote(base: string, forkTag: string): string {
  const upstream = `https://github.com/${UPSTREAM_REPO}/releases/tag/${base}`
  const ledger = `https://github.com/${FORK_REPO}/blob/${forkTag}/FORK.md#patch-ledger`
  return `**Upstream Base:** [${base}](${upstream}), plus the Fork Patches in the [Patch Ledger](${ledger}).`
}

/** The Upstream Base of `commit`, read from the `v*` tags reachable from it.
 * Throws when none is, because the upstream tags were not fetched. */
export function readUpstreamBase(commit: string, cwd: string): string {
  const tags = execFileSync(
    'git',
    ['tag', '--merged', commit, '--list', 'v*'],
    { cwd, encoding: 'utf8' }
  )
    .split('\n')
    .filter(Boolean)
  const base = findUpstreamBase(tags)
  if (!base) {
    throw new Error(
      `No upstream stable v* tag is reachable from ${commit}. Fetch upstream's tags first: git fetch --no-tags https://github.com/${UPSTREAM_REPO}.git 'refs/tags/v*:refs/tags/v*'`
    )
  }
  return base
}
