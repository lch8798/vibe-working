# Limits

What this kit does not do, so you do not rely on it for that.

- **Hooks are not a security boundary.** The guard reads commands with patterns. A command written to hide what it does,
  a script that runs other commands, or a tool that is not a shell command can get past it. It exists to stop honest
  mistakes early. The boundary is on GitHub: rulesets, required checks, code owners, and a bot token that cannot change
  workflows.
- **In bypass permissions mode the guard asks less.** Whoever turns the mode on has said not to be asked. What the deny
  list and the guard deny stays blocked. Red files and new packages go through without a question: read them in the pull
  request, and know that a package's install scripts run at once. The guard still asks before something that cannot be
  brought back, but Claude Code does not promise that a hook's question appears in that mode, so commit before work that
  could be lost.
- **Solo mode is weaker.** The agent acts with your token: it could change workflows or settings, and GitHub cannot require
  an approval from you on your own pull requests. Use a bot account when anyone else's money or data is involved.
- **Private repositories on GitHub Free** get no rulesets, code owners or environment branch rules. The gate reports
  but does not block.
- **The AI review costs money and can be wrong.** It runs only on yellow and red changes, with a budget cap per run
  ($3 by default in `gate.yml`). It is a second reader, not a substitute for yours on red changes.
- **Pull requests from forks** get no secrets, so their AI review fails on yellow and red changes. A maintainer reviews
  those by hand.
- **Pull requests go into main.** The gate fails a pull request into any other branch: only main is protected. Stack
  changes as separate pull requests into main, one after another.
- **The pull request's own tests run its own code.** The gate runs main's checks first, but your typecheck, tests and
  lint are the pull request's code: a change that weakens them shows as weakening in the zone, and the reviewer reads it.
- **GitHub only.** The gate, rulesets and ops workflow are GitHub Actions and GitHub APIs. `/ship` also works on GitLab,
  Bitbucket and Azure DevOps, but the gate would need porting.
- **Native Windows** is not supported by the shell scripts, and git may check out the skill symlinks in
  `.claude/skills/` as plain files there. Use WSL.
- **Claude Code first.** `AGENTS.md` works with other agents (Codex, Gemini CLI, Cursor), and the gate protects main
  whoever wrote the code, but the hooks, skills and `/ship` are Claude Code's.
- **No design sync.** The kit keeps flows and screens as text (`product/flows.yaml`, `screens.yaml`). It does not draw
  them in a design tool.
- **Legal questions are yours.** Privacy, consumer protection, advertising and industry rules: `/plan-product` lists
  the questions; a professional answers them.
