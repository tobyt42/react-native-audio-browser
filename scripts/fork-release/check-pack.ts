#!/usr/bin/env node
/**
 * Packs the package the way the publish job does (`npm pack` with lifecycle
 * scripts off, after `yarn build:lib` and `apply-identity.ts`) and fails
 * unless the packed manifest carries the fork's name, repository, bugs and
 * homepage, and the tarball holds the built library.
 *
 * Usage: `node scripts/fork-release/check-pack.ts`
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { forkIdentityProblems } from './forkIdentity.ts'
import { missingPackedFiles } from './packContents.ts'

const destination = mkdtempSync(join(tmpdir(), 'fork-pack-'))
try {
  const [packed] = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--pack-destination', destination], {
      encoding: 'utf8',
      // As the publish step does: `prepack` would run Yarn, which cannot find
      // the renamed package. `lib/` is built before the identity is applied.
      env: { ...process.env, npm_config_ignore_scripts: 'true' },
      stdio: ['ignore', 'pipe', 'inherit']
    })
  ) as { filename: string }[]
  if (!packed) throw new Error('npm pack reported no tarball')
  const tarball = join(destination, packed.filename)
  const manifest = JSON.parse(
    execFileSync('tar', ['-xzOf', tarball, 'package/package.json'], {
      encoding: 'utf8'
    })
  ) as {
    name: string
    version: string
    repository: unknown
    main?: string
    module?: string
    types?: string
  }
  const paths = execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)

  const problems = [
    ...forkIdentityProblems(manifest),
    ...missingPackedFiles(manifest, paths).map(
      (file) => `${file} is not in the tarball: run yarn build:lib first`
    )
  ]
  console.log(
    `${packed.filename}: ${manifest.name}@${manifest.version}, repository ${JSON.stringify(manifest.repository)}, ${paths.length} files`
  )
  if (problems.length > 0) {
    console.error(problems.map((problem) => `  ${problem}`).join('\n'))
    process.exit(1)
  }
  console.log(
    'The packed manifest carries the fork identity, and the tarball holds the built library.'
  )
} finally {
  rmSync(destination, { recursive: true, force: true })
}
