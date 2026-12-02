package com.audiobrowser

import com.audiobrowser.player.Player
import com.margelo.nitro.audiobrowser.ChannelMode

/**
 * The Channel Mode the app chose, kept by the module rather than only by the Player: a mode set
 * before setup, or before the service's Player is replaced, is still the mode the Player plays, as
 * on iOS and web. Main thread only.
 *
 * @param emit Reports a change made while no Player is connected; a connected Player reports its
 *   own.
 */
internal class ChosenChannelMode(private val emit: (ChannelMode) -> Unit) {
  /** Null until the app sets one: a reloaded runtime then adopts the running Player's mode. */
  private var chosen: ChannelMode? = null

  fun set(mode: ChannelMode, player: Player?) {
    val before = get(player)
    chosen = mode
    if (player != null) player.channelMode = mode else if (mode != before) emit(mode)
  }

  fun get(player: Player?): ChannelMode = player?.channelMode ?: chosen ?: ChannelMode.STEREO

  /**
   * Gives a newly connected [player] the chosen mode. Call it before the Player has the module's
   * callbacks: the app already heard this mode. When the app chose none, as after a JS reload, the
   * Player keeps its own mode, and the app hears it if it differs from what [get] reported so far.
   */
  fun handTo(player: Player) {
    val reported = get(null)
    chosen?.let { player.channelMode = it }
    if (player.channelMode != reported) emit(player.channelMode)
  }
}
