# prune-branches reference

## Tiers

The scan compares every branch with each remote's default branch as fetched now, in a scratch repository that borrows this one's objects, so a local `main` that is behind cannot mislead it. A shallow clone lacks the history this needs, so the scan stops and asks for `git fetch --unshallow`.

**Merged** means the branch's code is in the default branch: its tip is an ancestor of it (a merge or a fast-forward), its whole change is one commit there (a squash merge), each of its commits is there (a rebase merge), or merging it would change nothing. A PR merged into a long-lived branch such as `develop` counts when its code is in that branch. Only a PR holding the branch's work speaks for it: its head is the branch's tip or shares its line of commits, or it ended after the branch's last commit not in the default branch. A name reused for new work is judged by that work alone. **Stale** means a last commit `--days` ago (30) or `--behind` commits behind (200).

- ✅ **A · safe to delete**, nothing is lost: merged branches with their remote copies and worktrees, when a worktree holds no uncommitted change, was last used over a day ago, and each ignored file it holds, outside dependency and build folders, has an identical copy in the main folder; records of worktrees whose folder is gone; tracking refs of branches already deleted on the remote; the folders of clean-ups over 90 days old, offered only by a scan of every part.
- ⚠️ **B · check first**, merged but something may still be lost or in use: uncommitted changes; ignored files with no identical copy in the main folder, such as a `.env` or a local database; a worktree used in the last 24 hours or named with `--in-use`; a PR merged into a branch other than the default; commits added after the PR merged; a merged PR whose merge a force-push took out of the default branch. A detached worktree at a commit not in the default branch is B too, and so is the record of one whose folder is gone.
- ❓ **C · your call**, work would be lost or a PR closed: branches stale without a PR, or with a PR closed without merge over `--grace` days (7) ago; open and draft PRs idle `--days`, which close and lose their branch; branches sharing no history with the default branch, such as one holding PR screenshots, with the PRs whose images would break; unused worktrees of long-lived branches, the folder only; stashes older than `--days`.
- 🔒 **Kept**:
  - long-lived and protected branches, the branch checked out in the main folder, the folder the scan runs in, and locked worktrees;
  - recent work: branches with a PR active in the last `--days` days, bases of open PRs, branches newer than `--days`, PRs closed in the last `--grace` days, and branches committed to since their PR closed;
  - what the scan cannot judge or change: branches on a remote you cannot push to, or that pushes somewhere other than where it fetches from; while a remote's PRs cannot be read, its branches, except local ones whose code is in its default branch; branches tracking a remote left out with `--remote`; and anything it could not compare;
  - worktrees whose loss it cannot check: those with submodules checked out or with ignored folders too big to check file by file, and records of gone worktrees whose git folder holds their submodules' repositories. The chat gives the command to remove each yourself.
  - when `--only` leaves worktrees out, branches in worktrees whose folders are still there: git deletes no branch a worktree holds, so the chat points to `/prune-branches worktrees`, which checks them with their worktrees.
- **Hidden**: without `--everyone`, teammates' unmerged branches and their stale PRs. The summary counts them, and the plan leaves them out.

## Long-lived branches

The scan keeps these, and `prune.mjs` refuses them whatever the plan says:

- the names and patterns in `GATE_NAMES` and `GATE_PATTERNS` in [scripts/lib.mjs](./scripts/lib.mjs), such as `main`, `master`, `develop`, `gh-pages`, `release/*`, `release-*` (which holds release-please's branches) and `hotfix/*`, and maintenance lines such as `1.x` and `v2.3.x`;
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
| Worktree | `git worktree remove`, forced only for the `--force` IDs; see below | `git worktree add` at the same path; files never committed cannot come back |
| Worktree record | `git worktree remove` on a record whose folder is gone | for a detached one, `git worktree add --detach` at its commit; otherwise none needed |
| Local branch | `git branch -D` | `git branch` at the same commit, with its upstream |
| Remote branch | `git push --delete`, leased on the commit the scan saw | `git push` of that commit |
| Stale PR | `gh pr close`, then the remote branch as above, then a comment on the PR saying why and how to restore the branch; when the branch stays, the PR is reopened instead | `gh pr reopen`, once the branch is back |
| Stash | `git stash drop` | `git stash store` with the same message |
| Tracking ref | `git update-ref -d` | `git update-ref` |
| Clean-up record | deletes the folder | none |
| Auto-delete | `gh repo edit --delete-branch-on-merge`, offered to repository admins | `--delete-branch-on-merge=false` |

Each item is checked again first, and skipped when its branch or worktree moved since the scan, a PR on its branch opened, closed or had any activity, it became the base of an open PR, its branch is checked out in a worktree that stays, or its remote now points or pushes elsewhere, or its open PRs cannot be read. A merged item is skipped too when a branch it was judged against, such as the default branch, a long-lived branch its PR merged into or a fork's parent, was rewritten or cannot be reached since the scan; one that only moved on still holds the code. Such a skip covers every merged item judged against that remote.

A worktree with uncommitted changes or ignored local files goes only with `--force`, and only as a `--check` run of this plan saw those files: the check records the paths, sizes and times of those files, and of everything inside an untracked folder such as a repository cloned into it, in `checked.json` beside the plan, and the run skips a worktree whose files are not recorded or changed since. Every worktree is checked again just before its removal, after the commits are copied, and stays if anything in it changed. A file written after the check is never deleted unseen; run the check again to show it.
