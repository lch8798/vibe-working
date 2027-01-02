<div align="center">

# vibe-working

**Run a whole product with AI agents, code and everything around it, without letting them break it.**

A GitHub template for [Claude Code](https://code.claude.com). You say what you want. Agents plan it, design it, build it, test it,
launch it, sell it and support it. Three layers of guardrails keep their mistakes away from your users, your data and your money.

[![kit tests](https://github.com/lch8798/vibe-working/actions/workflows/kit.yml/badge.svg)](https://github.com/lch8798/vibe-working/actions/workflows/kit.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Claude Code 2.1.341+](https://img.shields.io/badge/Claude%20Code-2.1.341%2B-d97757)](https://code.claude.com/docs/en/setup)
[![OpenSpec](https://img.shields.io/badge/specs-OpenSpec-6f42c1)](https://github.com/Fission-AI/OpenSpec)

[**Use this template**](https://github.com/lch8798/vibe-working/generate) &nbsp;|&nbsp; [Getting started](docs/getting-started.md) &nbsp;|&nbsp; [How it works](docs/how-it-works.md) &nbsp;|&nbsp; [한국어](README.ko.md)

</div>

---

Agents are fast. They are also confidently wrong now and then:

- a migration "fix" that drops a column with a year of customer data in it,
- an API key pasted into a file that gets committed,
- a failing test skipped so the build turns green,
- a push straight to main at 2 a.m., deployed before anyone looked.

Most setups answer with either nothing (move fast, pray) or a prompt that says "please be careful". vibe-working answers
with checks a machine runs every time, in the three places a mistake can still be stopped.

## What you get

| | |
| --- | --- |
| 🛡️ **A guard on every command and edit** | Force pushes, pushes to main, deploy CLIs, database resets, `curl ... \| sh`, reading `.env`: denied, with what to do instead. Deleting files git cannot bring back, adding a package, editing a red file: you are asked first |
| 🚦 **Three zones in one file** | `zones.yaml` marks money, data, permissions, production and the kit itself red. Red needs the owner. Yellow gets an AI review. Green ships on checks |
| 🔒 **A gate that cannot be talked out of it** | The required check judges every pull request with **main's** rules and tools, never the ones the pull request brings. It colors the change, runs your checks, scans for secrets and, for yellow and red, has a second agent review it with read-only tools |
| 🌳 **One workspace per change** | Git worktrees with a label: disk and budget checks before, archives of unmerged work after. Several agents work side by side, and none of them works on main |
| 📋 **Specs that tests must match** | Product brief, flows and screens in `product/`, behavior in [OpenSpec](https://github.com/Fission-AI/OpenSpec). A trace check fails when a business rule has no test or a scenario has no test of the same name |
| 🧑‍🤝‍🧑 **All the work, for everyone** | Fourteen areas from planning, design and QA to marketing, sales, support and finance have a playbook in [`work/`](work/README.md). Nobody needs to code: say what you need. Every text lists the facts it relies on, so when a price or a rule changes, the check names each page, ad and proposal that still has the old one |
| ✅ **"Done" means checked** | Verify runs whenever Claude stops with unverified work, committed or not. A test step that ran 0 tests fails. Reports say which command ran and what it printed |
| 🚀 **Deploys from main, operations from a list** | Your host deploys every merge. Anything else that touches production is an action in `ops/actions.yaml`, graded, and run from main only |
| 🧹 **Disk cleanup that never deletes work** | Rebuildable folders go; unmerged work is archived; outputs you paid for are moved, not deleted |
| 📱 **From a new Mac to your phone** | Setup scripts for a Mac and an always-on Linux or WSL host, and the ways to steer it from a phone |

## How it works

```mermaid
flowchart LR
  subgraph You
    A["/plan-product<br/>/build"] --> S["/ship"]
  end
  subgraph Machine["Your machine"]
    G["guard hook<br/>(deny / ask)"] -.-> A
    V["verify at every stop"] -.-> A
    W["workspace per change"] -.-> A
  end
  subgraph GitHub
    P["pull request"] --> Gate["gate: main's rules<br/>zones, checks, secrets, AI review"]
    Gate --> R["rulesets + CODEOWNERS<br/>red needs the owner"]
  end
  S --> P
  R -->|you merge| H["host deploys main"]
  H --> D["/deploy-check: Live?"]
```

Each layer assumes the one before it can fail. A hook on your machine is best effort; the gate and the rulesets on
GitHub are not, because the agent has no permission to change them. [More in docs/how-it-works.md](docs/how-it-works.md).

## Quick start

1. Click [**Use this template**](https://github.com/lch8798/vibe-working/generate) and create your repository (public gets rulesets and code owners on GitHub Free; offers, budgets and plans need a private one, with GitHub Pro or Team).
2. Clone it and start Claude Code in it:

   ```bash
   git clone https://github.com/<you>/<your-repo>.git && cd <your-repo>
   claude
   ```

3. Type **`/kickoff`**. It checks your machine, asks who approves, helps you pick a stack, creates the app with a health
   endpoint and tests, protects main, and connects your host. It ends when your first page is live.

Then the loop is always the same:

```text
/plan-product        an interview, no code: who it is for, what "done" means, which path. You choose.
/build signup        a workspace, the spec, the code, tests per scenario, the checks, a second agent's review
/ship                commit, push, pull request; it watches the checks and fixes what fails. You merge.
/deploy-check        is main's latest commit what production reports?
```

And everything that is not code, from whoever does that job:

```text
We launch top-ups in March. Get people to try it.          a campaign, the ads, the help page, and who does what by when
She says she was charged twice. What do I answer?          a reply from your refund rules, and a bug report if it is one
I meet a chain with 40 shops tomorrow. Prepare me.         half a page to read on the way
What should I do today?                                    what is next for you, in every project
```

You need Claude Code 2.1.341+, Node.js 22.20+, git and the GitHub CLI. On a new Mac, `bash machine/mac/setup.sh`
installs them. [Full guide](docs/getting-started.md).

## What the guard does

```text
$ git push --force                        denied   This push overwrites or deletes history on the remote.
                                                   Instead: Fix forward with a new commit and a normal push.
$ git push                                denied   (on main) This pushes the current branch, main, straight to the remote.
$ psql "$DB" -c "DROP TABLE users"        denied   This SQL deletes or overwrites stored data.
$ cat .env                                denied   This reads or copies a secret file with the shell.
$ rm -rf renders/                         asks     This deletes files that git cannot bring back: renders/
$ npm install left-pad                    asks     This adds a dependency: left-pad. New packages are supply chain.
  edit prisma/schema.prisma               asks     This is a red-zone file: prisma/schema.prisma
                                                   A pull request with this change needs the owner's approval to merge.
$ git commit -m "never git push --force"  allowed  (words in a message are not commands)
```

With `KIT_ROLE=builder` (someone who is not the owner), every "asks" becomes "denied", and `/request` hands the change
to the owner instead. Bypass permissions mode is off until an owner [chooses it](docs/how-it-works.md#on-your-machine) in their own
settings. The guard has [tests for each of these](tools/kit/test/guard.test.mjs).

## Who it is for

- **Founders and makers who do not code**, and want to ship something real without gambling with customer data.
- **Developers working with agents**, who want the checks to be machine-enforced rather than remembered.
- **Small teams** where a non-developer builds and a developer owns the risky parts: zones and CODEOWNERS say who.
- **Everyone else in the company**: marketing, sales, support and operations work on the same facts and the same projects as
  the people who build.

## What is inside

```text
.claude/            hooks (guard, verify on stop, session context), skills (/kickoff /plan-product /build ...), the reviewer agent
.github/workflows/  gate.yml (the required check), ops.yml (production actions), kit.yml (the kit's own tests)
tools/kit/          verify, zones, workspaces, trace, ops checks, setup, doctor, GitHub rulesets (Node.js, one dependency)
zones.yaml          red, yellow and green
product/            brief, flows, screens, data, services: what and why
openspec/           specs and changes: behavior
work/               every other area: playbooks, pieces, shared facts, projects
ops/                production actions and their scripts
machine/            Mac and Linux setup, the disk cleaner, Claude Code settings for builders
docs/               the manual
examples/           a worked example: one business rule from spec to test, and the help page that relies on it
```

## FAQ

<details>
<summary><b>Do I need to know how to code?</b></summary>

No, but you need to decide. Claude asks you what to build, which path to take, and whether a risky change is OK, in plain
words. The kit makes sure those questions come up, and that "done" was actually checked.
</details>

<details>
<summary><b>Which stacks and hosts?</b></summary>

Any stack with a command for checks and tests: the kit only runs the commands you give it in `tools/kit/kit.config.json`.
[docs/stack.md](docs/stack.md) has ready lines for TypeScript, Python, Go and Rust, and how to choose. Any host with a
GitHub integration that deploys main: Vercel by default, also Netlify, Render, Railway, Cloudflare ([docs/deploy.md](docs/deploy.md)).
</details>

<details>
<summary><b>Does it work with Codex, Cursor or Gemini CLI?</b></summary>

`AGENTS.md` gives them the same rules, and the gate protects main whoever wrote the code. The hooks, skills and `/ship`
are Claude Code's.
</details>

<details>
<summary><b>What does it cost?</b></summary>

The kit is free (MIT). You pay for Claude Code, and for the gate's AI review when a pull request is yellow or red: $3 at most
for each reader. A small change takes one or two, the biggest takes six ([limits](docs/limits.md)). A subscription token from
`claude setup-token` works too. GitHub Free is enough for public repositories; private ones, which a company's own plans and
offers need, take GitHub Pro or Team for rulesets.
</details>

<details>
<summary><b>Is the guard a security boundary?</b></summary>

No, and it says so. It stops honest mistakes early. The boundary is on GitHub: rulesets the agent cannot change, a
required check that uses main's rules, code owner approval for red, and a bot token without the `workflow` scope.
[docs/limits.md](docs/limits.md) lists what the kit does not do.
</details>

## Docs

| Start | Run | Reference |
| --- | --- | --- |
| [Getting started](docs/getting-started.md) | [GitHub setup](docs/github-setup.md) | [Zones](docs/zones.md) |
| [How it works](docs/how-it-works.md) | [Deploy](docs/deploy.md) | [Choosing a stack](docs/stack.md) |
| [The daily loop](docs/workflow.md) | [Operations](docs/operations.md) | [Limits](docs/limits.md) |
| [Work that is not code](work/README.md) | [Requests](docs/requests/README.md) |
| [Machines and phone](docs/machines.md) | [Disk space](docs/disk.md) | [Credits](docs/credits.md) |
| | | [Changelog](docs/changelog.md) |

## Contributing

Issues and pull requests are welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Security reports: [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Built on [OpenSpec](https://github.com/Fission-AI/OpenSpec) and ideas from [gstack](https://github.com/garrytan/gstack)
and others: [docs/credits.md](docs/credits.md).
