import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { command, commands, piped, unknown } from '../../../.claude/hooks/shell.mjs';
import { sandbox } from './helpers.mjs';

const wordsOf = (text, more) => commands(text, '/w', more).map((c) => c.words);
const runs = (text) => wordsOf(text).map((w) => command(w).join(' '));

test('words are read as the shell reads them', () => {
  const same = {
    'git push origin "main">/dev/null': [['git', 'push', 'origin', 'main']],
    'a "b c" d\\ e \'f "g\' "$HOME"/x --flag="a b" ""': [['a', 'b c', 'd e', 'f "g', '$HOME/x', '--flag=a b', '']],
    'a \\\n  b; c && d || e | f & g': [['a', 'b'], ['c'], ['d'], ['e'], ['f'], ['g']],
    "a # don't; b\nc#d": [['a'], ['c#d']],
    "a $'x\\ty' $'\\x2eenv' {b,c}1 x{,.bak} \"y\"{\"1,2\",3} '{d,e}' ${f} {g}": [['a', 'x\ty', '.env', 'b1', 'c1', 'x', 'x.bak', 'y1,2', 'y3', '{d,e}', '${f}', '{g}']],
    'if a; then b; elif ! c; then d; fi': [['if', 'a'], ['then', 'b'], ['elif', '!', 'c'], ['then', 'd'], ['fi']],
    'for ((i = 0; i < 3; i++)); do a $((1 << 2)); done': [['for', '(('], ['do', 'a', '$((1 << 2))'], ['done']],
    'case $x in a|(b) c;; *) d;; esac; e': [['case', '$x', 'in'], ['c'], ['d'], ['esac'], ['e']],
    'case $x in\n  # it\'s\n  env) a ;;\nesac': [['case', '$x', 'in'], ['a'], ['esac']],
    'keys=(env "a b"\n  set) && a': [['keys=$()'], ['a']],
    'env() { a; }; function set { b; }; c () (d)': [['{', 'a'], ['}'], ['{', 'b'], ['}'], ['d']],
    '"`a \\"b c\\"`"': [['a', 'b c'], ['$()']],
    'a { b } $"c d"': [['a', '{', 'b', '}', 'c d']],
    "a @'\nb'": [['a', '@\nb']],
    'v=b; a $$v': [['v=b'], ['a', '$$v']],
    'a "${v:-it}"': [['a', '${v:-it}']],   // once: bash and zsh read it alike
    '(($(b)); c)': [['b'], ['$()'], ['c']],
    'a b(c|d); a x!(e) "f"': [['a', 'b*'], ['c'], ['d'], ['a', 'x*'], ['e'], ['f']],   // patterns of zsh, and of bash with extglob
  };
  for (const [text, want] of Object.entries(same)) assert.deepEqual(wordsOf(text), want, text);
});

test('the command itself, past what runs it', () => {
  const is = {
    'sudo -n env A=1 timeout -k 5 10s cat x': 'cat x', 'A=1 env': 'env', 'env -u FOO bash': 'bash', 'timeout --signal KILL 60 cat x': 'cat x', 'timeout "$T" a': 'a',
    'sudo -uapp cat x': 'cat x', 'nice -n 5 a': 'a', 'xargs -0 -n 1 -I{} a {}': 'a {}', 'env -0': 'env -0', 'command -v env': 'command -v env', 'command cat x': 'cat x',
    'npm exec -- cat x': 'cat x', 'npx -p a cat x': 'cat x', 'pnpm dlx --package a cat x': 'cat x', 'npm exec': 'npm exec', 'npm run x': 'npm run x', 'then ! a b': 'a b', 'A=1': '',
  };
  for (const [text, want] of Object.entries(is)) assert.equal(command(wordsOf(text)[0]).join(' '), want, text);
});

test('redirections give files, not words', () => {
  const all = (text) => { const [c] = commands(text, '/w'); return [c.words, c.reads, c.writes, c.given]; };
  assert.deepEqual(all('a "b">c 2>&1 2>>d <e &>f >| g 3<&- >&h'), [['a', 'b'], ['e'], ['c', 'd', 'f', 'g', 'h'], []]);
  assert.deepEqual(all('a <>b <<<"c > d"'), [['a'], ['b'], ['b'], ['c > d']]);
  assert.deepEqual(all('a2>b 2>&1 c'), [['a2', 'c'], [], ['b'], []]);
  assert.deepEqual(all("a <<'E' >b\nit's\n\nE\n"), [['a'], [], ['b'], ["it's\n"]]);
});

