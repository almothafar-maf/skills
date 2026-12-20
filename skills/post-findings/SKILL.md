---
name: post-findings
description: "Post code review findings to a GitHub pull request as one review: each finding on its lines with a severity label, in plain English, the rest in the review body, submitted as a comment, an approval or a change request. Use when asked to post review findings to a PR, such as after /code-review."
argument-hint: "[PR number or URL, skip 3 and 5, 2 is critical, preview, approve, comment, or request changes]"
---

# Post findings

Posts the findings of a code review to its pull request as one GitHub review in the user's name: each finding as a comment on the lines or the file it is about, opening with its severity label, and the rest in the review body. The review goes in as a comment, an approval or a change request, by the rules in step 4.

Text typed after `/post-findings` narrows or steers the run: a PR number or URL; findings to skip, such as `skip 3 and 5`; a new label, such as `2 is critical`; `preview`, to see the numbered list before anything is posted; the review type, `approve`, `comment` or `request changes`; or other instructions. Without text, it posts every finding of the latest review in this session, such as one by `/code-review`, to the pull request of the current branch.

How to read the PR, place each comment and post the review is in [reference.md](./reference.md). It needs `gh` signed in as the user.

## Ground rules

- **The user's voice**: each comment reads as the user wrote it to a colleague, with no AI or tool tag and no sign-off.
- **Plain English**: readers have B2 to C1 English, often as a second language. Write short sentences, common words and the active voice, and say things literally, without idioms.
- **Each finding once**: a finding lives in one place: its lines, its file or the review body. The body mentions an inline finding only when another note needs it as context, in a few words with a link.
- **One review**: a run posts everything in a single review, so the author gets one notification, and leaves no pending review behind.
- **Code is a reference**: code in a comment shows the idea. It is written to work and checked for syntax; testing it and making it work is the PR author's job.
- **Waiting**: a question for the user numbers its items from 1, opens and closes with the waiting line, as in step 4, and ends the turn. It stays open until the user answers it: a reply about something else starts with the waiting line.

## Severity

Each comment opens with its label in bold, colon included: `**Critical:**`, `**Major:**`, `**Minor:**` or `**Nit:**`.

- **Critical**: blocks the merge: a bug on a main path, data loss, a security hole, a broken build, or a broken contract with clients.
- **Major**: to fix in this PR: wrong behaviour in a real case, or new logic with no test.
- **Minor**: worth fixing, in this PR or a follow-up.
- **Nit**: optional polish, such as a name, a code comment or formatting.

A finding the review left unlabelled gets the label this scale gives it; a label in the user's text or replies wins.

## 1. Collect the findings

The findings are a list handed over by [verify-fixes](../verify-fixes/SKILL.md), with its PR, its thread replies and its thread actions. Without one, they are the latest review in this session:

- Its comments in the editor: `listComments` returns them as kind `codeReview`; load the tool through tool search when it is deferred. A reply the user wrote on one, with author `user`, steers that finding as the text does: it can skip it, relabel it or reword it.
- Its list in the chat, when it wrote one.

Number the findings as the user saw them: in the chat list's order, counting bullets as 1, 2, 3, or, with no list in the chat, by file and then line. With `preview` in the text, or when the text names numbers from a list the user has not seen, or when the editor comments and the chat list disagree, show the numbered list, each finding with its label and file, and wait.

Then apply the text: skips, new labels and the review type. When the session has no findings, say so, suggest `/code-review`, and end the run.

**Done when** every finding has a number, a label, and its file and lines or none, and is marked to post or to skip, and every instruction in the text is applied.

## 2. Place them on the PR

