# GitHub setup

The locks that matter are on GitHub: an agent on your machine can get past a hook, but not past a ruleset it has no
permission to change. This page sets them up with `tools/kit/github/apply.sh`.

## Bot account or solo mode

| | Bot account (recommended) | Solo mode |
| --- | --- | --- |
| Who pushes and opens pull requests | The bot | You |
| Red changes need your approval on GitHub | Yes: the pull request is the bot's, so your approval counts | No: GitHub never counts an author's own approval, so code owner review is off |
| Can the agent change workflows or settings | No: its token has no `workflow` scope and the bot is not an admin | It has your token |
| Setup | A second GitHub account and a token | Nothing more |

GitHub's terms allow one free machine account in addition to your personal account. Create it with its own email
address, name it so it is obviously a bot (for example `<you>-bot`), and turn on two-factor authentication.

## The bot's token

Signed in as the bot: **Settings > Developer settings > Personal access tokens > Tokens (classic)**, scope **`repo` only**.
Without the `workflow` scope, GitHub refuses any push from it that changes `.github/workflows/`. Set an expiry and a
reminder (`/status` can show it).

On your machine, the bot is the default login, so Claude, `git push` and `/ship` act as the bot:

```bash
gh auth login            # GitHub.com, HTTPS, "Paste an authentication token": the bot's token
gh auth setup-git
```

Your own login lives in a separate folder that Claude never reads (the guard and the deny rules block it):

```bash
GH_CONFIG_DIR=~/.config/gh-owner gh auth login      # you, in a browser
```

## Apply the settings

Run this yourself, in your own terminal (or as `! <command>` in Claude Code):

```bash
GH_CONFIG_DIR=~/.config/gh-owner bash tools/kit/github/apply.sh <owner>/<repo> <bot-login>
# or, without a bot:
GH_CONFIG_DIR=~/.config/gh-owner bash tools/kit/github/apply.sh <owner>/<repo> --solo
```

It is safe to run again. It sets:

1. **Merging**: squash only, branches deleted after merging, auto-merge off.
2. **The bot** as a collaborator with write access (accept the invitation while signed in as the bot).
3. **Actions**: the default token can only read, and Actions cannot approve pull requests.
4. **Secret scanning with push protection** (public repositories).
5. **Rulesets for main**:
   - `main-gate`, no bypass for anyone: changes only through pull requests, the check `gate` must pass (only from
     GitHub Actions), code owners must approve (off in solo mode), stale approvals are dismissed on new pushes,
     squash merges only, no force pushes, no deletion.
   - `main-writers` (bot mode): only admins may update main, and only through a pull request. The bot can push branches,
     never main.
6. **The `production` environment**, open only to main: the place for production secrets that `ops.yml` uses.

Then add the secret for the gate's AI review: `claude setup-token` (needs a Claude subscription) and
`gh secret set CLAUDE_CODE_OAUTH_TOKEN`, or `gh secret set ANTHROPIC_API_KEY` with an API key. Add the same secret under
**Settings > Secrets and variables > Dependabot**, or Dependabot's pull requests cannot pass a yellow gate.
Without a secret, yellow and red pull requests fail on purpose. To run without AI review, set `"aiReview": "off"` in
`tools/kit/kit.config.json` (a red change, so it needs a merged pull request).

## Check that it holds

```bash
git switch -c test/gate && echo "# test" >> zones.yaml && git commit -am "Test the gate" && git push -u origin HEAD
gh pr create --fill          # as the bot; Claude cannot run this one, the guard blocks it
```

- The gate runs, colors it red, runs the AI review.
- **Merge** stays disabled until you approve as code owner (bot mode).
- `git push origin main` from any machine is rejected.

Close the pull request and delete the branch afterwards.

## Private repositories on GitHub Free

Rulesets, code owners and environment branch rules need a public repository, or GitHub Pro, Team or Enterprise for a
private one. On a free private repository, `apply.sh` says so and skips them: the gate still runs and reports on every
pull request, but nothing stops a merge. Either make the repository public, or upgrade the account that owns it.
