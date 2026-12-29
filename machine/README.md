# machine/

Setup for the computers you build on. None of this runs in the repository's checks; you run it yourself, once per machine.

| File | What it does |
| --- | --- |
| [mac/setup.sh](mac/setup.sh) | Sets up a Mac: Homebrew tools, Node.js through mise, Claude Code, git, the GitHub CLI, the disk cleaner |
| [mac/Brewfile](mac/Brewfile) | The tools |
| [linux/setup.sh](linux/setup.sh) | Sets up an always-on Linux host (or WSL on a Windows PC): tools, Claude Code, user services |
| [linux/systemd/](linux/systemd/) | The disk cleaner's timers and a tmux session that keeps running |
| [kit-clean.mjs](kit-clean.mjs) | The disk cleaner: deletes only what can be rebuilt, finishes expired workspaces through `ws.mjs`, never deletes work |
| [disk.example.json](disk.example.json) | Its settings, copied to `~/.kit/disk.json` |
| [claude/user-settings.json](claude/user-settings.json) | Added to your Claude Code user settings: keeps the Read tool away from credentials |
| [claude/managed-settings.builder.json](claude/managed-settings.builder.json) | For a builder's computer: locks Claude Code settings the agent cannot change, and sets `KIT_ROLE=builder` |
| [claude/builder-lock.mjs](claude/builder-lock.mjs) | Run by `setup.sh --builder`: checks that the file above is installed, and prints the command that installs it |

The guide is [docs/machines.md](../docs/machines.md) (a new Mac, an always-on host, your phone) and
[docs/disk.md](../docs/disk.md) (why disks fill up when you build with agents, and how the cleaner decides).
