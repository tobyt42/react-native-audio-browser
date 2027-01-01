package com.audiobrowser.player

import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player as MediaPlayer
import com.audiobrowser.Callbacks
import com.audiobrowser.model.PlayerUpdateOptions
import com.margelo.nitro.audiobrowser.PlaybackState
import com.margelo.nitro.audiobrowser.RemoteJumpBackwardEvent
import com.margelo.nitro.audiobrowser.RemoteJumpForwardEvent
import com.margelo.nitro.audiobrowser.RemoteSeekEvent

/**
 * What the platform session reads of an idle engine. Android Auto takes STATE_IDLE for "nothing
 * playing": it closes the now-playing screen and its next/previous buttons with it. So an ended
 * queue reads ended, as on an ended engine (a rebuild carries an ended engine idle), and with
 * `keepAlive` a terminal error (the engine's, or ERROR once a rebuild dropped it) and a pause that
 * cancelled a retry (PAUSED) read as paused and ready.
 */
internal object SessionView {
  private val PARKED_STATES = setOf(PlaybackState.PAUSED, PlaybackState.ERROR)
  private val SETTLED_STATES = setOf(PlaybackState.STOPPED, PlaybackState.NONE)

  fun playbackState(
    engineState: Int,
    state: PlaybackState,
    engineFailed: Boolean,
    keepAlive: Boolean,
  ): Int =
    when {
      engineState != MediaPlayer.STATE_IDLE -> engineState
      state == PlaybackState.ENDED -> MediaPlayer.STATE_ENDED
      !keepAlive -> engineState
      state in PARKED_STATES -> MediaPlayer.STATE_READY
      // The engine keeps its error through a stop or an emptied queue, until its next prepare. It
      // counts until the player's state reaches ERROR, which follows the engine's IDLE event.
      engineFailed && state !in SETTLED_STATES -> MediaPlayer.STATE_READY
      else -> engineState
    }

  /** An idle engine read as anything else isn't loading, so it can't be about to play. */
  fun playWhenReady(raw: Boolean, engineState: Int, view: Int): Boolean =
    raw && (engineState != MediaPlayer.STATE_IDLE || view == MediaPlayer.STATE_IDLE)
}

/**
 * The player the MediaSession sees. Offers each transport command from an external surface (lock
 * screen, notification, Bluetooth, Android Auto) to the app's `handleRemote*` callback first: true
 * consumes it, anything else runs the default. Shows the session the [SessionView] of an idle
 * engine; the error still reaches JS through `onPlaybackError` and `playbackState`.
 */
