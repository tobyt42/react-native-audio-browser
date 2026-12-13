package com.audiobrowser.player

import android.content.Context
import android.content.Intent
import android.media.AudioTimestamp
import android.media.AudioTrack
import android.os.Handler
import android.os.Looper
import androidx.annotation.Keep
import java.util.Collections
import java.util.WeakHashMap
import java.util.concurrent.CountDownLatch

/** A host microphone capture lease; no media session or audio focus is created. */
@Keep
class RecordingSessionLease(
  private val context: Context,
  private val changed: (wasLinked: Boolean, linked: Boolean) -> Unit,
  private val snapshot: () -> Map<String, Double> = { emptyMap() },
) {
  var active = false
    private set

  var linked = false
    private set

  private var lastPlayback: String? = null

  init {
    active = latestActive
    linked = latestLinked
    leases.add(this)
  }

  fun set(active: Boolean, linked: Boolean) {
    val linked = active && linked
    if (this.active == active && this.linked == linked) return
    val wasLinked = this.linked
    this.active = active
    this.linked = linked
    lastPlayback = null
    changed(wasLinked, linked)
  }

  fun playback(state: String) {
    if (!linked || lastPlayback == "ended" || state == lastPlayback) return
    lastPlayback = state
    context.sendBroadcast(Intent(PLAYBACK).setPackage(context.packageName).putExtra("state", state))
  }

  fun destroy() {
    playback("ended")
    leases.remove(this)
  }

  companion object {
    private const val PLAYBACK = "com.audiobrowser.RECORDING_PLAYBACK"
    private val leases = Collections.newSetFromMap(WeakHashMap<RecordingSessionLease, Boolean>())
    private var latestActive = false
    private var latestLinked = false
    @Volatile internal var audioTrack: AudioTrack? = null

    /**
     * Native hosts call this before starting capture, so remote commands cannot race a broadcast.
     */
    @JvmStatic
    fun setSession(context: Context, active: Boolean, linked: Boolean) {
      val update = {
        latestActive = active
        latestLinked = active && linked
        leases.toList().forEach {
          if (it.context.packageName == context.packageName) it.set(active, linked)
        }
      }
      if (Looper.myLooper() == Looper.getMainLooper()) update()
      else {
        val finished = CountDownLatch(1)
        Handler(Looper.getMainLooper()).post {
          try {
            update()
          } finally {
            finished.countDown()
          }
        }
        finished.await()
      }
    }

    @JvmStatic
    fun captureSnapshot(): Map<String, Double>? {
      check(Looper.myLooper() == Looper.getMainLooper()) {
        "Capture snapshots require the player looper"
      }
      return leases.firstOrNull { it.linked }?.snapshot?.invoke()
    }

    /**
     * Estimate from the actual guide output's system presentation clock; unavailable stays null.
     */
    @JvmStatic
    fun outputDelayMillis(): Double? {
      val track = audioTrack ?: return null
      return try {
        if (track.playState != AudioTrack.PLAYSTATE_PLAYING) return null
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
