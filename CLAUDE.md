@AGENTS.md

## Claude Code

- Hooks in `.claude/settings.json` guard shell commands and edits (`.claude/hooks/guard.mjs`), run the checks when you
  stop (`stop-verify.mjs`), and create and finish workspaces (`tools/kit/ws.mjs`). When the guard stops something,
  tell the person why in plain words and offer what it suggests instead. Never look for a way around it.
- An owner in bypass permissions mode has said not to be asked. Change red files there without stopping for an OK, and name
  them in your report. Decisions that are theirs (what to build, a price, what to delete) are still theirs.
- Skills: `/kickoff` (first setup), `/plan-product` (planning interview), `/build` (one flow end to end), `/status`,
  `/deploy-check`, `/ops`, `/request`. `/ship` is built into Claude Code: tell the person to type it in a terminal.
- Before a person types `/ship`, have the `reviewer` subagent read the diff (`git diff origin/main...HEAD`) and fix its
  blocking findings.
- Commands the guard reserves for people (pushing main, `gh secret set`, `apply.sh`, `gh auth login`): give the person the
  exact line to type with a leading `!` in this session. A command that prints a secret, such as `claude setup-token`,
  goes to a terminal of their own instead, so the value never enters the conversation.