test('what runs inside a command is there too, and text is not', () => {
  for (const text of ['a $(rm x)', 'a "$(rm x)"', 'a `rm x`', 'a <(rm x)', 'bash -lc "rm x"', "eval 'rm x'", '(rm x)', '{ rm x; }', 'a "${b:-$(rm x)}"', 'a $((1 + $(rm x)))', 'a "$(case b in b) rm x;; esac)"',
    'bash <<E\nrm x\nE', 'cat <<E | sh\nrm x\nE', 'cat <<E\n$(rm x)\nE', "cat <<'E'\nit's\nE\nrm x", 'cat <<E\nno end\nrm x', "a $(cat <<'E'\nit's (\nE\n) && rm x",
    "bash -c \"$(cat <<'E'\nrm x\nE\n)\"", "eval \"$(cat <<'E'\nrm x\nE\n)\"", 'env -u A bash <<E\nrm x\nE', 'bash <<< "rm x"', "ssh -p 22 host 'rm x'", 'ssh host rm x', "trap 'rm x' EXIT",
    'a() { rm x; }', 'function a { rm x; }', 'f=(a); rm x', 'case a in b) c;; esac; rm x', '((rm x); a)', 'if (rm x); then a; fi', '$((a; '.repeat(20) + 'rm x' + '); b)'.repeat(20), 'a ${b:-"}"}; rm x', 'a ${b:-\\"}; rm x', "cat <<'E'\r\nit's\r\nE\r\nrm x",
    // The ' counts for bash, and is a letter to zsh.
    `v="\${v//'"'/}"; rm x`, `v="\${v#'"'}"; rm x`, `a "\${v:-it's}"; rm x`, `a "\${v:-it's}"; rm x; a "\${w:-it's}"`]) {
    assert.ok(runs(text).includes('rm x'), text);
  }
  for (const text of ["a '$(rm x)'", 'a "\\$(rm x)"', "cat <<'E'\n$(rm x)\nE", "cat <<'E'\nrm x\nE", 'a # rm x', "a $(cat <<'E'\nrm x\nE\n)", 'a <<<"rm x"', 'a=(rm x)', 'case a in rm x) b;; esac', 'trap - rm x', 'cat -s <<E\nrm x\nE', 'bash\ncat <<E\nrm x\nE']) {
    assert.ok(!runs(text).includes('rm x'), text);
  }
  assert.deepEqual(runs("find a b -name '*.x' -exec rm {} \\; -exec sh -c 'c $1' _ {} +").slice(1), ['rm a/**/*.x b/**/*.x', 'sh -c c $1 _ a/**/*.x b/**/*.x', 'c $1']);
  assert.deepEqual(runs('find -name y -exec rm {} +').at(-1), 'rm **/y');
  assert.deepEqual(commands('a $(b); c "$(d)"', '/w').at(-1).inner.map((c) => c.words), [['d']]);
  // Another machine has folders of its own.
  for (const text of ["ssh h 'a; cd /b && c'; d", "ssh h <<'E'\na\ncd /b && c\nE\nd", "cat <<E | ssh h bash\na\ncd /b && c\nE\nd"]) {
    const at = (x) => commands(text, '/w').filter((c) => c.words[0] === x).map((c) => [c.far, c.dirs]);
    assert.deepEqual([at('a'), at('c'), at('d')], [[[true, ['/$()']]], [[true, ['/b']]], [[undefined, ['/w']]]], text);
  }
  assert.deepEqual(commands('a|b|&c&d&&e||f;g', '/w').map((c) => c.words.join(' ')), [...'abcdefg']);
  const pipes = commands('a | b && c | d', '/w').map((c) => c.pipe);
  assert.ok(pipes[0] === pipes[1] && pipes[2] === pipes[3] && pipes[1] !== pipes[2]);
});

