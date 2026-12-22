# prune-branches reference

## Tiers

The scan compares every branch with each remote's default branch as fetched now, in a scratch repository that borrows this one's objects, so a local `main` that is behind cannot mislead it.

**Merged** means the branch's code is in the default branch: its tip is an ancestor of it (a merge or a fast-forward), its whole change is one commit there (a squash or rebase merge), or merging it would change nothing. A PR merged into a long-lived branch such as `develop` counts when its code is in that branch. **Stale** means a last commit `--days` ago (30) or `--behind` commits behind (200).

- ✅ **A · safe to delete**, nothing is lost: merged branches with their remote copies and worktrees, when a worktree holds no uncommitted change, was last used over a day ago, and its ignored files match the main folder's; records of worktrees whose folder is gone; tracking refs of branches already deleted on the remote; clean-up records older than `--days`.
- ⚠️ **B · check first**, merged but something may still be lost or in use: uncommitted changes; ignored files, such as `.env`, that differ from the main folder's copy; a worktree used in the last 24 hours or named with `--in-use`; a PR merged into a branch other than the default; commits added after the PR merged. A detached worktree at a commit not in the default branch is B too.
- ❓ **C · your call**, work would be lost or a PR closed: branches stale without a PR, or with a PR closed without merge over `--grace` days (7) ago; open and draft PRs idle `--days`, which close with a comment and lose their branch; branches sharing no history with the default branch, such as one holding PR screenshots, with the PRs whose images would break; unused worktrees of long-lived branches, the folder only; stashes older than `--days`.
- 🔒 **Kept**: long-lived and protected branches, branches with a PR active in the last `--days` days, bases of open PRs, branches newer than `--days`, PRs closed in the last `--grace` days, the branch checked out in the main folder, the folder the scan runs in, locked worktrees, branches tracking a remote left out with `--remote`, and anything the scan could not compare.
- **Hidden**: without `--everyone`, teammates' unmerged branches and their stale PRs. The summary counts them, and the plan leaves them out.

## Long-lived branches

The scan keeps these, and `prune.mjs` refuses them whatever the plan says:

- the names and patterns in `GATE_NAMES` and `GATE_PATTERNS` in [scripts/lib.mjs](./scripts/lib.mjs), such as `main`, `master`, `develop`, `gh-pages`, `release/*` and `hotfix/*`;
- each remote's default branch;
- the `--keep` patterns.

The scan also keeps branches GitHub protects from deletion, by branch protection or a ruleset.

When the user asks to delete one, reply with this warning and the commands for them to run, and run none of them:

> ⚠️ `<branch>` is a long-lived branch: deployments, releases and open PRs may depend on it, and prune-branches never deletes it. If you are sure, run these yourself:
>
> ```sh
> git branch -D <branch>
> git push <remote> --delete <branch>
> ```

## Each deletion and its undo

Before deleting anything, `prune.mjs` copies the commits it deletes into a bundle beside the plan, and as it goes it writes `undo.sh` there, a section for each run. `sh undo.sh` restores everything; each line also runs alone.

| Action | What it does | Undo |
| --- | --- | --- |
| Worktree | `git worktree remove`, forced only for the `--force` IDs | `git worktree add` at the same path; files never committed cannot come back |
| Worktree record | `git worktree remove` on a record whose folder is gone | none needed |
| Local branch | `git branch -D` | `git branch` at the same commit, with its upstream |
| Remote branch | `git push --delete`, leased on the commit the scan saw | `git push` of that commit |
| Stale PR | `gh pr close`, with a comment saying why and how to restore the branch, then the remote branch as above | `gh pr reopen`, once the branch is back |
| Stash | `git stash drop` | `git stash store` with the same message |
| Tracking ref | `git update-ref -d` | `git update-ref` |
| Clean-up record | deletes the folder | none |
| Auto-delete | `gh repo edit --delete-branch-on-merge`, offered to repository admins | `--delete-branch-on-merge=false` |

Each item is checked again first, and skipped when its branch or worktree moved since the scan, a PR on its branch opened or closed, it became the base of an open PR, or its branch is checked out in a worktree that stays.
