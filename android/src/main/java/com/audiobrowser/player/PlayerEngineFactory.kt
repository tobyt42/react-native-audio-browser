package com.audiobrowser.player

import android.content.Context
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.TrackSelectionParameters.AudioOffloadPreferences
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter
import com.audiobrowser.model.AudioOffloadOptions
import com.audiobrowser.model.PlayerSetupOptions
import com.audiobrowser.util.AndroidAudioContentTypeFactory
import com.margelo.nitro.audiobrowser.AndroidPlayerWakeMode
import com.margelo.nitro.audiobrowser.ChannelMode
import com.margelo.nitro.audiobrowser.MediaRequestConfig
import com.margelo.nitro.audiobrowser.Track
import java.io.IOException

// media3's no-progress stuck-buffering check (STUCK_BUFFERING_NO_PROGRESS); its 600s default
// would be ten minutes of dead air on a live stream. The not-loading check is a fixed 4s and not
// configurable.
private const val STUCK_BUFFERING_DETECTION_TIMEOUT_MS = 60_000

internal class PlayerEngine(
  val loadControl: DynamicLoadControl,
  val mediaFactory: MediaFactory,
  val exoPlayer: ExoPlayer,
)

/**
 * A null `rebufferBuffer` means automatic: post-rebuffer playback starts at `playBuffer` and
 * AutomaticBufferManager adjusts it from there.
 */
internal fun bufferConfig(options: PlayerSetupOptions): BufferConfig =
  BufferConfig(
    minBufferMs = options.minBuffer.toInt(),
    maxBufferMs = options.maxBuffer.toInt(),
    bufferForPlaybackMs = options.playBuffer.toInt(),
    bufferForPlaybackAfterRebufferMs = (options.rebufferBuffer ?: options.playBuffer).toInt(),
    backBufferMs = options.backBuffer.toInt(),
  )

/**
 * Constructs the load control, media factory and ExoPlayer for one `setup()` generation, and
 * nothing else: tearing down the previous engine and wiring listeners stay with [Player.setup]. The
 * lambdas run on ExoPlayer's background threads (playback and loader), never main, so they must
 * read thread-safe state.
 */
internal fun buildPlayerEngine(
  context: Context,
  options: PlayerSetupOptions,
  cache: SimpleCache?,
  channelMixer: AudioProcessor,
  channelMode: ChannelMode,
  onLoadFailure: (exception: IOException, inPlace: Boolean) -> Unit,
  isCurrent: (MediaItem) -> Boolean,
  resolveMediaConfig: (url: String, track: Track) -> MediaRequestConfig?,
): PlayerEngine {
  val renderer =
    object : DefaultRenderersFactory(context) {
      // The default sink, with the mixer at the head of the default chain: skip silence and speed
      // still follow it. Float output stays off, as the chain is skipped for float.
      override fun buildAudioSink(
        context: Context,
        enableFloatOutput: Boolean,
        enableAudioOutputPlaybackParams: Boolean,
      ): AudioSink =
        DefaultAudioSink.Builder(context)
          .setEnableFloatOutput(enableFloatOutput)
          .setEnableAudioOutputPlaybackParameters(enableAudioOutputPlaybackParams)
          .setAudioProcessors(arrayOf(channelMixer))
          .build()
    }
  renderer.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER)

  val bandwidthMeter = DefaultBandwidthMeter.Builder(context).build()

  val loadControl = DynamicLoadControl(initialConfig = bufferConfig(options))

  val mediaFactory =
    MediaFactory(
      context,
      cache,
      options.retryPolicy,
      onLoadFailure = onLoadFailure,
      isCurrent = isCurrent,
      transferListener = bandwidthMeter,
      getRequestConfig = resolveMediaConfig,
    )

  val exoPlayer =
    ExoPlayer.Builder(context)
      .setRenderersFactory(renderer)
      .setBandwidthMeter(bandwidthMeter)
      .setHandleAudioBecomingNoisy(options.handleAudioBecomingNoisy)
      .setMediaSourceFactory(mediaFactory)
      .setStuckBufferingDetectionTimeoutMs(STUCK_BUFFERING_DETECTION_TIMEOUT_MS)
      .setWakeMode(
        when (options.wakeMode) {
          AndroidPlayerWakeMode.NONE -> C.WAKE_MODE_NONE
          AndroidPlayerWakeMode.LOCAL -> C.WAKE_MODE_LOCAL
          AndroidPlayerWakeMode.NETWORK -> C.WAKE_MODE_NETWORK
        }
      )
      .setLoadControl(loadControl)
      .setName("AudioBrowser")
      .build()

  try {
    configure(exoPlayer, options, channelMode)
  } catch (e: Throwable) {
    exoPlayer.release()
    throw e
  }

  return PlayerEngine(loadControl, mediaFactory, exoPlayer)
}

private fun configure(exoPlayer: ExoPlayer, options: PlayerSetupOptions, channelMode: ChannelMode) {
  exoPlayer.setAudioAttributes(
    AudioAttributes.Builder()
      .setUsage(C.USAGE_MEDIA)
      .setContentType(AndroidAudioContentTypeFactory.toMedia3(options.audioContentType))
      .build(),
    true, // handle audio focus
  )

  applyOffloadPreferences(exoPlayer, offloadPreferences(options.audioOffload, channelMode))
}

/**
 * The offload preferences for the setup's [setup] in [channelMode]. Offload skips the audio
 * processors, so the mixer would never run: offload stays off unless set up and in stereo.
 */
internal fun offloadPreferences(
  setup: AudioOffloadOptions?,
  channelMode: ChannelMode,
): AudioOffloadPreferences =
  if (setup == null || channelMode != ChannelMode.STEREO) AudioOffloadPreferences.DEFAULT
  else
    AudioOffloadPreferences.Builder()
      .setAudioOffloadMode(AudioOffloadPreferences.AUDIO_OFFLOAD_MODE_ENABLED)
      .setIsGaplessSupportRequired(setup.gaplessSupportRequired)
      .setIsSpeedChangeSupportRequired(setup.rateChangeSupportRequired)
      .build()

/** Writes [preferences] unless already set: every write makes ExoPlayer select the tracks again. */
internal fun applyOffloadPreferences(exoPlayer: ExoPlayer, preferences: AudioOffloadPreferences) {
  val current = exoPlayer.trackSelectionParameters
  if (current.audioOffloadPreferences == preferences) return
  // Assigning the field directly throws IllegalAccessError on ART, and mutating the getter's
  // snapshot never reaches the selector: go through the builder.
  exoPlayer.trackSelectionParameters =
    current.buildUpon().setAudioOffloadPreferences(preferences).build()
}
