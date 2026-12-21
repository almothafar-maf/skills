# Skills

Agent skills by [@almothafar-maf](https://github.com/almothafar-maf), in the [Agent Skills](https://agentskills.io) format, so Claude Code, GitHub Copilot, Cursor and other agents can run them.

| Skill | What it does |
| --- | --- |
| [`sync-jira`](docs/sync-jira.md) | Keeps a Jira project in step with a repository's GitHub work: tickets for work that needs one, Jira keys on PRs, statuses and releases that follow each ticket's PRs, and assignees that match who does the work |
| [`review-ci`](docs/review-ci.md) | Reviews a repository's GitHub Actions pull request pipelines from its own run history, then cuts repeated, needless and queued jobs while every required check keeps reporting |
| [`pr-evidence`](docs/pr-evidence.md) | Puts a pull request's evidence in its description: before/after screenshots of UI changes, with a video offered for motion and flows, real responses with a secret-free curl for API changes, and rendered views of the files it outputs, with no capture in git |
| [`post-findings`](docs/post-findings.md) | Posts a code review's findings to a pull request as one review: each comment on its lines, with its severity and in plain English, then a comment, an approval or a change request |
| [`verify-fixes`](docs/verify-fixes.md) | Checks a pull request after your review: whether each of your comments is fixed, what changed since, and whether it can merge; approves it when all is clean, or lists what is left to post |

## Install

Every route installs all the skills here, and the plugin routes bring in each new release; the [releases page](https://github.com/almothafar-maf/skills/releases) lists what each one changed. Pick one route per agent: a skill installed twice shows up twice. [docs/install.md](docs/install.md) has each route's commands, and [docs/update.md](docs/update.md) how to update each one.

| Agent | Route | Updates |
| --- | --- | --- |
| [Claude Code](docs/install.md#claude-code) | Plugin | [Itself, once you turn on auto-update](docs/update.md#claude-code) |
| [GitHub Copilot CLI](docs/install.md#github-copilot-cli) | Plugin | [Itself, once you turn on auto-update](docs/update.md#github-copilot-cli) |
| [VS Code with GitHub Copilot](docs/install.md#vs-code-with-github-copilot) | Plugin | [Itself, daily](docs/update.md#vs-code-with-github-copilot) |
| [Cursor](docs/install.md#cursor-and-any-other-agent) | Files in `~/.cursor/skills` | [By hand](docs/update.md#cursor-and-any-other-agent) |
| [Any other agent](docs/install.md#cursor-and-any-other-agent) | Files in `~/.agents/skills` | [By hand](docs/update.md#cursor-and-any-other-agent) |

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) covers adding a skill, the checks to run and how to write for a public repository.

## License

[MIT](LICENSE)
