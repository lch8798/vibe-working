// Shared helpers for the kit tools and the Claude Code hooks.
// No dependency except `yaml`, which is loaded on first use from an installed copy of the kit.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KIT_DIR = dirname(fileURLToPath(import.meta.url));
export const INSTALL_HINT = 'npm ci --prefix tools/kit --ignore-scripts';

// Git tells the programs it starts (a hook, `rebase -x`, an alias) which repository it means. The kit finds that out from the folder it runs
// in, and also works in folders of its own: with these left in place, a "git init" there would write into the settings of this repository.
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete process.env[k];

// Paths come back as they are (core.quotePath=false), so a name such as db/한글.sql is judged by its real name.
export function git(cwd, args, opts = {}) {
  const r = spawnSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, encoding: 'utf8', maxBuffer: 256 << 20, ...opts });
  return r.status === 0 ? r.stdout.replace(/\r?\n$/, '') : null;
}

export function real(p) {
  try { return realpathSync(p); } catch { return resolve(p); }
}

// The nearest existing directory at or above p.
export function nearestDir(p) {
  let d = resolve(p);
  for (;;) {
    if (existsSync(d)) {
      try { return statSync(d).isDirectory() ? d : dirname(d); } catch { return dirname(d); }
    }
    const up = dirname(d);
    if (up === d) return null;
    d = up;
  }
}

// The checkout that holds p: the main checkout or one of its linked worktrees.
//   top:    root of that checkout
//   common: the shared .git directory (the same for every worktree of one repository)
//   main:   root of the main checkout
export function checkoutOf(p) {
  const d = p ? nearestDir(p) : null;
  if (!d) return null;
  const top = git(d, ['rev-parse', '--show-toplevel']);
  const common = git(d, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (!top || !common) return null;
  return { top: real(top), common: real(common), main: dirname(real(common)) };
}

let YAML = null;
// Finds the `yaml` package in an installed kit: this kit first, then the kits of the given checkouts.
// A fresh worktree has no node_modules, so the main checkout's install is used there.
export function yaml(...checkouts) {
  if (YAML) return YAML;
  const attempt = (d) => { try { YAML = createRequire(join(d, 'package.json'))('yaml'); return true; } catch { return false; } };
  const kitOf = (c) => join(c, 'tools', 'kit');
  if (attempt(KIT_DIR) || checkouts.filter(Boolean).some((c) => attempt(kitOf(c)))) return YAML;
  const mains = [checkoutOf(process.cwd())?.main, checkoutOf(KIT_DIR)?.main].filter(Boolean);
  if (mains.some((c) => attempt(kitOf(c)))) return YAML;
  const e = new Error(`The kit is not installed. Run: ${INSTALL_HINT}`);
  e.code = 'KIT_NOT_INSTALLED';
  throw e;
}

export function readYaml(file, ...checkouts) {
  return yaml(...checkouts).parse(readFileSync(file, 'utf8')) ?? null;
}

// Glob → RegExp for repository-relative paths with forward slashes.
// Supports **, *, ?, and {a,b}. "dir/**" matches everything below dir.
export function globToRe(g) {
  let s = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      if (g[i + 2] === '/') { s += '(?:.*/)?'; i += 2; } else { s += '.*'; i += 1; }
    } else if (c === '*') s += '[^/]*';
    else if (c === '?') s += '[^/]';
    else if (c === '{') {
      const end = g.indexOf('}', i);
      if (end < 0) { s += '\\{'; continue; }
      s += '(?:' + g.slice(i + 1, end).split(',').map(esc).join('|') + ')';
      i = end;
    } else s += esc(c);
  }
  return new RegExp('^' + s + '$');
}
function esc(s) { return s.replace(/[.+^$()|[\]\\{}]/g, '\\$&'); }

// A glob that still holds a template placeholder such as "<payments folder>/**" matches nothing.
export const isPlaceholder = (g) => /[<>]/.test(String(g));

export const COLORS = ['red', 'yellow', 'green'];
export const RANK = { green: 0, yellow: 1, red: 2 };

// Test files in the common layouts: a tests/ or spec/ folder, name.test.ts, name.spec.ts, x_test.go, test_x.py,
// x_spec.rb, XTest.java and the like.
export const TEST_FILE = /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.[a-z]+$|_(test|spec)\.(go|py|rb|exs|dart)$|(^|\/)test_[^/]+\.py$|Tests?\.(java|kt|cs|swift|php)$/;

// Color of one repository-relative path by the path rules of zones.yaml (red, then yellow, then green).
export function zoneOf(zones, rel) {
  for (const color of COLORS) {
    for (const rule of zones?.[color] ?? []) {
      const globs = (rule.paths ?? []).filter((g) => !isPlaceholder(g));
      if (globs.some((g) => globToRe(g).test(rel))) return { color, rule };
    }
  }
  return { color: zones?.default ?? 'yellow', rule: { why: 'not listed in zones.yaml' } };
}

export const isUnset = (v) => typeof v === 'string' && /^\s*<.*>\s*$/.test(v);

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}
