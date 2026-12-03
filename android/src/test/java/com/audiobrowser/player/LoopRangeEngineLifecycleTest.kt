package com.audiobrowser.player

import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.Player as MediaPlayer
import com.audiobrowser.TestFixtures
import com.audiobrowser.goOnline
import com.audiobrowser.model.PlayerSetupOptions
import com.audiobrowser.silentWavUri
import com.audiobrowser.util.TrackFactory
import com.margelo.nitro.audiobrowser.LoopRange
import java.time.Duration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock

/**
 * A Loop Range across an engine rebuild or destroy: a released engine's loop-back never seeks, and
 * the range loops on the new one.
 *
 * Audio is disabled, so no renderer drives the engine: it wakes about once a second and a position
 * moves in steps of a second. The ranges and waits here allow for that.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28])
class LoopRangeEngineLifecycleTest {
  @get:Rule val folder = TemporaryFolder()
  private val application = RuntimeEnvironment.getApplication()
  private val player = Player(application)

  @After fun release() = player.destroy()

  @Test
  fun `a loop-back due as the engine is rebuilt does not seek the new engine`() {
    playFrom(3_000, LoopRange(1.0, 3.5))
    val engine = player.exoPlayer

    // The old engine passes the Loop Range end and posts its loop-back to main...
    runEngineOnly(seconds = 1.2)
    // ...and the engine is rebuilt before main runs it.
    rebuild()
    assertNotSame(engine, player.exoPlayer)
    val carried = player.exoPlayer.currentPosition
    shadowOf(Looper.getMainLooper()).idle()

    assertTrue(
      "carried at ${carried}ms, then sought to ${player.exoPlayer.currentPosition}ms",
      player.exoPlayer.currentPosition >= carried,
    )
  }

  @Test
  fun `a loop-back due as the engine is destroyed does not seek it`() {
    // To the track end, so the loop-back seeks whatever the play intent: destroy() drops it.
    playFrom(28_500, LoopRange(1.0, 30.0))
    val engine = player.exoPlayer

    // The engine reaches the track end and posts its loop-back to main...
    runEngineOnly(seconds = 2.5)
    // ...and the player is destroyed before main runs it.
    player.destroy()
    val stopped = engine.currentPosition
    shadowOf(Looper.getMainLooper()).idle()

    assertTrue(
      "stopped at ${stopped}ms, then sought to ${engine.currentPosition}ms",
      engine.currentPosition >= stopped,
    )
  }

  @Test
  fun `a Loop Range keeps looping on the rebuilt engine`() {
    playFrom(1_000, LoopRange(1.0, 3.5))

    rebuild()

    var previous = player.exoPlayer.currentPosition
    repeat(80) {
      advance(0.1)
      val position = player.exoPlayer.currentPosition
      if (position < previous) {
        assertEquals("looped to the start", 1.0, position / 1000.0, 1.0)
        return
      }
      previous = position
    }
    fail("playback did not loop on the rebuilt engine, at ${previous}ms")
  }

  private fun playFrom(positionMs: Long, range: LoopRange) {
    player.setup(PlayerSetupOptions())
    disableAudio()
    goOnline(application)
    player.exoPlayer.setMediaItems(
      listOf(
        TrackFactory.toMedia3(TestFixtures.track(src = folder.silentWavUri(Duration.ofSeconds(30))))
      )
    )
    player.exoPlayer.prepare()
    until("ready") { player.exoPlayer.playbackState == MediaPlayer.STATE_READY }
    player.setLoopRange(range)
    player.exoPlayer.seekTo(positionMs)
    settle()
    player.play()
    until("playing") { player.exoPlayer.isPlaying }
  }

  /**
   * Rebuilds the engine, as a setup with changed engine options does. The new engine starts with
   * audio enabled, and Robolectric's AudioTrack kills a playback thread that renders audio, so
   * audio goes off again before that thread runs.
   */
  private fun rebuild() {
    player.setup(PlayerSetupOptions(maxBuffer = 120_000.0))
    disableAudio()
  }

  private fun disableAudio() {
    player.exoPlayer.trackSelectionParameters =
      player.exoPlayer.trackSelectionParameters
        .buildUpon()
        .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true)
        .build()
  }

  /** Plays on the engine's own thread while main stands still. */
  private fun runEngineOnly(seconds: Double) {
    repeat((seconds * 100).toInt()) {
      ShadowSystemClock.advanceBy(Duration.ofMillis(10))
      shadowOf(player.exoPlayer.playbackLooper).idle()
      Thread.sleep(10)
    }
  }

  private fun advance(seconds: Double) {
    repeat((seconds * 100).toInt()) {
      ShadowSystemClock.advanceBy(Duration.ofMillis(10))
      shadowOf(player.exoPlayer.playbackLooper).idle()
      Thread.sleep(10)
      shadowOf(Looper.getMainLooper()).idle()
    }
    settle()
  }

  private fun settle() {
    repeat(5) {
      Thread.sleep(10)
      shadowOf(Looper.getMainLooper()).idle()
    }
  }

  private fun until(what: String, condition: () -> Boolean) {
    val deadline = System.nanoTime() + 10_000_000_000
    while (!condition()) {
      if (System.nanoTime() > deadline) fail("timed out waiting for $what")
      advance(0.01)
    }
  }
}
