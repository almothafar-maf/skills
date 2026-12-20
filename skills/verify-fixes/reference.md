# GitHub and git mechanics

The queries and commands `/verify-fixes` runs; posting is in [post-findings' reference](../post-findings/reference.md). `<owner>/<repo>` and `<pr>` are the pull request's, `<head>` is its head commit and `<base>` its base branch, `<me>` is the user's login from `gh api user --jq .login`, and `origin` is the remote of the PR's base repository.

## The user's reviews

```graphql
query($owner: String!, $repo: String!, $pr: Int!, $me: String!) { repository(owner: $owner, name: $repo) { pullRequest(number: $pr) { reviews(author: $me, states: [APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED], last: 100) { nodes { state submittedAt commit { oid } url body comments(first: 100) { nodes { replyTo { id } } } } } } } }
```

Run it as `gh api graphql -f query='<document>' -f owner=<owner> -f repo=<repo> -F pr=<pr> -f me=<me>`. The nodes come oldest first. A reply the user wrote in a thread on its own is filed as a review too, on the head of that moment: a `COMMENTED` one with an empty `body` and one or more comments, each with a `replyTo`. Leave those out; the last review left is the latest, and its `commit.oid` is the review commit. A review's `body` can hold findings placed there, each opening with its label.

## Threads

```graphql
query($owner: String!, $repo: String!, $pr: Int!) { repository(owner: $owner, name: $repo) { pullRequest(number: $pr) { author { login } reviewThreads(first: 100) { nodes { id isResolved isOutdated path line startLine originalLine subjectType resolvedBy { login } comments(first: 50) { nodes { author { login } body createdAt url } } } } } } }
```

`author` is the PR's author: when it is `<me>`, it is the user's own PR. A thread's comments come oldest first: the first one's `author` shows who started it, a later one by `<me>` that the user wrote in it, and `@<me>` in a `body` after their last comment a mention they have not answered. `resolvedBy` names who resolved one. `isOutdated` means the code under it has changed since it was written: `line` is where it sits now, or null when its lines are gone, and `originalLine` where it sat then. `subjectType` `FILE` marks a file comment. A PR with more than 100 threads needs `pageInfo { hasNextPage endCursor }` and `after:` to page through them.

## Changes since the review

```sh
git fetch origin <base> pull/<pr>/head
git cat-file -e <review commit> || git fetch origin <review commit>
```

GitHub keeps a commit that a force-push replaced, so fetching it by its SHA works. When it cannot be fetched, what changed since the review is unknown: read the PR's whole diff instead, from `gh pr diff <pr> --repo <owner>/<repo>`, and say so in the report.

- When `git merge-base --is-ancestor <review commit> <head>` succeeds, the author added commits on top: `git log -p --no-merges <review commit>..<head> ^origin/<base>` shows each with its message, without the commits that merges brought in from the base branch. `git log --merges <review commit>..<head>` lists those merges, and `git show --remerge-diff <merge>` shows how one that had conflicts resolved them.
- When it fails, the branch was rebased or rewritten: `git diff <review commit> <head> -- <files>` shows what changed, over the files the PR changes now and those it changed at the review, which `git diff --name-only $(git merge-base origin/<base> <review commit>) <review commit>` lists; a file the author put back to the base's version is only in the second list. Lines the base branch changed since the review commit, which `git log -p <review commit>..origin/<base> -- <file>` lists, are not the author's.

`gh pr view <pr> --repo <owner>/<repo> --json files --jq '.files[].path'` lists the files the PR changes.

## Merge state and checks

`gh pr view <pr> --repo <owner>/<repo> --json mergeable,mergeStateStatus`: `mergeable` is `CONFLICTING` when the PR conflicts with its base branch. `UNKNOWN` means GitHub has not worked it out yet: read it once more a few seconds later, and report it as unknown if it still is.

`gh pr checks <pr> --repo <owner>/<repo> --required --json name,bucket,link` lists the checks a merge requires, each with its `bucket`: `pass`, `fail`, `pending`, `skipping` or `cancel`. A `fail` or a `cancel` blocks the merge; a `pending` one goes in the report. The command exits 8 while a check is pending, and exits 1 with a message that no checks were reported when there are none to list, which means none is failing.
