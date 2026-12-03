/** @vitest-environment happy-dom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChannelMode } from '../features'
import type { Track } from '../types'
import {
  FakeAudioContext,
  installFakeAudioContext
} from '../test-utils/fakeAudioContext'
import { NativeAudioBrowser } from './NativeAudioBrowser'

/**
 * The web `web.audioProcessing` opt-in, through the real `setupPlayer`, a fake
 * Shaka and a fake `AudioContext`. What each Channel Mode plays is in
 * `TrackPlayer/Player.channelMode.test.ts`.
 */

const loads: { uri: string; crossOrigin: string | null }[] = []

class FakeShakaPlayer {
  private element?: HTMLMediaElement
  static isBrowserSupported(): boolean {
    return true
  }
  attach(element: HTMLMediaElement): Promise<void> {
    this.element = element
    return Promise.resolve()
  }
  getNetworkingEngine(): { registerRequestFilter: () => void } {
    return { registerRequestFilter: () => {} }
  }
  addEventListener(): void {}
  load(uri: string): Promise<void> {
    loads.push({ uri, crossOrigin: this.element?.crossOrigin ?? null })
    return Promise.resolve()
  }
  unload(): Promise<void> {
    return Promise.resolve()
  }
  retryStreaming(): void {}
}

vi.mock('shaka-player/dist/shaka-player.compiled', () => ({
  default: {
    polyfill: { installAll: () => {} },
    Player: FakeShakaPlayer
  }
}))

const track = (n: number): Track => ({
  id: `t${n}`,
  src: `https://cdn.example.com/${n}.mp3`,
  title: `T${n}`
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

async function setup(web?: {
  audioProcessing?: boolean
}): Promise<{ browser: NativeAudioBrowser; element: HTMLMediaElement }> {
  const browser = new NativeAudioBrowser()
  await browser.setupPlayer(web ? { web } : {})
  const element = (browser as unknown as { element: HTMLMediaElement }).element
  // happy-dom's play() never settles; the player only needs a promise.
  element.play = () => Promise.resolve()
  return { browser, element }
}

beforeEach(() => {
  ;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false
  loads.length = 0
  installFakeAudioContext()
  document.body.innerHTML = ''
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('web audioProcessing off (the default)', () => {
  it('builds no audio graph and requests no CORS', async () => {
    const { browser } = await setup()
    browser.load(track(1))
    await tick()
    browser.play()

    expect(FakeAudioContext.instances).toHaveLength(0)
    expect(loads).toEqual([
      { uri: 'https://cdn.example.com/1.mp3', crossOrigin: null }
    ])
  })

  it('treats an explicit false like the default', async () => {
    const { element } = await setup({ audioProcessing: false })

    expect(FakeAudioContext.instances).toHaveLength(0)
    expect(element.crossOrigin).toBeNull()
  })

  it('still stores, reports and emits the mode', async () => {
    const { browser } = await setup()
    const emitted: ChannelMode[] = []
    browser.onChannelModeChanged = ({ mode }) => emitted.push(mode)

    browser.setChannelMode('left')

    expect(browser.getChannelMode()).toBe('left')
    expect(emitted).toEqual(['left'])
  })
})

describe('web audioProcessing on', () => {
  it('requests CORS before the first load', async () => {
    const { browser } = await setup({ audioProcessing: true })
    browser.load(track(1))
    await tick()

    expect(loads).toEqual([
      { uri: 'https://cdn.example.com/1.mp3', crossOrigin: 'anonymous' }
    ])
  })

  it("routes the player's own element through one audio graph", async () => {
    const { element } = await setup({ audioProcessing: true })

    expect(FakeAudioContext.instances).toHaveLength(1)
    expect(FakeAudioContext.instances[0]!.sourceElement).toBe(element)
  })

  it('resumes the audio context on play', async () => {
    const { browser } = await setup({ audioProcessing: true })
    const ctx = FakeAudioContext.instances[0]!
    browser.load(track(1))
    await tick()

    browser.play()

    expect(ctx.resumes).toBeGreaterThan(0)
    expect(ctx.state).toBe('running')
  })

  it('keeps the first setup on a re-setup', async () => {
    const { browser, element } = await setup({ audioProcessing: true })
    await browser.setupPlayer({ web: { audioProcessing: false } })

    expect(FakeAudioContext.instances).toHaveLength(1)
    expect(element.crossOrigin).toBe('anonymous')
  })
})
