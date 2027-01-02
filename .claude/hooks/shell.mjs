// Reads a shell command the way the shell reads it, as far as guard.mjs needs it: quotes, redirections, subshells, heredocs,
// what runs inside $(...), what a variable may hold that the same text sets, and the folders a command may run in. It does not
// know which branch runs. What it cannot read to the end is an error, never a silent guess.
// tools/kit/test/shell.test.mjs compares it with the bash and zsh of the machine.
import { existsSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { homedir, tmpdir } from 'node:os';

export const HOME = homedir();
export const CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || join(HOME, '.claude');

// A path as the shell will see it, as far as the variables are known. What is not known stays in it: $NAME, $().
export function pathIn(dir, t) {
  const path = t.replace(/^~(?=$|\/)/, HOME).replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a, b) =>
    ({ HOME, PWD: dir, TMPDIR: tmpdir(), CLAUDE_CONFIG_DIR: CONFIG_DIR, CLAUDE_PROJECT_DIR: process.env.CLAUDE_PROJECT_DIR })[a ?? b] ?? all);
  // Nobody knows where $v/.. is. It is not the folder that $v stands in here: v may be a/b.
  let lost = false;
  const parts = [];
  for (const p of `${isAbsolute(path) ? '' : dir}/${path}`.replace(/\$\{[^{}]*\}/g, '$()').split(sep === '/' ? '/' : /[\\/]/)) {
    if (p === '..') { if (unknown(parts.pop() ?? '')) { lost = true; parts.length = 0; } }
    else if (p && p !== '.') parts.push(p);
  }
  return lost ? join(somewhere(dir), ...parts) : resolve(dir, path);
}
export const unknown = (p) => /[$`]/.test(p);
// A folder that nobody knows, taken for one in here: that is where the guard looks closest.
const somewhere = (dir) => join(dir.replace(/[\\/][^\\/]*[$`].*$/, '') || sep, '$()');
const STAYS = /\$(?:\{(?:HOME|TMPDIR|CLAUDE_\w+_DIR)\}|(?:HOME|TMPDIR|CLAUDE_\w+_DIR)\b)/g;   // no command here sets these, so a variable may hold them

const OPENS = new Set(['{', '!', 'if', 'then', 'elif', 'else', 'while', 'until', 'do', 'coproc']);
// Commands that run the command behind them, with the letters of their options that take the next word.
const WRAPPERS = new Map(Object.entries({ sudo: 'CDghpRrTtUu', doas: 'Cu', env: 'CPu', timeout: 'ks', gtimeout: 'ks', nice: 'n', time: 'fo', exec: 'a',
  caffeinate: 'tw', stdbuf: 'eio', xargs: 'adEIJLnPRSs', command: '', builtin: '', noglob: '', nocorrect: '', nohup: '', corepack: '', npx: 'p', pnpx: '', bunx: '', uvx: '' }));
