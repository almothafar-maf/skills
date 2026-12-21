# Update

Updates come with each [release](https://github.com/almothafar-maf/skills/releases), and its notes list what changed. The plugin routes, for Claude Code, the Copilot CLI and VS Code, can update themselves, new skills included. Files installed with `gh skill`, for Cursor or any other agent, update only when you run a command. Each section below matches a route on the [install page](install.md).

## Claude Code

Auto-update is off for this marketplace until you turn it on: run `/plugin`, open **Marketplaces**, select `almothafar-maf` and choose **Turn on auto-update**. Claude Code then looks for a new release in each session you start, at a random time up to ten minutes after your first message.

To update now, run the command below, or choose **Update now** on the plugin in the **Installed** tab of `/plugin`:

```bash
claude plugin update almothafar@almothafar-maf
```

An update loads the next time you start Claude Code, or at once with `/reload-plugins`. `claude plugin list` shows the version you have.

## GitHub Copilot CLI

Auto-update is off for this marketplace until you add `"autoUpdate": true` to its entry in `~/.copilot/settings.json`:

```json
{
  "extraKnownMarketplaces": {
    "almothafar-maf": { "source": { "source": "github", "repo": "almothafar-maf/skills" }, "autoUpdate": true }
  }
}
```

The CLI then looks for a new release each time you start a session in a folder you trust.

To update now, run the command below, or choose **Update** on the plugin in `/plugin`, which marks it when a newer version is out:

```bash
copilot plugin update almothafar
```

An update loads in the next session you start. `copilot plugin list --json` shows the version you have.

## VS Code with GitHub Copilot

VS Code looks for a new release daily and updates the plugin by itself while `extensions.autoUpdate` is on, as it is by default. To update now, run **Chat: Update Plugins**; it tells you when you already have the latest release.

An update loads in the next chat you start. If you installed the plugin with the Copilot CLI instead, update it with the CLI.

## Cursor and any other agent

Files installed with `gh skill` do not update themselves. To update them, run:

```bash
gh skill update --all
```

This updates only the skills you have. To add the skills a release brings, run your [install command](install.md#cursor-and-any-other-agent) again with `--force`.

Add `--dry-run` to see what would change without changing files. `gh skill update` skips skills you pinned with `--pin`; add `--unpin` to update them too. Run it outside a git repository: inside one, it also updates the skills installed in that repository.

Start a new session so the agent reads the new files.
