#!/usr/bin/env node
// The disk cleaner of one machine. Runs once a day with --apply and every hour with --check. Settings: ~/.kit/disk.json.
//   node ~/.kit/kit-clean.mjs            preview: deletes nothing, writes a report
//   node ~/.kit/kit-clean.mjs --apply    cleans up by the rules below
//   node ~/.kit/kit-clean.mjs --check    only measures free space, and notifies below the minimum
//   --config <file>                      another settings file
//
// A  Rebuildable: caches and package folders that git ignores. Deleted when the workspace expired and nobody uses it
//    (before it expires, too, when the disk is below the minimum).
// B  Work: unmerged commits, uncommitted changes. Never deleted. Expired workspaces are handed to the repository's
//    tools/kit/ws.mjs finish, which archives first; if it refuses, the report lists them for a person.
// C  Kept: the "keep" paths, workspaces labeled keep, every tracked file. Never touched.
// Free space comes from df. du counts copy-on-write clones (APFS) twice, so its sizes are estimates for the report only.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, lstatSync, statSync, realpathSync, rmSync, readlinkSync, accessSync, constants } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { homedir, platform } from 'node:os';
import { join, resolve, dirname, sep, delimiter } from 'node:path';

const argv = process.argv.slice(2);
const APPLY = argv.includes('--apply');
const CHECK = argv.includes('--check');
const tilde = (p) => resolve(String(p).replace(/^~(?=$|\/)/, homedir()));
const cfgPath = (() => { const i = argv.indexOf('--config'); return i >= 0 && argv[i + 1] ? tilde(argv[i + 1]) : join(homedir(), '.kit', 'disk.json'); })();
if (!existsSync(cfgPath)) { console.error(`No settings at ${cfgPath}. Copy machine/disk.example.json there first.`); process.exit(2); }
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const real = (p) => (existsSync(p) ? realpathSync(p) : p);
const roots = (cfg.roots ?? []).map(tilde).filter(existsSync).map(real);
const keep = (cfg.keep ?? []).map(tilde).map(real);
const minFree = cfg.minFreeGB ?? 50;
const ttlDays = cfg.defaultTtlDays ?? 7;
const idleDays = cfg.cacheIdleDays ?? 3;
const rebuildable = cfg.rebuildable ?? ['node_modules', '.next', '.nuxt', '.turbo', '.svelte-kit', '.vite', 'dist', 'build', 'coverage', 'playwright-report', 'test-results', '.venv', 'target'];
const checkoutCaches = cfg.checkoutCaches ?? ['.next', '.turbo', '.vite', 'coverage', 'playwright-report', 'test-results'];
const stateDir = tilde(cfg.state ?? '~/.kit/state');
const ymd = (d) => d.toLocaleDateString('sv-SE');   // YYYY-MM-DD in this machine's time zone
const today = ymd(new Date());
const days = (ms) => (Date.now() - ms) / 864e5;
const plan = { A: [], finish: [], B: [], skipped: [], docker: [], caches: [] };
const done = [];

function run(c, a, o = {}) { try { return execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 600_000, maxBuffer: 256 << 20, ...o }).trim(); } catch { return null; } }
const git = (d, ...a) => run('git', ['-C', d, '-c', 'core.quotePath=false', ...a]);
const inside = (p, d) => p === d || p.startsWith(d.endsWith(sep) ? d : d + sep);
const onPath = (bin) => (process.env.PATH ?? '').split(delimiter).some((d) => { try { accessSync(join(d, bin), constants.X_OK); return true; } catch { return false; } });

let freeSource = 'df';
function freeGB() {
  if (cfg.freeFrom) {   // inside WSL, df reports the virtual disk; a Windows task writes the real drive's free space here
    try {
      const s = JSON.parse(readFileSync(tilde(cfg.freeFrom), 'utf8'));
      if (typeof s.freeGB === 'number' && days(Date.parse(s.checkedAt)) < 0.125) { freeSource = `Windows drive ${s.drive ?? ''}`.trim(); return s.freeGB; }
    } catch { /* fall back to df */ }
  }
  freeSource = 'df';
  const out = run('df', ['-k', tilde(cfg.volume ?? '~')]);
  return out ? Math.round(Number(out.split('\n').pop().trim().split(/\s+/)[3]) / 104857.6) / 10 : null;
}
function sizeGB(p) { const o = run('du', ['-sk', p]); return o ? Math.round(Number(o.split(/\s+/)[0]) / 104857.6) / 10 : 0; }

