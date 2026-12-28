---
name: pr-evidence
description: "Put evidence of a pull request's change in its description: before/after screenshots of UI changes, real responses with a secret-free curl for API and contract changes, rendered views of the files it outputs, and before/after benchmarks of performance changes. Use when opening or updating a PR that changes what users see or what clients receive, or that sets out to make code faster or lighter, or when asked for screenshots, a video, a before/after, a sample response or a benchmark."
argument-hint: "[PR number or URL, ui, api, perf, app URL, or instructions]"
---

# PR evidence

Shows a pull request's reviewers what it changes, in its description: screenshots of the UI before and after, with a video offered where they fall short, real responses from each API it changes with the curl that got them, the files it outputs, rendered the way their users see them, and for a change that sets out to make code faster or lighter, one benchmark run on both versions, with the command that ran it. Every capture lives in one folder outside the repository, named and numbered after its place in the description, so the folder and the description always hold the same set.

Text typed after `/pr-evidence` narrows or steers the run: a PR number or URL, `ui`, `api` or `perf` for only that kind of change, the URL of an app already running, or instructions (`dark mode too`, `mobile only`, `with a video`, `p99 at 200 connections`). Without text, the scope is the current branch's PR, or the PR being opened from it, and every change in it that users can see or clients can call, or that sets out to make code faster or lighter.

How to capture, sample, render, benchmark and attach is in [reference.md](./reference.md).

## Items, slots and the folder

An **item** is one change a reviewer should see: a screen or state that changed or is new, a response that changed or is new, a file the code outputs, or a path the change sets out to make faster or lighter. Items with files are numbered from 1, in the order the description shows them, across its tables and with no gaps. A **slot** is one row of a table in the description, and holds one file:

- A changed item has two slots, a before and an after: `<n>-<slug>-before.<ext>` and `<n>-<slug>-after.<ext>`.
- A new item has one: `<n>-<slug>.<ext>`.

The slug names what the item shows, in kebab case, as in `1-save-button-before.png` or `3-checkout-flow.mp4`; a video follows every rule an image does. A slot's alt text is its file name without the extension.

The files live in the **folder** `~/pr-evidence/<owner>/<repo>/pr-<n>/`, for the PR `<owner>/<repo>#<n>`. Before the PR opens, it is `~/pr-evidence/<owner>/<repo>/branch/<head-owner>/<branch>/`: the owner of the remote the branch is pushed to, and the branch name as it is, each `/` in it making a subfolder, so neither two forks' `patch-1` branches nor `feature/ui` and `feature-ui` share a folder. Step 5 moves it to `pr-<n>` once the PR opens. When the agent cannot write there, the folder is the same path under the system temp directory, named in the report. It holds exactly one file per slot, besides working files, whose names start with `.`, and nothing in it is committed or pushed to any branch.

**Videos are offers.** Screenshots show the UI. Motion that changed or is new, such as a transition or a drag, and a change that spans several steps of a flow, such as a new checkout, also get a video, recorded while their screenshots are taken and offered in the report. Until the user answers, the recording waits in the folder as `.offer-<slug>.mp4`, or as a `-before` and an `-after` for a changed item. A taken offer, like a video the user asked for in the text, becomes an item of its own, numbered right after the items it shows, and follows every rule an image does; a declined one is deleted, so the PR holds only the videos the user chose.

## Ground rules

