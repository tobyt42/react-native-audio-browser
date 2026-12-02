package com.audiobrowser

import com.margelo.nitro.audiobrowser.LoopRange
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

/**
 * AudioBrowser.setLoopRange with no Player connected. AudioBrowser itself needs Nitro's native
 * library, so the test drives the command it delegates to.
 */
class LoopRangeCommandTest {
  @Test
  fun `setting a Loop Range with no player connected throws as iOS does`() {
    val error =
      assertThrows(IllegalArgumentException::class.java) {
        setLoopRangeOn(null, LoopRange(1.0, 2.0))
      }

    assertEquals("Loop Range requires an Active Track", error.message)
  }
}
