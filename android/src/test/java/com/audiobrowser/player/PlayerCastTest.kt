package com.audiobrowser.player

import android.os.Looper
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player as MediaPlayer
import com.audiobrowser.Callbacks
import com.audiobrowser.TestFixtures
import com.audiobrowser.model.PlayerSetupOptions
import com.audiobrowser.remote.FakeReceiver
import com.audiobrowser.remote.FakeRemote
import com.audiobrowser.util.TrackFactory
import com.margelo.nitro.audiobrowser.ChannelMode
import com.margelo.nitro.audiobrowser.PlaybackState
import com.margelo.nitro.audiobrowser.RemoteOutputsOptions
import java.time.Duration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockingDetails
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28])
class PlayerCastTest {
  private val looper = Looper.getMainLooper()
  private val remote = FakeRemote(looper)
  private val player =
    Player(
      RuntimeEnvironment.getApplication(),
      castRemote = { _, _ -> remote },
      sonosRemote = { _, _ -> FakeRemote(looper) },
      createChannelMixer = { FakeChannelMixer().also { mixers.add(it) } },
    )
  private val mixers = mutableListOf<FakeChannelMixer>()
  private val receiver: FakeReceiver
    get() = remote.player

  private val callbacks = mock(Callbacks::class.java)

  @Before
  fun cast() {
    player.setup(
      PlayerSetupOptions(
        audioProcessing = true,
        remoteOutputs =
          RemoteOutputsOptions(cast = true, castReceiverApplicationId = null, sonos = null),
      )
    )
    player.setCallbacks(callbacks)
    player.sessionPlayer.setMediaItems(
      listOf(TrackFactory.toMedia3(TestFixtures.track(title = "a", src = "https://s/a.mp3")))
    )
    player.playWhenReady = true
    remote.startSession()
    idleUntil("remote") { !player.localEngine.isActive }
    player.sessionPlayer.prepare()
    idleUntil("the item on the receiver") { receiver.loads.isNotEmpty() }
  }

  @After fun release() = player.destroy()

  @Test
  fun `switching to a receiver terminates a local playback lease exactly once`() {
    remote.endSession()
    idleUntil("local guide") { player.localEngine.isActive }
    player.setQueue(arrayOf(TestFixtures.track(id = "guide", src = "https://s/guide.mp3")))
    player.setLoopRange(com.margelo.nitro.audiobrowser.LoopRange(2.0, 4.0))
    val app = RuntimeEnvironment.getApplication()
    RecordingSessionLease.setSession(app, active = true, linked = true)
    assertTrue(RecordingSessionLease.captureSnapshot() != null)
    try {
      remote.startSession()
      idleUntil("remote guide") { !player.localEngine.isActive }
      receiver.readiness = MediaPlayer.STATE_READY
      receiver.update()
      idle()
      assertNull(RecordingSessionLease.captureSnapshot())
      assertNull(RecordingSessionLease.outputDelayMillis())
      remote.endSession()
      idleUntil("local output again") { player.localEngine.isActive }
      assertNull(RecordingSessionLease.captureSnapshot())
      assertEquals(
        1,
        shadowOf(app).broadcastIntents.count {
          it.action == "com.audiobrowser.RECORDING_PLAYBACK" &&
            it.getStringExtra("state") == "ended"
        },
      )
      assertEquals(
        "ended",
        shadowOf(app)
          .broadcastIntents
          .last { it.action == "com.audiobrowser.RECORDING_PLAYBACK" }
          .getStringExtra("state"),
      )
    } finally {
      RecordingSessionLease.setSession(app, active = false, linked = false)
    }
  }

  @Test
  fun `conditional mix cleanup restores the parked local engine without changing receiver volume`() {
    remote.endSession()
    idleUntil("local guide") { player.localEngine.isActive }
    player.setQueue(
      arrayOf(TestFixtures.track(id = "gain-guide", title = "Guide", src = "https://s/guide.mp3"))
    )
    player.exoPlayer.volume = 0.9f
    assertTrue(RecordingSessionLease.setPlaybackVolume("gain-guide", 0.3, null))
    assertEquals(0.3, player.exoPlayer.volume.toDouble(), 0.000001)
    remote.startSession()
    idleUntil("remote guide") { !player.localEngine.isActive && receiver.item != null }
    val receiverVolume = receiver.volume
    val snapshot = RecordingSessionLease.playbackSnapshot()!!
    assertEquals(0.0, snapshot["localOutput"])
    RecordingSessionLease.setSession(
      RuntimeEnvironment.getApplication(),
      active = true,
      linked = true,
    )
    assertNull(RecordingSessionLease.captureSnapshot())
    RecordingSessionLease.setSession(
      RuntimeEnvironment.getApplication(),
      active = false,
      linked = false,
    )
    assertEquals(0.3, snapshot["volume"] as Double, 0.000001)
    val currentID = snapshot["nativeTrackID"] as String
    assertFalse(RecordingSessionLease.setPlaybackVolume(currentID, 0.5, null))
    assertTrue(RecordingSessionLease.setPlaybackVolume(currentID, 0.9, 0.3))
    assertEquals(receiverVolume, receiver.volume)
    assertEquals(0.9, player.exoPlayer.volume.toDouble(), 0.000001)
    remote.endSession()
    idleUntil("restored local output") { player.localEngine.isActive }
    assertEquals(0.9, player.exoPlayer.volume.toDouble(), 0.000001)
  }

