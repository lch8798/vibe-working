# Security

## Reporting a vulnerability

Please report security problems privately, through **Security > Report a vulnerability** on this repository's GitHub
page, not in a public issue. Include what you found, how to reproduce it, and what it lets someone do.

In scope, most of all:

- a way for a pull request to change how the gate judges it (the gate must use main's rules and tools),
- a way for the AI review to be steered by the pull request's content into passing it,
- a way for the bot's token or an agent to change rulesets, workflows, secrets or production,
- a script in this repository that exposes a secret or deletes work it should keep.

The guard hook is best effort by design ([docs/limits.md](docs/limits.md)): a command that slips past a pattern is still
worth an issue, but it is not a vulnerability unless it gets past the server-side protections too.

## If you use this template

Your repository is yours to secure: turn on private vulnerability reporting in its settings, keep production secrets
only in your host and in the `production` environment, and rotate a secret first if it ever appears in a commit.