test('what a text prints, writes or keeps is read when it runs', () => {
  for (const text of ['c=(rm x); "${c[@]}"', 'c=(); c+=(rm); c+=(x); ${c[*]}', "alias a='rm x'", 'eval "$(echo rm x)"', '$(echo "rm x")', "sh -c \"$(printf '%s %s' rm x)\"", "source <(echo 'rm x')",
    "echo 'rm x' | sh", "(a; echo 'rm x') | sh", "for a in 1; do echo 'rm x'; done | (b; sh)", "echo 'rm x' | tee f | sh", "echo 'rm x' | docker exec -i a sh", "echo 'rm x' | ssh h 'bash -s'", "echo 'rm x' | . /dev/stdin", "printf 'rm x%s' | sh", "echo 'rm x' > f; sed s/a/b/ f | sh",
    "echo 'rm x' > f; sh f", "cat > f <<'E'\nrm x\nE\nchmod +x f; ./f", "echo 'rm x' | tee f; . ./f", "echo 'rm x' > f; mv f g; sh g", "echo 'rm x' > f; cat f | sh", "echo 'rm x' > f; python3 f; sh < f", "sh -c \"echo 'rm x' > f; sh f\"",
    "cat > f.py <<'E'\nos.system('rm x')\nE\npython3 f.py", "node -e \"execSync('rm x')\"", "python3 - <<'E'\nsubprocess.run('rm x', shell=True)\nE", "echo \"system('rm x')\" | ruby", "perl -e 'system(\"rm x\")'",
    "git submodule foreach --recursive 'b; rm x'", 'git submodule foreach rm x', 'git bisect run rm x', "git rebase -i --exec 'rm x' b", "git rebase -x 'rm x' b", "git -c alias.y='!rm x' y"]) {
    assert.ok(runs(text).includes('rm x'), text);
  }
  assert.ok(runs('if a; then c=(rm x); else c=(b); fi; "${c[@]}"').some((x) => x.startsWith('rm x')));
  for (const text of ["echo 'rm x' > f; cat f", "echo 'rm x' > f; sh g", "echo 'rm x' > f; bash -n f", "echo 'rm x'; sh f", "echo 'rm x' | a; b | sh", "cat > f.py <<'E'\nprint('rm x')\nE\npython3 f.py", "node --check f.mjs; echo 'rm x' > f.mjs", 'c=(rm x); a "${#c[@]}"', "git log --grep 'rm x'", "git commit -m 'foreach rm x'",
    "echo 'rm x' | grep sh", "echo %s 'rm x' | sh", "echo 'rm x' > f; cat f; a | sh", "git submodule add 'rm x'", "git grep foreach 'rm x'", "git bisect start 'rm x'", "git grep run 'rm x'"]) {
    assert.ok(!runs(text).includes('rm x'), text);
  }
  const by = (text) => Object.fromEntries(commands(text, '/w').map((c) => [command(c.words)[0], c]));
  const it = by('(a; b | c) | d; e');
  assert.deepEqual([...'abce'].map((x) => piped(it[x], it.d)), [true, true, true, false]);
  assert.deepEqual([piped(it.a, it.b), piped(it.b, it.c)], [false, true]);
  assert.deepEqual(["echo a > f; sh f", "echo a > f; python3 f", "echo a > f; python3 f; sh f", "echo a > f; b f"].map((text) => by(text).echo.runs), [true, 'program', true, undefined]);
});

