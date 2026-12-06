/**
 * A fake Web Audio `AudioContext` for web Player tests. happy-dom has no Web
 * Audio, so this records the audio graph the Player builds and works out its
 * channel mixing as the Web Audio spec defines it. Tests then read which
 * source channels reach the destination, and how the context was driven
 * (`state`, `resumes`).
 *
 * Install it with `installFakeAudioContext()` in `beforeEach`, and undo it
 * with `vi.unstubAllGlobals()` in `afterEach`.
 *
 * @internal — never imported by production code, only by tests.
 */

import { vi } from 'vitest'

interface Edge {
  to: FakeAudioNode
  output: number
  input: number
}

/**
 * One channel of a signal: the source channels summed into it. Gains are
 * left out; only which source channel reaches which ear matters here.
 */
export type Channel = string[]

/** A signal: its channels, in order. */
export type Signal = Channel[]

/** The source channel names for each source width a test can use. */
const sourceChannelNames: Record<number, string[]> = {
  1: ['M'],
  2: ['L', 'R'],
  4: ['L', 'R', 'SL', 'SR'],
  6: ['L', 'R', 'C', 'LFE', 'SL', 'SR']
}

const sum = (...channels: Channel[]): Channel =>
  [...new Set(channels.flat())].sort()

/**
 * The Web Audio spec's channel up-mixing and down-mixing of `input` to
 * `count` channels. Only the speaker layouts a Player graph can meet are
 * modelled; any other throws, so an unexpected mix fails the test.
 */
function mix(input: Signal, count: number, interpretation: string): Signal {
  if (input.length === count) return input
  if (interpretation === 'discrete') {
    return Array.from({ length: count }, (_, i) => input[i] ?? [])
  }
  const [l, r, c, , sl, sr] = input
  if (count === 2 && input.length === 1) return [input[0]!, input[0]!]
  if (count === 1 && input.length === 2) return [sum(l!, r!)]
  if (count === 2 && input.length === 4) {
    return [sum(l!, input[2]!), sum(r!, input[3]!)]
  }
  if (count === 2 && input.length === 6) {
    return [sum(l!, c!, sl!), sum(r!, c!, sr!)]
  }
  throw new Error(`no speaker mix from ${input.length} to ${count}`)
}

export class FakeAudioParam {
  value = 1
  readonly targets: { value: number; time: number; constant: number }[] = []
  setTargetAtTime(value: number, time: number, constant: number): void {
    this.value = value
    this.targets.push({ value, time, constant })
  }
  setValueAtTime(value: number): void {
    this.value = value
  }
  cancelScheduledValues(): void {}
  cancelAndHoldAtTime(): void {}
}

export class FakeAudioNode {
  readonly gain = new FakeAudioParam()
  edges: Edge[] = []
  channelCount = 2
  channelCountMode = 'max'
  channelInterpretation = 'speakers'
  constructor(
    readonly kind: string,
    readonly context: FakeAudioContext,
    readonly ports = 1
  ) {
    context.nodes.push(this)
    if (kind === 'splitter') {
      this.channelCount = ports
      this.channelCountMode = 'explicit'
      this.channelInterpretation = 'discrete'
    } else if (kind === 'merger') {
      this.channelCount = 1
      this.channelCountMode = 'explicit'
    } else if (kind === 'destination') {
      this.channelCountMode = 'explicit'
    }
  }
  connect(to: FakeAudioNode, output = 0, input = 0): FakeAudioNode {
    this.edges.push({ to, output, input })
    return to
  }
  /** Like the real `disconnect()` with no arguments: every outgoing edge. */
  disconnect(): void {
    this.edges = []
  }

  /** Each signal connected to input `input`, before this node mixes them. */
  arriving(input = 0): Signal[] {
    return this.context.nodes.flatMap((node) =>
      node.edges
        .filter((e) => e.to === this && e.input === input)
        .map((e) => node.output(e.output))
    )
  }