The PR is the one handed over or named in the text, or else the one whose head is the current branch; with neither, ask. A closed or merged PR ends the run. Read its head commit, author, title, description and diff hunks as [Reading the PR](./reference.md#reading-the-pr) shows.

Findings from the editor or the chat were made on the local checkout. When it differs from the PR's head, through new pushes or local changes not pushed yet, find each finding's code at the head: move the finding to the lines where that code now sits, or **set it aside** for the report when the code has changed or is not on the PR.

Place each finding as [Placement](./reference.md#placement) describes: on its lines when the diff shows them, on its file when it does not, and in the review body when its file is not in the PR or it has no file.

**Done when** every finding to post has its place, its lines, its file or the body, and every finding whose code is not on the PR is set aside.

## 3. Write the comments

A comment opens with its label, then gives one to three short sentences: what is wrong, why it matters, and what to do. Keep the reason, however short the comment:

````markdown
**Major:** `retries` starts at 1, so the loop makes one attempt fewer than `maxRetries` allows. A job set to retry 3 times stops after 2. Start the count at 0.

```suggestion
        int retries = 0;
```
````

Code takes one of two forms:

- A `suggestion` block when it replaces exactly the lines the comment covers: whole lines, in the file's indentation, with no language tag. The author can commit it with one click.
- A fenced block tagged with its language, such as `java`, `ts`, `sql` or `yaml`, for any other code: code for other lines or files, or code on a file comment or in the body.

Check each block against the file around it: brackets, names that exist, imports and the language version. A block longer than a few lines may also get a compile check from a subagent on a small model: it builds the changed file in a scratch worktree of the PR's head with the language's quickest check, such as `tsc --noEmit` or the build's compile task, then removes the worktree. Tests stay with the author.

Check the PR's title and description for typos, capital letters and formatting, as [Title and description](./reference.md#title-and-description) describes. Each fix is an edit, made in step 5.

The review body holds, in this order:

1. For an approval, its line from step 4.
2. Findings placed in the body, each with its label, and a permalink when it has lines.
3. Each edit to the title or description, with its reason.
4. When the review carries code, once: `_The code in this review shows the idea and should work, but it is not tested. Please check it before you use it._`

A comment or a change request needs a body: when none of these applies, it is `A few notes inline.`

**Done when** every finding to post has its text, every code block is checked, every title and description edit is planned, and the body is written.

## 4. Choose the review type

| Findings to post | Review |
| --- | --- |
| Any Critical | Ask: a comment, recommended, or a change request |
| Only Nits, 3 or fewer | Offer an approval, with the Nits as optional notes |
| None, after skips | Offer an approval |
| Anything else | A comment, without asking |

The type in the text or the hand-over answers in advance. On the user's own PR the review is always a comment, since GitHub refuses the other two there.

The question about a Critical finding explains what a change request does:

> ⏸️ **Waiting for your answer: 1 item.** Reply `comment` or `request changes`.
>
> 1. Finding 2 is Critical. Post the review as a comment (recommended), or request changes? A change request can block the merge until you approve the PR or dismiss your review, even after others approve or someone else takes the PR over. Use it with care, on code you own or work on.
>
> ⏸️ **Waiting for your answer: 1 item.**

An approval's body is one line that fits the case:

- `LGTM.` when nothing is noted.
- `LGTM. The notes inline are optional.` with Nits.
- `LGTM, all resolved.` when every earlier comment is settled.
- `LGTM, once <condition>, as agreed in the thread.` when a thread settled on a condition, such as a follow-up PR.

**Done when** the review type is settled by the table, the text or the user's answer.

## 5. Post

Post as [Posting](./reference.md#posting) shows, in this order:

1. When the user already has a pending review on the PR, it is their draft: stop, and ask whether to post into it or to wait until they submit or discard it.
2. Make the title and description edits.
3. Start a pending review on the PR's head commit, then add each comment, and each thread reply handed over. A comment GitHub refuses on its lines goes on its file instead, and one refused there goes in the body.
4. Submit the review with its type and body.
5. Resolve or reopen each thread as the hand-over plans.
6. Resolve the editor comments that were posted or skipped, with `resolveComments`; set-aside ones stay open.

When a step before the submit fails, delete the pending review if this run started it, and report the error. A draft of the user's stays: list the comments already added to it.

**Done when** the review is submitted and its link is known, every planned thread action is done, and no pending review is left.

## 6. Report

Reply in a few lines: the review's link and type; each skip and relabel, such as `Skipped 3: unused import` and `2: Major → Critical`; each finding set aside, with why; each comment that moved off its lines; and each title or description edit.

**Done when** the reply accounts for every finding: posted, skipped, set aside or moved.