test('what cannot be read to the end is an error, and nothing takes long', () => {
  const read = (text, error) => {
    const t = Date.now(), name = text.slice(0, 20);
    if (error) assert.throws(() => commands(text, '/w'), error, name);
    else commands(text, '/w');
    assert.ok(Date.now() - t < 2000, `slow: ${name}`);
  };
  for (const text of ["a 'b", 'a "b', 'a `b', 'a $(b', '(a', 'a ${b', "a $'b", 'a <<', '$((a '.repeat(24)]) read(text, /has no end/);
  const many = Array.from({ length: 60 }, (_, k) => `n${k}`);
  for (const text of ['('.repeat(1e5), '$(('.repeat(7000), 'eval '.repeat(5000), 'a{1,2}'.repeat(40), 'cd b c; '.repeat(300), 'a; '.repeat(5001), '{ '.repeat(101), `for v in ${many.join(' ')}; do cd $v; done`,
    `find ${many.join(' ')} -name ${many.join(' -name ')} -exec a {} \\;`,
    // each text in it is read both ways, and that doubles it every time
    Array.from({ length: 45 }).reduce((t, _, k) => `bash <<'E${k}'\n: "\${v:-it's}"\n${t}\nE${k}`, 'a')]) read(text, /too long/);
  // Texts in texts, and one file that is written and run again and again
  for (const f of [(t, _, k) => `cat > f <<'E${k}'\n${t}\nE${k}\nsh f; python3 f`, (t, _, k) => `cat <<'E${k}' | sh | sh\n${t}\nE${k}`, (t, _, k) => `eval "$(cat <<'E${k}'\n${t}\nE${k}\n)"`]) read(Array.from({ length: 40 }).reduce(f, 'a'));
  const files = (n) => Array.from({ length: n }, (_, k) => `echo a > f${k}; sh f${k}`).join('\n');
  read(files(1500), /too long/);
  read(`python3 - <<'E'\n${'os.system("a b")\n'.repeat(6000)}E`, /too long/);
  for (const text of [files(150), `echo a > f; ${'sh f; '.repeat(300)}`, `${'echo a | '.repeat(2000)}sh`, `${'{ '.repeat(90)}${'a | sh; '.repeat(2000)}`, `${'{ a | sh; } | '.repeat(1200)}sh`, `python3 - <<'E'\n${'os.system("a b\n'.repeat(3000)}E`, `python3 - <<'E'\n${'os.system("a b")\n'.repeat(2000)}E`]) read(text);
  for (const text of ['find . -exec '.repeat(60), 'xargs find . -exec '.repeat(60), `v=12345; ${'v=$v$v; '.repeat(60)}a $v`, 'a; '.repeat(4000)]) read(text);
});

test('each command knows the folders it may run in', () => {
  const box = sandbox();
  try {
    for (const d of ['b', 'd', 'top/.git', 'top/sub']) mkdirSync(join(box.dir, d), { recursive: true });
    const dirs = (text, name, from = '') => commands(text, join(box.dir, from)).filter((c) => command(c.words)[0] === name).map((c) => c.dirs.map((d) => relative(box.dir, d) || '.').sort().join(' ')).join(', ');
    const is = {
      'cd b && x': 'b', 'cd b\nx': 'b', '(cd b); x': '.', '(cd b && x)': 'b', 'cd b; cd -; x': '.', 'pushd b; popd; x': '.', 'cd b || exit 1; x': 'b', 'cd b || { a; exit 1; }; x': 'b', 'cd b ||\nexit 1\nx': 'b',
      'cd no && x': 'no', 'mkdir no; cd no; x': 'no', '{ cd b; } | a; x': '.', 'cd b | a; x': '.', 'cd "$(pwd)/b"; x': 'b', 'cd "$(some)" && x': '$()', 'cd "$(some)"; x': '$()', 'cd b; a || x': 'b', 'cd b || exit; cd ../d; x': 'd',
      // A cd that may not have happened, or not here.
      'cd no; x': '. no', 'a; cd no; x': '. no', "sh -c 'mkdir no'; cd no; x": 'no', 'v=no; cd "$v"; x': '. no', 'cd b && cd ../d && a || x': '. b d', '{ cd b; } && cd ../d && a || x': '. ../d b d', 
      'for a in 1; do if c; then a; fi; cd b; done; x': '$() . b', 'if a; then "fi"; cd b; fi; x': '. b',
      // The next round of a loop begins where this one ends. A function runs where it is called.
      'for v in no b; do cd $v; x; done': '$() . b no', 'for v in b d; do cd $v; x; cd ..; done': 'b d', 'while a; do x; cd ..; done': '$() . ..', 'while a; do cd ..; done; x': '$() . ..', 'f() { x; }; cd b; f': '$() .', 'f() { x; }; f': '.', '(f() { cd b; }; a); x': '.',
      '[ -d no ] && cd no; x': '. no', 'cd b || x': '. b', 'cd b || a; x': '. b', 'cd b && a & x': '. b', 'a | cd b; x': '. b', 'if a; then cd b; fi; x': '. b', 'if a; then cd b; else x; fi': '. b',
      'f() { cd b; }; x': '. b', 'f() { cd b }; x': '. b', 'function f { cd b; }; x': '. b', 'for a in 1; do cd b; done; x': '$() . b', 'case a in 1) cd b;; 2) x;; esac': '. b', "eval 'cd b'; x": '. b',
    };
    for (const [text, want] of Object.entries(is)) assert.equal(dirs(text, 'x'), want, text);
    assert.equal(dirs('cd "$(git rev-parse --show-toplevel)"; x', 'x', 'top/sub'), 'top');
    assert.deepEqual(commands('cd no; cd /; x', box.dir).at(-1).dirs, ['/']);
    assert.deepEqual(commands('cd b || cd /; x', box.dir).at(-1).dirs, [join(box.dir, 'b'), '/']);
    // The file behind a compound command is opened before a cd in it.
    for (const text of ['{ cd b; } > f', 'for a in 1; do cd b; done > f', 'if a; then cd b; fi > f', '(cd b) > f']) {
      assert.deepEqual(commands(text, box.dir).find((c) => c.writes.length).dirs, [box.dir], text);
    }
  } finally { box.cleanup(); }
});

