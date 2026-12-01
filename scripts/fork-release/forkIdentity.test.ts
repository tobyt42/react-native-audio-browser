import { describe, expect, it } from 'vitest'
import { applyForkIdentity, forkIdentityProblems } from './forkIdentity'

const upstream = {
  name: 'react-native-audio-browser',
  version: '1.0.1',
  repository: 'https://github.com/radio-garden/react-native-audio-browser.git',
  bugs: 'https://github.com/radio-garden/react-native-audio-browser/issues',
  homepage: 'https://audiobrowser.dev',
  main: 'lib/index.js',
  publishConfig: { access: 'public' }
}

describe('applyForkIdentity', () => {
  it("gives the manifest the fork's name and links", () => {
    expect(applyForkIdentity(upstream)).toEqual({
      name: '@tobyt/react-native-audio-browser',
      version: '1.0.1',
      repository: {
        type: 'git',
        url: 'git+https://github.com/tobyt42/react-native-audio-browser.git'
      },
      bugs: 'https://github.com/tobyt42/react-native-audio-browser/issues',
      homepage: 'https://github.com/tobyt42/react-native-audio-browser#readme',
      main: 'lib/index.js',
      publishConfig: { access: 'public' }
    })
  })

  it('keeps the order of the keys, so the diff in the runner stays small', () => {
    expect(Object.keys(applyForkIdentity(upstream))).toEqual(
      Object.keys(upstream)
    )
  })
})

describe('forkIdentityProblems', () => {
  it('passes a manifest with the fork identity', () => {
    expect(forkIdentityProblems(applyForkIdentity(upstream))).toEqual([])
  })

  it("names each field still carrying upstream's identity", () => {
    expect(forkIdentityProblems(upstream)).toEqual([
      'name is react-native-audio-browser, expected @tobyt/react-native-audio-browser',
      'repository is https://github.com/radio-garden/react-native-audio-browser.git, expected tobyt42/react-native-audio-browser',
      'bugs is https://github.com/radio-garden/react-native-audio-browser/issues, expected tobyt42/react-native-audio-browser',
      'homepage is https://audiobrowser.dev, expected tobyt42/react-native-audio-browser'
    ])
  })
})
