package com.audiobrowser.player

import com.audiobrowser.Callbacks
import com.audiobrowser.TestFixtures
import com.audiobrowser.model.PlayerSetupOptions
import com.margelo.nitro.audiobrowser.ChannelMode
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockingDetails
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

/** The Player owns the Channel Mode: what it reports, what it emits, and what keeps it. */
@RunWith(RobolectricTestRunner::class)
class PlayerChannelModeTest {
  private val player = Player(RuntimeEnvironment.getApplication())
  private val callbacks = mock(Callbacks::class.java)
  private val a = TestFixtures.track(title = "a", src = "https://s/a.mp3")
  private val b = TestFixtures.track(title = "b", src = "https://s/b.mp3")

  @Before
  fun setUp() {
    player.setup(PlayerSetupOptions())
    player.setCallbacks(callbacks)
  }

  @After fun release() = player.destroy()

  private fun emitted(): List<ChannelMode> =
    mockingDetails(callbacks)
      .invocations
      .filter { it.method.name == "onChannelModeChanged" }
      .map { it.arguments[0] as ChannelMode }

  @Test
  fun `starts in stereo`() {
    assertEquals(ChannelMode.STEREO, player.channelMode)
  }

  @Test
  fun `reports and emits each mode it is set to`() {
    player.channelMode = ChannelMode.LEFT
    assertEquals(ChannelMode.LEFT, player.channelMode)
    player.channelMode = ChannelMode.RIGHT
    player.channelMode = ChannelMode.STEREO

    assertEquals(listOf(ChannelMode.LEFT, ChannelMode.RIGHT, ChannelMode.STEREO), emitted())
  }

  @Test
  fun `does not emit when the mode does not change`() {
    player.channelMode = ChannelMode.STEREO
    player.channelMode = ChannelMode.LEFT
    player.channelMode = ChannelMode.LEFT

    assertEquals(listOf(ChannelMode.LEFT), emitted())
  }

  @Test
  fun `keeps the mode through track and queue changes, stop and reset`() {
    player.channelMode = ChannelMode.RIGHT

    player.setQueue(arrayOf(a, b))
    player.next()
    player.setQueue(arrayOf(b))
    player.stop()
    player.clear()
    shadowOf(player.context.mainLooper).idle()

    assertEquals(ChannelMode.RIGHT, player.channelMode)
    assertEquals(listOf(ChannelMode.RIGHT), emitted())
  }
}
