import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { KIT, ROOT, sandbox, git, repo, sh, write } from './helpers.mjs';

const WORK = join(KIT, 'work.mjs');
const TODAY = '2027-03-01';
let box, n = 0;
before(() => { box = sandbox(); });
after(() => box.cleanup());

const rule = (max) => `## Requirements

### Requirement: POL-CREDIT-001 Credits are bought in steps of 10
A purchase SHALL be at least 10 and at most ${max} credits. 10 credits cost 1,000원.

#### Scenario: Over the maximum
- **WHEN** a customer enters more
- **THEN** the pay button is off
`;
const base = {
  'openspec/specs/policies/credit/spec.md': rule('1,000'),
  'product/flows.yaml': 'flows:\n  - id: topup\n    status: done\n  - id: refund\n    status: in-progress\n',
  'product/screens.yaml': '- id: SCR-TOPUP\n  states:\n    - { name: default }\n    - { name: loading }\n',
  'product/data.yaml': 'contracts:\n  - name: money-unit\n    value: Whole won\n',
  'work/facts/claims.yaml': 'claims:\n  - id: CLM-001\n    say: "Shops finish 30% sooner"\n    because: "Timed with 6 shops: docs/timing.md"\n    until: 2027-06-30\n',
  'docs/timing.md': 'Six shops, one clock.\n',
  'work/facts/metrics.yaml': 'metrics: []\n',
  'work/facts/voice.md': '---\navoid:\n  "guaranteed": "a legal promise"\n  "smart": "say what it does"\nfine: [smartphone]\n---\n# How we sound\n',
  'work/facts/company.md': '---\ncontacts: ["help@shop.co.kr", "02-123-4567"]\n---\n# The company\n',
  'work/marketing/PLAYBOOK.md': '---\ntitle: Marketing\ndoes: x\nowner: "@mina"\nkinds:\n  ad:\n    what: Ad text\n    goes_out: true\n    sections: { Text: The words, Where: The place }\n---\n# Marketing\n',
  'work/planning/PLAYBOOK.md': '---\ntitle: Planning\ndoes: x\nkinds:\n  meeting:\n    what: Minutes\n    dated: true\n    sections: { Decisions: One line each }\n---\n# Planning\n',
  'work/design/PLAYBOOK.md': '---\ntitle: Design\ndoes: x\nkinds:\n  screens:\n    what: Screens\n    folder: true\n    needs: [screens]\n    sections: { Goal: What }\n  asset:\n    what: A banner\n    folder: true\n    goes_out: true\n    sections: { Text: The words, Where: The place }\n---\n# Design\n',
};
// The tool reads files git knows or could add, so nothing has to be committed.
function project(files = {}) {
  const root = join(box.dir, `w${n++}`);
  git(box.dir, box.env, 'init', '-q', root);
  write(root, { ...base, ...files });
  return root;
}
const work = (root, ...args) => sh(root, { ...box.env, KIT_TODAY: TODAY }, process.execPath, [WORK, ...args]);
const passes = (r) => assert.equal(r.status, 0, r.stderr);
const fails = (r, re) => { assert.notEqual(r.status, 0, r.stdout); assert.match(r.stderr, re); };

// A piece as an agent leaves it. `body` fills the two sections of an ad.
const ad = ({ status = 'ready', uses = [], text = 'Buy credits in steps of ten.', more = '' } = {}) => `---
kind: ad
title: Launch
owner: "@mina"
status: ${status}
uses: [${uses.join(', ')}]
${status === 'draft' ? '' : `ok: { by: mina, on: ${TODAY} }\n`}${more}---

## Text
${text}

## Where
The shop owners' newsletter
`;
const AD = 'work/marketing/launch.md';
// The check of a project with this ad in it, after a person's yes.
const checked = (text, files = {}) => {
  const root = project({ [AD]: text, ...files });
  work(root, 'confirm', AD);
  return work(root, 'check');
};

