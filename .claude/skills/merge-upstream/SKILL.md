---
name: merge-upstream
description: Bring upstream changes into this fork, or send a Fork Patch back upstream, guided by the Patch Ledger in FORK.md. Use for a "Merge upstream vX.Y.Z" issue or any merge of an upstream stable tag into fork main, to cherry-pick a fix that exists only on upstream next, to offer a Fork Patch upstream as a PR, or when upstream changes, merges or closes a PR that carries a Fork Patch.
---

# Merge upstream

Fork `main` is **upstream's latest stable tag plus the Fork Patches**. Read [`FORK.md`](../../../FORK.md) first: its vocabulary (Upstream Base, Fork Patch, Patch Ledger) and the Ledger table drive every decision below.

Pick the path:

- **Merge a stable tag**: a "Merge upstream vX.Y.Z" issue, or a new upstream `v*` tag without a pre-release suffix.
- **Cherry-pick from `next`**: a fix the fork needs now that upstream has only on `next`.
- **Offer a patch upstream**: a Fork Patch whose Ledger status is _not offered_.
- **Track an upstream PR**: the maintainer pushed commits to, merged or closed an upstream PR that carries a Fork Patch.

Remotes: `origin` is the fork, `upstream` is the original project. Pushes and PRs go to `origin`, except the upstream PR in path 3. Start every path with:

```bash
git fetch origin --tags && git fetch upstream --tags
```

## Path 1: merge a stable tag

1. **Pick the tag.** `TAG` is the version the issue names, or the newest upstream stable tag: `git tag -l 'v*' --sort=-v:refname | grep -v -- -`. A tag with a `-` (`v1.1.0-next.3`) is a pre-release; merge stable tags only. Done when `git merge-base --is-ancestor $TAG origin/main` fails, which means the tag is not merged yet.

2. **Branch off `main`.** `git switch -c merge/upstream-$TAG origin/main`.

3. **Merge, never rebase.** `git merge --no-ff --no-edit $TAG`. Published tags hang off `main`'s history, so rewriting it breaks them. Done when the merge commit exists or `git status` lists the conflicts.

4. **Resolve each conflict by its Fork Patch.** Find the patch that owns the conflicting hunk (the Ledger's per-patch section names its commits; `git log origin/main --oneline -- <file>` finds them). Then apply the rule for its Ledger status:

   | Ledger status | Rule |
   | --- | --- |
   | _open_ or _merged to next_, and the tag contains the upstream PR's change | Take upstream's side. Mark the patch _landed in `TAG`_. If its Ledger section lists upstream differences, also do step 4a. |
   | _open_ or _merged to next_, not in the tag | Keep ours, adapted to the new base. |
   | _rejected_ or _not offered_ | Keep ours, adapted to the new base. Upstream's surrounding changes still come in. |
   | _not offered_, and upstream shipped its own version of the same feature | Take upstream's side. Mark the patch _landed in `TAG`_, then do step 4a. |
   | no Fork Patch owns the hunk | Take upstream's side. |

   In `package.json`, take upstream's side for `version`, `name`, `repository`, `bugs`, `homepage` and the dependencies: the fork's identity and version are applied at publish time, so `main` keeps upstream's. Hunks a Fork Patch owns (the Git-install packaging patch's `prepack` script and `files` entry) follow the table like any other. For `yarn.lock`, take upstream's side and let step 5 rebuild it.

   A patch can land upstream without conflicting. For every _open_ patch, check whether the tag contains its upstream PR: `gh pr view <n> --repo radio-garden/react-native-audio-browser --json state,mergeCommit`, then `git merge-base --is-ancestor <mergeCommit> $TAG`. Upstream PRs merge to `next`, and stable tags are cut on upstream `main`, which takes `next` by merge or by a `-main` backport branch. So when the ancestry check fails on a merged PR, search the tag for the backport (`git log <Upstream Base>..$TAG --oneline --grep=<subject words>`) before you conclude it has not shipped. When the tag has it, remove whatever the merge left of our duplicate copy, so the code holds upstream's version only.

   Done when `git diff --name-only --diff-filter=U` is empty, `git grep -n '^<<<<<<< '` finds nothing, and every patch whose status changes is on a list for step 7.

4a. **Switch a landed patch to upstream's version.** The maintainer may have changed what we proposed before it shipped: renamed a method, reshaped a callback's param object, changed a default or an event. Consumers such as Choir use our shape, so taking upstream's is our breaking change even when upstream calls it a feature.

   1. List the differences. Compare our patch's public surface (its commits in the Ledger section, `git show <sha> -- src/`) with the tag's (`git diff <Upstream Base> $TAG -- src/`): exported functions, hooks, types, events, callback params, defaults and behaviour a listener notices. Start from the patch's "Upstream differences" bullet if path 4 already wrote one.
   2. Remove our version. Nothing of our API may survive next to upstream's: no alias, no shim, unless the user asks for one.
   3. Rewrite our patch's tests to drive upstream's API. Keep each behaviour they checked; delete a test only when it checked a behaviour upstream deliberately dropped, and record that drop.
   4. Update the docs the patch added (guides, examples, the example app) to upstream's shape.
   5. Put each difference on the list for step 7, marked **breaking** when a consumer's code or behaviour must change, otherwise **compatible**.

   Done when `git grep` finds none of our removed names outside the Ledger, and every difference is on the step 7 list.

5. **Regenerate and install.** Run `yarn install`. If the merge changed `src/specs/` (`git diff --stat origin/main -- src/specs`), run `yarn codegen`. Commit what either changed into the merge (before you conclude it) or as a follow-up commit. Done when `git status` shows no tracked changes.

