#!/usr/bin/env node
/**
 * Names the newest upstream stable tag that fork `main` has not merged, so
 * the weekly Upstream check workflow can open a "Merge upstream" issue.
 * FORK.md describes the check.
 *
 * Usage: `node scripts/fork-release/upstream-check.ts <upstream-tags> <merged-tags>`.
 * Each argument is a file holding one tag per line, or the output of
 * `git ls-remote --tags`. Prints the tag, or nothing when there is none.
 */
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { newestStableTag } from './stableTags.ts'

/**
 * The newest stable tag in `upstreamTags`, unless `mergedTags` already holds
 * it. An older tag left unmerged behind a newer merged one is not reported:
 * merging the newer one brought its changes in.
 */
export function newestUnmergedTag(
  upstreamTags: readonly string[],
  mergedTags: readonly string[]
): string | undefined {
  const newest = newestStableTag(upstreamTags)
  if (!newest || mergedTags.includes(newest)) return undefined
  return newest
}

/** Tag names from one-per-line text or `git ls-remote --tags` output. */
export function tagNames(text: string): string[] {
  return text
    .split('\n')
    .map((line) =>
      line
        .trim()
        .replace(/^\S+\s+refs\/tags\//, '')
        .replace(/\^\{\}$/, '')
    )
    .filter((tag) => tag !== '')
}

const isMain = () => {
  const entry = process.argv[1]
  return (
    entry !== undefined &&
    realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
  )
}

if (isMain()) {
  const [upstream, merged] = process.argv.slice(2)
  if (!upstream || !merged) {
    console.error(
      'usage: node scripts/fork-release/upstream-check.ts <upstream-tags> <merged-tags>'
    )
    process.exit(2)
  }
  const tag = newestUnmergedTag(
    tagNames(readFileSync(upstream, 'utf8')),
    tagNames(readFileSync(merged, 'utf8'))
  )
  if (tag) console.log(tag)
}
