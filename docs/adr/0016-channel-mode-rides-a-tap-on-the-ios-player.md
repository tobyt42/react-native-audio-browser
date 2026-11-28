# Channel Mode rides a tap on the iOS player

**Status:** accepted

On iOS, **Channel Mode** is applied by an `MTAudioProcessingTap` on the AVPlayer item's audio mix. The playback stack does not move to AVAudioEngine. AVPlayer gives a tap no audio for HLS, so on iOS Channel Mode has no effect on an HLS source. The mode stays set and applies again when a progressive file (mp3, m4a) plays.

## Considered options

- **Move playback to AVAudioEngine** — rejected. It would rebuild everything the **PlayerEngine** gets from AVPlayer: streaming, HLS, buffering, AirPlay and now playing. That is a very large change for one setting.
- **A tap on the AVPlayer item (chosen)** — a small change inside the engine. It costs Channel Mode on HLS, which the current use (choir rehearsal tracks, served as files) does not need.

## Consequences

- **Each item that loads needs its own tap.** An item that loads without one plays in stereo, whatever the mode.
- **An HLS source plays in stereo on iOS, but follows Channel Mode on Android and web.** The public docs must say so. If Channel Mode is needed on HLS later, the only way is to leave AVPlayer, and that reopens this decision.
