package com.audiobrowser.player

import com.margelo.nitro.audiobrowser.PlaybackState

/** Playback policy requested by a native host while it depends on an uninterrupted timeline. */
internal data class PlaybackRestrictions(
  val timelineLocked: Boolean = false,
  val holdAtItemEnd: Boolean = false,
  val localOutputOnly: Boolean = false,
)

internal enum class NativePlaybackActivity {
  PLAYING,
  PAUSED,
  ENDED,
}

/** A coherent read from the current engine. Its gain is the local engine's, even on a receiver. */
internal data class NativePlaybackSnapshot(
  val positionSeconds: Double,
  val speed: Double,
  val playing: Boolean,
  val trackID: String,
  val state: PlaybackState,
  val volume: Double,
  val localOutput: Boolean,
)

/** Independent of any playback restrictions. All operations run on the player looper. */
internal class NativePlaybackAccess(
  val snapshot: () -> NativePlaybackSnapshot?,
  val applyVolume: (String, Double, Double?) -> Boolean,
  val outputDelayMillis: () -> Double?,
)

/** Owned by one Player, with a terminal event delivered once per restriction lifetime. */
internal class NativePlaybackControl(
  val access: NativePlaybackAccess,
  private val changed: (PlaybackRestrictions, PlaybackRestrictions) -> Unit,
) {
  var restrictions = PlaybackRestrictions()
    private set

  var onActivity: ((NativePlaybackActivity) -> Unit)? = null
  private var lastActivity: NativePlaybackActivity? = null

  val restricted: Boolean
    get() =
      restrictions.timelineLocked || restrictions.holdAtItemEnd || restrictions.localOutputOnly

  val ended: Boolean
    get() = lastActivity == NativePlaybackActivity.ENDED

  fun restrict(value: PlaybackRestrictions) {
    if (restrictions == value) return
    val previous = restrictions
    restrictions = value
    lastActivity = null
    changed(previous, value)
  }

  fun publish(activity: NativePlaybackActivity) {
    if (!restricted || ended || lastActivity == activity) return
    lastActivity = activity
    onActivity?.invoke(activity)
  }

  fun outputChanged(local: Boolean) {
    if (!local && restrictions.localOutputOnly) publish(NativePlaybackActivity.ENDED)
  }

  fun detach() {
    publish(NativePlaybackActivity.ENDED)
    onActivity = null
    restrict(PlaybackRestrictions())
  }
}
