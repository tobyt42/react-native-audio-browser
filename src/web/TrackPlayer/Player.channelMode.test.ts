/** @vitest-environment happy-dom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ears,
  installFakeAudioContext,
  onlyAudioContext,
  reachingDestination
} from '../../test-utils/fakeAudioContext'
import '../__tests__/lifecycleHarness'
import { NativeAudioBrowser } from '../NativeAudioBrowser'

/**
 * The web Channel Mode, through the real `setupPlayer` with
 * `web.audioProcessing`, a fake Shaka and a fake `AudioContext` that records
 * the audio graph. The tests read which source channels reach the
 * destination, one entry per connected stage.
 */

async function setup(): Promise<NativeAudioBrowser> {
  const browser = new NativeAudioBrowser()
  await browser.setupPlayer({ web: { audioProcessing: true } })
  return browser
}

const sixChannels = [['L'], ['R'], ['C'], ['LFE'], ['SL'], ['SR']]

beforeEach(() => {
  ;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false
  installFakeAudioContext()
  document.body.innerHTML = ''
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('web Channel Mode', () => {
  it("plays a stereo source unchanged in 'stereo'", async () => {
    await setup()

    expect(reachingDestination(onlyAudioContext())).toEqual([[['L'], ['R']]])
  })

  it("plays every channel of a 6-channel source in 'stereo'", async () => {
    await setup()

    expect(reachingDestination(onlyAudioContext(), 6)).toEqual([sixChannels])
  })

  it("plays one channel of a 6-channel source centred in 'left' and 'right'", async () => {
    const browser = await setup()
    const ctx = onlyAudioContext()

    browser.setChannelMode('left')
    expect(reachingDestination(ctx, 6)).toEqual([[['L'], ['L']]])

    browser.setChannelMode('right')
    expect(reachingDestination(ctx, 6)).toEqual([[['R'], ['R']]])
  })

  it("leaves no stale stage connected from 'left' to 'stereo' to 'right'", async () => {
    const browser = await setup()
    const ctx = onlyAudioContext()

    browser.setChannelMode('left')
    expect(reachingDestination(ctx, 6)).toEqual([[['L'], ['L']]])

    browser.setChannelMode('stereo')
    expect(reachingDestination(ctx, 6)).toEqual([sixChannels])

    browser.setChannelMode('right')
    expect(reachingDestination(ctx, 6)).toEqual([[['R'], ['R']]])
  })

  it('applies a mode set before setup', async () => {
    const browser = new NativeAudioBrowser()
    browser.setChannelMode('right')
    await browser.setupPlayer({ web: { audioProcessing: true } })

    expect(reachingDestination(onlyAudioContext())).toEqual([[['R'], ['R']]])
  })

  it('plays a mono source in both ears in every mode', async () => {
    const browser = await setup()
    const ctx = onlyAudioContext()

    for (const mode of ['stereo', 'left', 'right'] as const) {
      browser.setChannelMode(mode)
      expect(ears(ctx, 1)).toEqual({ left: ['M'], right: ['M'] })
    }
  })

  it("plays a 4-channel source's front channel centred in 'left' and 'right'", async () => {
    const browser = await setup()
    const ctx = onlyAudioContext()

    browser.setChannelMode('left')
    expect(ears(ctx, 4)).toEqual({ left: ['L'], right: ['L'] })
    browser.setChannelMode('right')
    expect(ears(ctx, 4)).toEqual({ left: ['R'], right: ['R'] })
  })
})
