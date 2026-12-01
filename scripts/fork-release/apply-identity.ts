#!/usr/bin/env node
/**
 * Gives `package.json` in the current directory the fork's name, repository,
 * bugs and homepage. Run in the release runner only, before semantic-release:
 * on `main`, `package.json` stays identical to upstream's. See FORK.md,
 * "Releases".
 *
 * Usage: `node scripts/fork-release/apply-identity.ts`
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { applyForkIdentity } from './forkIdentity.ts'

const path = 'package.json'
const manifest = JSON.parse(readFileSync(path, 'utf8')) as object
writeFileSync(path, `${JSON.stringify(applyForkIdentity(manifest), null, 2)}\n`)
console.log(`Applied the fork identity to ${path}`)
