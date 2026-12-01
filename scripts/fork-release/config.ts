/**
 * The fork's semantic-release configuration. Upstream's `release.config.cjs`
 * stays unedited, and semantic-release always loads it, so `release.ts` passes
 * every option below through the API, where they override the file. Upstream's
 * file sets only `branches` and `plugins`, and both are set here.
 *
 * No `@semantic-release/git` or `@semantic-release/changelog`: a release makes
 * no commit to `main`, so it needs no bypass token and leaves no version or
 * changelog lines to conflict with upstream merges. The notes live on GitHub
 * Releases.
 */
import type { Options, PluginSpec } from 'semantic-release'
import { FORK_REPO } from './forkIdentity.ts'
import { readUpstreamBase, upstreamBaseNote } from './upstreamBase.ts'

/** Upstream's type-to-release rules, copied from its `release.config.cjs`. */
const RULES = [
  { type: 'feat', release: 'minor', title: 'Features' },
  { type: 'fix', release: 'patch', title: 'Bug Fixes' },
  { type: 'perf', release: 'patch', title: 'Performance Improvements' },
  { type: 'refactor', release: 'patch', title: 'Code Refactors' },
  { type: 'docs', release: 'patch', title: 'Documentation' },
  { type: 'chore', release: 'patch', title: 'Other changes' }
] as const

const SECTION_ORDER: Record<string, number> = Object.fromEntries(
  RULES.map((rule, index) => [rule.title, index])
)

export const TAG_FORMAT = 'tobyt-v${version}'

type NotesContext = {
  cwd?: string
  nextRelease: { gitHead?: string; gitTag: string }
}

/** Opens the release notes with the Upstream Base of the release commit. */
const upstreamBasePlugin = {
  generateNotes(_config: unknown, context: NotesContext) {
    const base = readUpstreamBase(
      context.nextRelease.gitHead ?? 'HEAD',
      context.cwd ?? process.cwd()
    )
    return upstreamBaseNote(base, context.nextRelease.gitTag)
  }
}

const FORK_GIT_URL = `https://github.com/${FORK_REPO}.git`

export type ForkReleaseMode =
  | { dryRun: false }
  /** Checks the config against the local clone: `branch` stands in for
   * `main`, and nothing is pushed or published. */
  | { dryRun: true; branch: string }

export function forkReleaseConfig(mode: ForkReleaseMode): Options {
  const plugins: PluginSpec[] = [
    // Inline plugins are an API-only form the published types leave out.
    [upstreamBasePlugin as unknown as string, {}],
    [
      '@semantic-release/commit-analyzer',
      {
        preset: 'conventionalcommits',
        releaseRules: [
          { breaking: true, release: 'major' },
          { revert: true, release: 'patch' },
          ...RULES.map(({ type, release }) => ({ type, release }))
        ]
      }
    ],
    [
      '@semantic-release/release-notes-generator',
      {
        preset: 'conventionalcommits',
        presetConfig: {
          types: RULES.map(({ type, title }) => ({ type, section: title }))
        },
        writerOpts: {
          commitGroupsSort: (a: { title: string }, z: { title: string }) =>
            (SECTION_ORDER[a.title] ?? 0) - (SECTION_ORDER[z.title] ?? 0)
        }
      }
    ],
    '@semantic-release/npm',
    [
      '@semantic-release/github',
      {
        // The associated-PR lookup behind these crashed upstream on a long
        // range, failing a run whose release was already out. A merge of an
        // upstream tag brings a long range.
        successCommentCondition: false,
        releasedLabels: false,
        // No failure issue: the red run says it, and the job then needs no
        // issues permission.
        failCommentCondition: false,
        // GitHub refuses a release body over 125,000 characters.
        releaseBodyTemplate: `<%= nextRelease.notes.length <= 125000 ? nextRelease.notes : "The notes are too long for a GitHub release: see https://github.com/${FORK_REPO}/compare/" + (lastRelease.gitTag || "") + "..." + nextRelease.gitTag + "." %>`
      }
    ]
  ]

  return {
    branches: [mode.dryRun ? mode.branch : 'main'],
    tagFormat: TAG_FORMAT,
    repositoryUrl: FORK_GIT_URL,
    plugins,
    ...(mode.dryRun && {
      // npm and GitHub verify their credentials here, which a pull request
      // or a laptop does not hold. Analysis and notes, the parts under test,
      // still run.
      verifyConditions: [],
      dryRun: true,
      ci: false
    })
  }
}

/** Git config, as environment, that sends the dry run's fetch and push check
 * for the fork to the local clone instead. No credential is needed, and the
 * local tags (the seed tag, upstream's `v*`) are what the run sees. */
export function localRemoteEnv(cwd: string): Record<string, string> {
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${cwd}.insteadOf`,
    GIT_CONFIG_VALUE_0: FORK_GIT_URL
  }
}
