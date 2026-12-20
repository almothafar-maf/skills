# pr-evidence

Puts the evidence of a pull request's change in its description: before/after screenshots of UI changes, with a video offered for motion and flows, real responses with a secret-free curl for API and contract changes, and rendered views of the files it outputs. The agent follows [its SKILL.md](../skills/pr-evidence/SKILL.md).

## Run it

Run `/pr-evidence` on a PR's branch, alone or followed by a PR number or URL, `ui` or `api`, the URL of an app already running, or instructions such as `dark mode too` or `with a video`. Alone, it covers the current branch's PR and every change in it that users see or clients call. Agents also start it on their own when they open or update a PR with such a change, or when you ask for screenshots, a video, a before/after or a sample response.

It needs `gh` signed in, and the app runnable on your machine: it runs the PR's base too, from a separate worktree, for the before captures. It captures web pages with Playwright through `npx`, and uses `jq` for samples, `ffmpeg` to turn recordings into MP4 and pull frames to check them, and LibreOffice and poppler to render documents off macOS, when they are installed.

## What it changes

It edits only the sections of the PR description that its template keeps for evidence, such as Verification or Screenshots: a table of before and after rows for changed UI, a table of description and screenshot rows for new UI, and each API change's curl and response, with any token in it redacted. It ticks the template's checkboxes for screenshots, recordings or samples once the evidence proves them, and marks those that do not apply `n/a`. The rest of the description, other checkboxes included, stays as it finds it.

UI changes go in as screenshots. For motion, such as a transition, or a change that spans several steps of a flow, it also records a video while taking the screenshots, and its report offers the video with its length, size and path, so you can watch it first. Only a video you take goes into the PR, as an MP4 at most 1280 pixels wide that GitHub plays in place, a fraction of the size of the same clip as a GIF; one you decline is deleted.

Captures live in `~/pr-evidence/<owner>-<repo>/<head-owner>-<branch>/`, named after their place in the description, such as `1-save-button-before.png`, and never in the repository or on any branch; delete the folder once the PR merges. Uploaded files are visible to anyone who can see the repository, which for a public one means anyone with the link. With `gh` 2.99 or later on GitHub.com or GHE.com, and push access to the repository, it uploads them itself with `gh pr edit --attach`. Otherwise it opens the folder and leaves a placeholder for each file; once you have dropped them in and replied `done`, it checks each one is in its place and ticks the boxes they settle. A later run re-captures only what new commits change, and deletes the captures nothing uses.

Editing a PR someone else opened waits for your go.

## Cost

Most of a run goes on starting the app twice, once for the base and once for the PR, then a few seconds for each capture, which the agent opens to check. A video on offer records while the screenshots are taken, so it adds no run of its own. A PR with nothing to see or call ends once its diff is read.