6. **Run the full suite.** Each command must pass:

   ```bash
   yarn test && yarn types && yarn ci:lint && yarn ci:format && yarn ios:test && yarn android:test
   ```

   `yarn android:test` takes several minutes on a cold Gradle daemon; give it a 10-minute timeout or run it in the background rather than reading a timeout as a failure. Once `CANON.md` exists on `main`, also run `yarn canon:check`. A patch marked _landed_ in step 4 must keep its behaviour tests green against upstream's code. A failure there is a difference step 4a missed: go back to 4a, do not record it and move on. Fix every failure in a follow-up commit on the branch before you go on. Done when all commands pass on the branch head.

7. **Update the docs.** In `FORK.md`: set the Upstream Base to `TAG`, and set each patch from step 4 to _landed in `TAG`_ in the table and in its section. In `README.md`, remove each landed patch's bullet from "How this fork differs". Commit as `docs: record upstream TAG in the Patch Ledger`.

   If step 4a marked any difference **breaking**, the release must be a major one. Upstream's commits do not say so, because the change breaks only the fork's API. Commit instead as `docs!: record upstream TAG in the Patch Ledger`, with one footer per breaking difference that says what a consumer changes:

   ```text
   BREAKING CHANGE: togglePlayPause now follows upstream TAG: <old shape> becomes <new shape>.
   ```

   Done when `git log -1 --format=%B` shows the `!` and a footer for every breaking difference, or step 4a marked none.

8. **Open the PR.** Push the branch to `origin` and open a PR to `main` on the fork:

   ```bash
   gh pr create --repo tobyt42/react-native-audio-browser --base main \
     --title "chore: merge upstream $TAG" --body "..."
   ```

   The body lists the patches that landed, the conflicts and how each was resolved, each upstream difference from step 4a with what a consumer must change, and the suite result. It ends with `Closes #<n>` for the "Merge upstream `TAG`" issue (`gh issue list --repo tobyt42/react-native-audio-browser --search "Merge upstream $TAG in:title"`). Merge the PR with a merge commit, never a squash or rebase, so `TAG` stays reachable from `main`. Done when the PR is open and names the issue it closes.

## Path 2: cherry-pick from upstream `next`

1. **Find the commits.** Locate the fix on `upstream/next` (`git log upstream/next --oneline --grep=...`). If it was merged by a PR, take the PR's commits, not the merge commit.
2. **Branch off `main`.** `git switch -c fix/<slug> origin/main`.
   If upstream has already backported the fix to upstream `main`, cherry-pick that commit instead: the next stable tag is cut from there, so the merge meets an identical change.
3. **Cherry-pick with provenance.** `git cherry-pick -x <sha>...`. The `-x` line records the upstream commit, so whoever runs the next tag merge can match the patch to upstream's copy. `next` code can depend on changes `main` lacks; adapt the fix to the Upstream Base and keep the adaptation in the same commit.
4. **Add a Ledger entry.** Add a row to the Patch Ledger table, with the upstream PR and status _open_ if upstream merged it to `next` through a PR, and a section in the same shape as the others: what it does, its commits, the upstream source. Add a README "How this fork differs" bullet only if it changes behaviour a user sees.
5. **Run the full suite** as in path 1 step 6, then open a PR to `main` on the fork. The next tag merge that contains the fix marks it _landed_ under path 1.

## Path 3: offer a Fork Patch upstream

1. **Port onto a clean branch.** `git switch -c upstream/<slug> upstream/next`. Port the patch's commits from its Ledger section with `git cherry-pick`, and rework them to upstream's conventions: upstream `next` has the canon, so change the canon first and follow upstream's `CLAUDE.md` and `CONTRIBUTING.md`. The branch holds only this patch.
2. **Run upstream's suite** on the branch, as its `CLAUDE.md` lists it.
3. **Open the PR as a draft.** Push to `origin` and open a draft PR against `radio-garden/react-native-audio-browser`, base `next`, head `tobyt42:upstream/<slug>`. The user reviews it and takes it out of draft; that step is theirs.
4. **Update the Ledger** on a branch off fork `main`: set the patch's upstream PR number and status _open_. When upstream later closes the PR, set _rejected_; when a stable tag ships it, path 1 sets _landed_.

## Path 4: track an upstream PR that carries a Fork Patch

Run this when the maintainer pushes commits to, merges or closes an upstream PR named in the Ledger. It changes no code on `main`: it records what the next tag merge will meet, so step 4a has no surprises and the user can move consumers early.

1. **Read the PR's current state.** `gh pr view <n> --repo radio-garden/react-native-audio-browser --json state,mergedAt,mergeCommit,commits`, and `gh pr diff <n> --repo radio-garden/react-native-audio-browser` for its final diff. List the commits the maintainer added (authors other than `tobyt42`).
2. **Compare with our patch.** Diff the PR's public surface against the patch's commits on `main`, the same way as step 4a.1. A change only to internals, tests or docs is not a difference.
3. **Update the Ledger section** on a branch off fork `main`:
   - Status: _open_ while the PR is open, _merged to next_ once merged, _rejected_ once closed unmerged. Update the table row too.
   - An "Upstream differences" bullet: each difference, marked **breaking** or **compatible**, with the upstream commit that made it. Write "none" when the PR still matches our patch. Replace the bullet on every run; never append a history.
4. **Open a PR to `main`** with the commit `docs: track upstream PR <n> in the Patch Ledger`. If a difference is **breaking**, say in the PR body that the user can adopt upstream's shape now instead of at the tag merge. That is a separate `feat!:` change to the patch, made only when the user asks.