const RUNNERS = { npm: /^(?:exec|x)$/, pnpm: /^(?:exec|dlx)$/, yarn: /^(?:exec|dlx)$/, bun: /^x$/, mise: /^(?:exec|x)$/, uv: /^run$/, poetry: /^run$/, bundle: /^exec$/ };
const SETS = /^[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=/;   // name=value
const TAKES = /^--(?:user|group|host|chdir|chroot|unset|signal|kill-after|adjustment|max-args|max-procs|max-lines|delimiter|arg-file|package)$/;
// The command itself, past VAR=value words, `if` and `{`, and wrappers such as sudo, `timeout 10` or npx (alone, env is the command).
export function command(words) {
  let i = 0, wrapper = words.length;
  while (i < words.length) {
    const name = basename(words[i]), letters = WRAPPERS.get(name);
    if (OPENS.has(words[i]) || SETS.test(words[i])) i++;
    else if (letters !== undefined && !(name === 'command' && /^-[vV]/.test(words[i + 1] ?? ''))) {
      wrapper = i++;
      const takes = letters && new RegExp(`^-[^-${letters}]*[${letters}]$`);
      for (; /^-/.test(words[i] ?? ''); i++) if (TAKES.test(words[i]) || (takes && takes.test(words[i]))) i++;
      if (/timeout$/.test(name)) i++;
    } else if (RUNNERS[name]?.test(words[i + 1] ?? '')) {
      wrapper = i;
      const rest = words.indexOf('--', i);
      for (i = rest < 0 ? i + 2 : rest + 1; rest < 0 && /^-/.test(words[i] ?? ''); i++) if (TAKES.test(words[i])) i++;
    } else break;
  }
  return words.slice(i < words.length ? i : wrapper);
}
export const nameOf = (words) => basename(command(words)[0] ?? '');
export const SHELL = /^(?:ba|z|da|k)?sh$/;
// The words behind a shell. at: the first that is no option, which is its program with -c, else its file. n: it only looks at it.
function optionsOf(words) {
  const has = { c: false, n: false, s: false };
  let at = 0;
  for (; /^[-+]./.test(words[at] ?? ''); at++) {
    if (words[at] === '--') { at++; break; }
    if (/^-[a-zA-Z]+$/.test(words[at])) for (const l of Object.keys(has)) has[l] ||= words[at].includes(l);
    if (/^(?:[-+][a-zA-Z]*[oO]|--rcfile|--init-file)$/.test(words[at])) at++;
  }
  return { ...has, at: words[at] === '-' ? at + 1 : at };
}
// Which word is the program of `sh -c`. -1: the shell reads it from its standard input or from a file.
export const dashC = (words) => { const { c, at } = optionsOf(words); return c ? at : -1; };
// Commands that look for a text or print it, and run none.
export const PATTERN_FIRST = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'sed', 'awk', 'gawk', 'mawk', 'jq', 'yq']);
export const PRINTS = new Set([...PATTERN_FIRST, 'echo', 'printf', 'print', 'test', '[', '[[', 'type', 'hash', 'which', 'whereis', 'man', 'command']);
// Is there a shell in these words that reads its commands from its input? Not with -c or a file, and bash -n only looks at them.
export function readsCommands(words) {
  const [first, file] = command(words);
  if (/^(?:source|\.)$/.test(first ?? '')) return file === '/dev/stdin';
  if (PRINTS.has(basename(first ?? ''))) return false;
  if (/^(?:at|batch)$/.test(basename(first ?? ''))) return !words.includes('-f');
  const k = words.findIndex((w) => SHELL.test(basename(w)));
  if (k < 0) return false;
  const rest = words.slice(k + 1), { c, n, s, at } = optionsOf(rest);
  return !c && !n && (s || at >= rest.length || rest[at] === '/dev/stdin');
}
// The command ssh runs on the other machine, and whether that one reads commands: a shell does when there is none.
function askedOf(words) {
  const rest = command(words).slice(1);
  let k = 0;
  while (rest[k]?.startsWith('-')) k += /^-[a-zA-Z]*[bcDEeFIiJLlmOopQRSWw]$/.test(rest[k]) ? 2 : 1;
  return rest.slice(k + 1).join(' ');
}
const readsThere = (words) => !askedOf(words) || askedOf(words).split(/[;&|\n]+/).some((x) => readsCommands(x.trim().split(/\s+/)));
// The file a command runs: sh x, . x, ./x, node x. Not one it only looks at (bash -n x, node --check x).
export const INTERPRETS = /^(?:python[\d.]*|node|ruby|perl|php|bun|deno|tsx|ts-node|zx|osascript|expect)$/;
function scriptOf(words) {
  const [first = '', ...rest] = command(words), name = basename(first), files = rest.filter((w) => !/^[-+]/.test(w));
  if (!SHELL.test(name) && !INTERPRETS.test(name) && !/^(?:source|\.)$/.test(name)) return first;
  if (SHELL.test(name)) { const { c, n, at } = optionsOf(rest); return c || n ? null : rest[at] ?? null; }
  const file = rest.findIndex((w) => !/^[-+]/.test(w));
  if (rest.slice(0, file < 0 ? undefined : file).some((w) => /^(?:-[ecl]|--eval|--check)$/.test(w))) return null;
  return files.find((f) => /[./]/.test(f)) ?? files[0] ?? null;
}
// Is this a program for another language that comes in through its input?
const readsProgram = (words) => { const [first = '', ...rest] = command(words); return INTERPRETS.test(basename(first)) && (rest.includes('-') || rest.every((w) => w.startsWith('-'))); };
// The shell commands in such a program: execSync('...'), os.system("..."), subprocess.run("...", shell=True).
const CALLS = /(?<!\w)(?:(?:exec(?:Sync|File|FileSync)|spawnSync|Popen|run|call|check_call|check_output|getoutput|shell_exec|passthru)\s*\(\s*|(?:exec|spawn|system|popen|do\s+(?:shell\s+)?script)\s*\(?\s*|\$(?=`))[frb]?('''|"""|["'`])([\s\S]*?)\1/g;
// In Ruby, Perl and PHP a text in `...` is a call as well.
const TICKS = /^(?:ruby|perl|php)$/;
const callsIn = (t, name) => [...[...t.matchAll(CALLS)].map((m) => m[2]), ...(TICKS.test(name) ? [...t.matchAll(/`((?:\\.|[^\\`])*)`|(?:%x|\bqx)\s*[({[|/]([^)}\]|/]*)/g)].map((m) => m[1] ?? m[2]) : [])];
// What echo, printf or the print of zsh prints.
export function printed({ words }) {
  const [name, ...rest] = command(words);
  if (!/^(?:echo|printf?)$/.test(name)) return '';
  const [form = '', ...more] = rest.filter((w) => !(name === 'print' ? /^-[a-zA-Z]*$/ : /^-[neE]+$/).test(w)).map(ansi), holes = /%[-+ #0-9.]*[a-zA-Z]/g;
  if (name !== 'printf' || !holes.test(form)) return [form, ...more].join(' ');
  let s = '';
  do s += form.replace(holes, () => more.shift() ?? ''); while (more.length);
  return s;
}
// The files that curl and wget write.
export function savedBy([name, ...w]) {
  const curl = basename(name) === 'curl', on = '^-[fgijkLnNqRsSv]*';   // letters that take no value
  const value = (letter, long) => w.flatMap((x, i) => (x === long || new RegExp(`${on}${letter}$`).test(x) ? [w[i + 1] ?? ''] : [x.match(new RegExp(`^${long}=(.*)|${on}${letter}(.+)`))?.slice(1).find((v) => v !== undefined) ?? []].flat()));
  const named = curl ? value('o', '--output') : value('O', '--output-document'), [dir] = curl ? value('$-', '--output-dir') : value('P', '--directory-prefix');
  const own = curl ? w.some((x) => new RegExp(`${on}O|^--remote-name`).test(x)) : !named.length;   // they keep the names they have there
  const there = own ? w.filter((x) => /^(?:https?:\/\/)?[^-/]\S*\/./.test(x)).map((x) => basename(x.replace(/[?#].*/, ''))) : [];
  return [...named.filter((x) => x && x !== '-' && !x.startsWith('/dev/')), ...there].map((f) => (dir && !isAbsolute(f) ? join(dir, f) : f));
}
// Commands that print or write nothing but what printed() and their heredoc say. Nobody knows what awk prints.
const SAYS_ALL = /^(?:|echo|printf?|cat|tee|sponge)$/;
// The pipelines a command is a part of, each with the group or loop that holds the command there (null: none).
export function pipesOf({ pipe }) {
  if (pipe.all) return pipe.all;
  pipe.all = new Map();
  for (let p = pipe, group = null; p; group = p.group, p = p.in) pipe.all.set(p, group);
  return pipe.all;
}
// Are two commands in one pipeline? Not when one group of it holds both.
export function piped(a, b) {
  if (a.pipe === b.pipe || (!a.pipe.in && !b.pipe.in)) return a.pipe === b.pipe;
  const its = pipesOf(b);
  for (const [p, group] of pipesOf(a)) if (its.has(p)) return !group || group !== its.get(p);
  return false;
}

// Variables whose value is a command that some program runs. In zsh, functions[f]=... is one too.
const HOLDS_COMMAND = /^(?:\w*(?:COMMAND|EDITOR|PAGER|ASKPASS)|VISUAL|BROWSER|GIT_SSH|(?:functions|g?aliases)\[[^\]]*\])\+?=./;
// Commands that a file is only something to look at or to move for.
const LOOKS = /^(?:|cat|less|more|head|tail|bat|wc|ls|stat|file|chmod|chown|touch|mkdir|rmdir|rm|mv|cp|ln|install|tee|sponge|git|gh|open|code|vim?|nvim|nano|diff|cmp|sort|uniq|cut|tr|tar|zip|unzip|g(?:un)?zip|shasum|sha256sum|md5|md5sum|shellcheck|shfmt|prettier|eslint|dos2unix|curl|wget|scp|rsync|export|cd)$/;
// Files that somebody else runs: git its hooks, cron its tables.
const RUN_BY_OTHERS = /(?:^|\/)(?:\.git\/hooks|\.husky|\.githooks|cron\.\w+|profile\.d)\/[^/]+$/;
// What a shell reads when it starts.
export const STARTUP_FILE = /^\.(?:zshrc|zshenv|zprofile|zlogin|zlogout|bashrc|bash_\w+|profile|envrc|kshrc|cshrc|tcshrc|login)$|\.fish$|^(?:zshrc|zshenv|zprofile|bashrc|bash\.bashrc|profile)$/;
const ESCAPES = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };
// What $'...' stands for.
const ansi = (s) => s.replace(/\\(?:x([\da-fA-F]{1,2})|u([\da-fA-F]{1,4})|U([\da-fA-F]{1,8})|([0-7]{1,3})|([\s\S]))/g, (all, x, u, U, o, c) =>
  (c ? ESCAPES[c] ?? all : String.fromCodePoint(o ? parseInt(o, 8) & 255 : parseInt(x ?? u ?? U, 16))));
const noEnd = (what) => { throw new Error(`${what} has no end`); };
const tooLong = () => { throw new Error('it is too long'); };
// a{b,c} is two words, unless its braces are quoted: those are kept apart until the word is done.
const APART = { '{': '\uE000', ',': '\uE001', '}': '\uE002' };
const quote = (s) => s.replace(/[{,}]/g, (c) => APART[c]);
const unquote = (s) => s.replace(/[\uE000-\uE002]/g, (c) => '{,}'[c.charCodeAt(0) - 0xe000]);
// What {01..10..3} and {a..e} stand for: {01,04,07,10}. $() when that is too long a list.
function range(a, b, by, letters) {
  const [from, to] = [Number(a), Number(b)], step = Math.abs(Number(by ?? 1)) || 1, n = Math.floor(Math.abs(to - from) / step) + 1;
  if (n > 50) return '$()';
  const wide = !letters && [a, b].some((x) => /^-?0\d/.test(x)) ? Math.max(a.length, b.length) : 0;
  const all = Array.from({ length: n }, (_, k) => from + (to < from ? -k : k) * step).map((x) => (letters ? String.fromCharCode(x) : x < 0 ? `-${String(-x).padStart(wide - 1, '0')}` : String(x).padStart(wide, '0')));
  return n === 1 ? all[0] : `{${[...new Set([...all, ...(wide ? all.map((x) => String(Number(x))) : [])])].join(',')}}`;   // an old bash writes 1, not 01
}
// A variable that can hold one of several values stands for all of them, in quotes too. Without quotes ('splits'), bash makes a
// word of each part of a value, and zsh does not. An array is all of its words at once ('all').
const MARK = { one: '\uE003', splits: '\uE006', all: '\uE007' };
const VALUES = /^([^\uE003\uE006\uE007]*)([\uE003\uE006\uE007])([^\uE003\uE005-\uE007]*)\uE005([\s\S]*)$/;
const partsOf = (v) => v.split(/\s+/).filter(Boolean);
const spread = (before, l, after) => l.map((x, k) => (k ? '' : before) + x + (k < l.length - 1 ? '' : after));
const splitIn = (before, v, after) => spread(before, v.split(/\s+/), after).filter(Boolean);
const valuesAs = (how, values, always) => (values.length === 1 && !always && !(how === 'splits' && /\s/.test(values[0])) ? quote(values[0]) : `${MARK[how]}${values.map(quote).join('\uE004')}\uE005`);
function braces(s, left = { n: 1000 }) {
  const [some, before, how, values = '', after] = s.match(VALUES) ?? [], each = values.split('\uE004');
  if (how === MARK.all) return spread(before, each, after).flatMap((x) => braces(x, left));
  if (some) return [...new Set(each.flatMap((v) => [...(how === MARK.splits && /\s/.test(v) ? splitIn(before, v, after) : []), before + v + after]))].flatMap((x) => braces(x, left));
  s = s.replace(/\{(?:(-?\d+)\.\.(-?\d+)|([a-zA-Z])\.\.([a-zA-Z]))(?:\.\.(-?\d+))?\}/g, (all, a, b, c, d, by) => range(a ?? c.charCodeAt(0), b ?? d.charCodeAt(0), by, !a));
  const m = s.match(/^((?:[^{]|\{(?![^{}]*,[^{}]*\}))*)\{([^{}]*,[^{}]*)\}([\s\S]*)$/);
  if (!m) return --left.n < 0 ? tooLong() : [unquote(s)];
  return m[2].split(',').flatMap((x) => braces(m[1] + x + m[3], left));
}

// The words it is with each of these values, a list for each.
function eachOf(s) {
  const [, before, how, values, after] = s.match(VALUES);
  return values.split('\uE004').flatMap((v) => [...(how === MARK.splits && /\s/.test(v) ? [splitIn(before, v, after)] : []), [before + v + after]]).map((l) => l.flatMap((x) => braces(x)));
}

// Does the last } of a word belong to no { in it?
const closesNothing = (w) => { let n = 0; for (const c of w.slice(0, -1)) n += c === '{' ? 1 : c === '}' && n ? -1 : 0; return !n; };

// The words of a command for each choice between these: a list of words for each place, and all of them at once. When there are
// too many to look at one by one, only one place changes at a time, and then the command with all of them has to do.
function choices(places, all) {
  if (!places.some((l) => l.length > 1)) return [];
  if (places.reduce((n, l) => n * l.length, 1) <= 50) return places.reduce((ways, l) => ways.flatMap((w) => l.map((x) => [...w, ...x])), [[]]);
  if (places.reduce((n, l) => n + (l.length > 1 ? l.length : 0), 0) > 100) return [];
  return places.flatMap((l, k) => (l.length > 1 ? l.map((x) => [...all.slice(0, k).flat(), ...x, ...all.slice(k + 1).flat()]) : []));
}

// Compound commands: a cd in one may not have happened, a file named behind its end is opened before it begins, and the next
// round of a loop begins where the last one ended.
const LOOPS = new Set(['while', 'until', 'for', 'select', 'foreach', 'repeat']);
const BEGINS = new Set(['{', 'if', 'case', ...LOOPS]);
const ENDS = new Map(Object.entries({ '}': (o) => o.w === '{' || o.brace, fi: (o) => o.w === 'if', esac: (o) => o.w === 'case', done: (o) => LOOPS.has(o.w), end: (o) => o.w === 'foreach' }));
const GOES_OVER = /^(?:for|select|foreach)$/;   // the loops that go over words
const LEAVES = new Set(['exit', 'return', 'break', 'continue']);
const GOES = /\b(?:cd|pushd|popd)\b/;
// Commands that do not fail. A cd fails when its folder is not there, which is looked at.
const NEVER_FAILS = /^(?:|:|true|echo|printf|export|pwd|mkdir|set|cd|pushd)$/;
// What can stand in front of a function, besides then, do and name=value. Behind env, command and the like it is a program.
const BEFORE_CALL = /^(?:time|!|noglob|nocorrect|-\w+)$/;
const merge = (a, b) => [...new Set([...a, ...b])];
// An array has all words that it may hold, and in `or` the lists it may be, when there are several.
const listsOf = (a) => a.or ?? [[...a]];
const listed = (all, lists) => { const or = [...new Map(lists.map((l) => [l.join('\0'), l])).values()].slice(0, 50); return or.length > 1 ? Object.assign([...all], { or }) : [...or[0]]; };
const oneEach = (values) => values && listed(values, values.map((v) => [v]));   // of a variable that is no array
// These lists behind c=(its), or c+=(its), which ran for sure or not.
const setTo = (lists, its, more, sure) => { const now = more ? lists.map((l) => [...l, ...its]) : [its]; return sure ? now : [...lists.slice(0, 50 - now.length), ...now]; };
const both = (a, b) => { const all = merge(a, b); return all.length > 50 ? [...all.slice(0, 49), somewhere(all[0])] : all; };
const MADE = join(tmpdir(), 'made-by-mktemp');
const topOf = (d) => (existsSync(join(d, '.git')) ? d : dirname(d) === d ? null : topOf(dirname(d)));

// Every simple command in a text:
//   words          without their quotes. $() stands for the output of a command and $NAME for a variable, unless they are known.
//                  When a variable can hold several values, there is a word for each
//   reads, writes  the files of its redirections
//   given          the texts it gets from <<< and heredocs
//   dirs           the folders it may run in: more than one when a cd before it may not have happened
//   pipe           the same for all parts of one pipeline. Its `in` is the pipeline that the group or loop around it is a part of,
//                  its `group` the same for all pipelines in that group
//   inner          the commands whose output is in its words
//   runs           what it prints or writes is run by a command behind it: true, or 'program' for one in another language
//   ran            it writes a file that a command of the same text runs
//   read           the texts it gets and prints are in the list as commands
//   ways           the same command with other words: one for each value that a variable in it can hold, and, where nobody knows what
//                  it holds, with every value the text gives to it
// What runs inside a command is there as well: $(...), `...`, <(...), sh -c "...", eval "...", ssh host "...", find -exec,
// git submodule foreach, and what a shell gets from a heredoc, a pipe or a file that the same text writes.
// start: a folder, or several. windows: PowerShell, where \ is part of a path and ` is the escape.
// left: how much reading is left for it all, since texts in each other are read again and again. Its `calls` are the functions
// that are being read.
export function commands(text, start, { windows = false, vars = new Map(), seen = Object.assign(new Map(), { lists: new Map() }), deep = 0, left = { n: 2e6 + 5 * text.length, calls: new Set() } } = {}) {
  const readings = [], errors = [];
  // In "${name:-it's}" the ' is a letter to zsh and a quote to bash, and only zsh takes {x} for a group. Such a text is read
  // both ways. What one way cannot be read to the end, that shell refuses to run.
  for (const bash of [true, false]) {
    const met = {};
    if ((left.n -= text.length + 500) < 0) tooLong();
    try { readings.push(read(text, [].concat(start), { windows, bash, met, vars: new Map(vars), seen, deep, left })); } catch (e) { errors.push(e); }
    if (!met.other) break;
  }
  if (!readings.length) throw errors[0];
  return Object.assign(readings.flat(), { dirs: readings.map((r) => r.dirs).reduce((a, b) => both(a, b)), vars: readings.at(-1).vars, last: readings.at(-1).last });
}

// vars: what a variable can hold, or null when nobody knows. name[@] is an array, and name() has the texts of a function's body.
// seen: every value the text gives to a variable, anywhere, and in seen.lists the lists of words an array may be.
// An error has in `ran` what was read before it: a shell runs the lines before the one it cannot read.
function read(text, start, { windows, bash, met, vars, seen, deep, left }) {
  const out = [];
  const ESC = windows ? '`' : '\\';
  let i = 0, line = 0, end = '';   // line: the first command of this line. end: the last command of the text, when it runs for sure
  let tried = new Set(), lost = false, lists = null;   // lists: what an array in this word may be, when it may be one or another
  // Nobody writes a hundred things in each other, and reading them takes long.
  const deeper = (f) => { if (++deep > 100) lost = true; try { return lost ? tooLong() : f(); } finally { deep--; } };
  const until = (c, from) => { const e = text.indexOf(c, from); return e < 0 ? noEnd(`a ${c.trim()}`) : e; };
  // own: a shell of its own reads the text, and does not know the variables of this one.
  const inside = (t, dirs, own) => { const ran = deeper(() => commands(t, dirs, { windows, vars: own ? undefined : vars, seen, deep, left })); out.push(...ran); return ran; };
  // A text that no shell can read is not a command, such as one in a program in another language.
  const maybe = (t, dirs) => { const n = out.length; try { inside(t, dirs, true); return true; } catch (e) { out.length = n; if (lost || /too long/.test(e.message)) throw e; return false; } };
  const program = (t, dirs, name) => { for (const x of callsIn(t, name)) maybe(x, dirs); };
  // Another machine reads the text (far): its folders are not known here.
  const away = (t) => { const n = out.length; inside(t, ['/$()'], true); for (const c of out.slice(n)) c.far = true; };
  const note = (n, values) => {
    const all = merge(seen.get(n) ?? [], values.filter((v) => v.length < 1e5).flatMap((v) => [v, v.replace(/\$\{\w+:?[-=+]([^{}]*)\}/g, (all, other) => other.replace(/["']/g, ''))]));   // main in ${B:-main}
    if (all.length <= 1000) seen.set(n, all);
  };
  // A text where only $(...) and the like are special, such as a heredoc's.
  const scan = (t, dirs) => { const here = [text, i, tried]; [text, i, tried] = [t, 0, new Set()]; quoted(dirs, null); [text, i, tried] = here; };

  // $(...) or <(...), with i on its first letter: what is set in it stays in it.
  const nested = (dirs) => { const here = [line, vars]; vars = new Map(vars); deeper(() => run(dirs, ')')); [line, vars] = here; };

  // What $(...) stands for: a folder, or the text of a heredoc. $() when that is not known.
  function output(ran, dirs, whole) {
    const [c] = ran;
    const says = ran.length === 1 && c.writes.every((f) => f === '/dev/null') ? c.words.join(' ') : '';
    const text = (says === 'cat' && c.given.length === 1 ? c.given[0] : says && !/%[^s]/.test(says) ? printed(c) : '').replace(/\n+$/, '');
    if (/\s/.test(text) && (whole || text.length < 1e5)) return valuesAs(whole ? 'one' : 'splits', [text]);
    const known = text && !/\s/.test(text) ? [text] : says === 'pwd' ? dirs : says === 'git rev-parse --show-toplevel' ? dirs.map(topOf) : ran.length && ran.every((x) => nameOf(x.words) === 'mktemp' && x.writes.every((f) => f === '/dev/null')) ? [MADE] : [];
    return known[0] && known.every((k) => k === known[0]) ? known[0] : '$()';
  }
  // $(...), ${...} and `...` at i: what they stand for, with i left on their last character. null: there is none.
  // whole: a value with a space in it stays one word.
  function expansion(dirs, inQuotes = false, whole = inQuotes) {
    const from = i, size = out.length;
    if (text[i] === '`' && !windows) {
      const special = inQuotes ? '`\\$"' : '`\\$';
      let s = '';
      for (i++; text[i] !== '`'; i++) {
        if (i >= text.length) noEnd('a `');
        s += text[i] === '\\' && special.includes(text[i + 1] ?? ' ') ? text[++i] : text[i];
      }
      return output(inside(s, dirs), dirs, whole);
    }
    if (text[i] !== '$') return null;
    if (text[i + 1] === '$') { i++; return '$$'; }   // the shell's process number
    const tmp = !windows && text.slice(i, i + 40).match(/^\$\{TMPDIR(?::?-(?:\/private|\/var)?\/tmp\/?|%\/)\}/)?.[0];
    if (tmp) { i += tmp.length - 1; return '${TMPDIR}'; }
    const [, name] = (windows ? null : text.slice(i, i + 200).match(/^\$(?:([A-Za-z_]\w*|[1-9@*])|\{([A-Za-z_]\w*(?:\[[@*]\])?|[1-9@*])\})/)?.filter(Boolean)) ?? [];
    const list = /^[@*]$|\]$/.test(name), values = vars.get(list ? `${name.match(/^\w*/)[0] || '@'}[@]` : name);
    if (values?.length && text[i + 1] !== '{' && /^:[aAcefFghlPqQrstuwWx&]/.test(text.slice(i + 1 + name.length, i + 3 + name.length))) {   // $f:h in zsh is not known here
      met.other = true;
      if (!bash) return null;
    }
    if (values?.length) {
      i += text[i + 1] === '{' ? name.length + 2 : name.length;
      if (inQuotes && /\*\]?$/.test(name)) return valuesAs('one', merge([], listsOf(values).flatMap((l) => [' ', ...(seen.get('IFS') ?? [])].map((s) => l.join(s.slice(0, 1))))));
      const all = (f = (l) => l) => { lists = values.or?.map(f); return valuesAs('all', f(values), values.or); };
      if (list && !inQuotes && values.some((v) => /\s/.test(v))) { met.other = true; if (bash) return all((l) => l.flatMap(partsOf)); }
      const cuts = (seen.get('IFS') ?? []).join('');   // besides spaces, these end a word
      const cut = cuts && !whole ? values.map((v) => [...v].map((c) => (cuts.includes(c) ? ' ' : c)).join('')) : [];
      return list && !cut.length ? all() : valuesAs(list ? 'all' : whole ? 'one' : 'splits', merge(values, cut));
    }
    if (text[i + 1] === '(') {
      i++;
      if (arithmetic(dirs)) return text.slice(from, i + 1);
      i++;
      nested(dirs);
      return output(out.slice(size), dirs, whole);
    }
    if (text[i + 1] !== '{') return null;
    const sets = text.slice(i, i + 200).match(/^\$\{(\w+):?=/);   // ${name:=value}
    if (sets) vars.set(sets[1], null);
    for (i += 2; text[i] !== '}'; i++) {
      if (i >= text.length) noEnd('a ${');
      if (text[i] === "'" && inQuotes) met.other = true;
      if (text[i] === ESC) i++;
      else if (text[i] === "'" && (bash || !inQuotes)) i = until("'", i + 1);
      else if (text[i] === '"') deeper(() => quoted(dirs));
      else deeper(() => expansion(dirs, inQuotes));
    }
    const all = text.slice(from, i + 1);
    if (/^\$\{\([^()]*e/.test(all)) for (const t of [all.slice(2, -1), ...(all.match(/\w+/g) ?? []).flatMap((n) => seen.get(n) ?? [])]) maybe(`: "${t.replace(/["']/g, '')}"`, dirs);   // ${(e)v}: what $(...) in it says
    return all;
  }
  // ((...)) at i holds numbers, not commands: true, with i on the last ), or false, with i where it was.
  function arithmetic(dirs) {
    if (windows || text[i + 1] !== '(' || tried.has(i)) return false;
    const from = i, size = out.length;
    try {
      for (let depth = 0; i < text.length; i++) {
        if (text[i] === '(') depth++;
        else if (text[i] === ')') {
          if (--depth === 0) { for (const [n] of text.slice(from, i).matchAll(/[A-Za-z_]\w*/g)) if (vars.has(n)) vars.set(n, null); return true; }
          if (depth === 1 && text[i + 1] !== ')') break;
        } else deeper(() => expansion(dirs));
      }
    } catch (e) { if (lost) throw e; }
    tried.add(from);
    out.length = size;
    i = from;
    return false;
  }
  // (a|b), (N) and the like in a word of zsh, and !(a) in one of bash, with i left on the last ). What stands in (e:'...':) runs.
  function pattern(dirs) {
    const from = i;
    for (let depth = 0; ; i++) {
      if (i >= text.length) noEnd('a (');
      const c = text[i], runs = /^\([^()]*e\W$/.test(text.slice(from, i));
      if (c === ESC) i++;
      else if (c === "'") { const e = until("'", i + 1); if (runs) maybe(text.slice(i + 1, e), dirs); i = e; }
      else if (c === '"') { const s = quoted(dirs); if (runs) maybe(s, dirs); }
      else if (c === '(') depth++;
      else if (c === ')') { if (!--depth) break; }
      else expansion(dirs);
    }
    const all = text.slice(from + 1, i);
    return /^[^\s()'"\\$`{},#]*\|[^\s()'"\\$`{},#]*$/.test(all) && !/[?*+@!]/.test(text[from - 1] ?? '') ? `{${all.replaceAll('|', ',')}}` : '*';
  }
  // What "..." at i says, with i left on the closing quote. end = null: up to the end of the text.
  function quoted(dirs, end = '"') {
    let s = '';
    if (end) i++;
    for (; end ? text[i] !== end : i < text.length; i++) {
      if (i >= text.length) noEnd('a "');
      if (text[i] === ESC) { const n = text[++i] ?? ''; s += n === '\n' ? '' : windows || '"\\$`'.includes(n) ? n : `\\${n}`; }
      else s += expansion(dirs, true) ?? text[i];
    }
    return s;
  }
  // i is on the newline before the texts of this line's heredocs. A shell's is commands, others may hold $(...).
  function readHeredocs(heredocs, dirs, end) {
    for (const h of heredocs.splice(0)) {
      const its = out.slice(line).filter((c) => c === h.to || (h.to.pipe && piped(c, h.to))), isSsh = (c) => nameOf(c.words) === 'ssh';
      const ssh = its.some((c) => isSsh(c) && readsThere(c.words)), other = its.find((c) => readsProgram(c.words)), shell = its.some((c) => !c.far && !isSsh(c) && readsCommands(c.words));
      let at = i + 1, stop = -1;
      while (stop < 0 && at <= text.length) {
        const from = h.tabs ? at + text.slice(at).match(/^\t*/)[0].length : at;
        const eol = text.indexOf('\n', from), l = text.slice(from, eol < 0 ? text.length : eol);
        if (l === h.tag || (end && l.startsWith(h.tag + end))) stop = from;
        at = eol < 0 ? text.length + 1 : eol + 1;
      }
      if (stop < 0) return;   // no end in sight: what follows is read as commands
      const body = text.slice(i + 1, stop);
      h.to.given.push(body.replace(/\n$/, ''));
      if (ssh) away(body);
      if (other) program(body, dirs, nameOf(other.words));
      if (shell) { inside(body, dirs, true); h.to.read = true; }
      else if (h.expands && !ssh) scan(body, dirs);
      i = stop + h.tag.length - 1;
    }
  }

  // Commands from i up to `stop`, or to the end of the text. heredocs: those whose text begins after this line.
  // around: the pipeline these commands are a part of. Gives the folders it may end in.
  function run(dirs, stop, heredocs = [], around = null) {
    const nothing = () => ({ words: [], reads: [], writes: [], given: [], inner: [] });
    let several = [];   // the words of this command that can be one of several: where they stand in it, and the words for each value
    let now = nothing(), last = '', began = out.length;   // last: the name of the command before, ? for one that nobody can name. began: where the commands in its words begin
    let word = null, bare = true, goes = null;   // bare: nothing in it is quoted. goes: where the word after < or > belongs
    let skip = null, array = null, depth = 0;   // in the pattern of a case or in an array: these words are not a command. depth: of ( in a pattern, -1 before it begins
    let inTest = false, ended = false, nameless = false;   // inTest: between [[ and ]]. ended: the command ends by itself, as with ]] or }. nameless: the body of () { ... } follows
    let before = both(dirs, [somewhere(dirs[0])]), closed = null, defines = null;   // before: for cd -. closed: the compound command that ends here. defines: the function whose body follows, and where it begins
    const glob = () => { word = `${(word ?? '').replace(/[?*+@!]$/, '')}${pattern(dirs)}`.replace(/\*\*$/, '*'); };   // (a|b) in a word
    const pushed = [], open = [], unsure = () => at.vars || open.some((o) => o.w !== '{');   // unsure: behind && or in an if, which may not run
    // The list of && and || this is in: every folder it has been in, those where a command could fail and end it, where the left
    // side of its || ended, and the variables as they were before it and as its first command left them. The pipeline: where it began, and with which variables.
    const list = (outer) => ({ been: dirs, failed: [], ended: null, unsure: false, start: new Map(vars), before, vars: null, pipeFrom: dirs, pipeVars: new Map(vars), pipeBefore: before, pipePushed: [...pushed], piped: false, pipe: { in: outer, group: {} } });
    let at = list(around), goesOn = false;

    const atStart = () => now.words.every((w) => OPENS.has(w) || /^(?:time|-p)$/.test(w));   // the next word is the command, or a word such as if
    const outer = () => open.findLast((o) => !o.list && !o.over);   // the compound command this is in, past those that end with this command
    const keeps = () => SETS.test(word ?? '') && now.words.every((w) => OPENS.has(w) || SETS.test(w) || /^(?:export|local|declare|typeset|readonly|-\w+)$/.test(w));   // v=$w is one word, whatever w holds
    const add = (s, isQuoted) => { word = (word ?? '') + (isQuoted ? quote(s) : s); if (isQuoted) bare = false; };
    const dropWord = () => { word = goes = lists = null; bare = true; };
    // head: before the body of an if or a loop, or the first pattern of a case. from: where its words begin. short: a { } that is
    // such a body without then or do. Then the if is over when the { } is, unless an else follows, and the loop has ended.
    function keyword(w) {
      const o = open.at(-1);
      if (BEGINS.has(w)) {
        if (open.length > 99) { lost = true; tooLong(); }
        open.push({ w, dirs, at, vars, before, pushed: [...pushed], ends: [], others: [], size: out.length, body: defines, head: w !== '{', from: now.words.length, short: w === '{' && o?.next === out.length, nameless });
        if (LOOPS.has(w)) before = both(before, [somewhere(dirs[0])]);   // cd - goes back to where the last round came from
        at = list(at.pipe);
        vars = new Map(vars);
        if (LOOPS.has(w)) for (const [, n] of text.slice(i).matchAll(/(?<![$\w{-])(\w+)\+?=\(/g)) if (!vars.has(`${n}[@]`)) vars.set(`${n}[@]`, vars.has(n) ? oneEach(vars.get(n)) : []);
        if (LOOPS.has(w) || defines) for (const n of vars.keys()) if (/^\w+(?:\[@\])?$/.test(n) && setsLater(n.replace('[@]', '')) && (defines || !onlyGrows(n))) vars.set(n, null);
        if (nameless) for (const n of [...'123456789', '@[@]']) vars.set(n, null);
        defines = null;
        nameless = false;
      }
      else if ((w === 'then' || w === 'do') && o) { o.head = false; if (w === 'then') o.start = { dirs, before, vars: new Map(vars) }; }
      else if ((w === 'elif' || w === 'else') && o) { otherBranch(); o.head = w === 'elif'; if (o.next !== undefined) o.next = w === 'else' ? out.length : null; }
      else if (ENDS.has(w) && open.some(ENDS.get(w))) {
        while (!ENDS.get(w)(open.at(-1))) finish();
        close(w === 'end' ? 'done' : open.at(-1).brace ? 'esac' : w);
        if (closed.short) { if (open.at(-1).w === 'if') open.at(-1).over = true; else close('done'); }
      }
    }
    // In zsh the body of an if or a loop may begin without then or do: right behind a test that ends by itself, as in
    // if [[ ... ]] { x } and while (( ... )) x, and behind what a loop goes over, as in for v (a b) x.
    function begins(w, right) {
      const o = open.at(-1);
      if (!o?.head || o.w === 'case' || w === 'then' || w === 'do' || !(right || GOES_OVER.test(o.w) || o.w === 'repeat')) return;
      o.head = false;
      o.start = { dirs, before, vars: new Map(vars) };
      if (w === '{') o.next = out.length;
      else if (o.w !== 'foreach') o.list = true;   // it ends with this list of commands
    }
    // An if or a loop ends here that has no word for it.
    function finish() {
      close(LOOPS.has(open.at(-1).w) ? 'done' : 'fi');
      if (closed.body) define(closed.body);
      last = closed.body ? '' : 'fi';
      closed = null;
    }
    // A word stands right behind a command that ended by itself: it belongs to the next one.
    function follow() {
      const its = [word, bare], o = open.at(-1), named = bare ? word : '';
      dropWord();
      if (o?.over && /^(?:else|elif)$/.test(named)) o.over = false;
      if (named === 'always') { separate('&&'); dirs = both(dirs, [somewhere(dirs[0])]); }   // { x } always { y }: x may have ended anywhere
      else { separate(';'); [word, bare] = its; }
    }
    function close(w) {
      closed = open.pop();
      if (closed.body ? GOES.test(text.slice(i)) : w === 'done' && (dirs.some((d) => !closed.dirs.includes(d)) || pushed.length !== closed.pushed.length)) {
        const round = [...dirs, somewhere(closed.dirs[0])];   // and from there on, nobody knows where
        for (const c of out.slice(closed.size)) c.dirs = both(c.dirs, round);
        if (!closed.body) dirs = round;
      }
      at = closed.at;
      if (closed.nameless) dirs = both(dirs, out.slice(closed.size).flatMap((c) => c.dirs));   // a return ends it anywhere
      if (closed.body) ({ dirs, before } = closed);   // a function goes nowhere until it is called
      else if (w !== '}') [dirs, before] = [both(both(closed.dirs, closed.ends), dirs), both(closed.before, before)];
      at.been = both(at.been, dirs);
      if ((closed.body || w !== '}') && pushed.length !== closed.pushed.length) pushed.length = 0;   // nobody knows whether it ran
      for (const other of closed.others) orElse(other);
      if (closed.body || closed.nameless || w !== '}') mayHaveSet(closed.vars);
    }
    // Is the variable set anywhere from here on? Then nobody knows what it holds when a loop goes round or a function is called.
    // An array that only gets more words, and is not used before the last of them: what it gets says what it can hold.
    const onlyGrows = (n) => { const [a, grows] = n.split('['), t = text.slice(i), at = t.lastIndexOf(`${a}+=(`); return grows && at > 0 && !setsLater(a, t.replaceAll(`${a}+=(`, '')) && !new RegExp(`\\$\\{?[#!]?${a}\\b`).test(t.slice(0, at)); };
    const setsLater = (n, t = text.slice(i)) => new RegExp(`(?<![$\\w{-])${n}(?:\\+?=|\\+\\+|--)|\\(\\([^\\n]*?(?:(?:\\+\\+|--)${n}\\b|(?<![$\\w])${n}\\s*(?:[-+*/%&|^]|<<|>>)?=(?!=))|\\$\\{${n}::?=|\\b(?:read|unset|mapfile|readarray|getopts|printf|let|for)\\b[^\\n;&|]*\\b${n}\\b`).test(t);
    // Another branch of an if or a case begins, where the condition left the shell. goesOn: the one before it may go on in it.
    function otherBranch(goesOn = false) {
      const o = open.at(-1), from = o.start ?? o;
      o.ends = both(o.ends, dirs);
      o.others.push(vars);
      vars = new Map(from.vars);
      if (goesOn) orElse(o.others.at(-1));
      pushed.splice(0, Infinity, ...o.pushed);
      dirs = at.been = at.pipeFrom = both(from.dirs, goesOn ? dirs : []);
      before = at.before = at.pipeBefore = both(from.before, before);
    }
    // The body of a function ends here. '' stands for a function that may not be there.
    function define({ names, from }) {
      for (const n of names) {
        note(`${n}()`, []);
        vars.set(`${n}()`, [...(unsure() ? vars.get(`${n}()`) ?? [''] : []), text.slice(from, i)]);
      }
    }
    // The names in function f g, which may stand behind then and the like. null: these words define no function.
    const functionNames = (words) => { const k = words.indexOf('function'); return k >= 0 && words.slice(0, k).every((w) => OPENS.has(w)) ? words.slice(k + 1) : null; };
    // A function runs from here, with the variables as they are now. Gives how it can leave the shell: a way for each body.
    function call(name, args) {
      const old = vars, from = dirs, unsure = args.findIndex(unknown);
      left.calls.add(name);
      try {
        return vars.get(name).map((body) => {
          vars = new Map(old);
          for (let k = 0; k < 9; k++) vars.set(String(k + 1), (unsure >= 0 && k >= unsure) || /\bshift\b/.test(body) ? null : [args[k] ?? '']);
          vars.set('@[@]', unsure >= 0 || /\bshift\b/.test(body) ? null : args);
          const ran = inside(body, from), returns = ran.filter((c) => nameOf(c.words) === 'return');
          vars = ran.vars;
          if (returns.length) mayHaveSet(old);
          for (const n of vars.keys()) if (/^(?:[1-9]|@\[@\])$/.test(n) || new RegExp(`\\b(?:local|declare|typeset)\\b[^\\n;&|]*(?<![\\w$])${n.match(/^\w*/)[0]}(?!\\w)`).test(body)) vars.set(n, old.get(n) ?? null);
          return { dirs: [...ran.dirs, ...returns.flatMap((c) => c.dirs)], vars, last: ran.last, been: GOES.test(body) || ran.some((c) => GOES.test(nameOf(c.words))) ? ran.flatMap((c) => c.dirs) : [] };
        });
      } finally { left.calls.delete(name); vars = old; }
    }
    // Something that was read by itself went through these folders.
    function wander(through) { before = both(before, both(dirs, through)); pushed.length = 0; }
    // Any function may have run here, any number of times.
    function anyCall() {
      const all = [...vars].flatMap(([n, its]) => (n.endsWith('()') ? its : [])).join('\n');
      if (GOES.test(all)) dirs = both(dirs, [somewhere(dirs[0])]);
      for (const n of vars.keys()) if (/^\w+(?:\[@\])?$/.test(n) && setsLater(n.replace('[@]', ''), all)) vars.set(n, null);
    }
    // The command with these words, or one of these, may be a function. True if it is one, whichever it is.
    function calls(list) {
      const its = list.map((w) => [w, command(w)]).filter(([w, c]) => c.length && w.slice(0, w.length - c.length).every((x) => OPENS.has(x) || SETS.test(x) || BEFORE_CALL.test(x))).map(([, c]) => c);
      if (its.some(([name]) => unknown(name) || left.calls.has(`${name}()`))) anyCall();
      const known = its.filter(([name]) => vars.get(`${name}()`) && !left.calls.has(`${name}()`)), sure = known.length === list.length;
      const ends = known.flatMap(([name, ...args]) => call(`${name}()`, args));
      if (!ends.length) return false;
      const old = vars, been = ends.flatMap((e) => e.been);
      if (been.length) wander(been);
      dirs = both(sure ? [] : dirs, ends.flatMap((e) => e.dirs));
      vars = ends[0].vars;
      for (const other of [...ends.slice(1).map((e) => e.vars), ...(sure ? [] : [old])]) orElse(other);
      if (sure && ends.every((e) => e.last === 'exit')) last = 'exit';
      return sure;
    }
    // What is set behind && or in a compound command may be set: unknown, unless it was known before. An array that was never set is empty.
    function mayHaveSet(old) {
      for (const [n, v] of vars) {
        const one = n.replace('[@]', ''), was = old.has(n) || /^\w+$/.test(n) ? old.get(n) : n.endsWith('()') ? [''] : old.has(one) ? oneEach(old.get(one)) : [];
        vars.set(n, v && was ? (n.endsWith(']') ? listed(merge(was, v), [...listsOf(was), ...listsOf(v)]) : merge(was, v)) : null);
      }
    }
    // The variables are these, or those of another way to get here.
    function orElse(other) {
      for (const [n, v] of other) if (!vars.has(n)) vars.set(n, /^\w+$/.test(n) ? null : n.endsWith(']') ? [] : v);
      mayHaveSet(other);
    }
    // Assignments, and the commands that set variables.
    function setVariables(words) {
      const w = command(words), name = nameOf(words), here = new Set();
      const sets = (x) => {
        const [, n, item, more, value] = x.match(/^(\w+)(\[[^\]]*\])?(\+?)=([\s\S]*)$/) ?? [];
        if (!n) return;
        const v = dirs.length > 1 ? value : value.replace(/\$(?:PWD\b|\{PWD\})/g, dirs[0]), key = item ? `${n}[@]` : n;
        note(n, [v, ...(more ? (vars.get(key) ?? []).map((o) => o + v) : [])]);
        const list = more && !item && vars.get(`${n}[@]`);
        const put = (l) => (bash && !item ? [(l[0] ?? '') + v, ...l.slice(1)] : [...l, v]);
        if (list) met.other = true;
        if (list || item) { const was = list || vars.get(key); vars.set(`${n}[@]`, was === null ? null : listed(put(was ?? []), [...(unsure() ? listsOf(was ?? []) : []), ...listsOf(was ?? []).map(put)])); return; }   // name[1]=value too
        const was = here.has(n) || unsure() ? vars.get(n) : null;   // here: x="$y" with several values for y
        const long = v.length > 5000 || was?.length > 50;   // v=$v$v doubles it each time
        const lost = unknown(v.replace(STAYS, '')) && !isAbsolute(v.replace(STAYS, sep));   // /tmp/x-$$ begins in a folder that is known
        vars.set(n, more || long || lost || (here.has(n) && !was) ? null : merge(was ?? [], [v]));
        here.add(n);
      };
      if (!w.length || w.every((x) => SETS.test(x))) words.forEach(sets);   // name=value in front of a command is for that command alone
      else if (/^(?:export|local|declare|typeset|readonly)$/.test(name)) w.slice(1).forEach(sets);
      else if (GOES_OVER.test(name)) {   // for a b in ...: in zsh each takes a word in turn
        const at = w.indexOf('in', 2), its = at < 0 ? vars.get('@[@]') ?? ['$@'] : w.slice(at + 1);   // for v: $@
        for (const n of w.slice(1, at < 0 ? undefined : at).filter((n) => /^\w+$/.test(n))) { vars.set(n, its.some(unknown) ? null : its); note(n, its); }
      }
      else if (/^(?:read|mapfile|readarray|getopts|printf|unset|let)$/.test(name)) for (const x of w) for (const n of [x.split('=')[0], `${x.split('=')[0]}[@]`]) { if (vars.has(n)) vars.set(n, null); }
      else if (/^(?:source|\.|eval)$/.test(name)) vars = new Map([...vars].map(([n, v]) => [n, n.endsWith('()') ? v : null]));
    }
    function endWord() {
      if (word === null) return;
      const group = ENDS.get('}')(outer() ?? {});
      if (group && !windows && (word.length > 1 || !bare) && word.endsWith('}') && closesNothing(word)) {   // { cd x} in zsh
        met.other = true;
        if (!bash) { word = word.slice(0, -1); endWord(); word = '}'; }
      }
      if (group && bare && !goes && word === '}' && now.words.length && !ended) { dropWord(); separate(';'); word = '}'; }   // { cd x } in zsh
      if (!goes) {
        const right = ended;
        if (right) follow();
        if (word === null) return;
        if (bare && /^(?:do|\{)$/.test(word) && open.at(-1)?.head && GOES_OVER.test(open.at(-1).w) && now.words.length === open.at(-1).from + 2) { const w = word; dropWord(); separate(';'); word = w; }   // for v do, and in zsh for v { x }
        if (!now.words.length) begins(bare ? word : '', right);
      }
      const o = open.at(-1), starts = bare && !goes && atStart(), plain = bare && !goes ? word : '';
      if (plain === '{' && functionNames(now.words)) { const names = functionNames(now.words); if (names.length) defines = { names, from: i - 1 }; else nameless = true; now.words = []; }
      if (starts || plain === '{' && !now.words.length) keyword(plain);
      if (starts && /^=\w/.test(plain)) word = word.slice(1);   // =ls is the program ls in zsh
      const its = braces(word);
      const [some, before, how, , after] = word.match(VALUES) ?? [];
      if (!goes && lists && how === MARK.all) several.push([now.words.length, its.length, lists.map((l) => (l.length ? braces(before + valuesAs('all', l) + after) : before + after ? braces(before + after) : []))]);
      else if (!goes && some && !word.includes(MARK.all)) several.push([now.words.length, its.length, eachOf(word)]);
      for (const l of goes ?? [now.words]) l.push(...its);
      dropWord();
      if (starts && plain === '[[') inTest = !windows;
      else if (inTest && plain === ']]') { inTest = false; ended = true; }
      else if (closed) ended = !closed.nameless;   // the words behind () { ... } are what it gets
      else if (o?.head && o.w === 'repeat' && now.words.length === o.from + 2) ended = true;
      else if (o?.head && o.w === 'case' && (plain === 'in' || plain === '{') && now.words.length > o.from + 2) { o.head = false; o.brace = plain === '{'; endCommand(); skip = 'pattern'; depth = -1; }
    }
    function endCommand() {
      endWord();
      const { words, reads, writes, given } = now;
      if (!words.length && !reads.length && !writes.length) return;
      if (functionNames(words)?.length) { defines = { names: functionNames(words), from: i }; now = nothing(); return; }   // its body follows in the next line
      nameless = false;
      const whole = !closed && defines, here = { dirs, before, vars: new Map(vars) };   // f() cd x: the command is the body
      defines = null;
      const places = several.flatMap(([at, n, each], k) => [[words.slice(k ? several[k - 1][0] + several[k - 1][1] : 0, at)], each]), rest = several.length ? words.slice(several.at(-1)[0] + several.at(-1)[1]) : [];
      const ways = choices([...places, [rest]], [...several.flatMap(([at, n], k) => [places[2 * k][0], words.slice(at, at + n)]), rest]);
      several = [];
      if (out.push(Object.assign(now, { dirs: closed?.dirs ?? dirs, pipe: at.pipe, inner: out.slice(began) })) > 5000) tooLong();
      now = nothing();
      goesOn = false;
      if (closed) {
        if (closed.nameless) called(words.slice(1));
        if (closed.body) { define(closed.body); last = ''; }
        else if (words[0] !== '}') last = words[0];
        closed = null;
        began = out.length;
        return;
      }
      const me = out.at(-1);
      last = nameOf(words) || (me.inner.length ? '?' : '');   // v=$(x) fails when x does
      const its = command(words), found = its[0] === '$()' && me.inner[0]?.words.join(' ').match(/^(?:which|command -v|type -[pP]) ([\w.-]+)$/)?.[1];
      if (found) ways.push([...words.slice(0, words.length - its.length), found, ...its.slice(1)]);   // $(which x) y
      if (ways.length) me.ways = ways.map((w) => ({ words: w }));
      for (const w of [words, ...ways]) runsInside(w, me);
      began = out.length;
      setVariables(words);
      const isFunction = calls(ways.length ? ways : [words]);
      if (last === 'pushd' && !isFunction) pushed.push(dirs);
      if ((last === 'cd' || last === 'pushd') && !isFunction) {
        const args = command(words).slice(1).filter((w) => !/^-[A-Za-z-]+$/.test(w)), to = args.length ? args : [HOME];
        const went = to[0] === '-' ? before : both([], dirs.flatMap((d) => to.map((t) => pathIn(d, t))));
        // The folder is not there, and no mkdir before this one makes it: the cd may fail. A git clone may fail as well.
        const there = (d) => unknown(d) || d.startsWith(MADE) || existsSync(d);
        const sure = went.every(there) || out.slice(0, -1).some((c) => nameOf(c.words) === 'mkdir' && c.words.some((w) => to.some((f) => w === f || w.startsWith(`${f}/`))));
        if (!sure) at.unsure = true;
        [before, dirs] = [both(sure ? [] : before, dirs), went];
      }
      if (last === 'popd' && !isFunction) dirs = pushed.pop() ?? both(dirs, [somewhere(dirs[0])]);
      at.been = both(at.been, dirs);
      if (whole) { ({ dirs, before, vars } = here); define(whole); last = ''; }
    }
    // me: the command that these words are of, or one like it.
    function runsInside(words, me = nothing()) {
      const { given, inner } = me, mates = () => (me.pipe ? out.filter((c) => c !== me && piped(c, me)) : []);   // the other commands of its pipeline, as far as they are read
      const all = command(words), [first = '', ...rest] = all, name = nameOf(words);
      for (const w of [...words.slice(0, words.length - all.length), ...(name === 'export' ? rest : [])]) if (HOLDS_COMMAND.test(w)) maybe(w.replace(/^[^=]*=/, ''), dirs);
      if (/\S\s+\S/.test(first.replace(/\$\{[^{}]*\}/g, '$'))) maybe(first, dirs);   // npx -c "a b", env -S "a b"
      // The texts that come to it, and what $(...) or <(...) prints where that is the command or the program.
      const fed = () => [...given, ...[...mates(), ...(me.reads.some((f) => f.startsWith('/dev/fd/63')) ? inner : [])].flatMap((c) => [...c.given, printed(c)])].filter(Boolean);
      const its = SHELL.test(name) ? rest[dashC(rest)] ?? rest[0] ?? '' : /^(?:eval|source|\.)$/.test(name) ? rest.join(' ') : first;
      if (/\$\(\)|^\/dev\/fd\/63/.test(its)) for (const c of inner) { c.runs = true; for (const t of [...c.given, printed(c)]) if (t) inside(t, dirs, true); }
      const plain = rest[0] === '--' ? rest.slice(1) : rest;
      if (name === 'eval') { const ran = inside(plain.join(' '), dirs); if (GOES.test(plain.join(' '))) wander(ran.flatMap((c) => c.dirs)); dirs = both(dirs, ran.dirs); }
      if (name === 'trap' && plain.length > 1 && !plain[0].startsWith('-')) inside(plain[0], dirs);
      const c = SHELL.test(name) ? dashC(rest) : -1;
      if (c > 0) called(rest.slice(c + 2));
      for (const t of c > 0 ? rest.slice(c, c + 1) : name !== 'ssh' && readsCommands(words) ? fed() : []) if (t) inside(t, dirs, true);   // also docker exec -i app sh
      if (c <= 0 && name !== 'ssh' && readsCommands(words)) for (const x of [me, ...mates()]) if (x === me || SAYS_ALL.test(nameOf(x.words))) x.read = true;
      if (INTERPRETS.test(name)) for (const t of readsProgram(words) ? fed() : rest.filter((_, k) => /^(?:-\w*[cepr]|--eval|--print|eval)$/.test(rest[k - 1] ?? ''))) program(t, dirs, name);
      if (name === 'alias') for (const w of rest) {
        const [, n, t] = w.match(/^([^=]+)=([\s\S]+)$/) ?? [];
        if (!n) continue;
        inside(t, dirs, true);
        note(`${n}()`, []);
        vars.set(`${n}()`, [...(vars.get(`${n}()`) ?? ['']), `${t} "$@"`]);
      }
      // git submodule foreach '...', git bisect run ..., git rebase -x '...', and an alias: alias.x='!...'
      if (name === 'git' || name === 'gh') {
        const its = rest.slice(rest.findIndex((w, k) => (w === 'foreach' && rest[k - 1] === 'submodule') || (w === 'run' && rest[k - 1] === 'bisect')) + 1 || rest.length);
        while (/^--?\w/.test(its[0] ?? '')) its.shift();
        if (its.length === 1) inside(its[0], dirs, true);
        else if (its.length) { out.push({ ...nothing(), words: its, dirs, pipe: {} }); deeper(() => runsInside(its)); }
        for (const [k, w] of rest.entries()) {
          const t = w.match(/^(?:[\w.-]+=)?!([\s\S]+)/)?.[1] ?? (rest.includes('rebase') ? w.match(/^--exec=([\s\S]+)/)?.[1] ?? (/^(?:-x|--exec)$/.test(rest[k - 1] ?? '') ? w : null) : null);
          if (t) inside(t, dirs, true);
          const [, key, value = rest[k + 1]] = w.match(/^([\w.-]+\.[\w-]*(?:pager|editor|command|helper|external|textconv|clean|smudge|driver|cmd))(?:=([\s\S]*))?$/i) ?? [];   // git -c core.pager=...
          if (key && value && !value.startsWith('!')) maybe(value, dirs);
        }
      }
      // x | xargs y: y gets what x finds or prints.
      const wrap = words.slice(0, words.length - rest.length - 1);
      const from = wrap.some((w) => basename(w) === 'xargs') && mates().at(-1);
      if (from) {
        const files = nameOf(from.words) === 'find' ? foundBy(command(from.words).slice(1)) : printed(from).split(rest.includes('{}') ? /\n/ : /\s+/).filter(Boolean);
        const its = rest.includes('{}') ? [name, ...rest].flatMap((w) => (w === '{}' ? files : [w])) : [name, ...rest, ...files];
        if (files.length) { out.push({ ...nothing(), words: its, dirs, pipe: {} }); deeper(() => runsInside(its)); }
      }
      if (name === 'ssh') for (const t of [askedOf(words), ...(readsThere(words) ? fed() : [])]) away(t);
      if (name === 'find') {
        const found = foundBy(rest);
        for (let k = 0; k < rest.length; k++) {
          if (!/^-(?:exec|ok)(?:dir)?$/.test(rest[k])) continue;
          const stop = rest.findIndex((x, n) => n > k && (x === ';' || x === '+')), from = k + 1;
          k = stop < 0 ? rest.length : stop;
          const its = rest.slice(from, k).flatMap((x) => (x === '{}' ? found : [x]));
          out.push({ ...nothing(), words: its, dirs, pipe: {} });
          deeper(() => runsInside(its));
        }
      }
    }
    // The files find finds, as far as their names are known.
    function foundBy(rest) {
      const first = rest.findIndex((w) => /^[-(!]/.test(w));
      const names = rest.filter((_, k) => /^-i?(?:name|path|wholename)$/.test(rest[k - 1] ?? '') && !/^(?:!|-not)$/.test(rest[k - 2] ?? ''));
      const where = first < 0 ? rest : rest.slice(0, first);
      if (where.length * names.length > 1000) tooLong();
      return (where.length ? where : ['.']).flatMap((d) => (names.length ? names.map((n) => join(d, '**', n)) : [d]));
    }
    // After a command: where may the next one run?
    function separate(by) {
      endCommand();
      ended = false;
      if (open.at(-1)?.over) finish();
      if (by === '|') { dirs = at.pipeFrom; before = at.pipeBefore; pushed.splice(0, Infinity, ...at.pipePushed); vars = new Map(at.pipeVars); at.piped = goesOn = true; return; }
      if (at.piped) { dirs = both(at.pipeFrom, dirs); before = both(at.pipeBefore, before); mayHaveSet(at.pipeVars); if (pushed.length !== at.pipePushed.length) pushed.length = 0; }   // zsh runs the end of a pipeline in this shell, bash does not
      if (at.ended && LEAVES.has(last)) { [dirs, before] = at.ended; at.before = before; at.failed = []; at.unsure = false; }   // cd x || exit
      else if (at.ended) [dirs, before] = [both(at.ended[0], dirs), both(at.ended[1], before)];
      at.ended = null;
      goesOn = by === '&&' || by === '||';
      if (by === '&&' && (at.piped || !NEVER_FAILS.test(last))) at.failed = both(at.failed, dirs);
      if (goesOn && !at.vars) [at.vars, vars] = [vars, new Map(vars)];
      const linked = Boolean(at.vars);
      if (!goesOn && linked) { mayHaveSet(at.vars); at.vars = null; last = '?'; }   // x && exit: nobody knows which was the last
      if (by === '||') { at.ended = [dirs, before]; [dirs, before] = [both(at.been, dirs), both(at.before, before)]; }
      if (!goesOn) {
        dirs = both(by === '&' || at.unsure ? at.been : at.failed, dirs);   // bash takes a whole list to the background, zsh its last part
        at.failed = [];
        if (linked || by === '&') before = both(at.before, before);
        at.before = before;
        if (by === '&') mayHaveSet(at.start);
        at.been = dirs;
        at.start = new Map(vars);
        at.unsure = false;
      }
      Object.assign(at, { pipeFrom: dirs, pipeVars: new Map(vars), pipeBefore: before, pipePushed: [...pushed], piped: false, pipe: { in: at.pipe.in, group: at.pipe.group } });
      if (!goesOn && open.at(-1)?.list) { finish(); separate(by); }
    }
    // for v and case x may have their in on the next line.
    const goesDown = () => { const o = open.at(-1); return o?.head && (o.w === 'case' || GOES_OVER.test(o.w)) && /^\s*in\s/.test(text.slice(i, i + 200)); };

    for (; i < text.length; i++) {
      const c = text[i], next = text[i + 1];
      if (inTest && bare && word === ']]' && /[\s;&|()<>]/.test(c)) endWord();
      if (c === '(' && word === null && !skip && !inTest) {   // it may be the body of an if or a loop
        const right = ended;
        if (right) separate(';');
        if (!now.words.length) begins('(', right);
      }
      if (c === ESC) { i++; if (next !== '\n') add(next ?? '', true); }
      else if (windows && c === '@' && /^@(["'])\r?\n/.test(text.slice(i, i + 4))) {   // a text between @' and '@
        const from = text.indexOf('\n', i), e = until(`\n${next}@`, from), body = text.slice(from + 1, e);
        if (next === '"') scan(body, dirs);
        add(body, true);
        i = e + 2;
      }
      else if (c === "'") { const e = until("'", i + 1); add(text.slice(i + 1, e), true); i = e; }
      else if (c === '"') add(quoted(dirs), true);
      else if (c === '$' && next === "'" && !windows) {
        const from = i += 2;
        for (; text[i] !== "'"; i += text[i] === '\\' ? 2 : 1) if (i >= text.length) noEnd("a '");
        add(ansi(text.slice(from, i)), true);
      }
      else if (c === '$' && next === '"') continue;
      else if (c === '#' && word === null && !((inTest || skip === 'pattern') && '()|'.includes(text[i - 1]))) { const e = text.indexOf('\n', i); i = (e < 0 ? text.length : e) - 1; }
      else if (skip === 'array' && c === '(' && !windows) glob();
      else if (skip && /[\s;&|()]/.test(c)) {
        if (skip === 'pattern' && word === (open.at(-1)?.brace ? '}' : 'esac')) { skip = null; i--; }   // no more branches: this word counts
        else {
          if (skip === 'array' && word !== null) { const its = braces(word).map((x) => x.replace(/^\[[^\]]*\]=/, '')); array.push(...its); note(array.of, its); }
          if (word !== null || c === '(') depth = Math.max(depth, word === null && depth < 0 ? -1 : 0) + (c === '(' ? 1 : 0);   // the first ( only begins it
          dropWord();
          if (c !== ')') continue;
          if (array?.key) {
            const { of, key, was, more, sure } = array, set = (lists, sure) => setTo(lists, [...array], more, sure);
            vars.set(key, was === null && more ? null : listed([...was ?? [], ...array], set(was === null ? [] : listsOf(was ?? []), sure)));
            seen.lists.set(of, set(seen.lists.get(of) ?? [[]], false));
          }
          if (skip === 'array') { ended = Boolean(array.over); array = null; }
          if (skip === 'pattern' && depth > 0) depth--;
          else skip = null;
        }
      }
      else if (((c === '<' || c === '>') || (c === '=' && word === null)) && next === '(' && !windows) { i += 2; nested(dirs); add('/dev/fd/63', true); }
      else if (inTest && /[\s&|()<>]/.test(c)) endWord();
      else if (c === '<' && /^<\d*-\d*>/.test(text.slice(i, i + 30)) && !windows) { add('*'); i = text.indexOf('>', i); }   // numbers, in a pattern of zsh
      else if (c === '<' || c === '>') {
        if (bare && /^\d$/.test(word ?? '')) word = null; else endWord();   // in 2>file, the 2 is not a word. In 22>file it is one for zsh
        const [op, copy] = text.slice(i, i + 40).match(/^(?:<<<|<<-?|<>|<|>>|>\||>)(&(?:\d+-?|-)(?![^\s;&|()<>]))?/);
        i += op.length - 1;
        if (copy) continue;   // 2>&1
        while ('&|'.includes(text[i + 1] ?? ' ')) i++;   // >&file, and in zsh >>|file
        if (op[0] === '>' && text[i + 1] === '!' && !windows) { met.other = true; if (!bash) i++; }   // zsh: >! file
        if (op === '<<' || op === '<<-') {
          const m = text.slice(i + 1).match(/^[ \t]*((?:\\[\s\S]|'[^']*'|"[^"]*"|[^ \t\n;&|()<>'"\\])+)/) ?? noEnd('a <<');
          heredocs.push({ tag: m[1].replace(/\\([\s\S])|['"]/g, '$1'), tabs: op === '<<-', expands: !/['"\\]/.test(m[1]), to: now });
          i += m[0].length;
        } else goes = op === '<<<' ? [now.given] : op === '<>' ? [now.reads, now.writes] : op[0] === '<' ? [now.reads] : [now.writes];
      }
      else if (c === '&' && next === '>') endWord();
      else if (c === '(' && word === null && arithmetic(dirs)) { add('((', true); endWord(); ended = true; }
      else if (c === '(' && bare && /^\w+\+?=$/.test(word ?? '')) {
        const [, n, more] = word.match(/^(\w+)(\+?)/), key = `${n}[@]`, was = more || unsure() ? (vars.has(key) ? vars.get(key) : oneEach(vars.get(n))) : [];
        array = Object.assign([], { of: n, key, was, more, sure: !unsure() });
        word = `${n}=`; add('$()', true); endWord(); skip = 'array';
      }
      else if (c === '(' && !windows && /^\([ \t]*\)/.test(text.slice(i, i + 20))) {   // name(): its body follows
        const names = [...(functionNames(now.words) ?? now.words.filter((w) => !OPENS.has(w))), ...(word === null ? [] : [word])];
        dropWord();
        now = nothing();
        i = text.indexOf(')', i);
        if (names.length) defines = { names, from: i + 1 };
        else nameless = true;
      }
      else if (c === '(' && word === null && open.at(-1)?.head && GOES_OVER.test(open.at(-1).w) && now.words.length > open.at(-1).from + 1) {   // for v (a b) x
        const { words } = now;
        array = { of: words.at(-1), over: true, push: (...its) => words.push(...its) };
        words.push('in');
        skip = 'array';
      }
      else if (c === '(' && !windows && (word !== null || !(functionNames(now.words) || now.words.every((w) => OPENS.has(w) || SETS.test(w) || /^(?:time|-p)$/.test(w))))) {
        glob();
      }
      else if (c === '(') {
        endCommand(); i++;
        const here = vars, body = defines, size = out.length;
        defines = null;
        vars = new Map(vars); deeper(() => run(dirs, ')', heredocs, at.pipe)); vars = here;
        if (body) { i++; define(body); if (GOES.test(text.slice(i))) for (const c of out.slice(size)) c.dirs = both(c.dirs, [somewhere(dirs[0])]); i--; }
        last = body ? '' : '?';
        goesOn = false;
        ended = true;
        began = out.length;
      }
      else if (c === ')') { separate(';'); if (stop && open.length) noEnd(`the ${open.at(-1).w}`); if (stop) return dirs; }
      else if (c === '\n' && goesDown()) endWord();
      else if (c === '\n') {
        endCommand();
        if (heredocs.length) readHeredocs(heredocs, dirs, stop);
        line = began = out.length;
        if (!goesOn) separate(';');   // behind && a list goes on in the next line
      }
      else if (c === ';' && /[;&|]/.test(next ?? '') && (endCommand(), outer()?.w === 'case')) {   // ;; and its relatives
        const from = i;
        while (/[;&|]/.test(text[i + 1] ?? '')) i++;
        separate(';');
        otherBranch(text.slice(from, i + 1) !== ';;');
        skip = 'pattern';
        depth = -1;
      }
      else if (c === ';') separate(';');
      else if (c === '&' || c === '|') {
        endCommand();   // the body of a function ends here, not behind the operator
        const twice = next === c;
        if (twice || (c === '|' && next === '&')) i++;
        separate(twice ? c + c : c);
      }
      else if (/\s/.test(c)) endWord();
      // {x} is a group for zsh, and a word for bash.
      else if (c === '{' && word === null && !goes && !windows && /[^\s}]/.test(next ?? ' ') && (ended || atStart())) { met.other = true; add(c); if (!bash) endWord(); }
      else if (c === '$' || c === '`') { const e = expansion(dirs, false, keeps()); add(e ?? c, e !== null); }
      else add(c);
    }
    if (stop) noEnd('a (');
    if (skip === 'pattern' && word === (open.at(-1)?.brace ? '}' : 'esac')) skip = null;
    endWord();
    if (inTest) noEnd('a [[');
    if (skip) noEnd(skip === 'array' ? 'a (' : 'the case');
    separate(';');
    end = last;
    return dirs;
  }
  // What $1, $@ and $* are for a function or a script that gets these words. seen has a list of words for each call under @.
  function called(args) {
    seen.set('@', [...(seen.get('@') ?? []), args].slice(-50));
    note('*', [args.join(' ')]);
    args.slice(0, 9).forEach((x, k) => note(String(k + 1), /\bshift\b/.test(text) ? args.slice(k) : [x]));
  }
  // Where nobody knows what a variable holds, it may hold any value that the text gives to it, main in ${B:-main} too: `ways` has
  // the command with all of them, and with each. And when the command itself is such a variable, each value is read as a command.
  function guesses() {
    // $v, ${v}, ${v:-other}, and in zsh $=v, $v[1] and ${(z)v}
    const NAMED = /\$(?:[=~^]*(\w+|[@*])(?:\[[^\]\s]*\])?|\{(?:\([^()]*\))?[=~^]*(\w+|[@*])(?:\[[^\]{}]*\])?(?::?[-=+]([^{}]*)|[?#%/^,:@][^{}]*)?\})/g;
    const ONE = /^\$(?:[=~^]*(\w+|[@*])(?:\[[^\]@*,]*\])?|\{(?:\([^()]*\))?[=~^]*(\w+|[@*])(?:\[[^\]@*,]*\])?\})$/;   // one value of it is the word
    for (const c of out) {
      for (const s of [c.words, c.reads, c.writes, c.given].flat()) for (const [, , n, other] of s.matchAll(NAMED)) if (other) { const v = other.replace(/["']/g, ''); if (n === '@') seen.set('@', [...(seen.get('@') ?? []), [v]].slice(-50)); else note(n, [v]); }
      const [name = '', ...rest] = command(c.words);
      if (seen.has(`${name}()`)) called(rest);
      if (name === 'set' && rest[0] === '--') called(rest.slice(1));
      if (/^(?:read|mapfile|readarray)$/.test(name)) {   // read x <<< "...", and while read x; do ...; done <<< "..."
        const from = out.filter((x) => x === c || piped(x, c) || /^(?:done|\}|fi|esac)$/.test(x.words[0] ?? '')).flatMap((x) => [...x.given, printed(x)]);
        for (const n of rest) if (/^[A-Za-z_]\w*$/.test(n)) note(n, from.flatMap((s) => [s, ...s.split('\n')]).filter(Boolean));
      }
    }
    for (const [n, l] of seen) if (n !== '@' && l.some((v) => /^\$[@*]$/.test(v))) note(n, (seen.get('@') ?? []).flat());
    const namesIn = (s) => [...new Set([...s.matchAll(NAMED)].map(([, x, y]) => x ?? y))].filter((n) => seen.has(n));
    const fill = (s, value) => s.replace(NAMED, (all, x, y) => value(x ?? y) ?? all);
    const valuesOf = (n) => (n === '@' ? seen.get(n)?.map((l) => l.join(' ')) : seen.get(n));
    const together = (s) => fill(s, (n) => valuesOf(n)?.join(' '));
    const each = (w) => {   // the words it is with each value
      if (/^\$(?:@|\{@\})$/.test(w)) return seen.get('@');
      const array = w.match(/^\$\{(\w+)\[[@*]\]\}$/);
      if (array) return [seen.get(array[1]), ...(seen.lists.get(array[1]) ?? [])];
      let all = [new Map()];
      for (const n of namesIn(w)) {
        if (all.length * valuesOf(n).length > 50) return [partsOf(together(w)), [together(w)]];
        all = all.flatMap((m) => valuesOf(n).map((v) => new Map(m).set(n, v)));
      }
      return all.map((m) => fill(w, (n) => m.get(n))).flatMap((s) => (/\s/.test(s) ? [partsOf(s), [s]] : [[s]]));
    };
    for (let round = 0, k = 0; k < out.length; round++) for (const end = out.length; k < end; k++) {
      const c = out[k], { words, reads, writes, given, dirs } = c, [first = '', ...rest] = command(words);
      if ([words, reads, writes, given].flat().some((w) => namesIn(w).length)) {
        const its = words.map((w) => (namesIn(w).length ? each(w) : [[w]])), all = its.map((l) => [...new Set(l.flat())]);
        const files = (l) => l.flatMap((x) => each(x).flat());
        c.ways = [...(c.ways ?? []), { words: all.flat(), reads: files(reads), writes: files(writes), given: given.map(together) }, ...choices(its, all).map((w) => ({ words: w }))];
      }
      const [one, x, y = x] = first.match(ONE) ?? [];
      if (round > 2 || !one) continue;
      for (const v of valuesOf(y) ?? []) maybe([v, ...rest.map((w) => `'${w.replaceAll("'", "'\\''")}'`)].join(' '), dirs);
    }
  }
  // A file that the text writes and then runs: what it puts into it runs as well. The file may have been moved in between.
  function runsFiles() {
    const writers = new Map(), moves = [], later = [];   // later: what they write is run by somebody else
    for (const c of out) {
      const w = command(c.words), name = nameOf(c.words), files = w.slice(1).filter((x) => !x.startsWith('-')).map((x) => basename(x));
      if (/^(?:mv|cp|ln|install)$/.test(name)) moves.unshift(files);
      for (const f of [...c.writes, ...(/^(?:tee|sponge)$/.test(name) ? w.slice(1).filter((x) => !x.startsWith('-')) : /^(?:curl|wget)$/.test(name) ? savedBy(w) : [])]) {
        writers.set(basename(f), [...(writers.get(basename(f)) ?? []), c]);
        if (RUN_BY_OTHERS.test(f) || STARTUP_FILE.test(basename(f))) later.push(c);
      }
    }
    if (!writers.size) return;
    let files = 200;
    // other: in another language. read: how to read it.
    const run = (w, other, dirs, read = (t) => inside(t, dirs, true), name = '') => {
      if (w.ranBy?.includes(other)) return;
      if (--files < 0) tooLong();
      w.ranBy = [...(w.ranBy ?? []), other];   // once for each kind, also when a text around this one is read
      const all = out.filter((x) => x === w || piped(x, w)), says = all.flatMap((m) => [...m.given, printed(m)]).map((x) => basename(x.match(/^#!(?:\S*\/env\s+(?:-S\s+)?)?(\S+)/)?.[1] ?? '')).find((x) => INTERPRETS.test(x));
      if (says) [other, name] = [true, says];   // #!/usr/bin/env node
      for (const m of all) {
        if (m.runs !== true) m.runs = other ? 'program' : true;
        if (name) m.ran = true;
        const its = [...m.given, printed(m)].filter(Boolean);
        if (other) its.forEach((t) => program(t, dirs, name));
        else if (its.map(read).every((ok) => ok !== false) && SAYS_ALL.test(nameOf(m.words))) m.read = true;
      }
    };
    for (const w of later) run(w, false, w.dirs, (t) => maybe(t, w.dirs));
    for (const c of [...out]) {
      const its = readsCommands(c.words) || readsProgram(c.words) ? [...c.reads, ...out.filter((x) => x !== c && piped(x, c)).flatMap((x) => x.words)] : [scriptOf(c.words) ?? ''];
      const names = new Set(its.map((f) => basename(f)).filter(Boolean)), name = nameOf(c.words), other = INTERPRETS.test(name);
      // Nobody knows what this program does with a script: docker compose exec web ./x.sh
      if ((!LOOKS.test(name) && !PRINTS.has(name) && !SHELL.test(name) && !other) || c.words.some((x) => basename(x) === 'xargs')) for (const x of [...c.words, ...c.reads]) if (/\.(?:sh|bash|zsh|command)$/.test(x)) names.add(basename(x));
      for (const moved of moves) if (names.has(moved.at(-1))) moved.forEach((f) => names.add(f));
      const w = command(c.words), at = w.findIndex((x) => names.has(basename(x)) && writers.has(basename(x)));
      if (at >= 0) called(w.slice(at + 1));
      for (const w of [...names].flatMap((n) => writers.get(n) ?? [])) run(w, other, c.dirs, undefined, name);
    }
  }
  try {
    const dirs = run(start, null);
    runsFiles();
    if (!deep) guesses();   // when all of the text is read
    return Object.assign(out, { dirs, vars, last: end });
  } catch (e) { throw Object.assign(e, { ran: [...out, ...(e.ran ?? [])] }); }
}
