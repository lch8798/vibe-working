#!/usr/bin/env bash
# Makes the GitHub repository's settings match this kit. Run it yourself, in your own terminal, signed in as the
# owner (the bot's token cannot change settings). Safe to run again: rulesets are found by name and updated.
#
#   GH_CONFIG_DIR=~/.config/gh-owner bash tools/kit/github/apply.sh <owner>/<repo> <bot-login>
#   GH_CONFIG_DIR=~/.config/gh-owner bash tools/kit/github/apply.sh <owner>/<repo> --solo    # no bot account yet
#
# Rulesets, code owners and environment branch rules work on public repositories with GitHub Free, and on
# private repositories with GitHub Pro, Team or Enterprise. On a free private repository this script says so
# and skips them: the gate still runs, but nothing on the server enforces it.
set -euo pipefail
usage="usage: apply.sh <owner>/<repo> <bot-login>|--solo"
REPO="${1:?$usage}"
BOT="${2:?$usage}"
HERE="$(cd "$(dirname "$0")" && pwd)"
command -v gh >/dev/null || { echo "Install the GitHub CLI first: https://cli.github.com"; exit 1; }
command -v jq >/dev/null || { echo "Install jq first: https://jqlang.org"; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Sign in first: GH_CONFIG_DIR=~/.config/gh-owner gh auth login"; exit 1; }

me=$(gh api user --jq .login)
if [ "$(gh api "repos/$REPO" --jq .permissions.admin)" != "true" ]; then
  echo "$me is not an admin of $REPO. Sign in as the owner: GH_CONFIG_DIR=~/.config/gh-owner gh auth login"
  exit 1
fi
if [ "$BOT" != "--solo" ] && [ "$me" = "$BOT" ]; then
  echo "You are signed in as the bot ($BOT). Run this with the owner's login."
  exit 1
fi
private=$(gh api "repos/$REPO" --jq .private)
plan=$(gh api user --jq '.plan.name // "unknown"')
gated=false
if [ "$private" = "true" ] && [ "$plan" = "free" ] && [ "$(gh api "repos/$REPO" --jq .owner.type)" = "User" ]; then
  gated=true
fi
# The gate reads "aiReview" from main. With it on and no secret, yellow and red pull requests fail, and once main is
# protected that includes the pull request that would turn it off (docs/github-setup.md, "AI review first").
ai_review=$(jq -r '.aiReview // "required"' "$HERE/../kit.config.json")
has_secret=false
if gh api --paginate "repos/$REPO/actions/secrets" --jq '.secrets[].name' 2>/dev/null \
  | grep -qx -e CLAUDE_CODE_OAUTH_TOKEN -e ANTHROPIC_API_KEY; then
  has_secret=true
fi

echo "1. Merging: squash only, delete merged branches, auto-merge off"
gh api -X PATCH "repos/$REPO" -F allow_squash_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false \
  -F delete_branch_on_merge=true -F allow_auto_merge=false \
  -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=PR_BODY >/dev/null

if [ "$BOT" != "--solo" ]; then
  echo "2. Invite the bot as a collaborator with write access (accept it while signed in as the bot)"
  if gh api "repos/$REPO/collaborators/$BOT" --silent 2>/dev/null; then
    echo "   $BOT is already a collaborator"
  else
    gh api -X PUT "repos/$REPO/collaborators/$BOT" -f permission=push >/dev/null
    echo "   invited $BOT"
  fi
else
  echo "2. Solo mode: no bot account (see docs/github-setup.md for what that leaves open)"
fi

echo "3. Actions: the default token reads only, and Actions cannot approve pull requests"
gh api -X PUT "repos/$REPO/actions/permissions/workflow" -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false

if [ "$private" != "true" ]; then
  echo "4. Secret scanning push protection (free on public repositories)"
  echo '{"security_and_analysis":{"secret_scanning":{"status":"enabled"},"secret_scanning_push_protection":{"status":"enabled"}}}' \
    | gh api -X PATCH "repos/$REPO" --input - >/dev/null 2>&1 || echo "   could not turn it on here; check Settings > Code security"
else
  echo "4. Private repository: GitHub's secret scanning is not available on personal plans; the gate's gitleaks step scans instead"
fi

if [ "$gated" = "true" ]; then
  cat <<'WARN'
5-6. Skipped: this is a private repository on GitHub Free. Rulesets, code owners and environment branch rules
     need a public repository or GitHub Pro. Until then the gate reports, but does not block, and production
     secrets cannot be limited to main. See docs/github-setup.md.
WARN
else
  echo "5. Rulesets for main"
  if [ "$ai_review" != "off" ] && [ "$has_secret" != "true" ]; then
    cat <<'NOTE'
   Note: AI review is on and this repository has no CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY secret. From now on
   yellow and red pull requests fail the gate until you add one, including the pull request that would turn AI review
   off. See "AI review first" in docs/github-setup.md.
NOTE
  fi
  apply_ruleset() {
    local file="$1" name id
    name=$(jq -r .name "$file")
    id=$(gh api "repos/$REPO/rulesets" --jq ".[] | select(.name == \"$name\") | .id") || return 1
    if [ -n "$id" ]; then
      gh api -X PUT "repos/$REPO/rulesets/$id" --input "$file" >/dev/null || return 1
      echo "   updated $name"
    else
      gh api -X POST "repos/$REPO/rulesets" --input "$file" >/dev/null || return 1
      echo "   created $name"
    fi
  }
  ruleset_help="   GitHub refused. Rulesets need a public repository, or GitHub Pro, Team or Enterprise for a private one."
  if [ "$BOT" = "--solo" ]; then
    # You open and merge your own pull requests, and GitHub never lets an author approve their own,
    # so code owner review stays off. The gate is still required.
    solo=$(mktemp)
    jq '(.rules[] | select(.type == "pull_request") | .parameters.require_code_owner_review) = false' "$HERE/ruleset-gate.json" > "$solo"
    apply_ruleset "$solo" || echo "$ruleset_help"
    rm -f "$solo"
  else
    apply_ruleset "$HERE/ruleset-gate.json" || echo "$ruleset_help"
    apply_ruleset "$HERE/ruleset-writers.json" || echo "$ruleset_help"
  fi

  echo "6. The production environment opens only for main"
  if echo '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' \
    | gh api -X PUT "repos/$REPO/environments/production" --input - >/dev/null; then
    if ! gh api "repos/$REPO/environments/production/deployment-branch-policies" --jq '.branch_policies[].name' | grep -qx main; then
      gh api -X POST "repos/$REPO/environments/production/deployment-branch-policies" -f name=main -f type=branch >/dev/null
    fi
  else
    echo "   GitHub refused. Environment branch rules need a public repository, or GitHub Pro, Team or Enterprise."
  fi
fi

echo "7. Now"
gh api "repos/$REPO/rulesets" --jq '.[] | "   ruleset \(.name): \(.enforcement)"' 2>/dev/null || true
echo
echo "Left for you:"
if [ "$BOT" != "--solo" ]; then
  echo "  - Bot mode: sign in to GitHub as the bot and accept the invitation to $REPO."
fi
if [ "$ai_review" = "off" ]; then
  echo "  - AI review is off (\"aiReview\": \"off\" in tools/kit/kit.config.json): yellow changes merge on checks alone."
elif [ "$has_secret" != "true" ]; then
  cat <<NEXT
  - AI review secret, in a terminal of your own (\`claude setup-token\` prints the token; only the owner adds secrets):
      claude setup-token
      GH_CONFIG_DIR=~/.config/gh-owner gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo $REPO
      GH_CONFIG_DIR=~/.config/gh-owner gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo $REPO --app dependabot
    With an API key, name it ANTHROPIC_API_KEY instead.
NEXT
fi
cat <<NEXT
  - Ops: GH_CONFIG_DIR=~/.config/gh-owner gh variable set HEALTH_URL --repo $REPO --body https://<your domain>/api/health
  - Check it with a test pull request (docs/github-setup.md, "Check that it holds").
NEXT
