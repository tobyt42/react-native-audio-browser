/**
 * The Upstream Base: the upstream stable tag most recently merged into fork
 * `main`. See FORK.md.
 */
import { execFileSync } from 'node:child_process'
import { FORK_REPO } from './forkIdentity.ts'
import { newestStableTag } from './stableTags.ts'

export const UPSTREAM_REPO = 'radio-garden/react-native-audio-browser'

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
  const base = newestStableTag(tags)
  if (!base) {
    throw new Error(
      `No upstream stable v* tag is reachable from ${commit}. Fetch upstream's tags first: git fetch --no-tags https://github.com/${UPSTREAM_REPO}.git 'refs/tags/v*:refs/tags/v*'`
    )
  }
  return base
}
