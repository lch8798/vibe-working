import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, writeFileSync, rmSync, mkdirSync, cpSync, symlinkSync } from 'node:fs';
import { KIT, ROOT, sandbox, repo, copyZones, git, sh, write } from './helpers.mjs';

const ZONES = join(KIT, 'zones.mjs');
let box, root;
before(() => {
  box = sandbox();
  root = repo(box, 'app', { 'src/app.ts': 'export {};\n', 'tests/flows/signup.spec.ts': "test('signs up', () => {});\n" });
  copyZones(root);
  git(root, box.env, 'add', '-A');
  git(root, box.env, 'commit', '-q', '-m', 'zones');
});
after(() => box.cleanup());

const zones = (args, cwd = root) => sh(cwd, box.env, process.execPath, [ZONES, ...args]);

test('explain: each file gets its color from the darkest matching rule', () => {
  const out = zones(['explain', 'package.json', 'apps/web/package.json', 'src/app.ts', 'docs/a.md', 'AGENTS.md', 'apps/web/CLAUDE.md',
    '.github/workflows/gate.yml', 'openspec/specs/flows/signup/spec.md', 'openspec/specs/policies/billing/spec.md',
    'openspec/specs/policies/search/spec.md', 'product/data.yaml', 'product/brief.md', 'db/migrations/0001.sql'], ROOT).stdout;
  const color = Object.fromEntries(out.trim().split('\n').map((l) => l.match(/^(.+?): (red|yellow|green)\./).slice(1)));
  assert.deepEqual(color, {
    'package.json': 'red', 'apps/web/package.json': 'red', 'src/app.ts': 'yellow', 'docs/a.md': 'green', 'AGENTS.md': 'yellow',
    'apps/web/CLAUDE.md': 'yellow', '.github/workflows/gate.yml': 'red', 'openspec/specs/flows/signup/spec.md': 'green',
    'openspec/specs/policies/billing/spec.md': 'red', 'openspec/specs/policies/search/spec.md': 'yellow',
    'product/data.yaml': 'red', 'product/brief.md': 'green', 'db/migrations/0001.sql': 'red',
  });
});

