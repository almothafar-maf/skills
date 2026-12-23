---
name: post-findings
description: "Post code review findings to a GitHub pull request as one review: each finding on its lines with a severity label, in plain English, the rest in the review body, submitted as a comment, an approval or a change request. Use when asked to post review findings to a PR, such as after /code-review."
argument-hint: "[PR number or URL, skip 3 and 5, 2 is critical, preview, approve, comment, or request changes]"
---

# Post findings

Posts the findings of a code review to its pull request as one GitHub review in the user's name: each finding as a comment on the lines or the file it is about, opening with its severity label, and the rest in the review body. The review goes in as a comment, an approval or a change request, by the rules in step 4.

Text typed after `/post-findings` narrows or steers the run: a PR number or URL; findings to skip, such as `skip 3 and 5`; a new label, such as `2 is critical`; `preview`, to see the numbered list before anything is posted; the review type, `approve`, `comment` or `request changes`; or other instructions. Without text, it posts every finding of the latest code review in this session to the pull request of the current branch.

How to read the PR, place each comment and post the review is in [reference.md](./reference.md). It needs `gh` signed in as the user.

## Ground rules

- **The user's voice**: each comment reads as the user wrote it to a colleague, with no AI or tool tag and no sign-off. The one tag is hidden: the usage tag that ends the review body, in step 3.
- **Plain English**: readers have B2 to C1 English, often as a second language. Write short sentences, common words and the active voice, and say things literally, without idioms or figurative terms such as code smell names.
- **Each finding once**: a finding lives in one place: its lines, its file or the review body. The body mentions an inline finding only when another note needs it as context, in a few words with a link.
- **One review**: a run posts everything in a single review, so the author gets one notification, and leaves no pending review behind.
- **Code is a reference**: code in a comment shows the idea. It is written to work and checked for syntax; testing it and making it work is the PR author's job, as a note right under the code says.
- **Waiting**: a question for the user numbers its items from 1, opens and closes with the waiting line, as in step 4, and ends the turn. It stays open until the user answers it: a reply about something else starts with the waiting line.

## Severity

Each comment opens with its label in bold, colon included: `**Critical:**`, `**Major:**`, `**Minor:**` or `**Nit:**`.

- **Critical**: blocks the merge: a bug on a main path, data loss, a security hole, a broken build, or a broken contract with clients.
- **Major**: to fix in this PR: wrong behaviour in a real case, new logic with no test, or a requirement of the issue that is missing or built wrong.
- **Minor**: worth fixing, in this PR or a follow-up, such as a design choice open to debate.
- **Nit**: optional polish, such as a name, a code comment or formatting.

A finding the review left unlabelled gets the label this scale gives it; a label in the user's text, replies or drafts wins.

## 1. Collect the findings

The findings are a list handed over by [verify-fixes](../verify-fixes/SKILL.md), with its PR, its thread replies and its thread actions. Without one, they are the latest review in this session:

- Its comments in the editor, which VS Code's built-in code review leaves: `listComments` returns them as kind `codeReview`; load the tool through tool search when it is deferred. A reply the user wrote on one, with author `user`, steers that finding as the text does: it can skip it, relabel it or reword it.
- Its findings in the chat, which a code review skill writes, under one heading or several, such as `## Standards` and `## Spec`. A line that only sums up the review or says a part of it was skipped, such as a count of findings or `no spec available`, is not a finding. A finding that quotes code without giving its lines takes the lines where that code sits.

Number the findings as the user saw them: in the chat's order, counting 1, 2, 3 and going on across headings, or, with no findings in the chat, by file and then line. A bullet or heading that only groups findings, such as a file name, takes no number. When the text names numbers the user cannot match to one list, such as numbers that start again under each heading, a list they have not seen, or editor comments and a chat list that disagree, show the numbered list, each finding with its label and file, and wait.

Then apply the text: skips, new labels and the review type. When nothing was handed over and no code review ran in this session, say so, suggest `/code-review`, and end the run. A review that found nothing goes on: step 3 still checks the PR, and step 4 can offer an approval.

