import { describe, expect, it } from 'vitest'
import { upstreamBaseNote } from './upstreamBase'

describe('upstreamBaseNote', () => {
  it('names the Upstream Base and links the Patch Ledger as released', () => {
    expect(upstreamBaseNote('v1.0.1', 'tobyt-v1.1.0')).toBe(
      '**Upstream Base:** [v1.0.1](https://github.com/radio-garden/react-native-audio-browser/releases/tag/v1.0.1), plus the Fork Patches in the [Patch Ledger](https://github.com/tobyt42/react-native-audio-browser/blob/tobyt-v1.1.0/FORK.md#patch-ledger).'
    )
  })
})
