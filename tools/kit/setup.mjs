#!/usr/bin/env node
// First-time setup of a repository made from this template. Safe to run again.
//   node tools/kit/setup.mjs                                  asks for what it needs
//   node tools/kit/setup.mjs --owner <login> [--bot <login> | --solo] [--name "Product name"]
// It installs the kit, writes the owner (and bot) into kit.config.json and zones.yaml, names the product
// in product/brief.md, and regenerates .github/CODEOWNERS. It never pushes and never touches GitHub settings.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { join } from 'node:path';
import { checkoutOf, git, isUnset } from './lib.mjs';

const argv = process.argv.slice(2);
const opt = (f) => { const i = argv.indexOf(f); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined; };
const here = checkoutOf(process.cwd());
if (!here) { console.error('Run this inside your repository.'); process.exit(1); }
const root = here.top;
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 20)) { console.error(`Node.js 22.20 or newer is needed (this is ${process.versions.node}).`); process.exit(1); }

if (!existsSync(join(root, 'tools/kit/node_modules/yaml'))) {
  console.log('Installing the kit (tools/kit)...');
  const r = spawnSync('npm', ['ci', '--prefix', 'tools/kit', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) { console.error('npm ci failed. Check your network and Node.js, then run this again.'); process.exit(1); }
}

const cfgFile = join(root, 'tools/kit/kit.config.json');
const cfg = JSON.parse(readFileSync(cfgFile, 'utf8'));
const remoteOwner = (git(root, ['remote', 'get-url', 'origin']) ?? '').match(/github\.com[:/]([^/]+)\//)?.[1];
const tty = process.stdin.isTTY && !argv.includes('--yes');
const rl = tty ? createInterface({ input: process.stdin, output: process.stdout }) : null;
async function ask(question, fallback) {
  if (!rl) return fallback ?? '';
  const a = (await rl.question(`${question}${fallback ? ` [${fallback}]` : ''}: `)).trim();
  return a || fallback || '';
}

const currentOwner = !isUnset(cfg.owner) && cfg.owner ? cfg.owner : undefined;
const owner = (opt('--owner') ?? await ask('Your GitHub login (the owner who approves and merges)', currentOwner ?? remoteOwner)).replace(/^@/, '');
if (!LOGIN.test(owner)) { console.error(`Not a GitHub login: "${owner}"`); process.exit(1); }
let bot = argv.includes('--solo') ? '' : opt('--bot');
if (bot === undefined) bot = await ask("The agent's bot account login (leave empty for solo mode; see docs/github-setup.md)", cfg.bot || '');
bot = String(bot).replace(/^@/, '');
if (bot && !LOGIN.test(bot)) { console.error(`Not a GitHub login: "${bot}"`); process.exit(1); }
if (bot && bot.toLowerCase() === owner.toLowerCase()) { console.error('The bot must be a different account from the owner.'); process.exit(1); }
const name = opt('--name') ?? await ask('Product name (for product/brief.md, optional)', '');
rl?.close();

cfg.owner = owner;
cfg.bot = bot;
writeFileSync(cfgFile, JSON.stringify(cfg, null, 2) + '\n');

const zonesFile = join(root, 'zones.yaml');
const zones = readFileSync(zonesFile, 'utf8');
const updated = zones.replaceAll('"@<owner>"', `"@${owner}"`);
if (updated !== zones) writeFileSync(zonesFile, updated);

const brief = join(root, 'product/brief.md');
if (name && existsSync(brief)) {
  const text = readFileSync(brief, 'utf8');
  if (text.startsWith('# <Product name>')) writeFileSync(brief, text.replace('# <Product name>', `# ${name}`));
}

const co = spawnSync(process.execPath, [join(root, 'tools/kit/zones.mjs'), 'codeowners', '--write'], { cwd: root, stdio: 'inherit' });
if (co.status !== 0) process.exit(co.status ?? 1);

const repo = (git(root, ['remote', 'get-url', 'origin']) ?? '').match(/github\.com[:/](.+?)(?:\.git)?$/)?.[1] ?? '<owner>/<repo>';
console.log(`
Done. Owner: @${owner}${bot ? `, bot: @${bot}` : ', solo mode (no bot)'}.
Files changed: tools/kit/kit.config.json, zones.yaml, .github/CODEOWNERS${name ? ', product/brief.md' : ''}.
Owners in zones.yaml can differ per area (billing, data, platform); edit them there and run:
  node tools/kit/zones.mjs codeowners --write

Next:
  1. Commit and push this setup yourself (main has no protection yet):
       git add -A && git commit -m "Set up vibe-working" && git push
  2. Protect main (as the owner):
       GH_CONFIG_DIR=~/.config/gh-owner bash tools/kit/github/apply.sh ${repo} ${bot || '--solo'}
  3. Check everything: node tools/kit/doctor.mjs
  4. Start Claude Code here and plan the product: claude, then /plan-product
`);
