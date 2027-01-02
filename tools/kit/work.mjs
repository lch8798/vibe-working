#!/usr/bin/env node
// Work that is not code. Every area (marketing, sales, design, support ...) is a folder under work/ with a PLAYBOOK.md:
// its header names the kinds of pieces the area makes, its text says how. This tool creates pieces, checks them, and
// shows what is next and for whom.
//
//   node tools/kit/work.mjs areas                      the areas and what each one makes
//   node tools/kit/work.mjs new <area> <kind> <name> [--date 2027-01-04]
//                                                      a new piece, with the sections its playbook asks for
//   node tools/kit/work.mjs check                      pieces, facts, projects, requests, personal data (verify runs this)
//                                                      What main has wrong already is a note: it stops nobody else's change
//   node tools/kit/work.mjs confirm <file>...          a person read this version, and its facts are right as they are now
//   node tools/kit/work.mjs uses <fact>                everything that relies on a fact, and how the fact came to be
//   node tools/kit/work.mjs board [@who]               projects, what is next, what waits for a person
//
// A piece lists the facts it relies on ("uses") and keeps a fingerprint of each ("checked"). When a rule, a price or a
// claim changes, the check names every text that still says the old thing. A text that goes out has a fingerprint too:
// nobody changes it after a person said yes without them hearing of it. A folder with its own openspec/ (such as an
// example) is a project of its own: run the tool inside it.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, isPlaceholder, isUnset, KIT_DIR, readJson, readYaml, yaml } from './lib.mjs';

const root = process.cwd();
const [cmd, ...args] = process.argv.slice(2);
const say = (s = '') => process.stdout.write(`${s}\n`);
const fail = (s, code = 1) => { process.stderr.write(`${s}\n`); process.exit(code); };
const today = process.env.KIT_TODAY ?? new Date().toLocaleDateString('sv');   // YYYY-MM-DD, local. The variable is for the tests
const at = (p) => join(root, p);
const read = (p) => readFileSync(at(p), 'utf8');
const list = (x) => (x === undefined || x === null ? [] : [x].flat());
const dirs = (p) => (existsSync(at(p)) ? readdirSync(at(p), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : []);
const problems = [];
const notes = [];
const yamlAt = (p) => {
  if (!existsSync(at(p))) return null;
  try { return readYaml(at(p), root); } catch (e) {
    if (e.code === 'KIT_NOT_INSTALLED') fail(e.message, 2);
    problems.push(`${p}: not valid YAML (${e.message.split('\n')[0]})`);
    return null;
  }
};

const STATUS = ['draft', 'ready', 'out', 'retired'];
const CHECKED = ['ready', 'out'];   // a draft may still be wrong, a retired piece is a record of its time

// ---------------------------------------------------------------- areas, pieces

const OURS = /^(?:work|docs\/requests)\//;   // what people write here
const SHIPPED = /^(?:work\/(?:README\.md|projects\/README\.md|[^/]+\/PLAYBOOK\.md|facts\/[^/]+\.(?:md|yaml))|docs\/requests\/README\.md)$/;   // how we work, not what we work on
// Something is written there, and not the <example> or a "?" in its place.
const given = (x) => { const s = String(x ?? '').trim(); return Boolean(s) && !isUnset(s) && !/^(?:tbd|todo|n\/a|[?.x-]+)$/i.test(s); };
const isDay = (d) => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d));

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
function readMarkdown(path, shown = path) {
  const text = readFileSync(path, 'utf8');
  const m = text.match(FRONT);
  if (!m) return { head: null, body: text, text };
  try { return { head: yaml(root).parse(m[1]) ?? {}, body: text.slice(m[0].length), text }; } catch (e) {
    if (e.code === 'KIT_NOT_INSTALLED') fail(e.message, 2);
    problems.push(`${shown}: the header between the --- lines is not valid YAML (${e.message.split('\n')[0]})`);
    return { head: null, broken: true, body: text.slice(m[0].length), text };
  }
}

// A project inside the repository (an example) without playbooks of its own uses the repository's.
function areas() {
  const out = new Map();
  for (const base of [root, join(KIT_DIR, '..', '..')]) {
    const work = join(base, 'work');
    for (const d of existsSync(work) ? readdirSync(work, { withFileTypes: true }).filter((x) => x.isDirectory()) : []) {
      const f = join(work, d.name, 'PLAYBOOK.md');
      if (!existsSync(f)) continue;
      const { head } = readMarkdown(f, `work/${d.name}/PLAYBOOK.md`);
      out.set(d.name, { id: d.name, title: head?.title ?? d.name, does: head?.does ?? '', owner: head?.owner, kinds: head?.kinds ?? {} });
    }
    if (out.size) break;
  }
  return new Map([...out].sort(([a], [b]) => a.localeCompare(b)));
}

