import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, mkdirSync, cpSync, symlinkSync } from 'node:fs';
import { KIT, ROOT, sandbox, repo, sh } from './helpers.mjs';

let box, n = 0;
before(() => { box = sandbox(); });
after(() => box.cleanup());

// A fresh copy of the template's setup files, sharing this kit's installed packages.
function fresh() {
  const root = repo(box, `t${n++}`, {});
  for (const f of ['zones.yaml', 'product/brief.md', 'tools/kit/kit.config.json', 'tools/kit/lib.mjs', 'tools/kit/zones.mjs', 'tools/kit/setup.mjs']) {
    mkdirSync(join(root, f, '..'), { recursive: true });
    cpSync(join(ROOT, f), join(root, f));
  }
  symlinkSync(join(KIT, 'node_modules'), join(root, 'tools/kit/node_modules'));
  return root;
}
const setup = (root, args) => sh(root, box.env, process.execPath, [join(root, 'tools/kit/setup.mjs'), ...args], '');

test('writes the owner and bot everywhere and regenerates CODEOWNERS', () => {
  const root = fresh();
  const r = setup(root, ['--owner', '@alice', '--bot', 'alice-bot', '--name', 'Acme Credits']);
  assert.equal(r.status, 0, r.stderr);
  const cfg = JSON.parse(readFileSync(join(root, 'tools/kit/kit.config.json'), 'utf8'));
  assert.equal(cfg.owner, 'alice');
  assert.equal(cfg.bot, 'alice-bot');
  assert.doesNotMatch(readFileSync(join(root, 'zones.yaml'), 'utf8'), /@<owner>/);
  const owners = readFileSync(join(root, '.github/CODEOWNERS'), 'utf8');
  assert.equal(owners.trim().split('\n').at(-1), '/.github/ @alice');
  assert.match(readFileSync(join(root, 'product/brief.md'), 'utf8'), /^# Acme Credits\n/);
  assert.match(r.stdout, /apply\.sh .* alice-bot/);
  assert.equal(setup(root, ['--owner', 'alice', '--bot', 'alice-bot']).status, 0, 'safe to run again');
});

test('solo mode leaves the bot empty', () => {
  const root = fresh();
  assert.equal(setup(root, ['--owner', 'alice', '--solo']).status, 0);
  assert.equal(JSON.parse(readFileSync(join(root, 'tools/kit/kit.config.json'), 'utf8')).bot, '');
});

test('refuses logins GitHub would not accept, and a bot that is the owner', () => {
  assert.equal(setup(fresh(), ['--owner', 'not a login', '--solo']).status, 1);
  assert.equal(setup(fresh(), ['--owner', 'alice', '--bot', 'Alice']).status, 1);
});
