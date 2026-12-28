---
description: 'Connect a native microphone recorder to guide playback, protect its timeline and read native playback timing without JavaScript.'
---

# Native microphone recording alongside playback

The fork supports a native host recorder without creating a second media session.
It does not record audio itself. The host must start its microphone service from a
foreground user action, select the microphone and output route, keep capture files
recoverable, and finalize capture on interruptions.

The recording adapter maps host requests onto temporary native playback restrictions
and an iOS audio-session hold. The Player owns the restrictions; the host owns
the recording lifecycle and policy.

A session has `active` (microphone capture exists, even while paused) and `linked`
(capture belongs to the current guide). Only a linked session refuses timeline and
queue mutations. The lease remains active across pause and releases after capture
ends. Volume, Channel Mode, play and pause remain available. The guide stops at its
end before repeat or automatic queue advancement; the host receives `ended` and
saves the take. An existing Loop Range is suspended and restored after capture
while the local guide remains valid. A replacement Player ends the linked lease
without inheriting its restrictions. The host must still release its audio-session
hold on every terminal path.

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
`startPositionSeconds`, `playbackSpeed`, actual-output `playing` (`1` or `0`),
`nativeTrackID`, `state`, `positionClock`, local-engine `volume` and `localOutput`
(`1` or `0`) from the locked guide. A missing snapshot refuses linked capture. This avoids microphone permission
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
recording begins. It returns the same fields as iOS, or null without
a linked lease. The class and entry points are kept under code shrinking.

Android timing observation is enabled through the existing `setupPlayer({ audioProcessing: true })` opt-in to the custom audio sink. With audio processing
disabled, the upstream renderer and sink are used and timing observation is unavailable.
Each engine owns its timing observer.

`outputDelayMillis()` returns a nullable estimate from that engine's AudioTrack's
system presentation timestamp and playback-head clock. It returns null during receiver playback, while idle,
when the route supplies no timestamp or when the sample is invalid. It handles
32-bit head wraparound and rejects old or implausible measurements. This is an
estimate, not a guarantee about all Bluetooth hardware. Do not substitute allocated
buffer duration, or store a guessed zero when the system cannot measure the route.

## Atomic capture identity and clocks

The host copies the intended native track ID before requesting service startup.
After acquiring the native lease, its capture-start snapshot must match that ID
before the microphone starts. Reject a mismatch instead of pairing the new guide's
time with the previous guide's song/checksum. The app's native adapter validates
this handshake, removes its transient expected ID and journals corrected timing.
It acquires no JavaScript pre-start native lease that could leak on cancellation.

Capture signals follow actual output. Buffering and transient focus suppression
pause capture even when play intent stays true; actual output recovery resumes it
without another Play command. Neither a JavaScript intent observer nor a native
intent getter is a substitute for those transitions. `playing` in each snapshot
has these same actual-output semantics.

`positionClock: presentation` on Android identifies Media3's presentation-corrected
position; do not apply `outputDelayMillis` to it a second time. iOS reports
`positionClock: player`, because the AVPlayer clock's relationship to acoustic
latency is not established by this bridge. Preserve its route delay separately;
hardware alignment still needs verification rather than a guessed Bluetooth value.

Linked capture snapshots reject nonlocal outputs (Cast, Sonos and AirPlay); a
receiver clock cannot be paired with the phone microphone and output delay. The
host must refuse linked capture, while ordinary rehearsal recording stays available.
A switch to a receiver during a linked lease emits a single `ended` event and
invalidates capture snapshots for that lease, even if playback later returns to
the phone. A replacement Player has the same terminal semantics. The host must
finalize and release the lease; further native playback events cannot resume it.

## Read-only overlay playback and conditional gain

A native overlay may read timing without taking a microphone lease: post
`AudioBrowserPlaybackSnapshot` on iOS with an `NSMutableDictionary` object, or call
static `playbackSnapshot()` on Android's main looper. The fields match the capture
snapshot. Reading never activates capture or locks guide controls. Refuse overlay
mixing when `localOutput` is zero (Cast, Sonos or AirPlay).

Guide gain is separate from device/system volume. On iOS post
`AudioBrowserPlaybackVolume` with an `NSMutableDictionary` object containing
`nativeTrackID` and `volume` (finite, 0–1); the reply's `applied` Boolean reports
whether the current identity matched. On Android call static
`setPlaybackVolume(expectedNativeTrackID, volume, expectedCurrentVolume)` on main.
Pass null for the last argument to apply a normal local mix value. The iOS optional
equivalent is an `expectedCurrentVolume` dictionary key.

Cleanup uses that optional expected-current gain as a compare-and-set, within
0.000001 for Float roundoff. Read the current guide identity again after a queue
jump; an old ID is refused. Restore only if the local engine still has the last
mix gain, preserving later unrelated volume edits. A conditional restore may run
while Cast/Sonos/AirPlay is selected: it restores the parked local ExoPlayer (or
the iOS guide engine), never an Android receiver or the system/device volume.
Android snapshots deliberately return the local engine's gain on remote routes,
so a later return to local output cannot inherit an abandoned attenuation.

## Verification

Native Player tests protect queue, seek, speed, repeat and external-controller
mutations, including the direct CarPlay queue-selection boundary on iOS. Swift
checks guide end before advancement/repeat; Android checks command availability and
system-clock arithmetic. Real devices must still verify pause/resume, a locked
screen, headset and CarPlay controls, Bluetooth routing and alignment, and capture
through interruptions. The host also needs tests with its real recorder/service.