function listed() {
  const l = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  if (l === null) fail('work: run inside a git repository', 2);
  const all = [...new Set(l.split('\0').filter(Boolean))].filter((f) => existsSync(at(f)) && statSync(at(f)).isFile());   // not links to folders
  const nested = [...new Set(all.map((f) => f.match(/^(.+?\/)openspec\//)?.[1]).filter(Boolean))];
  return all.filter((f) => OURS.test(f) || !nested.some((d) => f.startsWith(d)));   // a folder named openspec in work/ switches no check off
}

// The pieces: work/<area>/<name>.md, or work/<area>/<name>/README.md with its other files next to it.
function pieces(files, known) {
  const out = [];
  for (const file of files) {
    const m = file.match(/^work\/([^/]+)\/(?:([^/]+)\.md|([^/]+)\/README\.md)$/);
    if (!m || !known.has(m[1]) || m[2] === 'PLAYBOOK') continue;
    out.push({ file, area: known.get(m[1]), ...readMarkdown(at(file), file) });
  }
  return out;
}

// The headings the playbook asks for start the sections: a text may have headings of its own. Written in another language,
// they are the ## headings, as many as the playbook asks for and in its order.
function sections(body, names) {
  const lines = body.split('\n');
  const heads = [];
  let fence = false;
  lines.forEach((line, n) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = fence ? null : line.match(/^(#{1,3})\s+(.+?)\s*$/);
    if (h) heads.push({ n, name: h[2], main: h[1] === '##' });
  });
  let starts = heads.filter((h) => names.includes(h.name));
  const main = heads.filter((h) => h.main);
  if (names.some((x) => !starts.some((h) => h.name === x)) && main.length === names.length) starts = main.map((h, i) => ({ ...h, name: names[i] }));
  return new Map(starts.map((h, i) => [h.name, lines.slice(h.n + 1, starts[i + 1]?.n).join('\n')]));
}
const withoutHints = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
const MARKUP = /\.(?:html?|svg|xml)$/i;
const withoutTags = (s) => s.replace(/<!--[\s\S]*?-->|<(style|script)\b[\s\S]*?<\/\1\s*>|<[^>]*>/gi, (t) => t.replace(/[^\n]/g, ' '));   // every line stays where it is
// The files next to the README.md of a piece that is a folder. They go out with it.
function filesOf(p, files) {
  if (!p.file.endsWith('/README.md')) return [];
  return files.filter((f) => f.startsWith(`${dirname(p.file)}/`) && f !== p.file);
}
const wordsOf = (p, files) => [withoutHints(p.body), ...filesOf(p, files).filter((f) => !PICTURE.test(f) && !UNREADABLE.test(f)).map((f) => (MARKUP.test(f) ? withoutTags(read(f)) : withoutHints(read(f))))].join('\n');
// The fingerprint of what goes out: the text, and the bytes of the files next to it.
const versionOf = (p, files) => stamp([withoutHints(p.body), ...filesOf(p, files).sort().map((f) => `${basename(f)} ${createHash('sha256').update(readFileSync(at(f))).digest('hex')}`)].join('\n'));

// ---------------------------------------------------------------- facts

const stamp = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 8);

function requirements(path) {
  const out = [];
  let cur = null;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const r = line.match(/^### Requirement:\s*(POL-[A-Z0-9]+-\d{3})?/);
    if (r) { cur = { id: r[1], text: `${line}\n` }; if (r[1]) out.push(cur); } else if (/^##? /.test(line)) cur = null;
    else if (cur) cur.text += `${line}\n`;
  }
  return out;
}

const IN_REPO = /(?<![\w./-])(?:work|docs|product|openspec|src|tests)\/[\p{L}\p{N}_./-]*\.\w+/gu;   // a file of this repository, named in a sentence
// Everything a text may rely on, by id: what the product does (rules, flows, contract values), what the company may say
// (claims), how it counts (metrics), and what it wants to reach (success criteria).
function facts() {
  const out = new Map();
  const add = (id, text, where, more = {}) => out.set(id, { id, text, where, stamp: stamp(more.stamped ?? text), ...more });
  const later = (id, text, where, change) => (out.has(id) ? (out.get(id).changing = change) : add(id, text, where, { planned: change }));

  for (const a of dirs('openspec/specs/policies')) {
    const f = `openspec/specs/policies/${a}/spec.md`;
    if (existsSync(at(f))) for (const r of requirements(at(f))) add(r.id, r.text, f);
  }
  for (const fl of dirs('openspec/specs/flows')) {
    const f = `openspec/specs/flows/${fl}/spec.md`;
    if (existsSync(at(f))) add(`flow:${fl}`, read(f), f);
  }
  for (const ch of dirs('openspec/changes').filter((d) => d !== 'archive')) {
    for (const a of dirs(`openspec/changes/${ch}/specs/policies`)) {
      const f = `openspec/changes/${ch}/specs/policies/${a}/spec.md`;
      if (existsSync(at(f))) for (const r of requirements(at(f))) later(r.id, r.text, f, ch);
    }
    for (const fl of dirs(`openspec/changes/${ch}/specs/flows`)) {
      const f = `openspec/changes/${ch}/specs/flows/${fl}/spec.md`;
      if (existsSync(at(f))) later(`flow:${fl}`, read(f), f, ch);
    }
  }
  for (const c of list(yamlAt('product/data.yaml')?.contracts)) if (c?.name) add(`contract:${c.name}`, `${c.name}: ${c.value}`, 'product/data.yaml');
  if (existsSync(at('product/brief.md'))) {
    for (const m of withoutHints(read('product/brief.md')).matchAll(/^\s*-\s*(SC-\d{3}):\s*(\S.*)$/gm)) if (!isPlaceholder(m[2])) add(m[1], m[2], 'product/brief.md');
  }
  const own = (file, key, re, needs, text) => {
    const seen = new Set();
    for (const x of list(yamlAt(file)?.[key])) {
      const name = x?.id ?? JSON.stringify(x);
      if (!re.test(x?.id ?? '')) { problems.push(`${file}: ${name} needs an id such as ${re.source.slice(1, 4)}-001`); continue; }
      if (seen.has(x.id)) problems.push(`${file}: ${x.id} is there twice`);
      seen.add(x.id);
      for (const [k, why] of Object.entries(needs)) if (!given(x[k])) problems.push(`${file}: ${x.id} has no "${k}" (${why})`);
      for (const [p] of `${x.because ?? ''} ${x.from ?? ''}`.matchAll(IN_REPO)) if (!existsSync(at(p))) problems.push(`${file}: ${x.id} points at ${p}, which is not there`);
      add(x.id, text(x).join(' '), file, { stamped: text(x)[0], until: x.until, who: x.owner });
    }
  };
  own('work/facts/claims.yaml', 'claims', /^CLM-\d{3}$/, { say: 'the sentence, as we may say it', because: 'the evidence someone can check' }, (x) => [String(x.say), String(x.because)]);
  own('work/facts/metrics.yaml', 'metrics', /^MET-\d{3}$/, { name: 'what we call it', how: 'how it is counted', from: 'where the numbers come from' }, (x) => [`${x.name}: ${x.how}`, String(x.from)]);
  return out;
}

// The finished changes that touched a rule or a flow: when, what it said from then on, and why.
function history(id) {
  const [, kind, name] = id.match(/^(flow):(.+)$/) ?? [];
  const oneLine = (s, max = 300) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max)}...` : t; };
  return dirs('openspec/changes/archive').flatMap((d) => {
    const base = `openspec/changes/archive/${d}`;
    const found = kind
      ? [`${base}/specs/flows/${name}/spec.md`].filter((x) => existsSync(at(x))).map(() => name)
      : dirs(`${base}/specs/policies`).map((a) => at(`${base}/specs/policies/${a}/spec.md`)).filter(existsSync).flatMap(requirements).filter((r) => r.id === id).map((r) => r.text.split('\n').slice(1).join('\n').split(/^####/m)[0]);
    if (!found.length) return [];
    const why = existsSync(at(`${base}/proposal.md`)) ? withoutHints(read(`${base}/proposal.md`)).match(/^## Why[ \t]*\n+([\s\S]*?)(?=\n## |$(?![\s\S]))/m)?.[1] : '';
    const [, on, change] = d.match(/^(\d{4}-\d\d-\d\d)-(.+)$/) ?? [null, '', d];
    return [{ on, change, said: oneLine(found[0]) || 'taken out', why: oneLine(why) }];
  });
}

const headOf = (p) => (existsSync(at(p)) ? readMarkdown(at(p), p).head ?? {} : {});

// ---------------------------------------------------------------- numbers and personal data

const TIMES = { 천: 1e3, 만: 1e4, 십만: 1e5, 백만: 1e6, 천만: 1e7, 억: 1e8, 조: 1e12, k: 1e3, m: 1e6, b: 1e9 };
const toNumber = (s) => Number(s.replace(/,/g, ''));
const NUM = String.raw`\d[\d,]*(?:\.\d+)?`;
const BIG = '천만|백만|십만|조|억|만|천';
const MONEY = new RegExp(String.raw`([$€£¥₩]|\b(?:USD|KRW|EUR|GBP|JPY|CNY)(?=\s?\d))\s?(${NUM})\s?([kKmMbB](?![A-Za-z]))?|(?=\d)((?:${NUM}\s?(?:${BIG})\s?)*(?:${NUM})?)\s?(원|won\b|KRW\b|USD\b|EUR\b|GBP\b|JPY\b|dollars?\b|euros?\b|pounds?\b|달러|유로|엔|円|元)`, 'g');
const RATIO = new RegExp(String.raw`(${NUM})\s?(%|％|percent\b|퍼센트|배(?![가-힣])|배 |x(?![\w-])|times\b)`, 'g');

const FREE = /무료|\b(?:for free|free of charge|free (?:plan|trial|shipping|delivery|month|forever))\b/gi;

// Prices, amounts, percentages, "3x" and "free": what a reader holds the company to.
function numbers(text) {
  const out = new Map();
  for (const m of text.matchAll(FREE)) out.set('money 0', m[0]);
  for (const m of text.matchAll(MONEY)) {
    let v = 0;
    if (m[1]) v = toNumber(m[2]) * (TIMES[(m[3] ?? '').toLowerCase()] ?? 1);
    else for (const p of m[4].matchAll(new RegExp(String.raw`(${NUM})\s?(${BIG})?`, 'g'))) v += toNumber(p[1]) * (TIMES[p[2]] ?? 1);
    out.set(`money ${v}`, m[0].trim());
  }
  for (const m of text.matchAll(RATIO)) out.set(`${/[%％]|percent|퍼센트/.test(m[2]) ? 'percent' : 'times'} ${toNumber(m[1])}`, m[0].trim());
  return out;
}

const DAYS = [['일', 'Sunday'], ['월', 'Monday'], ['화', 'Tuesday'], ['수', 'Wednesday'], ['목', 'Thursday'], ['금', 'Friday'], ['토', 'Saturday']];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DATED = [
  /(?:(?<y>\d{4})년 ?)?(?<m>\d{1,2})월 ?(?<d>\d{1,2})일 ?(?:\((?<w1>[월화수목금토일])(?:요일)?\)|(?<w2>[월화수목금토일])요일)/g,
  /(?<y>\d{4})-(?<m>\d\d)-(?<d>\d\d),? ?\(?(?:(?<w1>[월화수목금토일])(?:요일|\))|(?<w2>[A-Z][a-z]+day))/g,
  new RegExp(`(?<w1>[A-Z][a-z]+day),? (?:(?<m>${MONTHS.join('|')}) (?<d>\\d{1,2})|(?<d2>\\d{1,2}) (?<m2>${MONTHS.join('|')}))(?:,? (?<y>\\d{4}))?`, 'g'),
];
// "Sunday, January 3" or "1월 3일(일)" on the wrong weekday sends people on the wrong day. Without a year: the nearest one.
function wrongWeekdays(text, base) {
  const out = [];
  for (const re of DATED) for (const { 0: shown, groups: g } of text.matchAll(re)) {
    const said = DAYS.findIndex((n) => n.includes(g.w1 ?? g.w2));
    const month = MONTHS.indexOf(g.m ?? g.m2) + 1 || Number(g.m);
    if (said < 0 || !month) continue;
    const year = Number(base.slice(0, 4));
    const [day] = (g.y ? [Number(g.y)] : [year - 1, year, year + 1]).map((y) => new Date(Date.UTC(y, month - 1, Number(g.d ?? g.d2))))
      .sort((a, b) => Math.abs(a - Date.parse(base)) - Math.abs(b - Date.parse(base)));
    if (day.getUTCDay() !== said) out.push(`${shown}: ${day.toISOString().slice(0, 10)} is a ${DAYS[day.getUTCDay()][1]}`);
  }
  return out;
}

const luhn = (s) => {
  const d = s.replace(/\D/g, '');
  if (d.length < 13 || d.length > 16 || /^(\d)\1+$/.test(d)) return false;
  return [...d].reverse().reduce((sum, c, i) => sum + (i % 2 ? (c * 2 > 9 ? c * 2 - 9 : c * 2) : Number(c)), 0) % 10 === 0;
};
const PERSONAL = [
  ['an email address', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (s, ok) => !/@(?:[\w-]+\.)*example\.\w+$|\.(?:png|jpe?g|gif|svg|webp)$/i.test(s) && !ok.has(s.toLowerCase())],
  ['a phone number', /(?<![\w.-])(?:\+\d{1,3}[ .-]?)?\(?\d{2,4}\)?[ .-]\d{3,4}[ .-]\d{4}(?![\w-])|(?<![\w.-])01[016789]\d{7,8}(?![\w-])/g, (s, ok) => !/^[^1-9]*$|555[ .-]01\d\d$|^(?:(?:19|20)\d\d[ .-]?){3}$/.test(s) && !ok.has(s) && !luhn(s)],
  ['a resident registration number', /(?<!\d)\d{6}-[1-8]\d{6}(?!\d)/g, () => true],
  ['a card number', /(?<![\d-])\d(?:[ -]?\d){12,15}(?![\d-])/g, (s) => luhn(s)],
];
const PICTURE = /\.(png|jpe?g|gif|webp|avif|heic|ico|mp4|mov|webm|mp3|m4a|wav|woff2?|ttf|otf)$/i;   // a person looks at these, or listens
const UNREADABLE = /\.(docx?|xlsx?|pptx?|hwpx?|pdf|key|numbers|pages|zip)$/i;

// ---------------------------------------------------------------- projects and requests

const DONE = ['done', 'declined'];
// What an item points at decides its state, so nobody keeps the same status in two places.
function itemState(it, ctx) {
  if (it.piece) {
    const p = ctx.pieces.find((x) => x.file === it.piece || dirname(x.file) === it.piece.replace(/\/$/, ''));
    if (!p) return 'todo';
    const s = p.head?.status;
    if (s === 'out' || s === 'retired') return 'done';
    if (s === 'ready') return p.area.kinds[p.head.kind]?.goes_out ? 'ready to send' : 'done';
    return 'doing';
  }
  if (it.flow) return { planned: 'todo', 'in-progress': 'doing', done: 'done' }[ctx.flows.get(it.flow)?.status] ?? 'todo';
  if (it.change) return existsSync(at(`openspec/changes/${it.change}`)) ? 'doing' : dirs('openspec/changes/archive').some((d) => d.endsWith(`-${it.change}`)) ? 'done' : 'todo';
  return it.status ?? 'todo';
}
function projects(files, ctx, known) {
  const out = [];
  for (const file of files.filter((f) => /^work\/projects\/[^/]+\.ya?ml$/.test(f))) {
    const p = yamlAt(file);
    if (!p) continue;
    const items = list(p.items);
    const ids = new Map(items.map((i) => [i.id, i]));
    const bad = (s) => problems.push(`${file}: ${s}`);
    for (const k of ['title', 'goal', 'owner', 'due']) if (!given(p[k])) bad(`no "${k}"`);
    for (const x of [p, ...items]) if (x.due && !isUnset(x.due) && !isDay(x.due)) bad(`${x === p ? '' : `item ${x.id}: `}due is a day such as 2027-01-04, not ${x.due}`);
    for (const x of wrongWeekdays(read(file), isDay(p.due) ? p.due : today)) bad(`names the wrong weekday. ${x}`);
    if (ids.size !== items.length) bad('two items have the same id');
    for (const i of items) {
      if (!i.id || !i.what || !i.who) bad(`item ${i.id ?? JSON.stringify(i)} needs id, what and who`);
      if (!known.has(i.area)) bad(`item ${i.id}: no area "${i.area}" (areas: ${[...known.keys()].join(', ')})`);
      if (i.flow && !ctx.flows.has(i.flow)) bad(`item ${i.id}: flow ${i.flow} is not in product/flows.yaml`);
      if (i.status && !['todo', 'doing', 'done'].includes(i.status)) bad(`item ${i.id}: status is todo, doing or done`);
      if (i.status && (i.piece || i.flow || i.change)) bad(`item ${i.id}: leave "status" out, it follows from what the item points at`);
      for (const a of list(i.after)) {
        if (!ids.has(a)) bad(`item ${i.id}: after "${a}", which is not an item`);
        else if (i.due && ids.get(a).due > i.due) bad(`item ${i.id} is due ${i.due}, but it waits for "${a}", which is due ${ids.get(a).due}. Change a day, or make two items of it (writing it, sending it)`);
      }
    }
    const seen = new Map();
    const loops = (id) => {
      if (seen.get(id) === 'open') return true;
      if (seen.has(id)) return false;
      seen.set(id, 'open');
      const r = list(ids.get(id)?.after).some(loops);
      seen.set(id, 'closed');
      return r;
    };
    if (items.some((i) => loops(i.id))) bad('items wait for each other in a circle');
    out.push({ file, ...p, items: items.map((i) => ({ ...i, state: itemState(i, ctx) })) });
  }
  return out;
}
function requests(files, known) {
  const out = [];
  for (const file of files.filter((f) => /^docs\/requests\/(?!README)[^/]+\.md$/.test(f))) {
    const { head, broken, body } = readMarkdown(at(file), file);
    if (!head) { if (!broken) out.push({ file, body, title: basename(file, '.md'), status: 'open' }); continue; }   // written before requests had a header
    if (known.size && !known.has(head.to)) problems.push(`${file}: "to" is an area (${[...known.keys()].join(', ')}), not "${head.to}"`);
    if (!['open', 'doing', ...DONE].includes(head.status)) problems.push(`${file}: status is open, doing, done or declined`);
    if (DONE.includes(head.status) && !given(head.answer)) problems.push(`${file}: "answer" says what was done, or why not`);
    out.push({ file, body, ...head });
  }
  return out;
}

// ---------------------------------------------------------------- work that comes back

// "every: month" in a header, and since when: the newest piece it makes ("makes: business/report"), or "last: <date>".
// "every: request" starts when somebody asks, so it is never due.
const EVERY = /^(?:(\d+) )?(day|week|month|quarter|year)s?$|^request$/;
function dueAgain(h, all) {
  const m = String(h.every).match(EVERY);
  if (!m?.[2]) return null;
  const [area, kind] = String(h.makes ?? '').split('/');
  const made = all.filter((p) => p.area.id === area && p.head?.kind === kind).map((p) => p.file.match(/\/(\d{4}-\d\d-\d\d)-/)?.[1]).filter(Boolean).sort();
  const last = made.at(-1) ?? h.last;
  if (!last) return { due: today };
  const [y, mon, d] = String(last).split('-').map(Number);
  const count = Number(m[1] ?? 1) * { day: 1, week: 7, month: 1, quarter: 3, year: 12 }[m[2]];
  if (['day', 'week'].includes(m[2])) return { last, due: new Date(Date.UTC(y, mon - 1, d + count)).toISOString().slice(0, 10) };
  const end = new Date(Date.UTC(y, mon + count, 0)).getUTCDate();   // January 31 and a month is February 28
  return { last, due: new Date(Date.UTC(y, mon - 1 + count, Math.min(d, end))).toISOString().slice(0, 10) };
}

// An open checkbox in a piece or an open request is a task: "- [ ] @jun: show why the button is off, by 2027-01-15". Without a name: its owner's.
function tasks(all) {
  return all.filter((p) => p.head && p.head.status !== 'retired').flatMap((p) => [...withoutHints(p.body).matchAll(/^\s*[-*] \[ \] +(\S.*)$/gm)].map(([, what]) => {
    const who = what.match(/@[\w-]+/g);
    return { what, who: who ?? list(p.head.owner), by: what.match(/\d{4}-\d\d-\d\d/)?.[0], file: p.file };
  }));
}

// ---------------------------------------------------------------- the check

// A design shows every state of the screens it lists: loading, empty and error are the ones people forget.
function checkScreens(p, bad) {
  if (!list(p.head.screens).length) return;
  const screens = new Map(list(yamlAt('product/screens.yaml')).map((s) => [s.id, s]));
  const dir = dirname(p.file);
  const shown = new Set();
  for (const f of existsSync(at(dir)) ? readdirSync(at(dir)).filter((x) => /\.html?$/i.test(x)) : []) {
    for (const [tag] of read(`${dir}/${f}`).matchAll(/<[a-z][^>]*\bdata-screen=[^>]*>/gi)) {
      const get = (a) => tag.match(new RegExp(`\\b${a}=(?:"([^"]*)"|'([^']*)')`))?.slice(1).find((x) => x !== undefined);
      shown.add(`${get('data-screen')} ${get('data-state')}`);
    }
  }
  for (const id of list(p.head.screens)) {
    const s = screens.get(id);
    if (!s) { bad(`shows ${id}, which is not in product/screens.yaml`); continue; }
    const missing = list(s.states).map((x) => x?.name ?? x).filter((n) => !shown.has(`${id} ${n}`));
    if (missing.length) bad(`${id} is drawn without ${missing.join(', ')}. Add <section data-screen="${id}" data-state="${missing[0]}"> to an HTML file next to it`);
  }
}

