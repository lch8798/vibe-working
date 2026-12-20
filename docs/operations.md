# Operations

Everything that touches production, other than merging to main, is an action in `ops/actions.yaml`. Agents run actions
through a workflow; they never call a host's or a cloud's CLI themselves and never hold production credentials.

## Actions and grades

| Grade | Means | Who may start it |
| --- | --- | --- |
| `read` | Looks only | The owner or the bot |
| `safe` | A write that can be undone and leaves a record | The owner or the bot |
| `risky` | Hard to undo | The owner only |
| `forbidden` | No path at all | Nobody (a person does it in the provider's console, deliberately) |

The template comes with `status` and `smoke` (read), `rollback` (safe, by hand until you add a script),
`rotate-secret` (risky), and two forbidden ones: deleting stateful resources and reading secret values.

```bash
gh workflow run ops.yml --ref main -f action=status
gh run watch "$(gh run list --workflow ops.yml -L 1 --json databaseId --jq '.[0].databaseId')" --exit-status
```

`/ops` does this for you and reports a verdict, not "the workflow passed".

## How a run is checked

`.github/workflows/ops.yml` runs only from main, in the `production` environment (which only main can open). Its first
step, `tools/kit/ops-check.mjs`, looks the action up in main's `ops/actions.yaml` and checks both the person who started
the run and the person who re-ran it against the grade, using `owner` and `bot` from `tools/kit/kit.config.json`. Only
then does it run `ops/run/<id>.sh`. All of these files are red.

## Add an action

1. Write `ops/run/<id>.sh`. Read what you need from the environment: `HEALTH_URL`, `SMOKE_PATHS` (repository variables),
   `DEPLOY_TOKEN` (an environment secret of `production`), `GH_TOKEN`, `REPO`, and `ARGS` (the run's input).
2. Add it to `ops/actions.yaml` with a grade, what it `does`, and how to `undo` it.
3. If it needs a new secret, add it to the `production` environment with the owner's login
   (`GH_CONFIG_DIR=~/.config/gh-owner gh secret set <NAME> --env production`), and pass it in `ops.yml`'s run step.
4. All of this is red: a pull request, the owner's approval, then it exists.

## Monitoring

`monitoring/standard-alerts.yaml` lists the alerts every service starts with: down, error rate, slow responses, a broken
key flow, unusual spend on outside services. Set them up in your tools once you have users (an uptime checker on
`/api/health` is the first one), and write what to do in `docs/runbooks/service.md`. An alert without a runbook is noise.

## Secrets

- Production secrets live in the host's dashboard and in the `production` environment on GitHub. Nowhere else.
- Agents handle names, never values: `product/services.yaml` lists which secret each service needs.
- Rotating one is `risky`: the owner sets the new value in both places, then redeploys.
- If a value ever appears in a commit, rotate it first, then clean up. Removing it from history does not un-leak it.
