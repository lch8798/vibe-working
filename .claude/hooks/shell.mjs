// Reads a shell command the way the shell reads it, as far as guard.mjs needs it: quotes, redirections, subshells, heredocs,
// what runs inside $(...), what a variable holds that the same text sets, and the folders a command may run in. It does not know
// which branch runs, and it does not follow calls of functions. What it cannot read to the end is an error, never a silent guess.
// tools/kit/test/shell.test.mjs compares it with the bash and zsh of the machine.
import { existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { homedir, tmpdir } from 'node:os';

export const HOME = homedir();
export const CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || join(HOME, '.claude');

// A path as the shell will see it, as far as the variables are known. What is not known stays in it: $NAME, $().
export const pathIn = (dir, t) => resolve(dir, t.replace(/^~(?=$|\/)/, HOME).replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a, b) =>
  ({ HOME, PWD: dir, TMPDIR: tmpdir(), CLAUDE_CONFIG_DIR: CONFIG_DIR, CLAUDE_PROJECT_DIR: process.env.CLAUDE_PROJECT_DIR })[a ?? b] ?? all));
export const unknown = (p) => /[$`]/.test(p);
const STAYS = /\$(?:\{(?:HOME|TMPDIR|CLAUDE_\w+_DIR)\}|(?:HOME|TMPDIR|CLAUDE_\w+_DIR)\b)/g;   // no command here sets these, so a variable may hold them

const OPENS = new Set(['{', '!', 'if', 'then', 'elif', 'else', 'while', 'until', 'do']);
// Commands that run the command behind them, with the letters of their options that take the next word.
const WRAPPERS = new Map(Object.entries({ sudo: 'CDghpRrTtUu', doas: 'Cu', env: 'CPu', timeout: 'ks', gtimeout: 'ks', nice: 'n', time: 'fo', exec: 'a',
  caffeinate: 'tw', stdbuf: 'eio', xargs: 'adEIJLnPRSs', command: '', builtin: '', noglob: '', nohup: '', corepack: '', npx: 'p', pnpx: '', bunx: '', uvx: '' }));
const RUNNERS = { npm: /^(?:exec|x)$/, pnpm: /^(?:exec|dlx)$/, yarn: /^(?:exec|dlx)$/, bun: /^x$/, mise: /^(?:exec|x)$/, uv: /^run$/, poetry: /^run$/, bundle: /^exec$/ };
const TAKES = /^--(?:user|group|host|chdir|chroot|unset|signal|kill-after|adjustment|max-args|max-procs|max-lines|delimiter|arg-file|package)$/;
// The command itself, past VAR=value words, `if` and `{`, and wrappers such as sudo, `timeout 10` or npx (alone, env is the command).
export function command(words) {
  let i = 0, wrapper = words.length;
  while (i < words.length) {
    const name = basename(words[i]), letters = WRAPPERS.get(name);
    if (OPENS.has(words[i]) || /^[A-Za-z_]\w*\+?=/.test(words[i])) i++;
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
// Which word is the program of `sh -c`. -1: the shell reads it from its standard input or from a file.
const dashC = (words) => words.findIndex((w) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(w)) + 1 || -1;
// Commands that look for a text or print it, and run none.
export const PATTERN_FIRST = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'sed', 'awk', 'gawk', 'mawk', 'jq', 'yq']);
export const PRINTS = new Set([...PATTERN_FIRST, 'echo', 'printf', 'test', '[', '[[', 'type', 'hash', 'which', 'whereis', 'man', 'command']);
// Is there a shell in these words that reads its commands from its input? Not with -c or a file, and bash -n only looks at them.
export function readsCommands(words) {
  const [first, file] = command(words);
  if (/^(?:source|\.)$/.test(first ?? '')) return file === '/dev/stdin';
  if (PRINTS.has(basename(first ?? ''))) return false;
  const k = words.findIndex((w) => SHELL.test(basename(w)));
  if (k < 0) return false;
  const rest = words.slice(k + 1);
  return dashC(rest) < 0 && !rest.some((w) => /^-[a-z]*n[a-z]*$/.test(w))
    && (rest.some((w) => /^-[a-z]*s$/.test(w)) || rest.every((w, n) => /^[-+]|^\/dev\/stdin$/.test(w) || /^(?:[-+][a-zA-Z]*[oO]|--rcfile|--init-file)$/.test(rest[n - 1] ?? '')));
}
// The file a command runs: sh x, . x, ./x, node x. Not one it only looks at (bash -n x, node --check x).
export const INTERPRETS = /^(?:python[\d.]*|node|ruby|perl|php|bun|deno|tsx|ts-node|osascript|expect)$/;
function scriptOf(words) {
  const [first = '', ...rest] = command(words), name = basename(first), files = rest.filter((w) => !/^[-+]/.test(w));
  if (!SHELL.test(name) && !INTERPRETS.test(name) && !/^(?:source|\.)$/.test(name)) return first.includes('/') ? first : null;
  if (SHELL.test(name) ? dashC(rest) > 0 || rest.some((w) => /^-[a-z]*n[a-z]*$/.test(w)) : rest.some((w) => /^(?:-[ecl]|--eval|--check)$/.test(w))) return null;
  return files.find((f) => /[./]/.test(f)) ?? files[0] ?? null;
}
// Is this a program for another language that comes in through its input?
const readsProgram = (words) => { const [first = '', ...rest] = command(words); return INTERPRETS.test(basename(first)) && (rest.includes('-') || rest.every((w) => w.startsWith('-'))); };
// The shell commands in such a program: execSync('...'), os.system("..."), subprocess.run("...", shell=True).
const CALLS = /(?<!\w)(?:exec(?:Sync|File|FileSync)?|spawn(?:Sync)?|system|popen|Popen|run|call|check_call|check_output|getoutput|shell_exec|passthru|script|\$(?=`))\s*\(?\s*[frb]?('''|"""|["'`])([\s\S]*?)\1/g;
const callsIn = (t) => [...t.matchAll(CALLS)].map((m) => m[2]);
// What echo or printf prints.
function printed({ words }) {
  const [name, ...rest] = command(words);
  if (name !== 'echo' && name !== 'printf') return '';
  const [form = '', ...more] = rest.filter((w) => !/^-[neE]+$/.test(w)).map(ansi), holes = /%[-+ #0-9.]*[a-zA-Z]/g;
  if (name === 'echo' || !holes.test(form)) return [form, ...more].join(' ');
  let s = '';
  do s += form.replace(holes, () => more.shift() ?? ''); while (more.length);
  return s;
}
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
// A variable that can hold one of several values stands for all of them, in quotes too.
const oneOf = (values) => (values.length === 1 ? quote(values[0]) : `\uE003${values.map(quote).join('\uE004')}\uE005`);
function braces(s, left = { n: 1000 }) {
  const v = s.match(/^([^\uE003]*)\uE003([^\uE003\uE005]*)\uE005([\s\S]*)$/);
  if (v) return v[2].split('\uE004').flatMap((x) => braces(v[1] + x + v[3], left));
  const m = s.match(/^((?:[^{]|\{(?![^{}]*,[^{}]*\}))*)\{([^{}]*,[^{}]*)\}([\s\S]*)$/);
  if (!m) return --left.n < 0 ? tooLong() : [unquote(s)];
  return m[2].split(',').flatMap((x) => braces(m[1] + x + m[3], left));
}

// Compound commands: a cd in one may not have happened, a file named behind its end is opened before it begins, and the next
// round of a loop begins where the last one ended.
const BEGINS = new Set(['{', 'if', 'while', 'until', 'for', 'select', 'case']);
const ENDS = new Set(['}', 'fi', 'done', 'esac']);
const LOOPS = new Set(['while', 'until', 'for', 'select']);
const LEAVES = new Set(['exit', 'return', 'break', 'continue']);
// Could this command have made one of these folders? Not when it only names it, nor when what it runs is in the list by itself.
const NAMES = /^(?:|\[\[?|test|cd|pushd|ls|echo|rm|rmdir|for|select|case|export|local|declare|typeset|readonly|eval|trap)$/;
const makes = (words, folders) => {
  const w = command(words), name = nameOf(words);
  return !NAMES.test(name) && !(SHELL.test(name) && dashC(w) > 0) && w.some((x) => folders.some((f) => x.includes(f)));
};
const merge = (a, b) => [...new Set([...a, ...b])];
const both = (a, b) => { const all = merge(a, b); return all.length > 50 ? tooLong() : all; };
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
// What runs inside a command is there as well: $(...), `...`, <(...), sh -c "...", eval "...", ssh host "...", find -exec,
// git submodule foreach, and what a shell gets from a heredoc, a pipe or a file that the same text writes.
// start: a folder, or several. windows: PowerShell, where \ is part of a path and ` is the escape.
// left: how much reading is left for it all, since texts in each other are read again and again.
export function commands(text, start, { windows = false, vars = new Map(), deep = 0, left = { n: 2e6 + 5 * text.length } } = {}) {
  const readings = [], errors = [];
  // In "${name:-it's}" the ' is a letter to zsh and a quote to bash. Such a text is read both ways. What one way cannot be
  // read to the end, that shell refuses to run.
  for (const bash of [true, false]) {
    const met = {};
    if ((left.n -= text.length + 500) < 0) tooLong();
    try { readings.push(read(text, [].concat(start), { windows, bash, met, vars: new Map(vars), deep, left })); } catch (e) { errors.push(e); }
    if (!met.quote) break;
  }
  if (!readings.length) throw errors[0];
  return Object.assign(readings.flat(), { dirs: readings.map((r) => r.dirs).reduce((a, b) => both(a, b)), vars: readings.at(-1).vars });
}

// vars: what a variable can hold, or null when nobody knows.
function read(text, start, { windows, bash, met, vars, deep, left }) {
  const out = [];
  const ESC = windows ? '`' : '\\';
  let i = 0, line = 0;   // line: the first command of this line
  let tried = new Set(), lost = false;
  // Nobody writes a hundred things in each other, and reading them takes long.
  const deeper = (f) => { if (++deep > 100) lost = true; try { return lost ? tooLong() : f(); } finally { deep--; } };
  const until = (c, from) => { const e = text.indexOf(c, from); return e < 0 ? noEnd(`a ${c.trim()}`) : e; };
  // own: a shell of its own reads the text, and does not know the variables of this one.
  const inside = (t, dirs, own) => { const ran = deeper(() => commands(t, dirs, { windows, vars: own ? undefined : vars, deep, left })); out.push(...ran); return ran; };
  // A program in another language: a text in it that no shell can read is not a command.
  const program = (t, dirs) => { for (const x of callsIn(t)) { const n = out.length; try { inside(x, dirs, true); } catch (e) { out.length = n; if (lost || /too long/.test(e.message)) throw e; } } };
  // Another machine reads the text (far): its folders are not known here.
  const away = (t) => { const n = out.length; inside(t, ['/$()'], true); for (const c of out.slice(n)) c.far = true; };
  // A text where only $(...) and the like are special, such as a heredoc's.
  const scan = (t, dirs) => { const here = [text, i, tried]; [text, i, tried] = [t, 0, new Set()]; quoted(dirs, null); [text, i, tried] = here; };

  // $(...) or <(...), with i on its first letter: what is set in it stays in it.
  const nested = (dirs) => { const here = [line, vars]; vars = new Map(vars); deeper(() => run(dirs, ')')); [line, vars] = here; };

  // What $(...) stands for: a folder, or the text of a heredoc. $() when that is not known.
  function output(ran, dirs) {
    const [c] = ran;
    const says = ran.length === 1 && c.writes.every((f) => f === '/dev/null') ? c.words.join(' ') : '';
    const known = says === 'pwd' ? dirs : says === 'git rev-parse --show-toplevel' ? dirs.map(topOf) : says === 'cat' ? c.given : /^mktemp(?: -[a-oq-z]+)*$/.test(says) ? [MADE] : [];
    return known[0] && known.every((k) => k === known[0]) ? known[0] : '$()';
  }
  // $(...), ${...} and `...` at i: what they stand for, with i left on their last character. null: there is none.
  function expansion(dirs, inQuotes = false) {
    const from = i, size = out.length;
    if (text[i] === '`' && !windows) {
      const special = inQuotes ? '`\\$"' : '`\\$';
      let s = '';
      for (i++; text[i] !== '`'; i++) {
        if (i >= text.length) noEnd('a `');
        s += text[i] === '\\' && special.includes(text[i + 1] ?? ' ') ? text[++i] : text[i];
      }
      return output(inside(s, dirs), dirs);
    }
    if (text[i] !== '$') return null;
    if (text[i + 1] === '$') { i++; return '$$'; }   // the shell's process number
    const [, name] = (windows ? null : text.slice(i, i + 200).match(/^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*(?:\[[@*]\])?)\})/)?.filter(Boolean)) ?? [];
    const values = vars.get(name?.replace('[*]', '[@]'));
    if (values?.length) {
      i += text[i + 1] === '{' ? name.length + 2 : name.length;
      const split = inQuotes ? [] : values.filter((v) => /\s/.test(v)).flatMap((v) => v.split(/\s+/).filter(Boolean));   // bash splits it, zsh does not
      return oneOf([...new Set([...split, ...values])]);
    }
    if (text[i + 1] === '(') {
      i++;
      if (arithmetic(dirs)) return text.slice(from, i + 1);
      i++;
      nested(dirs);
      return output(out.slice(size), dirs);
    }
    if (text[i + 1] !== '{') return null;
    const sets = text.slice(i, i + 200).match(/^\$\{(\w+):?=/);   // ${name:=value}
    if (sets) vars.set(sets[1], null);
    for (i += 2; text[i] !== '}'; i++) {
      if (i >= text.length) noEnd('a ${');
      if (text[i] === "'" && inQuotes) met.quote = true;
      if (text[i] === ESC) i++;
      else if (text[i] === "'" && (bash || !inQuotes)) i = until("'", i + 1);
      else if (text[i] === '"') deeper(() => quoted(dirs));
      else deeper(() => expansion(dirs, inQuotes));
    }
    return text.slice(from, i + 1);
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
    const its = out.slice(line), ssh = its.some((c) => nameOf(c.words) === 'ssh'), other = its.some((c) => readsProgram(c.words)), shell = its.some((c) => !c.far && nameOf(c.words) !== 'ssh' && readsCommands(c.words));
    for (const h of heredocs.splice(0)) {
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
      if (other) program(body, dirs);
      if (shell) inside(body, dirs, true);
      else if (h.expands && !ssh) scan(body, dirs);
      i = stop + h.tag.length - 1;
    }
  }

  // Commands from i up to `end`, or to the end of the text. heredocs: those whose text begins after this line.
  // around: the pipeline these commands are a part of. Gives the folders it may end in.
  function run(dirs, end, heredocs = [], around = null) {
    const nothing = () => ({ words: [], reads: [], writes: [], given: [], inner: [] });
    let now = nothing(), last = '', began = out.length;   // last: the name of the command before. began: where the commands in its words begin
    let word = null, bare = true, goes = null;   // bare: nothing in it is quoted. goes: where the word after < or > belongs
    let skip = null, array = null;   // in the pattern of a case or in an array: these words are not a command
    let before = dirs, closed = null, defines = false;   // before: for cd -. closed: the compound command that ends here. defines: the body of a function follows
    const pushed = [], open = [];
    // The list of && and || this is in: every folder it has been in, where the left side of its || ended, and the variables as
    // they were before it and as its first command left them. The pipeline: where it began, and with which variables.
    const list = (outer) => ({ been: dirs, ended: null, unsure: false, start: new Map(vars), vars: null, pipeFrom: dirs, pipeVars: new Map(vars), piped: false, pipe: { in: outer, group: {} } });
    let at = list(around), goesOn = false;

    const add = (s, isQuoted) => { word = (word ?? '') + (isQuoted ? quote(s) : s); if (isQuoted) bare = false; };
    const dropWord = () => { word = goes = null; bare = true; };
    function keyword(w) {
      if (BEGINS.has(w)) {
        if (open.length > 99) { lost = true; tooLong(); }
        open.push({ w, dirs, at, vars, size: out.length, body: defines });
        at = list(at.pipe);
        vars = new Map(vars);
        if (LOOPS.has(w) || defines) for (const n of vars.keys()) if (/^\w+$/.test(n) && setsLater(n)) vars.set(n, null);
        defines = false;
      }
      else if ((w === 'elif' || w === 'else') && open.length) dirs = at.been = at.pipeFrom = both(open.at(-1).dirs, dirs);
      else if (ENDS.has(w) && open.length) {
        closed = open.pop();
        if (closed.body ? /\b(?:cd|pushd|popd)\b/.test(text.slice(i)) : w === 'done' && dirs.some((d) => !closed.dirs.includes(d))) {
          const round = [...dirs, pathIn(closed.dirs[0], '$()')];   // and from there on, nobody knows where
          for (const c of out.slice(closed.size)) c.dirs = both(c.dirs, round);
          if (!closed.body) dirs = round;
        }
        at = closed.at;
        dirs = both(closed.dirs, dirs);
        at.been = both(at.been, dirs);
        mayHaveSet(closed.vars);
      }
    }
    // Is the variable set anywhere from here on? Then nobody knows what it holds when a loop goes round or a function is called.
    const setsLater = (n) => new RegExp(`(?<![$\\w{-])${n}(?:\\+?=|\\+\\+|--)|\\b(?:read|unset|mapfile|readarray|getopts|printf|let|for)\\b[^\\n;&|]*\\b${n}\\b`).test(text.slice(i));
    // What is set behind && or in a compound command may be set: unknown, unless it was known before. An array keeps all of its words.
    function mayHaveSet(old) { for (const [n, v] of vars) vars.set(n, /^\w+$/.test(n) && !(v && old.get(n)) ? null : merge(old.get(n) ?? [], v ?? [])); }
    // Assignments, and the commands that set variables.
    function setVariables(words) {
      const w = command(words), name = nameOf(words), here = new Set();
      const set = (x) => {
        const [, n, more, value] = x.match(/^(\w+)(\+?)=([\s\S]*)$/) ?? [];
        if (!n) return;
        const v = dirs.length > 1 ? value : value.replace(/\$(?:PWD\b|\{PWD\})/g, dirs[0]);
        const was = here.has(n) || open.length ? vars.get(n) : null;   // here: x="$y" with several values for y
        const long = v.length > 5000 || was?.length > 50;   // v=$v$v doubles it each time
        vars.set(n, more || long || unknown(v.replace(STAYS, '')) || (here.has(n) && !was) ? null : merge(was ?? [], [v]));
        here.add(n);
      };
      if (!w.length) words.forEach(set);   // name=value in front of a command is for that command alone
      else if (/^(?:export|local|declare|typeset|readonly)$/.test(name)) w.slice(1).forEach(set);
      else if (name === 'for' || name === 'select') vars.set(w[1], w[2] === 'in' && !w.slice(3).some(unknown) ? w.slice(3) : null);
      else if (/^(?:read|mapfile|readarray|getopts|printf|unset|let)$/.test(name)) for (const x of w) { if (vars.has(x.split('=')[0])) vars.set(x.split('=')[0], null); }
      else if (/^(?:source|\.|eval)$/.test(name)) vars = new Map([...vars.keys()].map((n) => [n, null]));
    }
    function endWord() {
      if (word === null) return;
      if (bare && !goes) {
        if (word === '}' && now.words.length && open.at(-1)?.w === '{') { dropWord(); separate(';'); word = '}'; }   // { cd x } in zsh
        if (word === '{' && now.words[0] === 'function') { now.words = []; defines = true; }
        if (now.words.every((w) => OPENS.has(w) || w === 'time')) keyword(word);
      }
      for (const l of goes ?? [now.words]) l.push(...braces(word));
      dropWord();
      if (now.words.at(-1) === 'in' && now.words.at(-3) === 'case' && open.at(-1)?.w === 'case') { endCommand(); skip = 'pattern'; }
    }
    function endCommand() {
      endWord();
      const { words, reads, writes, given } = now;
      if (!words.length && !reads.length && !writes.length) return;
      if (out.push(Object.assign(now, { dirs: closed?.dirs ?? dirs, pipe: at.pipe, inner: out.slice(began) })) > 5000) tooLong();
      now = nothing();
      goesOn = false;
      if (closed) { if (words[0] !== '}') last = words[0]; closed = null; began = out.length; return; }
      last = nameOf(words);
      const me = out.at(-1);
      runsInside(words, given, () => out.filter((c) => c !== me && piped(c, me)), me.inner);
      began = out.length;
      setVariables(words);
      if (last === 'pushd') pushed.push(dirs);
      if (last === 'cd' || last === 'pushd') {
        const args = command(words).slice(1).filter((w) => !/^-[A-Za-z-]+$/.test(w)), to = args.length ? args : [HOME];
        const went = to[0] === '-' ? before : both([], dirs.flatMap((d) => to.map((t) => pathIn(d, t))));
        // The folder is not there, and no command before this one could have made it: the cd may fail.
        const there = (d) => unknown(d) || d.startsWith(MADE) || existsSync(d);
        if (!went.every(there) && !out.slice(0, -1).some((c) => makes(c.words, to))) at.unsure = true;
        [before, dirs] = [dirs, went];
        at.been = both(at.been, dirs);
      }
      if (last === 'popd') dirs = pushed.pop() ?? dirs;
    }
    // mates: the other commands of its pipeline, as far as they are read. inner: those whose output is in its words.
    function runsInside(words, given = [], mates = () => [], inner = []) {
      const [first = '', ...rest] = command(words);
      const name = nameOf(words);
      // The texts that come to it, and what $(...) or <(...) prints where that is the command or the program.
      const fed = () => [...given, ...mates().flatMap((c) => [...c.given, printed(c)])].filter(Boolean);
      const its = SHELL.test(name) ? rest[dashC(rest)] ?? rest[0] ?? '' : /^(?:eval|source|\.)$/.test(name) ? rest.join(' ') : first;
      if (/\$\(\)|^\/dev\/fd\/63/.test(its)) for (const c of inner) { c.runs = true; for (const t of [...c.given, printed(c)]) if (t) inside(t, dirs, true); }
      if (name === 'eval') { const ran = inside(rest.join(' '), dirs); dirs = both(dirs, ran.dirs); }
      if (name === 'trap' && rest.length > 1 && !rest[0].startsWith('-')) inside(rest[0], dirs);
      const c = SHELL.test(name) ? dashC(rest) : -1;
      for (const t of c > 0 ? rest.slice(c, c + 1) : name !== 'ssh' && readsCommands(words) ? fed() : []) if (t) inside(t, dirs, true);   // also docker exec -i app sh
      if (INTERPRETS.test(name)) for (const t of readsProgram(words) ? fed() : rest.filter((_, k) => /^(?:-\w*[cepr]|--eval|--print|eval)$/.test(rest[k - 1] ?? ''))) program(t, dirs);
      if (name === 'alias') for (const w of rest) inside(w.replace(/^[^=]*=?/, ''), dirs, true);
      // git submodule foreach '...', git bisect run ..., git rebase -x '...', and an alias: alias.x='!...'
      if (name === 'git' || name === 'gh') {
        const its = rest.slice(rest.findIndex((w, k) => (w === 'foreach' && rest[k - 1] === 'submodule') || (w === 'run' && rest[k - 1] === 'bisect')) + 1 || rest.length);
        while (/^--?\w/.test(its[0] ?? '')) its.shift();
        if (its.length === 1) inside(its[0], dirs, true);
        else if (its.length) { out.push({ ...nothing(), words: its, dirs, pipe: {} }); deeper(() => runsInside(its)); }
        for (const [k, w] of rest.entries()) {
          const t = w.match(/^(?:[\w.-]+=)?!([\s\S]+)/)?.[1] ?? (rest.includes('rebase') ? w.match(/^--exec=([\s\S]+)/)?.[1] ?? (/^(?:-x|--exec)$/.test(rest[k - 1] ?? '') ? w : null) : null);
          if (t) inside(t, dirs, true);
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
      if (name === 'ssh') {
        let k = 0;
        while (rest[k]?.startsWith('-')) k += /^-[a-zA-Z]*[bcDEeFIiJLlmOopQRSWw]$/.test(rest[k]) ? 2 : 1;
        const asked = rest.slice(k + 1).join(' ');
        for (const t of [asked, ...(!asked || readsCommands(asked.split(/\s+/)) ? fed() : [])]) away(t);
      }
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
      if (by === '|') { dirs = at.pipeFrom; vars = new Map(at.pipeVars); at.piped = goesOn = true; return; }
      if (at.piped) { dirs = both(at.pipeFrom, dirs); mayHaveSet(at.pipeVars); }   // zsh runs the end of a pipeline in this shell, bash does not
      if (at.ended && LEAVES.has(last)) { dirs = at.ended; at.unsure = false; }   // cd x || exit
      else if (at.ended) dirs = both(at.ended, dirs);
      at.ended = null;
      goesOn = by === '&&' || by === '||';
      if (goesOn && !at.vars) [at.vars, vars] = [vars, new Map(vars)];
      if (!goesOn && at.vars) { mayHaveSet(at.vars); at.vars = null; }
      if (by === '||') { at.ended = dirs; dirs = both(at.been, dirs); }
      if (!goesOn) {
        if (by === '&' || at.unsure) dirs = both(at.been, dirs);   // bash takes a whole list to the background, zsh its last part
        if (by === '&') mayHaveSet(at.start);
        at.been = dirs;
        at.start = new Map(vars);
        at.unsure = false;
      }
      Object.assign(at, { pipeFrom: dirs, pipeVars: new Map(vars), piped: false, pipe: { in: at.pipe.in, group: at.pipe.group } });
    }

    for (; i < text.length; i++) {
      const c = text[i], next = text[i + 1];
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
      else if (c === '#' && word === null) { const e = text.indexOf('\n', i); i = (e < 0 ? text.length : e) - 1; }
      else if (skip && /[\s;&|()]/.test(c)) {
        if (skip === 'pattern' && word === 'esac') { skip = null; i--; }   // no more branches: this word counts
        else {
          if (skip === 'array' && word !== null) array.push(...braces(word));
          dropWord();
          if (c === ')') skip = null;
        }
      }
      else if ((c === '<' || c === '>') && next === '(' && !windows) { i += 2; nested(dirs); add('/dev/fd/63', true); }
      else if (c === '<' || c === '>') {
        if (bare && /^\d+$/.test(word ?? '')) word = null; else endWord();   // in 2>file, the 2 is not a word
        const [op, copy] = text.slice(i, i + 40).match(/^(?:<<<|<<-?|<>|<|>>|>\||>)(&(?:\d+-?|-)(?![^\s;&|()<>]))?/);
        i += op.length - 1;
        if (copy) continue;   // 2>&1
        while ('&|'.includes(text[i + 1] ?? ' ')) i++;   // >&file, and in zsh >>|file
        if (op === '<<' || op === '<<-') {
          const m = text.slice(i + 1).match(/^[ \t]*((?:\\[\s\S]|'[^']*'|"[^"]*"|[^ \t\n;&|()<>'"\\])+)/) ?? noEnd('a <<');
          heredocs.push({ tag: m[1].replace(/\\([\s\S])|['"]/g, '$1'), tabs: op === '<<-', expands: !/['"\\]/.test(m[1]), to: now });
          i += m[0].length;
        } else goes = op === '<<<' ? [now.given] : op === '<>' ? [now.reads, now.writes] : op[0] === '<' ? [now.reads] : [now.writes];
      }
      else if (c === '&' && next === '>') endWord();
      else if (c === '(' && word === null && arithmetic(dirs)) add('((', true);
      else if (c === '(' && bare && /^\w+\+?=$/.test(word ?? '')) {
        const [, n, more] = word.match(/^(\w+)(\+?)/), key = `${n}[@]`;
        array = more || open.length ? [...vars.get(key) ?? []] : [];
        vars.set(key, array);
        add('$()', true); endWord(); skip = 'array';
      }
      else if (c === '(' && !windows && (word !== null || now.words.length) && /^\([ \t]*\)/.test(text.slice(i, i + 20))) {   // name(): its body follows
        dropWord();
        now = nothing();
        defines = true;
        i = text.indexOf(')', i);
      }
      else if (c === '(') {
        if (word !== null && now.words.length) word = `${word.replace(/[?*+@!]$/, '')}*`;   // a(b|c), !(a) and *(/) are patterns
        endCommand(); i++; const here = vars; vars = new Map(vars); deeper(() => run(dirs, ')', heredocs, at.pipe)); vars = here; last = ''; goesOn = false; began = out.length;
      }
      else if (c === ')') { separate(';'); if (end) return dirs; }
      else if (c === '\n') {
        endCommand();
        if (heredocs.length) readHeredocs(heredocs, dirs, end);
        line = began = out.length;
        if (!goesOn) separate(';');   // behind && a list goes on in the next line
      }
      else if (c === ';' && /[;&|]/.test(next ?? '') && open.at(-1)?.w === 'case') {   // ;; and its relatives
        while (/[;&|]/.test(text[i + 1] ?? '')) i++;
        separate(';');
        dirs = at.been = at.pipeFrom = both(open.at(-1).dirs, dirs);
        skip = 'pattern';
      }
      else if (c === ';') separate(';');
      else if (c === '&' || c === '|') {
        const twice = next === c;
        if (twice || (c === '|' && next === '&')) i++;
        separate(twice ? c + c : c);
      }
      else if (/\s/.test(c)) endWord();
      else { const e = expansion(dirs); add(e ?? c, e !== null); }
    }
    if (end) noEnd('a (');
    separate(';');
    return dirs;
  }
  // A file that the text writes and then runs: what it puts into it runs as well. The file may have been moved in between.
  function runsFiles() {
    const writers = new Map(), moves = [];
    for (const c of out) {
      const w = command(c.words), name = nameOf(c.words), files = w.slice(1).filter((x) => !x.startsWith('-')).map((x) => basename(x));
      if (/^(?:mv|cp|ln|install)$/.test(name)) moves.unshift(files);
      for (const f of [...c.writes.map((x) => basename(x)), ...(/^(?:tee|sponge)$/.test(name) ? files : [])]) writers.set(f, [...(writers.get(f) ?? []), c]);
    }
    if (!writers.size) return;
    let files = 200;
    for (const c of [...out]) {
      const its = readsCommands(c.words) || readsProgram(c.words) ? [...c.reads, ...out.filter((x) => x !== c && piped(x, c)).flatMap((x) => x.words)] : [scriptOf(c.words) ?? ''];
      const names = new Set(its.map((f) => basename(f)).filter(Boolean));
      for (const moved of moves) if (names.has(moved.at(-1))) moved.forEach((f) => names.add(f));
      const other = INTERPRETS.test(nameOf(c.words));
      for (const w of [...names].flatMap((n) => writers.get(n) ?? [])) {
        if (w.ranBy?.includes(other)) continue;
        if (--files < 0) tooLong();
        w.ranBy = [...(w.ranBy ?? []), other];   // once for each kind, also when a text around this one is read
        for (const m of out.filter((x) => x === w || piped(x, w))) {
          if (m.runs !== true) m.runs = other ? 'program' : true;
          for (const t of [...m.given, printed(m)].filter(Boolean)) if (other) program(t, c.dirs); else inside(t, c.dirs, true);
        }
      }
    }
  }
  const dirs = run(start, null);
  runsFiles();
  return Object.assign(out, { dirs, vars });
}