test('new writes a piece with the sections of its playbook, and says what it cannot make', () => {
  const root = project();
  assert.equal(work(root, 'new', 'marketing', 'ad', 'launch').stdout.trim(), AD);
  const text = readFileSync(join(root, AD), 'utf8');
  assert.match(text, /^---\nkind: ad\n/);
  assert.match(text, /owner: "@mina"/);
  assert.match(text, /## Text\n<!-- The words -->/);
  assert.match(work(root, 'areas').stdout, /^marketing: Marketing\. x \(@mina\)\n {2}ad +Ad text \(goes out: a person sends it\)$/m);
  assert.equal(work(root, 'new', 'planning', 'meeting', '주간-회의').stdout.trim(), `work/planning/${TODAY}-주간-회의.md`);
  assert.equal(work(root, 'new', 'design', 'screens', 'topup').stdout.trim(), 'work/design/topup/README.md');
  passes(work(root, 'check'));   // a draft may be unfinished
  assert.match(work(root, 'board').stdout, /Drafts:\n(?:.*\n)*.*launch\.md: no title yet \(@mina\)/);
  fails(work(root, 'new', 'marketing', 'ad', 'launch'), /is there already/);
  fails(work(root, 'new', 'cooking', 'ad', 'x'), /Areas: design, marketing, planning/);
  fails(work(root, 'new', 'marketing', 'poem', 'x'), /Marketing makes: ad/);
  fails(work(root, 'new', 'marketing', 'ad', 'Bad Name'), /lowercase words/);
});

test('a finished piece has every section, a yes from a person, and facts someone compared', () => {
  const root = project({ [AD]: ad({ uses: ['POL-CREDIT-001'] }) });
  fails(work(root, 'check'), /relies on POL-CREDIT-001, but nobody compared them yet/);
  passes(work(root, 'confirm', AD));
  passes(work(root, 'check'));
  fails(work(project({ [AD]: ad({ text: '<!-- later -->' }) }), 'check'), /section "Text" is empty/);
  fails(work(project({ [AD]: ad().replace(/ok: .*\n/, '') }), 'check'), /names the person who read it and said yes/);
  fails(work(project({ [AD]: ad().replace('title: Launch', 'title: ""').replace('"@mina"', '""') }), 'check'), /has no title\n.*has no owner/);
  fails(work(project({ [AD]: ad().replace('## Where', 'Where') }), 'check'), /has no section "Where"/);
  passes(checked(ad().replace('## Text', '## 글').replace('## Where', '## 어디에')));   // headings in the language of the person
  fails(checked(ad({ text: '' }).replace('## Text', '## 글').replace('## Where', '## 어디에')), /section "Text" is empty/);
  fails(work(project({ [AD]: ad({ uses: ['POL-CREDIT-009'] }) }), 'check'), /uses POL-CREDIT-009, which is not/);
  fails(work(project({ [AD]: ad({ status: 'done' }) }), 'check'), /status is one of/);
  fails(work(project({ [AD]: '# Just text\n' }), 'check'), /has no header/);
  passes(work(project({ [AD]: ad({ status: 'draft', text: '' }) }), 'check'));
});

test('when a rule changes, every text that relies on it is named until someone reads it again', () => {
  const root = project({ [AD]: ad({ uses: ['POL-CREDIT-001'] }) });
  work(root, 'confirm', AD);
  write(root, { 'openspec/specs/policies/credit/spec.md': rule('5,000') });
  fails(work(root, 'check'), /launch\.md: POL-CREDIT-001 changed since this text was checked \(openspec\/specs\/policies\/credit\/spec\.md\)/);
  assert.match(work(root, 'board').stdout, /Says something that changed or is over:\n {2}work\/marketing\/launch\.md: POL-CREDIT-001/);
  symlinkSync('../work', join(root, 'product/work'));   // git lists a linked folder like a file (.claude/skills/ has some)
  const uses = work(root, 'uses', 'POL-CREDIT-001');
  passes(uses);
  assert.match(uses.stdout, /launch\.md: Marketing, ready, @mina/);
  passes(work(root, 'confirm', AD));
  passes(work(root, 'check'));
  // A retired text is a record of its time.
  write(root, { [AD]: ad({ status: 'retired', uses: ['POL-CREDIT-001'] }), 'openspec/specs/policies/credit/spec.md': rule('9,000') });
  passes(work(root, 'check'));
});

test('a text that goes out does not change after a yes without the person hearing of it', () => {
  const put = `out: { on: ${TODAY}, where: "https://example.com/post" }\n`;
  const root = project({ [AD]: ad() });
  fails(work(root, 'check'), /nobody confirmed this version yet/);
  passes(work(root, 'confirm', AD));
  passes(work(root, 'check'));
  const reword = () => { const t = readFileSync(join(root, AD), 'utf8'); write(root, { [AD]: t.replace(/Buy .*/, (s) => `${s} Today.`) }); };
  reword();
  fails(work(root, 'check'), /the text changed after mina said yes/);
  passes(work(root, 'confirm', AD));
  passes(work(root, 'check'));
  // It is out: the live copy still says the old words, so a person has to put the new ones up.
  write(root, { [AD]: readFileSync(join(root, AD), 'utf8').replace('status: ready\n', `status: out   # sent\n${put}`) });
  passes(work(root, 'confirm', AD));
  assert.match(readFileSync(join(root, AD), 'utf8'), /^status: out/m);
  reword();
  assert.match(work(root, 'confirm', AD).stdout, /"ready" again: a person puts this version up \(https:\/\/example\.com\/post\)/);
  assert.match(readFileSync(join(root, AD), 'utf8'), /^status: ready/m);
  passes(work(root, 'check'));
  assert.match(work(root, 'board').stdout, /Ready, a person sends it:\n.*Launch \(@mina\), in place of what is at https:\/\/example\.com\/post/);
  fails(work(root, 'confirm', 'work/facts/voice.md'), /is not a piece of an area/);
});

test('an old yes does not cover new words, and the version that is out stays in sight while a new one is written', () => {
  const root = project({ [AD]: ad({ status: 'out', uses: ['POL-CREDIT-001'], more: 'out: { on: 2027-02-01, where: "https://example.com/home" }\n' }).replace(`on: ${TODAY}`, 'on: 2027-02-01') });
  const change = (from, to) => write(root, { [AD]: readFileSync(join(root, AD), 'utf8').replace(from, to) });
  passes(work(root, 'confirm', AD));
  passes(work(root, 'check'));
  change('in steps of ten', 'ten at a time');
  fails(work(root, 'confirm', AD), /has new words since mina said yes on 2027-02-01\. Show them this version/);
  // A draft of the next version: comparing its facts again does not turn the old yes into a new one.
  change('status: out', 'status: draft');
  passes(work(root, 'confirm', AD));
  assert.match(work(root, 'board').stdout, /Drafts:\n.*Launch \(@mina\)\. The last version is at https:\/\/example\.com\/home/);
  change('status: draft', 'status: ready');
  fails(work(root, 'check'), /the text changed after mina said yes/);
  fails(work(root, 'confirm', AD), /Show them this version/);
  change('ok: { by: mina, on: 2027-02-01 }', `ok: { by: mina, on: ${TODAY} }`);
  passes(work(root, 'confirm', AD));
  passes(work(root, 'check'));
  // The rule changes while a draft is open: people still read the last version.
  change('status: ready', 'status: draft');
  write(root, { 'openspec/specs/policies/credit/spec.md': rule('9,000') });
  const r = work(root, 'check');
  passes(r);
  assert.match(r.stdout + r.stderr, /POL-CREDIT-001 changed since this text was checked .* the last version is still at https:\/\/example\.com\/home/);
  assert.match(work(root, 'board').stdout, /Says something that changed or is over:\n.*launch\.md: POL-CREDIT-001 changed/);
});

test('a translation follows its original, and pieces cannot be each other\'s proof', () => {
  const EN = 'work/marketing/launch.en.md';
  const root = project({ [AD]: ad({ uses: ['CLM-001'], text: 'Shops finish 30% sooner.' }) });
  assert.equal(work(root, 'new', 'marketing', 'ad', 'launch.en').stdout.trim(), EN);
  write(root, { [EN]: ad({ uses: [AD], text: 'Finish 30% sooner.' }) });
  passes(work(root, 'confirm', AD, EN));
  passes(work(root, 'check'));   // the 30% is backed by what backs the original
  assert.match(work(root, 'check').stdout, /2 pieces and 0 projects in 3 areas\. Rules, claims and metrics to rely on: 3\n/);
  assert.match(work(root, 'uses', AD).stdout, /launch\.en\.md: Marketing, ready, @mina/);
  const put = (file, from, to) => write(root, { [file]: readFileSync(join(root, file), 'utf8').replace(from, to) });
  put(AD, 'Shops finish', 'Shops now finish');
  passes(work(root, 'confirm', AD));
  fails(work(root, 'check'), /^work\/marketing\/launch\.en\.md: work\/marketing\/launch\.md changed since this text was checked/m);
  passes(work(root, 'confirm', EN));
  passes(work(root, 'check'));
  put(AD, 'status: ready', 'status: draft');
  fails(work(root, 'check'), /launch\.en\.md: is made from work\/marketing\/launch\.md, which is "draft"/);
  put(AD, 'status: draft', 'status: retired');
  fails(work(root, 'check'), /launch\.en\.md: is made from work\/marketing\/launch\.md, which is retired\. Is this one over too\?/);
  // An invented number does not become true because two texts repeat it.
  const other = project({ [AD]: ad({ uses: [EN], text: 'Finish 80% sooner.' }), [EN]: ad({ uses: [AD], text: 'Finish 80% sooner.' }) });
  passes(work(other, 'confirm', AD, EN));
  fails(work(other, 'check'), /launch\.md: is its own source/);
});

test('started by a hook of git in a workspace, the check leaves the settings of the repository alone', () => {
  const root = repo(box, 'hooked', { ...base, 'work/marketing/plan.md': '# no header\n' });   // main has a problem, so the check looks at main in a folder of its own
  const space = join(box.dir, 'hooked-space'), config = () => readFileSync(join(root, '.git/config'), 'utf8'), had = config();
  git(root, box.env, 'worktree', 'add', '-q', '-b', 'space', space);
  write(space, { 'docs/x.md': 'x\n' });
  git(space, box.env, 'add', '-A');
  write(root, { '.git/hooks/pre-commit': `#!/bin/sh\nKIT_TODAY=${TODAY} exec "${process.execPath}" "${WORK}" check\n` });
  sh(root, box.env, 'chmod', ['+x', '.git/hooks/pre-commit']);
  const r = sh(space, box.env, 'git', ['commit', '-m', 'x']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout + r.stderr, /main has this already, it does not stop you: work\/marketing\/plan\.md: has no header/);
  assert.equal(config(), had);
});

test('what main has wrong already stops nobody else, and a change answers for what it touches', () => {
  const SPEC = 'openspec/specs/policies/credit/spec.md';
  const STALE = /launch\.md: POL-CREDIT-001 changed since this text was checked/;
  const root = repo(box, 'together', { ...base, [AD]: ad({ uses: ['POL-CREDIT-001'] }) });
  const commit = (name) => { git(root, box.env, 'add', '-A'); git(root, box.env, 'commit', '-q', '-m', name); return git(root, box.env, 'rev-parse', 'HEAD'); };
  passes(work(root, 'confirm', AD));
  const old = commit('the ad');
  git(root, box.env, 'push', '-q');
  git(root, box.env, 'switch', '-q', '-c', 'raise');
  write(root, { [SPEC]: rule('9,000') });
  fails(work(root, 'check'), STALE);   // whoever changes the rule sees to the texts
  // Two people merged the rule and the ad on the same day, so nobody was told: now main has the problem.
  git(root, box.env, 'switch', '-q', 'main');
  commit('the rule');
  git(root, box.env, 'push', '-q');
  fails(work(root, 'check'), STALE);   // a look at main itself
  git(root, box.env, 'switch', '-q', '-c', 'weekly');
  const fresh = work(root, 'check');   // before the first change nothing here is this person's to fix
  passes(fresh);
  assert.match(fresh.stdout, /^main has this already, it does not stop you: work\/marketing\/launch\.md: POL-CREDIT-001 changed/m);
  write(root, { 'work/planning/2027-03-01-weekly.md': '---\nkind: meeting\ntitle: Weekly\nowner: "@mina"\nstatus: ready\nok: { by: mina, on: 2027-03-01 }\n---\n\n## Decisions\nNone.\n' });
  const mine = work(root, 'check');
  passes(mine);
  assert.match(mine.stdout, /^main has this already, it does not stop you: work\/marketing\/launch\.md: POL-CREDIT-001 changed/m);
  assert.match(work(root, 'board', '@mina').stdout, STALE);
  assert.doesNotMatch(mine.stdout + work(root, 'board', '@mina').stdout, /\[[0-9a-f]{8}\]/);   // the fingerprints are for the tool
  write(root, { [SPEC]: rule('20,000') });
  fails(work(root, 'check'), STALE);   // the rule changed once more: that is this change's to see to
  git(root, box.env, 'checkout', '-q', '--', SPEC);
  // The gate looks at the merge with the newest main, whatever commit the pull request started from.
  const head = commit('the minutes');
  git(root, box.env, 'switch', '-q', '--detach', 'main');
  git(root, box.env, 'merge', '-q', '--no-ff', '-m', 'merge', 'weekly');
  const gate = (more) => sh(root, { ...box.env, KIT_TODAY: TODAY, BASE_SHA: old, HEAD_SHA: head, ...more }, process.execPath, [WORK, 'check']);
  passes(gate());
  fails(gate({ HEAD_SHA: old }), STALE);
  git(root, box.env, 'switch', '-q', 'weekly');
  // Its own problems still count, and so does every text it touches.
  write(root, { 'work/planning/2027-03-01-weekly.md': '# no header\n' });
  fails(work(root, 'check'), /^work\/planning\/2027-03-01-weekly\.md: has no header.*$(?![\s\S]*launch)/m);
  git(root, box.env, 'checkout', '-q', '--', '.');
  // A playbook that asks for more: the board of whoever decides about a text says what it lacks now.
  write(root, { 'work/marketing/PLAYBOOK.md': base['work/marketing/PLAYBOOK.md'].replace('Where: The place', 'Where: The place, Until: The last day') });
  assert.match(work(root, 'board', '@mina').stdout, /Does not pass the check:\n {2}work\/marketing\/launch\.md: has no section "Until"/);
  git(root, box.env, 'checkout', '-q', '--', '.');
  write(root, { [AD]: readFileSync(join(root, AD), 'utf8').replace('title: Launch', 'title: The launch') });
  fails(work(root, 'check'), STALE);
});

test('uses says how a rule came to be: the changes that touched it, with their reason, and the decisions that name it', () => {
  const change = (id, max, why) => ({ [`openspec/changes/archive/${id}/specs/policies/credit/spec.md`]: rule(max).replace('## Requirements', '## MODIFIED Requirements'), [`openspec/changes/archive/${id}/proposal.md`]: `## Why\n${why}\n\n## What Changes\nThe limit.\n` });
  const root = project({ ...change('2026-05-02-lower-the-limit', '500', 'Someone paid with stolen cards,\nalways the largest amount.'), ...change('2026-08-11-raise-the-limit', '1,000', 'Shops asked for it.'),
    'openspec/changes/archive/2026-06-01-other/specs/policies/credit/spec.md': rule('5').replace('001', '002'), 'docs/adr/0003-limit.md': '# Look at stolen cards before raising it\nPOL-CREDIT-001\n' });
  const { stdout } = work(root, 'uses', 'POL-CREDIT-001');
  assert.match(stdout, /How it came to be:\n {2}2026-05-02 lower-the-limit: A purchase SHALL be at least 10 and at most 500 credits\. .*\n {4}why: Someone paid with stolen cards, always the largest amount\.\n {2}2026-08-11 raise-the-limit: .*1,000 credits.*\n {4}why: Shops asked for it\.\n/);
  assert.match(stdout, /docs\/adr\/0003-limit\.md: Look at stolen cards before raising it/);
  assert.doesNotMatch(stdout, /other/);
});

test('work that comes back is on the board when it is due: from the last one made, or from a date', () => {
  const root = project({
    'work/operations/PLAYBOOK.md': '---\ntitle: Operations\ndoes: x\nowner: "@woo"\nkinds:\n  routine:\n    what: A job that comes back\n    sections: { Steps: Numbered }\n---\n# Operations\n',
    'work/planning/2027-01-31-weekly.md': '---\nkind: meeting\ntitle: January\nowner: "@mina"\nstatus: draft\nuses: []\n---\n\n## Decisions\nNone\n',
  });
  const routine = (name, every) => write(root, { [`work/operations/${name}.md`]: `---\nkind: routine\ntitle: ${name}\nowner: "@woo"\nstatus: ready\nok: { by: woo, on: ${TODAY} }\nuses: []\n${every}\n---\n\n## Steps\n1. Do it.\n` });
  routine('minutes', 'every: month\nmakes: planning/meeting');   // January 31 and a month is February 28: a day late on March 1
  routine('backups', 'every: 2 weeks\nlast: 2027-02-20');
  routine('taxes', 'every: quarter\nlast: 2027-02-20');
  routine('keys', 'every: year');
  routine('refunds', 'every: request');   // starts when somebody asks
  passes(work(root, 'check'));
  const board = work(root, 'board').stdout;
  assert.match(board, /minutes \(@woo\): due 2027-02-28, 1 day late, last 2027-01-31/);
  assert.match(board, /backups \(@woo\): due 2027-03-06, in 5 days, last 2027-02-20/);
  assert.match(board, /keys \(@woo\): due 2027-03-01, today, never done yet/);
  assert.doesNotMatch(board, /taxes|refunds/);
  assert.doesNotMatch(work(root, 'board', '@mina').stdout, /backups/);
  routine('backups', 'every: now and then');
  fails(work(root, 'check'), /backups\.md: "every" is day, week, month, quarter or year/);
});

test('what is only planned does not go out, and a change on its way is pointed out', () => {
  const change = 'openspec/changes/raise/specs/policies/credit/spec.md';
  const out = `out: { on: ${TODAY}, where: "https://example.com/post" }\n`;
  const planned = project({ [change]: rule('5,000').replace('001', '002'), [AD]: ad({ status: 'out', uses: ['POL-CREDIT-002'], more: out }) });
  work(planned, 'confirm', AD);
  fails(work(planned, 'check'), /is out, but POL-CREDIT-002 is only planned \(openspec\/changes\/raise\)/);
  const changing = project({ [change]: rule('5,000'), [AD]: ad({ status: 'out', uses: ['POL-CREDIT-001'], more: out }) });
  work(changing, 'confirm', AD);
  const r = work(changing, 'check');
  passes(r);
  assert.match(r.stdout, /note: .*POL-CREDIT-001 is about to change/);
  fails(work(project({ [AD]: ad({ status: 'out' }) }), 'check'), /"out" says when and where/);
});

test('a price or a percentage in a text that goes out comes from a fact or names its source', () => {
  const run = (text, uses = [], more = '') => checked(ad({ text, uses, more }));
  fails(run('Only 9,900원 a month.'), /says 9,900원, which is in none of the facts it uses/);
  fails(run('Save 50% today.'), /says 50%/);
  fails(run('$20 off, 3x faster'), /says \$20, 3x/);
  passes(run('10 credits for 1천원.', ['POL-CREDIT-001']));
  passes(run('Shops finish 30% sooner.', ['CLM-001']));
  passes(run('Save 50% today.', [], 'numbers: { "50%": "agreed by mina, 2027-02-20" }\n'));
  for (const none of ['""', '"<source>"', '"?"', 'TBD', '']) fails(run('Save 50% today.', [], `numbers: { "50%": ${none} }\n`), /says 50%/);
  fails(run('Yours for USD 20.'), /says USD 20/);
  passes(run('Yours for USD 20.', [], 'numbers: { "$20": "price list of 2027-02-20" }\n'));
  passes(run('Open since 2019, in 3 cities.'));   // other numbers are not promises about money
  fails(run('첫 달은 무료예요.'), /says 무료, which is in none of the facts/);
  passes(run('첫 달은 무료예요.', [], 'numbers: { "0원": "decided by mina, 2027-02-20" }\n'));
  passes(run('Feel free to write to us.'));
  // A draft may still be wrong, but whoever writes it hears about it before a person reads it.
  const draft = project({ [AD]: ad({ status: 'draft', text: 'Only 9,900원 a month.' }) });
  passes(work(draft, 'check'));
  assert.match(work(draft, 'check').stdout, /note: work\/marketing\/launch\.md: says 9,900원/);
  fails(run('Results are Guaranteed.'), /says "guaranteed" \(a legal promise\)/);
  passes(run('Count the stock on your Smartphone.'));
  fails(run('A smart way to count, on your smartphone.'), /says "smart" \(say what it does\)/);
});

test('claims and metrics carry their evidence, and an offer ends when it says', () => {
  const claims = (s) => ({ 'work/facts/claims.yaml': `claims:\n${s}` });
  fails(work(project(claims('  - { id: CLM-001, say: We are fast }\n')), 'check'), /CLM-001 has no "because"/);
  fails(work(project(claims('  - { id: fast, say: a, because: b }\n')), 'check'), /fast needs an id such as CLM-001/);
  fails(work(project(claims('  - { id: CLM-001, say: a, because: b }\n  - { id: CLM-001, say: c, because: d }\n')), 'check'), /CLM-001 is there twice/);
  fails(work(project({ 'work/facts/metrics.yaml': 'metrics:\n  - { id: MET-001, name: Active }\n' }), 'check'), /MET-001 has no "how"/);
  fails(work(project(claims('  - { id: CLM-001, say: a, because: "Timed: docs/nobody.md" }\n')), 'check'), /CLM-001 points at docs\/nobody\.md, which is not there/);
  const offer = (until) => claims(`  - { id: CLM-001, say: Half price, because: agreed, until: ${until} }\n`);
  const root = project({ ...offer('2027-03-31'), [AD]: ad({ uses: ['CLM-001'] }) });
  passes(work(root, 'confirm', AD));
  write(root, offer('2027-02-28'));
  const r = work(root, 'check');
  passes(r);   // a day that passes stops nobody's work
  assert.match(r.stdout, /note: .*launch\.md: CLM-001 was true until 2027-02-28/);
  assert.match(work(root, 'board', '@mina').stdout, /changed or is over:\n.*launch\.md: CLM-001 was true until 2027-02-28/);
  fails(work(root, 'confirm', AD), /uses CLM-001, which was true until 2027-02-28/);   // but nobody says yes to it any more
});

test('a date in a text that goes out falls on the weekday it names', () => {
  const run = (text) => checked(ad({ text }));   // TODAY is Monday, 2027-03-01
  for (const right of ['3월 7일 일요일 새벽 2시', '3월 7일(일) 새벽 2시', '2027년 3월 7일 (일)', '2027-03-07 (일)', 'Sunday, March 7', 'Sunday 7 March 2027', '12월 25일 금요일']) passes(run(right));
  for (const wrong of ['3월 7일 토요일', '3월 7일(월)', '2027-03-07, Monday', 'Monday, March 7', 'Friday 7 March 2027']) fails(run(wrong), /names the wrong weekday\. .*: 2027-03-07 is a Sunday/);
  passes(run('일요일마다 쉬어요. March 7 is close, and Monday is a good day.'));
});

test('an open checkbox in a piece is a task on the board of the person it names', () => {
  const root = project({ 'work/planning/2027-02-22-weekly.md': '---\nkind: meeting\ntitle: Weekly\nowner: "@mina"\nstatus: draft\nuses: []\n---\n\n## Decisions\n- Go (mina)\n- [ ] @jun: fix the button, by 2027-02-26\n- [x] @jun: call the bank\n- [ ] send the numbers\n' });
  assert.match(work(root, 'board', '@jun').stdout, /To do:\n {2}@jun: fix the button, by 2027-02-26 \(3 days late\)\. work\/planning\/2027-02-22-weekly\.md\n/);
  assert.doesNotMatch(work(root, 'board', '@jun').stdout, /bank|numbers/);
  assert.match(work(root, 'board', '@mina').stdout, /To do:\n {2}send the numbers\. work/);
  assert.equal(work(root, 'new', 'planning', 'meeting', 'weekly', '--date', '2027-02-15').stdout.trim(), 'work/planning/2027-02-15-weekly.md');
  fails(work(root, 'new', 'planning', 'meeting', 'weekly', '--date', 'yesterday'), /--date is a day/);
});

test('personal data and files nobody can check stay out', () => {
  const note = (line) => work(project({ 'work/sales/PLAYBOOK.md': base['work/marketing/PLAYBOOK.md'], 'work/sales/notes.csv': `${line}\n` }), 'check');
  fails(note('kim.minji@naver.com'), /notes\.csv:1: an email address/);
  fails(note('a@b.kr\nx\nc@d.kr'), /notes\.csv:1: an email address, and on 1 more lines\nGit keeps personal data for good/);
  fails(note('call 010-1234-5678'), /a phone number/);
  fails(note('call 01012345678'), /a phone number/);
  fails(note('+82 10 1234 5678'), /a phone number/);
  fails(note('900101-1234567'), /a resident registration number/);
  fails(note('4111 1111 1111 1111'), /a card number/);
  for (const ok of ['help@shop.co.kr or 02-123-4567', 'someone@example.com', 'order 20270301-0001', '2027-03-01, 1,234,567원', 'logo@2x.png']) passes(note(ok));
  for (const ok of ['2024 2025 2026', '2024-2025-2026']) passes(note(ok));
  const file = (name, text) => work(project({ [`work/marketing/${name}`]: text }), 'check');
  for (const name of ['customers.sql', 'mail.eml', 'card.vcf', 'visit.ics', 'export.jsonl', 'list']) fails(file(name, 'name\nkim.minji@naver.com 010-1234-5678\n'), new RegExp(`${name}:2: an email address[\\s\\S]*${name}:2: a phone number`));
  fails(file('plan.xlsx', 'x'), /plan\.xlsx: this check cannot read it/);
  fails(file('export.dat', 'a\0b'), /export\.dat: this check cannot read it/);
  passes(file('photo.png', 'a\0b'));
  passes(file('mark.svg', '<svg viewBox="0 0 24 24">\n<path d="M010 1234 5678 L12 345 6789"/><style>a{margin:010-1234-5678}</style></svg>\n'));
  fails(file('mark.svg', '<svg>\n<text x="1">010-1234-5678</text></svg>\n'), /mark\.svg:2: a phone number/);
});

test('every text has a place where it is checked, and no folder switches the check off', () => {
  const run = (files) => work(project(files), 'check');
  fails(run({ 'work/cooking/note.md': 'x' }), /work\/cooking\/ has no PLAYBOOK\.md/);
  fails(run({ 'work/plan.md': 'x' }), /work\/plan\.md: a piece belongs to an area/);
  fails(run({ 'work/marketing/spring/ad.md': 'x' }), /work\/marketing\/spring\/ has no README\.md, so nobody checks ad\.md/);
  for (const f of ['work/openspec/notes.md', 'work/marketing/openspec/notes.md', 'docs/openspec/notes.md']) {
    fails(run({ [AD]: '# no header\n', 'docs/requests/2027-03-01-x.md': 'kim.minji@naver.com\n', [f]: 'x' }), /launch\.md: has no header[\s\S]*2027-03-01-x\.md:1: an email address/);
  }
});

test('the files next to the README.md of a piece go out with it', () => {
  const README = 'work/design/banner/README.md';
  const files = { [README]: ad().replace('kind: ad', 'kind: asset'), 'work/design/banner/banner.html': '<style>p { width: 50% }</style>\n<p>Save 30%</p>\n', 'work/design/banner/banner.png': 'a' };
  const root = project(files);
  passes(work(root, 'confirm', README));
  fails(work(root, 'check'), /banner\/README\.md: says 30%, which is in none of the facts it uses/);   // and not the 50% of the style
  write(root, { 'work/design/banner/banner.html': '<p>Now in blue</p>\n' });
  passes(work(root, 'confirm', README));
  passes(work(root, 'check'));
  write(root, { 'work/design/banner/banner.png': 'b' });
  fails(work(root, 'check'), /the text changed after mina said yes/);
});

test('a design shows every state of the screens it lists', () => {
  const readme = (screens) => `---\nkind: screens\ntitle: Top-up\nowner: "@jun"\nstatus: ready\nscreens: [${screens}]\nok: { by: jun, on: ${TODAY} }\n---\n## Goal\nBuy credits\n`;
  const html = (...states) => states.map((s) => `<section class="a" data-screen="SCR-TOPUP" data-state="${s}">x</section>`).join('\n');
  const run = (screens, page) => work(project({ 'work/design/topup/README.md': readme(screens), 'work/design/topup/topup.html': page }), 'check');
  passes(run('SCR-TOPUP', html('default', 'loading')));
  fails(run('SCR-TOPUP', html('default')), /SCR-TOPUP is drawn without loading/);
  fails(run('SCR-NOPE', html('default')), /shows SCR-NOPE, which is not in product\/screens\.yaml/);
  fails(run('', html('default')), /the header needs "screens"/);
});

test('a project joins areas: each item follows from what it points at, and the board says what is next', () => {
  const plan = (more = '') => `title: Launch
goal: 100 customers
owner: "@mina"
due: 2027-03-10
items:
  - { id: rule, area: planning, what: Decide the limit, who: "@mina", status: done }
  - { id: flow, area: design, what: Refunds work, who: "@jun", flow: refund, after: [rule] }
  - { id: ad, area: marketing, what: Tell customers, who: "@mina", piece: ${AD}, after: [flow] }
  - { id: price, area: planning, what: Set the price, who: "@sora", due: 2027-02-26 }
  - { id: count, area: planning, what: Count who came, who: "@jun", due: 2027-04-10, after: [ad, price] }
${more}`;
  const root = project({ 'work/projects/launch.yaml': plan(), [AD]: ad() });
  work(root, 'confirm', AD);
  passes(work(root, 'check'));
  const board = work(root, 'board').stdout;
  assert.match(board, /Launch: 1 of 5 done, due 2027-03-10, in 9 days, @mina/);
  assert.match(board, /doing +design: Refunds work \(@jun\)/);
  assert.match(board, /waits +marketing: Tell customers \(@mina\), until: flow/);
  assert.match(board, /next +planning: Set the price \(@sora\), due 2027-02-26, 3 days late\n/);
  assert.match(board, /waits +planning: Count who came \(@jun\), due 2027-04-10, in 40 days, until: ad, price\n/);
  const sora = work(root, 'board', '@sora').stdout;
  assert.match(sora, /Set the price/);
  assert.doesNotMatch(sora, /Refunds work/);
  const bad = (more, re) => fails(work(project({ 'work/projects/launch.yaml': plan(more), [AD]: ad() }), 'check'), re);
  bad('  - { id: x, area: cooking, what: a, who: b }\n', /no area "cooking"/);
  bad('  - { id: x, area: design, what: a, who: b, flow: nope }\n', /flow nope is not in product\/flows\.yaml/);
  bad('  - { id: x, area: design, what: a, who: b, flow: topup, status: done }\n', /leave "status" out/);
  bad('  - { id: x, area: design, what: a, who: b, after: [y] }\n  - { id: y, area: design, what: a, who: b, after: [x] }\n', /wait for each other in a circle/);
  bad('  - { id: x, area: design, what: a, who: b, due: next week }\n', /item x: due is a day such as 2027-01-04, not next week/);
  bad('  - { id: x, area: design, what: a, who: b, due: 2027-02-25, after: [price] }\n', /item x is due 2027-02-25, but it waits for "price", which is due 2027-02-26/);
  bad('  - { id: x, area: design, what: "Send it on Friday, March 4", who: b }\n', /names the wrong weekday\. Friday, March 4: 2027-03-04 is a Thursday/);
});

test('any area can ask any other: a request names the area and ends with an answer', () => {
  const ask = (head) => ({ 'docs/requests/2027-02-20-page.md': `---\n${head}---\nPlease.\n` });
  const root = project(ask('title: A page about limits\nto: marketing\nfrom: planning\nstatus: open\n'));
  passes(work(root, 'check'));
  assert.match(work(root, 'board').stdout, /Asked of another area:\n {2}marketing: A page about limits \(open/);
  assert.match(work(root, 'board', '@mina').stdout, /^Decides in: Marketing\n[\s\S]*A page about limits/);
  assert.match(work(root, 'board', '@jun').stdout, /Nothing is open/);
  // It says by when, and whose yes it needs first.
  const pay = project({ 'docs/requests/2027-02-20-credits.md': '---\ntitle: Give the credits back\nto: marketing\nby: 2027-03-03\nstatus: open\n---\n- [ ] @jun: says yes to 21,400 won, by 2027-02-28\n- [x] @jun: counted them\n' });
  passes(work(pay, 'check'));
  assert.match(work(pay, 'board', '@mina').stdout, /Asked of another area:\n {2}marketing: Give the credits back \(open, due 2027-03-03, in 2 days, docs/);
  const jun = work(pay, 'board', '@jun').stdout;
  assert.match(jun, /^To do:\n {2}@jun: says yes to 21,400 won, by 2027-02-28 \(1 day late\)\. docs\/requests\/2027-02-20-credits\.md\n$/);
  fails(work(project(ask('to: cooking\nstatus: open\n')), 'check'), /"to" is an area/);
  fails(work(project(ask('to: marketing\nstatus: done\n')), 'check'), /"answer" says what was done/);
  passes(work(project({ 'docs/requests/2026-01-01-old.md': '# Written before requests had a header\n' }), 'check'));
  const bare = join(box.dir, `w${n++}`);   // no playbook, so no area to name
  git(box.dir, box.env, 'init', '-q', bare);
  write(bare, ask('to: development\nstatus: open\n'));
  passes(work(bare, 'check'));
});

test('an example inside the repository uses the playbooks of the repository and its own facts', () => {
  const root = join(ROOT, 'examples/credit-topup');
  const r = work(root, 'check');
  passes(r);
  assert.match(r.stdout, /[1-9]\d* pieces/);
});

// ---------------------------------------------------------------- what this template ships

const areas = readdirSync(join(ROOT, 'work'), { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(ROOT, 'work', d.name, 'PLAYBOOK.md'))).map((d) => d.name);

test('every playbook says what to ask for, how, what fresh eyes look for and what stays with a person', () => {
  assert.ok(areas.length >= 13, areas.join(', '));
  const r = work(ROOT, 'areas');
  passes(r);
  for (const a of areas) {
    const text = readFileSync(join(ROOT, 'work', a, 'PLAYBOOK.md'), 'utf8');
    const wanted = ['Ask for things like', 'How we do it', 'Fresh eyes ask', 'A person does', 'What we learned'];
    const lacks = wanted.filter((h) => !text.includes(`\n## ${h}\n`));
    // In the language of the company (/kickoff translates them) there are as many.
    if (lacks.length) assert.ok(lacks.length === wanted.length && text.match(/^## /gm)?.length >= wanted.length, `${a} has no ${lacks.join(', ')}`);
    assert.match(r.stdout, new RegExp(`^${a}: \\S.+\\. \\S`, 'm'));
  }
});

test('the paths the playbooks name exist', () => {
  for (const a of [...areas.map((x) => `work/${x}/PLAYBOOK.md`), 'work/README.md', 'work/projects/README.md', 'work/facts/look.md', 'work/facts/customers.md', '.claude/skills/work/SKILL.md']) {
    const text = readFileSync(join(ROOT, a), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/```[\s\S]*?```/g, '');
    for (const [, p] of text.matchAll(/`((?:work|docs|product|openspec|ops|tools|machine|\.claude)\/[^`\s]*)`/g)) {
      if (/[<>*]|YYYY|^openspec\/specs\/./.test(p)) continue;   // the specs folders come with the first rule and flow
      assert.ok(existsSync(join(ROOT, p)), `${a} names ${p}`);
    }
    for (const [, p] of text.matchAll(/\]\((?!https?:|#|<)([^)#\s]+)[^)]*\)/g)) assert.ok(existsSync(join(ROOT, dirname(a), p)), `${a} links to ${p}`);
  }
});