const over = (f) => Boolean(f.until) && String(f.until) < today;
const VERSION = / \[[0-9a-f]{8}\]$/;   // which version of the fact a line is about: the same words about a newer one are news
// Two pieces that are each other's source prove nothing.
const madeFrom = (p, known, seen = new Set()) => {
  for (const id of list(p.head?.uses)) if (known.get(id)?.piece && !seen.has(id)) { seen.add(id); madeFrom(known.get(id).piece, known, seen); }
  return seen;
};
function checkPiece(p, known, words, files) {
  const bad = (s) => problems.push(`${p.file}: ${s}`);
  if (!p.head) { if (!p.broken) bad(`has no header. Start pieces with: node tools/kit/work.mjs new ${p.area.id} <kind> <name>`); return; }
  const h = p.head;
  const kind = p.area.kinds[h.kind];
  if (!kind) return bad(`kind "${h.kind}" is not in work/${p.area.id}/PLAYBOOK.md (kinds: ${Object.keys(p.area.kinds).join(', ')})`);
  if (!STATUS.includes(h.status)) return bad(`status is one of ${STATUS.join(', ')}`);
  const wanted = Object.keys(kind.sections ?? {});
  const got = sections(p.body, wanted);
  const missing = wanted.filter((s) => !got.has(s));
  if (missing.length) bad(`has no section ${missing.map((s) => `"${s}"`).join(', ')}. In another language: ${wanted.length} headings with ##, in the order of the playbook`);
  if (h.every && !EVERY.test(h.every)) bad(`"every" is day, week, month, quarter or year, for example "2 weeks", or request when somebody asks for it, not "${h.every}"`);
  for (const id of list(h.uses)) if (!known.has(id)) bad(`uses ${id}, which is not a rule, flow, contract value, claim, metric, success criterion or piece here`);
  if (h.status === 'draft') {
    checkWords(p, kind, known, words, files, (s) => notes.push(`${p.file}: ${s}`));   // before a person reads it, not after
    if (h.out?.where) for (const id of list(h.uses)) {   // while this one is being written, people still read the last one
      if (h.checked?.[id] && known.has(id) && h.checked[id] !== known.get(id).stamp) notes.push(`${p.file}: ${id} changed since this text was checked (${known.get(id).where}), and the last version is still at ${h.out.where}`);
    }
  }
  if (!CHECKED.includes(h.status)) return;

  if (!given(h.title)) bad('has no title');
  if (!list(h.owner).some(given)) bad('has no owner (the person who decides about it)');
  for (const s of wanted) if (got.has(s) && !withoutHints(got.get(s)).trim()) bad(`section "${s}" is empty`);
  for (const k of list(kind.needs)) if (!list(h[k]).some(given)) bad(`the header needs "${k}"`);
  checkScreens(p, bad);
  if (!given(h.ok?.by) || !isDay(String(h.ok?.on))) bad(`is "${h.status}", so "ok" names the person who read it and said yes: ok: { by: "<name>", on: ${today} }`);
  if (h.status === 'out' && (!isDay(String(h.out?.on)) || !given(h.out?.where))) bad(`is "out", so "out" says when and where: out: { on: ${today}, where: "<link or place>" }`);
  if (kind.goes_out && h.checked?.text !== versionOf(p, files) && (h.checked || !list(h.uses).length)) {
    bad(h.checked?.text
      ? `the text changed after ${h.ok?.by ?? 'somebody'} said yes. Show them this version, then: node tools/kit/work.mjs confirm ${p.file}`
      : `nobody confirmed this version yet: node tools/kit/work.mjs confirm ${p.file}`);
  }
  for (const id of list(h.uses)) {
    const f = known.get(id);
    if (!f) continue;
    if (h.checked?.[id] !== f.stamp) {
      bad((h.checked?.[id]
        ? `${id} changed since this text was checked (${f.where}). Read the text against it. Right as it is, or fixed: node tools/kit/work.mjs confirm ${p.file}. Old news: status: retired`
        : `relies on ${id}, but nobody compared them yet. Read ${f.where}, then: node tools/kit/work.mjs confirm ${p.file}`) + ` [${f.stamp}]`);
    }
    if (over(f)) notes.push(`${p.file}: ${id} was true until ${f.until} (${f.where}). Take it down, or write it without`);   // a day that passes stops nobody's work
    if (f.piece?.head.status === 'retired') bad(`is made from ${id}, which is retired. Is this one over too? Then status: retired. If it still holds, it stands alone now: take ${id} out of "uses"`);
    else if (f.piece && !CHECKED.includes(f.piece.head.status)) bad(`is made from ${id}, which is "${f.piece.head.status}". A person says yes to that one first`);
    if (h.status === 'out' && f.planned) bad(`is out, but ${id} is only planned (openspec/changes/${f.planned})`);
    if (f.changing) notes.push(`${p.file}: ${id} is about to change (openspec/changes/${f.changing})`);
  }
  if (madeFrom(p, known).has(p.file)) bad('is its own source: look at "uses" here and in the piece it is made from');
  checkWords(p, kind, known, words, files, bad);
}

