# Channel Mode processing requires explicit opt-in

**Status:** accepted.

Channel Mode must impose no processing resources or extra loading work on apps
that never use it. The fork uses one top-level `setupPlayer({ audioProcessing:
true })` option, default false, replacing `web.audioProcessing` without an alias.
Selection remains available independently of whether processing can apply it.

Native setup applies the supplied flag each time; omission disables processing.
Web fixes availability on the first successful setup because a media element
cannot regain direct output after becoming a Web Audio source. Reset retains
configuration; disposal releases the graph; a new web instance can differ.

After native opt-in, Android keeps its processor active and bulk-copies stereo
PCM. iOS retains a separate tap and audio-track discovery for each eligible
progressive item, including stereo. Web retains its AudioContext and CORS
requirement even when stereo bypasses mixing nodes. Lazy native attachment or
forced seeks/reloads for mode changes would risk interruptions, so they are
not part of this decision. Existing enabled Android offload transitions remain
and may interrupt playback; disabled selection never changes offload policy.

iOS HLS, unsupported formats and Remote Outputs keep their existing limitations.
[ADR 0016](../adr/0016-channel-mode-rides-a-tap-on-the-ios-player.md) records the
iOS tap/HLS choice; ADR 0017 concerns Loop Range, not tap swapping. There is no
separate audio-tap feature. This decision is fork-only and will not be offered
upstream again.

Implementation graph: [#46](https://github.com/tobyt42/react-native-audio-browser/issues/46)
provides the shared contract, generated bindings and web migration;
[#47](https://github.com/tobyt42/react-native-audio-browser/issues/47) and
[#48](https://github.com/tobyt42/react-native-audio-browser/issues/48) complete
native gating. The cross-platform guarantee requires all three tickets.
