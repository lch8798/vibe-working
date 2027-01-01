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

## AI review first

The gate's AI review reads yellow and red pull requests. It needs a repository secret: a token from
`claude setup-token` (a Claude subscription) or an Anthropic API key. Add it in a terminal of your own, not with `!` in
Claude Code, because `claude setup-token` prints the token. Only the owner can add secrets to a personal repository, so
use the owner's login:

```bash
claude setup-token        # prints a token: paste it when each of the next two commands asks
GH_CONFIG_DIR=~/.config/gh-owner gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo <owner>/<repo>
GH_CONFIG_DIR=~/.config/gh-owner gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo <owner>/<repo> --app dependabot
```

With an API key, name it `ANTHROPIC_API_KEY` instead. The Dependabot copy matters: Dependabot's pull requests change
dependencies or workflows, which are red. Without a secret, yellow and red pull requests fail on purpose.

No subscription or key? Set `"aiReview": "off"` in `tools/kit/kit.config.json` **before** main is protected; yellow
changes then merge on checks alone. The order matters because the gate reads that setting from main: once main is
protected, the pull request that turns AI review off is judged with it on, and without a secret it cannot pass. If you
are already there, add the secret, or accept that one pull request yourself, as described next.

## When the AI review is wrong

A finding blocks unless a second reader shows that it is wrong, but both can be mistaken, and you have the last word. The
comment that the review leaves on a pull request it stops ends with a line for you. A pull request from a fork gets no
comment: there the line is in the log of the failed check.

```
owner-accepts-findings <the commit, all 40 characters>
```

1. Read the findings, and the lines they point to.
2. If you want the change as it is, write that line as a comment of its own, from your own account. It counts from the
   `owner` in `tools/kit/kit.config.json` and nobody else (before setup, from the account that has the repository).
3. Open the failed check and press **Re-run failed jobs**. The gate notes who accepted the findings, and passes.

It counts for that one commit: after another push, the review reads again. A comment that was edited does not count, because
everyone who can push can edit it. Everything else the gate checks still has to pass, and red changes still need their
approval. The guard keeps agents from writing the line for you.

## When the gate itself is broken

The gate runs with the kit of main, so that nobody can bend the rules for their own pull request. The other side of that: a
mistake in the kit that reached main makes every pull request red, also the one that repairs it. Then you do this by hand:

1. **Settings > Rules > Rulesets > main-gate**: set the enforcement status to **Disabled**.
2. Read the pull request that repairs the gate, and merge that one only.
3. Set `main-gate` back to **Active**, and run the failed checks of the other pull requests again.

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

If AI review is on and the repository has no secret yet, the script says so before it protects main.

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