// What a reader will hold us to: prices, percentages and "free" need a source, and some words do not go out at all.
function checkWords(p, kind, known, words, files, bad) {
  if (!kind.goes_out) return;
  const h = p.head;
  const text = wordsOf(p, files);
  const sourced = new Set([...list(h.uses).flatMap((id) => [...numbers(known.get(id)?.text ?? '').keys()]), ...numbers(Object.entries(h.numbers ?? {}).filter(([, from]) => given(from)).map(([n]) => n).join('\n')).keys()]);
  const loose = [...numbers(text)].filter(([k]) => !sourced.has(k)).map(([, shown]) => shown);
  if (loose.length) bad(`says ${loose.join(', ')}, which is in none of the facts it uses. Add the fact to "uses", correct the number, or say where it comes from: numbers: { "${loose[0]}": "<source>" }`);
  for (const w of wrongWeekdays(text, p.file.match(/\/(\d{4}-\d\d-\d\d)-/)?.[1] ?? String(h.out?.on ?? today))) bad(`names the wrong weekday. ${w}`);
  const said = list(words.fine).reduce((t, w) => t.replaceAll(String(w).toLowerCase(), ' '), text.toLowerCase());   // "smartphone" is fine where "smart" is not
  for (const [w, why] of Object.entries(words.avoid ?? {})) if (said.includes(w.toLowerCase())) bad(`says "${w}" (${why})`);
}

