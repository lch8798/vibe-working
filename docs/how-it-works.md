# How it works

Agents are fast and confident, and sometimes wrong in ways that cost money: a dropped table, a leaked key, a test
quietly skipped so the build passes. This kit puts guardrails in three places, each one assuming the one before it can fail.

```mermaid
flowchart TB
  subgraph Machine["Your machine (best effort)"]
    G["Guard hook<br/>.claude/hooks/guard.mjs"] --> W["Workspace<br/>tools/kit/ws.mjs"]
    W --> V["Verify at every stop<br/>tools/kit/verify.mjs"]
  end
  subgraph GitHub["GitHub (enforced)"]
    PR["Pull request"] --> Gate["Gate workflow<br/>main's kit judges the PR"]
    Gate --> RS["Rulesets + CODEOWNERS<br/>red needs the owner"]
  end
  subgraph Prod["Production"]
    Host["Host deploys main"] --> Ops["ops.yml<br/>listed actions only"]
  end
  V -->|/ship| PR
  RS -->|a person merges| Host
```

## On your machine

**The guard** (`.claude/hooks/guard.mjs`) judges every shell command and file edit before Claude makes it, and the shell
commands that skills run while they load.

| It sees | It does |
| --- | --- |
| Commands nobody should let an agent run, in the forms people write them: force pushes, pushes to main, merging or approving pull requests, production deploy CLIs, database resets, `curl ... \| sh`, reading `.env` or SSH keys, printing the whole environment | Denies them, for everyone, with what to do instead |
| Commands that can lose work: `git reset --hard`, deleting folders git cannot bring back, adding a dependency, `sudo` | Asks the owner. Denies a builder |
| An edit of a red-zone file (zones.yaml) | Asks the owner. Denies a builder, who hands it over with `/request` |
| A command it cannot read to the end, or an error of its own | Asks the owner. Denies a builder |

It judges the words of each command, in the folder it runs in: a search for `git push --force`, or a message about it, is not
taken for one. It is best effort: it does not see what a script or a program does, and a determined person or a clever enough
command can get past a hook. That is why the real locks are on GitHub ([limits.md](limits.md)).

**Bypass permissions mode is off** until the owner chooses it for themselves: the guard refuses every prompt and every tool in
it, and says how to choose. The choice is a line in the owner's own Claude Code settings (`~/.claude/settings.json`). A builder
does not have it, and on a computer that does not say who works there (`KIT_ROLE`) the mode stays off, too:

| `"env": { "KIT_ROLE": "owner", "KIT_BYPASS": ... }` | In bypass permissions mode |
| --- | --- |
| not set | It is refused, as above |
| `"ask"` | The guard denies and asks as in the table above. Claude Code's own questions are gone |
| `"quiet"` | It also stops asking about red files and new packages the pull request will show. It still asks about the commands above that can lose work, and before a change of the settings and hooks it runs on |

The guard asks before an agent changes those settings, and denies a command that sets `KIT_BYPASS` itself. What it denies stays
denied in that mode. Why an owner may choose it: [ADR 0002](adr/0002-an-owner-may-choose-bypass-permissions-mode.md).

**Workspaces** (`tools/kit/ws.mjs`) are git worktrees with a label: one per change, next to your repository
(`../<repo>.worktrees/<name>`). Creating one checks free disk space and the number of open workspaces, assigns a port
and copies your local settings. Finishing one deletes rebuildable folders, moves unknown ignored files (maybe paid-for
outputs) to `~/Outputs`, and archives unmerged commits before anything is removed. Claude Code's worktree tool calls it
through the `WorktreeCreate` and `WorktreeRemove` hooks.

**Verify** (`tools/kit/verify.mjs`) runs your project's typecheck, tests and lint, plus the kit's checks (specs, trace,
CODEOWNERS). The `Stop` hook runs it whenever Claude finishes a turn with work that was not verified yet: uncommitted
changes, or commits that are not on main. It sends Claude back to fix a failure once, and remembers the state that
passed, so stopping again without changes costs nothing. A deleted file counts as a change (removing code can break what
is left), and a test step that ran 0 tests fails: "it passed" is not the same as "it was checked".

