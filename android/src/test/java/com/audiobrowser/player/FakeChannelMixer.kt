package com.audiobrowser.player

import androidx.annotation.OptIn
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer

/** Records the Mix the Player gives it. Inactive in the sink, so no audio reaches it. */
@OptIn(UnstableApi::class)
internal class FakeChannelMixer : BaseAudioProcessor(), ChannelMixer {
  override var mix: Double = 0.5

  override fun queueInput(inputBuffer: ByteBuffer) = error("inactive: no audio reaches it")
}