test('a variable holds what the same text put in it', () => {
  const is = {
    'v=b; a $v "${v}c" $vd': 'a b bc $vd', "v='b c'; a \"$v\"": 'a b c', 'v=b; w=$v/c; a $w': 'a b/c', 'export v=b; a $v': 'a b', 'for v in b c.d; do a $v; done': 'a b c.d', 'v=b; v=c; a $v': 'a c',
    'if x; then v=b; a $v; fi': 'a b', 'v=b; if x; then v=c; fi; a $v': 'a b c', 'v=b; (v=c); a $v': 'a b', 'v=b; x && v=c; a $v': 'a b c', 'v=b; for w in 1 2; do u=$v$w; a $u; done': 'a b1 b2', 'v=b; x && v=c; u=$v; a $u': 'a b c', 'v=b; x && v=c && y; a $v': 'a b c', 'v=b; if x; then v=c; else a $v; fi': 'a b c', "v='{b,c}'; a $v": 'a {b,c}', 'v=$HOME/b; a $v': 'a $HOME/b', 'v=$PWD/b; cd c; a $v': 'a /w/b',
    // Set by something else, or perhaps not at all
    'v=b; for w in 1 2; do a $v; v=c; done': 'a $v', 'v=b; while a $v; do read v; done': 'a $v', 'v=b; for w in 1 2; do a $v; done; v=': 'a $v', 'v=b; f() { a $v; }; v=c; f': 'a $v', 'v=b; for w in v; do a $v; done': 'a b',
    'v=b | x; a $v': 'a $v', 'v=b; v=c | a $v': 'a b', 'v=b; x | v=c; a $v': 'a b c', 'v=b & a $v': 'a $v', 'v=b; v=c && x & a $v': 'a b c',
    'a $v; v=b': 'a $v', 'if x; then v=b; fi; a $v': 'a $v', 'x || v=b; a $v': 'a $v', 'v=b a $v': 'a $v', 'v=b; read v; a $v': 'a $v', 'v=b; v+=c; a $v': 'a $v', 'v=b; v=$(x); a $v': 'a $v', 'v=b; ((v++)); a $v': 'a $v',
    'v=b; . x; a $v': 'a $v', 'v=b; eval "$x"; a $v': 'a $v', 'v=(b c); a $v': 'a $v', 'f() { v=b; }; a $v': 'a $v', 'v=b; : ${v:=c}; a $v': 'a $v', 'for v; do a $v; done': 'a $v', 'v=b; sh -c "\$v"; a ${v%x}': 'a ${v%x}',
  };
  for (const [text, want] of Object.entries(is)) assert.equal(runs(text).filter((x) => /^a\b/.test(x)).join(', '), want, text);
  const rm = commands('t=$(mktemp -d); rm -rf "$t/x"', '/w').at(-1);
  assert.ok(rm.words[2].startsWith(join(tmpdir(), 'made-by-mktemp')), rm.words[2]);
});

