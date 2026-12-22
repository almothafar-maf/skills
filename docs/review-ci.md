# review-ci

Finds the CI jobs that slow your pull requests down or waste runner time, and fixes them. It measures four weeks of the repository's GitHub Actions runs, proposes fixes ranked by what each one saves, and changes nothing until you answer. Every check a merge requires keeps reporting. The agent follows [its SKILL.md](../skills/review-ci/SKILL.md).

## Example

Pull requests in a repository take a long time to turn green, and some show a red ✗ although nothing failed. You run `/review-ci`. It measures the last four weeks of runs and replies with a plan like this one:

> ⏸️ **Waiting for your answer: 3 items.** Reply `go` to apply them all, or name the numbers to change or drop, such as `go, drop 3`.
>
> 1. **Edits cancel running checks.** Editing a PR's description starts its checks again and cancels the ones still running, so about 30 checks a week end as false reds: a red ✗ on code that passed. Fix: a concurrency group that cancels a run only when new code arrives. Owner: this repository. Risk: low, since a push of new code still cancels the old run. Expected: false reds fall from about 30 a week to almost none.
> 2. **Jobs run on changes they cannot affect.** The migration check runs on every push, but only 1 push in 10 changes a migration. Fix: skip it when no migration changes, so it reports as skipped and still lets the PR merge. Owner: this repository. Risk: a wrong rule could skip a check that would have failed; replaying the last 60 merged PRs through the rules found none, and if the rules themselves fail, every job runs. Expected: about 400 fewer jobs a month.
> 3. **Quick jobs queue behind builds.** A 10-second title check waits about 4 minutes for a runner behind the builds on the shared pool. Fix: ask the platform team for a pool of small runners, then move the title check to it. Owner: the platform team runs the pool, and this repository moves the job. Risk: low, since the title check holds no long-lived secret. Expected: the title check starts in under 30 seconds.
>
> ⏸️ **Waiting for your answer: 3 items.**

You reply `go, drop 3`. It opens one PR for item 1 and one for item 2, each naming the figure it should move. A week after they merge, `/review-ci re-measure` shows each figure before and after.

## Run it

Run `/review-ci` in a repository, alone or followed by a period, workflow names, `re-measure`, or instructions. Alone, it covers every workflow that runs on pull requests, over the last four complete weeks.

It needs `gh` signed in with read access to the repository's Actions, Node 18 or later, and `sqlite3`.

## What it does

It maps the pipelines that run on pull requests and the checks a merge requires, measures the runs from the GitHub API, and checks them against a list of known waste, from commits checked twice and checks cancelled into false failures to jobs run on changes they cannot affect and quick jobs queued behind builds. It then proposes fixes ranked by measured gain, each with its owner: the repository, or the platform team that runs the runners.

Nothing is committed, pushed or opened until you answer that plan; each approved fix gets its own PR, and `/review-ci re-measure` a week later reports what each one bought. Each PR's description ends with a tag GitHub does not show, `<!-- agent-skill review-ci -->`, so a search shows who uses the skill, as [Who uses the skills](adoption.md) explains.

Its scripts fetch the run history, compute the metrics, and size a runner pool by replaying the jobs it ran; [reference.md](../skills/review-ci/reference.md) defines each metric and pattern.

## Cost

Fetching takes one API request for each workflow run: about 260 runs took 40 seconds. A repository with thousands of runs a week reaches the hourly rate limit, so the run samples the weeks before its baseline, and the script waits for the limit to reset when it has to.