// A piece can be made from another one: a translation, a short version, posts from an article. Then that one is a fact too,
// and what it says is as good as its own facts.
function load() {
  const files = listed();
  const known = areas();
  const f = facts();
  const ps = pieces(files, known);
  for (const p of ps) if (p.head) f.set(p.file, { id: p.file, text: withoutHints(p.body), where: p.file, stamp: stamp(withoutHints(p.body)), piece: p });
  const flows = new Map(list(yamlAt('product/flows.yaml')?.flows).map((x) => [x.id, x]));
  return { files, areas: known, facts: f, pieces: ps, projects: projects(files, { pieces: ps, flows }, known), requests: requests(files, known) };
}

function config() {
  try { return readJson(join(KIT_DIR, 'kit.config.json')); } catch { return {}; }   // not this kit's layout
}
// Who decides when an area has nobody of its own: the owner of the repository.
function repositoryOwner() {
  const o = config().owner;
  return o && !isUnset(o) ? `@${o}` : '';
}

if (cmd === 'areas') {
  if (repositoryOwner()) say(`Money, stored data, permissions, production and anything without an owner below: ${repositoryOwner()}`);
  for (const a of areas().values()) {
    say(`${a.id}: ${a.title}. ${a.does}${a.owner ? ` (${a.owner})` : ''}`);
    for (const [k, v] of Object.entries(a.kinds)) say(`  ${k.padEnd(16)} ${v?.what ?? ''}${v?.goes_out ? ' (goes out: a person sends it)' : ''}`);
  }
  if (problems.length) fail(problems.join('\n'));
  process.exit(0);
}

