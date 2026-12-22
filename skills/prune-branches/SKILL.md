---
name: prune-branches
description: "Clean up a repository's branches, here and on its remotes: merged ones, squash merges included, stale ones and the PRs that hold them open, worktrees, old stashes and tracking refs. Deletes only what the user picks from its scan, never main or another long-lived branch, and keeps an undo script."
argument-hint: "[everyone, no sync, older than N days, keep <pattern>, local, remote, worktrees, or instructions]"
disable-model-invocation: true
---

# Prune branches

Finds what a repository can let go of, on this machine and on each of its remotes, and deletes what the user picks: branches whose code is in the default branch, however they were merged; stale branches and the open or draft pull requests that hold them; worktrees and the disk they fill; old stashes; and tracking refs of branches already deleted. A scan sorts every item into ✅ A safe to delete, ⚠️ B check first and ❓ C your call, and the user answers numbered questions.

Text typed after `/prune-branches` steers the scan through these options of `scan.mjs`:

| Text | Option |
| --- | --- |
| `everyone` | `--everyone`: teammates' unmerged branches and stale PRs too, beside the user's own |
| `no sync` or `dry run` | leave out `--sync` |
| `older than 14 days`, `stale after 2 months` | `--days 14`, `--days 60` |
| `500 commits behind` | `--behind 500` |
| `closed PRs kept 3 days` | `--grace 3` |
| `keep <pattern>` | `--keep <pattern>`, once for each pattern |
| `local`, `remote`, `worktrees`, `stashes` | `--only` with those parts |
| `no worktrees`, `no stashes` and the like | `--only` with the other parts |
| a remote's name | `--remote <name>` |

Without text, the scan syncs first and covers every remote, the user's branches and anyone's merged ones; stale means a last commit 30 days ago or 200 commits behind the default branch, and a branch whose PR closed without merge waits 7 days.

What puts an item in each tier, what each deletion does and how its undo works are in [reference.md](./reference.md). The scripts in [scripts/](./scripts/) need git 2.38 or later, Node 18 or later, and `gh` signed in for GitHub remotes. Run them from the repository, by their path in this skill's folder, written `<skill>` below.

## Ground rules

- **Confirm first**: nothing is deleted, closed or changed until the user answers the scan's questions, and B and C picks wait for a second `yes` to the list of what they lose.
- **Long-lived branches stay**: the scripts refuse `main`, `master`, `develop`, each remote's default branch and the rest of [Long-lived branches](./reference.md#long-lived-branches), whatever the plan says. When the user asks to delete one, give them the commands there, with the warning, to run themselves.
- **The scan decides**: each item's tier and reason come from the scan; quote them. When the user doubts one, or you suspect a branch's code reached the default branch another way, such as a cherry-pick, ask before searching further: a deeper look is the user's call.
- **Plain questions**: every question is numbered, with its answers in backticks, as the scan writes them.

## 1. Scan

Run `node <skill>/scripts/scan.mjs --sync` with the options the text asks for. Add `--in-use <folder>` for each worktree the user says is open elsewhere, such as in another editor; the folder you run in is always kept. The scan prints its summary on stdout; on stderr it prints its progress and, last, the folder holding `plan.json`.

**Done when** the summary is printed, or the scan's error is reported to the user.

## 2. Show, then wait

Paste the summary as printed and end the turn. It opens and closes with the waiting line:

> ⏸️ **Waiting for your answer: 3 questions.** Answer by number, such as `1 yes, 2 none, 3 C1 C2`.

The questions stay open until the user answers them: a reply about something else starts with the waiting line, until they are answered or dropped.

**Done when** the user has answered.

## 3. Confirm what loses work

Turn the answers into IDs: `yes` to the A question is `A`; `all` is the whole tier, such as `B`; `none` is nothing; IDs and ranges stay as given. A `yes` to an auto-delete question is `--auto-delete <remote>`, with the remote that `autoDeleteOffers` in `plan.json` gives for that repository. When an answer fits more than one reading, ask.

When the picks hold B or C items, run `node <skill>/scripts/prune.mjs <plan.json> <B and C picks> --check`. It changes nothing and lists what each item deletes and loses; on stderr it names the IDs that need `--force`, the worktrees whose uncommitted changes or local files would go. `--force` covers those files only as this check saw them. Paste the list, add `> ⏸️ **Waiting for your answer: 1 question.** Delete these? \`yes\` or \`no\``, and end the turn.

**Done when** the user has said `yes` to the list, or the picks hold only A items and auto-delete answers.

## 4. Prune and report

Run `node <skill>/scripts/prune.mjs <plan.json> <picks>`, adding `--force <IDs>` with the IDs the check named and `--auto-delete <remote>` for each `yes`. It checks every item again before touching it, skips what changed since the scan, and writes `undo.sh` beside the plan as it goes. Paste its output: what it did, what it skipped and why, and the undo command. When it skipped items that moved since the scan, offer a new scan; when it skipped a worktree for files no check showed or that changed since, take that worktree through step 3 again.

**Done when** the output is shown, undo command included.
