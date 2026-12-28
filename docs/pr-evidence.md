# pr-evidence

Shows reviewers what a pull request changes, in its description, so they need not run the code: screenshots from before and after for a UI change, with a video offered for animations and flows; the curl and the real response, with no secrets, for an API change; any file the code makes, such as a PDF or an email, as its users see it; and benchmarks from before and after, run the same way, for a change that makes code faster or lighter. The captures never go into git. The agent follows [its SKILL.md](../skills/pr-evidence/SKILL.md).

## Example

Your PR turns the Save button green and adds `discount` to the response of `POST /v1/orders`. You run `/pr-evidence`. It starts the app twice, from the PR's base and from its branch, and on each takes the same screenshot and makes the same call. Then it fills the evidence section of the description:

````markdown
Captured on a1b2c3d, befores on e4f5a6b.

**Changed**

| Change | Screenshot |
| --- | --- |
| **1. Before**: grey Save button on the order form | ![1-save-button-before](https://github.com/user-attachments/assets/…) |
| **1. After**: green Save button on the order form | ![1-save-button-after](https://github.com/user-attachments/assets/…) |

**`POST /v1/orders`**: adds `discount` to the response (201)

```bash
curl -sS -X POST "$BASE_URL/v1/orders" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"sku": "A-1", "quantity": 2, "coupon": "SPRING"}'
```

```diff
 {
+  "discount": {
+    "amount": 2.0,
+    "code": "SPRING"
+  },
   "id": 42,
   "total": 18.0
 }
```
````

When it cannot upload the two screenshots itself, it opens their folder, and you drop each file on its placeholder in the description and reply `done`.

## Run it

Run `/pr-evidence` on a PR's branch, alone or followed by a PR number or URL, `ui`, `api` or `perf`, the URL of an app already running, or instructions such as `dark mode too`, `with a video` or `p99 at 200 connections`. Alone, it covers the current branch's PR and every change in it that users see or clients call, or that sets out to make code faster or lighter. Agents also start it on their own when they open or update a PR with such a change, or when you ask for screenshots, a video, a before/after, a sample response or a benchmark.

It needs `gh` signed in, and the app runnable on your machine: it runs the PR's base too, from a separate worktree, for the before captures. It captures web pages with Playwright through `npx`, and uses `jq` for samples, `ffmpeg` to turn recordings into MP4 and pull frames to check them, and LibreOffice and poppler to render documents off macOS, when they are installed. A benchmark runs the repository's own when it has one, and otherwise `oha` for an endpoint or `hyperfine` for a command, from a package manager or their GitHub releases.

## What it changes

It edits only the sections of the PR description that its template keeps for evidence, such as Verification, Screenshots or Performance: a table of before and after rows for changed UI, a table of description and screenshot rows for new UI, each API change's curl and response, with any token in it redacted, and for each performance change a table of before and after numbers, with the command that measured them and the machine they come from. It ticks the template's checkboxes for screenshots, recordings, samples or benchmarks once the evidence proves them, and marks those that do not apply `n/a`. It ends the description with a tag GitHub does not show, `<!-- agent-skill pr-evidence -->`, so a search shows who uses the skill, as [Who uses the skills](adoption.md) explains. The rest of the description, other checkboxes included, stays as it finds it, except that it puts a bare placeholder such as `<code>` in a code span: GitHub reads one as an HTML tag, which left open takes in the rest of the description, the evidence included.

UI changes go in as screenshots. For motion, such as a transition, or a change that spans several steps of a flow, it also records a video while taking the screenshots, and its report offers the video with its length, size and path, so you can watch it first. Only a video you take goes into the PR, as an MP4 at most 1280 pixels wide that GitHub plays in place, a fraction of the size of the same clip as a GIF; one you decline is deleted.

Performance changes go in as numbers. It measures production builds of both versions on your machine, one at a time, with a warm-up, repeated runs and alternating rounds, and gives each number that varies from run to run its spread, so a gain smaller than the noise reads as no measurable change, and its report tells you when a benchmark shows less than the PR claims. Load tests run only against a local or disposable environment.

Captures live in `~/pr-evidence/<owner>/<repo>/pr-<n>/`, named after their place in the description, such as `1-save-button-before.png`, and never in the repository or on any branch; delete the folder once the PR merges. Uploaded files are visible to anyone who can see the repository, which for a public one means anyone with the link. With `gh` 2.99 or later on GitHub.com or GHE.com, and push access to the repository, it uploads them itself with `gh pr edit --attach`. Otherwise it opens the folder and leaves a placeholder for each file; once you have dropped them in and replied `done`, it checks each one is in its place and ticks the boxes they settle. A later run re-captures only what new commits or a new base change, and deletes the captures nothing uses.

Editing a PR someone else opened waits for your go.

## Cost

Most of a run goes on starting the app twice, once for the base and once for the PR, then a few seconds for each capture, which the agent opens to check. A video on offer records while the screenshots are taken, so it adds no run of its own. A benchmark adds its runs: about four minutes for an endpoint, at three 30-second rounds per version after a warm-up, and under a minute for a quick command; when the first rounds cannot tell the versions apart, three more of each double that. A PR with nothing to see, call or measure ends once its diff is read.
