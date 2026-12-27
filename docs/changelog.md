# Changelog

What changed in the kit, newest first. A repository made from this template keeps the copy it started with and gets
no later changes by itself: compare this page with
[the template's own](https://github.com/lch8798/vibe-working/blob/main/docs/changelog.md) and bring over the changes
you want. Each entry names the files it touched.

## 2026-12-28: bypass permissions mode is each person's choice

`.claude/settings.json` turned bypass permissions mode off for everyone who opened the repository, the owner included.
The owner of this template decided that the mode belongs to the person: the line is gone, and each person's own settings
decide.

An owner who turns the mode on has said not to be asked. So there the guard no longer asks about what the pull request
shows anyway, which is edits of red files and new packages. It still asks before something that cannot be brought back,
and before an edit of the settings and hooks it runs on. What it denies stays denied, and a builder is denied as before.
In every mode the guard now also asks before an edit of your own Claude Code settings (`~/.claude/settings.json`).

A builder's computer keeps the mode off through `machine/claude/managed-settings.builder.json`, but nothing had anyone
install that file. `setup.sh --builder` now stops until it is installed, and prints the command that installs it. If
builders work in your repository, run it on each of their computers before you bring this change over: until then, the
line that goes away is what keeps the mode off there.

Files: `.claude/settings.json`, `.claude/hooks/guard.mjs` and its test, `.claude/hooks/session-start.mjs`, `CLAUDE.md`,
`machine/claude/builder-lock.mjs` and its test, `machine/mac/setup.sh`, `machine/linux/setup.sh`, `machine/README.md`,
`README.md`, `README.ko.md`, and in `docs/`: `how-it-works.md`, `limits.md`, `machines.md`, `workflow.md`, `zones.md`.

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
