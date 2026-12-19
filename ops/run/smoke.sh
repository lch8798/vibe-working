#!/usr/bin/env bash
# Read only. Requests each path in SMOKE_PATHS (space separated, default "/") on the production origin
# and expects an answer in the 2xx or 3xx range.
# Needs: HEALTH_URL (repository variable, e.g. https://example.com/api/health). Optional: SMOKE_PATHS.
set -euo pipefail
: "${HEALTH_URL:?Set the repository variable HEALTH_URL, e.g. https://example.com/api/health}"
origin=$(printf '%s' "$HEALTH_URL" | sed -E 's#^(https?://[^/]+).*#\1#')
fails=0
for p in ${SMOKE_PATHS:-/}; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$origin$p" || true)
  case "$code" in
    2*|3*) echo "ok   $code $p" ;;
    *) echo "FAIL ${code:-000} $p"; fails=$((fails + 1)) ;;
  esac
done
[ "$fails" -eq 0 ]
