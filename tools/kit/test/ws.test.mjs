import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { KIT, sandbox, repo, git, sh } from './helpers.mjs';

const WS = join(KIT, 'ws.mjs');
let box, main, wsRoot, env;

before(() => {
  box = sandbox();
  env = { ...box.env, KIT_WS_OFFLINE: '1' };
  main = repo(box, 'app', {
    '.gitignore': '.env.local\nnode_modules/\nrenders/\n',
    '.worktreeinclude': '# local settings\n.env.local\n../escape.txt\n',
    'tools/kit/ws.config.json': JSON.stringify({
      maxActive: 4, minFreeGB: 0, portBase: 47100, installKit: false,
      outputs: join(box.dir, 'outputs/<repo>'), archive: join(box.dir, 'archive/<repo>'),
    }),
  });
  writeFileSync(join(main, '.env.local'), 'LOCAL=1\n');
  wsRoot = join(box.dir, 'app.worktrees');
});
after(() => box.cleanup());

const ws = (args, input, cwd = main) => sh(cwd, env, process.execPath, [WS, ...args], input);
const branches = () => git(main, box.env, 'branch', '--format=%(refname:short)').split('\n');

test('new: a labeled worktree next to the repository, with local settings copied', () => {
  const r = ws(['new', 'Pricing Page!', '--purpose', 'pricing']);
  assert.equal(r.status, 0, r.stderr);
  const path = join(wsRoot, 'pricing-page');
  assert.equal(r.stdout.trim(), path);
  const label = JSON.parse(readFileSync(join(path, '.kit-workspace.json'), 'utf8'));
  assert.equal(label.branch, 'ws/pricing-page');
  assert.equal(label.purpose, 'pricing');
  assert.deepEqual(label.ports, [47100]);
  assert.equal(readFileSync(join(path, '.env.local'), 'utf8'), 'LOCAL=1\n');
  assert.match(r.stderr, /Skipped .worktreeinclude entry outside the repository: \.\.\/escape\.txt/);
  assert.equal(git(path, box.env, 'status', '--porcelain'), '', 'the label never shows as a change');
  assert.ok(branches().includes('ws/pricing-page'));
  const again = ws(['new', 'pricing-page']);
  assert.equal(again.status, 0);
  assert.equal(again.stdout.trim(), path);
  const second = ws(['new', 'search']);
  assert.equal(JSON.parse(readFileSync(join(second.stdout.trim(), '.kit-workspace.json'), 'utf8')).ports[0], 47110);
  assert.match(ws(['list']).stdout, /pricing-page[\s\S]*search/);
});

test('new: the branch has no upstream, so git never suggests pushing to main', () => {
  const path = ws(['new', 'no-upstream']).stdout.trim();
  assert.equal(git(path, box.env, 'status', '--porcelain', '--branch'), '## ws/no-upstream');   // an upstream would show as "...origin/main"
  assert.equal(ws(['finish', 'no-upstream']).status, 0);
});

test('finish: a workspace with nothing new is removed with its branch', () => {
  const path = ws(['new', 'empty']).stdout.trim();
  const r = ws(['finish', 'empty']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!existsSync(path));
  assert.ok(!branches().includes('ws/empty'));
});

test('finish: unmerged work stops, and --force archives it before removing', () => {
  const path = ws(['new', 'unmerged']).stdout.trim();
  writeFileSync(join(path, 'feature.txt'), 'new\n');
  git(path, box.env, 'add', '-A');
  git(path, box.env, 'commit', '-q', '-m', 'feature');
  writeFileSync(join(path, 'draft.txt'), 'not committed\n');
  const stop = ws(['finish', 'unmerged']);
  assert.equal(stop.status, 1);
  assert.match(stop.stderr, /not on main yet \(1 commits, uncommitted changes\)/);
  assert.ok(existsSync(path));
  assert.ok(!existsSync(join(box.dir, 'archive/app')), 'nothing is archived until it is removed');
  const r = ws(['finish', 'unmerged', '--force']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!existsSync(path));
  const [arc] = readdirSync(join(box.dir, 'archive/app'));
  const files = readdirSync(join(box.dir, 'archive/app', arc));
  for (const f of ['commits.bundle', 'untracked.tgz', 'untracked.txt', 'label.json']) assert.ok(files.includes(f), f);
  assert.match(r.stderr, /git fetch ".*commits\.bundle" HEAD:restored\/unmerged/);
  git(main, box.env, 'fetch', '-q', join(box.dir, 'archive/app', arc, 'commits.bundle'), 'HEAD:restored/unmerged');
  assert.equal(git(main, box.env, 'show', 'restored/unmerged:feature.txt'), 'new');
});

test('finish: work that reached main as a squash merge counts as merged', () => {
  const path = ws(['new', 'squashed']).stdout.trim();
  writeFileSync(join(path, 'squashed.txt'), 'one\n');
  git(path, box.env, 'add', '-A');
  git(path, box.env, 'commit', '-q', '-m', 'part 1');
  writeFileSync(join(path, 'squashed.txt'), 'one\ntwo\n');
  git(path, box.env, 'commit', '-q', '-am', 'part 2');
  git(main, box.env, 'merge', '-q', '--squash', 'ws/squashed');
  git(main, box.env, 'commit', '-q', '-m', 'Squashed (#1)');
  git(main, box.env, 'push', '-q', 'origin', 'main');
  const r = ws(['finish', 'squashed']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /Archived/);
  assert.ok(!existsSync(path));
});

