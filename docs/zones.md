# Zones

`zones.yaml` sorts every file of the repository into one of three colors. The guard, the gate, the CODEOWNERS file and the
AI reviewer all read it, so one file decides what an agent may change on its own.

| Zone | What lives there | On your machine | On a pull request |
| --- | --- | --- | --- |
| **Red** | Money, stored data, permissions, production and infrastructure, dependencies, and the kit itself (workflows, hooks, `zones.yaml`) | The owner is asked before each edit ([unless they chose otherwise](how-it-works.md#on-your-machine)); a builder is stopped | Checks, AI review, and the owner's approval (CODEOWNERS) |
| **Yellow** | Everything not listed: the app's code, agent instructions and playbooks, business rules, what the company may say about itself (`work/facts/`) | Free | Checks and the AI review |
| **Green** | Easy to undo: docs, product notes, the pieces of every area (`work/`), flow specs and tests, examples, UI components and copy (once you name their folders) | Free | Checks only |

A change takes the darkest color among its files. Two more things raise it:

- **Content**: SQL in the diff that drops, renames or truncates data turns the change red, wherever the file is
  (test files are left out: they create and drop their own tables). GitHub asks for the owner's approval only on red
  paths, so with a bot account the gate stops red content outside them: move it into a migration, or add its folder to
  a red rule.
- **Weakening**: deleting a test file, adding `.skip(`, `eslint-disable`, `@ts-ignore`, `gitleaks:allow` and the like
  turns a green change yellow, so the AI reviewer reads it.

`.claude/`, `.agents/`, `.mcp.json` and `CLAUDE.local.md` are red in every folder, not only at the top: Claude Code
loads them from subfolders too. So are `.gitattributes` (it changes how git shows a diff) and the secret scanner's
settings.

## Try it

```bash
node tools/kit/zones.mjs explain package.json src/app/page.tsx docs/intro.md
# package.json: red. New dependencies are supply chain. Instead: ... Owner: @you.
# src/app/page.tsx: yellow. not listed in zones.yaml
# docs/intro.md: green. Easy to undo. Passing the automated checks is enough.
```

## Fit it to your app

The template ships with `<placeholders>` for folders only your app knows, such as `"<payments folder>/**"`. A glob
with a placeholder matches nothing. `/kickoff` replaces them with your real folders; you can do it by hand:

1. Replace each placeholder with real globs (`src/payments/**`), or delete the line if your app has no such area.
2. Put real logins in `owners` (`node tools/kit/setup.mjs` does). Different people can own billing, data and platform.
3. Run `node tools/kit/zones.mjs codeowners --write`. The gate fails while `.github/CODEOWNERS` does not match.

`zones.yaml` is red itself: a change to it needs the owner, and the gate always judges with the copy on main.

## When the guard stops you

The message says why and what to do instead. For an owner, it is a question: answer it. For a builder, the `/request`
skill writes a request to the owner of that area in `docs/requests/`, with the alternatives it checked first.

## Why these defaults

Red is reserved for what is expensive or impossible to undo: data that is gone, money that moved, a key that leaked,
a dependency that runs code on every machine, and the checks themselves (an agent that can edit the gate can pass
anything). Everything else stays cheap to change, because a kit that asks about everything gets switched off.
