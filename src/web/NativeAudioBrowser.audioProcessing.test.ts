/** @vitest-environment happy-dom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChannelMode } from '../features'
import type { Track } from '../types'
import {
  FakeAudioContext,
  installFakeAudioContext,
  reachingDestination
} from '../test-utils/fakeAudioContext'
import { NativeAudioBrowser } from './NativeAudioBrowser'

/**
 * The web `audioProcessing` opt-in, through the real `setupPlayer`, a fake
 * Shaka and a fake `AudioContext`. What each Channel Mode plays is in
 * `TrackPlayer/Player.channelMode.test.ts`.
 */

let supported = true
let attachmentFails = false
let destroyedPlayers = 0

const loads: { uri: string; crossOrigin: string | null }[] = []

class FakeShakaPlayer {
  private element?: HTMLMediaElement
  static isBrowserSupported(): boolean {
    return supported
  }
  attach(element: HTMLMediaElement): Promise<void> {
    this.element = element
    if (attachmentFails) return Promise.reject(new Error('Attachment failed'))
    return Promise.resolve()
  }
  destroy(): Promise<void> {
    destroyedPlayers += 1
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

async function setup(options?: {
  audioProcessing?: boolean
}): Promise<{ browser: NativeAudioBrowser; element: HTMLMediaElement }> {
  const browser = new NativeAudioBrowser()
  await browser.setupPlayer(options ?? {})
  const element = (browser as unknown as { element: HTMLMediaElement }).element
  // happy-dom's play() never settles; the player only needs a promise.
  element.play = () => Promise.resolve()
  return { browser, element }
}

beforeEach(() => {
  ;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false
  supported = true
  attachmentFails = false
  destroyedPlayers = 0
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
    const emitted: (ChannelMode | undefined)[] = []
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
    await browser.setupPlayer({ audioProcessing: false })

    expect(FakeAudioContext.instances).toHaveLength(1)
    expect(element.crossOrigin).toBe('anonymous')
  })
})

describe('web processing lifetime and selected mode', () => {
  it.each([undefined, false])(
    'retains disabled setup %s despite later opt-in and selected modes',
    async (audioProcessing) => {
      const browser = new NativeAudioBrowser()
      const emitted: (ChannelMode | undefined)[] = []
      browser.onChannelModeChanged = ({ mode }) => emitted.push(mode)
      browser.setChannelMode('right')
      await browser.setupPlayer({ audioProcessing })
      await browser.setupPlayer({ audioProcessing: true })
      browser.setChannelMode('left')
      browser.setChannelMode('left')
      browser.load(track(1))
      await tick()
      browser.reset()
      browser.load(track(2))
      await tick()

      expect(browser.getChannelMode()).toBe('left')
      expect(emitted).toEqual(['right', 'left'])
      expect(FakeAudioContext.instances).toHaveLength(0)
      expect(loads.map(({ crossOrigin }) => crossOrigin)).toEqual([null, null])
      browser.dispose()
      expect(FakeAudioContext.instances).toHaveLength(0)
    }
  )

  it('retains enabled processing and selection through reset and omission on setup', async () => {
    const { browser } = await setup({ audioProcessing: true })
    const context = FakeAudioContext.instances[0]!
    browser.setChannelMode('right')
    browser.load(track(1))
    await tick()
    browser.reset()
    await browser.setupPlayer({})
    browser.load(track(2))
    await tick()

    expect(browser.getChannelMode()).toBe('right')
    expect(FakeAudioContext.instances).toEqual([context])
    expect(reachingDestination(context)).toEqual([[['R'], ['R']]])
    expect(loads.map(({ crossOrigin }) => crossOrigin)).toEqual([
      'anonymous',
      'anonymous'
    ])
    browser.dispose()
    expect(context.state).toBe('closed')
  })

  it.each([false, true])(
    'allows a fresh instance to choose the opposite of %s',
    async (initial) => {
      const first = await setup({ audioProcessing: initial })
      first.browser.dispose()
      const second = await setup({ audioProcessing: !initial })

      expect(second.element.crossOrigin).toBe(initial ? null : 'anonymous')
      expect(FakeAudioContext.instances).toHaveLength(1)
      expect(FakeAudioContext.instances[0]!.state).toBe(
        initial ? 'closed' : 'suspended'
      )
      second.browser.dispose()
    }
  )
})

describe('web processing setup and switching', () => {
  it.each([false, true])(
    'releases a failed enabled setup before a successful %s retry',
    async (audioProcessing) => {
      const browser = new NativeAudioBrowser()
      browser.setChannelMode('left')
      attachmentFails = true
      await expect(
        browser.setupPlayer({ audioProcessing: true })
      ).rejects.toThrow('Attachment failed')
      const failedContext = FakeAudioContext.instances[0]!
      expect(failedContext.state).toBe('closed')
      expect(document.querySelectorAll('audio')).toHaveLength(0)
      expect(destroyedPlayers).toBe(1)

      attachmentFails = false
      await browser.setupPlayer({ audioProcessing })
      browser.load(track(1))
      await tick()
      expect(browser.getChannelMode()).toBe('left')
      expect(document.querySelectorAll('audio')).toHaveLength(1)
      expect(loads).toEqual([
        {
          uri: 'https://cdn.example.com/1.mp3',
          crossOrigin: audioProcessing ? 'anonymous' : null
        }
      ])
      expect(
        FakeAudioContext.instances.filter(({ state }) => state !== 'closed')
      ).toHaveLength(audioProcessing ? 1 : 0)
      browser.dispose()
    }
  )

  it('does not fix availability when setup fails before initialization', async () => {
    const browser = new NativeAudioBrowser()
    supported = false
    await expect(
      browser.setupPlayer({ audioProcessing: false })
    ).rejects.toThrow('Browser not supported')
    supported = true
    browser.setChannelMode('left')
    await browser.setupPlayer({ audioProcessing: true })

    expect(reachingDestination(FakeAudioContext.instances[0]!)).toEqual([
      [['L'], ['L']]
    ])
    browser.dispose()
  })

  it.each([false, true])(
    'changes selection without seeking or reloading when processing is %s',
    async (audioProcessing) => {
      const { browser, element } = await setup({ audioProcessing })
      browser.load(track(1))
      await tick()
      element.currentTime = 12
      const seeks = vi.spyOn(element, 'currentTime', 'set')
      const emitted: (ChannelMode | undefined)[] = []
      browser.onChannelModeChanged = ({ mode }) => emitted.push(mode)

      browser.setChannelMode('left')
      browser.setChannelMode('right')
      browser.setChannelMode('stereo')
      browser.setChannelMode('stereo')
      await tick()

      expect(seeks).not.toHaveBeenCalled()
      expect(loads).toHaveLength(1)
      expect(document.getElementById('react-native-audio-browser')).toBe(
        element
      )
      expect(FakeAudioContext.instances).toHaveLength(audioProcessing ? 1 : 0)
      expect(emitted).toEqual(['left', 'right', 'stereo'])
      browser.dispose()
    }
  )
})
