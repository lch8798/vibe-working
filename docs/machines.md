# Machines

Where you build: a laptop, an always-on host, and your phone to reach both.

## A new Mac

```bash
xcode-select --install          # then, after Homebrew (https://brew.sh):
git clone https://github.com/<you>/<your-repo>.git ~/code/<your-repo>
bash ~/code/<your-repo>/machine/mac/setup.sh
```

`machine/mac/setup.sh` installs git, the GitHub CLI, mise and Node.js, jq, ripgrep, tmux, mosh, gitleaks, shellcheck
and Tailscale; checks Claude Code; sets git defaults; adds credential deny rules to your Claude Code user settings; and
installs the disk cleaner ([docs/disk.md](disk.md)). It stops with "[For you]" whenever something needs your password or
a browser, and continues where it stopped when you run it again.

Turn on FileVault and the firewall (System Settings > Privacy & Security, and Network).

## A builder's computer

Someone who is not the owner works with locked Claude Code settings: the guard denies instead of asking, shell commands
stay in the sandbox, and bypass permissions mode is off. Add `--builder` to the setup command:

```bash
bash ~/code/<your-repo>/machine/mac/setup.sh --builder      # on Linux or WSL: machine/linux/setup.sh --builder
```

The script stops until the lock is installed and prints the command for it, which needs an administrator. The lock is a
file of its own (`managed-settings.d/50-kit-builder.json`), so other managed settings files on that computer stay, and
both apply. To see it, type `/status` in Claude Code: "Setting sources" lists the managed settings. If your organization
sends Claude Code settings from its console or a device manager, Claude Code uses those and may skip files: put the same
settings there. After an update of the kit, run the setup again: it says when the lock is from another version.

## An always-on host

A machine that keeps working while your laptop sleeps: long test runs, several agents in parallel, `/ship` watching pull
requests for days.

| Option | Notes |
| --- | --- |
| A Linux box or VM | `bash machine/linux/setup.sh`, as the user the agent runs as |
| A Windows PC | Install WSL with Ubuntu (`wsl --install`), then run the Linux setup inside it. Keep repositories inside the Linux file system (`~/code`), not under `/mnt/c`, for speed and file watching. Native Windows is not supported by the kit's shell scripts |
| A Mac mini | `machine/mac/setup.sh`, then System Settings > Energy: prevent sleep, start after a power failure |

`machine/linux/setup.sh` adds user services: the disk cleaner's timers and a tmux session named `main` that survives
logouts (with `sudo loginctl enable-linger $USER`).

Give the host its own credentials: the bot's token (never yours), its own Claude Code sign-in, nothing for production.

## Your phone

| Way | What you need | Good for |
| --- | --- | --- |
| **SSH with mosh and tmux** | Tailscale on the host and the phone, a terminal app (Blink or Termius on iOS, Termux on Android), `mosh <host>` then `tmux attach -t main` | Anything, with any agent; nothing is relayed through a third party |
| **Claude Code Remote Control** | `claude remote-control` on the host, signed in to your own claude.ai account; the Claude app on the phone | Approving permission prompts and steering sessions from the Claude app. The session's conversation is kept in that claude.ai account, so do not use it on a shared account |
| **GitHub** | The GitHub app | Reading pull requests, the gate's review, approving and merging |

For notifications (a long run finished, the disk is full), the disk cleaner can post to an [ntfy](https://ntfy.sh)
topic: put `NTFY_URL=https://ntfy.sh/<a long random topic name>` in `~/.kit/notify.env` (`chmod 600`). Anyone who knows
the topic can read it, so send numbers and short states only.

## Several machines, one repository

Each machine clones the repository once and works in workspaces. Nothing syncs between machines except through GitHub:
push a branch on one, pull it on the other. Do not share a checkout over a network drive or a synced folder.
