package com.audiobrowser.player

import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player as MediaPlayer
import com.audiobrowser.TestFixtures
import com.audiobrowser.model.PlayerSetupOptions
import com.margelo.nitro.audiobrowser.ChannelMode
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class RecordingSessionTest {
  private val app = RuntimeEnvironment.getApplication()
  private val player = Player(app)

  @After
  fun release() {
    RecordingSessionLease.setSession(app, active = false, linked = false)
    player.destroy()
  }

  @Test
  fun `linked native capture keeps the guide queue and timeline`() {
    player.setup(PlayerSetupOptions())
    val guide = TestFixtures.track(id = "guide")
    val other = TestFixtures.track(id = "other")
    player.setQueue(arrayOf(guide, other))
    RecordingSessionLease.setSession(app, active = true, linked = true)
    player.skipTo(1)
    player.next()
    player.previous()
    player.setQueue(arrayOf(other))
    player.load(other)
    player.remove(listOf(0))
    player.seekTo(30, TimeUnit.SECONDS)
    player.playbackSpeed = 0.5f
    assertEquals("guide", player.currentTrack?.id)
    assertEquals(2, player.trackCount)
    assertEquals(1f, player.playbackSpeed)
    player.channelMode = ChannelMode.LEFT
    assertEquals(ChannelMode.LEFT, player.channelMode)
    RecordingSessionLease.setSession(app, active = false, linked = false)
    player.skipTo(1)
    assertEquals("other", player.currentTrack?.id)
  }

  @Test
  fun `external controllers cannot bypass linked capture locks`() {
    player.setup(PlayerSetupOptions())
    player.setQueue(arrayOf(TestFixtures.track(id = "guide"), TestFixtures.track(id = "other")))
    RecordingSessionLease.setSession(app, active = true, linked = true)
    val remote = player.forwardingPlayer
    remote.seekToNextMediaItem()
    remote.seekTo(1, 1000)
    remote.setPlaybackSpeed(0.5f)
    remote.playbackParameters = PlaybackParameters(0.75f)
    remote.repeatMode = MediaPlayer.REPEAT_MODE_ONE
    remote.shuffleModeEnabled = true
    remote.setMediaItems(listOf(MediaItem.fromUri("https://example.com/replaced")))
    remote.clearMediaItems()
    assertEquals("guide", player.currentTrack?.id)
    assertEquals(2, player.trackCount)
    assertEquals(1f, player.playbackSpeed)
    assertEquals(MediaPlayer.REPEAT_MODE_OFF, remote.repeatMode)
    assertFalse(remote.shuffleModeEnabled)
    assertFalse(remote.isCommandAvailable(MediaPlayer.COMMAND_SET_SPEED_AND_PITCH))
    assertFalse(remote.isCommandAvailable(MediaPlayer.COMMAND_CHANGE_MEDIA_ITEMS))
  }

  @Test
  fun `native snapshots expose queue changes and conditional gain without taking a capture lease`() {
    player.setup(PlayerSetupOptions())
    player.setQueue(
      arrayOf(TestFixtures.track(id = "expected"), TestFixtures.track(id = "switched"))
    )
    val before = RecordingSessionLease.playbackSnapshot()!!
    assertEquals("expected", before["nativeTrackID"])
    assertFalse(player.nativePlayback.restrictions.timelineLocked)
    assertTrue(RecordingSessionLease.setPlaybackVolume("expected", 0.4, null))
    assertEquals(0.4, player.exoPlayer.volume.toDouble(), 0.000001)
    player.exoPlayer.volume = 0.7f
    assertFalse(RecordingSessionLease.setPlaybackVolume("expected", 1.0, 0.4))
    assertEquals(0.7, player.exoPlayer.volume.toDouble(), 0.000001)
    player.forwardingPlayer.seekToNextMediaItem()
    assertFalse(RecordingSessionLease.setPlaybackVolume("expected", 1.0, 0.7))
    assertTrue(RecordingSessionLease.setPlaybackVolume("switched", 1.0, 0.7))
    assertEquals(1f, player.exoPlayer.volume)
    RecordingSessionLease.setSession(app, active = true, linked = true)
    val actual = RecordingSessionLease.captureSnapshot()!!
    assertEquals("switched", actual["nativeTrackID"])
    assertNotEquals(before["nativeTrackID"], actual["nativeTrackID"])
    assertEquals("presentation", actual["positionClock"])
  }

  @Test
  fun `replaced players cannot supply native snapshots or gain commands`() {
    player.setup(PlayerSetupOptions())
    player.setQueue(arrayOf(TestFixtures.track(id = "retired")))
    RecordingSessionLease.setSession(app, active = true, linked = true)
    val replacement = Player(app)
    try {
      replacement.setup(PlayerSetupOptions())
      replacement.setQueue(arrayOf(TestFixtures.track(id = "current")))
      assertEquals("current", RecordingSessionLease.playbackSnapshot()!!["nativeTrackID"])
      assertFalse(player.nativePlayback.restrictions.timelineLocked)
      assertFalse(replacement.nativePlayback.restrictions.timelineLocked)
      assertNull(RecordingSessionLease.captureSnapshot())
      assertEquals(
        1,
        shadowOf(app).broadcastIntents.count {
          it.action == "com.audiobrowser.RECORDING_PLAYBACK" &&
            it.getStringExtra("state") == "ended"
        },
      )
      assertFalse(RecordingSessionLease.setPlaybackVolume("retired", 0.2, null))
      player.destroy()
      assertTrue(RecordingSessionLease.setPlaybackVolume("current", 0.4, null))
      assertEquals(0.4, replacement.exoPlayer.volume.toDouble(), 0.000001)
    } finally {
      replacement.destroy()
    }
    assertNull(RecordingSessionLease.playbackSnapshot())
  }

  @Test
  fun `output timing is opt-in and belongs to the engine generation`() {
    player.setup(PlayerSetupOptions())
    assertNull(player.outputTiming)
    assertNull(RecordingSessionLease.outputDelayMillis())
    player.setup(PlayerSetupOptions(audioProcessing = true))
    val first = player.outputTiming
    assertNotNull(first)
    player.setup(PlayerSetupOptions(audioProcessing = true, playBuffer = 5000.0))
    assertNotNull(player.outputTiming)
    assertNotSame(first, player.outputTiming)
    player.setup(PlayerSetupOptions())
    assertNull(player.outputTiming)
  }

  @Test
  fun `engine reconfiguration waits for the host to release timeline restrictions`() {
    player.setup(PlayerSetupOptions())
    player.setQueue(arrayOf(TestFixtures.track(id = "guide")))
    val engine = player.exoPlayer
    RecordingSessionLease.setSession(app, active = true, linked = true)
    player.setup(PlayerSetupOptions(audioProcessing = true))
    assertSame(engine, player.exoPlayer)
    assertTrue(engine.pauseAtEndOfMediaItems)
    RecordingSessionLease.setSession(app, active = false, linked = false)
    player.rebuildIfDue()
    assertNotSame(engine, player.exoPlayer)
    assertFalse(player.exoPlayer.pauseAtEndOfMediaItems)
  }

  @Test
  fun `presentation timing uses the actual system timestamp and handles wraparound`() {
    player.setup(PlayerSetupOptions())
    assertEquals(
      100.0,
      presentationDelayMillis(48000, 48000, 1_100_000_000, 1_000_000_000, 48000.0)!!,
      0.0001,
    )
    assertEquals(
      0.0,
      presentationDelayMillis(48000, 43200, 900_000_000, 1_000_000_000, 48000.0)!!,
      0.0001,
    )
    assertEquals(
      100.0,
      presentationDelayMillis(2400, 0xfffff6a0, 1_000_000_000, 1_000_000_000, 48000.0)!!,
      0.0001,
    )
    assertNull(presentationDelayMillis(0, 0, 0, 10_000_000_000, 48000.0))
  }
}
