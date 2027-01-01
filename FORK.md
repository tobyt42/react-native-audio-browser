# This fork

This repository is a fork of [react-native-audio-browser](https://www.npmjs.com/package/react-native-audio-browser). It is a permanent, published distribution: **upstream's latest stable release plus our Fork Patches**. The Choir app consumes it. [Fork ADR 0001](docs/fork-adr/0001-choir-consumes-a-published-fork-that-merges-upstream-stable-tags.md) records why.

Fork `main` is the release branch. It holds an upstream stable tag merged in, plus the Fork Patches. Upstream's `next` is never merged into it.

## Vocabulary

These terms describe the fork, not the player, so they live here and not in [`GLOSSARY.md`](GLOSSARY.md).

- **Upstream Base**: the upstream stable `v*` tag most recently merged into fork `main`. Today it is **v1.0.1**.
- **Fork Patch**: one change the fork carries on top of the Upstream Base. A Fork Patch can span several commits.
- **Patch Ledger**: the list of Fork Patches below, each with the status of its upstream PR: _not offered_, _open_, _rejected_, _merged to next_ (merged upstream, not yet in a stable tag) or _landed in vX.Y.Z_. A patch's section also lists its **upstream differences**: where the maintainer changed what we offered, each marked breaking or compatible for the fork's consumers.

## Patch Ledger

Each commit's message gives the full reasoning. Upstream PRs are named by number only.

| Fork Patch                     | Upstream PR     | Status         |
| ------------------------------ | --------------- | -------------- |
| Channel Mode                   | upstream PR 536 | rejected       |
| Loop Range                     | upstream PR 537 | rejected       |
| Native playback coordination   | —               | not offered    |
| Siri: resolve play-media items | upstream PR 534 | open           |
| Siri: play gate                | upstream PR 535 | open           |
| Git-install packaging          | upstream PR 538 | open           |
| iOS `togglePlayPause` command  | upstream PR 464 | merged to next |

### Channel Mode

`setChannelMix(mix)`, `getChannelMix()` and `useChannelMix()` blend left and right with a linear curve, `(1 − mix)·L + mix·R`, centred in both ears. The Mix runs from 0 (all-left) through exactly 0.5 (source unchanged) to 1 (all-right); moving just off the centre jumps to near-mono. Channel Mode names these three points on the one stored Mix: existing `setChannelMode('stereo' | 'left' | 'right')` calls keep working; `getChannelMode()` and `useChannelMode()` return `undefined` between them. `onChannelModeChanged` reports `{ mode, mix }` only when the normalized Mix changes. [Fork ADR 0004](docs/fork-adr/0004-channel-mode-names-points-on-one-stored-channel-mix.md) records this choice.

Android uses an audio processor at the head of the audio sink, iOS an audio tap on each progressive item (HLS stays stereo, [ADR 0016](docs/adr/0016-channel-mode-rides-a-tap-on-the-ios-player.md)), and web a Web Audio graph behind `setupPlayer({ audioProcessing: true })`. The shared opt-in is recorded in [Fork ADR 0002](docs/fork-adr/0002-channel-mode-processing-requires-explicit-opt-in.md). Guide: [`website/guide/channel-mode.md`](website/guide/channel-mode.md).

- Commits: `f05ace4f` (library), `2cc7b040` (guide, glossary entry, ADR 0016), `1bd0bf39` (example app control and stereo test file), `75bbbca1`, `aa26bb3f` and `14ed45e5` (issue 57 repair, its record and pipeline tests).
- Upstream: upstream PR 536, closed as too specialised for core playback. Its review found defects that the fork fixes on its own.
- Repair, issue 57: with `audioProcessing: true`, Android stereo failed with "The source buffer is this buffer" when the Media3 pipeline queued its shared empty buffer. The mixer now ignores empty input. Not yet in a published release.

### Loop Range

`setLoopRange({ start, end })`, `getLoopRange()`, `clearLoopRange()`, `onLoopRangeChanged` and `useLoopRange()` keep a repeating passage in the player. Android loops on a native position boundary, iOS on an engine boundary observer, web on a position check, so looping does not depend on JS progress events. It seeks back rather than clipping ([ADR 0017](docs/adr/0017-a-loop-range-seeks-back-rather-than-clipping.md)). Guide: [`website/guide/loop-range.md`](website/guide/loop-range.md).

- Commits: `bca9addf`, merged by `9588a151`.
- Upstream: upstream PR 537, closed as too specialised for core playback. Its review found defects that the fork fixes on its own.

### Native playback coordination

A native host can request temporary timeline restrictions, a hold at the active
track's end, and local-output-only playback observation. The Player owns these
restrictions and applies them to native and JavaScript commands. A host whose
operation depends on the local playback clock receives a terminal event on an
output handover or player replacement; its restrictions do not transfer to a
replacement player. iOS also supports a host hold on the shared audio session.
Read-only timing and identity-conditional local gain are independent of these
restrictions. Android's `audioProcessing` opt-in enables the custom sink and its
engine-owned, nullable AudioTrack timing estimate. Ordinary playback uses the
upstream renderer. The native recording adapter maps Choir's existing contract
onto these capabilities. See the [native recording guide](website/guide/native-recording.md)
and [Fork ADR 0003](docs/fork-adr/0003-native-recording-lease-coordinates-the-host-recorder.md).

- Origin: [Choir #6209](https://github.com/tobyt42/choir-practice/issues/6209).
- Upstream: not offered. This integration supports Choir's device-local takes.

### Siri: resolve play-media items

`MediaIntentHandler` gains `resolveMediaItemsForPlayMedia:withCompletion:`. Without it, Siri woke the app and then failed every play and resume request at slot resolution, before `handle` ran. The method passes the spoken item through unchanged (an empty item for resume), because matching happens in `handle`.

- Commits: `29e75450`, `e34b6fc0` (comment and ADR 0002 matched to the upstream PR).
- Upstream: upstream PR 534, open.

### Siri: play gate

A gate request kind `{ kind: 'play', tracks }`, asked of the resolver only: before a warm resume plays the current track, before a cold resume restores the persisted session, and before voice-search results replace the queue. A refusal is silent, and a throwing resolver refuses. Android does not ask play requests yet.

- Commits: `42cc5a9a`. It replaces `9cd5f576` and `52a744c7`, reverted by `70206aa5` and `2f9b6486`.
- Upstream: upstream PR 535, open.

### Git-install packaging

`prepack` builds `lib/`, because Yarn 2 and later pack a git dependency with `yarn pack` and never run `prepare`. `files` lists `android/src/**` instead of `android/src`, because Yarn's pack left the plain entry's Kotlin sources out. The npm package does not need this patch, but it does no harm: the publish builds `lib/` first and packs with lifecycle scripts off, so `prepack` does not run there.

- Commits: `8ac896ca`, `f98a2a71`.
- Upstream: upstream PR 538, open.

### iOS `togglePlayPause` command

A single click on EarPods or a one-button Bluetooth remote sends iOS's `togglePlayPause` remote command, which v1.0.1 ignores. The patch adds a `.togglePlayPause` remote command, maps it to `MPRemoteCommandCenter.togglePlayPauseCommand`, and enables it whenever the play or pause capability is not `false`. A click pauses when the player is playing and plays otherwise, through the existing remote play and pause callbacks. Android's media session already handles headset clicks.

- Commits: `c110cc46`.
- Upstream: upstream PR 464, merged to upstream `next` on 2026-11-23 and not yet in a stable tag. When an upstream stable tag ships it, the merge takes upstream's version and this entry becomes _landed in vX.Y.Z_.
- Upstream differences: a different callback shape. Not yet itemised; the merge-upstream skill's path 4 lists them.

## Releases

CI publishes every releasable push to `main` to npm as `@tobyt/react-native-audio-browser`. There is no manual release.

- **Version.** semantic-release computes it from the Conventional Commits since the last `tobyt-v*` tag, with upstream's rules: a breaking change is major, `feat` minor, and `fix`, `perf`, `refactor`, `docs`, `chore` and reverts patch. Upstream commits merged in with a new Upstream Base count too, so an upstream `fix:` makes a patch release. `ci:`, `build:`, `test:` and `style:` commits release nothing.
- **Tags.** Releases are tagged `tobyt-v<version>`, so they never clash with upstream's `v*` tags. The unpublished seed tag `tobyt-v1.0.1` sits on upstream's v1.0.1 commit, which makes the first publish 1.1.0.
- **Nothing is committed to `main`.** `package.json` on `main` stays identical to upstream's, version included. The release runner sets the version, and the fork's `name`, `repository`, `bugs` and `homepage`, in its own copy only. npm provenance checks `repository.url` against the repository that built the package, so the published manifest must name the fork.
- **Notes.** Release notes go to GitHub Releases, not `CHANGELOG.md` (upstream edits that file). They open with the Upstream Base: the newest upstream stable `v*` tag reachable from the release commit.

### The pieces

All of them are files upstream does not have, so upstream merges never conflict with them. Upstream's `release.config.cjs` and `.github/workflows/release.yml` stay unedited, and upstream's Release workflow stays disabled in the fork's Actions settings. `fork-release.yml` is meant to be the only workflow with `id-token: write` that can run in the fork; upstream's `release.yml` also has it and also runs on push to `main`, which is why it stays disabled.

- [`scripts/fork-release/config.ts`](scripts/fork-release/config.ts) is the semantic-release configuration: `main` only, commit-analyzer and release-notes-generator with the conventionalcommits preset, `@semantic-release/npm`, and `@semantic-release/github` with no success comments, released labels or failure issues. There is no `@semantic-release/git` or `@semantic-release/changelog`. semantic-release always loads upstream's `release.config.cjs`, so [`release.ts`](scripts/fork-release/release.ts) passes this configuration through the API, where it overrides the file.
- [`forkIdentity.ts`](scripts/fork-release/forkIdentity.ts) holds the fork identity. [`apply-identity.ts`](scripts/fork-release/apply-identity.ts) writes it into the runner's `package.json`, and [`check-pack.ts`](scripts/fork-release/check-pack.ts) packs the package with `npm pack` and fails unless the packed manifest carries it and the tarball holds the built `lib/`.
- **Build, then rename, then pack without scripts.** Both release workflows run `yarn build:lib` before they apply the identity. Once the package is renamed, Yarn cannot find it in the project, so any `yarn` script fails. The pack check and the publish therefore run with `npm_config_ignore_scripts=true`, which skips `prepack` (it would only rebuild `lib/`).
- [`upstreamBase.ts`](scripts/fork-release/upstreamBase.ts) finds the Upstream Base for the release notes. It shares [`stableTags.ts`](scripts/fork-release/stableTags.ts), which picks the newest upstream stable tag, with the [Upstream check](#upstream-check).
- [`.github/workflows/fork-release.yml`](.github/workflows/fork-release.yml) publishes. It runs on push to `main` and on manual dispatch, and never cancels a running release. `cancel-in-progress: false` protects only the running one: a push while one runs queues its run, and a newer push cancels that queued run before it starts. That is harmless, because the newer run releases from a later `main`, and semantic-release takes every commit since the last `tobyt-v*` tag, the cancelled run's included. Its gate job waits up to five hours 45 minutes for Test to succeed on the same commit, including runner recovery, and holds no secrets. It stops on a real check failure, exhausted retries, or a newer commit on `main`. The release job runs in the `npm-publish` environment, which only `main` can deploy to. It is the only job with `id-token: write`, which npm trusted publishing needs; it also has `contents: write`, for the tag and the GitHub Release. It runs Node 24, restores no dependency cache, persists no checkout credentials, and publishes with provenance. There is no npm token.
- [`.github/workflows/fork-release-check.yml`](.github/workflows/fork-release-check.yml) runs on pull requests to `main`. It does a release dry run, then applies the identity and checks the pack. It holds no publishing rights.

### macOS runner recovery

[Runner Recovery](.github/workflows/runner-recovery.yml) watches Test and Build iOS, the workflows that use `macos-26`, on every branch, including pull requests and manual runs. An Ubuntu job retries only failed or cancelled runs whose unsuccessful jobs all have zero executed steps, request `macos-26`, and carry GitHub's hosted-runner acquisition error. Passing jobs stay passed; compiler, formatting and test failures are not retried.

The monitor retries for five hours, waiting at least 1, 2 and then 4 minutes after each failed attempt; a cap of 30 attempts only guards against a runaway loop. A job GitHub cannot place waits about 15 minutes before it is cancelled, so a fixed attempt count ran out long before the shortage did: on 2026-12-04 six attempts spanned two hours, none got a runner, and the release did not happen. It keeps monitoring across reruns instead of relying on another workflow event. The release gate waits 45 minutes longer than recovery, since it starts at the push and must outlast recovery's last rerun; both stay under GitHub's six-hour job limit. A newer branch/PR head or a closed PR stops recovery. The release gate shares the same retry classification and waits for Test to succeed; it cannot publish on an infrastructure failure alone.

Recovery runs only trusted default-branch code, installs no project dependencies, and never reads artifacts or checks out the triggering branch. Its token has Actions write access to request retries, plus read access to contents, checks and pull requests. It has no publishing rights. Add any new workflow that uses `macos-26` to the recovery workflow's subscription; a test checks that this list covers all current workflows.

The recovery workflow must reach the default branch before GitHub can trigger it. It handles future completions; it does not automatically revisit runs that completed before it was installed.

### Running a dry run locally

```bash
git fetch --no-tags https://github.com/radio-garden/react-native-audio-browser.git 'refs/tags/v*:refs/tags/v*'
git fetch origin --tags
node scripts/fork-release/release.ts --dry-run
```

The dry run releases from the branch checked out, standing in for `main`, against the local clone. It needs no credentials, publishes nothing and pushes nothing. It prints the next version and the release notes. It skips the npm and GitHub credential checks, which only the publish job can pass. Until the seed tag is on `origin`, create it locally to see what the first publish will be (`git tag tobyt-v1.0.1 v1.0.1`), and delete it afterwards.

### One-off setup

[`scripts/fork-release/setup-wizard.sh`](scripts/fork-release/setup-wizard.sh) walks through the manual steps, in order. Run it from the repository root, with `gh` and `npm` installed. Re-running it skips the steps already done.

1. Check, read-only, that upstream's `release.yml` is disabled in the fork's Actions settings. If it is not, the wizard stops and says how to disable it.
2. Publish the placeholder `0.0.0` by hand. npm only allows a trusted publisher on a package that exists.
3. Add the trusted publisher on npmjs.com: GitHub Actions, `tobyt42/react-native-audio-browser`, workflow `fork-release.yml`, environment `npm-publish`.
4. Create the `npm-publish` environment, restricted to `main`.
5. Push the seed tag `tobyt-v1.0.1` on upstream's v1.0.1 commit.
6. After 1.1.0 is out, deprecate `0.0.0`.

Renaming `fork-release.yml` breaks publishing until the trusted publisher on npmjs.com names the new file.

## Merging upstream

Fork `main` takes upstream changes by merging upstream stable `v*` tags, never by rebasing and never from upstream `next`. Published `tobyt-v*` tags hang off `main`'s history, so `main` is never rewritten. A weekly check opens a "Merge upstream vX.Y.Z" issue for each new stable tag, and the [merge-upstream skill](.claude/skills/merge-upstream/SKILL.md) does the merge in a PR that closes it.

The Patch Ledger decides each conflict:

- _open_ or _merged to next_, and the tag ships the upstream PR: take upstream's version, move the patch's tests and docs to upstream's API, and mark it _landed in vX.Y.Z_. If the maintainer changed our API on the way in, that is a breaking change for the fork's consumers, so the merge releases a new major version.
- _open_ or _merged to next_ but not shipped, _rejected_ or _not offered_: keep ours, adapted to the new base.
- `package.json`: take upstream's, because the fork's identity is applied at publish time.

The merge PR runs the full local suite, sets the Upstream Base above, and removes landed patches from the README's "How this fork differs". A fix that upstream has only on `next` comes in by cherry-pick instead, as a new Fork Patch with its own Ledger entry; the same skill covers that. When the maintainer changes, merges or closes one of our upstream PRs, the skill's path 4 updates that patch's status and upstream differences, before any tag ships it.

## Upstream check

The [Upstream check workflow](.github/workflows/fork-upstream-check.yml) runs every Monday and on manual dispatch. It compares upstream's tags with the `v*` tags `main` has merged, using [`scripts/fork-release/upstream-check.ts`](scripts/fork-release/upstream-check.ts), which ignores pre-release tags and the fork's own `tobyt-v*` tags. When upstream's newest stable tag is not merged, it opens an issue "Merge upstream vX.Y.Z", labelled `ready-for-agent`, that points to the merge-upstream skill. It opens one issue per tag: if an issue with that exact title exists, open or closed, it opens none.

## Offering a patch upstream

A Fork Patch is offered upstream case by case. The [merge-upstream skill](.claude/skills/merge-upstream/SKILL.md) ports it onto a clean `upstream/<slug>` branch off upstream `next`, reworks it to upstream's conventions, and opens a draft PR there for review. The patch's Ledger entry then records the PR as _open_; it becomes _rejected_ if upstream closes the PR, or _landed in vX.Y.Z_ when a merged stable tag ships it.
