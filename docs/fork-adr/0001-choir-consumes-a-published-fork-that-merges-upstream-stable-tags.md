# The Choir app consumes a published fork that merges upstream stable tags

**Status:** accepted.

The Choir app needs Channel Mode, Loop Range and our Siri and remote-command fixes. Upstream declined Channel Mode and Loop Range (upstream PRs 536 and 537), so the fork carries them for good. The fork is therefore a published npm package, `@tobyt/react-native-audio-browser`: upstream's latest stable release (the **Upstream Base**) plus our **Fork Patches**, listed in the **Patch Ledger** in [`FORK.md`](../../FORK.md).

- Fork `main` is the release branch. New upstream stable `v*` tags are **merged** into it, never rebased onto. Upstream `next` is never merged.
- The fork has its **own semver**, computed from conventional commits (upstream commits merged in included), with tags named `tobyt-v<version>`. The release notes name the Upstream Base.
- The fork's identity (`name`, `version`, `repository`, `bugs`, `homepage`) is **applied at publish time**, inside the release runner. `package.json` on `main` stays identical to upstream's, so upstream merges never conflict on package metadata, and the in-repo files that name the upstream package (example apps, podspec, workflows, docs) keep working.

## Alternatives rejected

- **A git pin** (Choir's dependency on one commit of the fork's `choir` branch). It packs the whole fork on every cold install, needs `approvedGitRepositories`, skips the npm age gate, can't be updated by Dependabot, and has no versions, release notes or provenance.
- **A rebased patch stack** on each upstream tag. Rebasing rewrites published history, so old tags, pins and PR links stop pointing at what shipped.
- **Versions with an upstream suffix** (such as `1.0.1-fork.3`). A semver pre-release suffix sorts below the release it names, caret ranges skip it, and it has no way to say that a fork change is breaking.
- **Changesets.** Each change needs a hand-written changeset file, and the version and changelog commits it makes on `main` conflict with upstream merges. Conventional commits are already what upstream writes.

## Consequences

- An upstream `fix:` or `feat:` bumps the fork's version when its tag is merged, and an upstream breaking change bumps the fork's major.
- The fork's version numbers don't match upstream's. The release notes say which upstream release a fork release contains.
- Releases make no commit to `main`, so `CHANGELOG.md` gets no entry for them. The notes live on GitHub Releases.
- When upstream ships a Fork Patch in a stable tag, the merge takes upstream's version and the Ledger marks the patch _landed in vX.Y.Z_.