if (cmd === 'new') {
  const on = args.includes('--date') ? args.splice(args.indexOf('--date'), 2)[1] : today;
  if (Number.isNaN(Date.parse(on)) || !/^\d{4}-\d\d-\d\d$/.test(on)) fail('--date is a day such as 2027-01-04');
  const [area, kind, name] = args;
  const known = areas();
  const a = known.get(area);
  if (!a) fail(`Usage: work.mjs new <area> <kind> <name>. Areas: ${[...known.keys()].join(', ')}`);
  const k = a.kinds[kind];
  if (!k) fail(`${a.title} makes: ${Object.entries(a.kinds).map(([id, v]) => `${id} (${v?.what ?? ''})`).join(', ')}. For something else, add the kind to work/${area}/PLAYBOOK.md first.`);
  if (!/^[\p{Ll}\p{Lo}\d]+(?:-[\p{Ll}\p{Lo}\d]+)*(?:\.[a-z]{2}(?:-[a-z]{2})?)?$/u.test(name ?? '')) fail('The name is lowercase words joined with -, for example topup-launch. A translation adds its language: topup-launch.en');
  const base = `work/${area}/${k.dated ? `${on}-` : ''}${name}`;
  const file = k.folder ? `${base}/README.md` : `${base}.md`;
  if (existsSync(at(file))) fail(`${file} is there already`);
  const owner = a.owner || repositoryOwner() || (git(root, ['config', 'user.name']) ?? '');
  const text = [
    '---',
    `kind: ${kind}`,
    'title: ""',
    `owner: ${JSON.stringify(owner)}   # who decides about this piece`,
    `status: draft          # draft, ready (a person read it and said yes), ${k.goes_out ? 'out (a person sent it), ' : ''}retired`,
    ...list(k.needs).map((n) => `${n}:`),
    'uses: []               # the facts it relies on: POL-..., CLM-..., MET-..., SC-..., flow:<id>, contract:<name>, or the piece it is made from',
    '---',
    ...Object.entries(k.sections ?? {}).flatMap(([s, hint]) => ['', `## ${s}`, `<!-- ${hint ?? ''} -->`]),
    '',
  ].join('\n');
  mkdirSync(dirname(at(file)), { recursive: true });
  writeFileSync(at(file), text);
  say(file);
  process.exit(0);
}

if (cmd === 'confirm') {
  if (!args.length) fail('Usage: work.mjs confirm <file>...');
  const { facts: f, areas: known, files } = load();
  for (const arg of args) {
    if (!existsSync(at(arg))) fail(`${arg} does not exist`);
    const file = relative(root, resolve(root, arg)).replaceAll('\\', '/');
    const [p] = pieces([file], known);
    if (!p?.head) fail(p ? `${file} has no header` : `${file} is not a piece of an area in work/`);
    const { head, body, text } = p;
    const ids = list(head.uses);
    const missing = ids.filter((id) => !f.has(id));
    if (missing.length) fail(`${file} uses ${missing.join(', ')}, which does not exist here`);
    const old = ids.filter((id) => over(f.get(id)));
    if (old.length) fail(old.map((id) => `${file} uses ${id}, which was true until ${f.get(id).until} (${f.get(id).where}). Say it without, or renew it there first`).join('\n'));
    const marks = Object.fromEntries(ids.map((id) => [id, f.get(id).stamp]));
    const was = head.checked?.text;
    if (p.area.kinds[head.kind]?.goes_out) marks.text = versionOf(p, files);
    const reworded = Boolean(was && marks.text && was !== marks.text);
    if (reworded && CHECKED.includes(head.status) && String(head.ok?.on) !== today) {
      fail(`${file} has new words since ${head.ok?.by ?? 'somebody'} said yes${head.ok?.on ? ` on ${head.ok.on}` : ''}. Show them this version. When they say yes: ok: { by: "<name>", on: ${today} }, then confirm again`);
    }
    if (reworded && head.status === 'draft') marks.text = was;   // the yes that stands in the header was for those words
    const live = head.status === 'out' && reworded;
    const doc = yaml(root).parseDocument(text.match(FRONT)[1]);
    if (Object.keys(marks).length) doc.set('checked', doc.createNode(marks, { flow: true }));
    else doc.delete('checked');
    if (live) doc.set('status', 'ready');
    writeFileSync(at(file), `---\n${doc.toString({ lineWidth: 0 }).trimEnd()}\n---\n${body}`);
    say(`${file}: ${ids.length ? `checked against ${ids.join(', ')}` : 'relies on no facts'}${live ? `. It is out with other words, so it is "ready" again: a person puts this version up (${head.out?.where ?? 'where it is'}), then status: out` : ''}`);
  }
  process.exit(0);
}