test('PowerShell: \\ is part of a path, and texts between @\' and \'@', () => {
  assert.deepEqual(wordsOf('Remove-Item .\\out -Recurse; a "b`"c"', { windows: true }), [['Remove-Item', '.\\out', '-Recurse'], ['a', 'b"c']]);
  assert.deepEqual(wordsOf("git commit -m @'\ndon't\n'@; a", { windows: true }), [['git', 'commit', '-m', "don't"], ['a']]);
  assert.deepEqual(wordsOf('a @"\n$(rm x)\n"@', { windows: true })[0], ['rm', 'x']);
  assert.deepEqual(wordsOf('((rm x))', { windows: true })[0], ['rm', 'x']);
});

// Random commands, run by the shells of this machine: a word, a file or a folder the reader does not see is one the guard
// cannot judge. `p` writes down its folder and the words it was given. KIT_SEEDS=<n> tries more of them.
const SEEDS = Array.from({ length: Number(process.env.KIT_SEEDS ?? 2) }, (_, k) => k + 1);
function samplesOf(seed) {
  let s = seed;
  const rnd = (n) => { s = (s + 0x6d2b79f5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * n); };
  const pick = (l) => l[rnd(l.length)];
  const some = (l) => pick(l)();
  const quote = (w) => some([() => `'${w.replace(/'/g, "'\\''")}'`, () => `"${w.replace(/(["\\$`])/g, '\\$1')}"`, () => w.replace(/(\W)/g, (c) => (c === '\n' ? "'\n'" : `\\${c}`)) || '""']);
  const text = () => quote(pick(['a', 'b c', 'x=1', '#', "it's", '"', '\\', '(', ')', ';', '&', '|', '<', '>', '2', 'E', '{a,b}', '$', '`', '!', "don't (stop", 'x > y', '']));
  const file = () => pick(['f1', 'f2', '"f 3"', "f'4'", 'f\\ 5']);
  const inQuotes = (s) => s.replace(/\{([ab])(\\?),/g, '{$1$2');   // bash 3.2 takes braces apart even in "$('{a,b}')"
  const word = (d) => some([text, text, () => text() + text(), () => 'a{b,c}d', () => '$((1 << 2))', () => '"${u:-a}"', () => pick(['"$v"', '"b${v}c"', '"$x"']), () => `"\${u:-${pick(["'x'", '"a b"', 'a'])}}"`, ...(d ? [() => `$( ${line(0)})`, () => `"$( ${inQuotes(line(0))})"`] : [])]);
  const cd = () => `cd ${pick(['d1', 'd2', 'd1', 'gone', '..', 'd1/d3', '"$v"'])}`;
  const set = () => pick(["v='b c'", 'v=d1', 'export v="d2"', 'v=d1/d3 w="$v"', 'unset v', "read v <<< 'r s'", 'v=`p x`', 'v+=e', 'v=d2 p "$v"']);
  const simple = (d) => (rnd(5) === 0 ? cd() : rnd(6) === 0 ? set() : `${pick(['', '', 'x=1 ', '((1 < 2)) && ', 'env -u u ', 'a=(1 "2 3"); '])}p ${Array.from({ length: rnd(4) }, () => word(d)).join(pick([' ', ' \\\n']))}${some([() => '', () => pick(['>', ' >> ', '2>', ' &>']) + file(), () => ' 2>&1', () => " <<< 'a > b'"])}`);
  const part = (d) => some([() => simple(d), () => simple(d), () => `${simple(d)} | ${simple(d)}`, ...(d ? [() => `(${line(0)})`, () => `{ ${line(0)}; }${pick(['', ` > ${file()}`])}`,
    () => `if ${pick(['p', '! p'])}; then ${line(0)}; ${pick(['', `else ${line(0)}; `])}fi`, () => `case a in${pick([' ', '\n'])}${pick(['(b|c)', 'b)'])} p no;; a) ${line(0)};; esac`, () => `for x in 1 2; do ${line(0)}; done${pick(['', ` >> ${file()}`])}`,
    () => `f() { ${line(0)}; }`, () => `f() { ${line(0)}; }; f`, () => `f() { ${line(0)}; }; ${pick([cd, set])()}; f`, () => `eval ${quote(simple(0))}`, () => `bash -c ${quote(simple(0))}`, () => `bash -c "$(cat <<'E'\n${inQuotes(simple(0))}\nE\n)"`] : [])]);
  const line = (d) => Array.from({ length: 1 + rnd(3) }, () => part(d)).join(pick(['; ', ' && ', ' || ', ' &&\n', '\n', " # don't \"stop\n"]));
  const doc = () => pick([" <<'E'\ndon't > f9\nE\n", ' <<E\nx\nE\n', ' <<-"E"\n\t(\n\tE\n', '\n']);
  return Array.from({ length: 150 }, () => `${line(1)}${doc()}p last`);
}

