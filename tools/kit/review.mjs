#!/usr/bin/env node
// The gate's AI review (.github/workflows/gate.yml). It runs in a checkout of main, with the pull request in pr/.
//
// - Every line gets read. A big change is cut into parts, each for a reader of its own, and one that is too big for that is
//   turned away before it costs anything. Each part ends with a code that its reader has to give back.
// - A finding blocks unless a second reader, who did not write it, shows from the files that it is wrong.
// - The owner has the last word: with a comment on the pull request they accept the findings on one commit.
//
// It writes review.md, which the gate posts on the pull request, and ends with an error when something blocks.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git, isUnset } from './lib.mjs';

const PART = 60_000;   // bytes, what one reader reads to the end
const PARTS = 5;
const { GH_TOKEN, ...env } = process.env;   // the readers get no token for GitHub
const size = (s) => Buffer.byteLength(s);
const kit = (f) => readFileSync(join('tools/kit', f), 'utf8');

const named = JSON.parse(kit('kit.config.json')).owner;
const owner = named && !isUnset(named) ? named : env.REPO_OWNER;
const word = ['owner-accepts-findings', env.HEAD_SHA].join(' ');
const decide = `The owner can decide otherwise: ${owner} writes this line as a comment here, then presses "Re-run failed jobs" on the check.\n\n\`\`\`\n${word}\n\`\`\``;

// With an error the gate stops the pull request, and what to do about it comes last. It is in the log too: a pull request from a
// fork gets no comment. What a reader says is not, because GitHub would follow commands in it. GitHub takes 65,536 characters.
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}\n\n(cut off here)` : s);
function end(text, error, next = '') {
  writeFileSync('review.md', `${text}\n${next && `\n---\n${next}\n`}`);
  if (!error) return;
  console.log(`::error::${error}${next && `\n${next}`}`);
  process.exitCode = 1;
}

// ---------------------------------------------------------------- the owner's word
// A comment by the owner that is this line and nothing else. Everyone who can push can also edit it, so one that was edited does
// not count, and neither does what an app writes for them.
function accepted() {
  const r = spawnSync('gh', ['api', '--paginate', `repos/${env.REPO}/issues/${env.PR}/comments?per_page=100`, '--jq', '.[] | @json'], { env: process.env, encoding: 'utf8', maxBuffer: 64 << 20 });
  const comments = (r.stdout ?? '').split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  return comments.find((c) => c.user?.type === 'User' && c.user.login.toLowerCase() === owner.toLowerCase() && !c.performed_via_github_app
    && c.created_at === c.updated_at && String(c.body).replace(/^[\s`]+|[\s`]+$/g, '') === word)?.html_url;
}

// ---------------------------------------------------------------- the change, in parts
// Only "\n" ends a line here, and only a line of the diff itself starts with "diff --git": the lines of a file start with
// "+", "-" or a space. So nothing that a file says can hide the rest of it. Characters that a reader would not see, or that
// would keep their tool from opening the file, get a name.
const seen = (s) => s.replace(/(?!\t|\r$)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>`);
function filesOf(diff) {
  const files = [];
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) files.push({ head: [line], lines: [] });
    else { const f = files.at(-1); (f.lines.length || line.startsWith('@@ ') ? f.lines : f.head).push(line); }
  }
  for (const f of files) {
    f.head = f.head.map(seen);
    const after = (start) => f.head.find((l) => l.startsWith(start))?.slice(start.length).replace(/\t$/, '');
    f.name = after('+++ b/') ?? after('rename to ') ?? after('--- a/') ?? f.head[0].slice(f.head[0].lastIndexOf(' b/') + 3);
    const media = MEDIA.test(f.name) && f.lines.some((l) => l.includes('\0'));
    f.lines = media ? [] : f.lines.map(seen);
    f.added = f.lines.filter((l) => l.startsWith('+'));
    f.removed = f.lines.filter((l) => l.startsWith('-'));
    f.left = leftOut(f, media);
    f.show = f.left ? [`(Not shown: ${f.left})`] : f.lines;
    f.size = size([...f.head, ...f.show].join('\n'));
  }
  return files;
}

