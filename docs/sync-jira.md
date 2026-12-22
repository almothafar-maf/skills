# sync-jira

Keeps your Jira tickets in step with your GitHub work, so you do not update them by hand. As your PRs open, merge and reach dev, it moves each ticket's status, links its PRs and records its release. It also drafts tickets for work that has none, adds Jira keys to PRs, and fixes assignees that do not match who does the work; those changes, and any change to someone else's ticket, wait for your go. The agent follows [its SKILL.md](../skills/sync-jira/SKILL.md).

## Example

Your PR #57 for PROJ-12 merged last week and is on dev. Your open PR #61 adds saved cards at checkout but has no ticket. Your open PR #58 is linked from PROJ-14's description but does not name its key. You run `/sync-jira`. It moves PROJ-12 to testing at once, since the ticket is yours, and replies:

> ⏸️ **Waiting for your answer: 2 items.** Reply `go` to apply them all, or name the numbers to change or drop, such as `go, drop 2`.
>
> **New tickets**
>
> 1. `[Web] Checkout: customers can save a card for later`: Story, epic PROJ-3, starts in In progress. From PR #61.
>
> **PR edits**
>
> 2. PR #58: title `feat(PROJ-14): …`, and the key on the body's Jira line
>
> ---
>
> **Already applied**
>
> - PROJ-12 → Testing: PR #57 is on dev, its description now says how to check it, and a comment gives QA the test steps
>
> **Skipped**
>
> - PR #60 `chore(deps): bump eslint`, maintenance
>
> ⏸️ **Waiting for your answer on items 1 and 2.** Reply `go`, or name the numbers to change or drop.

You reply `go`. It creates the ticket in In progress, since PR #61 is still open, edits PR #58, then re-reads everything it changed and reports.

## Run it

Run `/sync-jira` in a repository, alone or followed by PR or issue numbers, Jira keys, a date, or instructions such as `statuses only`, `create missing tickets` or `fix assignees`. Alone, it covers your own work: your open PRs and issues, your PRs merged in the last 30 days, and your unresolved tickets.

It needs the Atlassian MCP server connected in your agent at `https://mcp.atlassian.com/v2/mcp?tools=all`, and `gh` signed in.

## First run

The first run in a repository drafts its Jira config, `docs/agents/jira.md`, from the repository and the Jira project, and saves it once you confirm; [config.md](../skills/sync-jira/config.md) lists what it holds. Its optional Rules hold what only that repository does, such as an extra line its tickets carry, and win over the skill's defaults. Your text after `/sync-jira` wins over them, and a Rule never stands in for your go. A repository with its own `sync-jira` skill keeps using that one.

## What it changes

On your own tickets it applies status moves, links, labels and release details, then lists them. A ticket it moves to testing also gets one comment for QA: the test steps in plain English, with the exact dev links and the expected results it checked on dev. It also flags a ticket or issue whose assignee is not the person doing the work, and offers the fix; by default it checks only your own work. When a PR closes without merging and no other PR takes over its work, its ticket never reaches testing: with no PR left, it offers to move the ticket back to To Do, and beside merged PRs it asks whether to split that work into a new ticket, take it out of the ticket's scope, or leave the ticket in progress.

Creating a ticket, editing a PR, changing a ticket's scope or moving it back, changing an assignee, or changing a ticket assigned to someone else or to nobody waits for your go, unless your text already asked for it. Editing a PR includes one that merged without its key while no release holds it yet: its title and body get the key, and so do its release notes when the release tool lets them, through a commit override with release-please or the PR title for notes built from titles. That plan opens and closes with a ⏸️ line counting the items that wait for you, numbered so that `go` or `go, drop 3` answers them all, and until you answer, every later reply in the session starts with that line.

Its comments, for QA and for a release, end with the line _Posted with the sync-jira agent skill._, so a Jira search shows who uses it, as [Who uses the skills](adoption.md) explains.

## Cost

A run takes a while and uses a lot of tokens, since it reads every PR, issue and ticket in its scope to the last page and re-reads each ticket it changes. A full run on one repository, over 29 tickets and 40 merged PRs, took about 35 minutes and 92 model calls on Claude Opus 5.5, reading about 25 million input tokens, most of them from the prompt cache, and writing about 220 thousand. A narrower run reads less: name PRs, issues, Jira keys or a date, and keep the full run for a regular check-in, such as once a week or after a release.
