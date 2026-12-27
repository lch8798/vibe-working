#!/usr/bin/env node
// Workspaces: the one way to create and finish git worktrees. Creating checks the disk and the budget and
// writes a label; finishing archives unmerged work, keeps unknown outputs, and cleans up.
//
//   node tools/kit/ws.mjs new <name> [--purpose "what for"] [--ttl 7]
//   node tools/kit/ws.mjs finish <name|path> [--force]
//   node tools/kit/ws.mjs list
//   Claude Code hooks: WorktreeCreate runs `new --from-hook`, WorktreeRemove runs `finish --from-hook` (JSON on stdin).
//
// Finishing: rebuildable folders are deleted; ignored files the kit does not know are moved to the outputs folder
// (they may be paid-for results); unmerged commits and uncommitted changes are archived first and only then
// removed (with --force, or when Claude Code removes the worktree through the hook).
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, appendFileSync, renameSync, cpSync, rmSync, readlinkSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { homedir, platform } from 'node:os';
import { join, resolve, dirname, basename, isAbsolute, sep } from 'node:path';
import { real } from './lib.mjs';

const LABEL = '.kit-workspace.json';
const argv = process.argv.slice(2);
const cmd = argv[0];
const flag = (f) => argv.includes(f);
const opt = (f) => { const i = argv.indexOf(f); return i > 0 && i + 1 < argv.length ? argv[i + 1] : undefined; };
const fromHook = flag('--from-hook');
let hookInput = {};
if (fromHook) { try { hookInput = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { hookInput = {}; } }
const say = (s) => process.stderr.write(s + '\n');   // people read stderr; a hook's stdout carries only the path
const fail = (s) => { say(s); process.exit(1); };

function run(c, a, o = {}) {
  try { return execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 << 20, ...o }).trim(); } catch { return null; }
}
const git = (dir, ...a) => run('git', ['-C', dir, '-c', 'core.quotePath=false', ...a]);
const start = fromHook && hookInput.cwd ? hookInput.cwd : process.cwd();
const commonRaw = git(start, 'rev-parse', '--path-format=absolute', '--git-common-dir');
if (!commonRaw) fail('Run this inside a git repository.');
const common = real(commonRaw);
const main = dirname(common);
const repo = basename(main);
const userCfg = existsSync(join(main, 'tools/kit/ws.config.json')) ? JSON.parse(readFileSync(join(main, 'tools/kit/ws.config.json'), 'utf8')) : {};
const cfg = {
  dir: `../${repo}.worktrees`, base: 'origin/main', branchPrefix: 'ws/', ttlDays: 7, maxActive: 6, minFreeGB: 15,
  portBase: 3100, portStep: 10, installKit: true, install: null, db: null,
  rebuildable: ['node_modules', '.next', '.nuxt', '.turbo', '.svelte-kit', '.vite', 'dist', 'build', 'coverage', 'playwright-report', 'test-results', '.venv', 'target'],
  outputs: `~/Outputs/${repo}`, archive: `~/.kit/archive/${repo}`,
  ...Object.fromEntries(Object.entries(userCfg).filter(([k]) => !k.startsWith('//') && !k.startsWith('$'))),
};
const tilde = (p) => String(p).replace(/^~(?=$|\/)/, homedir()).replaceAll('<repo>', repo);
const wsRoot = resolve(main, tilde(cfg.dir));
const ymd = (d) => d.toLocaleDateString('sv-SE');   // YYYY-MM-DD in this machine's time zone
const today = () => ymd(new Date());
const addDays = (d) => ymd(new Date(Date.now() + d * 864e5));
const inside = (p, d) => p === d || p.startsWith(d.endsWith(sep) ? d : d + sep);
const readLabel = (ws) => { try { return JSON.parse(readFileSync(join(ws, LABEL), 'utf8')); } catch { return null; } };
const fill = (a, vars) => a.map((s) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? ''));
const isArgv = (a) => Array.isArray(a) && a.length > 0 && a.every((s) => typeof s === 'string') && !a.some((s) => /^<.*>$/.test(s));

