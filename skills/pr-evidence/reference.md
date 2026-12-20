# Capturing and attaching evidence

The recipes `/pr-evidence` follows, whatever the stack. `<folder>` is the run's evidence folder and `<n>-<slug>` a slot's file name, as [SKILL.md](./SKILL.md#items-slots-and-the-folder) defines them.

## Running both versions

The after runs from the PR's head and the before from its base, each on a port of its own, with the same seed data, account and feature flags. The after runs in the working tree when it is on the PR's head; otherwise, such as for someone else's PR, it gets a worktree too: `git fetch origin pull/<n>/head`, then `git worktree add --detach <path> FETCH_HEAD`. The before runs in a worktree of its own, so the working tree stays as it is; `<head>` is the commit the after runs from, `HEAD` or the PR's `headRefOid`:

```bash
git fetch origin <base>
before="${TMPDIR:-/tmp}/pr-evidence-before-<repo>"
git worktree add --detach "$before" "$(git merge-base origin/<base> <head>)"
```

Install and start each as the repository's README or scripts say. When the PR changes the database schema, give each version a database of its own, or capture every before first and migrate after. Once the captures are done, stop both and remove each worktree with `git worktree remove --force <path>`.

When the base cannot run, a capture of the same state from a deployed environment that runs the base, such as staging, from the linked issue or from an earlier PR can stand in, with its source in its label.

## Screenshots and videos

Capture a before and its after with the same settings:

- **Frame** the change: crop to the part that changed, with enough around it to place it; take the whole page only when the layout is the change.
- **Scale** 2×, so text stays sharp, at the viewport the change targets: 1280 by 800 unless it targets a phone or a wide screen.
- **Settle** first: fonts and images loaded, spinners gone, and animations done unless they are the change.

A web page, with the Playwright CLI, after `npx playwright install chromium` once:

```bash
npx playwright screenshot --device "Desktop Chrome HiDPI" --viewport-size "1280, 800" \
  --color-scheme light --lang en-US --timezone UTC --wait-for-selector "<selector>" \
  "<url>" "<folder>/<n>-<slug>-after.png"
```

`--full-page` takes the whole page, and `--device "iPhone 15"`, without `--viewport-size`, a phone. For a page behind sign-in, save a session once with `npx playwright open --save-storage "${TMPDIR:-/tmp}/pr-evidence-auth.json" "<url>"`, sign in there with a test account and close the browser, then pass `--load-storage` with the same file to each capture; delete the file when done, since it holds the session. For a state the CLI cannot reach, such as an open dialog, or to capture one element, write a short Playwright script that gets there and calls `locator.screenshot({ path })`; an agent with browser tools of its own can use those.

Other platforms:

| Platform | Screenshot | Video |
| --- | --- | --- |
| iOS simulator | `xcrun simctl io booted screenshot <file>.png` | `xcrun simctl io booted recordVideo --codec=h264 <file>.mp4`, stopped with Ctrl-C |
| Android | `adb exec-out screencap -p > <file>.png` | `adb shell screenrecord --time-limit 30 /sdcard/<file>.mp4`, then `adb pull /sdcard/<file>.mp4 <folder>/` |
| macOS window or region | `screencapture -x -R<x>,<y>,<w>,<h> <file>.png` | `screencapture -x -v -V30 -R<x>,<y>,<w>,<h> <file>.mov` |

`screencapture` needs the Screen Recording permission for the terminal it runs in.

A video shows motion or a flow of steps: 30 seconds or less, framed to the app, without sound, as MP4 in H.264, which every browser plays. A Playwright context records each of its pages as WebM when created with `recordVideo: { dir, size }`, and saves the video when the context closes. ffmpeg turns a recording into MP4:

```bash
ffmpeg -i <recording> -c:v libx264 -pix_fmt yuv420p -crf 28 -an "<folder>/<n>-<slug>.mp4"
```

GitHub takes images up to 10 MB, and videos up to 10 MB from a repository whose owner is on a free plan, or 100 MB on a paid plan; add `-vf scale=1280:-2` to shrink a video still over its limit. Without ffmpeg, a WebM or MOV goes in as it is.

### Reusing a file

- A file in the repository, in another run's folder or in another slot: copy it under the slot's name.
- An upload already on GitHub, such as an image in the description or the linked issue: `curl -sSL -o "<folder>/<file>" "<url>"` fetches it from a public repository. A private repository's uploads need a browser session, so when the download fails, capture the slot again.

A slot that already holds an upload keeps its URL; the copy keeps the folder complete.

## Contract samples

Each contract item is a bold line naming the call, the change, the status and any trimming, then the curl, then the response:

````markdown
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

- **The curl** is the call that produced the sample, so a reviewer can run it: `-sS`, one option per line, the host as `$BASE_URL` unless the API is public, and credentials as variables such as `$TOKEN` or `$API_KEY`. It leaves out cookies, tracing and client headers; `-i` and the response's header lines join it only when a header is part of the change.
- **The response** is the body the call returned. One that fits on a line of about 100 characters stays on one line. A longer one is pretty-printed with `jq .`, and trimmed with jq to the fields the change touches and the identifiers that place them, as in `jq '{id, discount}'`, staying valid JSON; an array keeps one or two elements, and the bold line gives its length. The whole body goes in only when its shape is the point, such as a new endpoint's, and anything over about 40 lines folds into `<details>`, with a `<summary>` naming it and a blank line after that.
- **A changed response** shows its before and its after, or, when only a few fields change, a `diff` block: `diff -u <(jq -S . before.json) <(jq -S . after.json)`.
- **A new error** gets its own sample: the call that triggers it, its status and its body.
- **Other contracts** take the same shape: GraphQL as a curl that posts the query; gRPC with `grpcurl -d '<json>' <host:port> <package.Service/Method>`; an event or message as its topic and payload; a command as the command line and its output, in a `console` block.

When the API cannot run, the curl still shows the call, and the bold line names the test or fixture the response comes from.

## Outputs

Show each file the way its users see it. Download one an API returns with the item's curl and `-o <file>`.

| Output | Evidence |
| --- | --- |
| JSON, XML, YAML, CSV or text | The text in a code block, formatted, such as with `jq .` or `xmllint --format -`, and trimmed as a response is; a CSV as its header and first rows |
| Markdown | Rendered, inside `<details>` |
| HTML, such as an email | A screenshot of the page: `npx playwright screenshot "file://<path>" <file>.png` |
| Spreadsheet, document or slides | On macOS, `qlmanage -p -o <dir> <file>` writes its Quick Look preview as HTML, in a folder in `<dir>` named after the file with `.qlpreview` added: screenshot its `Preview.html` with `--full-page`, or for a workbook the page of each sheet, an `Attachment<n>.html` in the order `Preview.html` lists the sheets. Elsewhere, `soffice --headless --convert-to pdf --outdir <dir> <file>`, then render it as a PDF |
| PDF | On macOS, `qlmanage -t -s 1600 -o <dir> <file>` renders the first page; `pdftoppm -png -r 110 -f <page> -l <page> -singlefile <file> <dir>/<name>` renders any page |
| Image, such as a chart | The file itself |
| Archive | Its listing, from `unzip -l` or `tar -tvf`, in a code block |
| Anything else | A screenshot of it open in the app its users open it with |

A rendered output is a slot like a screenshot, so it takes the slot's name: `qlmanage` names its output after the input, such as `report.xlsx.png`.

## Description layout

A section gets only the tables it has items for. The `Captured on` line opens the first section that holds evidence, and GitHub links its short commit hash:

```markdown
Captured on <short sha>.

**Changed**

| Change | Screenshot |
| --- | --- |
| **1. Before**: <what it shows> | ![1-<slug>-before](./1-<slug>-before.png) |
| **1. After**: <what it shows> | ![1-<slug>-after](./1-<slug>-after.png) |

**New**

| Description | Screenshot |
| --- | --- |
| **2.** <what it is, and where to find it> | `2-<slug>.png` |
```

- Each label says what its file shows, so the table reads without its images.
- A slot that waits on the user holds its file name in a code span, as item 2 does here.
- A video sits in the Screenshot column like an image.
- An output goes under its contract item's response, or on its own when no call makes it, in a table of the same shape; its number runs on from the items before it.
- A box that does not apply reads `- [x] <its text>: n/a, <reason>`.

## Attaching

GitHub keeps attachments in its own storage, under `https://github.com/user-attachments/`, apart from every branch. An upload in a public repository is visible to anyone with its link, and one in a private or internal repository only to those who can see the repository.

### With gh

`gh pr edit` and `gh pr create` take `--attach` from gh 2.99, and `gh pr edit --help` lists it. It works on GitHub.com and GHE.com, not on GitHub Enterprise Server, and needs push access: `gh api repos/<owner>/<repo> --jq .permissions.push` answers `true`. A contributor without it, such as one whose PR comes from a fork, takes another route.

- gh turns each `![<name>](./<file>)` in the body file whose file is attached into the upload's URL, and keeps the alt text. A path is read from the body file's folder first. An `<img>` tag and a path in a code span stay as they are, and a file attached without a reference is added at the end of the description, so every attached file needs its reference.
- A video comes back as `[<name>](<url>)` inside a table, which GitHub still plays, and as the bare URL on a line of its own.
- A slot already uploaded keeps its URL in the body file: attach only new and re-captured files, up to 50 per command.
- When some uploads fail, gh still updates the PR with the rest and exits non-zero. The failed slots keep their `./` paths, so run it again for those files.

### With a browser

Open the PR, edit the description, put the cursor on each placeholder and upload its file through the editor's attach control, and save once GitHub has replaced every `Uploading` text with its link.

### By the user

Save the description with its placeholders, open the folder, and list the steps for the user: edit the description, then click each placeholder and drop its file from the folder on it. GitHub inserts an image as `<img … alt="<file name without its extension>" src="…">`, and a video as its bare URL.

#### Opening the folder

| System | Command |
| --- | --- |
| macOS | `open <folder>` |
| Linux | `xdg-open <folder>` |
| WSL | `explorer.exe "$(wslpath -w <folder>)"`, which exits 1 even when it opens the folder |
| Windows | `explorer <folder>`, with backslashes |

## Checking the description

- Every slot holds its upload, a URL under `https://github.com/user-attachments/`: an image as `![<name>](<url>)` or `<img … src="<url>">`, a video as `[<name>](<url>)` or the bare URL. A slot that waits on the user holds its placeholder.
- No local path is left, `./` or the folder's, and no `Uploading` text, which a save before an upload finished leaves behind.
- Each table row sits on one line with its two cells; join a row a drop split.
- An upload outside its slot moves into it: an image by its alt text, which names its file. A video carries no name, so ask the user which slot one outside its row fills. A placeholder beside its upload is deleted.
- Labels, numbers, alt texts and file names agree, and the folder holds one file per slot.
- Every evidence box is ticked, ticked as `n/a`, or on the user's list.
- The description renders as meant: `gh api markdown -f mode=gfm -f context=<owner>/<repo> -F text=@<folder>/.body.md` returns a `<table>` for each table, and an `<img>` or `<video>` for each uploaded slot.
