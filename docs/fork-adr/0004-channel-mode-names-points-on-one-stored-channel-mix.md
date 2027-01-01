# Channel Mode names points on one stored Channel Mix

**Status:** accepted.

The Player stores one number, the **Channel Mix**: a position from all-left (0)
through the source unchanged (0.5) to all-right (1). It plays a linear
crossfade, `(1 − p)·L + p·R`, in both ears. **Channel Mode** is no longer a
setting of its own. `setChannelMode('left' | 'stereo' | 'right')` sets the Mix
to 0, 0.5 or 1, and the reported mode is the name of the point the Mix sits on,
or `undefined` between them. One event carries both `{ mode, mix }`.

## Considered options

- **A mode with a fourth value, `'blend'`, plus a level used only in that
  mode.** Rejected: the Player would hold two values that can disagree
  (`'left'` with a level of 0.3). Every platform and the event would need a
  rule for which one wins.
- **Widen `ChannelMode` to `'stereo' | 'left' | 'right' | number`.** Rejected:
  Nitro maps that to a variant, which it advises against, and every caller
  would have to narrow the type.
- **Report the nearest named point between them.** Rejected: an app would show
  "Left" for a Mix that still plays 30% right.
- **Equal-power crossfade.** Rejected: its weights add up to about 1.41 at the
  middle, so correlated material can clip and play louder than the source. The
  linear crossfade cannot clip, and its ends match the earlier `'left'` and
  `'right'` sample for sample.

## Consequences

- **`getChannelMode()`, `useChannelMode()` and the event's `mode` can be
  `undefined`.** That is the one change existing callers see.
- **The centre is special.** Only exactly 0.5 plays the source unchanged and,
  on Android, leaves offload on. Positions just off the centre play near-mono.
  A set within 0.001 of 0, 0.5 or 1 is stored as that point, so adding up float
  steps cannot miss the centre. Values outside the range are clamped, and NaN
  throws.
- **A set that leaves the stored Mix unchanged emits nothing.** A drag sends
  many sets, and repeats must not re-render every listener.
- **A change fades from the old weights to the new ones**, across one buffer
  on native and through a short ramp on web, so a dragged slider does not
  click. A change into or out of the centre switches at once.
- Everything [Fork ADR 0002](0002-channel-mode-processing-requires-explicit-opt-in.md)
  and [ADR 0016](../adr/0016-channel-mode-rides-a-tap-on-the-ios-player.md)
  say about Channel Mode applies to the Mix: the `audioProcessing` opt-in, iOS
  HLS playing stereo, and Remote Outputs playing the source unchanged.

Spec: [#52](https://github.com/tobyt42/react-native-audio-browser/issues/52).