function freeGB() {
  try {   // the disk cleaner writes this every hour (on WSL it holds the Windows drive's free space)
    const s = JSON.parse(readFileSync(join(homedir(), '.kit/state/disk.json'), 'utf8'));
    if (typeof s.freeGB === 'number' && Date.now() - Date.parse(s.checkedAt) < 2 * 3600e3) return s.freeGB;
  } catch { /* fall back to df */ }
  const out = run('df', ['-k', main]);   // trust df; du counts APFS clones twice
  return out ? Math.round(Number(out.split('\n').pop().trim().split(/\s+/)[3]) / 1048576) : null;
}
function processCwds() {
  if (platform() === 'linux') {
    return readdirSync('/proc').filter((d) => /^\d+$/.test(d) && Number(d) !== process.pid)
      .map((d) => { try { return readlinkSync(`/proc/${d}/cwd`); } catch { return null; } }).filter(Boolean);
  }
  const out = run('lsof', ['-a', '-d', 'cwd', '-Fpn', '-u', process.env.USER ?? '']) ?? '';
  const cwds = [];
  let pid = 0;
  for (const l of out.split('\n')) {
    if (l[0] === 'p') pid = Number(l.slice(1));
    else if (l[0] === 'n' && pid !== process.pid && pid !== process.ppid) cwds.push(l.slice(1));
  }
  return cwds;
}
const portBusy = (p) => Boolean(platform() === 'linux' ? run('ss', ['-ltnH', `sport = :${p}`]) : run('lsof', ['-nP', `-iTCP:${p}`, '-sTCP:LISTEN']));
function activeWorkspaces() {
  if (!existsSync(wsRoot)) return [];
  return readdirSync(wsRoot).map((n) => join(wsRoot, n)).filter((p) => existsSync(join(p, LABEL))).map((p) => ({ path: p, label: readLabel(p) }));
}
function listedWorktrees() {
  return (git(main, 'worktree', 'list', '--porcelain') ?? '').split('\n').filter((l) => l.startsWith('worktree ')).map((l) => real(l.slice(9)));
}
// Entries of .worktreeinclude: ignored local files (such as .env.local) copied into each new workspace.
function includeList(warn = false) {
  const inc = join(main, '.worktreeinclude');
  if (!existsSync(inc)) return [];
  const all = readFileSync(inc, 'utf8').split('\n').map((x) => x.trim().replace(/\/$/, '')).filter((x) => x && !x.startsWith('#'));
  const outside = all.filter((x) => x.includes('..') || isAbsolute(x));
  if (warn) for (const x of outside) say(`Skipped .worktreeinclude entry outside the repository: ${x}`);
  return all.filter((x) => !outside.includes(x));
}
function resolveBase(base) {
  if (git(main, 'rev-parse', '--verify', '--quiet', `${base}^{commit}`)) return base;
  for (const b of ['main', 'master']) if (git(main, 'rev-parse', '--verify', '--quiet', `refs/heads/${b}`)) return b;
  return 'HEAD';
}
function state(ws, label) {
  const base = resolveBase(label?.base ?? cfg.base);
  const dirty = (git(ws, 'status', '--porcelain', '--untracked-files=normal') ?? 'x') !== '';
  const ahead = Number(git(ws, 'rev-list', '--count', `${base}..HEAD`) ?? '1');
  const head = git(ws, 'rev-parse', 'HEAD');
  let prMerged = false;
  if (ahead > 0 && !process.env.KIT_WS_OFFLINE && run('gh', ['--version'])) {
    // A squash merge leaves no ancestry, so ask GitHub: a merged PR whose head is exactly this commit.
    const br = git(ws, 'rev-parse', '--abbrev-ref', 'HEAD');
    const prs = run('gh', ['pr', 'list', '--state', 'merged', '--head', br, '--limit', '5', '--json', 'headRefOid'], { cwd: ws, timeout: 15_000 });
    try { prMerged = JSON.parse(prs ?? '[]').some((p) => p.headRefOid === head); } catch { /* offline */ }
  }
  if (ahead > 0 && !prMerged) {
    // Offline: if merging into base would change nothing, the work is already there.
    const merged = git(ws, 'merge-tree', '--write-tree', base, 'HEAD');
    prMerged = Boolean(merged) && merged.split('\n')[0] === git(ws, 'rev-parse', `${base}^{tree}`);
  }
  // Ignored paths as git lists them (a folder whose files are all ignored shows once, as the folder).
  const ignored = (git(ws, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory') ?? '')
    .split('\n').filter(Boolean).map((p) => p.replace(/\/$/, ''));
  const known = new Set([LABEL, ...cfg.rebuildable, ...(label?.rebuildable ?? [])]);
  const copies = includeList();   // copied from the main checkout when the workspace was made: the original stays there
  const unknownIgnored = ignored.filter((p) => !p.split('/').some((seg) => known.has(seg)) && !copies.some((c) => p === c || p.startsWith(`${c}/`)));
  return { base, dirty, ahead, prMerged, head, merged: !dirty && (ahead === 0 || prMerged), unknownIgnored };
}

if (cmd === 'new') {
  const raw = fromHook ? hookInput.name : argv[1];
  const name = String(raw ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  if (!name) fail('Give the workspace a name: node tools/kit/ws.mjs new <name>');
  const ws = join(wsRoot, name);
  if (existsSync(join(ws, LABEL))) { say(`Workspace already exists: ${ws}`); process.stdout.write(ws + '\n'); process.exit(0); }
  const free = freeGB();
  const active = activeWorkspaces();
  const tips = active.sort((a, b) => String(a.label?.created).localeCompare(String(b.label?.created)))
    .map((w) => `  ${basename(w.path)} (since ${w.label?.created}${w.label?.purpose ? `, ${w.label.purpose}` : ''})`).join('\n');
  if (free !== null && free < cfg.minFreeGB) fail(`Only ${free} GB free, so no new workspace (minimum ${cfg.minFreeGB} GB).\nFinish one first: node tools/kit/ws.mjs finish <name>\n${tips}`);
  if (active.length >= cfg.maxActive) fail(`There are already ${active.length} workspaces (limit ${cfg.maxActive}). Finish one first: node tools/kit/ws.mjs finish <name>\n${tips}`);
  run('git', ['-C', main, 'fetch', '--quiet', 'origin']);
  mkdirSync(wsRoot, { recursive: true });
  const base = resolveBase(cfg.base);
  if (base !== cfg.base) say(`${cfg.base} was not found; starting from ${base}.`);
  const branch = cfg.branchPrefix + name;
  const exists = git(main, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`);
  // --no-track: git would make origin/main the new branch's upstream, then refuse a plain push and suggest HEAD:main.
  const add = spawnSync('git', ['-C', main, 'worktree', 'add', ...(exists ? [ws, branch] : ['--no-track', '-b', branch, ws, base])], { stdio: ['ignore', 2, 2] });
  if (add.status !== 0) fail('Could not create the worktree.');
  const excl = join(common, 'info', 'exclude');   // so the label never shows up as an uncommitted change
  mkdirSync(dirname(excl), { recursive: true });
  if (!(existsSync(excl) && readFileSync(excl, 'utf8').split('\n').includes(LABEL))) appendFileSync(excl, `\n${LABEL}\n`);
  const used = new Set(active.flatMap((w) => w.label?.ports ?? []));
  let port = cfg.portBase;
  while (used.has(port) || portBusy(port)) port += cfg.portStep;
  const label = {
    name, branch, base, purpose: opt('--purpose') ?? (fromHook ? 'Claude Code worktree' : ''),
    created: today(), expires: addDays(Number(opt('--ttl') ?? cfg.ttlDays)),
    ports: [port], db: cfg.db ? `ws_${name.replace(/-/g, '_')}` : null, rebuildable: [],
  };
  writeFileSync(join(ws, LABEL), JSON.stringify(label, null, 2) + '\n');
  for (const f of includeList(true)) {   // copies ignored local config (such as .env.local) without reading it
    if (existsSync(join(main, f)) && !existsSync(join(ws, f))) {
      mkdirSync(dirname(join(ws, f)), { recursive: true });
      cpSync(join(main, f), join(ws, f), { recursive: true });
    }
  }
  if (cfg.installKit && existsSync(join(ws, 'tools/kit/package-lock.json'))) {
    const r = spawnSync('npm', ['ci', '--prefix', 'tools/kit', '--ignore-scripts', '--prefer-offline', '--no-audit', '--no-fund'], { cwd: ws, stdio: ['ignore', 2, 2] });
    if (r.status !== 0) say('Installing the kit failed. The hooks fall back to the main checkout\'s copy.');
  }
  if (isArgv(cfg.db?.create) && spawnSync(cfg.db.create[0], fill(cfg.db.create.slice(1), { db: label.db, name }), { cwd: ws, stdio: ['ignore', 2, 2] }).status !== 0) say('Could not create the database. Try again later.');
  if (isArgv(cfg.install) && spawnSync(cfg.install[0], cfg.install.slice(1), { cwd: ws, stdio: ['ignore', 2, 2] }).status !== 0) say('Installing packages failed. Install them again inside the workspace.');
  say(`Workspace: ${ws}\nBranch: ${branch}, port: ${port}, until: ${label.expires}`);
  process.stdout.write(ws + '\n');
  process.exit(0);
}

if (cmd === 'finish') {
  const target = fromHook ? hookInput.worktree_path : argv[1];
  if (!target) fail('Name the workspace to finish (its name or path).');
  const guess = isAbsolute(target) ? target : existsSync(join(wsRoot, target)) ? join(wsRoot, target) : resolve(target);
  if (!existsSync(guess)) { say(`Nothing to finish at ${guess}`); process.exit(0); }
  const ws = real(guess);
  if (ws === main || !listedWorktrees().includes(ws)) fail(`Not a worktree of this repository: ${ws}`);
  const label = readLabel(ws);
  if (!fromHook) {
    const busy = processCwds().map(real).some((c) => inside(c, ws)) || (label?.ports ?? []).some(portBusy);
    if (busy) fail(`Still in use (a process runs inside it or listens on its port): ${ws}`);
  }
  const st = state(ws, label);
  const name = basename(ws);
  if (!st.merged) {   // work that is not on main yet: archive it before anything is removed
    if (!fromHook && !flag('--force')) fail(`This work is not on main yet (${st.ahead} commits${st.dirty ? ', uncommitted changes' : ''}): ${ws}\nMerge it and finish again, or finish with --force, which archives the work first and then removes the workspace.`);
    const arc = join(tilde(cfg.archive), `${name}-${Date.now()}`);
    mkdirSync(arc, { recursive: true });
    // Every step must succeed before anything is removed; git and tar write the files themselves (no size limit).
    const ok = (r) => r.status === 0;
    const failed = [];
    if (st.ahead > 0 && !ok(spawnSync('git', ['-C', ws, 'bundle', 'create', join(arc, 'commits.bundle'), `${st.base}..HEAD`], { stdio: ['ignore', 'ignore', 'pipe'] }))) failed.push('the commits');
    if (st.dirty) {
      if (!ok(spawnSync('git', ['-C', ws, 'diff', 'HEAD', '--binary', `--output=${join(arc, 'uncommitted.patch')}`], { stdio: 'ignore' }))) failed.push('the uncommitted changes');
      const listed = spawnSync('git', ['-C', ws, 'ls-files', '--others', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 256 << 20 });
      if (!ok(listed)) failed.push('the list of new files');
      else if (listed.stdout) {
        writeFileSync(join(arc, 'untracked.txt'), listed.stdout.split('\0').join('\n'));
        if (!ok(spawnSync('tar', ['-czf', join(arc, 'untracked.tgz'), '--null', '-T', '-'], { cwd: ws, input: listed.stdout, stdio: ['pipe', 'ignore', 'pipe'] }))) failed.push('the new files');
      }
    }
    if (failed.length) fail(`Could not archive ${failed.join(', ')} to ${arc}, so nothing was removed: ${ws}`);
    writeFileSync(join(arc, 'label.json'), JSON.stringify({ ...label, archivedAt: new Date().toISOString(), state: st }, null, 2));
    const back = [
      existsSync(join(arc, 'commits.bundle')) && `git fetch "${join(arc, 'commits.bundle')}" HEAD:restored/${name}`,
      existsSync(join(arc, 'uncommitted.patch')) && `git apply "${join(arc, 'uncommitted.patch')}"`,
      existsSync(join(arc, 'untracked.tgz')) && `tar -xzf "${join(arc, 'untracked.tgz')}"`,
    ].filter(Boolean);
    say(`Archived unmerged work to ${arc}${back.length ? `\nTo bring it back:\n  ${back.join('\n  ')}` : ''}`);
  }
  if (st.unknownIgnored.length) {   // unknown ignored files are moved, never deleted: they may be paid-for results
    const outDir = join(tilde(cfg.outputs), name);
    mkdirSync(outDir, { recursive: true });
    for (const p of st.unknownIgnored) {
      const dest = existsSync(join(outDir, p)) ? join(outDir, `${p}.${Date.now()}`) : join(outDir, p);
      mkdirSync(dirname(dest), { recursive: true });
      try { renameSync(join(ws, p), dest); } catch { cpSync(join(ws, p), dest, { recursive: true }); rmSync(join(ws, p), { recursive: true, force: true }); }
    }
    say(`Moved ignored files the kit does not know: ${st.unknownIgnored.join(', ')} -> ${outDir}`);
  }
  if (isArgv(cfg.db?.drop) && label?.db) spawnSync(cfg.db.drop[0], fill(cfg.db.drop.slice(1), { db: label.db, name }), { cwd: main, stdio: ['ignore', 2, 2] });
  const branch = git(ws, 'rev-parse', '--abbrev-ref', 'HEAD');
  run('git', ['-C', main, 'worktree', 'remove', '--force', ws]);
  if (existsSync(ws)) rmSync(ws, { recursive: true, force: true });
  run('git', ['-C', main, 'worktree', 'prune']);
  // Delete the branch only while it still points at the commit checked above.
  if (branch && branch !== 'HEAD' && branch.startsWith(cfg.branchPrefix) && st.head) run('git', ['-C', main, 'update-ref', '-d', `refs/heads/${branch}`, st.head]);
  say(`Finished: ${ws}${st.merged ? '' : ' (unmerged work archived)'}`);
  process.exit(0);
}

if (cmd === 'list') {
  const cwds = processCwds().map(real);
  const rows = activeWorkspaces().map(({ path, label }) => {
    const st = state(path, label);
    const busy = cwds.some((c) => inside(c, real(path))) || (label?.ports ?? []).some(portBusy);
    const where = st.merged ? 'merged' : `${st.ahead} commits${st.dirty ? ', uncommitted changes' : ''}`;
    return `${basename(path).padEnd(28)} until ${String(label?.expires).padEnd(11)} ${busy ? 'in use' : 'idle  '}  ${where.padEnd(28)} port ${(label?.ports ?? []).join(',')}  ${label?.purpose ?? ''}`;
  });
  console.log(`Free space ${freeGB()} GB, workspaces ${rows.length}/${cfg.maxActive}, folder ${wsRoot}`);
  if (rows.length) console.log(rows.join('\n'));
  process.exit(0);
}

fail('Usage: node tools/kit/ws.mjs new <name> [--purpose "..."] [--ttl days] | finish <name|path> [--force] | list');
