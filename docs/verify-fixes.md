# verify-fixes

Checks a pull request again once its author has answered your review. It decides for each of your comments whether it is fixed, reads only the code changed since your review, and checks that the PR can still merge. When all is clean it approves; otherwise it lists what is left and posts it once you say so. The agent follows [its SKILL.md](../skills/verify-fixes/SKILL.md).

## Example

You left three comments on PR #42. The author pushed two commits and replied to one comment. You run `/verify-fixes`. It finds your first comment fixed, and agrees with the author's reply on the second, a Minor they will fix in a follow-up. Your third comment is still not fixed, and one of the new commits removed a check. It replies:

> ⏸️ **Waiting for your answer: 2 items.** Reply `post`, or name the numbers to skip or relabel, such as `post, skip 2, 1 is critical`.
>
> 1. **Major**, not fixed: `src/retry.ts:18` still starts `retries` at 1. Planned reply: "This still stops one attempt early. Please start the count at 0."
> 2. **Major**, new: `src/orders.ts:40` no longer checks for a missing order, so an unknown id now returns a 500 instead of a 404.
>
> To resolve: 2 threads, 1 as fixed and 1 as agreed.
>
> ⏸️ **Waiting for your answer: 2 items.**

You reply `post`. It posts both items as one review, through post-findings, and resolves the two settled threads. Had all three been fixed with nothing new, it would have approved at once, with `LGTM, all resolved.`

## Run it

Run `/verify-fixes` in a clone of the repository, alone or followed by a PR number or URL, `run tests`, or instructions. Alone, it checks the PR of the current branch. Agents also start it on their own when you ask whether a PR's author fixed your comments.

It needs `gh` signed in as you.

## What it does

Unlike `/code-review`, which reviews the whole change from scratch, it starts from your last review: your threads are its checklist, and the changes made since are the only new code it reads, leaving out what came in from the base branch. Your threads are the ones you started, and the ones you are involved in: you wrote in them, or someone mentioned you there, such as to ask for your review or with `check with @you`. With threads but no review of yours, it reads the whole PR instead. Each of your threads gets a verdict:

- **Fixed**: it resolves the thread, replying only when someone asked you something or the author chose another fix.
- **Agreed**: the author gave a reason that holds, promised a follow-up for a Minor, or answered a Nit without changing it; it resolves the thread with a short reply.
- **Accepted**: a Nit left with no change and no reply stays as it is.
- **Not fixed**: it replies with what is still wrong, and reopens the thread if the author resolved it.

It resolves only the threads you started, since whoever started a thread decides when it is done. On your own PR it acts only in the threads you started, and without replies, since you are the author there; your other threads get their verdict in its report.

It also reads the new changes for regressions, checks the description for screenshots, JSON samples and benchmarks when those changes touch the UI or an API contract, or claim to make code faster or lighter, as post-findings does, and checks merge conflicts and required checks once, without waiting for those still running. Other threads are listed for you, not judged.

When every thread is fixed, agreed or accepted, the new findings are at most 3 Nits, and nothing blocks the merge, it approves with a short line such as `LGTM, all resolved.` If you have draft comments on the PR, it asks about them first, as post-findings does. Otherwise it lists what is left and waits: reply `post`, or name the numbers to skip or relabel. Its reviews go out through [post-findings](post-findings.md), under the same rules, with the hidden tag `<!-- agent-skill verify-fixes -->` in place of post-findings' own, as [Who uses the skills](adoption.md) explains.

## Cost

A few GitHub API calls, plus reading the changes since your review rather than the whole PR. `run tests` adds a test run on the PR's latest code.
