package com.audiobrowser.player

import androidx.media3.common.TrackSelectionParameters.AudioOffloadPreferences
import androidx.media3.common.TrackSelectionParameters.AudioOffloadPreferences.AUDIO_OFFLOAD_MODE_DISABLED
import androidx.media3.common.TrackSelectionParameters.AudioOffloadPreferences.AUDIO_OFFLOAD_MODE_ENABLED
import com.audiobrowser.model.AudioOffloadOptions
import com.audiobrowser.model.PlayerSetupOptions
import com.margelo.nitro.audiobrowser.ChannelMode
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

/** Offload skips the audio processors, so a Channel Mode other than stereo turns it off. */
@RunWith(RobolectricTestRunner::class)
class PlayerChannelModeOffloadTest {
  private val player =
    Player(RuntimeEnvironment.getApplication(), createChannelMixer = ::FakeChannelMixer)

  // Not the defaults, so a match proves they are the setup's own.
  private val offload =
    AudioOffloadOptions(gaplessSupportRequired = false, rateChangeSupportRequired = false)

  private val offloadPreferences: AudioOffloadPreferences
    get() = player.exoPlayer.trackSelectionParameters.audioOffloadPreferences

  @After fun release() = player.destroy()

  @Test
  fun `only the exact snapped centre permits offload when processing is enabled`() {
    player.setup(PlayerSetupOptions(audioProcessing = true, audioOffload = offload))
    player.channelMix = 0.3
    assertEquals(AUDIO_OFFLOAD_MODE_DISABLED, offloadPreferences.audioOffloadMode)
    player.channelMix = 0.501
    assertEquals(AUDIO_OFFLOAD_MODE_ENABLED, offloadPreferences.audioOffloadMode)
    player.channelMix = 0.502
    assertEquals(AUDIO_OFFLOAD_MODE_DISABLED, offloadPreferences.audioOffloadMode)
    player.setup(PlayerSetupOptions(audioProcessing = false, audioOffload = offload))
    assertEquals(AUDIO_OFFLOAD_MODE_ENABLED, offloadPreferences.audioOffloadMode)
  }

  @Test
  fun `disabled processing leaves configured offload untouched for every selection`() {
    for (setup in
      listOf(
        PlayerSetupOptions(audioOffload = offload),
        PlayerSetupOptions(audioOffload = offload, audioProcessing = false),
      )) {
      player.channelMode = ChannelMode.LEFT
      player.setup(setup)
      val parameters = player.exoPlayer.trackSelectionParameters
      assertEquals(AUDIO_OFFLOAD_MODE_ENABLED, offloadPreferences.audioOffloadMode)
      for (mode in ChannelMode.entries) {
        player.channelMode = mode
        assertSame(parameters, player.exoPlayer.trackSelectionParameters)
      }
    }
  }

  @Test
  fun `enabled non-stereo selections do not rewrite equivalent offload preferences`() {
    player.setup(PlayerSetupOptions(audioOffload = offload, audioProcessing = true))
    player.channelMode = ChannelMode.LEFT
    val parameters = player.exoPlayer.trackSelectionParameters
    player.channelMode = ChannelMode.RIGHT
    player.channelMode = ChannelMode.RIGHT
    assertSame(parameters, player.exoPlayer.trackSelectionParameters)
  }

  @Test
  fun `a non-stereo mode turns offload off`() {
    player.setup(PlayerSetupOptions(audioProcessing = true, audioOffload = offload))

    player.channelMode = ChannelMode.LEFT

    assertEquals(AUDIO_OFFLOAD_MODE_DISABLED, offloadPreferences.audioOffloadMode)
  }

  @Test
  fun `stereo brings back the offload preferences from setup`() {
    player.setup(PlayerSetupOptions(audioProcessing = true, audioOffload = offload))

    player.channelMode = ChannelMode.RIGHT
    player.channelMode = ChannelMode.STEREO

    assertEquals(AUDIO_OFFLOAD_MODE_ENABLED, offloadPreferences.audioOffloadMode)
    assertFalse(offloadPreferences.isGaplessSupportRequired)
    assertFalse(offloadPreferences.isSpeedChangeSupportRequired)
  }

  @Test
  fun `without offload in setup, no mode turns it on`() {
    player.setup(PlayerSetupOptions(audioProcessing = true))

    for (mode in listOf(ChannelMode.LEFT, ChannelMode.STEREO, ChannelMode.RIGHT)) {
      player.channelMode = mode
      assertEquals(AUDIO_OFFLOAD_MODE_DISABLED, offloadPreferences.audioOffloadMode)
    }
  }

  @Test
  fun `a rebuilt engine keeps offload off in a non-stereo mode`() {
    player.setup(PlayerSetupOptions(audioProcessing = true, audioOffload = offload))
    player.channelMode = ChannelMode.LEFT

    player.setup(
      PlayerSetupOptions(audioProcessing = true, audioOffload = offload, maxBuffer = 120_000.0)
    )

    assertEquals(AUDIO_OFFLOAD_MODE_DISABLED, offloadPreferences.audioOffloadMode)
  }

  @Test
  fun `an engine first built in a non-stereo mode starts with offload off`() {
    player.channelMode = ChannelMode.LEFT

    player.setup(PlayerSetupOptions(audioProcessing = true, audioOffload = offload))

    assertEquals(AUDIO_OFFLOAD_MODE_DISABLED, offloadPreferences.audioOffloadMode)
  }
}