test('bash and zsh run no command and write no file that the reader does not see', async (t) => {
  const at = (c, folder) => c.dirs.some((d) => d === folder || unknown(d));
  // Every word it ran with, in order. A variable with several values gives the reader more words than one run has.
  const holds = (w, ran) => { let k = 0; for (const x of w) if (/[$`]/.test(x)) return true; else if (x === ran[k]) k++; return k === ran.length; };
  const exact = (w, ran) => (!w.length ? !ran.length : /[$`]/.test(w[0]) ? [...ran, 0].some((_, k) => exact(w.slice(1), ran.slice(k))) : w[0] === ran[0] && ran.length > 0 && exact(w.slice(1), ran.slice(1)));
  const samples = SEEDS.flatMap(samplesOf);
  const script = `p() { printf '%s\\1' "$PWD" "$@" "$END" >&3; }; END=$(printf '\\2'); env() { shift 2; "$@"; }; n=0
    bash() ( eval "$2" )
    while IFS= read -r -d '' T <&4; do n=$((n+1)); mkdir -p "$BOX/$n/w/d1/d3" "$BOX/$n/w/d2"; ( exec 3>>"$BOX/$n.log"; cd "$BOX/$n/w"; eval "$T" ) </dev/null >/dev/null 2>/dev/null 4<&-; done 4<"$BOX/samples"`;
  let shells = 0;
  for (const shell of [process.env.KIT_BASH ?? 'bash', 'zsh']) {
    const box = sandbox();
    try {
      const dir = join(box.dir, 'runs');
      mkdirSync(dir);
      writeFileSync(join(dir, 'samples'), samples.join('\0') + '\0');
      const r = spawnSync(shell, [shell === 'zsh' ? '-f' : '--norc', '-c', script], { env: { ...box.env, BOX: dir, TMPPREFIX: join(box.dir, 'zsh') }, encoding: 'utf8' });
      if (r.error?.code === 'ENOENT') { t.diagnostic(`not checked: ${shell} is not here`); continue; }
      assert.equal(r.status, 0, r.stderr);
      shells++;
      let ran = 0;
      samples.forEach((sample, k) => {
        const start = join(dir, `${k + 1}`, 'w'), said = JSON.stringify(sample), same = /\$\{?v|\$x/.test(sample) ? holds : exact;
        const read = commands(sample, start);
        const calls = readFileSync(join(dir, `${k + 1}.log`), 'utf8').split('\x02\x01').slice(0, -1).map((c) => c.split('\x01').slice(0, -1));
        if (calls.length) ran++;
        const mine = read.filter((c) => command(c.words)[0] === 'p');
        for (const [folder, ...words] of calls) {
          const it = mine.filter((c) => same(command(c.words).slice(1), words));
          assert.ok(it.length, `${shell} ran p ${JSON.stringify(words)} in ${said}`);
          assert.ok(it.some((c) => at(c, folder)), `${shell} ran p ${JSON.stringify(words)} in the folder ${relative(start, folder) || '.'}, not ${it.flatMap((c) => c.dirs).map((d) => relative(start, d) || '.')}: ${said}`);
        }
        for (const f of readdirSync(join(dir, `${k + 1}`), { recursive: true, withFileTypes: true }).filter((e) => e.isFile())) {
          assert.ok(read.some((c) => c.writes.includes(f.name) && at(c, f.parentPath ?? f.path)), `${shell} wrote ${f.name} in ${relative(start, f.parentPath ?? f.path) || '.'}: ${said}`);
        }
      });
      assert.ok(ran > samples.length * 0.8, `${shell} could read only ${ran} of ${samples.length}`);
    } finally { box.cleanup(); }
  }
  assert.ok(shells, 'neither bash nor zsh is here');
});
