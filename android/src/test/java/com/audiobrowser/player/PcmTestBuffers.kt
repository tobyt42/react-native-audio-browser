package com.audiobrowser.player

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Shared PCM fixtures for the Channel Mode mixer tests. */
internal val stereo16 = AudioFormat(44_100, 2, C.ENCODING_PCM_16BIT)

/** A direct, flipped buffer holding [bytes], as a decoder hands the sink. */
internal fun byteBuffer(vararg bytes: Byte): ByteBuffer =
  ByteBuffer.allocateDirect(bytes.size).order(ByteOrder.nativeOrder()).put(bytes).flip()
    as ByteBuffer

/** A direct, flipped buffer of interleaved 16-bit [samples]. */
internal fun pcm16(vararg samples: Short): ByteBuffer {
  val buffer = ByteBuffer.allocateDirect(samples.size * 2).order(ByteOrder.nativeOrder())
  samples.forEach { buffer.putShort(it) }
  return buffer.flip() as ByteBuffer
}

/** Reads [bytes] as native-order 16-bit samples. */
internal fun ByteArray.toShorts(): List<Short> {
  val buffer = ByteBuffer.wrap(this).order(ByteOrder.nativeOrder())
  return List(size / 2) { buffer.short }
}
