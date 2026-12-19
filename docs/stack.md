# Choosing a stack

The best stack for building with agents is the one whose mistakes are caught fastest, by a machine, before a person
has to look. Fashion matters less than four questions:

1. **Are mistakes caught by a machine, in seconds?** A type checker, a linter and tests that run in one command.
2. **Is it widely used?** Models write better code in languages and frameworks with lots of public code, and the
   answers they need exist. A very new framework version is a risk until the models have seen it: pin the version and
   point the agent at its docs in `AGENTS.md`.
3. **One language across layers?** One set of checks for the screen and the server halves what can drift.
4. **Who runs it?** Managed hosting and a managed database mean no servers to patch at night.

## Defaults

| You are building | Start with | Why |
| --- | --- | --- |
| A web app or SaaS (most products) | **TypeScript, Next.js, Postgres (Neon or Supabase), Vercel** | One language, strict types, previews per pull request, instant rollback |
| An API or data work, ML, scraping | **Python, FastAPI, uv, Postgres, Render or Railway** | The libraries are in Python; pyright and ruff catch most mistakes |
| A phone app | **TypeScript, Expo (React Native)** | One codebase for iOS and Android, shares types with a TypeScript backend |
| A CLI, a service under heavy load, systems work | **Go** (simple, fast to compile) or **Rust** (when you need its guarantees) | Single binaries; the compiler is the first reviewer |

**Rust from day one?** Its compiler catches whole classes of bugs, which suits agents well, and agents now write it
competently. But compile times slow every check, fewer people can review it, and most products are limited by what they
do, not by speed. Choose Rust when the product itself needs it (an engine, a hot path, a binary others embed), not
because it is in fashion. The same goes for any new language: wait until models and libraries have caught up.

## The verify lines

Paste these into the `verify` block of `tools/kit/kit.config.json` (red: the owner approves). `testsRan` is a regex
whose first group is the number of tests that ran, or, without a group, one that matches once per passing test.
Either way, "0 tests" fails.

**TypeScript with pnpm, Vitest, ESLint**

```json
"install": "pnpm install --frozen-lockfile",
"typecheck": "pnpm exec tsc --noEmit",
"testsForChanged": "pnpm exec vitest run --changed origin/main",
"testsAll": "pnpm exec vitest run",
"testsRan": "Tests\\s+(\\d+) passed",
"lint": "pnpm exec eslint {files}",
"lintAll": "pnpm exec eslint ."
```

Add `pnpm = "10"` to `mise.toml`. Flow tests with Playwright run in `testsAll` or as an `extra` step
(`pnpm exec playwright test`), against a server the config starts.

**Python with uv, pytest, ruff, pyright**

```json
"install": "uv sync --frozen",
"typecheck": "uv run pyright",
"testsForChanged": "uv run pytest -q",
"testsAll": "uv run pytest -q",
"testsRan": "(\\d+) passed",
"lint": "uv run ruff check {files}",
"lintAll": "uv run ruff check ."
```

Add `python = "3.13"` and `uv = "latest"` to `mise.toml`.

**Go**

```json
"install": "go mod download",
"typecheck": "go vet ./...",
"testsForChanged": "go test -count=1 -v ./...",
"testsAll": "go test -count=1 -v ./...",
"testsRan": "^--- PASS: ",
"lint": false,
"lintAll": false
```

Without a group, `testsRan` counts its matches: one per passing test.

**Rust**

```json
"install": "cargo fetch --locked",
"typecheck": "cargo check --all-targets --locked",
"testsForChanged": "cargo test --locked",
"testsAll": "cargo test --locked",
"testsRan": "^test .+ \\.\\.\\. ok$",
"lint": "cargo clippy --all-targets --locked -- -D warnings",
"lintAll": "cargo clippy --all-targets --locked -- -D warnings"
```

Check each line on your project once (`node tools/kit/verify.mjs --all`): test runners change their output now and then,
and the `testsRan` regex has to match yours.
