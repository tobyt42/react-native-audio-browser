package com.audiobrowser

import com.audiobrowser.model.PlayerSetupOptions
import com.audiobrowser.player.FakeChannelMixer
import com.audiobrowser.player.Player
import com.margelo.nitro.audiobrowser.ChannelMode
import com.margelo.nitro.audiobrowser.ChannelModeChangedEvent
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockingDetails
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

/**
 * The module keeps the app's Channel Mode, so a mode set before setup, or before the service's
 * Player is replaced, is the mode the Player plays.
 */
@RunWith(RobolectricTestRunner::class)
class ChosenChannelModeTest {
  private val emitted = mutableListOf<ChannelMode?>()
  private val events = mutableListOf<ChannelModeChangedEvent>()
  private val chosen = ChosenChannelMode {
    emitted.add(it.mode)
    events.add(it)
  }
  private val players = mutableListOf<Player>()

  private fun newPlayer(): Player =
    Player(RuntimeEnvironment.getApplication(), createChannelMixer = ::FakeChannelMixer)
      .apply { setup(PlayerSetupOptions()) }
      .also { players.add(it) }

  @After fun release() = players.forEach { it.destroy() }

  @Test
  fun `an intermediate mix chosen before setup emits once and reaches replacement players`() {
    chosen.setMix(0.3, null)
    chosen.setMix(0.3, null)
    assertEquals(0.3, chosen.getMix(null), 0.0)
    assertEquals(null, chosen.get(null))
    val first = newPlayer()
    chosen.handTo(first)
    assertEquals(0.3, first.channelMix, 0.0)
    val second = newPlayer()
    chosen.handTo(second)
    assertEquals(0.3, second.channelMix, 0.0)
    assertEquals(listOf(0.3), events.map { it.mix })
    assertEquals(listOf(null), events.map { it.mode })
  }

  @Test
  fun `a runtime adopts an intermediate mix already playing`() {
    val player = newPlayer()
    player.channelMix = 0.7
    chosen.handTo(player)
    assertEquals(0.7, chosen.getMix(player), 0.0)
    assertEquals(null, chosen.get(player))
    assertEquals(listOf(0.7), events.map { it.mix })
  }

  @Test
  fun `before setup it reports stereo`() {
    assertEquals(ChannelMode.STEREO, chosen.get(null))
  }

  @Test
  fun `a mode set before setup is reported and emitted`() {
    chosen.set(ChannelMode.LEFT, null)
    chosen.set(ChannelMode.LEFT, null)

    assertEquals(ChannelMode.LEFT, chosen.get(null))
    assertEquals(listOf(ChannelMode.LEFT), emitted)
  }

  @Test
  fun `a mode set before setup reaches the player without a second event`() {
    chosen.set(ChannelMode.RIGHT, null)
    val player = newPlayer()
    val callbacks = mock(Callbacks::class.java)

    chosen.handTo(player)
    player.setCallbacks(callbacks)

    assertEquals(ChannelMode.RIGHT, player.channelMode)
    assertEquals(ChannelMode.RIGHT, chosen.get(player))
    assertEquals(listOf(ChannelMode.RIGHT), emitted)
    assertEquals(0, mockingDetails(callbacks).invocations.size)
  }

  @Test
  fun `a mode set on one player reaches the player that replaces it`() {
    val first = newPlayer()
    chosen.handTo(first)
    chosen.set(ChannelMode.LEFT, first)

    // The service was destroyed and created again: its new Player starts in stereo.
    val second = newPlayer()
    chosen.handTo(second)

    assertEquals(ChannelMode.LEFT, second.channelMode)
  }

  @Test
  fun `a player's mode stays when the app never chose one`() {
    val player = newPlayer()
    player.channelMode = ChannelMode.RIGHT

    // A reloaded runtime connects to the Player still playing.
    chosen.handTo(player)

    assertEquals(ChannelMode.RIGHT, player.channelMode)
    assertEquals(ChannelMode.RIGHT, chosen.get(player))
  }

  @Test
  fun `a reloaded runtime hears the mode of the player still playing`() {
    val player = newPlayer()
    player.channelMode = ChannelMode.LEFT

    // The new runtime read stereo before the service connected.
    assertEquals(ChannelMode.STEREO, chosen.get(null))
    chosen.handTo(player)

    assertEquals(ChannelMode.LEFT, chosen.get(player))
    assertEquals(listOf(ChannelMode.LEFT), emitted)
  }

  @Test
  fun `a player in stereo connects without an event`() {
    val player = newPlayer()

    chosen.handTo(player)

    assertEquals(emptyList<ChannelMode>(), emitted)
  }

  @Test
  fun `with a player, the player emits the change`() {
    val player = newPlayer()
    chosen.handTo(player)

    chosen.set(ChannelMode.LEFT, player)

    assertEquals(ChannelMode.LEFT, player.channelMode)
    assertEquals(emptyList<ChannelMode>(), emitted)
  }
}
