package com.audiobrowser.player

import android.media.AudioTimestamp
import android.media.AudioTrack
import java.lang.ref.WeakReference

/** One audio sink's output timing. A replacement engine never reads the outgoing sink's track. */
internal class OutputTiming {
  @Volatile private var output = WeakReference<AudioTrack>(null)

  fun observe(track: AudioTrack) {
    output = WeakReference(track)
  }

  fun delayMillis(): Double? {
    val track = output.get() ?: return null
    return try {
      if (
        track.state != AudioTrack.STATE_INITIALIZED ||
          track.playState != AudioTrack.PLAYSTATE_PLAYING
      )
        return null
      val timestamp = AudioTimestamp()
      if (!track.getTimestamp(timestamp)) return null
      presentationDelayMillis(
        track.playbackHeadPosition.toLong() and 0xffffffffL,
        timestamp.framePosition and 0xffffffffL,
        timestamp.nanoTime,
        System.nanoTime(),
        track.sampleRate.toDouble() * track.playbackParams.speed,
      )
    } catch (_: IllegalStateException) {
      null
    }
  }
}

/** AudioTimestamp may describe future presentation; the head clock is ahead by the route delay. */
internal fun presentationDelayMillis(
  head: Long,
  frame: Long,
  nanoTime: Long,
  now: Long,
  framesPerSecond: Double,
): Double? {
  if (
    !framesPerSecond.isFinite() ||
      framesPerSecond <= 0 ||
      kotlin.math.abs(now - nanoTime) > 2_000_000_000L
  )
    return null
  val distance = ((head - frame + 0x80000000L) and 0xffffffffL) - 0x80000000L
  val delay = distance * 1000.0 / framesPerSecond - (now - nanoTime) / 1_000_000.0
  return delay.takeIf { it.isFinite() && it >= -5 && it <= 2000 }?.coerceAtLeast(0.0)
}
