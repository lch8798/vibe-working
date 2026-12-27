# Changelog

What changed in the kit, newest first. A repository made from this template keeps the copy it started with and gets
no later changes by itself: compare this page with
[the template's own](https://github.com/lch8798/vibe-working/blob/main/docs/changelog.md) and bring over the changes
you want. Each entry names the files it touched.

## 2026-12-28: bypass permissions mode is each person's choice

`.claude/settings.json` turned bypass permissions mode off for everyone who opened the repository, and Claude Code lets
nobody turn it back on from their own settings, the owner included. The owner of this template decided that the mode
belongs to the person, so the line is gone. What takes its place:

- **Builders**: the guard refuses to work in bypass permissions mode when `KIT_ROLE=builder`, whatever the settings say.
  `machine/claude/managed-settings.builder.json` turns the mode off on a builder's computer as well, but nothing had
  anyone install that file. `setup.sh --builder` now stops until it is installed, and prints the command that does it. Run
  it on each builder's computer before you bring this change over.
- **Owners**: the guard asks in that mode as in every other. An owner who does not want that sets `KIT_BYPASS=quiet` in
  their own settings ([how-it-works.md](how-it-works.md#on-your-machine)): then, in that mode only, it is silent about red
  files and new packages, which the pull request shows anyway.
- **In every mode** the guard now asks before an edit of your own Claude Code settings, because that is where this choice is.

What the guard denies stays denied, and the gate judges a pull request as before.

Files: `.claude/settings.json`, `.claude/hooks/guard.mjs`, `.claude/hooks/session-start.mjs` and their tests,
`machine/claude/builder-lock.mjs` and its test, `machine/mac/setup.sh`, `machine/linux/setup.sh`, `machine/README.md`,
`README.md`, and in `docs/`: `how-it-works.md`, `limits.md`, `machines.md`, `workflow.md`.

## 2026-12-20: decide AI review before main is protected

The gate reads `"aiReview"` from main, so with AI review on and no secret, the pull request that turns it off could
never pass once main was protected. Setup now settles AI review first ("AI review first" in
[github-setup.md](github-setup.md)), and `apply.sh` says so before it creates the rulesets. `claude setup-token` runs in
a terminal of your own, so the token never enters a Claude conversation, and secrets are set with the owner's login.

Files: `.claude/skills/kickoff/SKILL.md`, `tools/kit/github/apply.sh`, `.github/workflows/gate.yml` (one message),
`CLAUDE.md`, `docs/github-setup.md`, `docs/getting-started.md`, `docs/operations.md`.

## 2026-12-20: first release

Zones and the guard, verification when the agent stops, the gate with AI review, rulesets, workspaces and disk cleanup,
operations, machine and phone setup, and OpenSpec skills.
