import { nativeBrowser } from '../../native'
import { NativeUpdatedValue } from '../../utils/NativeUpdatedValue'
import { useNativeUpdatedValue } from '../../utils/useNativeUpdatedValue'

// MARK: - Types

/**
 * The selected source channels, applied when audio processing is enabled and
 * the source/output supports it:
 * - `'stereo'`: the source unchanged.
 * - `'left'`: only the left channel, in both ears as centred mono.
 * - `'right'`: only the right channel, in both ears as centred mono.
 */
export type ChannelMode = 'stereo' | 'left' | 'right'

/** Event data for a change to the stored Channel Mix. */
export interface ChannelModeChangedEvent {
  /** The named point, or undefined between 0, 0.5 and 1. */
  mode: ChannelMode | undefined
  /** The stored Channel Mix, from 0 (left) through 0.5 (unchanged) to 1 (right). */
  mix: number
}

// MARK: - Getters

/**
 * Gets the selected channel mode, even when processing is unavailable.
 * `'stereo'` initially; undefined when the Mix is between the named points.
 */
export function getChannelMode(): ChannelMode | undefined {
  return nativeBrowser.getChannelMode()
}

// MARK: - Setters

/**
 * Sets the Channel Mix to the named point: left = 0, stereo = 0.5, right = 1.
 * It stays through track and queue changes, stop and
 * reset. A mode set before `setupPlayer` is kept, reported and applied once
 * the player is set up with `audioProcessing: true`, where supported. The library does not save it: an app that wants it to
 * survive a relaunch sets it again itself.
 * @param mode - The channel mode to set
 * @remarks With processing enabled on Android, a mode other than `'stereo'` turns `audioOffload` off
 * while it is set, as offload skips the processing the mode needs.
 */
export function setChannelMode(mode: ChannelMode): void {
  nativeBrowser.setChannelMode(mode)
}

// MARK: - Event Callbacks

/**
 * Emits { mode, mix } each time the stored Channel Mix changes. Subscribe with
 * `onChannelModeChanged.addListener(cb)`, which returns an unsubscribe
 * function.
 */
export const onChannelModeChanged =
  NativeUpdatedValue.emitterize<ChannelModeChangedEvent>(
    (cb) => (nativeBrowser.onChannelModeChanged = cb)
  )

// MARK: - Hooks

/**
 * Hook that returns the current channel mode and updates when it changes.
 * @returns The current channel mode
 */
export function useChannelMode(): ChannelMode | undefined {
  return useNativeUpdatedValue(getChannelMode, onChannelModeChanged, 'mode')
}

/** Gets the stored Channel Mix, even when processing cannot apply it. Defaults to 0.5. */
export function getChannelMix(): number {
  return nativeBrowser.getChannelMix()
}

/**
 * Sets the Channel Mix: 0 is all-left, 0.5 is the source unchanged, and 1 is
 * all-right. Other positions play (1 − mix)·L + mix·R in both ears. NaN throws;
 * values outside 0–1 clamp, and values within 0.001 of 0, 0.5 or 1 snap there.
 * The Mix survives track and queue changes, stop and reset, including a set
 * before setup. It is not saved across launches. Processing requires
 * `setupPlayer({ audioProcessing: true })` and a supported source/output.
 */
export function setChannelMix(mix: number): void {
  nativeBrowser.setChannelMix(mix)
}

/** Follows the stored Mix through the same event as useChannelMode. */
export function useChannelMix(): number {
  return useNativeUpdatedValue(getChannelMix, onChannelModeChanged, 'mix')
}
