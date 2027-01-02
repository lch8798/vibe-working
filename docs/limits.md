# Limits

What this kit does not do, so you do not rely on it for that.

- **Hooks are not a security boundary.** The guard reads the text of a command, and a script only when the same
  command writes it. Of a program written in the command itself it sees the commands and the files that are spelled out
  there, and of any other program nothing. It does not know what a variable from elsewhere holds, what a git alias or a
  `make` target stands for, or that a command writes over a file git does not keep. It does not know which part of a
  command will run either: it judges all of it, with every value the command gives to a variable. What a command deletes
  in a container is not looked at, and in PowerShell it knows only the most common forms. Of other tools it judges only
  GitHub's, not what connectors and web pages do. A command written to hide what it does can get past it. It exists to stop
  honest mistakes early. The boundary is on GitHub: rulesets, required checks, code owners, and a bot token that cannot
  change workflows.
- **If you choose bypass permissions mode, only the deny list and the guard are left**
  ([how](how-it-works.md#on-your-machine), [why](adr/0002-an-owner-may-choose-bypass-permissions-mode.md)). What they deny
  stays blocked, in every mode. The guard's questions appear in that mode today, but Claude Code's documentation promises only
  the denials, so commit before work that could be lost. With `KIT_BYPASS=quiet` you read red files and new packages in the
  pull request, after a package's install scripts have run. A workspace's own hooks and `zones.yaml` are among them, and a
  session that you start in that workspace runs with them before the merge.
- **Solo mode is weaker.** The agent acts with your token: it could change workflows or settings, or accept the AI review's
  findings in your name, with only the guard in the way, and GitHub cannot require an approval from you on your own pull
  requests. Use a bot account when anyone else's money or data is involved.
- **Private repositories on GitHub Free** get no rulesets, code owners or environment branch rules. The gate reports
  but does not block.
- **The AI review costs money and can be wrong.** It runs only on yellow and red changes, once per push. Every 60 KB of
  changes take a reader, who costs $3 at most, and findings take one more (`tools/kit/review.mjs`). One who gives no result
  is asked once more. More than five readers is too big: it fails before it costs anything, and says so. Lock files,
  pictures and deleted files are not read line by line; its comment names them, and where a lock file loads from. It is a
  second reader, not a substitute for yours on red changes.
- **Pull requests from forks** get no secrets, so their AI review fails on yellow and red changes. The owner reviews those
  by hand and [accepts them](github-setup.md#when-the-ai-review-is-wrong).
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
- **The work check reads words, not meaning.** It finds a price no fact backs, a rule that changed, a phone number, a missing
  section. It does not know whether a sentence is true, whether the person named under it really read it, or what the live page
  says: changing a text here does not change the page, the mail or the ad that is already out.
- **Files of other people's tools stay outside.** Mail, calendar, CRM, ads and accounting are reached through the connectors the
  person has set up in Claude. The kit brings none, and the guard does not see them. That Claude never pays, orders, signs, accepts terms or
  gives anyone access, and sends only the version a person told it to send, is an instruction and not a lock.
- **No design sync.** The kit keeps flows and screens as text (`product/flows.yaml`, `screens.yaml`), and design draws
  them as web pages you open in a browser. It does not write to a design tool.
- **Legal questions are yours.** Privacy, consumer protection, advertising and industry rules: `/plan-product` lists
  the questions; a professional answers them.