**Work that is not code** (`tools/kit/work.mjs`) gets the same treatment as code. Marketing, sales, support, design and the
other areas write their pieces in `work/`, and each piece lists the facts it relies on: business rules, flows, claims with
their evidence, metrics. The check fails when a piece promises a price or a percentage no fact backs, when nobody's name
stands under a finished one, when its words changed after that person said yes, and when a fact changed since someone last
compared them. So the pull request that raises a limit also shows the help page, the ad and the proposal that still have the
old one. When two changes were each right and do not fit together on main, that stops nobody else: it is on the board of
whoever decides about that text.
[work/README.md](../work/README.md) is the way in for everyone who does not code.

When a person needs a file rather than a text, `tools/kit/show.mjs` makes the PDF or the picture from a page, with the Chrome
of the machine and nothing from the internet.

## On GitHub

**The gate** (`.github/workflows/gate.yml`) is the one required check. It takes the kit and `zones.yaml` **from main**,
never from the pull request, so a pull request cannot change how it is judged. In this order, it:

1. fails a pull request into any branch but main (only main is protected, and a pass would stay on the commit if the
   pull request were retargeted later),
2. colors the change: the darkest zone among its files, plus content rules (SQL that drops data, read as text even
   where `.gitattributes` hides a diff) and weakening (a deleted test file, `.skip(`, `eslint-disable`, `gitleaks:allow`),
3. runs main's own checks, which read the project and never run it: specs, trace and CODEOWNERS,
4. scans the new commits for secrets with gitleaks, using main's scanner settings and ignoring `gitleaks:allow` marks,
5. only then runs the pull request's code: main's install command, then its typecheck, tests and lint,
6. for yellow and red: runs an AI review (`tools/kit/review.mjs`) with read-only tools, from main's instructions. The pull
   request's own agent files are moved aside and every symbolic link is removed, so they cannot steer it or point it
   outside. A big change is cut into parts, each for a reader of its own, so that every line gets read: a part ends with a
   code that its reader has to give back. A finding blocks unless a second reader shows the line that proves it wrong. It
   posts the findings, and fails on any that stands, unless the owner
   [accepts them](github-setup.md#when-the-ai-review-is-wrong).

**Rulesets** (`tools/kit/github/apply.sh`): main only changes through pull requests that pass the gate; red files need
the owner's approval (CODEOWNERS, generated from zones.yaml); merges are squash merges; force pushes and deletion are
blocked. With a bot account, the agent cannot approve its own work, and its token cannot change workflows.

## In production

Your host deploys main through its Git integration (Vercel, Netlify, Render, Railway, Cloudflare). Agents never hold
production credentials. Everything else that touches production is an entry in `ops/actions.yaml`, run by
`.github/workflows/ops.yml` from main, in the `production` environment, by the people its grade allows.

## The product, written down

| Where | What |
| --- | --- |
| `product/brief.md` | What and why, success criteria, what is out of scope |
| `product/flows.yaml`, `screens.yaml` | Flows, their steps, screens and screen states |
| `product/data.yaml`, `services.yaml` | Stored data and its contract values (red), outside services |
| `openspec/specs/` | Behavior: flows, and business rules named `POL-<AREA>-<NNN>` |
| `openspec/changes/` | Changes in progress, one per flow and pull request |
| `work/facts/` | What the company may say and how it counts: claims with evidence, metrics, customers, voice, look |
| `work/<area>/` | How each area works (its playbook), and its pieces |
| `work/projects/` | Projects that need several areas: who does what, and what waits for what |
| `docs/adr/` | Decisions and why |

`tools/kit/trace.mjs` keeps them pointing at each other: every rule has a test with its id, every flow scenario has a
test of the same name, every `policy:` comment in code names a rule that exists, and every flow step names a screen
state that exists. A developer who arrives later reads these files, not chat logs.
