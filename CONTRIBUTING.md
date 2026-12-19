# Contributing

Thanks for helping. Issues first for anything larger than a fix, so we can agree on the shape before you build it.

## Setup

```bash
npm ci --prefix tools/kit --ignore-scripts
node --test tools/kit/test/ machine/test/      # the kit's tests
node tools/kit/verify.mjs --all                 # specs, trace and CODEOWNERS checks
```

Shell scripts are checked with `shellcheck` in CI (`kit.yml`).

## What a good change looks like

- **A test for every behavior.** A new guard pattern comes with cases that must be denied, asked or allowed in
  `tools/kit/test/guard.test.mjs`, including everyday commands it must not catch.
- **Plain words.** Messages people read say what happened and what to do instead, without jargon. Docs are in English;
  `README.ko.md` follows `README.md`.
- **No new dependencies** in `tools/kit` without a strong reason. It has one (`yaml`) and pins OpenSpec for specs.
- **Pinned actions.** Workflow actions are pinned to a commit SHA with the version in a comment.
- **Nothing personal or secret.** No tokens, internal hostnames, emails or real customer data in code, tests or docs.

## Pull requests from forks

Forks get no repository secrets, so the gate's AI review fails on yellow and red pull requests from forks. A maintainer
reviews those by hand; the other checks still run.

## Code of conduct

Be kind and assume good faith: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
