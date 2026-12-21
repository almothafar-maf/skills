# GitHub mechanics

The calls `/post-findings` makes. `<owner>/<repo>` and `<pr>` are the pull request's, `<head>` is its head commit, `<me>` is the user's login from `gh api user --jq .login`, and `origin` is the remote of the PR's base repository.

## Reading the PR

`gh pr view <pr> --repo <owner>/<repo> --json id,url,state,author,headRefOid,title,body,files` has what a run needs: `id` is the node id GraphQL takes, `headRefOid` is `<head>`, a `state` other than `OPEN` ends the run, and an `author.login` equal to `<me>` makes it the user's own PR.

A comment can sit on any line of the diff's hunks, on the head's side. This prints them per file, as `path: first-last`; a hunk that only removes lines prints nothing:

```sh
gh pr diff <pr> --repo <owner>/<repo> | awk '/^\+\+\+ /{f=substr($0,7)} /^@@/{split($3,a,","); s=substr(a[1],2); c=(a[2]==""?1:a[2]); if (c>0) print f": "s"-"s+c-1}'
```

Findings from the editor or the chat were made on the local checkout. It matches the PR when `git rev-parse HEAD` prints `<head>` and `git status --porcelain` lists none of the files with findings. Otherwise, `git fetch origin pull/<pr>/head` and `git show <head>:<path>` show each file as the PR has it.

## Placement

- **Lines**: when the finding's lines all fall in one hunk. `line` is the last of them and, for several, `startLine` the first, both on side `RIGHT`. A finding whose lines cross hunks goes on the hunk that holds its main line.
- **File**: when its file is in the PR but its lines are in no hunk. A file comment, `subjectType: FILE`, opens with a permalink to the lines, so the reader sees the code. It is a thread like a line comment: the author can resolve it, and verify-fixes follows it.
- **Body**: when its file is not in the PR, or the finding is about the PR as a whole. It is an item in the review body, with its label, and a permalink when it has lines.

A permalink is `https://github.com/<owner>/<repo>/blob/<head>/<path>#L<first>-L<last>`, or `#L<line>` for one line; GitHub shows the lines under a permalink to the same repository. A `suggestion` block works only in a comment on lines, where it replaces the lines from `startLine` to `line`, or `line` alone.

## Posting

Each call is `gh api graphql -f query='<document>'` plus its variables: `-f name=value` for text, `-F name=<number>` for a number, and `-F body=@<file>` for a comment's text, read from a file as it is, line breaks and backticks included. The REST API's review endpoint takes neither file comments nor replies to existing threads, so every review goes through these calls.

Start a review on the head commit, unless a draft of the user's stays; `$prId` is the PR's `id`:

```graphql
mutation($prId: ID!, $sha: GitObjectID!) { addPullRequestReview(input: {pullRequestId: $prId, commitOID: $sha}) { pullRequestReview { id } } }
```

A comment on lines; for several lines, add `-F start=<first> -f startSide=RIGHT`:

```graphql
mutation($review: ID!, $path: String!, $line: Int!, $side: DiffSide = RIGHT, $start: Int, $startSide: DiffSide, $body: String!) { addPullRequestReviewThread(input: {pullRequestReviewId: $review, path: $path, line: $line, side: $side, startLine: $start, startSide: $startSide, body: $body}) { thread { id } } }
```

A comment on a file:

```graphql
mutation($review: ID!, $path: String!, $body: String!) { addPullRequestReviewThread(input: {pullRequestReviewId: $review, path: $path, subjectType: FILE, body: $body}) { thread { id } } }
```

A reply to an existing thread, sent with the review; `$thread` is the thread's `id`:

```graphql
mutation($review: ID!, $thread: ID!, $body: String!) { addPullRequestReviewThreadReply(input: {pullRequestReviewId: $review, pullRequestReviewThreadId: $thread, body: $body}) { comment { id } } }
```

Submit, with `event` set to `COMMENT`, `APPROVE` or `REQUEST_CHANGES`:

