---
name: status
description: Where things stand, read-only: open workspaces, pull requests, OpenSpec changes, the flows of the product and the last deploy. Use for "where are we", "what is open", "what next".
---
Read only. Collect these, then answer in a few lines a non-developer can follow, and end with the one next step you suggest.

1. Workspaces: `node tools/kit/ws.mjs list` (free disk space, each workspace, merged or not, in use or idle).
2. Pull requests: `gh pr list --state open --json number,title,headRefName,isDraft,reviewDecision,statusCheckRollup --limit 20`.
   For each: the gate's result and whether it waits for the owner's approval.
3. Changes in progress: `openspec list` and, for one in detail, `openspec show <id>`.
4. The product: the flows in product/flows.yaml with their status, and the success criteria in product/brief.md.
5. Production: the deploy-check skill's verdict for origin/main, if HEALTH_URL is set.

Say "not checked" for anything you could not read (for example gh is not signed in).
