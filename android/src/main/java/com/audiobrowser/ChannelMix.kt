package com.audiobrowser

import com.margelo.nitro.audiobrowser.ChannelMode

/** Shared input and named-point rules for the module and Player's single stored Channel Mix. */
internal fun normalizeChannelMix(mix: Double): Double {
  require(!mix.isNaN()) { "Channel Mix must not be NaN" }
  val clamped = mix.coerceIn(0.0, 1.0)
  return when {
    clamped <= 0.001 -> 0.0
    clamped in 0.499..0.501 -> 0.5
    clamped >= 0.999 -> 1.0
    else -> clamped
  }
}

internal fun ChannelMode.channelMix(): Double =
  when (this) {
    ChannelMode.LEFT -> 0.0
    ChannelMode.STEREO -> 0.5
    ChannelMode.RIGHT -> 1.0
  }

internal fun channelModeAt(mix: Double): ChannelMode? =
  when (mix) {
    0.0 -> ChannelMode.LEFT
    0.5 -> ChannelMode.STEREO
    1.0 -> ChannelMode.RIGHT
    else -> null
  }

/** Temporary native rendering until the processor accepts continuous Mixes. Ties go to an end. */
internal fun nearestChannelMode(mix: Double): ChannelMode =
  when {
    mix <= 0.25 -> ChannelMode.LEFT
    mix >= 0.75 -> ChannelMode.RIGHT
    else -> ChannelMode.STEREO
  }
