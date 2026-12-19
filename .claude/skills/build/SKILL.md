---
name: build
description: Builds one flow or change end to end in its own workspace: spec, code, tests, checks, review, ready for /ship. Use for "build the signup flow", "add X", "fix Y".
argument-hint: "[flow id or what to build]"
---
One flow = one OpenSpec change = one workspace = one pull request. Explain progress in plain words: what changes for the
people who use the product, and what to click to see it.

## 1. A workspace
If you are in the main checkout, create a workspace first with the worktree tool (EnterWorktree), named after the change id
(lowercase letters, digits and -). The WorktreeCreate hook runs tools/kit/ws.mjs: it checks the disk and the number of open
workspaces, gives the workspace a port and copies local settings. If it refuses, show its message and
`node tools/kit/ws.mjs list`, and ask which workspace can be finished.

## 2. The change
- If openspec/changes/<id>/ exists (from /plan-product), read it. If not, use the openspec-propose skill to write the
  proposal, the spec deltas, the design and the tasks.
- Show the person, in at most ten lines, what will change, what will not, and which zones it touches
  (`node tools/kit/zones.mjs explain <files>`). Wait for an OK when it touches red, or when the scope is not what they asked.

## 3. Build it (the openspec-apply-change skill)
- Work through tasks.md in order and check each task off when its check passes.
- Tests: one test per scenario, named exactly like the scenario, in tests/flows/<flow id>.spec.*. A business rule's tests
  carry its id (POL-...) in their names, and the code that enforces it carries a `policy: POL-...` comment.
- A new screen or state goes into product/screens.yaml; a new step into product/flows.yaml.
- In the yellow zone, a new feature ships behind a switch that starts off.
- Red-zone files: the guard asks the owner. A builder (KIT_ROLE=builder) uses the request skill instead.

## 4. Check it
- `node tools/kit/verify.mjs` must pass. Quote what it printed. A test step with 0 tests is a failure.
- Start the app on this workspace's port (`.kit-workspace.json`, "ports") and give the person the address to look at.
  Describe what they should see on each screen state.

## 5. Finish the change
- When every task is checked: `git fetch origin && git rebase origin/main`, then `openspec archive <id> -y` and
  `openspec validate --all --strict`. The archive goes into the same pull request.
- Call the reviewer subagent with the output of `git diff origin/main...HEAD`. Fix every blocking finding, then run verify again.
- Commit with a message that says what changed for the people who use the product.

## 6. Hand over
Tell the person: "Type /ship in a terminal to open the pull request." The gate runs the same checks and, for yellow and red
changes, an AI review; red changes also need the owner's approval. A person merges. After the merge: the deploy-check skill,
then finish the workspace (exit the session and remove the worktree, or `node tools/kit/ws.mjs finish <name>`).
