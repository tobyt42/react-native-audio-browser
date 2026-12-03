package com.audiobrowser.model

import com.margelo.nitro.audiobrowser.NativeSetupPlayerOptions
import com.margelo.nitro.audiobrowser.RemoteOutputsOptions
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlayerSetupOptionsTest {
  private fun setup(remoteOutputs: RemoteOutputsOptions? = null, audioProcessing: Boolean? = null) =
    NativeSetupPlayerOptions(
      android = null,
      ios = null,
      audioProcessing = audioProcessing,
      options = null,
      autoUpdateNowPlayingMetadata = null,
      nowPlayingMetadataFormatter = null,
      playWhenReady = null,
      repeatMode = null,
      retry = null,
      keepSessionAliveOnError = null,
      remoteOutputs = remoteOutputs,
    )

  @Test
  fun `each setup applies audio processing with an omitted default of false`() {
    val options = PlayerSetupOptions()
    assertEquals(false, options.audioProcessing)
    for (value in listOf(true, false, true, null)) {
      options.update(setup(audioProcessing = value))
      assertEquals(value == true, options.audioProcessing)
      assertEquals(value == true, options.engineOptions().audioProcessing)
    }
  }

  @Test
  fun `a setup that leaves remote outputs out turns them off`() {
    val options = PlayerSetupOptions()
    val sonos = RemoteOutputsOptions(cast = null, castReceiverApplicationId = null, sonos = true)

    options.update(setup(sonos))
    assertEquals(sonos, options.remoteOutputs)

    options.update(setup(null))
    assertNull(options.remoteOutputs)
  }
}
