package com.audiobrowser.player

import com.audiobrowser.Callbacks
import com.audiobrowser.TestFixtures
import com.audiobrowser.model.PlayerSetupOptions
import com.margelo.nitro.audiobrowser.ChannelMode
import com.margelo.nitro.audiobrowser.ChannelModeChangedEvent
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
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
  /** Every mixer the Player built, one per engine: the last is the live one. */
  private val mixers = mutableListOf<FakeChannelMixer>()
  private val player =
    Player(
      RuntimeEnvironment.getApplication(),
      createChannelMixer = { FakeChannelMixer().also { mixers.add(it) } },
    )
  private val mixer: FakeChannelMixer
    get() = mixers.last()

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
      .map { (it.arguments[0] as ChannelModeChangedEvent).mode!! }

  @Test
  fun `preselected modes need no processing resources with omitted or false opt-in`() {
    for (setup in listOf(PlayerSetupOptions(), PlayerSetupOptions(audioProcessing = false))) {
      for (mode in ChannelMode.entries) {
        val unprocessed =
          Player(player.context, createChannelMixer = { error("processing disabled") })
        try {
          unprocessed.channelMode = mode
          unprocessed.setup(setup)
          unprocessed.channelMode = ChannelMode.RIGHT
          unprocessed.clear()
          assertEquals(ChannelMode.RIGHT, unprocessed.channelMode)
        } finally {
          unprocessed.destroy()
        }
      }
    }
  }

  @Test
  fun `default setup stores selections without constructing a mixer`() {
    assertEquals(0, mixers.size)
    player.channelMode = ChannelMode.LEFT
    player.channelMode = ChannelMode.RIGHT
    player.channelMode = ChannelMode.RIGHT
    assertEquals(0, mixers.size)
    assertEquals(ChannelMode.RIGHT, player.channelMode)
    assertEquals(listOf(ChannelMode.LEFT, ChannelMode.RIGHT), emitted())
  }

  @Test
  fun `setup toggles processing while retaining playback and selected mode`() {
    player.channelMode = ChannelMode.RIGHT
    player.setQueue(arrayOf(a, b))
    player.exoPlayer.seekTo(1, 5_000)
    player.exoPlayer.prepare()
    player.exoPlayer.playWhenReady = true
    var engine = player.exoPlayer

    for (setup in
      listOf(
        PlayerSetupOptions(audioProcessing = true),
        PlayerSetupOptions(audioProcessing = false),
        PlayerSetupOptions(audioProcessing = true),
        PlayerSetupOptions(),
      )) {
      player.setup(setup)
      assertNotSame(engine, player.exoPlayer)
      engine = player.exoPlayer
      assertEquals(listOf("a", "b"), player.tracks.map { it.title })
      assertEquals(1, engine.currentMediaItemIndex)
      assertEquals(5_000, engine.currentPosition)
      assertTrue(engine.playWhenReady)
      assertEquals(ChannelMode.RIGHT, player.channelMode)
      if (setup.audioProcessing) assertEquals(ChannelMode.RIGHT, mixer.mode)
    }
    assertEquals(2, mixers.size)
    assertEquals(listOf(ChannelMode.RIGHT), emitted())
  }

  @Test
  fun `mode changes retain the engine queue position and play intent`() {
    player.setup(PlayerSetupOptions(audioProcessing = true))
    player.setQueue(arrayOf(a, b))
    player.exoPlayer.seekTo(1, 5_000)
    player.exoPlayer.prepare()
    player.exoPlayer.playWhenReady = true
    val engine = player.exoPlayer

    for (mode in ChannelMode.entries) player.channelMode = mode

    assertSame(engine, player.exoPlayer)
    assertEquals(1, mixers.size)
    assertEquals(listOf("a", "b"), player.tracks.map { it.title })
    assertEquals(1, engine.currentMediaItemIndex)
    assertEquals(5_000, engine.currentPosition)
    assertTrue(engine.playWhenReady)
  }

  @Test
  fun `an intermediate mix is stored without a named mode`() {
    player.channelMix = 0.3
    assertEquals(0.3, player.channelMix, 0.0)
    assertEquals(null, player.channelMode)
  }

  @Test
  fun `mix input snaps inclusive named point boundaries and clamps`() {
    for ((input, expected) in
      listOf(
        -1.0 to 0.0,
        Double.NEGATIVE_INFINITY to 0.0,
        0.001 to 0.0,
        0.499 to 0.5,
        0.501 to 0.5,
        0.999 to 1.0,
        2.0 to 1.0,
        Double.POSITIVE_INFINITY to 1.0,
        0.3 to 0.3,
        0.502 to 0.502,
      )) {
      player.channelMix = input
      assertEquals(expected, player.channelMix, 0.0)
    }
  }

  @Test
  fun `mix changes emit both values once and mode setters share that state`() {
    player.channelMix = 0.3
    player.channelMix = 0.3
    player.channelMix = 0.0009
    player.channelMode = ChannelMode.LEFT
    player.channelMode = ChannelMode.STEREO
    player.channelMix = 0.501
    val events =
      mockingDetails(callbacks)
        .invocations
        .filter { it.method.name == "onChannelModeChanged" }
        .map { it.arguments[0] as ChannelModeChangedEvent }
    assertEquals(listOf(null, ChannelMode.LEFT, ChannelMode.STEREO), events.map { it.mode })
    assertEquals(listOf(0.3, 0.0, 0.5), events.map { it.mix })
    assertEquals(0.5, player.channelMix, 0.0)
  }

  @Test
  fun `NaN throws without changing the mix or emitting`() {
    player.channelMix = 0.3
    assertThrows(IllegalArgumentException::class.java) { player.channelMix = Double.NaN }
    assertEquals(0.3, player.channelMix, 0.0)
    assertEquals(
      1,
      mockingDetails(callbacks).invocations.count { it.method.name == "onChannelModeChanged" },
    )
  }

  @Test
  fun `an intermediate mix survives tracks queue stop reset and processing changes`() {
    player.channelMix = 0.3
    player.setup(PlayerSetupOptions(audioProcessing = true))
    player.setQueue(arrayOf(a, b))
    player.next()
    player.setQueue(arrayOf(b))
    player.stop()
    player.clear()
    player.setup(PlayerSetupOptions(audioProcessing = false))
    shadowOf(player.context.mainLooper).idle()
    assertEquals(0.3, player.channelMix, 0.0)
    assertEquals(null, player.channelMode)
  }

  @Test
  fun `intermediate mixes temporarily render the nearest named point with ties at the ends`() {
    player.setup(PlayerSetupOptions(audioProcessing = true))
    for ((mix, expected) in
      listOf(
        0.25 to ChannelMode.LEFT,
        0.3 to ChannelMode.STEREO,
        0.7 to ChannelMode.STEREO,
        0.75 to ChannelMode.RIGHT,
      )) {
      player.channelMix = mix
      assertEquals(expected, mixer.mode)
      assertEquals(null, player.channelMode)
    }
  }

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

  @Test
  fun `each mode reaches the local engine's mixer`() {
    player.setup(PlayerSetupOptions(audioProcessing = true))
    for (mode in listOf(ChannelMode.LEFT, ChannelMode.RIGHT, ChannelMode.STEREO)) {
      player.channelMode = mode
      assertEquals(mode, mixer.mode)
    }
  }

  @Test
  fun `a rebuilt engine's mixer gets the mode`() {
    player.setup(PlayerSetupOptions(audioProcessing = true))
    player.channelMode = ChannelMode.LEFT
    val before = mixer

    player.setup(PlayerSetupOptions(audioProcessing = true, maxBuffer = 120_000.0))

    assertNotSame(before, mixer)
    assertEquals(ChannelMode.LEFT, mixer.mode)
  }

  @Test
  fun `the mixer keeps the mode through track and queue changes and stop`() {
    player.setup(PlayerSetupOptions(audioProcessing = true))
    player.channelMode = ChannelMode.LEFT

    player.setQueue(arrayOf(a, b))
    player.next()
    player.setQueue(arrayOf(b))
    player.stop()
    shadowOf(player.context.mainLooper).idle()

    assertEquals(ChannelMode.LEFT, mixer.mode)
  }
}
