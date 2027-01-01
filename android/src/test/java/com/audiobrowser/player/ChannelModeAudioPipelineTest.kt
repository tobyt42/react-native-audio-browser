package com.audiobrowser.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessingPipeline
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.ToInt16PcmAudioProcessor
import androidx.media3.common.util.UnstableApi
import com.audiobrowser.channelMix
import com.google.common.collect.ImmutableList
import com.margelo.nitro.audiobrowser.ChannelMode
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The mixer driven by Media3's own [AudioProcessingPipeline], the class the sink plays every PCM
 * buffer through. The pipeline asks for output before any input arrives and hands an idle processor
 * the shared empty buffer, which the mixer's direct unit tests never do.
 */
@OptIn(UnstableApi::class)
class ChannelModeAudioPipelineTest {
  private fun pipeline(
    vararg processors: AudioProcessor,
    format: AudioFormat = stereo16,
  ): AudioProcessingPipeline =
    AudioProcessingPipeline(ImmutableList.copyOf(processors)).apply {
      configure(format)
      flush(AudioProcessor.StreamMetadata.DEFAULT)
    }

  private fun mixer(mode: ChannelMode = ChannelMode.STEREO) =
    ChannelModeAudioProcessor().apply { this.mix = mode.channelMix() }

  /**
   * Little-endian 24-bit PCM whose top two bytes carry [samples]; the low byte is noise the sink's
   * 16-bit converter drops.
   */
  private fun pcm24(vararg samples: Short): ByteBuffer {
    val buffer = ByteBuffer.allocateDirect(samples.size * 3).order(ByteOrder.LITTLE_ENDIAN)
    samples.forEach {
      buffer.put(0x7F)
      buffer.put((it.toInt() and 0xFF).toByte())
      buffer.put((it.toInt() shr 8).toByte())
    }
    return buffer.flip() as ByteBuffer
  }

  /** Reads everything the pipeline has ready, as the sink does before writing to the track. */
  private fun drain(pipeline: AudioProcessingPipeline): ByteArray {
    val out = ByteArrayOutputStream()
    while (true) {
      val output = pipeline.output
      if (!output.hasRemaining()) return out.toByteArray()
      val bytes = ByteArray(output.remaining())
      output.get(bytes)
      out.write(bytes)
    }
  }

  @Test
  fun `stereo survives the sink asking for output before the first buffer`() {
    val pipeline = pipeline(mixer())

    assertFalse(pipeline.output.hasRemaining())

    val input = byteBuffer(1, 2, 3, 4)
    pipeline.queueInput(input)
    assertArrayEquals(byteArrayOf(1, 2, 3, 4), drain(pipeline))
    assertFalse(input.hasRemaining())
  }

  @Test
  fun `every mode plays 24-bit audio behind the sink's 16-bit converter`() {
    // 24-bit input makes the converter active ahead of the mixer. Until the converter has output,
    // the pipeline feeds the mixer the shared empty buffer.
    val pcm24Stereo = AudioFormat(44_100, 2, C.ENCODING_PCM_24BIT)
    val expected =
      mapOf(
        ChannelMode.STEREO to listOf<Short>(100, -200, 300, -400),
        ChannelMode.LEFT to listOf<Short>(100, 100, 300, 300),
        ChannelMode.RIGHT to listOf<Short>(-200, -200, -400, -400),
      )
    for ((mode, samples) in expected) {
      val pipeline = pipeline(ToInt16PcmAudioProcessor(), mixer(mode), format = pcm24Stereo)
      assertFalse("$mode", pipeline.output.hasRemaining())

      val input = pcm24(100, -200, 300, -400)
      pipeline.queueInput(input)

      assertEquals("$mode", samples, drain(pipeline).toShorts())
      assertFalse("$mode", input.hasRemaining())
    }
  }

