#!/usr/bin/env node
/**
 * Packs the package the way the publish job does (`npm pack`, after
 * `apply-identity.ts`) and fails unless the packed manifest carries the fork's
 * name, repository, bugs and homepage.
 *
 * Usage: `node scripts/fork-release/check-pack.ts`
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { forkIdentityProblems } from './forkIdentity.ts'

const destination = mkdtempSync(join(tmpdir(), 'fork-pack-'))
try {
  const [packed] = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--pack-destination', destination], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit']
    })
  ) as { filename: string }[]
  if (!packed) throw new Error('npm pack reported no tarball')
  const manifest = JSON.parse(
    execFileSync(
      'tar',
      ['-xzOf', join(destination, packed.filename), 'package/package.json'],
      { encoding: 'utf8' }
    )
  ) as { name: string; version: string; repository: unknown }

  const problems = forkIdentityProblems(manifest)
  console.log(
    `${packed.filename}: ${manifest.name}@${manifest.version}, repository ${JSON.stringify(manifest.repository)}`
  )
  if (problems.length > 0) {
    console.error(problems.map((problem) => `  ${problem}`).join('\n'))
    process.exit(1)
  }
  console.log('The packed manifest carries the fork identity.')
} finally {
  rmSync(destination, { recursive: true, force: true })
}
