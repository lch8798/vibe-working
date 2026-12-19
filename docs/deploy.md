# Deploy

Production follows main: your host watches the repository and deploys every merge. Nobody, and no agent, deploys by hand,
and no machine holds production credentials. Rolling back is a click in the host's dashboard or a revert pull request.

## Pick a host

| Host | Good for | Commit variable at runtime | Notes |
| --- | --- | --- | --- |
| **Vercel** (default) | Next.js and other web frameworks, previews for every pull request | `VERCEL_GIT_COMMIT_SHA` | System environment variables must be exposed to the app (Project Settings > Environment Variables). Reports deployments to GitHub |
| Netlify | Static sites and web frameworks | `COMMIT_REF` is build-time only | Bake it into the build (for example as a public build variable) |
| Render | Long-running servers, workers, cron, Postgres | `RENDER_GIT_COMMIT` | |
| Railway | Servers and databases with little setup | `RAILWAY_GIT_COMMIT_SHA` | Set when the deploy came from GitHub |
| Cloudflare (Workers, Pages) | Edge functions, static sites | `WORKERS_CI_COMMIT_SHA` / `CF_PAGES_COMMIT_SHA` are build-time | Set a runtime variable from the build |

Check the host's current documentation for the variable names; they are listed here as of December 2026.

## Connect it

1. In the host's dashboard, import the GitHub repository. Production branch: **main**. Let it build previews for pull requests.
2. Add the app's environment variables in the host's dashboard. **You** type the values; agents only ever see the names
   (`product/services.yaml` lists them).
3. Give the app a health endpoint. It must answer `GET /api/health` with `{"ok":true,"commit":"<sha>"}`. In Next.js:

   ```ts
   // app/api/health/route.ts (GET handlers run on every request unless you opt into caching)
   export function GET() {
     const commit = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.RENDER_GIT_COMMIT ?? process.env.RAILWAY_GIT_COMMIT_SHA ?? process.env.COMMIT_SHA ?? null;
     return Response.json({ ok: true, commit });
   }
   ```

4. Tell the kit where production is (you run this; the guard keeps agents away from repository variables):

   ```bash
   gh variable set HEALTH_URL --body https://<your-domain>/api/health
   gh variable set SMOKE_PATHS --body "/ /login /pricing"     # optional, for the smoke action
   ```

5. Merge something, then `/deploy-check`. **Live** means the host recorded a successful deployment (when it reports
   deployments to GitHub) and the health endpoint reports main's commit.

## Databases

Use a managed database with backups and, ideally, a branch per pull request (Neon and Supabase both offer this). Schema
files and migrations are red. Change data in steps that can each be undone: add a column, write to both, move the data,
read from the new one, and only then drop the old one, in a later pull request. Code rolls back; data only moves forward.

## Rollback

- **Fastest**: your host's instant rollback (Vercel's Instant Rollback, Netlify's "Publish deploy" on an older deploy,
  Render's Rollback). Then fix forward in a pull request.
- **In git**: a revert pull request (`git revert <merge commit>` in a workspace, then `/ship`). It goes through the gate
  like any change.
- To run your host's rollback from `/ops`, add `ops/run/rollback.sh` with its CLI or API call, and put its token in the
  `production` environment as `DEPLOY_TOKEN` ([docs/operations.md](operations.md)).
