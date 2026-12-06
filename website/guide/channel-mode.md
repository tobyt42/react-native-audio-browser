---
description: 'Blend left and right with Channel Mix, keep the source unchanged at the centre, and follow the setting with getters, hooks and events.'
---

# Channel Mode and Channel Mix

**Channel Mix** blends the first two source channels. For a rehearsal track
with one voice part on the left and the accompaniment on the right, a Mix of
0.3 plays 70% of the part and 30% of the accompaniment, in both ears.

[`setChannelMix`](/api/features/playback/#setchannelmix) takes a number from
0 (all-left) through 0.5 (the source unchanged) to 1 (all-right).
[`getChannelMix`](/api/features/playback/#getchannelmix) returns the stored
value; the initial Mix is 0.5.

```ts
import { getChannelMix, setChannelMix } from 'react-native-audio-browser'

setChannelMix(0.3)
getChannelMix() // 0.3
```

Every position except exactly 0.5 plays the linear crossfade
`(1 − mix)·L + mix·R` in both ears as centred mono. Its weights add to 1,
so it cannot clip or exceed the louder input sample. Exactly 0.5 passes the
source through unchanged, preserving stereo and every source channel.
**Moving just off the centre jumps to near-mono**; it is not stereo balance
or panning. Other changes fade across one buffer on native and through a
short ramp on web. A change into or out of the centre switches at once.

Values outside 0–1 clamp. Values within 0.001 of 0, 0.5 or 1 snap to that
point, including the boundary. NaN throws without changing the Mix. Setting
the same normalized value emits no event.

**Channel Mode** names three points on the same stored Mix. Existing
[`setChannelMode`](/api/features/playback/#setchannelmode) calls keep working:

| Mode       | Mix | What plays                                            |
| ---------- | --- | ----------------------------------------------------- |
| `'left'`   | 0   | Only the left channel, in both ears as centred mono.  |
| `'stereo'` | 0.5 | The source unchanged.                                 |
| `'right'`  | 1   | Only the right channel, in both ears as centred mono. |

[`getChannelMode`](/api/features/playback/#getchannelmode) and
[`useChannelMode`](/api/features/playback/#usechannelmode) return `undefined`
between these points. A mono source plays the same at every Mix. A source
with more than two channels blends only its first two and silences the rest
away from the centre.

## Opt in at setup

Enable processing explicitly on every platform with
[`setupPlayer`](/api/features/player/#setupplayer):

```ts
await setupPlayer({ audioProcessing: true })
```

The default is `false`. Without opt-in, selecting a Mix stores and reports
it but playback remains unchanged: no Channel Mode processor, tap, Web Audio
graph, or extra audio-track discovery is needed. The getters, events and hooks
always describe the stored Mix and its derived mode; there is no API for whether it is applied.

### Migration

Native apps using Channel Mode must now pass `audioProcessing: true`. Web
apps must replace `web: { audioProcessing: true }` with the top-level option;
the old field and empty `web` setup bag are removed without an alias.

Each native setup applies its supplied flag; omitting it on a later setup
means `false`. Existing setup behavior still applies: Android preserves its
playback state during reconstruction, while iOS replaces its player and
clears its queue. The stored Mix survives either setup. Web fixes the flag
on the first successful setup for that player instance, in either direction.
Reset retains the flag and stored Mix; disposal releases graph resources,
and a fresh web instance may choose a different value.

::: warning HLS on iOS
On iOS, an HLS source (`.m3u8`) ignores Channel Mix and always plays in
stereo: AVPlayer does not let an app process HLS audio. The Mix stays set
and applies again when a progressive file (mp3, m4a) plays.
:::

### Audio formats

The Mix applies to audio the device decodes. Audio it does not decode plays
unchanged:

- **Android:** the player decodes to PCM, and every linear PCM format (8-,
  16-, 24- and 32-bit integer, and float) reaches Channel Mode. Encoded audio
  the device sends on undecoded, such as Dolby (AC-3, E-AC-3) passed through
  to an HDMI receiver, plays unchanged.
- **iOS:** the mode applies to 32-bit float audio with one buffer per
  channel. If AVPlayer hands the library's audio tap any other format, the
  source plays unchanged.

## Setting the mode

Set it with
[`setChannelMode`](/api/features/playback/#setchannelmode) and read it back,
synchronously, with
[`getChannelMode`](/api/features/playback/#getchannelmode):

```ts
import { getChannelMode, setChannelMode } from 'react-native-audio-browser'

setChannelMode('left')
getChannelMode() // 'left'
```

The mode is a setting of the player, not of a track. It stays when the next
track starts, when you replace the queue, and through `stop()` and `reset()`.

You can set it before `setupPlayer` too, on every platform: `getChannelMode()`
returns it and `onChannelModeChanged` reports it at once, and the player
applies it after opted-in setup when the source/output supports processing.

## Where it applies

The Mix applies only to playback on the device. Android Auto plays on the
phone, so the mode applies there too.

A [Remote Output](/guide/audio-output#remote-outputs-android) (Cast, Sonos)
plays the source unchanged. While one plays, the player keeps the Mix and
`getChannelMix()` still returns it, and it applies again as soon as playback
returns to the phone. No API reports whether the mode currently applies.

### Audio offload (Android)

Audio offload skips the audio processing that Channel Mode needs. With
processing enabled, while the Mix is not exactly 0.5, the player turns
[`audioOffload`](/guide/configuration#android-options-android) off. When the Mix
returns to 0.5, the offload preferences from setup apply again. Without
`audioOffload` in setup, Channel Mode never turns offload on. Disabled
processing leaves offload policy unchanged for every selected mode.

Switching between `'stereo'` and another mode while offload is in use makes
the player choose its audio tracks again, so the switch may not be seamless.

## Web

On web, Channel Mode needs the shared `audioProcessing` opt-in:

```ts
await setupPlayer({ audioProcessing: true })
```

With it on, playback always goes through a Web Audio graph, in every mode,
`'stereo'` included. The browser lets that graph hear a source from another
origin only when the source was fetched with CORS, so the player requests
every source with CORS. **Every source must then send CORS headers**
(`Access-Control-Allow-Origin`), even while the mode is `'stereo'`. A source
without them fails to load with a playback error. Many radio streams send no
CORS headers, so leave the option off in an app that plays them.

With it off, there is no graph and no CORS request, and `setChannelMode` only
stores and reports the mode: `getChannelMode()` and `onChannelModeChanged`
work as on the other platforms, but the audio does not change.

Stereo routes directly through the AudioContext, bypassing the mixing nodes.
Native opt-in retains an active Android processor (bulk copying stereo PCM)
and a separate tap for each eligible iOS progressive item, including stereo.
Mode switching adds no deliberate seek, reload or engine rebuild; Android
offload transitions retain their existing possible interruptions.

The option is fixed at the first successful `setupPlayer` call. The browser starts
the audio graph on the first play the user starts, as it does for any
autoplay-restricted audio.

## Keeping a control in sync

[`useChannelMode()`](/api/features/playback/#usechannelmode) returns the
current mode and re-renders when it changes, whoever changed it:

```tsx
import { setChannelMode, useChannelMode } from 'react-native-audio-browser'
import type { ChannelMode } from 'react-native-audio-browser'

const modes: ChannelMode[] = ['stereo', 'left', 'right']

function ChannelModePicker() {
  const mode = useChannelMode()
  return (
    <View style={{ flexDirection: 'row' }}>
      {modes.map((m) => (
        <Button
          key={m}
          title={m === mode ? `[${m}]` : m}
          onPress={() => setChannelMode(m)}
        />
      ))}
    </View>
  )
}
```

Outside React, subscribe with
[`onChannelModeChanged`](/api/features/playback/#onchannelmodechanged). Each
event is a param object, `{ mode, mix }`:

```ts
import { onChannelModeChanged } from 'react-native-audio-browser'

const unsubscribe = onChannelModeChanged.addListener(({ mode, mix }) => {
  console.log('Channel Mix is now', mix, 'named mode:', mode)
})
```

## Following and saving the Mix

[`useChannelMix()`](/api/features/playback/#usechannelmix) returns the stored
Mix and follows the same `onChannelModeChanged` event as `useChannelMode()`:

```tsx
import { setChannelMix, useChannelMix } from 'react-native-audio-browser'

function MixControl() {
  const mix = useChannelMix()
  return <Slider value={mix} onValueChange={setChannelMix} />
}
```

The Mix has the same lifetime as Channel Mode: it survives Track and queue
changes, stop and reset. A Mix set before setup is reported immediately and
applies after opted-in setup wherever supported. Remote Outputs (Cast,
Sonos) and AirPlay play the source unchanged; the stored Mix applies again
when local playback resumes. The library does not save it across launches,
and restoring a playback session does not change it. Save it in your app and
restore it at launch if wanted:

```ts
setChannelMix(await loadSavedChannelMix())
await setupPlayer({ audioProcessing: true })
```
