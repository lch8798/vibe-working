---
status: accepted
date: 2026-12-28
decision-makers: vibe-working maintainers
---

# An owner may choose bypass permissions mode for themselves

## Context and Problem Statement

`.claude/settings.json` held a lock on bypass permissions mode. Claude Code applies the strictest value that any settings
file sets, so nobody could take that lock off for themselves, not even the owner of the repository, who approves red changes
and merges them. The owner wants to decide on their own computer how often Claude Code asks.

## Considered Options

* Keep the lock in the repository: nobody works in the mode
* Take it out and add nothing: everyone may choose the mode, builders too
* Take it out, and have the guard refuse the mode until an owner chooses it in their own settings

## Decision Outcome

Chosen option: the guard refuses the mode until an owner chooses it. It stays off for everyone who does nothing, a builder
cannot choose it, and the guard asks before an agent changes the settings where the choice is made.

### Consequences

* Good, because the deny list and what the guard denies hold in the mode too. Claude Code's documentation says both:
  [deny rules](https://code.claude.com/docs/en/permission-modes) block in every mode, and so does the
  [denial of a hook](https://code.claude.com/docs/en/hooks-guide).
* Good, because no tool runs when the guard cannot. Its hooks before a tool have `"onFailure": "block"`: Claude Code then
  refuses the tool when the guard fails or does not answer in time. That takes Claude Code 2.1.295; the kit asks for 2.1.341.
  The hook before a prompt goes without it, so that on a computer without Node.js a person can still ask Claude what is missing.
* Good, because nothing changes on GitHub: the gate judges the pull request as before, and a person merges.
* Good, because a builder's computer keeps Claude Code's own lock, which goes before anything a builder writes in their own
  settings. `setup.sh --builder` does not finish without it. On a computer that was set up earlier, nothing says yet that a
  builder works there. So the choice counts only together with `KIT_ROLE=owner`: where nobody says who they are, the guard
  refuses the mode.
* Bad, because an owner who chooses the mode loses Claude Code's own questions. The guard's are left: before a command that
  can lose work and before a change of what the guard runs on and, unless the owner chose `quiet`, before a red file or a new
  package. They appear in the mode today, but Claude Code's documentation promises only the denials.
* Bad, because a hook is easier to get past than a setting. `"disableAllHooks": false` in `.claude/settings.json` goes before
  a person's own `true`, but someone who starts Claude Code without hooks for one run has neither the guard nor this lock.
* Bad, because in the mode an owner chose, what other tools do (connectors, web pages) is judged by nobody. Without that
  choice the guard refuses those tools as well, also when someone switches the mode on in the middle of an answer. For that it
  runs before every tool, which takes a few hundredths of a second.

### Confirmation

`tools/kit/test/guard.test.mjs` gives the guard prompts, commands, edits and other tools in the mode: without a choice, with
each choice, and as a builder. Everything it denies in other modes it denies there. The test also takes away a file it needs,
and checks that it runs for every prompt and every tool and that no tool runs without it. `machine/test/builder-lock.test.mjs`
checks the lock on a builder's computer.

What Claude Code makes of the guard's answer only a person can see: with `"ask"`, have Claude edit a red file in the mode, and
the question has to appear. The owner saw it in December 2026, for an edit of `tools/kit/zones.mjs`.

## When to look at this again

* If Claude Code no longer shows a hook's question in the mode. Then the guard has to deny there instead of asking.
* If Claude Code lets a repository turn the mode off in a way that a person can undo for themselves.
