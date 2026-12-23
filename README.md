# Skills

Agent skills by [@almothafar-maf](https://github.com/almothafar-maf), in the [Agent Skills](https://agentskills.io) format, so Claude Code, GitHub Copilot, Cursor and other agents can run them.

| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Skill&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | What it does |
| --- | --- |
| [`sync-jira`](docs/sync-jira.md) | Keeps your Jira tickets in step with your GitHub work, so you do not update them by hand: statuses, PR links and releases follow your PRs, and new tickets, PR keys and assignee fixes wait for your go |
| [`review-ci`](docs/review-ci.md) | Finds the CI jobs that slow your pull requests down or waste runner time, from four weeks of GitHub Actions runs, and fixes them once you answer, while every required check keeps reporting |
| [`pr-evidence`](docs/pr-evidence.md) | Shows reviewers what a pull request changes, in its description, so they need not run the code: before/after screenshots, the curl and real response for an API change, output files as users see them, and before/after benchmarks for a performance change, with no capture in git |
| [`post-findings`](docs/post-findings.md) | Posts the notes of a code review to the pull request for you, as one GitHub review: each note on its lines, with how much it matters and in plain English |
| [`verify-fixes`](docs/verify-fixes.md) | Checks a pull request again once its author has answered your review: whether each comment is fixed, what changed since, and whether it can merge; approves when all is clean, or lists what is left to post |
| [`prune-branches`](docs/prune-branches.md) | Cleans up branches on your machine and on GitHub once you pick them: merged ones, squash merges included, stale ones and the PRs that hold them, worktrees and old stashes; never `main` or another long-lived branch |

## Install

Every route installs all the skills here, and the plugin routes bring in each new release; the [releases page](https://github.com/almothafar-maf/skills/releases) lists what each one changed. Pick one route per agent: a skill installed twice shows up twice. [docs/install.md](docs/install.md) has each route's commands, and [docs/update.md](docs/update.md) how to update each one.

| Agent | Route | Updates |
| --- | --- | --- |
| [Claude Code](docs/install.md#claude-code) | Plugin | [Itself, once you turn on auto-update](docs/update.md#claude-code) |
| [GitHub Copilot CLI](docs/install.md#github-copilot-cli) | Plugin | [Itself, once you turn on auto-update](docs/update.md#github-copilot-cli) |
| [VS Code with GitHub Copilot](docs/install.md#vs-code-with-github-copilot) | Plugin | [Itself, daily](docs/update.md#vs-code-with-github-copilot) |
| [Cursor](docs/install.md#cursor-and-any-other-agent) | Files in `~/.cursor/skills` | [By hand](docs/update.md#cursor-and-any-other-agent) |
| [Any other agent](docs/install.md#cursor-and-any-other-agent) | Files in `~/.agents/skills` | [By hand](docs/update.md#cursor-and-any-other-agent) |

## Who uses them

Each skill that posts to GitHub or Jira leaves a tag in what it posts, so a search shows who on a team has run it: [docs/adoption.md](docs/adoption.md) has the searches.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) covers adding a skill, the checks to run and how to write for a public repository.

## License

[MIT](LICENSE)
