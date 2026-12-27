# Changelog

What changed in the kit, newest first. A repository made from this template keeps the copy it started with and gets
no later changes by itself: compare this page with
[the template's own](https://github.com/lch8798/vibe-working/blob/main/docs/changelog.md) and bring over the changes
you want. Each entry names the files it touched.

## 2026-12-28: an owner can choose bypass permissions mode

`.claude/settings.json` turned bypass permissions mode off for everyone, and Claude Code lets nobody turn it back on from
their own settings, the owner included. Now the guard keeps it off: in that mode it refuses every prompt and every tool. For
that it runs before every tool, which takes a few hundredths of a second. An owner can choose the mode with `KIT_BYPASS` in
their own Claude Code settings, and with it whether the guard still asks about red files
([how-it-works.md](how-it-works.md#on-your-machine)). A builder is refused whatever is set. The gate judges a pull request as
before.

The guard also got better at noticing, in every mode:

- It asks before a change of what it runs on: the main checkout's hooks and settings, and your own Claude Code settings.
- It takes a command apart as the shell does (`.claude/hooks/shell.mjs`): quotes, redirections, `$(...)`, subshells, heredocs,
  `sh -c`, the folder after a `cd`, and the variables the command sets itself. What stands behind a comment, a quote or `(...)`
  is judged like the rest, and so is a text that a shell gets from a pipe, from git (`git submodule foreach`) or from a file the
  same command writes. A search for `terraform apply`, or a message or a page about it, is no longer taken for the command. It
  asks about a command it cannot read to the end. A test runs random commands through the bash and zsh of the machine and fails
  if they run a command or write a file the guard did not list.
- A file copied or moved into a folder is judged by its new path (`cp 0001.sql db/`), and a pattern by the files that fit it, so
  `rm -f docs/*.tmp` asks nothing. Nor does deleting a file the same command made, or `git reset --hard` in a clone in a scratch
  folder.
- More than 500 commands people use every day have to pass without a question (`tools/kit/test/everyday.txt`). Add the ones you miss.
- It denies a command that chooses bypass permissions mode for a person.

On a builder's computer, `machine/claude/managed-settings.builder.json` keeps the mode off as well, but nothing had anyone
install it. `setup.sh --builder` now stops until it is installed, and prints the command that does it. `machine/claude/` is red.

Files: `.claude/settings.json`, `guard.mjs`, `shell.mjs` and `session-start.mjs` in `.claude/hooks/` and their tests, `zones.yaml`,
`.github/CODEOWNERS` (regenerate it), `machine/claude/builder-lock.mjs` and its test, `machine/mac/setup.sh`,
`machine/linux/setup.sh`, `machine/README.md`, `README.md`, `README.ko.md`, and in `docs/`: `how-it-works.md`, `limits.md`,
`machines.md`, `workflow.md` and the decision, `adr/0002-an-owner-may-choose-bypass-permissions-mode.md`.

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
