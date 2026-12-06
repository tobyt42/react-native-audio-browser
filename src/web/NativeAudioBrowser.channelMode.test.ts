import { describe, expect, it } from 'vitest'
import type { ChannelMode } from '../features'
import type { Track } from '../types'
import { NativeAudioBrowser } from './NativeAudioBrowser'

class TestBrowser extends NativeAudioBrowser {
  constructor() {
    super()
    // Minimal fakes so queue and transport calls run without setupPlayer/DOM.
    this.element = {
      play: () => Promise.resolve(),
      pause: () => {}
    } as unknown as HTMLMediaElement
    this.player = {
      load: () => Promise.resolve(),
      unload: () => Promise.resolve()
    } as unknown as typeof this.player
  }
}

const track = (n: number): Track => ({
  id: `t${n}`,
  src: `https://example.com/${n}.mp3`,
  title: `T${n}`
})

function makeBrowser(): {
  browser: TestBrowser
  emitted: (ChannelMode | undefined)[]
} {
  const browser = new TestBrowser()
  const emitted: (ChannelMode | undefined)[] = []
  browser.onChannelModeChanged = (event) => emitted.push(event.mode)
  return { browser, emitted }
}

describe('NativeAudioBrowser channel mode', () => {
  it("starts in 'stereo'", () => {
    expect(new TestBrowser().getChannelMode()).toBe('stereo')
  })

  it('reports and emits the mode it is set to', () => {
    const { browser, emitted } = makeBrowser()
    browser.setChannelMode('left')
    expect(browser.getChannelMode()).toBe('left')
    browser.setChannelMode('right')
    browser.setChannelMode('stereo')
    expect(emitted).toEqual(['left', 'right', 'stereo'])
  })

  it('does not emit when the mode does not change', () => {
    const { browser, emitted } = makeBrowser()
    browser.setChannelMode('stereo')
    browser.setChannelMode('left')
    browser.setChannelMode('left')
    expect(emitted).toEqual(['left'])
  })

  it('is stored without setup, as on a browser that never loads audio', () => {
    const browser = new NativeAudioBrowser()
    browser.setChannelMode('right')
    expect(browser.getChannelMode()).toBe('right')
  })

  it('keeps the mode through track, queue, stop and reset', () => {
    const { browser, emitted } = makeBrowser()
    browser.setChannelMode('left')

    browser.setQueue([track(1), track(2)])
    browser.skipToNext()
    browser.setQueue([track(3)])
    browser.stop()
    browser.reset()

    expect(browser.getChannelMode()).toBe('left')
    expect(emitted).toEqual(['left'])
  })
})

describe('NativeAudioBrowser Channel Mix', () => {
  it('stores a fractional Mix and reports no named mode', () => {
    const browser = new NativeAudioBrowser()
    const events: unknown[] = []
    browser.onChannelModeChanged = (event) => events.push(event)
    browser.setChannelMix(0.3)
    expect(browser.getChannelMix()).toBe(0.3)
    expect(browser.getChannelMode()).toBeUndefined()
    expect(events).toEqual([{ mode: undefined, mix: 0.3 }])
  })
})

describe('Channel Mix input and lifetime', () => {
  it.each([
    [0.0009, 0],
    [0.001, 0],
    [0.0011, 0.0011],
    [0.4989, 0.4989],
    [0.499, 0.5],
    [0.501, 0.5],
    [0.5011, 0.5011],
    [0.9991, 1],
    [0.999, 1],
    [-Infinity, 0],
    [Infinity, 1],
    [0.25, 0.25]
  ])('normalizes %s to %s', (input, expected) => {
    const browser = new NativeAudioBrowser()
    browser.setChannelMix(input)
    expect(browser.getChannelMix()).toBe(expected)
  })
  it('rejects NaN without changing or emitting', () => {
    const browser = new NativeAudioBrowser()
    const events: unknown[] = []
    browser.onChannelModeChanged = (event) => events.push(event)
    expect(() => browser.setChannelMix(NaN)).toThrow()
    expect(browser.getChannelMix()).toBe(0.5)
    expect(events).toEqual([])
  })
  it('emits only when the normalized Mix changes, through either setter', () => {
    const browser = new NativeAudioBrowser()
    const events: unknown[] = []
    browser.onChannelModeChanged = (event) => events.push(event)
    browser.setChannelMix(0.3)
    browser.setChannelMix(0.3)
    browser.setChannelMix(0.4)
    browser.setChannelMode('left')
    browser.setChannelMix(-1)
    browser.setChannelMode('stereo')
    browser.setChannelMix(0.5005)
    expect(events).toEqual([
      { mode: undefined, mix: 0.3 },
      { mode: undefined, mix: 0.4 },
      { mode: 'left', mix: 0 },
      { mode: 'stereo', mix: 0.5 }
    ])
  })
  it('keeps a fractional Mix through Track, queue, stop and reset', () => {
    const browser = new TestBrowser()
    browser.setChannelMix(0.3)
    browser.setQueue([track(1), track(2)])
    browser.skipToNext()
    browser.setQueue([track(3)])
    browser.stop()
    browser.reset()
    expect(browser.getChannelMix()).toBe(0.3)
    expect(browser.getChannelMode()).toBeUndefined()
    expect(new NativeAudioBrowser().getChannelMix()).toBe(0.5)
  })
})
