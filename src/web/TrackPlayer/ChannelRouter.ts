import type { ChannelMode } from '../../features'

/**
 * Applies the Channel Mode on web by routing the audio element through a Web
 * Audio graph. `'stereo'` plays the source unchanged, every channel of it:
 *
 *   element → source → destination
 *
 * `'left'` and `'right'` play one channel centred:
 *
 *   element → source → first two → up-mix → splitter(2) → merger(2) → destination
 *
 * Created once per element, because a browser allows one
 * `MediaElementAudioSourceNode` per element and the element has no direct
 * output once it exists. Each mode change rewires the source's, the
 * splitter's and the merger's outputs, so no stage of the other route stays
 * connected.
 *
 * The two gain nodes before the splitter shape the source into the
 * splitter's two channels, using the Web Audio channel mixing rules:
 *
 * - "first two" (`clamped-max`, 2, `discrete`) keeps a mono or stereo source
 *   as it is and drops every channel past the first two of a wider one, so a
 *   5.1 source gives its front left or right, not a speaker down-mix.
 * - "up-mix" (`explicit`, 2, `speakers`) copies a mono source to both
 *   channels, so a mono source plays the same in every mode, and leaves two
 *   channels as they are.
 */
export class ChannelRouter {
  private readonly context: AudioContext
  private readonly source: MediaElementAudioSourceNode
  private readonly firstTwo: GainNode
  private readonly splitter: ChannelSplitterNode
  private readonly merger: ChannelMergerNode

  constructor(element: HTMLMediaElement, mode: ChannelMode) {
    const context = new AudioContext()
    const source = context.createMediaElementSource(element)
    const firstTwo = context.createGain()
    firstTwo.channelCount = 2
    firstTwo.channelCountMode = 'clamped-max'
    firstTwo.channelInterpretation = 'discrete'
    const upmix = context.createGain()
    upmix.channelCount = 2
    upmix.channelCountMode = 'explicit'
    upmix.channelInterpretation = 'speakers'
    this.splitter = context.createChannelSplitter(2)
    this.merger = context.createChannelMerger(2)

    firstTwo.connect(upmix)
    upmix.connect(this.splitter)
    this.context = context
    this.source = source
    this.firstTwo = firstTwo
    this.setMode(mode)
  }

  /** Rewires the graph at once; the next render quantum hears it. */
  setMode(mode: ChannelMode): void {
    this.source.disconnect()
    this.splitter.disconnect()
    this.merger.disconnect()
    if (mode === 'stereo') {
      this.source.connect(this.context.destination)
      return
    }
    const channel = mode === 'left' ? 0 : 1
    this.source.connect(this.firstTwo)
    this.splitter.connect(this.merger, channel, 0)
    this.splitter.connect(this.merger, channel, 1)
    this.merger.connect(this.context.destination)
  }

  /**
   * Lets the context run. A context made without a user gesture starts
   * suspended, and the element is silent until it runs, so every play calls
   * this. A rejection (no user activation yet) is ignored: the next play
   * tries again.
   */
  resume(): void {
    if (this.context.state === 'running') return
    this.context.resume().catch(() => {})
  }

  /**
   * Releases the context's audio hardware. Final: a browser caps how many
   * contexts a page may hold, so a disposed player must not keep its own.
   */
  close(): void {
    if (this.context.state === 'closed') return
    this.context.close().catch(() => {})
  }
}
