package com.audiobrowser

import com.audiobrowser.player.LOOP_RANGE_REQUIRES_ACTIVE_TRACK
import com.audiobrowser.player.Player
import com.margelo.nitro.audiobrowser.LoopRange

/**
 * AudioBrowser.setLoopRange on the connected [player]. With none there is no Active Track to loop,
 * so it throws as iOS does, rather than dropping the call as other commands do.
 */
internal fun setLoopRangeOn(player: Player?, range: LoopRange) {
  requireNotNull(player) { LOOP_RANGE_REQUIRES_ACTIVE_TRACK }.setLoopRange(range)
}
