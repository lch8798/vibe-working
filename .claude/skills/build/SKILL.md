---
name: build
description: Builds one flow or change end to end in its own workspace: spec, code, tests, checks, review, ready for /ship. Use for "build the signup flow", "add X", "fix Y".
argument-hint: "[flow id or what to build]"
---
One flow = one OpenSpec change = one workspace = one pull request. Explain progress in plain words: what changes for the
people who use the product, and what to click to see it.

## 1. A workspace
A session in the browser is a workspace already: go on with 2. If you are in the main checkout, create a workspace first with the worktree tool (EnterWorktree), named after the change id
(lowercase letters, digits and -). The WorktreeCreate hook runs tools/kit/ws.mjs: it checks the disk and the number of open
workspaces, gives the workspace a port and copies local settings. If it refuses, show its message and
`node tools/kit/ws.mjs list`, and ask which workspace can be finished.

## 2. The change
- If openspec/changes/<id>/ exists (from /plan-product), read it. If not, use the openspec-propose skill to write the
  proposal, the spec deltas, the design and the tasks.
- It changes a business rule: `node tools/kit/work.mjs uses POL-...` says how the rule came to be and which texts rely on it. A
  reason from back then that still holds goes into the proposal, and the person hears it before they decide.
- Show the person, in at most ten lines, what will change, what will not, and which zones it touches
  (`node tools/kit/zones.mjs explain <files>`). Wait for an OK when it touches red, or when the scope is not what they asked.

## 3. Build it (the openspec-apply-change skill)
- Work through tasks.md in order and check each task off when its check passes.
- Tests: one test per scenario, named exactly like the scenario, in tests/flows/<flow id>.spec.*. A business rule's tests
  carry its id (POL-...) in their names, and the code that enforces it carries a `policy: POL-...` comment.
- A new screen or state goes into product/screens.yaml; a new step into product/flows.yaml.
- In the yellow zone, a new feature ships behind a switch that starts off, also when it opens on a day: a person turns it on. Only a
  rule's new value is merged on the day itself.
- Red-zone files: the guard asks the owner. A builder (KIT_ROLE=builder) uses the request skill instead.

## 4. Check it
- `node tools/kit/verify.mjs` must pass. Quote what it printed. A test step with 0 tests is a failure.
- Start the app on this workspace's port (`.kit-workspace.json`, "ports") and give the person the address to look at.
  Describe what they should see on each screen state.

## 5. Finish the change
- When every task is checked: `git fetch origin && git rebase origin/main`, then `openspec archive <id> -y` and
  `openspec validate --all --strict`. The archive goes into the same pull request.
- `node tools/kit/work.mjs check` now names every help page, ad, offer or notice that relied on a rule you changed. Read each
  against the new rule and fix it. Show the person the new sentences, and the texts that are right as they are, then
  `node tools/kit/work.mjs confirm <file>` when whoever decides about that text agrees. Tell them which of these are already out
  and need the new version in the live place too.
- Call the reviewer subagent with the output of `git diff origin/main...HEAD`. Fix every blocking finding, then run verify again.
- Commit with a message that says what changed for the people who use the product.

## 6. Hand over
If customers will notice the change, ask whether they should hear about it (the work skill: help page, announcement).
Tell the person: "Type /ship in a terminal to open the pull request" (in the browser: push, and they press **Create PR**). The gate runs the same checks and, for yellow and red
changes, an AI review; red changes also need the owner's approval. A person merges. After the merge: the deploy-check skill,
then finish the workspace (exit the session and remove the worktree, or `node tools/kit/ws.mjs finish <name>`).
