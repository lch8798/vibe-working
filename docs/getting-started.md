# Getting started

From "Use this template" to a live page behind a protected main, in about an hour. You need no programming experience,
but you need to be the person who decides: Claude asks you at each step that matters.

## What you need

| | Why | Check |
| --- | --- | --- |
| A GitHub account | The repository, the gate, the rules | |
| [Claude Code](https://code.claude.com/docs/en/setup) 2.1.341 or newer | The agent, the hooks, `/ship` | `claude --version` |
| Node.js 22.20 or newer | The kit's tools | `node --version` (or `mise use -g node@lts`) |
| git 2.38 or newer | Workspaces | `git --version` |
| [GitHub CLI](https://cli.github.com) | `/ship`, ops, deploy checks | `gh --version` |
| A host account (Vercel by default) | Production | [docs/deploy.md](deploy.md) |

On a new Mac, `bash machine/mac/setup.sh` installs all of these ([docs/machines.md](machines.md)).

## 1. Create your repository

On this repository's page, click **Use this template**, then **Create a new repository**.

- **Public** repositories get every protection on GitHub Free (rulesets, required reviews from code owners,
  production secrets limited to main, secret scanning). Everybody on the internet can read them.
- **Private** repositories are the ones for a company's work: offers, budgets, plans, minutes. They need GitHub Pro (or Team) for
  those protections. On GitHub Free the gate still runs and reports,
  but nothing on the server stops a merge. [docs/limits.md](limits.md) has the details.

```bash
git clone https://github.com/<you>/<your-repo>.git
cd <your-repo>
```

## 2. Let Claude set it up

```bash
claude
```

Then type `/kickoff`. It walks you through:

1. checking your machine (`node tools/kit/doctor.mjs`),
2. who approves: your GitHub login, and a bot account for the agent or solo mode ([docs/github-setup.md](github-setup.md)),
3. picking a stack ([docs/stack.md](stack.md)) and creating the app with a health endpoint and tests,
4. the first commit, which **you** push, then protecting main with one script you run,
5. connecting a host so main deploys itself ([docs/deploy.md](deploy.md)).

Kickoff ends when `/deploy-check` says **Live**.

<details>
<summary>The same steps without Claude</summary>

```bash
node tools/kit/setup.mjs --owner <your-login> --solo      # or --bot <bot-login>
# create your app, fill in "verify" in tools/kit/kit.config.json and the placeholders in zones.yaml
# no Claude subscription or API key for the gate's AI review? set "aiReview": "off" in tools/kit/kit.config.json now
node tools/kit/zones.mjs codeowners --write
node tools/kit/verify.mjs --install && node tools/kit/verify.mjs --all
git add -A && git commit -m "Start" && git push -u origin main
claude setup-token        # then paste the token into the next command (skip both if AI review is off)
GH_CONFIG_DIR=~/.config/gh-owner gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo <you>/<your-repo>
GH_CONFIG_DIR=~/.config/gh-owner bash tools/kit/github/apply.sh <you>/<your-repo> --solo
```
</details>

## 3. Plan, build, ship

| You type | What happens |
| --- | --- |
| `/plan-product` | An interview, no code: who it is for, what "done" means, two or three paths. You pick. It writes `product/brief.md`, the flows and their specs |
| `/build <flow>` | In its own workspace: the spec, the code, tests named after each scenario, the checks, a review by a second agent |
| `/ship` | Commits, pushes and opens the pull request, then watches it: fixes failing checks and review comments. **You merge** |
| `/deploy-check` | Reads, without changing anything, whether main's latest commit is live |
| `/status` | Where things stand: projects, workspaces, pull requests, changes, production |
| What you need, in your own words | Everything that is not code: a launch post, a proposal, a reply to a customer, a report, a job ad. [work/README.md](../work/README.md) |

[docs/workflow.md](workflow.md) shows the whole loop, including what happens when a change touches the red zone.

## If something goes wrong

- `node tools/kit/doctor.mjs` checks the machine and the repository and says what to do for each gap.
- The guard stopped a command: it says why and what to do instead. It is meant to. [docs/zones.md](zones.md)
- The gate failed: open the pull request's **Checks** tab. `/ship` fixes check failures by itself while it watches.
