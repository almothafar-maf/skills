# post-findings

Posts the notes of a code review to the pull request for you, as one GitHub review in your name. Each note goes on the lines it is about, opens with how much it matters, Critical, Major, Minor or Nit, and says in plain English what is wrong, why it matters and what to do. It works after a `/code-review` skill or VS Code's built-in code review. The agent follows [its SKILL.md](../skills/post-findings/SKILL.md).

## Example

`/code-review` finds three problems in PR #42; the third is an unused import you do not care about. You run `/post-findings skip 3`. It posts one review with two comments on their lines, such as this one on `src/retry.ts`:

````markdown
**Major:** `retries` starts at 1, so the loop makes one attempt fewer than `maxRetries` allows. A job set to retry 3 times stops after 2. Start the count at 0.

```suggestion
  let retries = 0;
```

_This code shows the idea and should work, but it is not tested. Please check it before you use it._
````

The author can commit the suggestion in one click. One finding is a Major and none is Critical, so the review goes in as a comment without asking, and the reply gives its link and `Skipped 3: unused import`.

## Run it

Run `/post-findings` after a code review in the same session, alone or followed by a PR number or URL, findings to skip (`skip 3 and 5`), a new label (`2 is critical`), `preview` to see the numbered list before anything is posted, the review type (`approve`, `comment` or `request changes`), or instructions. Findings are numbered in the review's order, going on across its headings, such as `Standards` and then `Spec`. Alone, it posts every finding of the session's latest review to the PR of the current branch. Agents also start it on their own when you ask them to post review findings to a PR.

You can also steer one finding by replying to its comment in the editor, such as `skip`, `make this a nit` or `shorter`.

It needs `gh` signed in as you.

## What it does

Each comment opens with its label in bold, then says in one to three short sentences what is wrong, why it matters and what to do, in plain English for readers with B2 to C1 English. A finding without a label gets one by the same scale: Critical blocks the merge, Major is fixed in this PR, Minor can wait for a follow-up, and Nit is optional. A finding against a written rule links it, such as a line of `CONTRIBUTING.md` or the issue. A comment carries code only when code is the quickest way to show its fix, a self-contained change: a suggestion the author can commit in one click, or a code block tagged with its language. Other findings, such as a test to add, a question or a design choice, stay in words, and code you wrote in a draft or a reply stays. The code is a reference: checked for syntax but not tested, as a short note under the code in each comment says, where the reader cannot miss it.

A finding on lines outside the diff goes on its file, with a link to the lines. Only findings about files the PR does not change, or about the PR as a whole, go in the review body. Typos, capital letters and formatting in the PR's title and description are fixed in place, and the review body says what changed and why. When the PR changes the UI and its description has no screenshots, changes an API contract and has no JSON sample, or claims to make code faster or lighter and has no benchmark, the review body asks the author for them, as a Major for a JSON sample and a Minor for screenshots or a benchmark, and says the [pr-evidence](pr-evidence.md) skill can add them. On your own PR, it suggests `/pr-evidence` to you instead.

When you have draft comments on the PR that you have not submitted, it checks each one against the PR's latest code and asks: keep the ones still right, reworded to these rules, and delete the rest, or discard them all.

The review is a comment, except:

- With a Critical finding, it asks whether to request changes, and recommends a comment: a change request can block the merge until you approve or dismiss it, even after others approve.
- With only Nits, 3 or fewer, or no findings, it offers to approve.

On your own PR it is a self review: always a comment, opening with `Self review.`, and nothing is posted when there is nothing to note. Everything goes in one review, so the author gets one notification. The editor comments it posted or skipped are marked resolved, and its reply lists what it skipped, relabelled or set aside, such as a finding whose code has changed since the review.

The review body ends with a tag GitHub does not show, `<!-- agent-skill post-findings -->`, so a search shows who uses the skill, as [Who uses the skills](adoption.md) explains.

## Cost

About one GitHub API call per finding, plus a few to read the PR and submit the review. A compile check of a long code suggestion, when the agent runs one, uses a subagent on a small model.
