# Capturing and attaching evidence

The recipes `/pr-evidence` follows, whatever the stack. `<folder>` is the run's evidence folder and `<n>-<slug>` a slot's file name, as [SKILL.md](./SKILL.md#items-slots-and-the-folder) defines them.

## Running both versions

The after runs from the PR's head and the before from its base, each on a port of its own, with the same seed data, account and feature flags. `<head>` is the PR's `headRefOid`, or `HEAD` before the PR opens. `<remote>` is the remote of the PR's base repository, as `git remote -v` lists it: `origin` in a clone of that repository, and usually `upstream` in a clone of a fork, since a fork has no `pull/` refs and its base branch can lag. With no such remote, it is the repository's URL, such as `https://github.com/<owner>/<repo>.git`.

The before runs in a worktree, which leaves the working tree as it is, in a new temporary folder that no other run shares. With the PR open, the first line fetches its head, in case it is not local, as for someone else's PR:

```bash
git fetch <remote> pull/<n>/head
git fetch <remote> <base>
before="$(mktemp -d "${TMPDIR:-/tmp}/pr-evidence-before.XXXXXX")"
git worktree add --detach "$before" "$(git merge-base FETCH_HEAD <head>)"
echo "$before"
```

That merge base is the base commit the befores run from. The after runs in the working tree when the tree is at `<head>` and `git status --porcelain` prints nothing, so it runs only what the PR holds. Otherwise, such as for someone else's PR or a tree with uncommitted changes, it gets a worktree the same way, in a `pr-evidence-after.XXXXXX` folder, at `<head>`.

Install and start each as the repository's README or scripts say. When the PR changes the database schema, give each version a database of its own, or capture every before first and migrate after. Once the captures are done, stop both and remove each worktree with `git worktree remove --force <path>`.

When the base cannot run, a capture of the same state from a deployed environment that runs the base, such as staging, from the linked issue or from an earlier PR can stand in, with its source in its label.

## Screenshots and videos

Capture a before and its after with the same settings:

- **Frame** the change: crop to the part that changed, with enough around it to place it; take the whole page only when the layout is the change.
- **Scale** 2× on a desktop, so text stays sharp, at the viewport the change targets: 1280 by 800 unless it targets a wide screen. A phone device sets its own viewport and scale.
- **Settle** first: fonts and images loaded, spinners gone, and animations done unless they are the change.

A web page, with the Playwright CLI, after `npx playwright install chromium` once:

```bash
npx playwright screenshot --device "Desktop Chrome HiDPI" --viewport-size "1280, 800" \
  --color-scheme light --lang en-US --timezone UTC --wait-for-selector "<selector>" \
  "<url>" "<folder>/<n>-<slug>-after.png"
```

`--full-page` takes the whole page, and `--device "Pixel 7"`, without `--viewport-size`, a phone; an iPhone device runs WebKit, so it needs `npx playwright install webkit` first. For a page behind sign-in, save a session for each version, since one version's session rarely works on the other's port or database. Keep them in a private folder that `mktemp -d` makes, `<auth>`, not in the evidence folder the user drags files from: run `npx playwright open --save-storage "<auth>/before.json" "<before url>"`, sign in there with the test account and close the browser, then do the same for the after. Pass each capture `--load-storage` with its version's file, and delete `<auth>` when done, since it holds the sessions. For a state the CLI cannot reach, such as an open dialog, or to capture one element, write a short Playwright script that gets there and calls `locator.screenshot({ path })`; an agent with browser tools of its own can use those.

Other platforms:

| Platform | Screenshot | Video |
| --- | --- | --- |
| iOS simulator | `xcrun simctl io booted screenshot <file>.png` | `xcrun simctl io booted recordVideo --codec=h264 <file>.mp4`, stopped with `kill -INT <pid>`, the signal Ctrl-C sends |
| Android | `adb exec-out screencap -p > <file>.png` | `adb shell screenrecord --time-limit 30 /sdcard/<file>.mp4`, then `adb pull /sdcard/<file>.mp4 <folder>/` |
| macOS window or region | `screencapture -x -R<x>,<y>,<w>,<h> <file>.png` | `screencapture -x -v -V30 -R<x>,<y>,<w>,<h> <file>.mov` |

`screencapture` needs the Screen Recording permission for the terminal it runs in.

### Recording a video

A video on offer records in the session that takes its item's screenshots, so it needs no run of its own, with the same settings: 30 seconds or less, framed to the app, without sound. A Playwright script that steps through the flow creates its context with `recordVideo: { dir, size }`, `size` being the viewport, such as `{ width: 1280, height: 800 }`, since without it Playwright shrinks the video to fit 800 by 800. It takes the screenshots as it goes, and the context saves each page's WebM when it closes. That recording starts with the page, before the app loads, so the script prints the seconds from `newPage()` to the flow's first step, the `<t>` below. A simulator or device records with the Video column's command, run in the background while the steps run, and its file is ready once the command exits. When the session cannot record, such as with an agent's own browser tools, the offer says the video is recorded once taken.

ffmpeg turns a recording into an MP4 in H.264 at most 1280 wide, which GitHub plays in the description, at a fraction of the size of a GIF: a 7-second flow came to 39 KB as MP4 and 827 KB as GIF. `-ss <t>` cuts the seconds the recording ran before the flow's first step, and the filter keeps the width even, which H.264 needs:

```bash
ffmpeg -ss <t> -i <recording> -vf "scale='min(1280,trunc(iw/2)*2)':-2" -c:v libx264 -pix_fmt yuv420p -crf 28 -an "<folder>/.offer-<slug>.mp4"
```

GitHub takes images up to 10 MB, and videos up to 10 MB from a repository whose owner is on a free plan, or 100 MB on a paid plan; lower the 1280 for a video still over its limit. Without ffmpeg, a WebM or MOV goes in as it is.

### Checking a video

An agent sees a video through three frames: one 0.5 seconds in, one from the middle and one 0.5 seconds before the end, since a frame asked for at the very end comes back as no file and no error. `ffprobe -v error -show_entries format=duration -of csv=p=0 <file>` gives the length in seconds; then, for each time `<t>`:

```bash
ffmpeg -v error -ss <t> -i <file> -frames:v 1 "<folder>/.frame-<t>.png"
```

Look at each frame, then delete it. Without ffmpeg, take a screenshot at the same three points while recording.

### Reusing a file

- A file in the repository, in another run's folder or in another slot: copy it under the slot's name.
- An upload already on GitHub, such as an image in the description or the linked issue: `curl -sSL -o "<folder>/<file>" "<url>"` fetches it from a public repository. In a private one, `gh api -H 'Accept: application/vnd.github.html+json' repos/<owner>/<repo>/pulls/<n> --jq .body_html`, or `issues/<n>` for an issue, renders the description with each upload as a signed `https://private-user-images.githubusercontent.com/…` URL, which holds the same `<uuid>` as its `user-attachments/assets/<uuid>` link. Turn each `&amp;` in that URL into `&`, and fetch it with the same curl within 5 minutes, before its signature expires. When the download still fails, capture the slot again.

A slot that already holds an upload keeps its URL; the copy keeps the folder complete.

## Contract samples

Each contract item is a bold line naming the call, the change, the status and any trimming, then the curl, then the response. This response changed, so it shows as a diff:

````markdown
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

- **The curl** is the call that produced the sample, so a reviewer can run it: `-sS`, one option per line, the host as `$BASE_URL` unless the API is public, and credentials as variables such as `$TOKEN` or `$API_KEY`, or `-b "session=$SESSION"`, under the cookie's own name, for an API that signs in with one. It leaves out every other cookie, tracing and client headers; `-i` and the response's header lines join it only when a header is part of the change.
- **The response** is the body the call returned. One that fits on a line of about 100 characters stays on one line. A longer one is pretty-printed with `jq .`, and trimmed with jq to the fields the change touches and the identifiers that place them, as in `jq '{id, discount}'`, staying valid JSON; an array keeps one or two elements, and the bold line gives its length. The whole body goes in only when its shape is the point, such as a new endpoint's, and anything over about 40 lines folds into `<details>`, with a `<summary>` naming it and a blank line after that.
- **A changed response** shows its before and its after, or, when only a few fields change, a `diff` block: `diff -u <(jq -S . before.json) <(jq -S . after.json) | tail -n +4`, where `tail` drops the header lines that name temporary files.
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

## Benchmarks

A performance item runs one benchmark on both versions, started as [Running both versions](#running-both-versions) shows, each built the way it ships: a release or production build, with no dev server, debug flag, hot reload or profiler, whose overhead can hide a gain or invent one. Both get the same data, at the scale the change targets, since an index or a cache shows only at volume; when the PR changes the schema, as a new index does, each gets a database of its own holding that data, so their rounds can alternate. Raw results stay in the folder as working files, such as `.bench-<slug>-before-1.json`.

### Choosing the benchmark

The repository's own benchmark comes first when it covers the path, such as a JMH, `go test -bench`, Criterion, pytest-benchmark, BenchmarkDotNet or Vitest bench suite, or a k6 or Gatling script; its README or CI says how to run it. One the PR adds is missing from the base, so copy it into the before's worktree; when it cannot build there, because the code it calls is new, measure through what both versions share, such as the endpoint or the command. When the repository's CI already benchmarks the PR, such as a CodSpeed or Bencher check, its result stands in for that path, linked as its source.

Otherwise, measure the path the way its users meet it:

| Path | Tool | Numbers |
| --- | --- | --- |
| An endpoint | `oha`, from Homebrew, Cargo, WinGet or its GitHub release | p50, p95 and p99 latency, requests per second, and the status codes |
| A command, script, build or start-up | `hyperfine`, from a package manager or its GitHub release | Wall-clock time, and, from hyperfine 2, peak memory |
| A function or loop | The language's harness, such as `go test -run '^$' -bench . -benchmem -count 10`, compared with `benchstat` | Time per operation, and allocations where it counts them |
| A database query | `EXPLAIN (ANALYZE, BUFFERS)` on PostgreSQL, or `EXPLAIN ANALYZE` on MySQL, on the same data; the query log for an N+1 fix | Execution time and the plan's main step, such as the index it now uses; queries per request |
| A page load | `npx lighthouse <url> --only-categories=performance --output=json --chrome-flags="--headless"`, one run per round | LCP, TBT, CLS and the performance score, each its own median across the runs |
| A bundle or binary | The build's output, and `gzip -c <file> \| wc -c` | Bytes, raw and gzipped |
| A server's memory | `ps -o rss= -p <pids>`, summed, sampled each second under the load | The peak, in KiB |

`EXPLAIN ANALYZE` runs the statement, so wrap one that writes in `BEGIN;` and `ROLLBACK;`. A server's PIDs are those listening on its port, `lsof -ti tcp:<port> -sTCP:LISTEN`, with their workers, `pgrep -P <pid>`, since a launcher such as `npm start` or `gradle bootRun` is a process of its own.

### Running it fairly

- **One at a time**: only the version being measured takes load, so the two never compete for the machine.
- **Warm up**: a first run, thrown away, fills caches, compiles hot code and opens connection pools: hyperfine's `--warmup 3`, 10 seconds of load per version, or the harness's own warm-up.
- **Repeat**: each version runs three rounds, or five for a page load, whose runs vary more. A round is 30 seconds of load, one hyperfine call, which runs the command at least 10 times, one Lighthouse run or one `EXPLAIN ANALYZE`. A build takes `--prepare '<clean command>'`, so each run builds from scratch; one that takes minutes runs `--runs 1` per round, with `--warmup 1` in each version's first round only.
- **Alternate**: rounds run before, after, before, after, so drift, such as a laptop heating up, falls on both; each version's number is the median of its rounds, which also sets aside one round slowed by something else on the machine.

An endpoint's round, with oha:

```bash
oha -z 30s -c 50 -w --no-tui --output-format json \
  -H "Authorization: Bearer $TOKEN" \
  "$BEFORE_URL/v1/orders?status=open" > "<folder>/.bench-<slug>-before-<round>.json"
```

`-w` lets the requests still open at the deadline finish, which oha otherwise counts as errors. The JSON holds `latencyPercentiles.p50`, `.p95` and `.p99` in seconds, `summary.requestsPerSec`, `statusCodeDistribution`, and `errorDistribution` for requests that got no response, such as a refused connection or a timeout, which the latencies leave out.

A command's round, with hyperfine, one version per call, since a call with two commands runs every run of the first before any of the second:

```bash
hyperfine --warmup 3 --export-json "<folder>/.bench-<slug>-before-<round>.json" \
  "<before>/bin/app <args>"
```

hyperfine 2 runs a command without a shell, so one with `cd`, `&&` or a pipe needs `--shell=default`. A round's numbers are the means in its JSON: `results[0].summary.time_wall_clock.mean` in seconds and `results[0].summary.memory_peak_resident.mean` in bytes, or `results[0].mean` from hyperfine 1.

### Reading the numbers

- Each number is the median of its version's rounds, with the lowest and highest round as its spread, or a harness's own estimate, such as JMH's score ± error or benchstat's median ±. A size or a count, the same on every run, has no spread. `jq -s '[.[].latencyPercentiles.p95] | sort' "<folder>"/.bench-<slug>-before-*.json` lists a version's rounds in order, here oha's p95.
- The change is `(after − before) / before`, as a whole percentage; from a before of 0, such as a CLS of 0, it is the difference, such as `+0.02`.
- When a metric's two ranges overlap, run three more rounds of each version, alternating; every number from that benchmark then comes from all its rounds, without each version's lowest and highest, which the brackets leave out too. Ranges that still overlap, JMH errors that overlap and benchstat's `~` are no measurable change: write that in place of a percentage.
- A run counts when it measured the changed path: each request got a response, with its expected status, so oha's `errorDistribution` is empty, as `-w` leaves it in a healthy run; the plan uses the new index; the cache hits. A load test answered with errors, 401s or 500s is fast because it fails, so fix the setup and run it again.
- Every metric step 1 noted goes in, the costs included, such as the memory a cache holds.

## Redacting

A test account's credentials are still live, and a public repository's description is public. So each credential a sample, output or capture shows is redacted before it goes in, and the item's bold line or label says so, as in `(200, access_token redacted)`:

- **In a sample or output**, the value becomes `<redacted>` and its field stays, so the shape still shows, as `jq '.access_token = "<redacted>"'` does for JSON. A signed URL, such as a presigned download link, is a credential too.
- **In headers**, `Set-Cookie` and `Authorization` keep their names and show `<redacted>` for their values.
- **On screen**, a script's screenshot paints a box over each element that shows a key or token: `page.screenshot({ path, mask: [page.locator('<selector>')] })`. A video records a state where none shows.

## Description layout

A section gets only the tables it has items for. The `Captured on` line opens the first section that holds evidence, with the head commit and, when there are befores, the base commit they ran from; GitHub links each short hash:

```markdown
Captured on <short head sha>, befores on <short base sha>.

**Changed**

| Change | Screenshot |
| --- | --- |
| **1. Before**: <what it shows> | ![1-<slug>-before](./1-<slug>-before.png) |
| **1. After**: <what it shows> | ![1-<slug>-after](./1-<slug>-after.png) |

**New**

| Description | Screenshot |
| --- | --- |
| **2.** <what it is, and where to find it> | 2-<slug>.png |
```

- Each label says what its file shows, so the table reads without its images.
- A slot that waits on the user holds its file name as plain text, as item 2 does here, so a file dropped on it shows wherever it lands.
- A video sits in the Screenshot column like an image.
- An output goes under its contract item's response, or on its own when no call makes it, in a table of the same shape; its number runs on from the items before it.
- A box that does not apply reads `- [x] <its text>: n/a, <reason>`.

A performance item is a bold line naming the path, its change and the cause, then a table of its numbers, the command that measured them, and a line on how they were measured:

````markdown
**`GET /v1/orders?status=open`**: p95 latency down 76%, from the new index on `orders(status)`

| Metric | Before | After | Change |
| --- | --- | --- | --- |
| p50 latency | 182 ms (179–185) | 41 ms (40–42) | −77% |
| p95 latency | 240 ms (233–247) | 58 ms (57–60) | −76% |
| Requests per second | 540 (531–552) | 2,310 (2,280–2,350) | +328% |
| Server memory, peak | 310 MiB (305–316) | 312 MiB (306–317) | No measurable change |

```bash
oha -z 30s -c 50 -w --no-tui -H "Authorization: Bearer $TOKEN" \
  "$BASE_URL/v1/orders?status=open"
```

Apple M3 Pro with 36 GB, macOS 15, Node 22, production builds, 50,000 seeded orders: six 30-second rounds of 50 connections per version, alternating, after a 10-second warm-up, the last three because the memory's first ranges overlapped; the median of the rounds, with the range of the middle four in brackets.
````

- The command is the one that measured, with its host and credentials as variables, as a contract sample's curl is; the loop around it, its output flags and its redirect stay out.
- A CI result that stands in fills the table from its report, with a link to it in place of the command and the line beneath.
- The line beneath names the machine, runtime, build, data and load, and what the brackets or ± hold, since the numbers mean little without them.
- A tool that prints its own comparison, such as benchstat, adds it under the table in `<details>`, with a `<summary>` naming it and a blank line after that.

## Attaching

GitHub keeps attachments in its own storage, under `https://github.com/user-attachments/`, apart from every branch. An upload in a public repository is visible to anyone with its link, and one in a private or internal repository only to those who can see the repository.

### With gh

`gh pr edit` and `gh pr create` take `--attach` from gh 2.99, and `gh pr edit --help` lists it. It works on GitHub.com and GHE.com, not on GitHub Enterprise Server, and needs push access: `gh api repos/<owner>/<repo> --jq .permissions.push` answers `true`. A contributor without it, such as one whose PR comes from a fork, takes another route.

- gh turns each `![<name>](./<file>)` in the body file whose file is attached into the upload's URL, and keeps the alt text. A path is read from the body file's folder first. An `<img>` tag and a path in a code span stay as they are, and a file attached without a reference is added at the end of the description, so every attached file needs its reference.
- A video comes back as `[<name>](<url>)` inside a table, which GitHub still plays, and as the bare URL on a line of its own.
- A slot already uploaded keeps its URL in the body file: attach only new and re-captured files, up to 50 per command. gh changes the description it sends, never the body file, so a second command on the PR, for the next 50 files or a retry, is `gh pr edit` with a body file written from the PR as it is now: `gh pr view <n> --json body --jq .body > <folder>/.body.md`.
- gh uploads the files in order and stops at the first that fails, then exits non-zero. When it printed the PR's URL, it wrote the description with the files uploaded before that one, and the rest keep their `./` paths: attach those in a second command. When it printed none, it wrote nothing, not even a new PR, so run the same command again.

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

A remote session, such as a Codespace, SSH or a cloud agent, opens the folder where the user is not: `$CODESPACES` or `$SSH_CONNECTION` is set, or, on Linux outside WSL, neither `$DISPLAY` nor `$WAYLAND_DISPLAY` is. Its report names what would let the gh route attach the files instead, such as gh 2.99 or later, since that route needs no one at the machine. When the gh route cannot work, such as for a fork's PR without push access, the user's first task is copying the folder to their own machine, by its path from the home directory: `gh codespace cp -r 'remote:pr-evidence/<path>' .` from a Codespace, `scp -r '<host>:pr-evidence/<path>' .` over SSH, or VS Code's Download on the folder.

## Checking the description

- Every slot holds its upload, a URL under `https://github.com/user-attachments/`: an image as `![<name>](<url>)` or `<img … src="<url>">`, a video as `[<name>](<url>)` or the bare URL. A slot that waits on the user holds its placeholder.
- No local path is left, `./` or the folder's, and no `Uploading` text, which a save before an upload finished leaves behind.
- Each table row sits on one line with all its cells; join a row a drop split.
- An upload outside its slot moves into it: an image by its alt text, which names its file. A video carries no name, so ask the user which slot one outside its row fills. A placeholder beside its upload is deleted.
- Labels, numbers, alt texts and file names agree, and the folder holds one file per slot.
- Every evidence box is ticked, ticked as `n/a`, or on the user's list.
- The usage tag, `<!-- agent-skill pr-evidence -->`, is there once.
- The description renders as meant: `gh api markdown -f mode=gfm -f context=<owner>/<repo> -F text=@<folder>/.body.md` returns a `<table role="table">` for each table, and an `<img …>` or `<video …>` for each uploaded slot, and its text stays text: each `<…>` placeholder in prose, such as `<code>` or `<name>`, sits in a code span, in any section. A bare one is an HTML tag, and an unclosed `<code>` takes in everything after it, the evidence included, so the render shows no `<code>` holding a block such as `<li>`, `<p>` or `<table>`.
