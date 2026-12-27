# Changelog

What changed in the kit, newest first. A repository made from this template keeps the copy it started with and gets
no later changes by itself: compare this page with
[the template's own](https://github.com/lch8798/vibe-working/blob/main/docs/changelog.md) and bring over the changes
you want. Each entry names the files it touched.

## 2026-12-28: the repository no longer turns bypass permissions mode off

`.claude/settings.json` turned bypass permissions mode off for everyone who opened the repository, the owner included.
That line is gone, so each person's own settings decide. A builder's computer keeps the mode off only once
`machine/claude/managed-settings.builder.json` is installed there, and the setup scripts do not install it.

In bypass mode the deny list and everything the guard denies are still blocked. Claude Code's documentation does not say
whether the guard's questions to the owner still appear. If they do not, careful commands such as `git reset --hard` run
at once, and an agent can edit red files, the guard included, without asking. See [limits.md](limits.md).

Files: `.claude/settings.json`, `docs/limits.md`.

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
