#!/usr/bin/env node
// Trace check: keeps the product docs, the specs and the tests pointing at each other.
// The source of truth for "what exists now" is openspec/specs/ (the specs on main).
//  1. Every business rule (a requirement named POL-<AREA>-<NNN>) has a test with that id in its name.
//     Only test names count (a title such as test('POL-BILL-001 ...'), or a test function such as
//     TestPOL_BILL_001_Refund or test_pol_bill_001_refund): an id in a comment, a helper or a skipped test proves nothing.
//  2. Every "policy: POL-..." comment in code, and every policy a screen of product/screens.yaml marks,
//     names a requirement that exists.
//  3. Every scenario of a flow spec has a test of the same name in tests/flows/<flow id>.spec.*
//  4. product/flows.yaml steps name screens and screen states that exist in product/screens.yaml,
//     and its policies exist.
//  5. A change whose tasks are all checked off has been archived.
// 1 and 3 look only at archived requirements (openspec/specs/). 2 and 4 also accept requirements
// of changes still in progress (openspec/changes/).
// A folder with its own openspec/ (such as an example) is a project of its own: its files are traced
// when the check runs inside it, never from here.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { git, readYaml, TEST_FILE } from './lib.mjs';

const root = process.cwd();
const specs = join(root, 'openspec/specs');
const read = (p) => readFileSync(join(root, p), 'utf8');
const dirs = (p) => (existsSync(p) ? readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);

