#!/usr/bin/env node
// Checks this machine and this repository against what the kit needs, and says what to do about each gap.
//   node tools/kit/doctor.mjs            exit 1 when a required check fails
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { platform } from 'node:os';
import { join } from 'node:path';
import { checkoutOf, git, isUnset, INSTALL_HINT } from './lib.mjs';

const here = checkoutOf(process.cwd());
if (!here) { console.error('Run this inside your repository.'); process.exit(1); }
const root = here.top;
const rows = [];
let failed = 0;
const ok = (what) => rows.push(`  ok    ${what}`);
const warn = (what, fix) => rows.push(`  warn  ${what}\n        ${fix}`);
const bad = (what, fix) => { failed++; rows.push(`  FAIL  ${what}\n        ${fix}`); };
const run = (c, a, o = {}) => { const r = spawnSync(c, a, { encoding: 'utf8', timeout: 20_000, ...o }); return r.status === 0 ? (r.stdout ?? '').trim() : null; };
const ver = (s) => (String(s).match(/(\d+)\.(\d+)\.(\d+)/) ?? []).slice(1).map(Number);
const atLeast = (have, need) => { for (let i = 0; i < 3; i++) { if ((have[i] ?? 0) !== need[i]) return (have[i] ?? 0) > need[i]; } return true; };

console.log('Machine');
const node = ver(process.versions.node);
atLeast(node, [22, 20, 0]) ? ok(`Node.js ${process.versions.node}`) : bad(`Node.js ${process.versions.node} is too old`, 'Install Node.js 22.20 or newer (mise use node@lts).');
const gitV = ver(run('git', ['--version']));
atLeast(gitV, [2, 38, 0]) ? ok(`git ${gitV.join('.')}`) : bad(`git ${gitV.join('.') || 'missing'}`, 'Install git 2.38 or newer.');
const claude = run('claude', ['--version']);
if (!claude) bad('Claude Code is not installed', 'https://code.claude.com/docs/en/setup');
else if (!atLeast(ver(claude), [2, 1, 341])) bad(`Claude Code ${claude} is too old`, 'Update to 2.1.341 or newer: claude update');
else ok(`Claude Code ${ver(claude).join('.')}`);
const gh = run('gh', ['--version']);
if (!gh) warn('GitHub CLI (gh) is not installed', 'https://cli.github.com (needed for /ship, ops and workspaces that check merged PRs)');
else {
  const login = run('gh', ['api', 'user', '--jq', '.login']);
  if (!login) warn('gh is not signed in', 'Sign in with the bot account (docs/github-setup.md): gh auth login');
  else ok(`gh signed in as ${login}`);
}
if (platform() === 'linux') {
  const missing = ['bwrap', 'socat'].filter((b) => !run('sh', ['-c', `command -v ${b}`]));
  missing.length ? warn(`sandbox tools missing: ${missing.join(', ')}`, 'sudo apt-get install bubblewrap socat (the sandbox in .claude/settings.json needs them)') : ok('sandbox tools (bubblewrap, socat)');
}
const df = run('df', ['-k', root]);
const freeGB = df ? Math.round(Number(df.split('\n').pop().trim().split(/\s+/)[3]) / 1048576) : null;
if (freeGB !== null) freeGB < 15 ? warn(`${freeGB} GB free`, 'Workspaces need room. Finish old ones: node tools/kit/ws.mjs list') : ok(`${freeGB} GB free`);

console.log(rows.splice(0).join('\n'));
console.log('Repository');
existsSync(join(here.main, 'tools/kit/node_modules/yaml')) && existsSync(join(here.main, 'tools/kit/node_modules/@fission-ai/openspec'))
  ? ok('kit installed') : bad('the kit is not installed', `Run in ${here.main}: ${INSTALL_HINT}`);
let cfg = {};
try { cfg = JSON.parse(readFileSync(join(root, 'tools/kit/kit.config.json'), 'utf8')); } catch { bad('tools/kit/kit.config.json is missing or broken', 'Restore it from the template.'); }
if (!cfg.owner || isUnset(cfg.owner)) bad('the owner is not set', 'node tools/kit/setup.mjs');
else ok(`owner @${cfg.owner}${cfg.bot ? `, bot @${cfg.bot}` : ', solo mode'}`);
const zonesText = existsSync(join(root, 'zones.yaml')) ? readFileSync(join(root, 'zones.yaml'), 'utf8') : '';
zonesText.includes('@<owner>') ? bad('zones.yaml still has @<owner>', 'node tools/kit/setup.mjs') : ok('zones.yaml owners set');
const co = spawnSync(process.execPath, [join(root, 'tools/kit/zones.mjs'), 'codeowners', '--check', '.github/CODEOWNERS'], { cwd: root, encoding: 'utf8' });
co.status === 0 ? ok('CODEOWNERS matches zones.yaml') : bad('CODEOWNERS does not match zones.yaml', 'node tools/kit/zones.mjs codeowners --write');
const v = cfg.verify ?? {};
const appSteps = ['install', 'typecheck', 'testsAll', 'lintAll'].filter((k) => typeof v[k] === 'string' && !isUnset(v[k]));
appSteps.length ? ok(`verify runs: ${appSteps.join(', ')}`) : warn('no app checks in kit.config.json yet', 'Once the app exists, /kickoff (or you) fills in install, typecheck, tests and lint.');
cfg.aiReview === 'off' ? warn('AI review is off', 'Set "aiReview": "required" in tools/kit/kit.config.json and add a secret (docs/github-setup.md).') : ok('AI review required on yellow and red changes');
const origin = git(root, ['remote', 'get-url', 'origin']);
origin ? ok(`origin ${origin.replace(/\/\/[^@/]*@/, '//')}`) : warn('no origin remote', 'git remote add origin https://github.com/<owner>/<repo>.git');
const slug = origin?.match(/github\.com[:/](.+?)(?:\.git)?$/)?.[1];
if (slug && gh) {
  const rulesets = run('gh', ['api', `repos/${slug}/rulesets`, '--jq', '.[].name']);
  if (rulesets === null) warn('could not read the rulesets', 'Check with the owner login: GH_CONFIG_DIR=~/.config/gh-owner gh api repos/<repo>/rulesets');
  else if (!rulesets.split('\n').includes('main-gate')) warn('main is not protected yet', `GH_CONFIG_DIR=~/.config/gh-owner bash tools/kit/github/apply.sh ${slug} ${cfg.bot || '--solo'}`);
  else ok(`rulesets: ${rulesets.split('\n').join(', ')}`);
}
console.log(rows.join('\n'));
console.log(failed ? `\n${failed} required check(s) failed.` : '\nAll required checks passed.');
process.exit(failed ? 1 : 0);
