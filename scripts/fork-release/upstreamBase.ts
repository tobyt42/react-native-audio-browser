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

/** Where the release workflows fetch upstream's tags. Outside `refs/tags`,
 * because semantic-release pushes with `git push --tags`, which would send
 * every upstream tag to the fork, and GitHub refuses the ones that change a
 * workflow file. */
export const UPSTREAM_TAGS_REF = 'refs/upstream-tags'

/** The Upstream Base of `commit`, read from the upstream `v*` tags reachable
 * from it: those under {@link UPSTREAM_TAGS_REF} in CI, or plain tags in a
 * local clone. Throws when none is, because the upstream tags were not
 * fetched. */
export function readUpstreamBase(commit: string, cwd: string): string {
  const tags = execFileSync(
    'git',
    [
      'for-each-ref',
      '--merged',
      commit,
      '--format=%(refname:lstrip=2)',
      'refs/tags/v*',
      `${UPSTREAM_TAGS_REF}/v*`
    ],
    { cwd, encoding: 'utf8' }
  )
    .split('\n')
    .filter(Boolean)
  const base = newestStableTag(tags)
  if (!base) {
    throw new Error(
      `No upstream stable v* tag is reachable from ${commit}. Fetch upstream's tags first: git fetch --no-tags https://github.com/${UPSTREAM_REPO}.git 'refs/tags/v*:${UPSTREAM_TAGS_REF}/v*'`
    )
  }
  return base
}
