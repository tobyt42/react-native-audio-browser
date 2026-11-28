---
description: 'Play only the left or right channel of a stereo source, in both ears, with setChannelMode, getChannelMode, onChannelModeChanged and useChannelMode.'
---

# Channel Mode

**Channel Mode** chooses which stereo channel or channels of the source the
player plays. A rehearsal track that puts one voice part on the left channel
and the accompaniment on the right is the typical case: a singer hears only
their part, or only the rest so they can sing their part over it.

A [`ChannelMode`](/api/features/playback/#channelmode) is one of three values:

| Mode       | What plays                                            |
| ---------- | ----------------------------------------------------- |
| `'stereo'` | The source unchanged. The player starts in this mode. |
| `'left'`   | Only the left channel, in both ears as centred mono.  |
| `'right'`  | Only the right channel, in both ears as centred mono. |

A mono source plays the same in every mode. A source with more than two
channels uses its first two as left and right.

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

On Android and iOS, call it after `setupPlayer` resolves: a call before that
is ignored and `getChannelMode()` returns `'stereo'`.

## Where it applies

The mode applies only to playback on the device. Android Auto plays on the
phone, so the mode applies there too.

A [Remote Output](/guide/audio-output#remote-outputs-android) (Cast, Sonos)
plays the source unchanged. While one plays, the player keeps the mode and
`getChannelMode()` still returns it, and it applies again as soon as playback
returns to the phone. No API reports whether the mode currently applies.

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
event is a param object, `{ mode }`:

```ts
import { onChannelModeChanged } from 'react-native-audio-browser'

const unsubscribe = onChannelModeChanged.addListener(({ mode }) => {
  console.log('Channel Mode is now', mode)
})
```

## Saving the mode

The library does not save the mode, and restoring a playback session does not
change it. If your app wants the choice to survive a relaunch, save it
yourself and set it again after `setupPlayer`:

```ts
await setupPlayer()
setChannelMode(await loadSavedChannelMode())
```
