import { describe, expect, it } from 'vitest'
import { missingPackedFiles } from './packContents'

const manifest = {
  main: './lib/commonjs/index.js',
  module: './lib/module/index.js',
  types: './lib/typescript/src/index.d.ts'
}

const built = [
  'package/package.json',
  'package/lib/commonjs/index.js',
  'package/lib/module/index.js',
  'package/lib/typescript/src/index.d.ts',
  'package/lib/typescript/package.json',
  'package/src/index.ts'
]

describe('missingPackedFiles', () => {
  it('finds nothing missing in a tarball with the built library', () => {
    expect(missingPackedFiles(manifest, built)).toEqual([])
  })

  it('names each entry point a tarball packed without lib/ lacks', () => {
    expect(
      missingPackedFiles(manifest, [
        'package/package.json',
        'package/src/index.ts'
      ])
    ).toEqual([
      'lib/commonjs/index.js',
      'lib/module/index.js',
      'lib/typescript/src/index.d.ts',
      'lib/typescript/package.json'
    ])
  })
})