if (cmd === 'uses') {
  const id = args[0];
  if (!id) fail('Usage: work.mjs uses <POL-..., CLM-..., MET-..., SC-..., flow:<id>, contract:<name> or the path of a piece>');
  const w = load();
  const f = w.facts.get(id);
  if (!f) fail(`${id} is not a fact here. Known: ${[...w.facts.values()].filter((x) => !x.piece).map((x) => x.id).join(', ') || 'none yet'}, and every piece by its path`);
  say(`${id} (${f.where})${f.planned ? `, only planned: ${f.planned}` : ''}${f.changing ? `, about to change: openspec/changes/${f.changing}` : ''}`);
  const using = w.pieces.filter((p) => list(p.head?.uses).includes(id));
  for (const p of using) say(`  ${p.file}: ${p.area.title}, ${p.head.status}, ${p.head.owner}`);
  const word = id.replace(/^(flow|contract):/, '');
  const elsewhere = w.files.filter((x) => x !== f.where && !using.some((p) => p.file === x) && !x.startsWith('openspec/changes/archive/') && !UNREADABLE.test(x) && !PICTURE.test(x)
    && new RegExp(`(?<![\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(read(x)));
  for (const x of elsewhere) say(`  ${x}${x.startsWith('docs/adr/') ? `: ${read(x).match(/^# +(.+)$/m)?.[1] ?? ''}` : ''}`);
  if (!using.length && !elsewhere.length) say('  nothing relies on it yet');
  const past = history(id);
  if (past.length) { say('How it came to be:'); for (const p of past) say(`  ${p.on} ${p.change}: ${p.said}${p.why ? `\n    why: ${p.why}` : ''}`); }
  process.exit(0);
}

if (cmd === 'board') {
  const w = load();
  const who = args[0]?.replace(/^@/, '').toLowerCase();
  const mine = (...names) => !who || names.flatMap(list).some((n) => String(n ?? '').replace(/^@/, '').toLowerCase() === who);
  const days = (d) => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  const when = (d) => { const n = days(d); return Number.isNaN(n) ? d : n < 0 ? `${d}, ${-n} day${n === -1 ? '' : 's'} late` : n === 0 ? `${d}, today` : `${d}, in ${n} day${n === 1 ? '' : 's'}`; };
  const decides = [...w.areas.values()].filter((a) => who && list(a.owner).length && mine(a.owner)).map((a) => a.title);
  if (decides.length) say(`Decides in: ${decides.join(', ')}`);
  const open = w.projects.filter((p) => p.items.some((i) => i.state !== 'done' && mine(p.owner, i.who)));
  for (const p of open) {
    const done = new Set(p.items.filter((i) => i.state === 'done').map((i) => i.id));
    say(`${p.title}: ${done.size} of ${p.items.length} done, due ${when(p.due)}, ${p.owner}`);
    say(`  goal: ${p.goal}`);
    for (const i of p.items.filter((x) => x.state !== 'done' && mine(p.owner, x.who))) {
      const waits = list(i.after).filter((a) => !done.has(a));
      say(`  ${(waits.length ? 'waits' : i.state === 'todo' ? 'next' : i.state).padEnd(13)} ${i.area}: ${i.what} (${i.who})${i.due ? `, due ${when(i.due)}` : ''}${waits.length ? `, until: ${waits.join(', ')}` : ''}`);
    }
  }
  const back = w.pieces.filter((p) => p.head?.every && ['ready', 'out'].includes(p.head.status) && mine(p.head.owner))
    .map((p) => ({ p, ...dueAgain(p.head, w.pieces) })).filter((x) => x.due && days(x.due) <= 7).sort((a, b) => a.due.localeCompare(b.due));
  if (back.length) { say('Comes back:'); for (const x of back) say(`  ${x.p.head.title} (${x.p.head.owner}): due ${when(x.due)}${x.last ? `, last ${x.last}` : ', never done yet'}. ${x.p.file}`); }
  const asks = w.requests.filter((r) => !DONE.includes(r.status)).map((r) => ({ ...r, whose: list(r.who ?? w.areas.get(r.to)?.owner) }));
  const todo = tasks([...w.pieces, ...asks.map((r) => ({ file: r.file, body: r.body, head: { owner: r.whose } }))]).filter((t) => mine(t.who)).sort((a, b) => (a.by ?? '9').localeCompare(b.by ?? '9'));
  if (todo.length) { say('To do:'); for (const t of todo) say(`  ${t.what}${t.by ? ` (${when(t.by).replace(`${t.by}, `, '')})` : ''}. ${t.file}`); }
  const inProject = new Set(open.flatMap((p) => p.items.map((i) => i.piece)));
  const send = w.pieces.filter((p) => p.head?.status === 'ready' && p.area.kinds[p.head.kind]?.goes_out && !inProject.has(p.file) && mine(p.head.owner));
  if (send.length) { say('Ready, a person sends it:'); for (const p of send) say(`  ${p.file}: ${p.head.title} (${p.head.owner})${p.head.out?.where ? `, in place of what is at ${p.head.out.where}` : ''}`); }
  const drafts = w.pieces.filter((p) => p.head?.status === 'draft' && !inProject.has(p.file) && mine(p.head.owner));
  if (drafts.length) { say('Drafts:'); for (const p of drafts) say(`  ${p.file}: ${p.head.title || 'no title yet'} (${p.head.owner})${p.head.out?.where ? `. The last version is at ${p.head.out.where}` : ''}`); }
  const again = w.pieces.filter((p) => p.head?.look_again && String(p.head.look_again) <= today && p.head.status !== 'retired' && mine(p.head.owner));
  if (again.length) { say('Look again (what came of it, is it still right):'); for (const p of again) say(`  ${p.file}: since ${p.head.look_again} (${p.head.owner})`); }
  const asked = asks.filter((r) => mine(r.whose, w.areas.get(r.to)?.owner));
  if (asked.length) { say('Asked of another area:'); for (const r of asked) say(`  ${r.to ?? 'no area yet'}: ${r.title ?? r.file} (${r.status}${r.by ? `, due ${when(String(r.by))}` : ''}, ${r.file})`); }
  const before = problems.length;
  for (const p of w.pieces) if (p.head && p.area.kinds[p.head.kind] && mine(p.head.owner)) checkPiece(p, w.facts, {}, w.files);
  const OLD = /changed since this text was checked|was true until/;
  const stale = [...problems, ...notes].filter((x) => OLD.test(x));
  if (stale.length) { say('Says something that changed or is over:'); for (const s of stale) say(`  ${s.replace(VERSION, '').split('. ')[0]}`); }
  const other = problems.slice(before).filter((x) => !OLD.test(x));
  if (other.length) { say('Does not pass the check:'); for (const s of other) say(`  ${s.split('. ')[0]}`); }
  if (!open.length && !back.length && !todo.length && !send.length && !drafts.length && !again.length && !asked.length && !stale.length && !other.length) say('Nothing is open.');
  process.exit(0);
}

// Two changes can each be right and not fit together once both are in: a rule on one side, a text about it on the other. Then
// main has a problem, and everybody else's pull request would fail for it. These are the lines this check says about main
// itself, without the files this change touches. Empty when there is no main to compare with, and on main. In a workspace with no
// change yet, everything is main's.
function already() {
  const g = (...a) => git(root, a);
  const [, first, second] = (g('rev-list', '--parents', '-n', '1', 'HEAD') ?? '').split(' ');
  const base = second && second === process.env.HEAD_SHA ? first   // the gate checks the merge of main and the pull request
    : process.env.BASE_SHA || (g('merge-base', 'HEAD', 'origin/main') ?? g('merge-base', 'HEAD', 'origin/HEAD'));
  const names = (s) => (s ?? '').split('\0').filter(Boolean);
  const changed = base ? [...names(g('diff', '--name-only', '--relative', '-z', base)), ...names(g('ls-files', '--others', '--exclude-standard', '-z'))] : [];
  if (!changed.length) return base && !/^(?:main|master)?$/.test(g('branch', '--show-current') ?? '') ? { has: () => true } : new Set();
  const files = names(g('ls-tree', '-r', '-z', `${base}:${g('rev-parse', '--show-prefix') ?? ''}`)).map((l) => l.match(/^100\d+ blob (\w+)\t(.+)$/s))
    .filter((m) => m && /^(?:work|docs|product|openspec|src|tests)\//.test(m[2])).map(([, id, path]) => ({ id, path, empty: PICTURE.test(path) || UNREADABLE.test(path) || /^(?:src|tests)\//.test(path) }));   // of code, only that it is there
  const blobs = spawnSync('git', ['cat-file', '--batch'], { cwd: root, input: files.filter((f) => !f.empty).map((f) => `${f.id}\n`).join(''), maxBuffer: 256 << 20 }).stdout;
  const dir = mkdtempSync(join(tmpdir(), 'kit-work-'));
  try {
    let i = 0;
    for (const f of files) {
      mkdirSync(join(dir, dirname(f.path)), { recursive: true });
      if (f.empty) { writeFileSync(join(dir, f.path), ''); continue; }
      const start = blobs.indexOf(10, i) + 1;   // "<id> blob <size>", then that many bytes and a line end
      const end = start + Number(blobs.toString('utf8', i, start).trim().split(' ')[2]);
      writeFileSync(join(dir, f.path), blobs.subarray(start, end));
      i = end + 1;
    }
    git(dir, ['init', '-q']);
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'check', '--alone'], { cwd: dir, env: { ...process.env, KIT_TODAY: today }, encoding: 'utf8', maxBuffer: 64 << 20 });
    return new Set(r.status === 1 ? r.stderr.trim().split('\n').filter((l) => !changed.some((f) => l.startsWith(`${f}:`))) : []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

if (cmd === 'check') {
  const w = load();
  const words = headOf('work/facts/voice.md');
  for (const p of w.pieces) checkPiece(p, w.facts, words, w.files);
  const code = new Set(w.requests.filter((r) => r.to === 'development').map((r) => r.file));   // as public as the code: how a builder hands red work over
  const personal = [];
  const contacts = new Set(list(headOf('work/facts/company.md').contacts).map((c) => String(c).toLowerCase()));
  for (const file of w.files.filter((f) => OURS.test(f))) {
    const [, dir, folder, more] = file.match(/^work\/([^/]+)\/(?:([^/]+)\/)?(.+)$/) ?? [];
    if (/^work\/[^/]+$/.test(file) && !SHIPPED.test(file)) problems.push(`${file}: a piece belongs to an area: work/<area>/. Start it with: node tools/kit/work.mjs new <area> <kind> <name>`);
    else if (dir && !['facts', 'projects'].includes(dir) && !w.areas.has(dir)) problems.push(`${file}: work/${dir}/ has no PLAYBOOK.md, so it is not an area yet`);
    else if (folder && w.areas.has(dir) && !w.pieces.some((p) => p.file === `work/${dir}/${folder}/README.md`)) problems.push(`${file}: work/${dir}/${folder}/ has no README.md, so nobody checks ${more}. A piece is one file, or a folder with a README.md`);
    if (PICTURE.test(file)) continue;
    if (UNREADABLE.test(file) || readFileSync(at(file)).subarray(0, 8000).includes(0)) { problems.push(`${file}: this check cannot read it. Keep the text here as Markdown or CSV, and the file itself in ~/Outputs or your drive, with a link`); continue; }
    const found = new Map();
    const lines = read(file).split('\n');
    const seen = MARKUP.test(file) ? withoutTags(read(file)).split('\n') : lines;   // the numbers of a drawing are no phone numbers
    lines.forEach((line, n) => {
      for (const [what, re, real] of PERSONAL) for (const hit of (what === 'an email address' ? line : seen[n]).matchAll(re)) if (real(hit[0], contacts)) found.set(what, [...(found.get(what) ?? []), n + 1]);
    });
    for (const [what, at1] of found) {
      const [first, ...more] = [...new Set(at1)];
      personal.push(`${file}:${first}: ${what}${more.length ? `, and on ${more.length} more lines` : ''}`);
    }
  }
  const main = (problems.length || personal.length) && !args.includes('--alone') ? already() : new Set();
  const here = (l) => !main.has(l);
  const mine = [...problems.filter(here), ...personal.filter(here)];
  if (personal.some(here)) mine.push('Git keeps personal data for good: write a role or a customer number, and leave the details in the tool they came from. An example ends in example.com. An address or a number of the company itself: "contacts" in work/facts/company.md');
  if (notes.length) say([...new Set(notes)].map((n) => `note: ${n}`).join('\n'));
  const shown = (l) => (args.includes('--alone') ? l : l.replace(VERSION, ''));
  for (const l of [...problems, ...personal].filter((x) => main.has(x))) say(`main has this already, it does not stop you: ${shown(l)}`);
  if (mine.length) fail([...new Set(mine)].map(shown).join('\n'));
  const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  say(`work passed: ${count(w.pieces.length, 'piece')} and ${count(w.projects.length, 'project')} in ${w.areas.size} areas. Rules, claims and metrics to rely on: ${[...w.facts.values()].filter((x) => !x.piece).length}`);
  process.exit(0);
}

fail('Usage: work.mjs areas | new <area> <kind> <name> | check | confirm <file>... | uses <fact> | board [@who]', 2);
