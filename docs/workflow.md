# The daily loop

One flow = one OpenSpec change = one workspace = one pull request. Small, finished, merged, deployed, and only then the next.

```mermaid
sequenceDiagram
  actor You
  participant C as Claude
  participant GH as GitHub
  participant H as Host
  You->>C: /build signup
  C->>C: workspace, spec, code, tests, verify, review
  C-->>You: "Look at http://localhost:3110 ... type /ship"
  You->>C: /ship
  C->>GH: commit, push, pull request
  GH->>GH: gate: checks, zone, AI review
  C->>GH: fixes failures while it watches
  You->>GH: merge (red: approve first)
  GH->>H: main changed
  H-->>H: deploy
  You->>C: /deploy-check
  C-->>You: Live (commit abc123)
```

## 1. Plan (`/plan-product`)

No code. Claude asks where the product stands, who needs it most, what "done" looks like and what is out of scope,
proposes two or three paths, and **stops** until you choose. Then it writes `product/brief.md`, the flows, and one
OpenSpec change per flow. You read the brief and say whether it is right.

## 2. Build (`/build <flow>`)

1. **A workspace**: Claude creates one for the change (`../<repo>.worktrees/<change>`), so main stays clean and
   several changes can run side by side.
2. **The spec**: the OpenSpec change's proposal, scenarios, design and tasks. Claude shows you, in ten lines, what
   will change and what will not, and waits for your OK when it touches red.
3. **Code and tests**: one test per scenario, named exactly like the scenario; business rules carry their `POL-` id in
   test names and a `policy:` comment in the code that enforces them.
4. **Checks**: `node tools/kit/verify.mjs` must pass (and runs again when Claude stops). Claude starts the app on the
   workspace's own port and tells you what to look at.
5. **Archive and review**: the finished change is archived into `openspec/specs/` in the same pull request, and a second
   agent that never saw the conversation reviews the diff.

## 3. Ship (`/ship`, in a terminal)

`/ship` is built into Claude Code (2.1.333 or newer, on GitHub). It commits what is left, pushes, opens the pull request,
reviews it, then **watches** it for up to seven days: it fixes failing checks and answers review comments, following
`.claude/skills/steward/SKILL.md`. It never merges. Run it in a terminal: in VS Code or the Desktop app, `/ship` skips
its own commit and push when sandboxing is on, as it is here.

## 4. Merge (you)

- **Green or yellow**: the gate is green, and you merge.
- **Red**: the gate is green **and** you approved as code owner. With a bot account, the pull request is the bot's,
  so your approval counts. In solo mode the pull request is yours, GitHub never counts an author's own approval, and
  code owner review is off: read red changes yourself before you merge.

## 5. After the merge

Your host deploys main. `/deploy-check` compares main's commit with the one `/api/health` reports. Then finish the
workspace: leave the Claude session and choose to remove the worktree, or `node tools/kit/ws.mjs finish <name>`.

## Work that is not code

The same loop, without the code: someone says what they need ("we launch top-ups in March, get people to try it"), and Claude
takes the area's playbook, writes the piece from the facts, has it read by fresh eyes and shows it. The person says yes, sends it,
and hands it in: `/ship` in a terminal, **Create PR** in the browser. Pieces are green, so the checks are enough to merge. Nothing goes out without a person.

Work that needs several areas is a project in `work/projects/`: one goal, one owner, one date, and items that wait for each
other. An item's state follows from the piece, the flow or the change it points at. "What should I do today?" shows what is
next. What one area needs from another is a request (`/request`), and it lands on their board.
[work/README.md](../work/README.md) has examples for every area.

## For builders

Someone who is not the owner works with `KIT_ROLE=builder`, set by the locked settings that `setup.sh --builder` has them
install ([machines.md](machines.md#a-builders-computer)).
Everything is the same, except that the guard denies instead of asking: red files, dependencies, deletes of files git
cannot bring back. `/request` turns a blocked change into a request to the owner.
