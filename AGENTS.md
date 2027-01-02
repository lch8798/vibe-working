# AGENTS.md

Instructions for any agent working in this repository (Claude Code reads them through CLAUDE.md).
Reply in the language the person writes in. Explain what changes for the people who use the product, in plain words.
Everyone in the company works here, not only developers. Work that is not code has its own section below.

## Rules for every change

1. **Work in a workspace, never on main.** One flow = one OpenSpec change = one workspace = one pull request.
   Create workspaces with the worktree tool or `node tools/kit/ws.mjs new <name>`, never with `git worktree` directly.
   A session in the browser is one already.
2. **Check the zone first.** `zones.yaml` decides what you may change: `node tools/kit/zones.mjs explain <file>`.
   Red (money, stored data, permissions, production, dependencies, the kit itself) needs the owner: stop and ask,
   or write a request in `docs/requests/`. In yellow, a new feature ships behind a switch that starts off.
3. **Specs before code.** What and why: `product/`. Behavior: `openspec/specs/` and the change in `openspec/changes/`.
   Business rules are requirements named `POL-<AREA>-<NNN>`: their tests carry the id in their names, and the code that
   enforces them has a `policy: POL-...` comment. Each flow scenario has a test with the scenario's exact name in
   `tests/flows/<flow id>.spec.*`. New screens and states go into `product/screens.yaml`.
4. **Never weaken a check.** Do not delete or skip tests, change expected values to match the output, add
   suppression comments, or loosen lint, type or test settings. Fix the code.
5. **Verify before you say done.** Run `node tools/kit/verify.mjs`, and report the command and what it printed.
   A test step that ran 0 tests is a failure. If you could not check something, say "not checked".
6. **People decide.** Never merge, approve or open pull requests yourself, never push to main, never deploy. A person
   types `/ship` (in the browser: presses **Create PR**) and a person merges. Production is reached only through the actions in `ops/actions.yaml`.
7. **Secrets are names, never values.** Do not read `.env` files or credential folders, print the environment, or put a
   secret in code, logs or commits. `product/services.yaml` lists which secret each service needs, by name.
8. **New dependencies need a reason.** Say in the pull request why the package is needed and that you checked its name.

## Work that is not code

Planning, design, QA, operations, marketing, content, business, sales, support, data, finance, legal and people live in
`work/`. Rules 1, 2, 4, 5, 6 and 7 hold there too.

1. **Start from the playbook**: `work/<area>/PLAYBOOK.md` says how this company does it (`node tools/kit/work.mjs areas` lists them).
   Start a piece with `node tools/kit/work.mjs new <area> <kind> <name>`.
2. **Say only what a fact backs**: rules (`POL-`), flows, claims (`CLM-`), metrics (`MET-`), listed under `uses`. Never make up a
   number, a quote, a customer or a source. When a fact changes, the check names every text that relied on it: fix
   the text. Taking a fact out of `uses`, a word out of `avoid` or `goes_out` out of a playbook to get a pass weakens the check.
3. **A person says yes, and a person sends.** Never pay, order, sign, accept terms or give anyone access. Never publish, send, post,
   book a time or change something in an outside account unless they have seen this exact version and told you to send this one.
4. **No personal data in the repository**: no contact details of customers, no applications, nobody's pay.

## Where things are

| Path | What |
| --- | --- |
| `product/brief.md` | What the product is, for whom, success criteria, what is out of scope |
| `product/flows.yaml`, `product/screens.yaml` | User flows, their steps, screens and states |
| `product/data.yaml`, `product/services.yaml` | Stored data and contract values (red), outside services |
| `openspec/specs/`, `openspec/changes/` | Behavior that exists, and changes in progress |
| `work/<area>/` | Playbooks and pieces of every area. `work/README.md` is the way in for people who do not code |
| `work/facts/`, `work/projects/` | What the company may say, whom it talks to, how it counts and sounds; projects across areas |
| `docs/requests/` | What one area asks of another |
| `docs/adr/` | Decisions and their reasons. Write one when you change the stack, the data shape or an outside service |
| `zones.yaml` | Red, yellow and green zones |
| `tools/kit/` | The kit: verify, zones, workspaces, trace, ops checks, setup, doctor |
| `docs/` | The manual of this kit |

## Commands

| Task | Command |
| --- | --- |
| All checks | `node tools/kit/verify.mjs` (changed files) or `node tools/kit/verify.mjs --all` |
| Zone of a file | `node tools/kit/zones.mjs explain <file>` |
| Workspaces | `node tools/kit/ws.mjs new <name>`, `list`, `finish <name>` |
| Work that is not code | `node tools/kit/work.mjs areas`, `new`, `check`, `confirm`, `uses <fact>`, `board` |
| See a page as people will, make a PDF or a picture | `node tools/kit/show.mjs <page.html>`, with `--pdf` or `--size 1200x630` |
| Specs | `openspec list`, `openspec validate --all --strict` (or `node tools/kit/openspec.mjs ...`) |
| Machine and repository check | `node tools/kit/doctor.mjs` |

Agents without Claude Code's hooks: run `node tools/kit/verify.mjs` yourself before you finish, and check zones before you edit.
