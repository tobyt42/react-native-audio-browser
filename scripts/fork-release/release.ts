#!/usr/bin/env node
/**
 * Runs semantic-release with the fork's configuration. See FORK.md, "Releases".
 *
 * Usage:
 *   node scripts/fork-release/release.ts            publish (the publish job)
 *   node scripts/fork-release/release.ts --dry-run  report the next version
 *                                                   and notes from the local
 *                                                   clone, publishing nothing
 *
 * Both need upstream's `v*` tags fetched, to name the Upstream Base.
 */
import { execFileSync } from 'node:child_process'
import semanticRelease from 'semantic-release'
import {
  type ForkReleaseMode,
  forkReleaseConfig,
  localRemoteEnv
} from './config.ts'

const dryRun = process.argv.includes('--dry-run')
const cwd = process.cwd()

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

let mode: ForkReleaseMode = { dryRun: false }

if (dryRun) {
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
  if (branch === 'HEAD') {
    console.error(
      'The dry run needs a branch checked out, not a detached HEAD: git checkout -B fork-release-dry-run'
    )
    process.exit(1)
  }
  // Without GITHUB_ACTIONS, semantic-release reads the branch from git rather
  // than from the CI provider, which on a pull request stops before analysing
  // anything. Without a token it leaves the fork's URL as it is, so
  // localRemoteEnv can point it at the clone.
  // Some of semantic-release's git calls ignore the env it is given and
  // inherit this process's, so change this process's.
  for (const name of ['GITHUB_ACTIONS', 'GITHUB_TOKEN', 'GH_TOKEN']) {
    delete process.env[name]
  }
  Object.assign(process.env, localRemoteEnv(cwd))
  mode = { dryRun: true, branch }
}

const result = await semanticRelease(forkReleaseConfig(mode), { cwd })

if (dryRun) {
  console.log(
    result
      ? `Next fork release: ${result.nextRelease.version} (${result.nextRelease.gitTag})`
      : 'No fork release: no releasable commit since the last tobyt-v* tag.'
  )
}
