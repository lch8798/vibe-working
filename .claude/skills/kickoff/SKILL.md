---
name: kickoff
description: First-time setup of a repository made from this template, with the person, from an empty repository to a live "hello" page behind a protected main. Run once, right after creating the repository.
disable-model-invocation: true
---
Kickoff is the one time files change directly on main, before main is protected. Go step by step. Ask one question at a
time, explain each choice in two or three plain lines, and stop where it says **stop**. Never run the commands marked
"the person runs": the guard blocks them for you, on purpose. The person types them with a leading `!` in this session.

## 1. Check the machine
Run `node tools/kit/doctor.mjs`. For each FAIL or warn, tell the person what to install or run (docs/machines.md has the
setup of a new Mac, an always-on host and a phone). Continue when the required checks pass.

## 2. Who approves
Ask:
1. "What is your GitHub login?" (the owner: approves red-zone changes, merges pull requests)
2. "Do you want a separate GitHub account for the agent (recommended), or solo mode?" Explain: with a bot account the agent
   pushes and opens pull requests as the bot, so GitHub can require your approval on its red-zone changes, and its token
   cannot change workflows or settings. Solo mode is simpler but the agent acts as you. docs/github-setup.md has both.
3. "What is the product called?"

Then run `node tools/kit/setup.mjs --owner <login> (--bot <bot login> | --solo) --name "<name>"` and show what it changed.

Then the areas (`node tools/kit/work.mjs areas`): ask who decides in which one, and write their login as `owner` into
`work/<area>/PLAYBOOK.md` (alone: leave it empty). If the team works in another language than English, translate the playbooks and
`work/facts/` now: titles, section names, hints and text. The names of files, areas and kinds stay. New pieces use the section names as headings.
Ask what the company has already (a site, a profile, a price list, a style guide, past offers), and file it as the work skill says in
section 9. That can also wait until the app is there.

## 3. Pick the stack (stop)
Read docs/stack.md. Ask what the product must do that a plain web app cannot (offline, native phone features, heavy
computation, a specific language the person knows). Recommend one stack from docs/stack.md with a one-line reason, and
**stop** until the person picks.

## 4. Create the app
- Use the stack's official generator into a scratch folder (`$TMPDIR/scaffold`), never into this folder: generators refuse
  folders that already have files. Copy its files into the repository root, merge its .gitignore into ours, keep our README.md.
- Add the tools it needs to mise.toml (for example `pnpm = "10"`), then run `mise install` if mise is installed.
- Add a health endpoint: `GET /api/health` answers `{"ok":true,"commit":"<sha>"}`, reading the commit from the host's
  variable (docs/deploy.md lists them), plus one test for it.
- Fill in the "verify" block of tools/kit/kit.config.json for this stack (docs/stack.md has ready lines): install,
  typecheck, testsForChanged, testsAll, testsRan, lint, lintAll. Keep the "extra" checks.
- Replace the `<placeholders>` in zones.yaml with this app's real folders (payments, auth, schema files, check settings,
  UI components, copy). Remove a placeholder line whose area the app does not have. Then
  `node tools/kit/zones.mjs codeowners --write`.
- Rewrite README.md for the product: what it is, who it is for, how to run it locally. Keep one line at the end:
  "Built with the vibe-working kit: see docs/." and one that sends everyone else to work/README.md. The kit's manual stays in docs/. Delete README.ko.md (the kit's Korean
  README), or rewrite it for the product as well if the person wants a Korean one.
- Run `node tools/kit/verify.mjs --install` and `node tools/kit/verify.mjs --all`. Both must pass, with more than 0 tests.

## 5. First commit and protecting main
- Decide on AI review before this commit. The gate reads "aiReview" from main, so once main is protected, the pull
  request that turns it off is judged with AI review on, and without a secret it cannot pass. Ask whether the person
  will add a secret for it: a token from `claude setup-token` (a Claude subscription) or an Anthropic API key. If not,
  set `"aiReview": "off"` in tools/kit/kit.config.json now and say clearly that yellow changes then merge on checks
  alone.
- Commit: `git add -A && git commit -m "Start <product name> from vibe-working"`.
- The person runs: `! git push -u origin main`
- If AI review stays on, the person adds the secret in a terminal of their own, not with `!`: `claude setup-token`
  prints the token, and it must not enter this conversation. Only the owner can add secrets, so with the owner's login:
  `claude setup-token`, then `GH_CONFIG_DIR=~/.config/gh-owner gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo <owner>/<repo>`
  and the same line with `--app dependabot` (or ANTHROPIC_API_KEY for an API key). Without it, every yellow or red pull
  request fails the gate, by design.
- The person runs, signed in with the owner's login (docs/github-setup.md shows how to keep two logins apart):
  `! GH_CONFIG_DIR=~/.config/gh-owner bash tools/kit/github/apply.sh <owner>/<repo> <bot login or --solo>`

## 6. Deploy
Walk the person through docs/deploy.md for the host they pick (Vercel by default): import the repository in the host's
dashboard, set the production branch to main, add the app's environment variables there (the person types the values;
you never see them), and set the repository variable HEALTH_URL. Then run the deploy-check skill. Kickoff is done when
the verdict is "Live".

## 7. Next
Tell the person: "Next, type /plan-product to decide what to build. Everything else, from a launch post to a job ad, starts by
saying what you need (work/README.md has examples). From now on all work happens in workspaces and pull requests." Show `node tools/kit/doctor.mjs` once more.