```graphql
mutation($review: ID!, $event: PullRequestReviewEvent!, $body: String!) { submitPullRequestReview(input: {pullRequestReviewId: $review, event: $event, body: $body}) { pullRequestReview { url } } }
```

Resolve or reopen a thread after the submit, so the reply that explains why is already on it:

```graphql
mutation($thread: ID!) { resolveReviewThread(input: {threadId: $thread}) { thread { isResolved } } }
```

```graphql
mutation($thread: ID!) { unresolveReviewThread(input: {threadId: $thread}) { thread { isResolved } } }
```

Delete a pending review when a step before the submit fails, or when no draft of the user's stays:

```graphql
mutation($review: ID!) { deletePullRequestReview(input: {pullRequestReviewId: $review}) { pullRequestReview { id } } }
```

## The user's drafts

Comments the user wrote on the PR's page and has not submitted sit in a pending review of theirs. GitHub keeps one per user and PR, and shows each user only their own, so this finds the user's, with its drafts:

```graphql
query($owner: String!, $repo: String!, $pr: Int!) { repository(owner: $owner, name: $repo) { pullRequest(number: $pr) { reviews(states: [PENDING], first: 1) { nodes { id body comments(first: 100) { nodes { id path line startLine subjectType outdated body replyTo { id } } } } } } } }
```

Each comment is a draft: a new thread, or, with a `replyTo`, a reply to an existing one. More than 100 drafts need `pageInfo { hasNextPage endCursor }` and `after:` on `comments` to page through them, before the question or any change. A `body` the review already has is a draft too, for the review body. `line` is where a draft sits at the head, and comments added to the review attach to the head too, whatever commit the review started on. Give a draft that stays its new text, in its place:

```graphql
mutation($comment: ID!, $body: String!) { updatePullRequestReviewComment(input: {pullRequestReviewCommentId: $comment, body: $body}) { pullRequestReviewComment { id } } }
```

Delete a draft that goes. Deleting a pending review's last draft deletes the review too:

```graphql
mutation($comment: ID!) { deletePullRequestReviewComment(input: {id: $comment}) { pullRequestReview { id } } }
```

A draft thread with `outdated` true sits on lines the head has changed: when it stays, add its new text as a new comment where its code now sits, then delete the draft.

## Title and description

Fix what is wrong in form only: typos, capital letters and formatting, by the repository's own style, such as its recent merged PR titles and its PR template. A change to what the title or description says stays a finding, for the author.

`gh pr edit <pr> --repo <owner>/<repo> --title '<title>'` sets the title. For the description, save it with `gh pr view <pr> --repo <owner>/<repo> --json body --jq .body > <file>`, change only the characters to fix, keeping its line endings, and set it with `gh pr edit <pr> --repo <owner>/<repo> --body-file <file>`. Editing someone else's PR needs write access to the repository; when `gh pr edit` is refused, the fix becomes a Nit in the review body.

The review body names each edit with its reason, such as `Edited the title from "Fix Null dates" to "fix: handle null dates", to match the commit style.`

## Evidence

The UI is what people see: components, templates, styles and screens. An API contract is what an endpoint takes and returns: request and response types, controllers, and schemas such as OpenAPI, GraphQL or protobuf. A PR claims to make code faster or lighter when its title, description, commits or linked issue say so, such as a `perf:` commit or `cuts the page's load time`.

A description shows a screenshot or a video with `![`, `<img`, `<video`, or a bare `https://github.com/user-attachments/assets/` link on its own line, which GitHub renders. It shows a JSON sample in a fenced `json` block, or a JSON body in another block. It shows a benchmark as numbers measured on both versions, such as a before and after table or a tool's own comparison, or as a link to a CI benchmark result, such as CodSpeed's or Bencher's.

The finding names what changed and what to add:

```markdown
**Minor:** This PR changes the sign-in form, but the description has no screenshots. Please add before and after screenshots, so reviewers can see the change without running it. If it helps, the `pr-evidence` skill can add them.
```