// Notifications: a desktop notice, an ntfy topic (NTFY_URL in a file only you can read), and your own commands.
// The message never goes through a shell: commands get it as an argument ({msg}) and in the KIT_MSG variable.
async function notify(msg, report = '') {
  const n = cfg.notify ?? {};
  if (n.desktop && platform() === 'darwin') run('osascript', ['-e', 'display notification (system attribute "KIT_MSG") with title "Disk"'], { env: { ...process.env, KIT_MSG: msg } });
  if (n.desktop && platform() === 'linux' && onPath('notify-send')) run('notify-send', ['Disk', msg]);
  if (n.ntfyEnvFile) {
    try {
      const url = readFileSync(tilde(n.ntfyEnvFile), 'utf8').match(/^\s*NTFY_URL\s*=\s*["']?([^"'\s]+)/m)?.[1];
      if (url) await fetch(url, { method: 'POST', body: msg, signal: AbortSignal.timeout(10_000) });
    } catch { /* a failed notice never stops the cleaner */ }
  }
  for (const c of n.commands ?? []) {
    if (Array.isArray(c) && c.length) run(c[0], c.slice(1).map((s) => String(s).replaceAll('{msg}', msg).replaceAll('{report}', report)), { env: { ...process.env, KIT_MSG: msg, KIT_REPORT: report } });
  }
}
function writeState(s) { mkdirSync(stateDir, { recursive: true }); writeFileSync(join(stateDir, 'disk.json'), JSON.stringify({ checkedAt: new Date().toISOString(), minFreeGB: minFree, ...s }, null, 2)); }

const free = freeGB();
if (CHECK) {
  let prev = {};
  try { prev = JSON.parse(readFileSync(join(stateDir, 'disk.json'), 'utf8')); } catch { /* first run */ }
  writeState({ ...prev, freeGB: free, checkedAt: new Date().toISOString() });
  if (free !== null && free < minFree) await notify(`${free} GB free (minimum ${minFree} GB). See today's cleanup report.`);
  process.exit(0);
}
const urgent = free !== null && free < minFree;

// In use: a process running inside, a port from the workspace label, a container that mounts the folder.
const cwds = platform() === 'linux'
  ? readdirSync('/proc').filter((d) => /^\d+$/.test(d)).map((d) => { try { return readlinkSync(`/proc/${d}/cwd`); } catch { return null; } }).filter(Boolean)
  : (run('lsof', ['-a', '-d', 'cwd', '-Fn', '-u', process.env.USER ?? '']) ?? '').split('\n').filter((l) => l.startsWith('n/')).map((l) => l.slice(1));
const portBusy = (p) => Boolean(platform() === 'linux' ? run('ss', ['-ltnH', `sport = :${p}`]) : run('lsof', ['-nP', `-iTCP:${p}`, '-sTCP:LISTEN']));
const hasDocker = Boolean(cfg.docker) && Boolean(run('docker', ['version', '--format', '{{.Server.Version}}']));
const mounts = hasDocker ? (run('docker', ['ps', '-q']) ?? '').split('\n').filter(Boolean)
  .flatMap((id) => (run('docker', ['inspect', '-f', '{{range .Mounts}}{{.Source}}\n{{end}}', id]) ?? '').split('\n').filter(Boolean)) : [];
const inUse = (dir, ports = []) => cwds.map(real).some((c) => inside(c, dir)) || mounts.some((m) => inside(m, dir)) || ports.some(portBusy);

// Find workspaces: labeled ones, worktrees without a label (.git is a file), and main checkouts (.git is a folder).
const found = [];
for (const r of roots) (function walk(dir, depth) {
  if (depth < 0 || keep.some((k) => inside(dir, k))) return;
  let es;
  try { es = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  const dotgit = es.find((e) => e.name === '.git');
  const labeled = es.some((e) => e.name === '.kit-workspace.json');
  if (dotgit || labeled) found.push({ dir, kind: labeled ? 'labeled' : dotgit.isDirectory() ? 'checkout' : 'worktree' });
  if (dotgit && !dotgit.isDirectory()) return;   // never walk into a worktree
  for (const e of es) if (e.isDirectory() && !e.isSymbolicLink() && !rebuildable.includes(e.name) && e.name !== '.git') walk(join(dir, e.name), depth - 1);
})(r, cfg.depth ?? 5);

function lastActivity(dir) {
  const t = [Number(git(dir, 'log', '-1', '--format=%ct') ?? 0) * 1000];
  const gd = git(dir, 'rev-parse', '--path-format=absolute', '--git-dir');
  for (const f of [gd && join(gd, 'index'), gd && join(gd, 'HEAD'), join(dir, '.kit-workspace.json')]) if (f && existsSync(f)) t.push(statSync(f).mtimeMs);
  return Math.max(...t);
}
function holdsRepo(p, depth = 3) {   // a folder with another repository or worktree inside is never deleted whole
  let es;
  try { es = readdirSync(p, { withFileTypes: true }); } catch { return false; }
  if (es.some((e) => e.name === '.git' || e.name === '.kit-workspace.json')) return true;
  return depth > 0 && es.some((e) => e.isDirectory() && !e.isSymbolicLink() && e.name !== 'node_modules' && holdsRepo(join(p, e.name), depth - 1));
}
function ignoredCandidates(dir, names) {   // only what git ignores counts as A, never a tracked file
  const trees = (git(dir, 'worktree', 'list', '--porcelain') ?? '').split('\n').filter((l) => l.startsWith('worktree ')).map((l) => real(l.slice(9)));
  return names.map((n) => join(dir, n)).filter((p) => existsSync(p) && !lstatSync(p).isSymbolicLink()
    && run('git', ['-C', dir, 'check-ignore', '-q', p]) !== null
    && !keep.some((k) => inside(real(p), k) || inside(k, real(p)))
    && !trees.some((t) => inside(t, real(p))) && (p.endsWith(`${sep}node_modules`) || !holdsRepo(p)));
}

for (const { dir, kind } of found) {
  let label = null;
  if (kind === 'labeled') {
    try { label = JSON.parse(readFileSync(join(dir, '.kit-workspace.json'), 'utf8')); } catch { plan.skipped.push({ dir, why: 'unreadable label' }); continue; }
  }
  if (label?.keep) { plan.skipped.push({ dir, why: 'labeled keep' }); continue; }
  if (inUse(dir, label?.ports ?? [])) { plan.skipped.push({ dir, why: 'in use' }); continue; }
  if (kind === 'checkout') {   // a main checkout: only caches nobody touched for a while
    for (const p of ignoredCandidates(dir, checkoutCaches)) if (urgent || days(statSync(p).mtimeMs) > idleDays) plan.A.push({ dir, path: p, gb: sizeGB(p) });
    continue;
  }
  const expires = label?.expires ?? ymd(new Date(lastActivity(dir) + ttlDays * 864e5));
  const expired = expires < today;
  if (!expired && !urgent) { plan.skipped.push({ dir, why: `until ${expires}` }); continue; }
  for (const p of ignoredCandidates(dir, [...new Set([...rebuildable, ...(label?.rebuildable ?? [])])])) plan.A.push({ dir, path: p, gb: sizeGB(p) });
  if (expired) plan.finish.push({ dir, kind, expires });
}

if (hasDocker) {
  const keepH = (cfg.docker.buildCacheKeepDays ?? 7) * 24;
  plan.docker.push({ what: `build cache older than ${keepH} hours`, argv: ['builder', 'prune', '-f', '--filter', `until=${keepH}h`] });
  if (cfg.docker.pruneDanglingImages !== false) plan.docker.push({ what: 'untagged images', argv: ['image', 'prune', '-f'] });
  for (const v of (run('docker', ['volume', 'ls', '-q', '--filter', 'label=kit.workspace']) ?? '').split('\n').filter(Boolean)) {
    const owner = run('docker', ['volume', 'inspect', '-f', '{{ index .Labels "kit.workspace" }}', v]);
    const used = run('docker', ['ps', '-a', '-q', '--filter', `volume=${v}`]);
    if (owner && !existsSync(owner) && !used) plan.docker.push({ what: `volume ${v} of a workspace that is gone`, argv: ['volume', 'rm', v] });
  }
}
for (const c of cfg.caches ?? []) if (Array.isArray(c.argv) && c.argv.length && onPath(c.argv[0])) plan.caches.push(c);

if (APPLY) {
  for (const a of plan.A) if (existsSync(a.path)) { rmSync(a.path, { recursive: true, force: true }); done.push(`A ${a.path} (${a.gb} GB)`); }
  for (const f of plan.finish) {   // finishing belongs to the repository's ws.mjs (archives, outputs, databases)
    const main = dirname(git(f.dir, 'rev-parse', '--path-format=absolute', '--git-common-dir') ?? f.dir);
    const wsTool = join(main, 'tools/kit/ws.mjs');
    if (!existsSync(wsTool)) { plan.B.push({ ...f, why: 'its repository has no tools/kit/ws.mjs, so it is only reported' }); continue; }
    const r = spawnSync(process.execPath, [wsTool, 'finish', f.dir], { cwd: main, encoding: 'utf8', timeout: 600_000 });
    if (r.status === 0) done.push(`finished ${f.dir}`);
    else plan.B.push({ ...f, why: (r.stderr || r.stdout).trim().split('\n')[0] });
  }
  for (const d of plan.docker) if (run('docker', d.argv) !== null) done.push(`Docker: ${d.what}`);
  for (const c of plan.caches) done.push(`${c.name}${run(c.argv[0], c.argv.slice(1)) === null ? ' (failed)' : ''}`);
}

const after = APPLY ? freeGB() : free;
const sum = (xs) => Math.round(xs.reduce((s, x) => s + (x.gb ?? 0), 0) * 10) / 10;
const lines = [
  `# Disk cleanup ${today} ${APPLY ? '(applied)' : '(preview)'}`,
  `Free space (${freeSource}): ${free} GB${APPLY ? ` -> ${after} GB` : ''}, minimum ${minFree} GB${urgent ? '. Below the minimum, so A of unexpired workspaces is cleaned too' : ''}`,
  '', `## A: rebuildable (du estimate ${sum(plan.A)} GB)`, ...plan.A.map((a) => `- ${a.path} ${a.gb} GB`),
  '', '## Expired workspaces (handed to ws.mjs finish)', ...plan.finish.map((f) => `- ${f.dir} (${f.expires})`),
  '', '## B: for a person to look at (never deleted)', ...plan.B.map((b) => `- ${b.dir}: ${b.why}`),
  '', '## Skipped', ...plan.skipped.map((s) => `- ${s.dir}: ${s.why}`),
  '', '## Docker and shared caches', ...plan.docker.map((d) => `- ${d.what}`), ...plan.caches.map((c) => `- ${c.name}`),
  ...(APPLY ? ['', '## Done', ...done.map((d) => `- ${d}`)] : []),
];
const reportDir = tilde(cfg.reports ?? '~/.kit/reports');
mkdirSync(reportDir, { recursive: true });
const report = join(reportDir, `disk-${today}.md`);
writeFileSync(report, lines.join('\n') + '\n');
writeState({ freeGB: after, needsReview: plan.B.length, report });
console.log(lines.join('\n'));
if (after !== null && after < minFree) await notify(`${after} GB free, ${plan.B.length} workspaces for you to look at`, report);
else if (APPLY && plan.B.length && new Date().getDay() === (cfg.reviewWeekday ?? 1)) await notify(`${plan.B.length} workspaces for you to look at`, report);
