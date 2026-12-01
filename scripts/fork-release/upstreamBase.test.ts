import { describe, expect, it } from 'vitest'
import { findUpstreamBase, upstreamBaseNote } from './upstreamBase'

describe('findUpstreamBase', () => {
  it('finds no Upstream Base when no upstream tag is reachable', () => {
    expect(findUpstreamBase([])).toBeUndefined()
  })

  it('picks the newest stable tag by version, not by name', () => {
    expect(findUpstreamBase(['v1.9.0', 'v1.10.0', 'v0.2.0'])).toBe('v1.10.0')
  })

  it('ignores upstream pre-release tags', () => {
    expect(findUpstreamBase(['v1.0.1', 'v1.1.0-next.3'])).toBe('v1.0.1')
  })

  it("ignores the fork's own release tags", () => {
    expect(findUpstreamBase(['tobyt-v1.1.0', 'v1.0.1'])).toBe('v1.0.1')
    expect(findUpstreamBase(['tobyt-v1.1.0'])).toBeUndefined()
  })
})

describe('upstreamBaseNote', () => {
  it('names the Upstream Base and links the Patch Ledger as released', () => {
    expect(upstreamBaseNote('v1.0.1', 'tobyt-v1.1.0')).toBe(
      '**Upstream Base:** [v1.0.1](https://github.com/radio-garden/react-native-audio-browser/releases/tag/v1.0.1), plus the Fork Patches in the [Patch Ledger](https://github.com/tobyt42/react-native-audio-browser/blob/tobyt-v1.1.0/FORK.md#patch-ledger).'
    )
  })
})
