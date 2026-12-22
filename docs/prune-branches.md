# prune-branches

Cleans up a repository's branches, on your machine and on GitHub: merged ones, squash merges included; stale ones and the open or draft pull requests that hold them; worktrees and the disk they fill; and old stashes. It sorts everything into safe to delete, check first and your call, asks you plain numbered questions, and deletes only what you pick, keeping an undo script. It never deletes `main`, `master`, `develop` or another long-lived branch. The agent follows [its SKILL.md](../skills/prune-branches/SKILL.md).

## Example

Your clone has gathered months of branches, a few worktrees take gigabytes, and the remote still lists branches of pull requests merged long ago. Most were squash-merged, so `git branch --merged` lists none of them. You run `/prune-branches`. It brings `main` up to date, checks every branch and replies:

> ⏸️ **Waiting for your answer: 4 questions, at the end.**
>
> **Branch clean-up** · `origin` `<owner>/<repo>` · default `main` · auto-delete off · checked 12 Mar, 10:04 · synced: `main` +14
>
> | | Items | Frees |
> |---|---|---|
> | ✅ A · safe to delete | 12 | 1.2 GB |
> | ⚠️ B · check first | 1 | 310 MB |
> | ❓ C · your call | 3 | |
> | 🔒 Kept | 9 | |
>
> **✅ A · safe to delete**: their code is in the default branch, or nothing is left (full report)
> - A1–A3 · 3 worktrees with their branches, 1.2 GB: PR merged
> - A4–A9 · 6 local branches and their `origin` copies: PR merged
> - A10–A11 · 2 `origin` branches: code already in the default branch
> - A12 · 23 tracking refs of `origin`: branches already deleted on the remote
>
> **⚠️ B · check first**
>
> | ID | Branch | PR | Why · what would be lost | Last commit |
> |---|---|---|---|---|
> | B1 | `fix/cart-total` · worktree, local · 310 MB | #412 fix: round cart totals per line (merged) | #412 merged; 2 changed files not committed | 3 d · you |
>
> **❓ C · your call**
>
> | ID | Branch | PR | Why · what would be lost | Last commit |
> |---|---|---|---|---|
> | C1 | `feat/search-sku` · local, origin | #380 feat: search by SKU (closed) | #380 closed without merge 41 d ago; loses 6 files +210 −35 | 41 d · you |
> | C2 | `spike/cache` · local | | no PR, not on `origin`; last commit 64 d ago; loses 3 files +90 −4 | 64 d · you |
> | C3 | `feat/dark-mode` · origin | #401 feat: dark mode (draft) | draft PR idle 52 d: close it and delete the branch; loses 9 files +330 −12 | 52 d · you |
>
> 🔒 **Kept 9**: 3 long-lived or protected (`main`, `develop`, `release/2.4`), 4 with open PRs, 2 newer than 30 days.
>
> **Hidden**: 4 unmerged branches of teammates, 1 with stale PRs; `/prune-branches everyone` lists them.
>
> ⏸️ **Waiting for your answer: 4 questions.** Answer by number, such as `1 yes, 2 none, 3 C1 C2, 4 yes`.
> 1. Delete all 12 ✅ A items? `yes` or `no`
> 2. Which ⚠️ B items too? IDs, `all` or `none`
> 3. Which ❓ C items too? IDs or ranges such as `C1-C3`, `all` or `none`
> 4. Turn on auto-delete of merged branches for `<owner>/<repo>`? `yes` or `no`

You answer `1 yes, 2 none, 3 C1 C3, 4 yes`. C1 and C3 lose work, so it first lists what they would do and asks once more:

> **About to do**, nothing changed yet:
> - C1 `feat/search-sku`: delete the local branch, then delete it on `origin`; loses 6 files +210 −35
> - C3 `feat/dark-mode`: close PR #401, delete it on `origin`, then comment on the PR how to restore it; loses 9 files +330 −12
>
> ⏸️ **Waiting for your answer: 1 question.** Delete these? `yes` or `no`

