# A native recording lease coordinates the host recorder

**Status:** proposed.

A host may capture its microphone while AudioBrowser plays a guide. The capture
must follow pause and resume while JavaScript is suspended. Lock-screen, headset,
CarPlay and Android Auto commands must not replace the guide, seek, change speed,
repeat or edit the queue during a linked capture. JavaScript event observers
cannot enforce that: native callers and automatic queue advancement bypass them.

A native recording lease therefore protects the common Player mutation boundary,
with an additional guard on Android's session ForwardingPlayer. A linked lease
suspends Loop Range without seeking, holds at the guide's end before queue
advance/repeat, and restores the range after capture. Volume and Channel Mode stay
available. An unlinked microphone capture holds only iOS audio-session ownership.

The host retains ownership of microphone permissions, recording, files, foreground
service and notifications. The lease creates no additional audio focus or media
session. iOS stops scheduling audio-session release and applying playback category
while capture owns the session; the host sets and restores its recording category.

The native host contract uses synchronous main-thread notifications on iOS and a
main-looper native entry point on Android. Playback state follows actual output, buffering and suppression/recovery natively,
without JavaScript. Capture snapshots include identity for validation before input
starts. Read-only overlay snapshots take no capture lease; conditional local gain
restoration uses current identity and a compare-and-set to preserve later edits. The exact contract is in the recording guide. Runtime support detection
lets hosts refuse linked capture safely on an older installed player binary.

Android route delay is an estimate from the actual guide AudioTrack's public
presentation timestamp and playback-head clock. It is unavailable when the system
has no valid sample. Buffer size and a guessed Bluetooth constant are not latency.
Physical devices still decide route accuracy and synchronization quality.

This is a fork-only integration for Choir's device-local takes. It changes no
TypeScript/Nitro API, and has not been offered upstream.