- **Live**: every capture, sample and benchmark comes from running the PR's code, and each before from running its base. When an API cannot run, its sample comes from a test or fixture and is labelled with that source; nothing is made up.
- **Secret-free**: a curl or benchmark command carries each credential, a session cookie included, as a shell variable, such as `$TOKEN`. Samples and captures show test accounts and seed data, so they hold no personal data, and each credential that still shows, such as the token a sign-in returns or a key on a settings page, is redacted as [Redacting](./reference.md#redacting) shows.
- **Like for like**: a before and its after share the data, account, viewport, theme, locale and state, and for a benchmark the machine, build and load too, so the change is their only difference.
- **Honest numbers**: a benchmark warms up and repeats each version, and each number that varies from run to run goes in with its spread; a difference [Reading the numbers](./reference.md#reading-the-numbers) cannot tell from noise goes in as no measurable change, and a result that misses what the PR claims goes in as measured.
- **Safe calls**: a request that writes data, and every load test, runs against a local or disposable environment.
- **In the description**: the evidence goes in the PR description, in the section its template keeps for it, and the files reach GitHub only as attachments to that description.
- **Confirm first**: editing a PR that someone else opened waits for the user's go. Put the plan in your reply and end the turn.

## 1. Read the change

Find the PR: the number or URL in the text, or else the current branch's, with `gh pr view --json number,url,body,baseRefName,headRefOid,author`. With no PR yet, work from the branch and its base, the repository's default branch unless the user names another (`gh repo view --json defaultBranchRef --jq .defaultBranchRef.name`), for the body the PR will open with in step 5. Read the diff, `gh pr diff <n>`, or before the PR opens, `git diff FETCH_HEAD...HEAD` after `git fetch <remote> <base>`, `<remote>` being the base repository's remote ([Running both versions](./reference.md#running-both-versions)), and list the items:

- **UI**: each screen, component or state whose look or behaviour changed, or that is new, with each step of a flow an item of its own. Mark the items that get a video offer.
- **Contract**: each endpoint, schema, event or command whose request, response or output changed or is new, including each new error.
- **Output**: each file the code makes that changed or is new, such as an export, a report or an email.
- **Performance**: each path the change sets out to make faster or lighter, as the PR's title, description, commits or linked issue say, or as its diff plainly aims at, such as a cache, an index, a batched query or a smaller bundle. Note the metric that shows the gain, such as latency, throughput, memory, query count or size, and each one the change could cost, such as the memory a cache holds.

For each item, note how to reach it: the route, the state and the data; the request; the command; or the load that exercises the path. When no item is left, as for a refactor or a change to tests or CI, say so and stop.

**Done when** every changed file is part of an item or marked as changing nothing a user sees or a client receives, and every speed or size gain the PR or its commits claim is an item.

## 2. Find where it goes

Read the PR template: `pull_request_template.md` at the root, in `.github/` or in `docs/`, in any letter case, or the files of a `PULL_REQUEST_TEMPLATE/` folder in one of those places. When the repository has none, GitHub uses the one in the same places of the owner's public `.github` repository. Find each item's section in the description, or in the template when there is no PR yet: UI items go under a heading such as Screenshots, Demo or Before and after, contract and output items under one such as Verification, Testing or How to test, and performance items under one such as Performance or Benchmarks, or else with the contract items; one section takes them all when the template has only one. Without such a section, add `## Verification` at the end. Keep the template's prompts, and replace its placeholder text, such as `N/A`.

List the **evidence boxes**: the checkboxes, in any section, that ask for what this run makes, such as screenshots, a recording, a sample response, a benchmark or the change tried by hand. Every other box, such as `Tests added` or `Docs updated`, stays as the author set it. Then read what an earlier run left: the slots and benchmarks already in the description, the files in the folder, and the commits on the description's `Captured on` line.

**Done when** each item has its section, each evidence box is listed, and the slots, benchmarks and files of any earlier run are known.

## 3. Capture

Capture each slot as [Screenshots and videos](./reference.md#screenshots-and-videos) shows, each after from the PR's head and each before from its base, run side by side as [Running both versions](./reference.md#running-both-versions) shows. Call each contract item as [Contract samples](./reference.md#contract-samples) shows, render each output as [Outputs](./reference.md#outputs) shows, and measure each performance item as [Benchmarks](./reference.md#benchmarks) shows. Record each video offer in the session that takes its screenshots, on both versions for a changed item, as [Recording a video](./reference.md#recording-a-video) shows.

Before capturing a slot, reuse what a run already made. A file from an earlier run, a recording on offer included, stays when nothing it shows has changed since the commit the `Captured on` line records for it: the head for an after or a new item, and the base for a before, which moves without the head when the PR is retargeted. A benchmark stays on the same terms, as a pair: when either version needs measuring again, measure both in one session, since numbers from two sessions do not compare. A capture made for another slot that shows this one too, or an upload a run on another machine left in this slot, is copied into the folder under the slot's name ([Reusing a file](./reference.md#reusing-a-file)). A screenshot from the linked issue, or one the author pasted, stands in only for a before the base cannot show, with its source in its label.

When an item needs what the agent lacks, such as credentials, a device, a service it cannot reach or data at the scale the change targets, capture every item it can first, then ask for everything missing at once, numbered under the waiting line step 6 shows, and end the turn. When nothing can run without the answer, such as a credential the whole app needs, ask before capturing, the same way.

**Done when** every slot has its file, every video offer its recording or the note that it is recorded once taken, every contract item its sample, and every performance item its before and after numbers from one session, with a spread for each that varies from run to run, or the linked CI result that stands in; and you have looked at each capture and recording, a video through its frames ([Checking a video](./reference.md#checking-a-video)), and it shows its item: the change itself, not a sign-in page, a spinner or an error; and at each benchmark's runs, and they measured the changed path, as [Reading the numbers](./reference.md#reading-the-numbers) checks.

## 4. Reconcile the folder

Match the folder to the slots, one to one. Delete each file that fills no slot, such as an older take or the capture of an item since dropped; rename a file whose item's number or slug moved; and renumber the items to close any gap, renaming their files and labels with them. A slot whose item is gone leaves the description. Working files stay out of the match; delete a recording on offer whose item is gone.

**Done when** the folder's file names, working files aside, are exactly the slots' file names.

## 5. Write and attach

Start from the description as it is now: with the PR open, read it again just before writing, `gh pr view <n> --json body --jq .body`, and change only its evidence sections, its boxes, the usage tag and the code spans [Checking the description](./reference.md#checking-the-description) asks for, so what a bot or the author added since step 2, such as a ticket link, stays. Write each item into its section as [Description layout](./reference.md#description-layout) shows: changed UI as a table of before and after rows, new UI as a table of description and screenshot rows, each contract item as its curl and response, with its output beneath it, and each performance item as a table of its before and after numbers, with the command that measured them. Set the `Captured on` line to the head commit and, when there are befores, the base commit they ran from.

End the description with the **usage tag**, on a line of its own, unless it has one already: `<!-- agent-skill pr-evidence -->`. GitHub does not show it, and a search for it shows who uses the skills.

Tick each evidence box the description now proves. Tick an evidence box that does not apply with `n/a` and the reason after it, unless the template says what to do with one. A box that waits on the user, such as one for files they have to drop or for a recording on offer, stays unticked for the report.

Attach the new and re-captured files by the first route that works ([Attaching](./reference.md#attaching)):

1. **gh**: `gh` 2.99 or later, on GitHub.com or GHE.com, with push access to the repository. Write the description to `<folder>/.body.md` with each new file's slot as `![<name>](./<file>)`, then run `gh pr edit <n> --body-file <folder>/.body.md --attach <folder>/<file>`, one `--attach` per file. gh uploads each file and puts its URL in its slot.
2. **Browser**: an agent that drives a browser signed in to GitHub uploads each file in the description editor, in its slot.
3. **User**: each slot holds its file name as a plain-text placeholder, such as 1-save-button-before.png. Save the description, then open the folder for the user ([Opening the folder](./reference.md#opening-the-folder)), who drops each file on its placeholder; in a remote session, the report says what to do instead, as that section shows.

With no PR yet, route 1 opens it with `gh pr create --base <base> --title <title>` and the same flags; routes 2 and 3 first open it with that command and `--body-file` alone, a placeholder in each slot, then upload to it. Once it opens, move the folder to its `pr-<n>` path.

**Done when** the description holds every item and the usage tag, and every slot holds its uploaded file or its placeholder.

## 6. Verify and report

Re-read the description into `<folder>/.body.md`, with `gh pr view <n> --json body --jq .body`, and check every slot against the folder as [Checking the description](./reference.md#checking-the-description) lists. Fix what fails, then delete `.body.md`.

Report the PR's link, its items, each benchmark that shows less than the PR claims, and the folder, which can be deleted once the PR merges. When the user has something to do or decide, number each task with the boxes it settles, and each video offer with what it shows, its length, size and path, and that it stays out of the PR unless taken. Open and close the report with the waiting line, and end the turn:

> ⏸️ **Waiting for you: 2 items.** Reply `done` once the files are in, and the run checks every slot and ticks the boxes they settle; answer the video offer `yes` or `no`.

The report stays open until the user answers: a reply about something else starts with the waiting line. On `done`, run this step again: put each upload in its slot, drop the placeholders, and tick the boxes the evidence now proves. On an answered offer, rename a taken recording to its slot, recording it first as step 3 does when it has none, or delete a declined one and mark a box only it would settle `n/a` with the reason, then run steps 4 to 6 again.

**Done when** every slot shows its uploaded file and no offer is open, or the user has the numbered list of what is left to do or decide.
