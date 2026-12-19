import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { existsSync, readFileSync, writeFileSync, mkdirSync, cpSync, utimesSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ROOT, sandbox, repo, git, sh } from '../../tools/kit/test/helpers.mjs';

const CLEAN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'kit-clean.mjs');
let box, env, main, wsRoot, cfg;

before(() => {
  box = sandbox();
  env = { ...box.env, KIT_WS_OFFLINE: '1' };
  main = repo(box, 'code/app', {
    '.gitignore': 'node_modules/\n.next/\n',
    'tools/kit/ws.config.json': JSON.stringify({
      minFreeGB: 0, portBase: 47300, installKit: false,
      outputs: join(box.dir, 'outputs/<repo>'), archive: join(box.dir, 'archive/<repo>'),
    }),
  });
  for (const f of ['tools/kit/ws.mjs', 'tools/kit/lib.mjs']) cpSync(join(ROOT, f), join(main, f));
  git(main, box.env, 'add', '-A');
  git(main, box.env, 'commit', '-q', '-m', 'kit');
  git(main, box.env, 'push', '-q');
  wsRoot = join(box.dir, 'code/app.worktrees');
  const label = (name, change) => {
    const f = join(wsRoot, name, '.kit-workspace.json');
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), ...change }));
  };
  for (const name of ['old', 'fresh', 'oldwork', 'kept']) {
    const r = sh(main, env, process.execPath, [join(main, 'tools/kit/ws.mjs'), 'new', name]);
    assert.equal(r.status, 0, r.stderr);
    mkdirSync(join(wsRoot, name, 'node_modules/pkg'), { recursive: true });
    writeFileSync(join(wsRoot, name, 'node_modules/pkg/index.js'), '');
  }
  label('old', { expires: '2000-01-01' });
  label('oldwork', { expires: '2000-01-01' });
  label('kept', { expires: '2000-01-01', keep: true });
  writeFileSync(join(wsRoot, 'oldwork/feature.txt'), 'work\n');
  git(join(wsRoot, 'oldwork'), box.env, 'add', '-A');
  git(join(wsRoot, 'oldwork'), box.env, 'commit', '-q', '-m', 'unmerged work');
  mkdirSync(join(main, '.next/cache'), { recursive: true });
  const old = new Date(Date.now() - 10 * 864e5);
  utimesSync(join(main, '.next'), old, old);
  cfg = join(box.dir, 'disk.json');
  writeFileSync(cfg, JSON.stringify({
    roots: [join(box.dir, 'code')], keep: [], minFreeGB: 0, state: join(box.dir, 'state'), reports: join(box.dir, 'reports'), caches: [],
  }));
});
after(() => box.cleanup());

const clean = (...args) => sh(box.dir, env, process.execPath, [CLEAN, '--config', cfg, ...args]);

test('preview: lists what it would do and deletes nothing', () => {
  const r = clean();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\(preview\)/);
  assert.match(r.stdout, new RegExp(`${join(wsRoot, 'old', 'node_modules')}`));
  assert.match(r.stdout, new RegExp(`${join(main, '.next')}`));
  assert.match(r.stdout, /fresh: until \d{4}-\d{2}-\d{2}/);
  assert.match(r.stdout, /kept: labeled keep/);
  assert.ok(existsSync(join(wsRoot, 'old/node_modules')));
  assert.ok(existsSync(join(main, '.next')));
});

test('apply: rebuildable folders go, expired workspaces finish, unmerged work is only reported', () => {
  const r = clean('--apply');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!existsSync(join(wsRoot, 'old')), 'expired and merged: finished');
  assert.ok(!existsSync(join(main, '.next')), 'an idle cache in the main checkout');
  assert.ok(existsSync(join(wsRoot, 'oldwork/feature.txt')), 'unmerged work stays');
  assert.ok(!existsSync(join(wsRoot, 'oldwork/node_modules')), 'its rebuildable folders go');
  assert.match(r.stdout, /## B: for a person to look at[\s\S]*oldwork: This work is not on main yet/);
  assert.ok(existsSync(join(wsRoot, 'fresh/node_modules/pkg/index.js')), 'not expired: untouched');
  assert.ok(existsSync(join(wsRoot, 'kept/node_modules/pkg/index.js')), 'labeled keep: untouched');
  assert.ok(existsSync(join(main, 'tools/kit/ws.mjs')), 'tracked files: untouched');
  const state = JSON.parse(readFileSync(join(box.dir, 'state/disk.json'), 'utf8'));
  assert.equal(state.needsReview, 1);
  assert.ok(existsSync(state.report));
});

test('check: only measures', () => {
  assert.equal(clean('--check').status, 0);
  assert.equal(typeof JSON.parse(readFileSync(join(box.dir, 'state/disk.json'), 'utf8')).freeGB, 'number');
});