You reply `yes`. It deletes the 12 A items and C1, closes #401, deletes its branch and comments on it how to restore it, turns on auto-delete, and ends with what it did and the command that undoes it all: `sh <path>/undo.sh`.

## Run it

Run `/prune-branches` in a repository, alone or followed by text that steers it:

- `everyone`: teammates' unmerged branches and stale PRs too, when you clean up for a team.
- `no sync` or `dry run`: skip bringing `main` and the other long-lived branches up to date first.
- `older than 14 days` or `500 commits behind`: when a branch counts as stale, by default 30 days or 200 commits behind the default branch.
- `closed PRs kept 3 days`: how long a branch waits after its pull request closed without merge, by default a week.
- `keep <pattern>`: branches to leave alone this time, such as `keep demo/*`.
- `local`, `remote`, `worktrees` or `stashes`: check only those.
- `no worktrees` or `no stashes`: check everything else. Branches in worktrees then stay, and `/prune-branches worktrees` checks them with their worktrees.
- A remote's name: check only that remote.

It needs git 2.38 or later, Node 18 or later, and `gh` signed in for GitHub remotes. Other remotes get git-only checks, without pull requests.

## What it does

It fetches each remote and fast-forwards your `main`, `develop`, `release/*` and the other long-lived branches that are behind, never your other branches. Then it judges every branch against each remote's default branch as it is on the remote now, so a local `main` that is behind cannot mislead it. A branch counts as merged when its code is in the default branch: merged, squashed or rebased in, or already there, so that merging it would change nothing. A pull request merged into `develop` or a release branch counts too.

- ✅ **A · safe to delete**: nothing is lost. Merged branches, their worktrees and their copies on the remote, records of worktrees whose folder is gone, tracking refs of branches the remote already deleted, and the undo data of old clean-ups.
- ⚠️ **B · check first**: merged, but something may still be lost or in use, such as uncommitted changes, an ignored `.env` or local database with no identical copy in the main folder, a worktree used in the last day, or commits added after the PR merged.
- ❓ **C · your call**: work would be lost or a PR closed. Branches stale without a PR, or whose PR was closed without merge; open and draft PRs left idle; branches that share no history with the default branch, such as one holding PR screenshots, with the PRs whose images would break; unused worktrees of long-lived branches; and old stashes.
- 🔒 **Kept**: long-lived branches (`main`, `master`, `develop`, `gh-pages`, `release/*`, `hotfix/*`, `1.x` and the like), the default branch, branches GitHub protects, branches with a PR active in the last 30 days or closed in the last week, branches newer than 30 days, the folder you run it in, and branches on a remote you cannot push to or whose pull requests it could not read. Worktrees with submodules, or with ignored folders too big to check file by file, stay too; it gives you the command to remove each yourself.

By default it shows your own branches and anyone's merged ones; `everyone` adds the rest. Each B and C row gives its pull request's title, since branch names do not always say what a branch holds.

It changes nothing until you answer, and asks again before anything that loses work. A worktree's uncommitted and ignored files go only as that second question listed them: if they change after it, even while the clean-up runs, the worktree stays until you see them. Before each deletion it checks the item again and skips it if anything moved since the scan, such as new commits, new activity on its pull request, or a default branch rewritten so that it may no longer hold the code. It copies every commit it deletes into a bundle first, and writes `undo.sh`, which restores the branches, worktrees, stashes and pull requests; only files never committed in a removed worktree cannot come back. Closing a pull request deletes its branch, then posts a comment saying why and how to restore it; if the branch cannot be deleted, the pull request is reopened.

When GitHub's automatic deletion of merged branches is off, it offers to turn it on if you are a repository admin, and otherwise says that an admin can.

It never deletes a long-lived branch, even when asked; it gives you the commands, with a warning, to run yourself.

## Cost

A scan reads each remote's branches and pull requests from the GitHub API: 14 branches and 7 worktrees took 8 seconds, and about 300 branches took 40 seconds and 34 API requests. The sync adds the time a fetch takes.