  /** The node's input `input`, mixed as its channel properties say. */
  private input(input: number): Signal {
    const sources = this.arriving(input)
    if (sources.length === 0) return []
    const widest = Math.max(...sources.map((s) => s.length))
    const count =
      this.channelCountMode === 'explicit'
        ? this.channelCount
        : this.channelCountMode === 'clamped-max'
          ? Math.min(widest, this.channelCount)
          : widest
    const mixed = sources.map((s) => mix(s, count, this.channelInterpretation))
    return Array.from({ length: count }, (_, i) =>
      sum(...mixed.map((s) => s[i]!))
    )
  }

  /** What leaves output `output`. */
  output(output: number): Signal {
    switch (this.kind) {
      case 'source':
        return sourceChannelNames[this.context.sourceChannels]!.map((n) => [n])
      case 'splitter':
        return [this.input(0)[output]!]
      case 'merger':
        return Array.from(
          { length: this.ports },
          (_, i) => this.input(i)[0] ?? []
        )
      case 'gain':
        return this.gain.value === 0
          ? this.input(0).map(() => [])
          : this.input(0)
      default:
        return this.input(0)
    }
  }

  /** What the node plays, for the destination: its mixed input. */
  heard(): Signal {
    return this.input(0)
  }
}

export class FakeAudioContext {
  /** Every context made since the last `installFakeAudioContext()`. */
  static instances: FakeAudioContext[] = []
  state: AudioContextState = 'suspended'
  currentTime = 0
  readonly nodes: FakeAudioNode[] = []
  readonly destination = new FakeAudioNode('destination', this)
  source?: FakeAudioNode
  sourceElement?: HTMLMediaElement
  /** How many channels the element's current source has. */
  sourceChannels = 2
  /** How many times `resume()` was called. */
  resumes = 0
  constructor() {
    FakeAudioContext.instances.push(this)
  }
  createMediaElementSource(element: HTMLMediaElement): FakeAudioNode {
    if (this.source) throw new Error('InvalidStateError')
    this.sourceElement = element
    this.source = new FakeAudioNode('source', this)
    return this.source
  }
  createGain(): FakeAudioNode {
    return new FakeAudioNode('gain', this)
  }
  createChannelSplitter(outputs: number): FakeAudioNode {
    return new FakeAudioNode('splitter', this, outputs)
  }
  createChannelMerger(inputs: number): FakeAudioNode {
    return new FakeAudioNode('merger', this, inputs)
  }
  resume(): Promise<void> {
    if (this.state === 'closed') {
      return Promise.reject(new Error('InvalidStateError'))
    }
    this.resumes++
    this.state = 'running'
    return Promise.resolve()
  }
  /** Like the real `close()`: final, and a closed context cannot resume. */
  close(): Promise<void> {
    this.state = 'closed'
    return Promise.resolve()
  }
}

/** Stubs the global `AudioContext` with the fake and forgets old contexts. */
export function installFakeAudioContext(): void {
  FakeAudioContext.instances = []
  vi.stubGlobal('AudioContext', FakeAudioContext)
}

/** The one context the Player made; fails if it made none or several. */
export function onlyAudioContext(): FakeAudioContext {
  const { instances } = FakeAudioContext
  if (instances.length !== 1) {
    throw new Error(`expected one AudioContext, found ${instances.length}`)
  }
  return instances[0]!
}

/**
 * Each signal connected to the destination, for a source of `channels`
 * channels, before the destination mixes them. One entry per connected
 * stage, so a stale stage shows up as an extra entry.
 */
export function reachingDestination(
  ctx: FakeAudioContext,
  channels = 2
): Signal[] {
  ctx.sourceChannels = channels
  return ctx.destination.arriving()
}

/**
 * Which source channels each ear hears, for a source of `channels` channels,
 * through a stereo destination.
 */
export function ears(
  ctx: FakeAudioContext,
  channels = 2
): { left: Channel; right: Channel } {
  ctx.sourceChannels = channels
  const [left, right, ...rest] = ctx.destination.heard()
  if (rest.length > 0) throw new Error('the destination is not stereo')
  return { left: left ?? [], right: right ?? [] }
}
