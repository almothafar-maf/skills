---
name: verify-fixes
description: "Verify a pull request after the user's review: check whether its author fixed each of the user's review threads, read only the changes since that review for regressions, and check merge conflicts and required checks; approve when all is clean, otherwise list what is left to post. Use when a PR the user reviewed has new commits or replies, or when asked whether its author fixed the user's comments."
argument-hint: "[PR number or URL, run tests, or instructions]"
---

# Verify fixes

Follows up the user's review of a pull request: decides for each comment they left whether the author fixed it, reads what changed since that review for regressions, and checks that the PR can still merge. A clean PR is approved; otherwise the run lists what is left, and posts it once the user answers. Every review it posts goes through [post-findings](../post-findings/SKILL.md).

It is narrower than `/code-review`, which reviews the whole change from scratch: here the user's threads are the checklist, and the changes since their last review are the only new code to read.

Text typed after `/verify-fixes` narrows or steers the run: a PR number or URL, `run tests` to run the tests that cover the changes, or other instructions. Without text, it checks the pull request of the current branch.

The queries and git commands are in [reference.md](./reference.md). It needs `gh` signed in as the user, and a clone of the repository.

## Ground rules

- **The user's threads**: the threads the user started, and each thread they are **involved** in: they wrote in it, or someone mentioned them in it, such as to ask for their review or with `check with @<me>`. The run verifies these threads and the findings in the bodies of the user's earlier reviews. Other threads are listed for the user as they stand, and play no part in the decision.
- **Read once**: the merge state and the checks are read once, as they stand: a check still running is reported, and the run goes on. Tests run when the text says `run tests`.
- **Approve when clean**: a clean PR is approved without asking, unless the user has drafts on it; anything else waits for the user's answer before it is posted.
- **One set of rules**: labels, wording, placement, posting and questions to the user follow post-findings: its [ground rules](../post-findings/SKILL.md#ground-rules), [scale](../post-findings/SKILL.md#severity) and [comment rules](../post-findings/SKILL.md#3-write-the-comments). Thread replies follow them too.

## 1. Find the last review

The PR is the one the text names, or else the one whose head is the current branch; with neither, ask. A closed or merged PR ends the run. Read the user's submitted reviews on it, leaving out the replies they wrote in threads, which GitHub files as reviews too, as [The user's reviews](./reference.md#the-users-reviews) shows: the latest review's commit is the **review commit**.

When the user has neither a review nor a thread on the PR, suggest `/code-review` and then `/post-findings`, and end the run. With threads but no review, there is no review commit: judge the threads, and read the PR's whole diff in step 3.

**Done when** the review commit is known, or the user has threads but no review, or the run has ended with its reason.

## 2. Judge the threads

Read each of the user's threads, leaving out those resolved by anyone but the PR's author, as [Threads](./reference.md#threads) shows: the author's replies, and the code it points at as the PR's head has it. A thread's label is the one it opens with; one without a label gets one by the [scale](../post-findings/SKILL.md#severity). Give each a verdict:

| Verdict | When | Action |
| --- | --- | --- |
| Fixed | The head does what the comment asked, or solves the problem another way that works | Resolve it. Reply only when someone asked the user something or the author chose another fix, such as `Thanks, this way works too.` |
| Agreed | The author gave a reason that holds for keeping the code, promised a follow-up for a Minor, or answered a Nit without changing it | Resolve it, with a short reply such as `Fair point, agreed.` |
| Accepted | A Nit with no change and no reply | Leave it as it is |
| Not fixed | Anything else: the problem is still there with no reason that holds, or a follow-up was promised for a Critical or a Major | Reply with what is still wrong and why it matters; reopen it if the author resolved it |

The run resolves only the threads the user started, since whoever started a thread decides when it is done; it replies and reopens as the table says in all the user's threads. On the user's own PR, where they are the author, the actions run only in the threads they started, and without replies; their other threads get their verdict in the report.

Check each finding in the bodies of the user's earlier reviews the same way: one still open becomes a new finding, and a fixed one needs nothing.

**Done when** each of those threads has a verdict and its action, and every finding from the user's review bodies is marked fixed or open.

## 3. Check what changed

Read every change since the review commit, as [Changes since the review](./reference.md#changes-since-the-review) shows, leaving out what came in from the base branch. Look for regressions: a broken caller, a removed check, a new path with no test, a fix that breaks another case. Each one is a new finding with its label, placed on the lines it is about.

Then read the merge state and the required checks once, as [Merge state and checks](./reference.md#merge-state-and-checks) shows. A conflict with the base branch is a Major finding for the review body, and so is each failing required check, with its link.

When the changes since the review touch the UI or an API contract, or claim to make code faster or lighter, check the description for evidence too, as post-findings' [step 3](../post-findings/SKILL.md#3-write-the-comments) does: missing screenshots, a missing JSON sample or a missing benchmark is a new finding.

With `run tests`, run the tests that cover the changed files on the PR's head, the way the repository runs them, such as in a scratch worktree that uses the checkout's dependencies and is removed after; each failure is a finding.

**Done when** every hunk since the review commit has been read, or every hunk of the PR when there is no review commit or it cannot be fetched, the merge state and every required check have a status, and the description is checked for evidence when those changes touch the UI or an API contract, or claim to make code faster or lighter.

## 4. Decide

The PR is **clean** when every thread is Fixed, Agreed or Accepted, the new findings are at most 3 Nits, and it has no conflict and no failing required check.

- **Clean**: hand post-findings the new Nits, the thread replies and actions, and `approve`, with the approval line from [its step 4](../post-findings/SKILL.md#4-choose-the-review-type) that fits. It posts without asking, unless the user has drafts on the PR: post-findings asks about them first, and a kept draft above a Nit makes the review a comment.
- **Not clean**: list, numbered from 1, each thread that is not fixed, with the reply planned for it, if any, and each new finding, with its label and one line on why. Below the list, unnumbered, one line each: the threads to resolve, as fixed or agreed, and the other open threads. Open and close it with the waiting line:

  > ⏸️ **Waiting for your answer: 3 items.** Reply `post`, or name the numbers to skip or relabel, such as `post, skip 2, 1 is critical`.

  The answer hands the list to post-findings, with the planned thread actions, and the answer as its text. A list with no reply and no finding to post goes over without waiting.

**Done when** a clean PR is handed to post-findings with `approve`, or the list is handed over, after the user's answer when it has anything to post.

## 5. Report

Post-findings reports the review. Add to it the threads resolved and reopened, the verdict of each thread of the user's that the run left alone, the other open threads, and the checks still pending.

**Done when** the user has the review's link and the state of every thread of theirs.
