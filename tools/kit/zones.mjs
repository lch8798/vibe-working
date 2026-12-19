#!/usr/bin/env node
// Zones: the color of a change, and CODEOWNERS generated from the red rules of zones.yaml.
// The gate runs main's copy of this file with main's zones.yaml, so a PR cannot change how it is judged.
//
//   node tools/kit/zones.mjs color --base <sha> --head <sha> [--zones zones.yaml]
//        prints "color=<green|yellow|red>" (for $GITHUB_OUTPUT); the reasons go to stderr
//   node tools/kit/zones.mjs codeowners [--zones zones.yaml] [--check .github/CODEOWNERS | --write]
//   node tools/kit/zones.mjs explain <file>...
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git, readYaml, readJson, zoneOf, isPlaceholder, RANK, KIT_DIR, TEST_FILE } from './lib.mjs';

const argv = process.argv.slice(2);
const opt = (f, d) => { const i = argv.indexOf(f); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const say = (s) => process.stderr.write(s + '\n');
const zonesFile = opt('--zones', 'zones.yaml');
if (!existsSync(zonesFile)) { say(`No zones file at ${zonesFile}`); process.exit(2); }
const zones = readYaml(zonesFile, process.cwd()) ?? {};

const WEAKENING = /\.(skip|only)\(|\bx(it|describe|test)\(|@pytest\.mark\.skip|#\[ignore\]|t\.Skip\(|eslint-disable|@ts-(ignore|nocheck|expect-error)|# type: ignore|# noqa|biome-ignore|istanbul ignore|c8 ignore|gitleaks:allow|#\s*nosec\b|pragma: allowlist secret|NOSONAR/;
const oneLine = (x) => String(x ?? '').replace(/\s+/g, ' ').trim();
// The path of a "+++ b/<path>" header: git ends it with a tab when the name has a space, and quotes unusual names.
function headerPath(raw) {
  let p = raw.replace(/\t$/, '');
  if (p.startsWith('"')) { try { p = JSON.parse(p); } catch { /* keep it as it is */ } }
  return p.replace(/^b\//, '');
}

if (argv[0] === 'color') {
  const base = opt('--base'), head = opt('--head');
  if (!base || !head) { say('Usage: zones.mjs color --base <sha> --head <sha>'); process.exit(2); }
  const range = `${base}...${head}`;
  const nameStatus = git(process.cwd(), ['diff', '--name-status', '--no-renames', range]);
  if (nameStatus === null) { say(`git diff failed for ${range}`); process.exit(2); }
  let worst = 'green';
  let pathRed = false;
  const raise = (c, why) => { if (RANK[c] > RANK[worst]) worst = c; say(`${c}\t${why}`); };
  for (const line of nameStatus.split('\n').filter(Boolean)) {
    const [st, file] = line.split('\t');
    const { color, rule } = zoneOf(zones, file);
    if (color === 'red') pathRed = true;
    raise(color, `${file} (${oneLine(rule.why)})`);
    if (st === 'D' && TEST_FILE.test(file)) raise('yellow', `${file}: a test file is deleted (possible weakening)`);
  }
  // Added lines per file, as text: a .gitattributes that marks files binary or gives them a diff driver hides nothing.
  const diff = git(process.cwd(), ['diff', '--no-color', '--no-renames', '--text', '--no-ext-diff', '--no-textconv', '-U0', range]);
  if (diff === null) { say(`git diff failed for ${range}`); process.exit(2); }
  const added = new Map();
  let cur = null;
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) cur = null;
    else if (l.startsWith('+++ ')) cur = l === '+++ /dev/null' ? null : headerPath(l.slice(4));
    else if (cur && l.startsWith('+')) added.set(cur, `${added.get(cur) ?? ''}${l.slice(1)}\n`);
  }
  const contentHits = [];
  for (const rule of zones.red ?? []) {
    const pats = (rule.when_diff_matches ?? []).map((pat) => (pat.startsWith('(?i)') ? new RegExp(pat.slice(4), 'i') : new RegExp(pat)));
    for (const [file, text] of added) {
      if (text.includes('\0')) continue;   // a real binary file
      if (pats.length && !TEST_FILE.test(file) && pats.some((r) => r.test(text))) {   // tests create and drop their own tables
        contentHits.push(file);
        raise('red', `${file}: content rule: ${oneLine(rule.why)}`);
      }
    }
  }
  if (WEAKENING.test([...added.values()].filter((t) => !t.includes('\0')).join('\n'))) raise('yellow', 'adds a skipped test or a disabled check (possible weakening)');
  // GitHub asks for the owner's approval on red paths only (CODEOWNERS). With a bot account, where that approval is
  // enforced, red content in a change without a red path would merge on the AI review alone: stop it here instead.
  let enforced = false;
  try { enforced = Boolean(readJson(join(KIT_DIR, 'kit.config.json')).bot); } catch { /* no config: solo */ }
  if (enforced && contentHits.length && !pathRed) {
    say(`Red content outside red paths: ${[...new Set(contentHits)].join(', ')}. GitHub requires the owner's approval only for files on red paths of zones.yaml. Move this into a red path (for example a migration), or have the owner add its path to the red rules of zones.yaml.`);
    process.stdout.write('color=red\n');
    process.exit(1);
  }
  process.stdout.write(`color=${worst}\n`);
  process.exit(0);
}

if (argv[0] === 'codeowners') {
  const text = codeowners();
  if (argv.includes('--write') || opt('--check')) {
    const file = opt('--check', '.github/CODEOWNERS');
    if (argv.includes('--write')) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      say(`Wrote ${file}`);
      process.exit(0);
    }
    const now = existsSync(file) ? readFileSync(file, 'utf8') : '';
    if (now !== text) { say(`${file} does not match zones.yaml. Regenerate it: node tools/kit/zones.mjs codeowners --write`); process.exit(1); }
    say('CODEOWNERS matches zones.yaml');
    process.exit(0);
  }
  process.stdout.write(text);
  process.exit(0);
}

if (argv[0] === 'explain') {
  const files = argv.slice(1).filter((x, i, all) => !x.startsWith('--') && all[i - 1] !== '--zones');
  if (!files.length) { say('Usage: zones.mjs explain <file>...'); process.exit(2); }
  for (const f of files) {
    const { color, rule } = zoneOf(zones, f.replace(/^\.\//, ''));
    const owners = rule.owner ? ` Owner: ${(zones.owners?.[rule.owner] ?? []).join(' ') || rule.owner}.` : '';
    const why = String(rule.why ?? '').replace(/\s+/g, ' ');
    const instead = rule.instead ? ` Instead: ${String(rule.instead).replace(/\s+/g, ' ')}` : '';
    process.stdout.write(`${f}: ${color}. ${why}${instead}${owners}\n`);
  }
  process.exit(0);
}

say('Usage: zones.mjs color --base <sha> --head <sha> | codeowners [--check <file> | --write] | explain <file>...');
process.exit(2);

// CODEOWNERS uses gitignore-style paths: a leading / anchors at the root, a name without a slash matches at any depth.
function toOwnersPaths(g) {
  return expandBraces(g).map((p) => {
    if (p.startsWith('**/')) {
      const rest = p.slice(3);
      if (rest.endsWith('/**') && !rest.slice(0, -3).includes('/')) return rest.slice(0, -3) + '/';
      return rest.includes('/') ? p : rest;
    }
    return '/' + (p.endsWith('/**') ? p.slice(0, -3) + '/' : p);
  });
}
function expandBraces(g) {
  const m = g.match(/\{([^{}]*)\}/);
  if (!m) return [g];
  return m[1].split(',').flatMap((alt) => expandBraces(g.replace(m[0], alt)));
}
function codeowners() {
  const owners = zones.owners ?? {};
  const ready = (list) => list.length > 0 && !list.some(isPlaceholder);
  const lines = [
    '# Generated from the red rules of zones.yaml: node tools/kit/zones.mjs codeowners --write',
    '# Do not edit by hand. The gate checks that this file matches zones.yaml.',
  ];
  let pending = false;
  for (const rule of zones.red ?? []) {
    const who = owners[rule.owner] ?? owners.platform ?? [];
    for (const g of (rule.paths ?? []).filter((p) => !isPlaceholder(p))) {
      for (const p of toOwnersPaths(g)) {
        if (ready(who)) lines.push(`${p} ${who.join(' ')}`);
        else { lines.push(`# ${p} (owner not set)`); pending = true; }
      }
    }
  }
  const platform = owners.platform ?? [];
  // Last line wins: CODEOWNERS and the workflows always belong to the platform owner.
  for (let i = lines.length - 1; i >= 2; i--) if (/^(# )?\/\.github\/ /.test(lines[i])) lines.splice(i, 1);
  if (ready(platform)) lines.push(`/.github/ ${platform.join(' ')}`);
  else { lines.push('# /.github/ (owner not set)'); pending = true; }
  if (pending) lines.splice(2, 0, '# Owners are not set yet. Run: node tools/kit/setup.mjs');
  return lines.join('\n') + '\n';
}