// Reads requirement and scenario names only (OpenSpec keeps these headings in English).
function parse(file) {
  const reqs = [];
  let cur = null;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const r = line.match(/^### Requirement:\s*(.+?)\s*$/);
    const s = line.match(/^#### Scenario:\s*(.+?)\s*$/);
    if (r) reqs.push((cur = { name: r[1], id: (r[1].match(/^(POL-[A-Z0-9]+-\d{3})\b/) ?? [])[1], scenarios: [] }));
    else if (s && cur) cur.scenarios.push(s[1]);
  }
  return reqs;
}

// Comments become blanks (strings stay, so a "//" inside a title is kept).
function uncomment(f, text) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  if (/\.(py|rb|exs?)$/.test(f)) {
    return text.replace(/("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|#[^\n]*/g, (m, str) => str ?? blank(m));
  }
  return text.replace(/(`(?:\\[\s\S]|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, str) => str ?? blank(m));
}

// The names of the tests a file defines, in the common test frameworks. Skipped tests are left out.
function testTitles(f, text) {
  const src = uncomment(f, text);
  const out = [];
  const each = (re, fn) => { for (const m of src.matchAll(re)) fn(m); };
  const ident = (name) => out.push(name.replace(/^test_?/i, ''));
  // JavaScript and TypeScript (Jest, Vitest, Mocha, node:test, Playwright), Dart, Pest: test('name'), it.each(t)('name')
  each(/(?<![\w.$])(?:test|it|describe|context|suite|specify|scenario|feature|group)((?:\.\w+|\([^()]*\))*)\s*\(\s*(['"`])((?:\\[\s\S]|(?!\2)[^\\])*)\2/g,
    (m) => { if (!/\.(skip|todo|fixme)\b/.test(m[1])) out.push(m[3]); });
  // Ruby (RSpec, Minitest), Elixir (ExUnit): it "name" do
  each(/^[ \t]*(?:it|test|describe|context|scenario|feature|specify)[ \t]+(['"])((?:\\.|(?!\1)[^\\])*)\1/gm, (m) => out.push(m[2]));
  // Go: func TestPOL_BILL_001_Refund(t *testing.T), t.Run("POL-BILL-001 ...", ...)
  each(/\bfunc\s+(Test\w+)\s*\(/g, (m) => ident(m[1]));
  each(/\.Run\(\s*(["`])((?:\\.|(?!\1)[^\\])*)\1/g, (m) => out.push(m[2]));
  // Python (pytest, unittest), Swift (XCTest), PHP (PHPUnit): def test_pol_bill_001_refund(, func testPOL_BILL_001(
  each(/\b(?:def|func|function)\s+(test\w*)\s*\(/gi, (m) => ident(m[1]));
  // Rust: #[test] fn pol_bill_001_refund()
  each(/((?:#\[[^\]]*\]\s*)+)(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/g, (m) => {
    if (/#\[[\w:]*test[\w:]*(\(|\])/.test(m[1]) && !/#\[ignore/.test(m[1])) ident(m[2]);
  });
  // JVM, .NET and Swift Testing: @DisplayName("name"), DisplayName = "name", @Test("name"), fun `name`()
  each(/(?:@DisplayName\(|DisplayName\s*=|@Test\()\s*"((?:\\.|[^"\\])*)"/g, (m) => out.push(m[1]));
  each(/\bfun\s+`([^`]+)`/g, (m) => out.push(m[1]));
  // JVM and .NET test methods: @Test void pol_bill_001_refund(), [Fact] public void Pol_Bill_001_Refund()
  each(/(?:@Test\b|\[(?:Fact|Theory|Test|TestMethod|TestCase)\b[^\]]*\])\s*(?:(?:@\w+(?:\([^)]*\))?|\[[^\]]*\])\s*)*(?:(?:public|internal|private|async|static|override)\s+)*(?:void|fun|Task|[\w<>]+)\s+(\w+)\s*\(/g,
    (m) => ident(m[1]));
  return out;
}
// A requirement id inside a test name, in any case, with - or _ between its parts.
const names = (title, id) => new RegExp(`(?<![A-Z0-9])${id}(?![0-9])`).test(title.toUpperCase().replaceAll('_', '-'));

const listed = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
if (listed === null) { console.error('trace: run inside a git repository'); process.exit(2); }
const all = [...new Set(listed.split('\0').filter(Boolean))].filter((f) => existsSync(join(root, f)));
const nested = [...new Set(all.map((f) => f.match(/^(.+?\/)openspec\//)?.[1]).filter(Boolean))];
const files = all.filter((f) => !nested.some((d) => f.startsWith(d)));
const isTest = (f) => TEST_FILE.test(f);
const tests = files.filter(isTest).map((f) => ({ f, titles: testTitles(f, read(f)) }));
const code = files.filter((f) => !isTest(f) && /\.(c|m)?[jt]sx?$|\.(py|go|rs|rb|java|kt|swift|cs|php|ex|exs|dart)$/.test(f));
const problems = [];

const policies = new Map();
for (const area of dirs(join(specs, 'policies'))) {
  const f = join(specs, 'policies', area, 'spec.md');
  if (!existsSync(f)) continue;
  for (const r of parse(f)) {
    if (!r.id) { problems.push(`policies/${area}: requirement "${r.name}" must start with POL-<AREA>-<three digits>`); continue; }
    policies.set(r.id, area);
    if (!tests.some((t) => t.titles.some((title) => names(title, r.id)))) problems.push(`${r.id} (policies/${area}) has no test with its id in the name`);
  }
}

const planned = new Set(policies.keys());   // archived requirements plus those of changes in progress
const changes = join(root, 'openspec/changes');
for (const ch of dirs(changes).filter((d) => d !== 'archive')) {
  for (const area of dirs(join(changes, ch, 'specs', 'policies'))) {
    const f = join(changes, ch, 'specs', 'policies', area, 'spec.md');
    if (existsSync(f)) for (const r of parse(f)) if (r.id) planned.add(r.id);
  }
  const tasks = join(changes, ch, 'tasks.md');   // `openspec archive -y` archives unfinished work too, so only finished changes are flagged
  if (existsSync(tasks)) {
    const text = readFileSync(tasks, 'utf8');
    const open = (text.match(/^\s*- \[ \]/gm) ?? []).length;
    const done = (text.match(/^\s*- \[[xX]\]/gm) ?? []).length;
    if (done > 0 && open === 0) problems.push(`change ${ch} has every task checked but is not archived. After rebasing on main: openspec archive ${ch} -y`);
  }
}

for (const f of code) {
  for (const m of read(f).matchAll(/policy:\s*(POL-[A-Z0-9]+-\d{3})/g)) {
    if (!planned.has(m[1])) problems.push(`${f}: "policy: ${m[1]}" names a requirement that is neither in the specs nor in a change in progress`);
  }
}

for (const flow of dirs(join(specs, 'flows'))) {
  const f = join(specs, 'flows', flow, 'spec.md');
  if (!existsSync(f)) continue;
  const t = tests.find((x) => new RegExp(`(^|/)tests/flows/${flow}\\.spec\\.[cm]?[jt]sx?$`).test(x.f));
  for (const r of parse(f)) {
    for (const s of r.scenarios) {
      if (!t) { problems.push(`flow ${flow}: no test file at tests/flows/${flow}.spec.ts`); break; }
      if (!t.titles.some((title) => title.includes(s))) problems.push(`flow ${flow}: scenario "${s}" has no test of that name in ${t.f}`);
    }
  }
}

const yamlAt = (p) => (existsSync(join(root, p)) ? readYaml(join(root, p), root) : null);
const screens = yamlAt('product/screens.yaml');
const flows = yamlAt('product/flows.yaml');
// Screens are read as data, so a commented-out example marks nothing.
function marked(node, out = []) {
  if (Array.isArray(node)) for (const x of node) marked(x, out);
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === 'policy' || k === 'policies') out.push(...[v].flat().filter((x) => typeof x === 'string'));
      else marked(v, out);
    }
  }
  return out;
}
for (const id of marked(screens)) {
  if (!planned.has(id)) problems.push(`product/screens.yaml: "policy: ${id}" names a requirement that is neither in the specs nor in a change in progress`);
}
if (flows) {
  const states = new Map((Array.isArray(screens) ? screens : []).map((s) => [s.id, new Set((s.states ?? []).map((x) => x.name))]));
  for (const fl of flows.flows ?? []) {
    for (const st of fl.steps ?? []) {
      if (!states.has(st.screen)) { problems.push(`flow ${fl.id}: step screen ${st.screen} is not in product/screens.yaml`); continue; }
      for (const s of st.states ?? []) {
        if (!states.get(st.screen).has(s)) problems.push(`flow ${fl.id}: ${st.screen} has no state "${s}" in product/screens.yaml`);
      }
    }
    for (const p of fl.policies ?? []) if (!planned.has(p)) problems.push(`flow ${fl.id}: policy ${p} is neither in the specs nor in a change in progress`);
  }
}

if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log(`trace passed: ${policies.size} policies, ${dirs(join(specs, 'flows')).length} flows`);
