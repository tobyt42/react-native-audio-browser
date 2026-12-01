/**
 * Upstream's stable `v*` tags, shared by the Upstream Base (release notes) and
 * the Upstream check. See FORK.md.
 */

/** An upstream stable tag. Pre-releases (`v1.1.0-next.3`) and the fork's own
 * `tobyt-v*` tags do not match. */
const STABLE = /^v(\d+)\.(\d+)\.(\d+)$/

const versionOf = (tag: string) => STABLE.exec(tag)?.slice(1).map(Number)

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/** The newest stable tag among `tags`, by version. */
export function newestStableTag(tags: readonly string[]): string | undefined {
  let newest: { tag: string; version: number[] } | undefined
  for (const tag of tags) {
    const version = versionOf(tag)
    if (version && (!newest || compare(version, newest.version) > 0)) {
      newest = { tag, version }
    }
  }
  return newest?.tag
}
