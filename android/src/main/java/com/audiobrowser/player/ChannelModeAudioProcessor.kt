package com.audiobrowser.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer

private const val BYTES_PER_SAMPLE = 2

/**
 * The Channel Mix's mixing boundary in the local engine's audio sink. The Player writes [mix]; the
 * sink reads it on the playback thread. One per engine: a sink's processors are not shared.
 */
internal interface ChannelMixer : AudioProcessor {
  var mix: Double
}

/**
 * Crossfades the first two channels of 16-bit PCM into both ears by [mix] and silences further
 * channels. Exactly 0.5 copies the source unchanged. The sink converts every other linear PCM
 * encoding to 16-bit ahead of the app's processors (see [channelModeAudioSink]).
 */
@OptIn(UnstableApi::class)
internal class ChannelModeAudioProcessor : BaseAudioProcessor(), ChannelMixer {
  @Volatile override var mix: Double = 0.5
  // Playback-thread state only: no allocation or lock is needed to ramp a changed Mix.
  private var renderedMix: Double = 0.5

  /**
   * Active at every Mix, the centre included, with the input format unchanged: the sink only checks
   * which processors are active when its format changes, so a Mix set mid-track applies at the next
   * buffer. Mono and other encodings pass through; throwing here would fail playback.
   */
  override fun onConfigure(inputAudioFormat: AudioFormat): AudioFormat =
    if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT && inputAudioFormat.channelCount >= 2)
      inputAudioFormat
    else AudioFormat.NOT_SET

  override fun onFlush(streamMetadata: AudioProcessor.StreamMetadata) {
    renderedMix = mix
  }

  override fun queueInput(inputBuffer: ByteBuffer) {
    // The pipeline queues the shared EMPTY_BUFFER whenever nothing is ready upstream, including on
    // the sink's first getOutput(). Until the first real buffer, replaceOutputBuffer(0) returns
    // that same EMPTY_BUFFER, so the STEREO bulk copy would put a buffer into itself and throw.
    if (!inputBuffer.hasRemaining()) return
    val frameSize = inputAudioFormat.bytesPerFrame
    val output = replaceOutputBuffer(inputBuffer.remaining())
    // Read once per buffer: the Player writes it on main while this runs on the playback thread.
    val mix = mix
    if (mix == 0.5) {
      renderedMix = mix
      output.put(inputBuffer)
      output.flip()
      return
    }
    val frameCount = inputBuffer.remaining() / frameSize
    val from = renderedMix
    val ramp = from != 0.5 && from != mix && frameCount > 1
    var frame = 0
    while (inputBuffer.remaining() >= frameSize) {
      val left = inputBuffer.short
      val right = inputBuffer.short
      val further = frameSize / BYTES_PER_SAMPLE - 2
      val position = if (ramp) from + (mix - from) * frame / (frameCount - 1) else mix
      val sample = ((1.0 - position) * left + position * right).toInt().toShort()
      output.putShort(sample).putShort(sample)
      repeat(further) {
        inputBuffer.short
        output.putShort(0)
      }
      frame++
    }
    if (frameCount > 0) renderedMix = mix
    output.flip()
  }
}
