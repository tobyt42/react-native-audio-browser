# Native playback coordination supports a host recorder

**Status:** proposed.

Choir records a microphone take while AudioBrowser plays a guide. The take must
follow playback when JavaScript is suspended. System media commands and automatic
queue advancement reach the native player directly, so a JavaScript-only take
session cannot protect the playback timeline.

The native Player owns temporary playback restrictions: lock timeline and queue
mutations, hold at the active item's end, and require a local output for an
operation using the player's clock. These are native playback capabilities. A
hold at item end suspends Loop Range and restores it on release while the local
guide remains valid. Volume and Channel Mode remain available. Native playback
activity reports pause, recovery and end; a remote handover or player replacement
terminates a local-output-dependent operation. Restrictions belong to one Player
and are never inherited by its successor. During a timeline lock Android defers
engine reconfiguration until release.

An independent typed playback access interface provides coherent snapshots and
identity-conditional local gain for overlays, without taking restrictions. A thin
recording adapter translates Choir's existing active/linked requests, typed
snapshots and activity into its native notification/reflection protocol. This
keeps the host's existing binary integration while concentrating its protocol in
one place on each platform.

The host owns microphone permissions, routing, recording, files, service and
interruption recovery. RNAB creates no second media session or audio focus. On
iOS the host holds the app-wide audio session independently of the current Player;
RNAB defers category and activation changes while it is held and reapplies its
latest configuration after release.

Android's existing `audioProcessing` opt-in selects the custom sink. Only that
sink observes its own AudioTrack for a nullable presentation-time delay estimate.
Unrestricted playback without audio processing uses the upstream renderer and
sink. Rebuilding the engine creates a new timing observer, and receiver playback,
idle playback and unavailable measurements return no delay. Buffer size and an
assumed Bluetooth constant are not measurements. Acoustic synchronisation still
requires physical-device verification.

This is a fork-only integration, with no change to the TypeScript/Nitro API. See
[the native host contract](../../website/guide/native-recording.md).
