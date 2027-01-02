#!/usr/bin/env node
// One verification for the whole project. The Stop hook runs it when Claude finishes a turn,
// and the gate runs main's copy of it on every pull request.
//
//   node tools/kit/verify.mjs                 changed files only (against origin/main), the default
//   node tools/kit/verify.mjs --all           everything, as the gate does
//   node tools/kit/verify.mjs --install       run the install command only
//   options: --base <ref>  --config <kit.config.json>
//            --extra-only  only the "extra" checks (specs, trace, CODEOWNERS): they read the project, never run it
//            --no-extra    only the project's own steps (typecheck, tests, lint), which run the project's code
//   The gate runs main's --extra-only first and --no-extra last, so nothing the pull request's code does can change
//   the checks that judge it.
//
// Commands come from the "verify" block of tools/kit/kit.config.json:
//   a string runs in the repository root (sh -c); {files} becomes the changed files, quoted
//   false means "this project has no such step yet" and is reported as off
//   a "<placeholder>" that was never filled in is a failure, never a skip
// A test step that passes but ran 0 tests is a failure (testsRan reads the count from the output:
// a regex whose first group is the count, or, without a group, a regex that matches once per test).
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { KIT_DIR, readJson, isUnset } from './lib.mjs';

const argv = process.argv.slice(2);
const opt = (f, d) => { const i = argv.indexOf(f); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const all = argv.includes('--all');
const root = process.cwd();
const cfgFile = opt('--config', join(root, 'tools/kit/kit.config.json'));
if (!existsSync(cfgFile)) { console.error(`No kit config at ${cfgFile}`); process.exit(2); }
const cfg = readJson(cfgFile).verify ?? {};
// KIT_DIR is the folder of this running file. In the gate that is main's kit, so "$KIT_DIR/trace.mjs"
// in `extra` runs main's checker, not the copy the pull request changed.
const env = { ...process.env, KIT_DIR, OPENSPEC_TELEMETRY: '0', OPENSPEC_NO_UPDATE_CHECK: '1' };
const sh = (c) => spawnSync('sh', ['-c', c], { cwd: root, env, encoding: 'utf8', maxBuffer: 64 << 20 });
const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

const failures = [];
const notes = [];
function step(name, cmd, { needCount = false, files = [] } = {}) {
  if (cmd === false || cmd === null) { notes.push(`${name}: off (no command in kit.config.json yet)`); return; }
  if (typeof cmd !== 'string' || !cmd.trim() || isUnset(cmd)) { failures.push(`${name}: the command in kit.config.json is not filled in (${JSON.stringify(cmd)})`); return; }
  if (!all && cmd.includes('{files}') && !files.length) { notes.push(`${name}: no changed files left to check (only deletions); verify --all checks everything`); return; }
  const c = cmd.replace('{files}', files.map(q).join(' '));
  const r = sh(c);
  const output = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  if (r.status !== 0) { failures.push(`${name} failed: ${c}\n${output.trim().slice(-3000)}`); return; }
  if (needCount) {
    // testsRan: with a capture group, the group is the number of tests that ran; without one, each match is one test.
    const pattern = cfg.testsRan;
    let n = NaN;
    if (typeof pattern === 'string' && !isUnset(pattern)) {
      const groups = new RegExp(`${pattern}|`).exec('').length - 1;
      if (groups > 0) { const m = output.match(new RegExp(pattern, 'm')); n = m ? Number(m[1]) : NaN; }
      else n = (output.match(new RegExp(pattern, 'gm')) ?? []).length;
    }
    if (!(n > 0)) {
      failures.push(`${name}: exit code 0, but ${Number.isNaN(n) ? 'the number of tests that ran is unknown (set "testsRan" in kit.config.json)' : '0 tests ran'}. Make the tests actually run.`);
      return;
    }
    console.log(`${name}: ${n} tests passed`);
  } else console.log(`${name}: passed`);
}

if (argv.includes('--install')) {
  step('install', cfg.install);
} else {
  let changed = [];
  if (!all) {
    const base = opt('--base', 'origin/main');
    const hasBase = sh(`git rev-parse --verify --quiet ${q(base)}`).status === 0;
    const G = 'git -c core.quotePath=false';
    const list = sh([   // deleted files count: removing code can break what is left
      hasBase ? `${G} diff --name-only ${q(base)}...HEAD` : 'true',
      `${G} diff --name-only HEAD`,
      `${G} ls-files --others --exclude-standard`,
    ].join('; ')).stdout ?? '';
    changed = [...new Set(list.split('\n').filter(Boolean))];
  }
  const isCode = (f) => !/^(docs|product|work|openspec)\//.test(f) && !/\.(md|txt)$/.test(f);
  const code = changed.filter(isCode);
  const files = code.filter((f) => existsSync(join(root, f)));   // {files} gets only the ones that still exist
  if (!argv.includes('--extra-only') && (all || code.length)) {
    step('typecheck', cfg.typecheck);
    step('tests', all ? cfg.testsAll : cfg.testsForChanged, { needCount: true, files });
    step('lint', all ? cfg.lintAll : cfg.lint, { files });
  }
  if (!argv.includes('--no-extra')) for (const extra of cfg.extra ?? []) step(`check: ${extra}`, extra);
  if (!all && !changed.length) notes.push('no changed files');
}

for (const n of notes) console.log(n);
if (failures.length) { console.error(failures.join('\n\n')); process.exit(1); }
const off = notes.filter((n) => n.includes(': off (')).map((n) => n.split(':')[0]);   // "passed" must not sound like "the code was tested"
console.log(argv.includes('--install') ? 'install done' : `${all ? 'verify --all' : 'verify'} passed${off.length ? `. Nobody checked: ${off.join(', ')}` : ''}`);