test('finish: rebuildable folders go, unknown ignored files are moved to the outputs folder', () => {
  const path = ws(['new', 'outputs']).stdout.trim();
  mkdirSync(join(path, 'node_modules/pkg'), { recursive: true });
  mkdirSync(join(path, 'renders'));
  writeFileSync(join(path, 'renders/final.mp4'), 'paid for');
  const r = ws(['finish', 'outputs']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(box.dir, 'outputs/app/outputs/renders/final.mp4'), 'utf8'), 'paid for');
  assert.ok(!existsSync(join(box.dir, 'outputs/app/outputs/node_modules')));
  assert.ok(!existsSync(path));
});

test('finish: a large uncommitted change is archived whole; an archive that fails removes nothing', () => {
  const path = ws(['new', 'large']).stdout.trim();
  writeFileSync(join(path, 'big.txt'), 'x'.repeat(4 << 20) + '\n');   // past the 1 MiB a child's output is held to by default
  git(path, box.env, 'add', 'big.txt');
  git(path, box.env, 'commit', '-q', '-m', 'big');
  git(path, box.env, 'push', '-q', 'origin', 'HEAD:main');
  writeFileSync(join(path, 'big.txt'), 'y'.repeat(4 << 20) + '\n');
  const r = ws(['finish', 'large', '--force']);
  assert.equal(r.status, 0, r.stderr);
  const arcRoot = join(box.dir, 'archive/app');
  const arc = readdirSync(arcRoot).filter((d) => d.startsWith('large-')).map((d) => join(arcRoot, d))[0];
  const patch = readFileSync(join(arc, 'uncommitted.patch'), 'utf8');
  assert.ok(patch.length > 4 << 20, `patch is ${patch.length} bytes`);

  const kept = ws(['new', 'unarchivable']).stdout.trim();
  writeFileSync(join(kept, 'draft.txt'), 'keep me\n');
  writeFileSync(join(box.dir, 'archive-blocker'), '');   // the archive folder cannot be made under a file
  const cfg = join(main, 'tools/kit/ws.config.json');
  const before = readFileSync(cfg, 'utf8');
  writeFileSync(cfg, JSON.stringify({ ...JSON.parse(before), archive: join(box.dir, 'archive-blocker/<repo>') }));
  const refused = ws(['finish', 'unarchivable', '--force']);
  writeFileSync(cfg, before);
  assert.notEqual(refused.status, 0);
  assert.ok(existsSync(join(kept, 'draft.txt')), 'the work is still there');
  assert.equal(ws(['finish', 'unarchivable', '--force']).status, 0);
});

test('finish: only the ignored files themselves are moved, and copies from .worktreeinclude are not', () => {
  const path = ws(['new', 'nested']).stdout.trim();
  mkdirSync(join(path, 'renders/2026'), { recursive: true });
  writeFileSync(join(path, 'renders/2026/cut.mp4'), 'paid for');
  const r = ws(['finish', 'nested']);
  assert.equal(r.status, 0, r.stderr);
  const out = join(box.dir, 'outputs/app/nested');
  assert.equal(readFileSync(join(out, 'renders/2026/cut.mp4'), 'utf8'), 'paid for');
  assert.ok(!existsSync(join(out, '.env.local')), 'the local settings copy is not kept as an output');
  assert.ok(!existsSync(join(out, 'tools')), 'tracked folders are not moved');
});

test('finish: a workspace a process is still working in is kept', async () => {
  const path = ws(['new', 'busy']).stdout.trim();
  const child = spawn('sleep', ['30'], { cwd: path, stdio: 'ignore' });
  try {
    await new Promise((r) => setTimeout(r, 300));
    const r = ws(['finish', 'busy']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Still in use/);
    assert.ok(existsSync(path));
  } finally { child.kill(); }
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(ws(['finish', 'busy']).status, 0);
});

test('the budget: no more workspaces than maxActive', () => {
  const count = readdirSync(wsRoot).filter((n) => existsSync(join(wsRoot, n, '.kit-workspace.json'))).length;
  for (let i = count; i < 4; i++) assert.equal(ws(['new', `fill-${i}`]).status, 0);
  const r = ws(['new', 'one-too-many']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /already 4 workspaces \(limit 4\)/);
});

test('Claude Code hooks: WorktreeCreate prints only the path, WorktreeRemove finishes it', () => {
  for (const n of readdirSync(wsRoot)) if (n.startsWith('fill-')) ws(['finish', n, '--force']);
  const created = ws(['new', '--from-hook'], JSON.stringify({ name: 'bold-oak-a3f2', cwd: main, hook_event_name: 'WorktreeCreate' }));
  assert.equal(created.status, 0, created.stderr);
  const path = join(wsRoot, 'bold-oak-a3f2');
  assert.equal(created.stdout, `${path}\n`);
  assert.equal(JSON.parse(readFileSync(join(path, '.kit-workspace.json'), 'utf8')).purpose, 'Claude Code worktree');
  const removed = ws(['finish', '--from-hook'], JSON.stringify({ worktree_path: path, cwd: main, hook_event_name: 'WorktreeRemove' }));
  assert.equal(removed.status, 0, removed.stderr);
  assert.ok(!existsSync(path));
});

test('finish refuses anything that is not a worktree of this repository', () => {
  const r = ws(['finish', main]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Not a worktree of this repository/);
});
