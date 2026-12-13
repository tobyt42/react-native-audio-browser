# Native microphone recording alongside playback

The fork supports a native host recorder without creating a second media session.
It does not record audio itself. The host must start its microphone service from a
foreground user action, select the microphone and output route, keep capture files
recoverable, and finalize capture on interruptions.

A session has `active` (microphone capture exists, even while paused) and `linked`
(capture belongs to the current guide). Only a linked session refuses timeline and
queue mutations. The lease remains active across pause and releases after capture
ends. Volume, Channel Mode, play and pause remain available. The guide stops at its
end before repeat or automatic queue advancement; the host receives `ended` and
saves the take. An existing Loop Range is suspended and restored after capture.

## iOS native contract

Check `NSClassFromString("RNABRecordingSessionLease")` before offering linked
capture. Post `AudioBrowserRecordingSession` with Boolean `active` and `linked`
values in `userInfo`, synchronously on the main thread, before starting capture.
Post `active: false, linked: false` on every terminal path, including startup failure.
The host owns `AVAudioSession.playAndRecord` and its input/category options while
active; the player leaves that category and activation alone.

Observe `AudioBrowserRecordingPlayback` on the main queue. Its `userInfo.state` is
`playing`, `paused` or `ended`. Pause/resume the recorder or finalize it accordingly.
The host should not depend on delivery to JavaScript for these actions.

Immediately before native recording starts, post `AudioBrowserRecordingSnapshot`
with an `NSMutableDictionary` as `object`. On return it contains
`startPositionSeconds`, `playbackSpeed` and `playing` (`1` or `0`) from the locked
guide. A missing snapshot refuses linked capture. This avoids microphone permission
prompts and native recorder/service startup making a JavaScript timestamp stale.
Record output delay from `AVAudioSession.outputLatency` after setting the route.

## Android native contract

Detect `com.audiobrowser.player.RecordingSessionLease`. Call its public static
`setSession(Context, active, linked)` before capture; it synchronizes with the main
looper.
Release the session on every terminal or failed-start path.

Register a non-exported receiver for package-scoped
`com.audiobrowser.RECORDING_PLAYBACK` broadcasts. Its `state` extra has the same
three values as iOS. It never needs a running JavaScript timer.

Call static `captureSnapshot()` on the main looper immediately before native
recording begins. It returns the same three numeric fields as iOS, or null without
a linked lease. The class and entry points are kept under code shrinking.

`outputDelayMillis()` returns a nullable estimate from the actual guide AudioTrack's
system presentation timestamp and playback-head clock. It returns null while idle,
when the route supplies no timestamp or when the sample is invalid. It handles
32-bit head wraparound and rejects old or implausible measurements. This is an
estimate, not a guarantee about all Bluetooth hardware. Do not substitute allocated
buffer duration, or store a guessed zero when the system cannot measure the route.

## Verification

Native Player tests protect queue, seek, speed, repeat and external-controller
mutations, including the direct CarPlay queue-selection boundary on iOS. Swift
checks guide end before advancement/repeat; Android checks command availability and
system-clock arithmetic. Real devices must still verify pause/resume, a locked
screen, headset and CarPlay controls, Bluetooth routing and alignment, and capture
through interruptions. The host also needs tests with its real recorder/service.
