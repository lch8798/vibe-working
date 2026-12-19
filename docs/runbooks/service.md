# Runbook: <service name>

What to do when an alert from [monitoring/standard-alerts.yaml](../../monitoring/standard-alerts.yaml) fires.
Keep each section short enough to follow at 3 a.m. on a phone.

- Owner: <GitHub login>
- Dashboards: <links>
- Rollback: the ops action `rollback` (code only; the database only moves forward)

## down
- Means: the health endpoint does not answer.
- Look first: `gh workflow run ops.yml --ref main -f action=status`, the host's status page, the last deploy.
- Do: if it started with the last deploy, roll back. Otherwise check the host's and the database provider's status pages.

## error-rate
- Means: more than 2% of requests fail with 5xx, twice in a row.
- Look first: the error tracker's top 5 new errors, the last deploy.
- Do: right after a deploy, roll back. If an outside service fails, turn its feature off with its switch.

## latency
- Means: the slowest 5% of requests take over 1.5 s.
- Look first: slow queries, outside services, traffic.

## key-flow
- Means: the scripted check of a key flow failed twice.
- Look first: run it again by hand; check the outside services it uses.

## spend
- Means: spending on outside services doubled.
- Look first: which feature calls the service; a retry loop; abuse of a free tier.
- Do: turn the feature off with its switch; set a lower cap with the provider.
