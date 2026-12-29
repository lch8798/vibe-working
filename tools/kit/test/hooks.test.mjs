import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, writeFileSync, mkdirSync, cpSync, symlinkSync, rmSync } from 'node:fs';
import { KIT, ROOT, sandbox, repo, git, sh } from './helpers.mjs';

let box, root;
before(() => {
  box = sandbox();
  root = repo(box, 'app', {});
  for (const f of ['tools/kit/lib.mjs', 'tools/kit/verify.mjs']) {
    mkdirSync(join(root, f, '..'), { recursive: true });
    cpSync(join(ROOT, f), join(root, f));
  }
  writeFileSync(join(root, 'tools/kit/kit.config.json'), JSON.stringify({
    owner: 'alice', verify: { typecheck: false, testsForChanged: false, testsAll: false, lint: false, lintAll: false, extra: ['test ! -e broken', 'test -z "$KIT_FAIL"'] },
  }));
  symlinkSync(join(KIT, 'node_modules'), join(root, 'tools/kit/node_modules'));
  writeFileSync(join(root, '.gitignore'), 'tools/kit/node_modules\n');
  git(root, box.env, 'add', '-A');
  git(root, box.env, 'commit', '-q', '-m', 'kit');
  git(root, box.env, 'push', '-q');
});
after(() => box.cleanup());

const hook = (name, input, env = {}) =>
  sh(root, { ...box.env, CLAUDE_PROJECT_DIR: root, ...env }, process.execPath, [join(ROOT, '.claude/hooks', name)], JSON.stringify(input));

test('SessionStart: rules as context, the kit on PATH, and a warning on the main checkout', () => {
  const envFile = join(box.dir, 'claude-env');
  writeFileSync(envFile, '');
  const r = hook('session-start.mjs', { cwd: root, hook_event_name: 'SessionStart' }, { CLAUDE_ENV_FILE: envFile });
  assert.equal(r.status, 0, r.stderr);
  const ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(ctx, /Role: owner/);
  assert.match(ctx, /main checkout on main: do not change files here/);
  assert.ok(ctx.length < 10_000);
  assert.match(readFileSync(envFile, 'utf8'), new RegExp(`export PATH='${join(root, 'tools/kit/node_modules/.bin')}':"\\$PATH"`));
  const builder = JSON.parse(hook('session-start.mjs', { cwd: root }, { KIT_ROLE: 'builder' }).stdout).hookSpecificOutput.additionalContext;
  assert.match(builder, /Role: builder/);
});

test('SessionStart: "ask first" is lifted only for a person who chose it, and never for a builder', () => {
  const says = (env) => JSON.parse(hook('session-start.mjs', { cwd: root }, env).stdout).hookSpecificOutput.additionalContext;
  const chose = /chose not to be asked before red edits while bypass permissions mode is on/;
  assert.doesNotMatch(says({}), chose);
  assert.match(says({ KIT_BYPASS: 'quiet', KIT_ROLE: 'owner' }), chose);
  assert.match(says({ KIT_BYPASS: 'quiet', KIT_ROLE: 'owner' }), /Red: stop and ask first/);
  for (const role of [{}, { KIT_ROLE: 'builder' }]) assert.doesNotMatch(says({ KIT_BYPASS: 'quiet', ...role }), chose);
});

test('Stop: nothing changed, nothing runs; a failure blocks once, then only tells', () => {
  assert.equal(hook('stop-verify.mjs', { cwd: root }).stdout, '');
  writeFileSync(join(root, 'notes.md'), 'x\n');
  assert.equal(hook('stop-verify.mjs', { cwd: root }).stdout, '', 'checks pass');
  writeFileSync(join(root, 'broken'), 'x\n');
  const first = JSON.parse(hook('stop-verify.mjs', { cwd: root }).stdout);
  assert.equal(first.decision, 'block');
  assert.match(first.reason, /Verification failed[\s\S]*test ! -e broken/);
  const again = JSON.parse(hook('stop-verify.mjs', { cwd: root, stop_hook_active: true }).stdout);
  assert.equal(again.decision, undefined);
  assert.match(again.systemMessage, /still fails/);
  rmSync(join(root, 'broken'));
  rmSync(join(root, 'notes.md'));
});

test('Stop: committed work that is not on origin/main is checked too, and a state that passed is not run again', () => {
  writeFileSync(join(root, 'broken'), 'x\n');
  git(root, box.env, 'add', 'broken');
  git(root, box.env, 'commit', '-q', '-m', 'work');
  assert.equal(JSON.parse(hook('stop-verify.mjs', { cwd: root }).stdout).decision, 'block');
  git(root, box.env, 'rm', '-q', 'broken');
  git(root, box.env, 'commit', '-q', '-m', 'fix');
  assert.equal(hook('stop-verify.mjs', { cwd: root }).stdout, '');
  // That state passed and was recorded: stopping again without changes does not run the checks (KIT_FAIL would fail them).
  assert.equal(hook('stop-verify.mjs', { cwd: root }, { KIT_FAIL: '1' }).stdout, '');
  writeFileSync(join(root, 'notes.md'), 'x\n');
  assert.equal(JSON.parse(hook('stop-verify.mjs', { cwd: root }, { KIT_FAIL: '1' }).stdout).decision, 'block');
  rmSync(join(root, 'notes.md'));
});
