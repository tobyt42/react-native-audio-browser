# This fork

This repository is a fork of [react-native-audio-browser](https://www.npmjs.com/package/react-native-audio-browser). It is a permanent, published distribution: **upstream's latest stable release plus our Fork Patches**. The Choir app consumes it. [Fork ADR 0001](docs/fork-adr/0001-choir-consumes-a-published-fork-that-merges-upstream-stable-tags.md) records why.

Fork `main` is the release branch. It holds an upstream stable tag merged in, plus the Fork Patches. Upstream's `next` is never merged into it.

## Vocabulary

These terms describe the fork, not the player, so they live here and not in [`GLOSSARY.md`](GLOSSARY.md).

- **Upstream Base**: the upstream stable `v*` tag most recently merged into fork `main`. Today it is **v1.0.1**.
- **Fork Patch**: one change the fork carries on top of the Upstream Base. A Fork Patch can span several commits.
- **Patch Ledger**: the list of Fork Patches below, each with the status of its upstream PR: _not offered_, _open_, _rejected_ or _landed in vX.Y.Z_.

## Patch Ledger

Each commit's message gives the full reasoning. Upstream PRs are named by number only.

| Fork Patch                     | Upstream PR     | Status      |
| ------------------------------ | --------------- | ----------- |
| Channel Mode                   | upstream PR 536 | rejected    |
| Loop Range                     | upstream PR 537 | rejected    |
| Siri: resolve play-media items | upstream PR 534 | open        |
| Siri: play gate                | upstream PR 535 | open        |
| Git-install packaging          | upstream PR 538 | open        |
| iOS `togglePlayPause` command  | none            | not offered |

### Channel Mode

`setChannelMode('stereo' | 'left' | 'right')`, `getChannelMode()`, `onChannelModeChanged` and `useChannelMode()`. `'left'` and `'right'` play that side in both ears. Android uses an audio processor at the head of the audio sink, iOS an audio tap on each progressive item (HLS stays stereo, [ADR 0016](docs/adr/0016-channel-mode-rides-a-tap-on-the-ios-player.md)), and web a Web Audio graph behind `setupPlayer({ web: { audioProcessing: true } })`. Guide: [`website/guide/channel-mode.md`](website/guide/channel-mode.md).

- Commits: `f05ace4f` (library), `2cc7b040` (guide, glossary entry, ADR 0016), `1bd0bf39` (example app control and stereo test file).
- Upstream: upstream PR 536, closed as too specialised for core playback. Its review found defects that the fork fixes on its own.

### Loop Range

`setLoopRange({ start, end })`, `getLoopRange()`, `clearLoopRange()`, `onLoopRangeChanged` and `useLoopRange()` keep a repeating passage in the player. Android loops on a native position boundary, iOS on an engine boundary observer, web on a position check, so looping does not depend on JS progress events. It seeks back rather than clipping ([ADR 0017](docs/adr/0017-a-loop-range-seeks-back-rather-than-clipping.md)). Guide: [`website/guide/loop-range.md`](website/guide/loop-range.md).

- Commits: `bca9addf`, merged by `9588a151`.
- Upstream: upstream PR 537, closed as too specialised for core playback. Its review found defects that the fork fixes on its own.

### Siri: resolve play-media items

`MediaIntentHandler` gains `resolveMediaItemsForPlayMedia:withCompletion:`. Without it, Siri woke the app and then failed every play and resume request at slot resolution, before `handle` ran. The method passes the spoken item through unchanged (an empty item for resume), because matching happens in `handle`.

- Commits: `29e75450`, `e34b6fc0` (comment and ADR 0002 matched to the upstream PR).
- Upstream: upstream PR 534, open.

### Siri: play gate

A gate request kind `{ kind: 'play', tracks }`, asked of the resolver only: before a warm resume plays the current track, before a cold resume restores the persisted session, and before voice-search results replace the queue. A refusal is silent, and a throwing resolver refuses. Android does not ask play requests yet.

- Commits: `42cc5a9a`. It replaces `9cd5f576` and `52a744c7`, reverted by `70206aa5` and `2f9b6486`.
- Upstream: upstream PR 535, open.

### Git-install packaging

`prepack` builds `lib/`, because Yarn 2 and later pack a git dependency with `yarn pack` and never run `prepare`. `files` lists `android/src/**` instead of `android/src`, because Yarn's pack left the plain entry's Kotlin sources out. The npm package does not need this patch, but it does no harm.

- Commits: `8ac896ca`, `f98a2a71`.
- Upstream: upstream PR 538, open.

### iOS `togglePlayPause` command

A single click on EarPods or a one-button Bluetooth remote sends iOS's `togglePlayPause` remote command, which v1.0.1 ignores. The patch adds a `.togglePlayPause` remote command, maps it to `MPRemoteCommandCenter.togglePlayPauseCommand`, and enables it whenever the play or pause capability is not `false`. A click pauses when the player is playing and plays otherwise, through the existing remote play and pause callbacks. Android's media session already handles headset clicks.

- Commits: `c110cc46`.
- Upstream: not offered. Upstream's `next` has its own `togglePlayPause` command, with a different callback shape. When an upstream stable tag ships it, the merge takes upstream's version and this entry becomes _landed in vX.Y.Z_.

## Releases

_Stub. The release pipeline ticket fills this in._

CI publishes releasable pushes to `main` to npm as `@tobyt/react-native-audio-browser`, with the fork's own semver and tags named `tobyt-v<version>`. `package.json` on `main` stays identical to upstream's: the fork's name, repository and version are applied only inside the release runner.

## Merging upstream

Fork `main` takes upstream changes by merging upstream stable `v*` tags, never by rebasing and never from upstream `next`. Published `tobyt-v*` tags hang off `main`'s history, so `main` is never rewritten. A weekly check opens a "Merge upstream vX.Y.Z" issue for each new stable tag, and the [merge-upstream skill](.claude/skills/merge-upstream/SKILL.md) does the merge in a PR that closes it.

The Patch Ledger decides each conflict:

- _open_, and the tag ships the upstream PR: take upstream's version, keep the patch's behaviour tests green, and mark it _landed in vX.Y.Z_.
- _open_ but not shipped, _rejected_ or _not offered_: keep ours, adapted to the new base.
- `package.json`: take upstream's, because the fork's identity is applied at publish time.

The merge PR runs the full local suite, sets the Upstream Base above, and removes landed patches from the README's "How this fork differs". A fix that upstream has only on `next` comes in by cherry-pick instead, as a new Fork Patch with its own Ledger entry; the same skill covers that.

## Upstream check

The [Upstream check workflow](.github/workflows/fork-upstream-check.yml) runs every Monday and on manual dispatch. It compares upstream's tags with the `v*` tags `main` has merged, using [`scripts/upstream-check.ts`](scripts/upstream-check.ts), which ignores pre-release tags and the fork's own `tobyt-v*` tags. When upstream's newest stable tag is not merged, it opens an issue "Merge upstream vX.Y.Z", labelled `ready-for-agent`, that points to the merge-upstream skill. It opens one issue per tag: if an issue with that exact title exists, open or closed, it opens none.

## Offering a patch upstream

A Fork Patch is offered upstream case by case. The [merge-upstream skill](.claude/skills/merge-upstream/SKILL.md) ports it onto a clean `upstream/<slug>` branch off upstream `next`, reworks it to upstream's conventions, and opens a draft PR there for review. The patch's Ledger entry then records the PR as _open_; it becomes _rejected_ if upstream closes the PR, or _landed in vX.Y.Z_ when a merged stable tag ships it.
