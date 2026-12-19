import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { KIT, sandbox, sh, write } from './helpers.mjs';

const CHECK = join(KIT, 'ops-check.mjs');
let box;
before(() => {
  box = sandbox();
  write(box.dir, {
    'tools/kit/kit.config.json': JSON.stringify({ owner: '@alice', bot: 'alice-bot' }),
    'ops/actions.yaml': [
      '- {id: status, grade: read, run: ops/run/status.sh}',
      '- {id: restart, grade: safe, run: ops/run/restart.sh}',
      '- {id: rotate, grade: risky, run: ops/run/rotate.sh}',
      '- {id: rollback, grade: safe, how: Use the host dashboard.}',
      '- {id: sneaky, grade: read, run: ops/run/../../evil.sh}',
      '- {id: drop-db, grade: forbidden}',
    ].join('\n'),
    'ops/run/status.sh': 'true\n', 'ops/run/restart.sh': 'true\n', 'ops/run/rotate.sh': 'true\n', 'evil.sh': 'true\n',
  });
});
after(() => box.cleanup());

function check(ACTION, ACTOR, TRIGGERING = ACTOR, extra = {}) {
  const out = join(box.dir, 'github_output');
  writeFileSync(out, '');
  const r = sh(box.dir, { ...box.env, ACTION, ACTOR, TRIGGERING, GITHUB_OUTPUT: out, ...extra }, process.execPath, [CHECK]);
  return { ...r, output: readFileSync(out, 'utf8') };
}

test('read and safe actions: the owner or the bot; the script goes to the output', () => {
  const r = check('status', 'alice');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.output, 'script=ops/run/status.sh\n');
  assert.equal(check('restart', 'alice-bot').status, 0);
});

test('risky actions: the owner only, also on a re-run', () => {
  assert.equal(check('rotate', 'alice').status, 0);
  assert.equal(check('rotate', 'alice-bot').status, 1);
  assert.equal(check('rotate', 'alice', 'alice-bot').status, 1);
  assert.equal(check('status', 'alice', 'mallory').status, 1);
});

test('forbidden, unknown, malformed, scriptless and escaping actions do not run', () => {
  assert.match(check('drop-db', 'alice').stderr, /does not run through this workflow/);
  assert.match(check('nope', 'alice').stderr, /Not in ops\/actions.yaml/);
  assert.match(check('status;id', 'alice').stderr, /malformed/);
  assert.match(check('rollback', 'alice').stderr, /no script to run here[\s\S]*host dashboard/);
  assert.equal(check('sneaky', 'alice').status, 1);
  assert.equal(check('status', 'alice').output.includes('evil'), false);
});

test('nothing runs until the owner is set', () => {
  write(box.dir, { 'unset.json': JSON.stringify({ owner: '<owner>', bot: '' }) });
  assert.match(check('status', 'alice', 'alice', { KIT_CONFIG: join(box.dir, 'unset.json') }).stderr, /Set "owner"/);
});
