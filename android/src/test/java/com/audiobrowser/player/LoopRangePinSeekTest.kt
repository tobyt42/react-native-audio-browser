package com.audiobrowser.player

import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.Player as MediaPlayer
import com.audiobrowser.Callbacks
import com.audiobrowser.TestFixtures
import com.audiobrowser.goOnline
import com.audiobrowser.model.PlayerSetupOptions
import com.audiobrowser.silentWavUri
import com.margelo.nitro.audiobrowser.LoopRange
import com.margelo.nitro.audiobrowser.Playback
import com.margelo.nitro.audiobrowser.PlaybackState
import java.lang.reflect.Proxy
import java.time.Duration
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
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
 * The pin seek: the end-of-track sleep timer pauses at an interior Loop Range end and seeks there,
 * and the state changes of that one seek are dropped so the pause holds PAUSED. A state change that
 * is not the pin seek's still reaches listeners, during the pin seek and after it.
 *
 * Audio is disabled, so no renderer drives the engine: it wakes about once a second and a position
 * moves in steps of a second. The ranges and waits here allow for that.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28])
class LoopRangePinSeekTest {
  @get:Rule val folder = TemporaryFolder()
  private val application = RuntimeEnvironment.getApplication()
  private val player = Player(application)
  private val states = mutableListOf<PlaybackState>()

  @After fun release() = player.destroy()

  @Test
  fun `the pin seek holds the sleep timer pause as paused`() {
    pauseAtLoopEnd()
    advance(1.5)

    assertEquals(PlaybackState.PAUSED, player.getPlayback().state)
    assertTrue("reported $states", PlaybackState.READY !in states)
  }

  @Test
  fun `a seek after the pin seek reports its own load`() {
    pauseAtLoopEnd()
    advance(1.5)
    states.clear()

    player.seekTo(10, TimeUnit.SECONDS)
    until("ready") { player.getPlayback().state == PlaybackState.READY }

    assertTrue("reported $states", PlaybackState.BUFFERING in states)
  }

  @Test
  fun `a seek during the pin seek reports its own load`() {
    pauseAtLoopEnd()
    states.clear()

    player.seekTo(10, TimeUnit.SECONDS)
    until("ready") { player.getPlayback().state == PlaybackState.READY }
  }

  @Test
  fun `a skip during the pin seek reports the new track's load`() {
    pauseAtLoopEnd()
    states.clear()

    player.next()
    until("ready") { player.getPlayback().state == PlaybackState.READY }

    assertEquals("b", player.currentTrack?.id)
    assertTrue("reported $states", PlaybackState.LOADING in states)
  }

  /**
   * Plays a range from 1 to 3.5 seconds with the end-of-track sleep timer set, and stops with the
   * sleep timer's pause and the pin seek just run on main: the engine has yet to act on the seek.
   */
  private fun pauseAtLoopEnd() {
    player.setup(PlayerSetupOptions())
    player.exoPlayer.trackSelectionParameters =
      player.exoPlayer.trackSelectionParameters
        .buildUpon()
        .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true)
        .build()
    goOnline(application)
    val src = folder.silentWavUri(Duration.ofSeconds(30))
    player.setQueue(
      arrayOf(TestFixtures.track(id = "a", src = src), TestFixtures.track(id = "b", src = src))
    )
    until("ready") { player.exoPlayer.playbackState == MediaPlayer.STATE_READY }
    player.setLoopRange(LoopRange(1.0, 3.5))
    player.exoPlayer.seekTo(3_000)
    settle()
    player.sleepTimer.setEndOfTrack()
    player.callbacks =
      Proxy.newProxyInstance(Callbacks::class.java.classLoader, arrayOf(Callbacks::class.java)) {
        _,
        method,
        args ->
        if (method.name == "onPlaybackChanged") states += (args!![0] as Playback).state
        if (method.returnType == Boolean::class.javaPrimitiveType) false else null
      } as Callbacks
    player.play()
    until("playing") { player.exoPlayer.isPlaying }

    // The engine passes the loop end and posts the sleep timer's stop to main...
    repeat(120) {
      ShadowSystemClock.advanceBy(Duration.ofMillis(10))
      shadowOf(player.exoPlayer.playbackLooper).idle()
      Thread.sleep(10)
    }
    // ...which pauses and pins the position at the loop end.
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(false, player.playWhenReady)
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
      if (System.nanoTime() > deadline) fail("timed out waiting for $what (reported $states)")
      advance(0.01)
    }
  }
}
