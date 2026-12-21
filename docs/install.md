# Install

Every route installs all the skills in this repository, as of its latest [release](https://github.com/almothafar-maf/skills/releases). The plugin routes, for Claude Code, the Copilot CLI and VS Code, also bring in each new release, with any skills it adds; files installed for Cursor or any other agent update by hand. The [update page](update.md) has the steps for each route. Pick one route per agent: a skill installed twice shows up twice.

## Claude Code

```bash
claude plugin marketplace add almothafar-maf/skills
claude plugin install almothafar@almothafar-maf
```

It updates itself only once you [turn on auto-update](update.md#claude-code). Claude Code puts the plugin's name in front of each skill, so `/sync-jira` runs as `/almothafar:sync-jira`.

## GitHub Copilot CLI

```bash
copilot plugin marketplace add almothafar-maf/skills
copilot plugin install almothafar@almothafar-maf
```

It updates itself only once you [turn on auto-update](update.md#github-copilot-cli). Each skill runs under its own name, such as `/sync-jira`.

## VS Code with GitHub Copilot

Run **Chat: Install Plugin from Source** and enter `https://github.com/almothafar-maf/skills`. VS Code [updates it daily](update.md#vs-code-with-github-copilot) by itself. VS Code also loads plugins the Copilot CLI installed, so one of the two installs is enough. Like Claude Code, it puts the plugin's name in front of each skill, as in `/almothafar:sync-jira`.

## Cursor and any other agent

```bash
gh skill install almothafar-maf/skills --all --agent cursor --scope user     # Cursor: ~/.cursor/skills
gh skill install almothafar-maf/skills --all --agent universal --scope user  # any other agent: ~/.agents/skills
```

`~/.agents/skills` is the shared folder that Codex and other Agent Skills agents read. Cursor and the Copilot CLI read it too, so use it for them only in place of their own route. For another agent's own folder, swap `--agent` for one that `gh skill install --help` lists, or run `gh skill install almothafar-maf/skills` alone to pick the skills, the agent and the scope from prompts.

Files installed with `gh skill` come from the latest release and do not update themselves; the [update page](update.md#cursor-and-any-other-agent) has the commands. To stay on one release, add `--pin` with its tag, such as `--pin v1.0.0`. Keep `--scope user`, since a project install writes into the repository you run it in.
