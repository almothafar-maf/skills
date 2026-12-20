# verify-fixes

Checks a pull request you reviewed once its author has answered: whether each of your comments is fixed, what changed since your review, and whether the PR can still merge. It approves the PR when all of that is clean. The agent follows [its SKILL.md](../skills/verify-fixes/SKILL.md).

## Run it

Run `/verify-fixes` in a clone of the repository, alone or followed by a PR number or URL, `run tests`, or instructions. Alone, it checks the PR of the current branch. Agents also start it on their own when you ask whether a PR's author fixed your comments.

It needs `gh` signed in as you.

## What it does

Unlike `/code-review`, which reviews the whole change from scratch, it starts from your last review: your threads are its checklist, and the changes made since are the only new code it reads, leaving out what came in from the base branch. Your threads are the ones you started, and the ones you are part of: you wrote in them, they make the same point as one of your comments, or they wait on you, through a mention or a question you have not answered. On your own PR, writing in a thread is not enough, since you answer every thread there as its author. Each of your threads gets a verdict:

- **Fixed**: it resolves the thread, replying only when the author asked something or chose another fix.
- **Agreed**: the author gave a reason that holds, promised a follow-up for a Minor, or answered a Nit without changing it; it resolves the thread with a short reply.
- **Accepted**: a Nit left with no change and no reply stays as it is.
- **Asked**: someone asked you something the code does not answer; it drafts your answer from the code, for you to check before it is posted.
- **Not fixed**: it replies with what is still wrong, and reopens the thread if the author resolved it.

It acts in the threads you started or wrote in; on your own PR, only in those you started, and without replies, since you are the author there. In your other threads it reports the verdict, and still drafts the answer to a question.

It also reads the new changes for regressions, and checks merge conflicts and required checks once, without waiting for those still running. Other threads are listed for you, not judged.

When every thread is fixed, agreed or accepted, the new findings are at most 3 Nits, and nothing blocks the merge, it approves with a short line such as `LGTM, all resolved.` Otherwise it lists what is left and waits: reply `post`, or name the numbers to skip or relabel. Its reviews go out through [post-findings](post-findings.md), under the same rules.

## Cost

A few GitHub API calls, plus reading the changes since your review rather than the whole PR. `run tests` adds the test run.
