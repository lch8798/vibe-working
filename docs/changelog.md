# Changelog

What changed in the kit, newest first. A repository made from this template keeps the copy it started with and gets
no later changes by itself: compare this page with
[the template's own](https://github.com/lch8798/vibe-working/blob/main/docs/changelog.md) and bring over the changes
you want. Each entry names the files it touched.

## 2026-12-28: an owner can choose bypass permissions mode

`.claude/settings.json` turned bypass permissions mode off for everyone, and Claude Code lets nobody turn it back on from
their own settings, the owner included. Now the guard keeps it off: in that mode it refuses every prompt and every tool. For
that it runs before every tool, which takes a few hundredths of a second. An owner can choose the mode with `KIT_ROLE` and
`KIT_BYPASS` in their own Claude Code settings, and with it whether the guard still asks about red files
([how-it-works.md](how-it-works.md#on-your-machine), and the reasons in
[ADR 0002](adr/0002-an-owner-may-choose-bypass-permissions-mode.md)). The gate judges a pull request as before.

A builder is refused whatever is set, and so is everyone whose settings do not say that they are the owner. What makes a
computer a builder's is `machine/claude/managed-settings.builder.json`, which also has Claude Code's own lock on the mode, and
nothing had anyone install it. `setup.sh --builder` now stops until it is there, and prints the command that installs it. **Run
it on every builder's computer when you bring this change over.** `machine/claude/` is red.

The guard also got better at noticing, in every mode:

- It asks before a change of what it runs on: the main checkout's hooks and settings, and your own Claude Code settings.
- A file copied or moved into a folder is judged by where it lands (`cp 0001.sql db/`), and `"$HOME"` and `"$PWD"` in a path are
  read as the shell reads them.
- It refuses `rm -rf $DIR/*`, not only `rm -rf "$DIR"/*`: with an empty `DIR` both delete everything there is. It asks about
  `rm -rf "${DIR:?}"/*`, which stops by itself then.
- It refuses a command that chooses bypass permissions mode for a person, and it also runs for people who turned hooks off in
  their own settings.

Files: `.claude/settings.json`, `.claude/hooks/guard.mjs`, `.claude/hooks/session-start.mjs` and their tests, `zones.yaml`,
`.github/CODEOWNERS` (regenerate it), `machine/claude/builder-lock.mjs` and its test, `machine/mac/setup.sh`,
`machine/linux/setup.sh`, `machine/README.md`, `README.md`, and in `docs/`: `how-it-works.md`, `limits.md`, `machines.md`,
`workflow.md`, `zones.md` and `adr/0002-an-owner-may-choose-bypass-permissions-mode.md`.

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
