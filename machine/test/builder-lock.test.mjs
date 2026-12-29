import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MACHINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = join(MACHINE, 'claude/managed-settings.builder.json');

function computer(t) {
  const root = mkdtempSync(join(tmpdir(), 'kit-lock-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "Someone's Application Support");   // a space, as on a Mac, and a quote
  const target = join(dir, 'managed-settings.d/50-kit-builder.json');
  const check = () => spawnSync(process.execPath, [join(MACHINE, 'claude/builder-lock.mjs'), dir], { encoding: 'utf8' });
  return { target, check };
}

test('builder lock: when it is missing, the printed command installs it', (t) => {
  const { target, check } = computer(t);
  const before = check();
  assert.equal(before.status, 2, before.stderr);
  assert.equal(existsSync(target), false);   // it changes nothing by itself
  const command = before.stdout.split('\n').find((l) => l.includes('sudo install'));
  const run = spawnSync('bash', ['-c', command.replaceAll('sudo ', '')], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(readFileSync(target, 'utf8'), readFileSync(LOCK, 'utf8'));
  assert.equal(statSync(target).mode & 0o777, 0o644);   // Claude Code starts without a policy file it may not read
  assert.equal(check().status, 0);
});

test('builder lock: a lock from another version of the kit has to be replaced', (t) => {
  const { target, check } = computer(t);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, '{}\n');
  const r = check();
  assert.equal(r.status, 2);
  assert.match(r.stdout, /another version/);
});

test('builder lock: bypass permissions mode is off and the guard denies instead of asking', () => {
  const lock = JSON.parse(readFileSync(LOCK, 'utf8'));
  assert.equal(lock.permissions.disableBypassPermissionsMode, 'disable');
  assert.equal(lock.env.KIT_ROLE, 'builder');
});

test('setup.sh: --builder checks the lock, and a misspelled option stops before anything changes', () => {
  for (const os of ['mac', 'linux']) {
    const file = join(MACHINE, os, 'setup.sh');
    const r = spawnSync('bash', [file, '--bulider'], { encoding: 'utf8' });
    assert.equal(r.status, 1, os);
    assert.equal(r.stdout, '', os);
    assert.match(r.stderr, /--builder/, os);
    assert.match(readFileSync(file, 'utf8'), /--builder\) BUILDER=yes ;;[^]*if \[ -n "\$BUILDER" \]; then\n.*\n {2}node "\$HERE\/claude\/builder-lock\.mjs"\nfi/, os);
  }
});