**Done when** every finding has a number, a label, and its file and lines or none, and is marked to post or to skip, and the skips, new labels and review type in the text are applied.

## 2. Place them on the PR

The PR is the one handed over or named in the text, or else the one whose head is the current branch; with neither, ask. A closed or merged PR ends the run. Read its head commit, author, title, description and diff hunks as [Reading the PR](./reference.md#reading-the-pr) shows.

Findings from the editor or the chat were made on the local checkout. When it differs from the PR's head, through new pushes or local changes not pushed yet, find each finding's code at the head: move the finding to the lines where that code now sits, or **set it aside** for the report when the code has changed or is not on the PR.

Place each finding as [Placement](./reference.md#placement) describes: on its lines when the diff shows them, on its file when it does not, and in the review body when its file is not in the PR or it has no file.

The user may have **drafts** on the PR: comments they wrote on GitHub and have not submitted, held in a pending review, as [The user's drafts](./reference.md#the-users-drafts) shows. Judge each draft at the PR's head, as a finding numbered after the others: **still right** when its problem is there, or **wrong** when the code is fine or already fixed. A draft that replies to a thread gets a label only when it raises a finding. A draft and a finding about the same problem become one comment, in the draft's place. Then ask, in the same wait as step 4's question when it has one:

> ⏸️ **Waiting for your answer: 1 item.** Reply `check` or `discard`.
>
> 1. You have 2 draft comments on this PR that are not submitted. 6, on `src/job.ts:42`, is still right, as a Major. 7, on a typo in `README.md`, is already fixed. Check them (recommended): 6 is reworded to these rules and goes out with the review, and 7 is deleted. Or discard both.
>
> ⏸️ **Waiting for your answer: 1 item.**

With `check`, the drafts that are still right stay and the wrong ones go; with `discard`, every draft goes.

**Done when** every finding to post has its place, its lines, its file or the body, every finding whose code is not on the PR is set aside, and every draft is marked to stay or to go.

## 3. Write the comments

A comment opens with its label, then gives one to three short sentences: what is wrong, why it matters, and what to do. Keep the reason, however short the comment:

````markdown
**Major:** `retries` starts at 1, so the loop makes one attempt fewer than `maxRetries` allows. A job set to retry 3 times stops after 2. Start the count at 0.

```suggestion
        int retries = 0;
```

_This code shows the idea and should work, but it is not tested. Please check it before you use it._
````

When the reason is a written rule, point to it: a [permalink](./reference.md#placement) to its line in the repository's standard, such as `CONTRIBUTING.md`, or a link to the issue, with the requirement quoted in a few words.

A comment carries code when code is the quickest way to show its fix: a self-contained change the author can take as it is, such as a changed condition or a missing null check. Every other finding stays in words, such as a test to add, a question, a design choice, or a change that spans many places. Code the user wrote, in a draft or a reply, stays. Code takes one of two forms:

- A `suggestion` block when it replaces exactly the lines the comment covers: whole lines, in the file's indentation, with no language tag. The author can commit it with one click.
- A fenced block tagged with its language, such as `java`, `ts`, `sql` or `yaml`, for any other code: code for other lines or files, or code on a file comment or in the body.

Right under the code, on a line of its own, goes the note `_This code shows the idea and should work, but it is not tested. Please check it before you use it._`, so the reader sees it beside the code. Each comment, reply or body finding with code gets it once, under its last block: five comments with code carry five notes, and one comment with three blocks carries one. Code the user wrote gets it too.

Check each block against the file around it: brackets, names that exist, imports and the language version. A block longer than a few lines may also get a compile check from a subagent on a small model: it builds the changed file in a scratch worktree of the PR's head with the language's quickest check, such as `tsc --noEmit` or the build's compile task, using the dependencies the checkout already has, such as a link to its `node_modules`, then removes the worktree. When the checkout has no dependencies installed, it skips the check. Tests stay with the author.

Check the PR's title and description for typos, capital letters and formatting, as [Title and description](./reference.md#title-and-description) describes. Each fix is an edit, made in step 5.

Check the description for **evidence** too: screenshots when the PR changes the UI, a JSON sample when it changes an API contract, and a benchmark when it claims to make code faster or lighter, as [Evidence](./reference.md#evidence) describes. When one is missing, add a finding to the body, numbered after the drafts, that asks the author for it, with a hint that the `pr-evidence` skill can add it: a Major for a JSON sample, and a Minor for screenshots or a benchmark. On the user's own PR, suggest `/pr-evidence` in the report instead.

The review body holds, in this order:

1. `Self review.` on the user's own PR, or for an approval, its line from step 4.
2. Findings placed in the body, each with its label, and a permalink when it has lines.
3. Each edit to the title or description, with its reason.

A comment or a change request needs a body: when none of these applies, it is `A few notes inline.`

Every body then ends with the **usage tag**, on a line of its own: `<!-- agent-skill post-findings -->`, or `<!-- agent-skill verify-fixes -->` when verify-fixes handed the findings over. GitHub does not show it, and a search for it shows who uses the skills.

**Done when** every finding to post has its text and carries code only where code is the quickest way to show its fix or the user wrote it, every code block is checked, every comment with code has the note under its last block, every title and description edit is planned, the evidence is checked, and the body is written, ending with its usage tag.

## 4. Choose the review type

| Findings to post | Review |
| --- | --- |
| Any Critical | Ask: a comment, recommended, or a change request |
| Only Nits, 3 or fewer | Offer an approval, with the Nits as optional notes |
| None | Offer an approval |
| Anything else | A comment, without asking |

The type in the text, the hand-over or an answer given with the drafts settles it in advance. On the user's own PR the review is a **self review**: always a comment, since GitHub refuses the other two there, with a body that opens with `Self review.` Where the table gives an approval, a self review carries only the notes and the thread replies, and with neither it is not posted.

With `preview` in the text, step 4 always asks: show the numbered list, each finding and draft with its label and file, and the review type the table gives. The answer can still skip or relabel any number, as in step 1.

The question about a Critical finding explains what a change request does:

> ⏸️ **Waiting for your answer: 1 item.** Reply `comment` or `request changes`.
>
> 1. Finding 2 is Critical. Post the review as a comment (recommended), or request changes? A change request can block the merge until you approve the PR or dismiss your review, even after others approve or someone else takes the PR over. Use it with care, on code you own or work on.
>
> ⏸️ **Waiting for your answer: 1 item.**

An approval's body is one line that fits the case, then the usage tag from step 3:

- `LGTM.` when nothing is noted.
- `LGTM. The notes inline are optional.` with Nits.
- `LGTM, all resolved.` when every earlier comment is settled.
- `LGTM, once <condition>, as agreed in the thread.` when a thread settled on a condition, such as a follow-up PR.

**Done when** the review type is settled by the table, the text or the user's answer, and with `preview`, the user has answered.

## 5. Post

Post as [Posting](./reference.md#posting) shows, in this order:

1. Make the title and description edits.
2. With `discard`, or when no draft stays, delete the user's pending review. Otherwise delete the drafts that go, and edit or move those that stay, as [The user's drafts](./reference.md#the-users-drafts) shows. Unless a draft stays, start a pending review on the PR's head commit.
3. Add each comment to the pending review, and each thread reply handed over. A comment GitHub refuses on its lines goes on its file instead, and one refused there goes in the body.
4. Submit the review with its type and body.
5. Resolve or reopen each thread as the hand-over plans.
6. Resolve the editor comments that were posted or skipped, with `resolveComments`; set-aside ones stay open.

With no review to post, such as a self review with no notes and no replies, do only steps 5 and 6. When a step before the submit fails, report the error, and delete the pending review if this run started it; the user's own stays, and the report lists what the run changed in it.

**Done when** the review, when there is one, is submitted and its link is known, every planned thread action is done, and no pending review is left.

## 6. Report

Reply in a few lines: the review's link and type, or why none was posted; each skip and relabel, such as `Skipped 3: unused import` and `2: Major → Critical`; each finding set aside, with why; each draft kept or deleted; each comment that moved off its lines; and each title or description edit.

**Done when** the reply accounts for every finding and draft: posted, skipped, set aside, moved or deleted.
