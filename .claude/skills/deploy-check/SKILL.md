---
name: deploy-check
description: Checks, read-only, whether the commit merged to main is actually live in production. Use for "is it deployed?", "check production", and after a merge.
---
<!-- The verdict table and "never take a merge or an HTTP 200 as success" follow gstack's land-and-deploy (MIT, Copyright (c) 2026 Garry Tan), rewritten for this kit. -->
Read only. Rollbacks and switches go through the ops skill.

1. The expected commit: `git fetch origin main && git rev-parse origin/main` (or the merge commit of the pull request the person named).
2. The host's deployment record: `gh api "repos/{owner}/{repo}/deployments?sha=<commit>" --jq '.[0].id'`, then
   `gh api "repos/{owner}/{repo}/deployments/<id>/statuses" --jq '.[0].state'`. Hosts with a GitHub integration (Vercel, Netlify, Render and others) leave these records. With none, the verdict is "deploy not confirmed".
3. What is live: `curl -fsS "$HEALTH_URL"` (the repository variable HEALTH_URL, e.g. https://example.com/api/health) must report the same `commit`. If it differs, look again up to three times, a few minutes apart.
4. If the project has uptime checks or error tracking with a read-only connection, read the latest result and the count of new errors.
5. Give one verdict and its evidence:

| Verdict | When |
| --- | --- |
| Merged only | On main, but no deployment record yet |
| Deploy not confirmed | No deployment record, or the health endpoint could not be read |
| Live | The deployment succeeded and the health endpoint reports the same commit |
| Degraded | Live, but errors or failed checks crossed the line twice in a row: suggest the rollback action of the ops skill |
| Rolled back | After a rollback, the health endpoint reports the previous commit |
