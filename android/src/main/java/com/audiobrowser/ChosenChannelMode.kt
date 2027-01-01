package com.audiobrowser

import com.audiobrowser.player.Player
import com.margelo.nitro.audiobrowser.ChannelMode
import com.margelo.nitro.audiobrowser.ChannelModeChangedEvent

/**
 * The Channel Mix the app chose, kept by the module rather than only by the Player: a Mix set
 * before setup, or before the service's Player is replaced, is still the Mix the Player holds, as
 * on iOS and web. Main thread only.
 *
 * @param emit Reports a change made while no Player is connected; a connected Player reports its
 *   own.
 */
internal class ChosenChannelMode(private val emit: (ChannelModeChangedEvent) -> Unit) {
  /** Null until the app sets one: a reloaded runtime adopts the running Player's Mix. */
  private var chosen: Double? = null

  fun set(mode: ChannelMode, player: Player?) = setMix(mode.channelMix(), player)

  fun setMix(value: Double, player: Player?) {
    val mix = normalizeChannelMix(value)
    val before = getMix(player)
    chosen = mix
    if (player != null) player.channelMix = mix
    else if (mix != before) emit(ChannelModeChangedEvent(channelModeAt(mix), mix))
  }

  fun get(player: Player?): ChannelMode? = channelModeAt(getMix(player))

  fun getMix(player: Player?): Double = player?.channelMix ?: chosen ?: 0.5

  /** Hands the chosen Mix to a newly connected Player before callbacks are attached. */
  fun handTo(player: Player) {
    val reported = getMix(null)
    chosen?.let { player.channelMix = it }
    if (player.channelMix != reported)
      emit(ChannelModeChangedEvent(player.channelMode, player.channelMix))
  }
}
