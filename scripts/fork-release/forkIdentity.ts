/**
 * The fork's package identity. `package.json` on `main` keeps upstream's name
 * and links, so upstream merges never conflict on them and the example
 * workspaces keep resolving the package. The publish run applies this
 * identity in the runner only, the same way semantic-release sets the
 * version there. See FORK.md, "Releases".
 *
 * npm provenance checks `repository.url` in the published manifest against
 * the repository that built it, so that field has to name the fork.
 */
export const FORK_REPO = 'tobyt42/react-native-audio-browser'
export const FORK_NAME = '@tobyt/react-native-audio-browser'

const FORK_WEB_URL = `https://github.com/${FORK_REPO}`

const IDENTITY = {
  name: FORK_NAME,
  repository: { type: 'git', url: `git+${FORK_WEB_URL}.git` },
  bugs: `${FORK_WEB_URL}/issues`,
  homepage: `${FORK_WEB_URL}#readme`
}

type Manifest = Record<string, unknown>

/** `manifest` with the fork's name, repository, bugs and homepage. */
export function applyForkIdentity<T extends object>(manifest: T): T {
  return { ...manifest, ...IDENTITY }
}

/** Each identity field of `manifest` that does not name the fork. */
export function forkIdentityProblems(manifest: object): string[] {
  const fields = manifest as Manifest
  const problems: string[] = []
  if (fields.name !== FORK_NAME) {
    problems.push(`name is ${String(fields.name)}, expected ${FORK_NAME}`)
  }
  for (const field of ['repository', 'bugs', 'homepage'] as const) {
    const value = fields[field]
    const url =
      typeof value === 'object' && value !== null
        ? (value as { url?: unknown }).url
        : value
    if (typeof url !== 'string' || !url.includes(FORK_REPO)) {
      problems.push(`${field} is ${String(url)}, expected ${FORK_REPO}`)
    }
  }
  return problems
}
