/** @vitest-environment happy-dom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChannelMode } from '../features'
import type { Track } from '../types'
import { NativeAudioBrowser } from './NativeAudioBrowser'

/**
 * The web `web.audioProcessing` opt-in, through the real `setupPlayer`, a fake
 * Shaka and a fake Web Audio API. happy-dom has no Web Audio, so the fake
 * records the graph and the tests read which source channel reaches each ear.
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

interface Edge {
  to: FakeNode
  output: number
  input: number
}

class FakeNode {
  edges: Edge[] = []
  channelCount = 2
  channelCountMode = 'max'
  channelInterpretation = 'speakers'
  constructor(readonly kind: string) {}
  connect(to: FakeNode, output = 0, input = 0): FakeNode {
    this.edges.push({ to, output, input })
    return to
  }
  disconnect(): void {
    this.edges = []
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = []
  state = 'suspended'
  readonly destination = new FakeNode('destination')
  source?: FakeNode
  sourceElement?: HTMLMediaElement
  resumes = 0
  constructor() {
    FakeAudioContext.instances.push(this)
  }
  createMediaElementSource(element: HTMLMediaElement): FakeNode {
    if (this.source) throw new Error('InvalidStateError')
    this.sourceElement = element
    this.source = new FakeNode('source')
    return this.source
  }
  createGain(): FakeNode {
    return new FakeNode('gain')
  }
  createChannelSplitter(outputs: number): FakeNode {
    expect(outputs).toBe(2)
    return new FakeNode('splitter')
  }
  createChannelMerger(inputs: number): FakeNode {
    expect(inputs).toBe(2)
    return new FakeNode('merger')
  }
  resume(): Promise<void> {
    this.resumes++
    this.state = 'running'
    return Promise.resolve()
  }
}

/** The single path from `from` along output-0 edges until a node of `kind`. */
function follow(from: FakeNode, kind: string): FakeNode[] {
  const path = [from]
  let node = from
  while (node.kind !== kind) {
    expect(node.edges).toHaveLength(1)
    node = node.edges[0]!.to
    path.push(node)
  }
  return path
}

/**
 * Which source channel each ear hears, read from the recorded graph: the
 * source must reach the splitter as two channels, and the merger must feed
 * the destination; the splitter→merger edges then decide the ears.
 */
function ears(ctx: FakeAudioContext): { left: string[]; right: string[] } {
  const toSplitter = follow(ctx.source!, 'splitter')
  const splitter = toSplitter[toSplitter.length - 1]!
  const merger = splitter.edges[0]!.to
  expect(merger.kind).toBe('merger')
  expect(follow(merger, 'destination')).toHaveLength(2)
  const name = ['L', 'R']
  const heard = (input: number) =>
    splitter.edges
      .filter((e) => e.to === merger && e.input === input)
      .map((e) => name[e.output]!)
      .sort()
  return { left: heard(0), right: heard(1) }
}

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
  FakeAudioContext.instances = []
  vi.stubGlobal('AudioContext', FakeAudioContext)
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

  it("plays 'stereo' unchanged", async () => {
    await setup({ audioProcessing: true })

    expect(ears(FakeAudioContext.instances[0]!)).toEqual({
      left: ['L'],
      right: ['R']
    })
  })

  it("plays 'left' and 'right' as centred mono", async () => {
    const { browser } = await setup({ audioProcessing: true })
    const ctx = FakeAudioContext.instances[0]!

    browser.setChannelMode('left')
    expect(ears(ctx)).toEqual({ left: ['L'], right: ['L'] })

    browser.setChannelMode('right')
    expect(ears(ctx)).toEqual({ left: ['R'], right: ['R'] })

    browser.setChannelMode('stereo')
    expect(ears(ctx)).toEqual({ left: ['L'], right: ['R'] })
  })

  it('applies a mode set before setup', async () => {
    const browser = new NativeAudioBrowser()
    browser.setChannelMode('right')
    await browser.setupPlayer({ web: { audioProcessing: true } })

    expect(ears(FakeAudioContext.instances[0]!)).toEqual({
      left: ['R'],
      right: ['R']
    })
  })

  it('up-mixes a mono source to both channels before splitting', async () => {
    await setup({ audioProcessing: true })
    const path = follow(FakeAudioContext.instances[0]!.source!, 'splitter')
    const beforeSplitter = path[path.length - 2]!

    // Speaker up-mixing copies a mono input to both L and R, so 'right'
    // never silences a mono track.
    expect(beforeSplitter).toMatchObject({
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers'
    })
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
