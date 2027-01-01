/** @vitest-environment happy-dom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ears,
  FakeAudioContext,
  installFakeAudioContext,
  onlyAudioContext,
  reachingDestination
} from '../../test-utils/fakeAudioContext'
import { LifecycleHarness, trackA } from '../__tests__/lifecycleHarness'
import { NativeAudioBrowser } from '../NativeAudioBrowser'

/**
 * The web Channel Mode, through the real `setupPlayer` with
 * `audioProcessing`, a fake Shaka and a fake `AudioContext` that records
 * the audio graph. The tests read which source channels reach the
 * destination, one entry per connected stage.
 */

async function setup(): Promise<NativeAudioBrowser> {
  const browser = new NativeAudioBrowser()
  await browser.setupPlayer({ audioProcessing: true })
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
    await browser.setupPlayer({ audioProcessing: true })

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

describe('web Channel Mode AudioContext', () => {
  async function harness(): Promise<LifecycleHarness> {
    const h = new LifecycleHarness()
    await h.setup({ audioProcessing: true })
    return h
  }

  it('runs after an async setQueue with playWhenReady, without play()', async () => {
    const h = await harness()
    const ctx = onlyAudioContext()

    h.browser.setQueue([trackA], 0)
    h.browser.setPlayWhenReady(true)
    await h.flush()
    await h.completeLoad()

    expect(h.browser.getPlayback().state).toBe('playing')
    expect(ctx.state).toBe('running')
    expect(reachingDestination(ctx)).toEqual([[['L'], ['R']]])
  })

  it('runs after an async load with playWhenReady, without play()', async () => {
    const h = await harness()
    const ctx = onlyAudioContext()

    h.browser.setPlayWhenReady(true)
    h.browser.load(trackA)
    await h.flush()
    await h.completeLoad()

    expect(h.browser.getPlayback().state).toBe('playing')
    expect(ctx.state).toBe('running')
    expect(reachingDestination(ctx)).toEqual([[['L'], ['R']]])
  })

  it('closes on dispose(), and a new Player after it plays', async () => {
    const first = await harness()
    const firstCtx = onlyAudioContext()

    first.browser.dispose()
    expect(firstCtx.state).toBe('closed')

    const second = await harness()
    const [, secondCtx] = FakeAudioContext.instances
    second.browser.load(trackA)
    second.browser.play()
    await second.flush()
    await second.completeLoad()

    expect(second.browser.getPlayback().state).toBe('playing')
    expect(secondCtx!.state).toBe('running')
    expect(reachingDestination(secondCtx!)).toEqual([[['L'], ['R']]])
  })
})

describe('web Channel Mix', () => {
  it('plays a fractional Mix through four gains and ramps later changes', async () => {
    const browser = new NativeAudioBrowser()
    browser.setChannelMix(0.3)
    await browser.setupPlayer({ audioProcessing: true })
    const ctx = onlyAudioContext()
    const gains = ctx.nodes.filter(
      (n) => n.kind === 'gain' && n.edges.some((e) => e.to.kind === 'merger')
    )
    expect(gains.map((n) => n.gain.value)).toEqual([0.7, 0.3, 0.7, 0.3])
    expect(ears(ctx, 6)).toEqual({ left: ['L', 'R'], right: ['L', 'R'] })
    browser.setChannelMix(0.8)
    expect(gains.map((n) => n.gain.targets.at(-1))).toEqual([
      { value: expect.closeTo(0.2), time: 0, constant: 0.01 },
      { value: 0.8, time: 0, constant: 0.01 },
      { value: expect.closeTo(0.2), time: 0, constant: 0.01 },
      { value: 0.8, time: 0, constant: 0.01 }
    ])
    expect(ears(ctx, 1)).toEqual({ left: ['M'], right: ['M'] })
    browser.setChannelMix(0.5)
    expect(reachingDestination(ctx, 6)).toEqual([sixChannels])
  })
})