internal class InterceptingPlayer(
  player: MediaPlayer,
  private val callbacksProvider: () -> Callbacks?,
  private val optionsProvider: () -> PlayerUpdateOptions,
  private val keepSessionAliveOnError: Boolean,
  private val playerState: () -> PlaybackState,
  /** The engine state shown for the engine's own; see [Player.retryView]. */
  private val engineView: (Int) -> Int,
  /** Whether the engine's playing is a blip the retry loop hides. */
  private val masksPlaying: () -> Boolean,
  private val playPlayer: () -> Unit,
  private val stopPlayer: () -> Unit,
  private val mutationsLocked: () -> Boolean = { false },
) : ForwardingPlayer(player) {

  private val restrictedCommands =
    intArrayOf(
      MediaPlayer.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
      MediaPlayer.COMMAND_SEEK_TO_DEFAULT_POSITION,
      MediaPlayer.COMMAND_SEEK_TO_NEXT,
      MediaPlayer.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
      MediaPlayer.COMMAND_SEEK_TO_PREVIOUS,
      MediaPlayer.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
      MediaPlayer.COMMAND_SEEK_FORWARD,
      MediaPlayer.COMMAND_SEEK_BACK,
      MediaPlayer.COMMAND_SEEK_TO_MEDIA_ITEM,
      MediaPlayer.COMMAND_SET_SPEED_AND_PITCH,
      MediaPlayer.COMMAND_SET_REPEAT_MODE,
      MediaPlayer.COMMAND_SET_SHUFFLE_MODE,
      MediaPlayer.COMMAND_CHANGE_MEDIA_ITEMS,
      MediaPlayer.COMMAND_SET_MEDIA_ITEM,
    )

  override fun getAvailableCommands(): MediaPlayer.Commands {
    val commands = super.getAvailableCommands()
    if (!mutationsLocked()) return commands
    return commands.buildUpon().apply { restrictedCommands.forEach { remove(it) } }.build()
  }

  override fun isCommandAvailable(command: Int) = getAvailableCommands().contains(command)

  fun refreshRestrictedCommands() {
    val commands = availableCommands
    views.values.toList().forEach { it.onAvailableCommandsChanged(commands) }
  }

  private val engineListeners = mutableSetOf<MediaPlayer.Listener>()

  /** Each listener the session added, and the [SessionViewListener] it hears the engine through. */
  private val views = mutableMapOf<MediaPlayer.Listener, SessionViewListener>()

  /** Adds the player's own listener, which hears the engine's events as they are. */
  fun addEngineListener(listener: MediaPlayer.Listener) {
    engineListeners += listener
    super.addListener(listener)
  }

  override fun addListener(listener: MediaPlayer.Listener) {
    super.addListener(views.getOrPut(listener) { SessionViewListener(listener, this) })
  }

  override fun removeListener(listener: MediaPlayer.Listener) {
    engineListeners -= listener
    super.removeListener(views.remove(listener) ?: listener)
  }

  /**
   * Call when the player's state changes from [old]: on an idle engine the view can move with no
   * engine event.
   */
  fun onStateChanged(old: PlaybackState) {
    val view = playbackState
    val was =
      SessionView.playbackState(
        engineView(super.getPlaybackState()),
        old,
        engineFailed,
        keepSessionAliveOnError,
      )
    if (view != was) engineListeners.toList().forEach { it.onPlaybackStateChanged(view) }
    refreshViews()
  }

  // Media3 maps a player error to the legacy STATE_ERROR, which Android Auto and the notification
  // show as a disruptive error. Hidden whatever keepSessionAliveOnError says.
  override fun getPlayerError(): PlaybackException? = null

  private val engineFailed: Boolean
    get() = super.getPlayerError() != null

  /** Tells the session's listeners where the view moved with no event of the engine's. */
  fun refreshViews() = views.values.toList().forEach { it.refresh() }

  override fun isPlaying(): Boolean = super.isPlaying() && !masksPlaying()

  override fun getPlaybackState(): Int =
    SessionView.playbackState(
      engineView(super.getPlaybackState()),
      playerState(),
      engineFailed,
      keepSessionAliveOnError,
    )

  override fun getPlayWhenReady(): Boolean =
    SessionView.playWhenReady(
      super.getPlayWhenReady(),
      engineView(super.getPlaybackState()),
      playbackState,
    )

  // After a terminal error, a cancelled retry or a rebuild in ENDED the engine is idle, and the
  // default skips only move the index. An ended queue that stayed put stays ended, as on an ended
  // engine.
  private fun loadIdleEngine(fromIndex: Int) {
    if (super.getPlaybackState() != MediaPlayer.STATE_IDLE) return
    val view = playbackState
    if (
      view == MediaPlayer.STATE_READY ||
        view == MediaPlayer.STATE_ENDED && currentMediaItemIndex != fromIndex
    ) {
      prepare()
    }
  }

  private inline fun intercept(
    handler: (Callbacks) -> Boolean,
    recover: Boolean = false,
    fallback: () -> Unit,
  ) {
    if (callbacksProvider()?.let(handler) == true) return
    val index = currentMediaItemIndex
    fallback()
    if (recover) loadIdleEngine(index)
  }

  private inline fun interceptTimeline(
    handler: (Callbacks) -> Boolean,
    recover: Boolean = false,
    fallback: () -> Unit,
  ) {
    if (!mutationsLocked()) intercept(handler, recover, fallback)
  }

  override fun play() = intercept({ it.handleRemotePlay() }) { playPlayer() }

  override fun pause() = intercept({ it.handleRemotePause() }) { super.pause() }

  // Media3 controllers can send play/pause as setPlayWhenReady, which would bypass the handlers and
  // the recovery.
  override fun setPlayWhenReady(playWhenReady: Boolean) = if (playWhenReady) play() else pause()

  override fun stop() = intercept({ it.handleRemoteStop() }) { stopPlayer() }

  override fun seekToNext() =
    interceptTimeline({ it.handleRemoteNext() }, recover = true) { super.seekToNext() }

  override fun seekToNextMediaItem() =
    interceptTimeline({ it.handleRemoteNext() }, recover = true) { super.seekToNextMediaItem() }

  override fun seekToPrevious() =
    interceptTimeline({ it.handleRemotePrevious() }, recover = true) { super.seekToPrevious() }

  override fun seekToPreviousMediaItem() =
    interceptTimeline({ it.handleRemotePrevious() }, recover = true) {
      super.seekToPreviousMediaItem()
    }

  override fun seekForward() =
    interceptTimeline({
      it.handleRemoteJumpForward(
        RemoteJumpForwardEvent(interval = optionsProvider().forwardJumpInterval)
      )
    }) {
      super.seekForward()
    }

  override fun seekBack() =
    interceptTimeline({
      it.handleRemoteJumpBackward(
        RemoteJumpBackwardEvent(interval = optionsProvider().backwardJumpInterval)
      )
    }) {
      super.seekBack()
    }

  override fun seekTo(mediaItemIndex: Int, positionMs: Long) =
    interceptTimeline({
      it.handleRemoteSeek(RemoteSeekEvent(position = positionMs.toDouble() / 1000.0))
    }) {
      super.seekTo(mediaItemIndex, positionMs)
    }

  override fun seekTo(positionMs: Long) =
    interceptTimeline({
      it.handleRemoteSeek(RemoteSeekEvent(position = positionMs.toDouble() / 1000.0))
    }) {
      super.seekTo(positionMs)
    }

  override fun setPlaybackSpeed(speed: Float) {
    if (!mutationsLocked()) super.setPlaybackSpeed(speed)
  }

  override fun setPlaybackParameters(parameters: PlaybackParameters) {
    if (!mutationsLocked()) super.setPlaybackParameters(parameters)
  }

  override fun setRepeatMode(mode: Int) {
    if (!mutationsLocked()) super.setRepeatMode(mode)
  }

  override fun setShuffleModeEnabled(enabled: Boolean) {
    if (!mutationsLocked()) super.setShuffleModeEnabled(enabled)
  }

  override fun seekToDefaultPosition() {
    if (!mutationsLocked()) super.seekToDefaultPosition()
  }

  override fun seekToDefaultPosition(index: Int) {
    if (!mutationsLocked()) super.seekToDefaultPosition(index)
  }

  override fun setMediaItem(item: MediaItem) {
    if (!mutationsLocked()) super.setMediaItem(item)
  }

  override fun setMediaItem(item: MediaItem, positionMs: Long) {
    if (!mutationsLocked()) super.setMediaItem(item, positionMs)
  }

  override fun setMediaItem(item: MediaItem, resetPosition: Boolean) {
    if (!mutationsLocked()) super.setMediaItem(item, resetPosition)
  }

  override fun setMediaItems(items: List<MediaItem>) {
    if (!mutationsLocked()) super.setMediaItems(items)
  }

  override fun setMediaItems(items: List<MediaItem>, resetPosition: Boolean) {
    if (!mutationsLocked()) super.setMediaItems(items, resetPosition)
  }

  override fun setMediaItems(items: List<MediaItem>, index: Int, positionMs: Long) {
    if (!mutationsLocked()) super.setMediaItems(items, index, positionMs)
  }

  override fun addMediaItem(item: MediaItem) {
    if (!mutationsLocked()) super.addMediaItem(item)
  }

  override fun addMediaItem(index: Int, item: MediaItem) {
    if (!mutationsLocked()) super.addMediaItem(index, item)
  }

  override fun addMediaItems(items: List<MediaItem>) {
    if (!mutationsLocked()) super.addMediaItems(items)
  }

  override fun addMediaItems(index: Int, items: List<MediaItem>) {
    if (!mutationsLocked()) super.addMediaItems(index, items)
  }

  override fun moveMediaItem(from: Int, to: Int) {
    if (!mutationsLocked()) super.moveMediaItem(from, to)
  }

  override fun moveMediaItems(from: Int, to: Int, index: Int) {
    if (!mutationsLocked()) super.moveMediaItems(from, to, index)
  }

  override fun replaceMediaItem(index: Int, item: MediaItem) {
    if (!mutationsLocked()) super.replaceMediaItem(index, item)
  }

  override fun replaceMediaItems(from: Int, to: Int, items: List<MediaItem>) {
    if (!mutationsLocked()) super.replaceMediaItems(from, to, items)
  }

  override fun removeMediaItem(index: Int) {
    if (!mutationsLocked()) super.removeMediaItem(index)
  }

  override fun removeMediaItems(from: Int, to: Int) {
    if (!mutationsLocked()) super.removeMediaItems(from, to)
  }

  override fun clearMediaItems() {
    if (!mutationsLocked()) super.clearMediaItems()
  }
}
