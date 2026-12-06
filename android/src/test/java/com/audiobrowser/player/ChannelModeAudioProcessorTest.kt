package com.audiobrowser.player

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import com.audiobrowser.channelMix
import com.margelo.nitro.audiobrowser.ChannelMode
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the processor does to interleaved 16-bit PCM at each Channel Mix. */
class ChannelModeAudioProcessorTest {
  private val stereo = AudioFormat(44_100, 2, C.ENCODING_PCM_16BIT)

  /** Two frames: left 100/300, right -200/-400. */
  private val stereoFrames = shortArrayOf(100, -200, 300, -400)

  private fun process(processor: AudioProcessor, samples: ShortArray): ShortArray {
    val input = ByteBuffer.allocateDirect(samples.size * 2).order(ByteOrder.nativeOrder())
    samples.forEach { input.putShort(it) }
    input.flip()
    processor.queueInput(input)
    val output = processor.output
    return ShortArray(output.remaining() / 2) { output.short }
  }

  private fun configured(mode: ChannelMode, format: AudioFormat = stereo) =
    ChannelModeAudioProcessor().apply {
      this.mix = mode.channelMix()
      configure(format)
      flush(AudioProcessor.StreamMetadata.DEFAULT)
    }

  @Test
  fun `stereo preserves all remaining bytes and consumes only the buffer window`() {
    val processor = configured(ChannelMode.STEREO)
    val input = ByteBuffer.wrap(byteArrayOf(99, 0, 127, -128, -1, 42, 1, 2, 3, 4, 88))
    input.position(1)
    input.limit(10)

    processor.queueInput(input)

    val output = processor.output
    val bytes = ByteArray(output.remaining())
    output.get(bytes)
    assertArrayEquals(byteArrayOf(0, 127, -128, -1, 42, 1, 2, 3, 4), bytes)
    assertEquals(10, input.position())
    assertTrue(processor.isActive)
  }

  @Test
  fun `an intermediate mix crossfades both sides into both ears`() {
    val processor = configured(ChannelMode.STEREO)
    processor.mix = 0.3

    assertEquals(listOf<Short>(10, 10, 90, 90), process(processor, stereoFrames).toList())
  }

  @Test
  fun `an intermediate mix keeps full-scale samples within the source range`() {
    val processor = configured(ChannelMode.STEREO)
    processor.mix = 0.3

    assertEquals(
      listOf<Short>(32767, 32767, -32768, -32768, 13106, 13106, -13107, -13107),
      process(processor, shortArrayOf(32767, 32767, -32768, -32768, 32767, -32768, -32768, 32767))
        .toList(),
    )
  }

  @Test
  fun `an intermediate mix crossfades only the first two channels and silences the rest`() {
    val quad = AudioFormat(44_100, 4, C.ENCODING_PCM_16BIT)
    val processor = configured(ChannelMode.STEREO, quad)
    processor.mix = 0.3

    assertEquals(
      listOf<Short>(10, 10, 0, 0, 90, 90, 0, 0),
      process(processor, shortArrayOf(100, -200, 32767, -32768, 300, -400, 10, 20)).toList(),
    )
  }

  @Test
  fun `left plays the left channel in both ears`() {
    assertEquals(
      listOf<Short>(100, 100, 300, 300),
      process(configured(ChannelMode.LEFT), stereoFrames).toList(),
    )
  }

  @Test
  fun `right plays the right channel in both ears`() {
    assertEquals(
      listOf<Short>(-200, -200, -400, -400),
      process(configured(ChannelMode.RIGHT), stereoFrames).toList(),
    )
  }

  @Test
  fun `a source with more than two channels plays only the chosen one of its first two`() {
    val quad = AudioFormat(44_100, 4, C.ENCODING_PCM_16BIT)
    val frames = shortArrayOf(1, 2, 3, 4, 5, 6, 7, 8)

    assertEquals(
      listOf<Short>(2, 2, 0, 0, 6, 6, 0, 0),
      process(configured(ChannelMode.RIGHT, quad), frames).toList(),
    )
    assertEquals(
      listOf<Short>(1, 1, 0, 0, 5, 5, 0, 0),
      process(configured(ChannelMode.LEFT, quad), frames).toList(),
    )
  }

  @Test
  fun `stereo plays a source with more than two channels unchanged`() {
    val quad = AudioFormat(44_100, 4, C.ENCODING_PCM_16BIT)
    val frames = shortArrayOf(1, 2, 3, 4, 5, 6, 7, 8)

    assertEquals(frames.toList(), process(configured(ChannelMode.STEREO, quad), frames).toList())
  }

  @Test
  fun `a mode set during playback applies at the next buffer without reconfiguring`() {
    val processor = configured(ChannelMode.STEREO)
    assertTrue(processor.isActive)
    assertEquals(listOf<Short>(100, -200, 300, -400), process(processor, stereoFrames).toList())

    processor.mix = 0.0

    assertEquals(listOf<Short>(100, 100, 300, 300), process(processor, stereoFrames).toList())
  }

  @Test
  fun `a change between off-centre mixes ramps across one buffer then stays at the target`() {
    val processor = configured(ChannelMode.LEFT)
    val frames = shortArrayOf(1000, -1000, 1000, -1000, 1000, -1000, 1000, -1000)
    process(processor, frames)
    processor.mix = 1.0

    assertEquals(
      listOf<Short>(1000, 1000, 333, 333, -333, -333, -1000, -1000),
      process(processor, frames).toList(),
    )
    assertEquals(
      listOf<Short>(-1000, -1000, -1000, -1000, -1000, -1000, -1000, -1000),
      process(processor, frames).toList(),
    )
  }

  @Test
  fun `changes into and out of the exact centre switch immediately`() {
    val processor = configured(ChannelMode.LEFT)
    process(processor, stereoFrames)
    processor.mix = 0.5

    assertEquals(stereoFrames.toList(), process(processor, stereoFrames).toList())

    processor.mix = 0.3

    assertEquals(listOf<Short>(10, 10, 90, 90), process(processor, stereoFrames).toList())
  }

  @Test
  fun `a single-frame change reaches the target without carrying a ramp into the next buffer`() {
    val processor = configured(ChannelMode.LEFT)
    process(processor, stereoFrames)
    processor.mix = 1.0

    assertEquals(listOf<Short>(-200, -200), process(processor, shortArrayOf(100, -200)).toList())
    assertEquals(listOf<Short>(-200, -200, -400, -400), process(processor, stereoFrames).toList())
  }

  @Test
  fun `empty buffers do not consume a pending ramp`() {
    val processor = configured(ChannelMode.LEFT)
    process(processor, stereoFrames)
    processor.mix = 1.0
    process(processor, shortArrayOf())

    assertEquals(listOf<Short>(100, 100, -400, -400), process(processor, stereoFrames).toList())
  }

  @Test
  fun `a mono source passes through untouched in every mode`() {
    val mono = AudioFormat(44_100, 1, C.ENCODING_PCM_16BIT)

    ChannelMode.entries.forEach { assertFalse(configured(it, mono).isActive) }
  }

  @Test
  fun `audio that is not 16-bit PCM passes through rather than failing playback`() {
    val float = AudioFormat(44_100, 2, C.ENCODING_PCM_FLOAT)

    assertFalse(configured(ChannelMode.LEFT, float).isActive)
  }
}
