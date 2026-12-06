/**
 * Applies Channel Mix through four gains: each of the first two source
 * channels feeds both output channels. A discrete first-two stage drops
 * further channels; speaker up-mixing copies mono into both inputs.
 * Exactly 0.5 uses a direct path, preserving all source channels unchanged.
 * The context lives for the element's lifetime: a media element cannot
 * regain direct output after becoming a Web Audio source.
 */
export class ChannelRouter {
  private readonly context: AudioContext
  private readonly source: MediaElementAudioSourceNode
  private readonly firstTwo: GainNode
  private readonly splitter: ChannelSplitterNode
  private readonly merger: ChannelMergerNode

  private readonly gains: GainNode[]
  private mix: number | undefined

  constructor(element: HTMLMediaElement, mix: number) {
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
    this.gains = Array.from({ length: 4 }, (_, index) => {
      const gain = context.createGain()
      this.splitter.connect(gain, index % 2)
      gain.connect(this.merger, 0, Math.floor(index / 2))
      return gain
    })
    this.setMix(mix)
  }

  /** Changes within the blend ramp; transitions to or from the centre switch at once. */
  setMix(mix: number): void {
    if (mix === this.mix) return
    const immediate = this.mix === undefined || this.mix === 0.5 || mix === 0.5
    if (immediate) {
      this.source.disconnect()
      this.merger.disconnect()
      if (mix === 0.5) {
        this.source.connect(this.context.destination)
      } else {
        this.source.connect(this.firstTwo)
        this.merger.connect(this.context.destination)
      }
    }
    const time = this.context.currentTime
    for (const [index, node] of this.gains.entries()) {
      const weight = index % 2 === 0 ? 1 - mix : mix
      const gain = node.gain
      if (immediate) {
        gain.cancelScheduledValues(time)
        gain.setValueAtTime(weight, time)
      } else {
        // Hold the in-flight ramp's current value when a slider moves again.
        gain.cancelAndHoldAtTime(time)
        gain.setTargetAtTime(weight, time, 0.01)
      }
    }
    this.mix = mix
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
