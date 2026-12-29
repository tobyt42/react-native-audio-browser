package com.audiobrowser.player

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.annotation.Keep
import java.lang.ref.WeakReference
import java.util.Locale
import java.util.concurrent.FutureTask

/** Compatibility adapter for a native host recorder. The Player owns its playback restrictions. */
@Keep
object RecordingSessionLease {
  private const val PLAYBACK = "com.audiobrowser.RECORDING_PLAYBACK"
  private var current = WeakReference<NativePlaybackControl>(null)
  private var packageName: String? = null

  internal fun attach(context: Context, control: NativePlaybackControl) {
    current.get()?.detach()
    current = WeakReference(control)
    packageName = context.packageName
    control.onActivity = { activity ->
      context.sendBroadcast(
        Intent(PLAYBACK)
          .setPackage(context.packageName)
          .putExtra("state", activity.name.lowercase(Locale.ROOT))
      )
    }
  }

  internal fun detach(control: NativePlaybackControl) {
    if (current.get() !== control) return
    control.detach()
    current.clear()
    packageName = null
  }

  /** A linked lease applies only to the current player, never its replacement. */
  @JvmStatic
  fun setSession(context: Context, active: Boolean, linked: Boolean) {
    onMain {
      if (context.packageName == packageName) {
        val restrictions =
          if (active && linked)
            PlaybackRestrictions(
              timelineLocked = true,
              holdAtItemEnd = true,
              localOutputOnly = true,
            )
          else PlaybackRestrictions()
        current.get()?.restrict(restrictions)
      }
      Unit
    }
  }

  @JvmStatic
  fun captureSnapshot(): Map<String, Any>? {
    checkMain()
    val owner = current.get() ?: return null
    if (!owner.restrictions.timelineLocked || owner.ended) return null
    return owner.access.snapshot()?.takeIf { it.localOutput && it.trackID.isNotEmpty() }?.asMap()
  }

  @JvmStatic
  fun playbackSnapshot(): Map<String, Any>? {
    checkMain()
    return current.get()?.access?.snapshot?.invoke()?.asMap()
  }

  @JvmStatic
  fun setPlaybackVolume(
    expectedNativeTrackID: String,
    volume: Double,
    expectedCurrentVolume: Double?,
  ): Boolean {
    checkMain()
    return current
      .get()
      ?.access
      ?.applyVolume
      ?.invoke(expectedNativeTrackID, volume, expectedCurrentVolume) == true
  }

  @JvmStatic
  fun outputDelayMillis(): Double? = onMain { current.get()?.access?.outputDelayMillis?.invoke() }

  private fun NativePlaybackSnapshot.asMap(): Map<String, Any> =
    mapOf(
      "startPositionSeconds" to positionSeconds,
      "playbackSpeed" to speed,
      "playing" to if (playing) 1.0 else 0.0,
      "nativeTrackID" to trackID,
      "state" to state.name.lowercase(Locale.ROOT),
      "volume" to volume,
      "localOutput" to if (localOutput) 1.0 else 0.0,
      "positionClock" to "presentation",
    )

  private fun checkMain() {
    check(Looper.myLooper() == Looper.getMainLooper()) {
      "Native playback access requires the player looper"
    }
  }

  private fun <T> onMain(block: () -> T): T {
    if (Looper.myLooper() == Looper.getMainLooper()) return block()
    val task = FutureTask(block)
    check(Handler(Looper.getMainLooper()).post(task)) { "Player looper is unavailable" }
    return task.get()
  }
}
