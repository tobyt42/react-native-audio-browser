---
name: merge-upstream
description: Bring upstream changes into this fork, or send a Fork Patch back upstream, guided by the Patch Ledger in FORK.md. Use for a "Merge upstream vX.Y.Z" issue or any merge of an upstream stable tag into fork main, to cherry-pick a fix that exists only on upstream next, or to offer a Fork Patch upstream as a PR.
---

# Merge upstream

Fork `main` is **upstream's latest stable tag plus the Fork Patches**. Read [`FORK.md`](../../../FORK.md) first: its vocabulary (Upstream Base, Fork Patch, Patch Ledger) and the Ledger table drive every decision below.

Pick the path:

- **Merge a stable tag**: a "Merge upstream vX.Y.Z" issue, or a new upstream `v*` tag without a pre-release suffix.
- **Cherry-pick from `next`**: a fix the fork needs now that upstream has only on `next`.
- **Offer a patch upstream**: a Fork Patch whose Ledger status is _not offered_.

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
   | _open_ or _merged to next_, and the tag contains the upstream PR's change | Take upstream's side. Mark the patch _landed in `TAG`_. |
   | _open_ or _merged to next_, not in the tag | Keep ours, adapted to the new base. |
   | _rejected_ or _not offered_ | Keep ours, adapted to the new base. Upstream's surrounding changes still come in. |
   | _not offered_, and upstream shipped its own version of the same feature | Take upstream's side. Mark the patch _landed in `TAG`_ and note in its entry that upstream's shape differs. |
   | no Fork Patch owns the hunk | Take upstream's side. |

   In `package.json`, take upstream's side for `version`, `name`, `repository`, `bugs`, `homepage` and the dependencies: the fork's identity and version are applied at publish time, so `main` keeps upstream's. Hunks a Fork Patch owns (the Git-install packaging patch's `prepack` script and `files` entry) follow the table like any other. For `yarn.lock`, take upstream's side and let step 5 rebuild it.

   A patch can land upstream without conflicting. For every _open_ patch, check whether the tag contains its upstream PR: `gh pr view <n> --repo radio-garden/react-native-audio-browser --json state,mergeCommit`, then `git merge-base --is-ancestor <mergeCommit> $TAG`. Upstream PRs merge to `next`, and stable tags are cut on upstream `main`, which takes `next` by merge or by a `-main` backport branch. So when the ancestry check fails on a merged PR, search the tag for the backport (`git log <Upstream Base>..$TAG --oneline --grep=<subject words>`) before you conclude it has not shipped. When the tag has it, remove whatever the merge left of our duplicate copy, so the code holds upstream's version only.

   Done when `git diff --name-only --diff-filter=U` is empty, `git grep -n '^<<<<<<< '` finds nothing, and every patch whose status changes is on a list for step 7.

5. **Regenerate and install.** Run `yarn install`. If the merge changed `src/specs/` (`git diff --stat origin/main -- src/specs`), run `yarn codegen`. Commit what either changed into the merge (before you conclude it) or as a follow-up commit. Done when `git status` shows no tracked changes.

6. **Run the full suite.** Each command must pass:

   ```bash
   yarn test && yarn types && yarn ci:lint && yarn ci:format && yarn ios:test && yarn android:test
   ```

   `yarn android:test` takes several minutes on a cold Gradle daemon; give it a 10-minute timeout or run it in the background rather than reading a timeout as a failure. Once `CANON.md` exists on `main`, also run `yarn canon:check`. A patch marked _landed_ in step 4 must keep its own behaviour tests green against upstream's code; a failure there means upstream's version differs, so record the difference in its Ledger entry. Fix every failure in a follow-up commit on the branch before you go on. Done when all commands pass on the branch head.

7. **Update the docs.** In `FORK.md`: set the Upstream Base to `TAG`, and set each patch from step 4 to _landed in `TAG`_ in the table and in its section. In `README.md`, remove each landed patch's bullet from "How this fork differs". Commit as `docs: record upstream TAG in the Patch Ledger`.

8. **Open the PR.** Push the branch to `origin` and open a PR to `main` on the fork:

   ```bash
   gh pr create --repo tobyt42/react-native-audio-browser --base main \
     --title "chore: merge upstream $TAG" --body "..."
   ```

   The body lists the patches that landed, the conflicts and how each was resolved, and the suite result. It ends with `Closes #<n>` for the "Merge upstream `TAG`" issue (`gh issue list --repo tobyt42/react-native-audio-browser --search "Merge upstream $TAG in:title"`). Merge the PR with a merge commit, never a squash or rebase, so `TAG` stays reachable from `main`. Done when the PR is open and names the issue it closes.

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
