import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync, rmSync } from 'node:fs';
import { KIT, sandbox, repo, git, sh, write } from './helpers.mjs';

const VERIFY = join(KIT, 'verify.mjs');
let box, root;
before(() => {
  box = sandbox();
  root = repo(box, 'app', { 'src/app.ts': 'export {};\n', 'docs/a.md': 'a\n' });
});
after(() => box.cleanup());

function verify(steps, args = ['--all']) {
  const cfg = join(box.dir, 'kit.config.json');   // outside the repository, so it is not a changed file
  writeFileSync(cfg, JSON.stringify({ verify: { extra: [], ...steps } }));
  return sh(root, box.env, process.execPath, [VERIFY, '--config', cfg, ...args]);
}
const ok = { typecheck: 'true', testsAll: 'echo "tests 3"', testsForChanged: 'echo "tests 1" {files}', testsRan: 'tests (\\d+)', lintAll: 'true', lint: 'true' };

test('passes when every step passes and tests actually ran', () => {
  const r = verify(ok);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /tests: 3 tests passed/);
  assert.match(r.stdout, /verify --all passed/);
});

test('a test step that ran 0 tests, or an unknown number, fails', () => {
  assert.match(verify({ ...ok, testsAll: 'echo "tests 0"' }).stderr, /0 tests ran/);
  assert.match(verify({ ...ok, testsRan: false }).stderr, /number of tests that ran is unknown/);
});

test('testsRan without a group counts one test per matching line', () => {
  const r = verify({ ...ok, testsAll: "printf '%s\\n' '--- PASS: TestA' '--- PASS: TestB'", testsRan: '^--- PASS: ' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /tests: 2 tests passed/);
  assert.match(verify({ ...ok, testsAll: 'echo nothing', testsRan: '^--- PASS: ' }).stderr, /0 tests ran/);
});

test('an unfilled placeholder fails; false is reported as off', () => {
  const r = verify({ ...ok, typecheck: '<your typecheck command>' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /typecheck: the command in kit.config.json is not filled in/);
  const off = verify({ ...ok, lintAll: false });
  assert.equal(off.status, 0, off.stderr);
  assert.match(off.stdout, /lint: off/);
  assert.match(off.stdout, /verify --all passed\. Nobody checked: lint\n/);   // "passed" alone sounds like more
});

test('a failing step fails with its output', () => {
  const r = verify({ ...ok, lintAll: 'echo "src/app.ts: missing semicolon"; exit 1' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /lint failed[\s\S]*missing semicolon/);
});

test('changed mode: docs-only changes skip the app checks; code changes run them with the files', () => {
  git(root, box.env, 'checkout', '-q', '-b', 'work');
  // Whoever writes a text may be in a browser session where the app was never installed.
  write(root, { 'docs/a.md': 'changed\n', 'work/facts/claims.yaml': 'claims: []\n', 'work/design/top-up/screens.html': '<p>\n', 'openspec/changes/x/.openspec.yaml': 'schema: x\n' });
  const docs = verify({ ...ok, typecheck: 'exit 1' }, ['--base', 'main']);
  assert.equal(docs.status, 0, docs.stderr);
  write(root, { 'src/new page.ts': 'export {};\n' });
  assert.equal(verify({ ...ok, typecheck: 'exit 1' }, ['--base', 'main']).status, 1);
  const r = verify({ ...ok, testsForChanged: 'echo "tests 1" {files}' }, ['--base', 'main']);
  assert.equal(r.status, 0, r.stderr);
  git(root, box.env, 'checkout', '-q', '-f', 'main');
});

test('changed mode: deleting a code file runs the checks; {files} gets only files that still exist', () => {
  rmSync(join(root, 'src/new page.ts'), { force: true });   // left untracked by the test before
  git(root, box.env, 'checkout', '-q', '-b', 'remove');
  git(root, box.env, 'rm', '-q', 'src/app.ts');
  assert.equal(verify({ ...ok, typecheck: 'exit 1' }, ['--base', 'main']).status, 1);
  const r = verify({ ...ok, lint: 'echo linting {files}' }, ['--base', 'main']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /lint: no changed files left to check/);
  write(root, { 'src/other.ts': 'export {};\n' });
  const some = verify({ ...ok, lint: 'for f in {files}; do test -e "$f" || exit 1; done' }, ['--base', 'main']);
  assert.equal(some.status, 0, some.stderr);
  rmSync(join(root, 'src/other.ts'));
  git(root, box.env, 'commit', '-q', '-m', 'remove');
  assert.equal(verify({ ...ok, typecheck: 'exit 1' }, ['--base', 'main']).status, 1);   // committed deletions too
  git(root, box.env, 'checkout', '-q', '-f', 'main');
});

test('--extra-only runs only the checks that read the project; --no-extra only the ones that run it', () => {
  const steps = { ...ok, typecheck: 'echo typecheck-ran', extra: ['echo extra-ran'] };
  const only = verify(steps, ['--all', '--extra-only']);
  assert.equal(only.status, 0, only.stderr);
  assert.match(only.stdout, /extra-ran|check: echo extra-ran: passed/);
  assert.doesNotMatch(only.stdout, /typecheck: passed/);
  const none = verify(steps, ['--all', '--no-extra']);
  assert.match(none.stdout, /typecheck: passed/);
  assert.doesNotMatch(none.stdout, /check: echo extra-ran/);
});

test('extra checks run with KIT_DIR pointing at the running kit', () => {
  const r = verify({ ...ok, extra: ['test "$KIT_DIR" = "' + KIT + '"'] });
  assert.equal(r.status, 0, r.stderr);
});

test('--install runs only the install command', () => {
  const r = verify({ install: 'echo installing', typecheck: 'exit 1' }, ['--install']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /install done/);
});
