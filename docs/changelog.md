# Changelog

What changed in the kit, newest first. A repository made from this template keeps the copy it started with and gets
no later changes by itself: compare this page with
[the template's own](https://github.com/lch8798/vibe-working/blob/main/docs/changelog.md) and bring over the changes
you want. Each entry names the files it touched.

## 2026-12-28: every area works here, not only development

The kit covered one job: building the product. Now planning, design, QA, operations, marketing, content, business, sales,
support, data, finance, legal and people work in the same repository, on the same facts, also people who do not code.

- **`work/`** has a playbook for each area, the facts everyone shares (company, customers, voice, claims, metrics, look) and projects
  that cross areas. Start with [work/README.md](../work/README.md). The `/work` skill takes a request in plain words, writes the piece,
  has it read by fresh eyes and shows it. A person decides, and a person sends.
- **Every skill knows about it**: `/build` names the texts a changed rule makes wrong, `/status` shows the board, `/plan-product` writes
  down who the customers are, and `/kickoff` asks who decides in which area and puts the playbooks into the language you work in.

To bring it over: copy `work/` and the files below.

Files: `work/`, `.claude/skills/` (`work` is new; `build`, `kickoff`, `plan-product`, `status`), `AGENTS.md`, `CLAUDE.md`, `README.md`,
`README.ko.md`, `examples/credit-topup/`, `tools/kit/test/work.test.mjs`, `.github/workflows/kit.yml`, and in `docs/`: `how-it-works.md`,
`workflow.md`, `getting-started.md`, `limits.md`.

## 2026-12-28: texts are checked like code

A help page, an ad or an offer could promise last year's price, and nobody noticed. `verify` and the gate now check the texts in
`work/` against the facts they rely on.

- **Texts follow the facts** (`tools/kit/work.mjs`). A piece names the rules and claims it relies on. When one changes, `verify` names
  every help page, ad and offer that still says the old thing, also those that are out. It also stops a price nobody backs, a text
  that changed after its yes, and personal data that does not belong in a repository. `node tools/kit/work.mjs uses POL-...` tells
  how a rule came to be.
- **`node tools/kit/work.mjs board`** shows what is next and what is late, for everyone or for `@name`. Requests between areas
  ([requests](requests/README.md)) are on it too, with the approvals they need and the day they are due, and `/request` writes them to any
  area, not only to a red file's owner.
- **A file to send**: `node tools/kit/show.mjs` turns a page into a PDF, a picture of an exact size, or pictures as on a phone and on a
  computer with every state side by side. It also measures what the eye misses: too wide, too faint, too small to press.
- **One person's leftover stops nobody else.** What main has wrong already is a note in `work.mjs check`, and stands on the board of
  whoever decides about that text. And a change to texts, facts or designs no longer starts the app's own checks.
- `verify` ends with what nobody checked ("Nobody checked: typecheck, tests, lint"), so a pass says how much it covers.

To bring it over: copy the files below, add `node "$KIT_DIR/work.mjs" check` to `extra` in `tools/kit/kit.config.json`, and add the
lines about `work/` to `zones.yaml`. Requests you already have need the new header.

Files: `tools/kit/`: `work.mjs` and `show.mjs` (new), `verify.mjs`, their tests, `review-prompt.md`; `work/facts/` (new), `zones.yaml`,
`.claude/agents/reviewer.md`, `.claude/skills/request/`, and in `docs/`: `requests/README.md`, `how-it-works.md`, `zones.md`.

## 2026-12-28: the guard reads a command as the shell does

The guard looked for forbidden words in the text of a command. So it stopped a search for `terraform apply` or a page about force
pushes, and missed a command that was written in a less usual way. Now it takes the command apart first
(`.claude/hooks/shell.mjs`) and judges the words of each command in it, in the folder that one runs in:

- Quotes, redirections, `$(...)`, subshells, heredocs, `sh -c`, functions, the folder after a `cd`, and the variables the
  command sets itself, as bash and zsh read them, short forms such as `if [[ ... ]] { ... }` too. What stands behind a comment, a
  quote or `(...)` is judged like the rest, and so is a text that a shell gets from a pipe, from git (`git submodule foreach`) or
  from a file the same command writes. It asks about a command it cannot read to the end.
- `CMD="terraform apply" make run` is denied, because `make` may run it. `MSG="how terraform apply works" make run` is not: such a
  text counts as a command from its first word on.
- Where a `cd` may fail, or stands in a branch that may not run, what follows is judged in both folders. `$DIR/../dist` is
  nobody knows where, so deleting it asks.
- A variable, an array or a function's `$1` stands for every value the command gives to it: `c="terraform plan"` in one branch
  and `c="terraform apply"` in the other is denied at `$c`.
- What a command downloads and then runs is denied, also when it goes through a file or a variable first. A program written in the
  command (`python3 -c`, `node -e`, a heredoc) is judged by the commands it runs and by the files it names: `open('.env')` is
  denied like `cat .env`, and `shutil.rmtree('renders')` asks like `rm -rf renders`.
- A push that names no branch is judged by the last `git switch` or `git checkout` in front of it.
- A pattern is judged by the files that fit it, so `rm -f docs/*.tmp` asks nothing. Nor does deleting a file the same command
  made, or `git reset --hard` in a clone in a scratch folder.
- Some 600 commands people use every day have to pass without a question (`tools/kit/test/everyday.txt`). Add the ones
  you miss. Another test runs random commands through the bash and zsh of the machine, and fails if they run a command or
  write a file the guard did not list.

The gate no longer has the two steps that did the AI review before `tools/kit/review.mjs`: bring over the change below this one
first, and merge it.

Files: `guard.mjs` and `shell.mjs` (new) in `.claude/hooks/`, their tests, `everyday.txt` and `review.test.mjs` in
`tools/kit/test/`, `.github/workflows/gate.yml`, and in `docs/`: `how-it-works.md`, `limits.md` and ADR 0002.

## 2026-12-28: the AI review reads everything, checks its findings, and the owner has the last word

One reader got the whole pull request. It did not read a big one to the end, and could block it for something that was not
true, without anybody being able to overrule it. Now, in `tools/kit/review.mjs`:

- A big change is cut into parts, each for a reader of its own, so that every line gets read. A part ends with a code that
  its reader has to give back. More than five parts is too big: the gate says so before it costs anything.
- Each finding has a number. It blocks unless a second reader, who did not write it, shows the line that proves it wrong.
- The owner can accept the findings on one commit with a comment ([github-setup.md](github-setup.md#when-the-ai-review-is-wrong)).
  This also lets through a pull request from a fork, or one without a secret, that they read themselves.
- The readers see the pull request's `.claude/` and `CLAUDE.md` too, as text. They were deleted before, so the review
  guessed about them.
- A lock file is not read line by line. The comment tells which places it loads from, and `npm-shrinkwrap.json`, `Pipfile`,
  `composer.json` and their lock files are red now, like those of the other package managers.
- A reader who gives no result is asked once more, and after that the pull request says why.

Files: `tools/kit/review.mjs` and `review-check-prompt.md` (new), `review-prompt.md`, `.github/workflows/gate.yml` and `kit.yml`,
`.claude/hooks/guard.mjs`, `.claude/skills/steward/SKILL.md`, their tests, `zones.yaml`, `README.md`, and in `docs/`: `github-setup.md`
(also what to do when the gate itself is broken), `how-it-works.md`, `limits.md`.

## 2026-12-28: an owner can choose bypass permissions mode

`.claude/settings.json` turned bypass permissions mode off for everyone, and Claude Code lets nobody turn it back on from
their own settings, the owner included. Now the guard keeps it off: in that mode it refuses every prompt and every tool. For
that it runs before every tool, which takes a few hundredths of a second. An owner can choose the mode with `KIT_ROLE` and
`KIT_BYPASS` in their own Claude Code settings, and with it whether the guard still asks about red files
([how-it-works.md](how-it-works.md#on-your-machine), and the reasons in
[ADR 0002](adr/0002-an-owner-may-choose-bypass-permissions-mode.md)). The gate judges a pull request as before.

A builder is refused whatever is set, and so is everyone whose settings do not say that they are the owner. What makes a
computer a builder's is `machine/claude/managed-settings.builder.json`, which also has Claude Code's own lock on the mode, and
nothing had anyone install it. `setup.sh --builder` now stops until it is there, and prints the command that installs it. **Run
it on every builder's computer when you bring this change over.** `machine/claude/` is red.

The guard also got better at noticing, in every mode:

- It asks before a change of what it runs on: the main checkout's hooks and settings, and your own Claude Code settings.
- A file copied or moved into a folder is judged by where it lands (`cp 0001.sql db/`), and `"$HOME"` and `"$PWD"` in a path are
  read as the shell reads them.
- It refuses `rm -rf $DIR/*`, not only `rm -rf "$DIR"/*`: with an empty `DIR` both delete everything there is. It asks about
  `rm -rf "${DIR:?}"/*`, which stops by itself then.
- It refuses a command that chooses bypass permissions mode for a person, and it also runs for people who turned hooks off in
  their own settings.

Files: `.claude/settings.json`, `.claude/hooks/guard.mjs`, `.claude/hooks/session-start.mjs` and their tests, `zones.yaml`,
`.github/CODEOWNERS` (regenerate it), `machine/claude/builder-lock.mjs` and its test, `machine/mac/setup.sh`,
`machine/linux/setup.sh`, `machine/README.md`, `README.md`, and in `docs/`: `how-it-works.md`, `limits.md`, `machines.md`,
`workflow.md`, `zones.md` and `adr/0002-an-owner-may-choose-bypass-permissions-mode.md`.

## 2026-12-20: decide AI review before main is protected

The gate reads `"aiReview"` from main, so with AI review on and no secret, the pull request that turns it off could
never pass once main was protected. Setup now settles AI review first ("AI review first" in
[github-setup.md](github-setup.md)), and `apply.sh` says so before it creates the rulesets. `claude setup-token` runs in
a terminal of your own, so the token never enters a Claude conversation, and secrets are set with the owner's login.

Files: `.claude/skills/kickoff/SKILL.md`, `tools/kit/github/apply.sh`, `.github/workflows/gate.yml` (one message),
`CLAUDE.md`, `docs/github-setup.md`, `docs/getting-started.md`, `docs/operations.md`.

## 2026-12-20: first release

Zones and the guard, verification when the agent stops, the gate with AI review, rulesets, workspaces and disk cleanup,
operations, machine and phone setup, and OpenSpec skills.