  @Test
  fun `stereo is byte-exact across repeated buffers, partial reads and end of stream`() {
    val pipeline = pipeline(mixer())

    // A window that is not the whole backing buffer, then an odd tail.
    val first = byteBuffer(9, 9, 10, 20, 30, 40, 50, 60, 70, 80, 9)
    first.position(2)
    first.limit(10)
    pipeline.queueInput(first)
    assertEquals(10, first.position())

    // The sink writes only part of the output; the rest stays pending.
    val output = pipeline.output
    val head = ByteArray(3).also { output.get(it) }
    assertArrayEquals(byteArrayOf(10, 20, 30), head)

    // While output is pending, the pipeline must not take new input.
    val second = byteBuffer(-1, -2, -3, -4)
    pipeline.queueInput(second)
    assertEquals(4, second.remaining())

    assertArrayEquals(byteArrayOf(40, 50, 60, 70, 80), drain(pipeline))
    pipeline.queueInput(second)
    assertFalse(second.hasRemaining())
    assertArrayEquals(byteArrayOf(-1, -2, -3, -4), drain(pipeline))

    pipeline.queueEndOfStream()
    assertArrayEquals(byteArrayOf(), drain(pipeline))
    assertTrue(pipeline.isEnded)
  }

  @Test
  fun `stereo keeps working after a flush and after a reset`() {
    val pipeline = pipeline(mixer())
    pipeline.queueInput(byteBuffer(1, 2, 3, 4))
    pipeline.flush(AudioProcessor.StreamMetadata.DEFAULT)

    assertFalse(pipeline.output.hasRemaining())
    pipeline.queueInput(byteBuffer(5, 6, 7, 8))
    assertArrayEquals(byteArrayOf(5, 6, 7, 8), drain(pipeline))

    pipeline.reset()
    pipeline.configure(stereo16)
    pipeline.flush(AudioProcessor.StreamMetadata.DEFAULT)

    assertFalse(pipeline.output.hasRemaining())
    pipeline.queueInput(byteBuffer(11, 12, 13, 14))
    assertArrayEquals(byteArrayOf(11, 12, 13, 14), drain(pipeline))
  }

  @Test
  fun `switching Mix mid-stream applies at the next buffer through the pipeline`() {
    val processor = mixer()
    val pipeline = pipeline(processor)
    assertFalse(pipeline.output.hasRemaining())

    pipeline.queueInput(pcm16(100, -200, 300, -400))
    assertEquals(listOf<Short>(100, -200, 300, -400), drain(pipeline).toShorts())

    processor.mix = 0.0
    pipeline.queueInput(pcm16(100, -200, 300, -400))
    assertEquals(listOf<Short>(100, 100, 300, 300), drain(pipeline).toShorts())

    processor.mix = 1.0
    pipeline.queueInput(pcm16(100, -200, 300, -400))
    assertEquals(listOf<Short>(100, 100, -400, -400), drain(pipeline).toShorts())

    pipeline.queueInput(pcm16(100, -200, 300, -400))
    assertEquals(listOf<Short>(-200, -200, -400, -400), drain(pipeline).toShorts())

    processor.mix = 0.5
    pipeline.queueInput(pcm16(1, 2))
    assertEquals(listOf<Short>(1, 2), drain(pipeline).toShorts())
  }

  @Test
  fun `a source with more than two channels plays only the chosen one of its first two`() {
    val quad = AudioFormat(44_100, 4, C.ENCODING_PCM_16BIT)
    val expected =
      mapOf(
        ChannelMode.STEREO to listOf<Short>(1, 2, 3, 4, 5, 6, 7, 8),
        ChannelMode.LEFT to listOf<Short>(1, 1, 0, 0, 5, 5, 0, 0),
        ChannelMode.RIGHT to listOf<Short>(2, 2, 0, 0, 6, 6, 0, 0),
      )
    for ((mode, samples) in expected) {
      val pipeline = pipeline(mixer(mode), format = quad)
      assertFalse("$mode", pipeline.output.hasRemaining())

      pipeline.queueInput(pcm16(1, 2, 3, 4, 5, 6, 7, 8))

      assertEquals("$mode", samples, drain(pipeline).toShorts())
    }
  }

  @Test
  fun `a mono source leaves the pipeline idle so the sink plays it unprocessed`() {
    val mono = AudioFormat(44_100, 1, C.ENCODING_PCM_16BIT)

    for (mode in ChannelMode.entries) {
      assertFalse("$mode", pipeline(mixer(mode), format = mono).isOperational)
    }
  }
}
