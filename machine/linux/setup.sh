#!/usr/bin/env bash
# Sets up a Linux machine (Ubuntu or Debian, also inside WSL on Windows) as an always-on host for Claude Code.
# Run it yourself as the user the agent works as (not root):  bash machine/linux/setup.sh
# Add --builder on the computer of someone who is not the owner.
# Safe to run again. When something needs you, it says what to do and stops (exit 2).
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"   # machine/
say() { printf '\n== %s\n' "$*"; }
need_person() { printf '\n[For you] %s\n' "$*"; exit 2; }
BUILDER=""
case "${1:-}" in
  "") ;;
  --builder) BUILDER=yes ;;
  *) echo "Unknown option: $1. The only one is --builder, for the computer of someone who is not the owner." >&2; exit 1 ;;
esac
[ "$(id -u)" -ne 0 ] || need_person "Run this as your normal user, not root."

say "1. Packages (the sandbox of Claude Code needs bubblewrap and socat)"
missing=()
for b in git tmux mosh jq rg curl gh bwrap socat; do command -v "$b" >/dev/null 2>&1 || missing+=("$b"); done
if [ ${#missing[@]} -gt 0 ]; then
  need_person "Install the missing tools (${missing[*]}): sudo apt-get update && sudo apt-get install -y git tmux mosh jq ripgrep curl gh bubblewrap socat
(gh comes from GitHub's apt repository on older releases: https://github.com/cli/cli/blob/trunk/docs/install_linux.md)"
fi

say "2. Node.js through mise"
if ! command -v mise >/dev/null 2>&1 && [ ! -x "$HOME/.local/bin/mise" ]; then
  need_person "Install mise (https://mise.jdx.dev/getting-started.html). Download its installer to a file, read it, then run it."
fi
MISE="$(command -v mise || echo "$HOME/.local/bin/mise")"
grep -q 'mise activate bash' "$HOME/.bashrc" 2>/dev/null || echo "eval \"\$($MISE activate bash)\"" >> "$HOME/.bashrc"
"$MISE" use --global node@lts
export PATH="$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH"
node --version

say "3. Claude Code"
command -v claude >/dev/null 2>&1 || need_person "Install Claude Code: https://code.claude.com/docs/en/setup, then sign in by running: claude"
claude --version

say "4. git and GitHub"
git config --global init.defaultBranch main
git config --global pull.ff only
git config --global user.name >/dev/null || need_person "Set the git name and email this host commits with (the bot's, if you made one): git config --global user.name \"...\" && git config --global user.email \"...\""
gh auth status >/dev/null 2>&1 || need_person "Sign in: gh auth login (GitHub.com, HTTPS). On a host, use the bot account (docs/github-setup.md)."
gh auth setup-git

if [ -n "$BUILDER" ]; then
  say "Builder: lock Claude Code's settings"
  node "$HERE/claude/builder-lock.mjs"
fi

say "5. Folders"
mkdir -p "$HOME/code" "$HOME/Outputs" "$HOME/.kit/state" "$HOME/.kit/reports" "$HOME/.kit/archive" "$HOME/.config/systemd/user"

say "6. Disk cleaner and the agent's tmux session as user services"
[ -f "$HOME/.kit/disk.json" ] || cp "$HERE/disk.example.json" "$HOME/.kit/disk.json"
cp "$HERE/kit-clean.mjs" "$HOME/.kit/kit-clean.mjs"
cp "$HERE"/linux/systemd/*.service "$HERE"/linux/systemd/*.timer "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now kit-clean.timer kit-diskcheck.timer kit-tmux.service
loginctl show-user "$USER" -p Linger 2>/dev/null | grep -q 'Linger=yes' || echo "[For you] To keep these running after you log out: sudo loginctl enable-linger $USER"

say "7. Done"
echo "Reach this host from your phone or laptop over Tailscale with mosh, then attach: tmux attach -t main (docs/machines.md)."
