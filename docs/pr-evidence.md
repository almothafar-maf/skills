# pr-evidence

Shows reviewers what a pull request changes, in its description, so they need not run the code. For a UI change it adds screenshots from before and after, and offers a video for animations and flows. For an API change it adds the curl and the real response, with no secrets in either. For a file the code makes, such as a PDF or an email, it shows the file as its users see it. The captures never go into git. The agent follows [its SKILL.md](../skills/pr-evidence/SKILL.md).

## Example

Your PR turns the Save button green and adds `discount` to the response of `POST /v1/orders`. You run `/pr-evidence`. It starts the app twice, from the PR's base and from its branch, takes the same screenshot on each and calls the endpoint, then fills the evidence section of the description:

````markdown
Captured on a1b2c3d, befores on e4f5a6b.

**Changed**

| Change | Screenshot |
| --- | --- |
| **1. Before**: grey Save button on the order form | ![1-save-button-before](https://github.com/user-attachments/assets/…) |
| **1. After**: green Save button on the order form | ![1-save-button-after](https://github.com/user-attachments/assets/…) |

**`POST /v1/orders`**: adds `discount` to the response (201, trimmed to the changed fields)

```bash
curl -sS -X POST "$BASE_URL/v1/orders" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"sku": "A-1", "quantity": 2, "coupon": "SPRING"}'
```

```json
{"id": 42, "total": 18.0, "discount": {"code": "SPRING", "amount": 2.0}}
```
````

When it cannot upload the two screenshots itself, it opens their folder, and you drop each file on its placeholder in the description and reply `done`.

## Run it

Run `/pr-evidence` on a PR's branch, alone or followed by a PR number or URL, `ui` or `api`, the URL of an app already running, or instructions such as `dark mode too` or `with a video`. Alone, it covers the current branch's PR and every change in it that users see or clients call. Agents also start it on their own when they open or update a PR with such a change, or when you ask for screenshots, a video, a before/after or a sample response.

It needs `gh` signed in, and the app runnable on your machine: it runs the PR's base too, from a separate worktree, for the before captures. It captures web pages with Playwright through `npx`, and uses `jq` for samples, `ffmpeg` to turn recordings into MP4 and pull frames to check them, and LibreOffice and poppler to render documents off macOS, when they are installed.

## What it changes

It edits only the sections of the PR description that its template keeps for evidence, such as Verification or Screenshots: a table of before and after rows for changed UI, a table of description and screenshot rows for new UI, and each API change's curl and response, with any token in it redacted. It ticks the template's checkboxes for screenshots, recordings or samples once the evidence proves them, and marks those that do not apply `n/a`. The rest of the description, other checkboxes included, stays as it finds it.

UI changes go in as screenshots. For motion, such as a transition, or a change that spans several steps of a flow, it also records a video while taking the screenshots, and its report offers the video with its length, size and path, so you can watch it first. Only a video you take goes into the PR, as an MP4 at most 1280 pixels wide that GitHub plays in place, a fraction of the size of the same clip as a GIF; one you decline is deleted.

Captures live in `~/pr-evidence/<owner>/<repo>/pr-<n>/`, named after their place in the description, such as `1-save-button-before.png`, and never in the repository or on any branch; delete the folder once the PR merges. Uploaded files are visible to anyone who can see the repository, which for a public one means anyone with the link. With `gh` 2.99 or later on GitHub.com or GHE.com, and push access to the repository, it uploads them itself with `gh pr edit --attach`. Otherwise it opens the folder and leaves a placeholder for each file; once you have dropped them in and replied `done`, it checks each one is in its place and ticks the boxes they settle. A later run re-captures only what new commits or a new base change, and deletes the captures nothing uses.

Editing a PR someone else opened waits for your go.

## Cost

Most of a run goes on starting the app twice, once for the base and once for the PR, then a few seconds for each capture, which the agent opens to check. A video on offer records while the screenshots are taken, so it adds no run of its own. A PR with nothing to see or call ends once its diff is read.