  @Test
  fun `a remote output keeps the Channel Mode and the phone applies it on return`() {
    player.channelMode = ChannelMode.LEFT

    assertEquals(ChannelMode.LEFT, player.channelMode)
    remote.endSession()
    idleUntil("local") { player.localEngine.isActive }

    assertEquals(ChannelMode.LEFT, player.channelMode)
    assertEquals(ChannelMode.LEFT, mixers.last().mode)
  }

  @Test
  fun `a receiver falling behind the live window is a remote error, not a local restart`() {
    remote.fail(PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW)
    idle()

    assertEquals(PlaybackState.ERROR, player.playbackState)
    assertTrue(calls("onPlaybackError").isNotEmpty())
    assertEquals(MediaPlayer.STATE_IDLE, player.exoPlayer.playbackState)
  }

  @Test
  fun `a receiver failing to play is an error, not a local restart`() {
    remote.fail()
    idle()

    assertEquals(PlaybackState.ERROR, player.playbackState)
    assertTrue(calls("onPlaybackError").isNotEmpty())
    assertEquals(MediaPlayer.STATE_IDLE, player.exoPlayer.playbackState)
  }

  @Test
  fun `stopping a cast after the receiver failed plays on the phone`() {
    remote.fail()
    idle()
    assertEquals(PlaybackState.ERROR, player.playbackState)

    remote.endSession()

    idleUntil("the phone playing") { player.exoPlayer.playbackState != MediaPlayer.STATE_IDLE }
    assertTrue(player.exoPlayer.playWhenReady)
    assertNotEquals(PlaybackState.ERROR, player.playbackState)
  }

  @Test
  fun `a new queue while remote plays its start item on the receiver`() {
    player.setQueue(
      arrayOf(
        TestFixtures.track(title = "b", src = "https://s/b.mp3"),
        TestFixtures.track(title = "c", src = "https://s/c.mp3"),
      ),
      startIndex = 1,
    )
    idleUntil("the start item on the receiver") { receiver.loads.size == 2 }

    assertEquals("https://s/c.mp3", receiver.loads.last().item.localConfiguration?.uri.toString())
    assertEquals(1, player.currentIndex)
  }

  @Test
  fun `the volume moves the receiver's volume, not the local one`() {
    player.volume = 0.5f
    idle()

    assertEquals(FakeReceiver.MAX_VOLUME / 2, receiver.volume)
    assertEquals(1f, player.exoPlayer.volume)
    assertEquals(0.5f, player.volume)
  }

  @Test
  fun `the sleep timer pauses the receiver without fading its volume`() {
    player.sleepTimer.setAfter(seconds = 2.0, fadeDuration = 2.0)
    shadowOf(looper).idleFor(Duration.ofSeconds(3))

    assertFalse(receiver.playWhenReady)
    // The receiver's starting volume: the fade never touched it.
    assertEquals(10, receiver.volume)
  }

  @Test
  fun `the end-of-track sleep pauses when the receiver ends a track short of its duration`() {
    player.setQueue(
      arrayOf(
        TestFixtures.track(title = "b", src = "https://s/b.mp3"),
        TestFixtures.track(title = "c", src = "https://s/c.mp3"),
      )
    )
    idleUntil("the first item on the receiver") { receiver.loads.size == 2 }
    receiver.durationMs = 180_000
    receiver.positionMs = 179_000
    receiver.update()
    idle()
    player.sleepTimer.setEndOfTrack()

    remote.end()
    idleUntil("the next item on the receiver") { receiver.loads.size == 3 }

    assertTrue(player.sleepTimer.get().isFirst)
    assertFalse(receiver.loads.last().autoplay)
  }

  private fun calls(name: String) =
    mockingDetails(callbacks).invocations.filter { it.method.name == name }

  private fun idle() = shadowOf(looper).idle()

  private fun idleUntil(what: String, condition: () -> Boolean) {
    repeat(200) {
      idle()
      if (condition()) return
      // Casting starts after a resolution on a background thread.
      Thread.sleep(10)
    }
    fail("never $what")
  }
}