// Every name here is red in zones.yaml, so the owner approves the change.
const LOCK = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lock|uv\.lock|poetry\.lock|Pipfile\.lock|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock)$/;
const MEDIA = /\.(?:png|jpe?g|gif|webp|avif|heic|tiff?|bmp|ico|icns|psd|ai|sketch|fig|pdf|epub|woff2?|ttf|otf|eot|mp[34]|m4[av]|mov|webm|wav|ogg|zip|gz|docx|xlsx|pptx|od[tsp]|pages|numbers|key)$/i;
// What nobody reads line by line, and what a reader should know instead.
function leftOut({ name, head, added, removed }, media) {
  if (head.some((l) => l.startsWith('deleted file mode'))) return 'deleted. Main, in the root of this folder, still has it.';
  if (media) return `not text. Open pr/${name} to see it.`;
  if (!LOCK.test(name)) return null;
  // Where the new lines load from, the rarest first: https://host/..., git+ssh://git@host/..., git@host:..., github:owner/..., also
  // with a / or a letter that is written as \/ or \u002f.
  const plain = added.join('\n').replace(/\\(?:u([\da-fA-F]{4})|x([\da-fA-F]{2})|U00([\da-fA-F]{6}))/g, (all, u, x, U) => String.fromCodePoint(Math.min(parseInt(u ?? x ?? U, 16), 0x10ffff))).replaceAll('\\/', '/');
  const hosts = new Map();
  for (const m of plain.matchAll(/[a-z][a-z\d+.-]{0,19}:\/\/(?:[^/\s"'@]{0,200}@)?([^/\s"'#?,)\]}]{1,255})|[\w.-]{1,64}@([\w.-]{1,255}):(?=[\w~]|\/(?!\/))|\b(github|gitlab|bitbucket|gist):(?=[\w.-]+\/)/gi)) {
    const host = seen(m[1] ?? m[2] ?? m[3]).toLowerCase();
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
  }
  const list = [...hosts].sort((a, b) => a[1] - b[1]).map(([host, n]) => `${host} (${n})`);
  return `written by a package manager, ${added.length} lines added and ${removed.length} removed.${list.length ? ` The new lines load from: ${list.slice(0, 20).join(', ')}${list.length > 20 ? ` and ${list.length - 20} more` : ''}.` : ''}`;
}

// A file that does not fit goes on in the next part, with the line numbers it has reached. A very long line goes on in a new
// one that starts with "~", because the readers' tool shows only the start of it.
function cut(files) {
  const parts = [];
  let part;
  const next = () => parts.push(part = { text: '', size: 0, names: [] });
  const add = (s) => { part.text += `${s}\n`; part.size += size(s) + 1; };
  next();
  for (const f of files) {
    if (part.size + f.size > PART && (f.size <= PART / 4 || part.size > PART * 3 / 4)) next();
    part.names.push(f.name);
    add(f.head.join('\n'));
    let old = 0, now = 0;
    for (const line of f.show) {
      for (const [i, piece] of (line.match(/[^]{1,1500}/gu) ?? ['']).entries()) {
        if (part.size + size(piece) + 2 > PART) { next(); part.names.push(f.name); add(`${f.head[0]} (goes on)\n@@ -${old} +${now} @@`); }
        add(i ? `~${piece}` : piece);
      }
      const hunk = line.match(/^@@ -(\d+)\S* \+(\d+)/);
      if (hunk) [old, now] = [Number(hunk[1]), Number(hunk[2])];
      else { if (/^[ -]/.test(line)) old++; if (/^[ +]/.test(line)) now++; }
    }
  }
  return parts;
}

// Claude Code follows the agent files of a folder it reads in. The pull request's own are material to judge, so they move out
// of pr/ and get names that Claude Code does not know: pr-agent-files/dot-claude/settings.json.txt.
const AGENT_FILE = /(?:^|\/)(?:\.claude\/|\.agents\/|(?:CLAUDE|CLAUDE\.local|AGENTS)\.md$|\.mcp\.json$)/;
function setAside(dir = '') {
  for (const e of readdirSync(join('pr', dir), { withFileTypes: true })) {
    const name = join(dir, e.name), from = join('pr', name);
    if (name === '.git') continue;
    if (e.isSymbolicLink()) rmSync(from);   // it could point anywhere on this machine
    else if (e.isDirectory()) setAside(name);
    else if (AGENT_FILE.test(name)) {
      const to = join('pr-agent-files', `${name.replace(/(^|\/)\.(claude|agents)(?=\/)/g, '$1dot-$2')}.txt`);
      mkdirSync(dirname(to), { recursive: true });
      renameSync(from, to);
    }
  }
}

// ---------------------------------------------------------------- the readers
const CLAUDE = ['-y', `@anthropic-ai/claude-code@${env.CLAUDE_CODE_VERSION}`];
const ask = (who, prompt, code) => new Promise((resolve) => {
  const p = spawn('npx', [...CLAUDE, '-p', prompt, '--restricted', '--tools', 'Read,Glob,Grep', '--disallowedTools', 'mcp__*',
    '--max-turns', '30', '--max-budget-usd', '3', '--no-session-persistence', '--output-format', 'json'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  p.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
  p.on('error', () => resolve(answer(who, '', code))).on('close', () => resolve(answer(who, out, code)));
});
// Who gives no result gets a second try, unless they stopped at a limit.
async function read(who, prompt, code) {
  const a = await ask(who, prompt, code);
  return a.blocks === null && !a.limit ? ask(who, prompt, code) : a;
}
// What a reader reads ends with a code, and the last line of their answer has it. So they got to the end, and a line that they
// only quote from the pull request is no result.
const newCode = () => randomBytes(4).toString('hex');
const LAST_LINE = /(?:^|\n)[ *`]*BLOCKERS=(\d+)(?:[\s,;*`]+CODE=(\w+))?[\s*`]*$/;
const LIMITS = { error_max_turns: 'it stopped at its limit of turns', error_max_budget_usd: 'it stopped at its budget' };
function answer(who, out, code) {
  let r = {};
  try { r = JSON.parse(out) ?? {}; } catch { /* no answer */ }
  const said = String(r.result ?? '').trim(), [, count, given] = said.match(LAST_LINE) ?? [];
  const fine = r.subtype === 'success' && !r.is_error && given === code;
  const why = LIMITS[r.subtype] ?? (count && !r.is_error ? 'it did not read to the end' : said.split('\n')[0].slice(0, 200).replace(/::|##\[/g, ' ') || r.subtype || 'no answer');
  console.log(`${who}: ${fine ? `${count} blocking` : `no result, ${why}`}. ${r.num_turns ?? '?'} turns, $${Number(r.total_cost_usd ?? 0).toFixed(2)}`);
  return { blocks: fine ? Number(count) : null, text: said.replace(LAST_LINE, '').trim(), why, limit: r.subtype in LIMITS };
}

// ---------------------------------------------------------------- the findings
// A finding is a line "pr/<file>:<line> / ...". It gets a number, and what the second reader says about that number counts for
// it alone: it is dropped when they call it wrong and end with the line that shows it. Gives the numbers of those that stand,
// how many stand that no line tells (nobody can check those), and why the second reader gave no result, if they did not.
const FINDING = /^[ \t>*#-]*(?:\d+[.)][ \t]+)?(?=[*`"']*pr\/.*?:\d)/;
const VERDICT = /^[ \t>*#-]*(?:finding )?(\d+)[ \t.):*-]+(?:is )?(stands|wrong)\b[ \t.:*]*(.*)$/gim;
async function check(first) {
  const all = [];
  let untold = 0, why = '';
  for (const a of first.filter((x) => x.blocks)) {
    a.lines = a.text.split('\n').map((l) => (FINDING.test(l) ? { n: all.push(l), text: l.replace(FINDING, '') } : { text: l }));
    untold += Math.max(0, a.blocks - a.lines.filter((l) => l.n).length);
  }
  const say = (l) => (l.n ? `${l.n}. ${l.text}` : l.text), numbers = all.map((_, i) => i + 1), wrong = new Map();
  if (all.length) {
    const code = newCode();
    writeFileSync('findings.md', `${first.flatMap((a) => (a.lines ? [a.lines.map(say).join('\n')] : [])).join('\n\n')}\n\n(The end. CODE=${code})\n`);
    const second = await read('Second reader', kit('review-check-prompt.md'), code), verdicts = [...second.text.matchAll(VERDICT)];
    if (second.blocks === null) why = second.why;
    else for (const n of numbers) {
      const its = verdicts.filter((v) => Number(v[1]) === n);
      if (its.length === 1 && /wrong/i.test(its[0][2]) && /\S:\d+(?:[-–]\d+)?[^\w\n]*$/.test(its[0][3])) wrong.set(n, its[0][3]);
    }
    if (second.blocks > all.length - wrong.size) wrong.clear();   // their lines say one thing and their count another
  }
  for (const a of first) if (a.lines) a.text = a.lines.map((l) => say(l) + (wrong.has(l.n) ? `\n   **Does not block.** The second reader: ${wrong.get(l.n)}` : '')).join('\n');
  return { stand: numbers.filter((n) => !wrong.has(n)), untold, why };
}

async function review() {
  if (env.AI_REVIEW === 'off') return end('AI review is off ("aiReview": "off" in tools/kit/kit.config.json on main).\n\nBLOCKERS=0');
  const link = accepted();
  if (link) return end(`${owner} read the findings on ${env.HEAD_SHA} and accepts them: ${link}\n\nBLOCKERS=0`);
  if (!env.ANTHROPIC_API_KEY && !env.CLAUDE_CODE_OAUTH_TOKEN) {
    const msg = 'AI review needs a repository secret: CLAUDE_CODE_OAUTH_TOKEN (made with: claude setup-token) or ANTHROPIC_API_KEY. Pull requests from forks get no secrets. To run without it, see "AI review first" in docs/github-setup.md.';
    return end(msg, msg, decide);
  }

  const diff = git('pr', ['diff', '--text', '--no-ext-diff', '--no-textconv', `${env.BASE_SHA}...${env.HEAD_SHA}`], { maxBuffer: 1 << 30 });
  if (!diff) throw new Error('git shows no difference from main');
  setAside();
  const files = filesOf(diff), parts = cut(files), of = parts.length;
  writeFileSync('pr.diff', `${files.flatMap((f) => [...f.head, ...f.lines]).join('\n')}\n`);
  if (of > PARTS) {
    const biggest = files.sort((a, b) => b.size - a.size).slice(0, 5).map((f) => `- ${f.name}: ${Math.ceil(f.size / 1000)} KB`);
    const msg = `This pull request is too big for the AI review: it would take ${of} readers, and ${PARTS} is the limit. Split it into smaller ones.`;
    return end(`${msg} The biggest files:\n\n${biggest.join('\n')}`, msg, decide);
  }
  const list = files.slice(0, 400).map((f) => `  ${f.name} ${f.left ? '(not shown)' : `(+${f.added.length} -${f.removed.length})`}`).join('\n') + (files.length > 400 ? `\n  and ${files.length - 400} more` : '');
  mkdirSync('pr-parts', { recursive: true });
  const codes = parts.map(newCode);
  parts.forEach((p, i) => writeFileSync(`pr-parts/${i + 1}.diff`, `Part ${i + 1} of ${of}. The whole change:\n${list}\n\n${p.text}\n(The end of part ${i + 1}. CODE=${codes[i]})\n`));

  spawnSync('npx', [...CLAUDE, '--version'], { env, stdio: 'ignore' });   // installs it once, before several start together
  const first = await Promise.all(parts.map((_, i) => read(`Part ${i + 1} of ${of}`, `${kit('review-prompt.md')}\nYour part: pr-parts/${i + 1}.diff (part ${i + 1} of ${of}).\n`, codes[i])));
  const { stand, untold, why } = await check(first), blocks = stand.length + untold;
  const texts = first.map((a, i) => (of > 1 ? `### Part ${i + 1} of ${of}: ${parts[i].names.slice(0, 8).join(', ')}${parts[i].names.length > 8 ? ', ...' : ''}\n\n` : '') + (a.blocks === null ? `No result: ${a.why}` : clip(a.text, 10_000)));
  const not = files.filter((f) => f.left).map((f) => `- ${f.name}: ${f.left}`);
  if (not.length) texts.push(`Not read line by line:\n\n${clip(not.join('\n'), 10_000)}`);
  if (why) texts.push(`Every finding stands, because the second reader gave no result: ${why}`);
  const text = texts.join('\n\n'), failed = first.find((a) => a.blocks === null);
  if (!failed && !blocks) return end(`${text}\n\nBLOCKERS=0`);
  const error = blocks ? `${blocks} blocking ${blocks > 1 ? 'findings' : 'finding'}. See the review comment on the pull request.` : `The AI review gave no result: ${failed.why}`;
  const next = blocks ? `Fix what blocks${untold ? '' : ` (${stand.join(', ')})`} and push.` : 'Press "Re-run failed jobs" on the check. If it happens again, check the secret: "AI review first" in docs/github-setup.md.';
  return end(text, error, `${next} ${decide}\n\nBLOCKERS=${blocks || '?'}`);
}

review().catch((e) => { const msg = `The AI review could not run: ${e.message.split('\n')[0]}`; end(msg, msg, decide); });
