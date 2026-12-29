#!/usr/bin/env bash
# Sets up a Mac for building with Claude Code and this kit. Run it yourself, in Terminal, from the repository:
#   bash machine/mac/setup.sh            (add --builder on the computer of someone who is not the owner)
# Safe to run again. When something needs a password or a browser, it says what to do and stops (exit 2);
# run it again afterwards and it continues.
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

say "1. Command Line Tools"
xcode-select -p >/dev/null 2>&1 || need_person "Run: xcode-select --install, click Install in the window, then run this script again."

say "2. Homebrew"
BREW=/opt/homebrew/bin/brew
[ -x "$BREW" ] || BREW=/usr/local/bin/brew
[ -x "$BREW" ] || need_person "Install Homebrew from https://brew.sh (it asks for your password), then run this script again."
eval "$("$BREW" shellenv)"
grep -q 'brew shellenv' "$HOME/.zprofile" 2>/dev/null || echo "eval \"\$($BREW shellenv)\"" >> "$HOME/.zprofile"

say "3. Tools (machine/mac/Brewfile)"
brew bundle check --file "$HERE/mac/Brewfile" >/dev/null 2>&1 || brew bundle --file "$HERE/mac/Brewfile"

say "4. Node.js through mise"
# shellcheck disable=SC2016  # written literally: zsh expands it at each start
grep -q 'mise activate zsh' "$HOME/.zshrc" 2>/dev/null || echo 'eval "$(mise activate zsh)"' >> "$HOME/.zshrc"
mise use --global node@lts
export PATH="$HOME/.local/share/mise/shims:$PATH"
node --version

say "5. Claude Code"
command -v claude >/dev/null 2>&1 || need_person "Install Claude Code: https://code.claude.com/docs/en/setup (then sign in by running: claude). Run this script again afterwards."
claude --version

say "6. git"
git config --global init.defaultBranch main
git config --global pull.ff only
git config --global user.name >/dev/null || need_person "Set your git name and email (with the bot's if this machine works as the bot): git config --global user.name \"...\" && git config --global user.email \"...\""

say "7. GitHub CLI"
gh auth status >/dev/null 2>&1 || need_person "Sign in: gh auth login (choose GitHub.com and HTTPS). Use the bot account here if you made one (docs/github-setup.md)."
gh auth setup-git

say "8. Folders"
mkdir -p "$HOME/code" "$HOME/Outputs" "$HOME/.kit/state" "$HOME/.kit/reports" "$HOME/.kit/archive" "$HOME/.kit/logs"

say "9. Claude Code user settings (adds to what you have, changes nothing else)"
node - "$HERE/claude/user-settings.json" <<'JS'
const fs = require('fs'), path = require('path'), os = require('os');
const add = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const p = path.join(dir, 'settings.json');
const cur = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
cur.permissions ??= {};
cur.permissions.deny = [...new Set([...(cur.permissions.deny ?? []), ...(add.permissions?.deny ?? [])])];
for (const [k, v] of Object.entries(add)) if (k !== 'permissions' && k !== '//' && !(k in cur)) cur[k] = v;
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(p, JSON.stringify(cur, null, 2) + '\n');
console.log(`updated ${p}`);
JS

if [ -n "$BUILDER" ]; then
  say "Builder: lock Claude Code's settings"
  node "$HERE/claude/builder-lock.mjs"
fi

say "10. Disk cleaner (daily cleanup at 03:30, hourly free-space check)"
[ -f "$HOME/.kit/disk.json" ] || cp "$HERE/disk.example.json" "$HOME/.kit/disk.json"
cp "$HERE/kit-clean.mjs" "$HOME/.kit/kit-clean.mjs"
mkdir -p "$HOME/Library/LaunchAgents"
for label in com.vibe-working.kit-clean com.vibe-working.kit-diskcheck; do
  cp "$HERE/mac/$label.plist" "$HOME/Library/LaunchAgents/$label.plist"
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/$label.plist"
done
node "$HOME/.kit/kit-clean.mjs" >/dev/null && echo "Preview report: $HOME/.kit/reports/"

say "11. Checks"
fdesetup status || true
/usr/libexec/ApplicationFirewall/socketfilterfw --getglobalstate || true
echo "Turn on FileVault and the firewall in System Settings if they are off."
echo "Done. Next: open your repository and run: node tools/kit/doctor.mjs"
