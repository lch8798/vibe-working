#!/usr/bin/env bash
# Read only. What runs in production: the deployment of main's latest commit and what the health endpoint says.
# Needs: GH_TOKEN (deployments: read), REPO. Optional: HEALTH_URL (repository variable).
set -euo pipefail
sha=$(git rev-parse HEAD)
echo "main is at $sha"
found=0
while read -r id env_name; do
  [ -n "$id" ] || continue
  found=1
  state=$(gh api "repos/$REPO/deployments/$id/statuses?per_page=1" --jq '.[0].state // "no status"')
  echo "deployment $id ($env_name): $state"
done < <(gh api "repos/$REPO/deployments?sha=$sha&per_page=10" --jq '.[] | "\(.id) \(.environment)"')
[ "$found" -eq 1 ] || echo "deployments: none recorded for $sha (merged, or your host does not report deployments)"

if [ -z "${HEALTH_URL:-}" ]; then
  echo "health: the repository variable HEALTH_URL is not set"
  exit 0
fi
body=$(curl -fsS --max-time 15 "$HEALTH_URL") || { echo "health: no answer from $HEALTH_URL"; exit 1; }
echo "health: $body"
live=$(printf '%s' "$body" | jq -r '.commit // empty' 2>/dev/null || true)
if [ "$live" = "$sha" ]; then echo "verdict: main's latest commit is live"
else echo "verdict: production reports ${live:-no commit}, main is $sha"; fi