function colorOf(files, { remove = [] } = {}) {
  git(root, box.env, 'checkout', '-q', '-B', 'change', 'main');
  write(root, files);
  for (const f of remove) rmSync(join(root, f));
  git(root, box.env, 'add', '-A');
  git(root, box.env, 'commit', '-q', '--allow-empty', '-m', 'change');
  const r = zones(['color', '--base', 'main', '--head', 'HEAD']);
  git(root, box.env, 'checkout', '-q', 'main');
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

test('color: the darkest file wins, and content rules and weakening count', () => {
  assert.equal(colorOf({ 'docs/guide.md': 'text\n' }), 'color=green');
  assert.equal(colorOf({ 'docs/guide.md': 'text\n', 'src/page.ts': 'export {};\n' }), 'color=yellow');
  assert.equal(colorOf({ 'docs/guide.md': 'text\n', 'package.json': '{}\n' }), 'color=red');
  assert.equal(colorOf({ 'docs/cleanup.sql': 'ALTER TABLE users DROP COLUMN age;\n' }), 'color=red');
  assert.equal(colorOf({ 'tests/flows/signup.spec.ts': "test.skip('signs up', () => {});\n" }), 'color=yellow');
  assert.equal(colorOf({}, { remove: ['tests/flows/signup.spec.ts'] }), 'color=yellow');
});

test('codeowners: generated from the red rules, placeholders left out, .github last', () => {
  const pending = zones(['codeowners']).stdout;
  assert.match(pending, /Owners are not set yet/);
  assert.match(pending, /^# \/\.github\/ \(owner not set\)$/m);
  writeFileSync(join(root, 'zones.yaml'), readFileSync(join(root, 'zones.yaml'), 'utf8').replaceAll('"@<owner>"', '"@alice"'));
  const text = zones(['codeowners']).stdout;
  assert.doesNotMatch(text, /owner not set|</);
  assert.match(text, /^\/db\/ @alice$/m);
  assert.match(text, /^migrations\/ @alice$/m);
  assert.match(text, /^package\.json @alice$/m);
  assert.match(text, /^\/openspec\/specs\/policies\/billing\/ @alice$/m);
  assert.equal(text.trim().split('\n').at(-1), '/.github/ @alice');
  assert.equal(text.match(/^\/\.github\/ /gm).length, 1);
  assert.equal(zones(['codeowners', '--write']).status, 0);
  assert.equal(zones(['codeowners', '--check', '.github/CODEOWNERS']).status, 0);
  writeFileSync(join(root, '.github/CODEOWNERS'), text.replace('/db/ @alice\n', ''));
  assert.equal(zones(['codeowners', '--check', '.github/CODEOWNERS']).status, 1);
});

// A change on a branch of `dir`, judged by the zones tool in `kit` (main's kit in the gate).
function judge(dir, files, kit = KIT) {
  git(dir, box.env, 'checkout', '-q', '-B', 'change', 'main');
  write(dir, files);
  git(dir, box.env, 'add', '-A');
  git(dir, box.env, 'commit', '-q', '-m', 'change');
  const r = sh(dir, box.env, process.execPath, [join(kit, 'zones.mjs'), 'color', '--base', 'main', '--head', 'HEAD']);
  git(dir, box.env, 'checkout', '-q', 'main');
  return { status: r.status, color: r.stdout.trim(), why: r.stderr };
}

test('color: .gitattributes hides nothing, tests may drop tables, odd file names keep their zone', () => {
  const dir = repo(box, 'attrs', { '.gitattributes': '*.ts -diff\n', 'src/app.ts': 'export {};\n' });
  copyZones(dir);
  git(dir, box.env, 'add', '-A');
  git(dir, box.env, 'commit', '-q', '-m', 'zones');
  assert.equal(judge(dir, { 'src/reset.ts': 'await db.query("DROP TABLE users");\n' }).color, 'color=red');
  assert.equal(judge(dir, { 'tests/db.test.ts': 'await db.query("DROP TABLE users");\n' }).color, 'color=yellow');
  assert.equal(judge(dir, { 'src/my db.test.ts': 'await db.query("DROP TABLE users");\n' }).color, 'color=yellow');
  assert.equal(judge(dir, { 'db/한글.sql': 'select 1;\n' }).color, 'color=red');
  assert.equal(judge(dir, { 'src/a.ts': 'const x = 1; // gitleaks:allow\n' }).color, 'color=yellow');
});

test('color: with a bot account, red content outside red paths stops the gate', () => {
  const kit = join(box.dir, 'bot-kit');
  mkdirSync(kit);
  for (const f of ['zones.mjs', 'lib.mjs']) cpSync(join(KIT, f), join(kit, f));
  symlinkSync(join(KIT, 'node_modules'), join(kit, 'node_modules'));
  writeFileSync(join(kit, 'kit.config.json'), JSON.stringify({ owner: 'alice', bot: 'alice-bot' }));
  const dir = repo(box, 'botmode', { 'src/app.ts': 'export {};\n' });
  copyZones(dir);
  git(dir, box.env, 'add', '-A');
  git(dir, box.env, 'commit', '-q', '-m', 'zones');
  const stopped = judge(dir, { 'src/reset.ts': 'await db.query("DROP TABLE users");\n' }, kit);
  assert.equal(stopped.status, 1);
  assert.match(stopped.why, /Red content outside red paths: src\/reset.ts/);
  const migration = judge(dir, { 'db/0002_drop.sql': 'DROP TABLE users;\n', 'src/reset.ts': 'await db.query("DROP TABLE users");\n' }, kit);
  assert.equal(migration.status, 0, migration.why);
  assert.equal(migration.color, 'color=red');
});
