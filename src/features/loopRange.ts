import { nativeBrowser } from '../native'
import { NativeUpdatedValue } from '../utils/NativeUpdatedValue'
import { useNativeUpdatedValue } from '../utils/useNativeUpdatedValue'

/** A section of the Active Track, in seconds, that repeats by seeking back. */
export type LoopRange = { start: number; end: number }

/** The current Loop Range, or undefined after a clear. */
export type LoopRangeChangedEvent = { range?: LoopRange }

/** Replaces the Loop Range without moving playback. */
export function setLoopRange(range: LoopRange): void {
  nativeBrowser.setLoopRange(range)
}

/** Returns the Loop Range exactly as it was set. */
export function getLoopRange(): LoopRange | undefined {
  return nativeBrowser.getLoopRange()
}

/** Clears the Loop Range, returning whether one was set. */
export function clearLoopRange(): boolean {
  return nativeBrowser.clearLoopRange()
}

/** Fires on each set, clear and automatic clear. */
export const onLoopRangeChanged =
  NativeUpdatedValue.emitterize<LoopRangeChangedEvent>(
    (cb) => (nativeBrowser.onLoopRangeChanged = cb)
  )

/** Returns the current Loop Range and follows native changes. */
export function useLoopRange(): LoopRange | undefined {
  return useNativeUpdatedValue(getLoopRange, onLoopRangeChanged, 'range')
}
