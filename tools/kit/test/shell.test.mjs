import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { command, commands, piped, savedBy, unknown } from '../../../.claude/hooks/shell.mjs';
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
    'case $x in (a|b) c;; *) d;; esac; e': [['case', '$x', 'in'], ['c'], ['d'], ['esac'], ['e']],
    'case $x in\n  # it\'s\n  env) a ;;\nesac': [['case', '$x', 'in'], ['a'], ['esac']],
    'keys=(env "a b"\n  set) && a': [['keys=$()'], ['a']],
    'env() { a; }; function set { b; }; c () (d)': [['{', 'a'], ['}'], ['{', 'b'], ['}'], ['d']],
    '"`a \\"b c\\"`"': [['a', 'b c'], ['$()']],
    'a { b } $"c d"': [['a', '{', 'b', '}', 'c d']],
    "a @'\nb'": [['a', '@\nb']],
    'v=b; a $$v': [['v=b'], ['a', '$$v']],
    'a "${v:-it}"': [['a', '${v:-it}']],   // once: bash and zsh read it alike
    '(($(b)); c)': [['b'], ['$()'], ['c']],
    'a b(c|d) e; a x!(e) "f"; a *(N) (b c); a "x"(#i)y*(.) z; a *@(c|$(d)) e': [['a', 'bc', 'bd', 'e'], ['a', 'x*', 'f'], ['a', '*', '*'], ['a', 'x*y*', 'z'], ['d'], ['a', '*', 'e']],   // patterns of zsh, and of bash with extglob
    'a {1..3} {3..1} {a..c} {1..60}': [['a', '1', '2', '3', '3', '2', '1', 'a', 'b', 'c', '$()']],
    'a {01..05..2}': [['a', '01', '03', '05', '1', '3', '5']],   // bash 3.2 on a Mac writes 1, not 01
    'a <1-5>': [['a', '*']],
    'a x(b\\)c)y; d': [['a', 'x*y'], ['d']], '[[ a == "]]" && b ]]; c': [['[[', 'a', '==', ']]', 'b', ']]'], ['c']], "(# it's\nb)": [['b']], 'case a\nin b) c;; esac': [['case', 'a', 'in'], ['c'], ['esac']], 'case a in b(c|d)e) f;; esac; g': [['case', 'a', 'in'], ['f'], ['esac'], ['g']], 'for v\nin b; do c; done': [['for', 'v', 'in', 'b'], ['do', 'c'], ['done']],
    'a "$(echo b; echo c)" "$(printf %d 5)" "$()"': [['echo', 'b'], ['echo', 'c'], ['printf', '%d', '5'], ['a', '$()', '$()', '$()']],
    'a $(echo b) $(echo "c d") "$(echo "e f")" $(g)': [['echo', 'b'], ['echo', 'c d'], ['echo', 'e f'], ['g'], ['a', 'b', 'c', 'd', 'c d', 'e f', '$()']],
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
  assert.deepEqual(all('[[ a ]]>b'), [['[[', 'a', ']]'], [], ['b'], []]);
  assert.deepEqual(all("a <<'E' >b\nit's\n\nE\n"), [['a'], [], ['b'], ["it's\n"]]);
});

test('what runs inside a command is there too, and text is not', () => {
  for (const text of ['a $(rm x)', 'a "$(rm x)"', 'a `rm x`', 'a <(rm x)', 'bash -lc "rm x"', "eval 'rm x'", '(rm x)', '{ rm x; }', 'a "${b:-$(rm x)}"', 'a $((1 + $(rm x)))', 'a "$(case b in b) rm x;; esac)"',
    'bash <<E\nrm x\nE', 'cat <<E | sh\nrm x\nE', 'cat <<E\n$(rm x)\nE', "cat <<'E'\nit's\nE\nrm x", 'cat <<E\nno end\nrm x', "a $(cat <<'E'\nit's (\nE\n) && rm x",
    "bash -c \"$(cat <<'E'\nrm x\nE\n)\"", "eval \"$(cat <<'E'\nrm x\nE\n)\"", 'env -u A bash <<E\nrm x\nE', 'bash <<< "rm x"', "ssh -p 22 host 'rm x'", 'ssh host rm x', "trap 'rm x' EXIT",
    'a() { rm x; }', 'function a { rm x; }', 'f=(a); rm x', 'case a in b) c;; esac; rm x', '((rm x); a)', 'if (rm x); then a; fi', '$((a; '.repeat(20) + 'rm x' + '); b)'.repeat(20), 'a ${b:-"}"}; rm x', 'a ${b:-\\"}; rm x', "cat <<'E'\r\nit's\r\nE\r\nrm x",
    "bash -c -- 'rm x'", "bash -c -e 'rm x'", "trap -- 'rm x' EXIT", 'eval -- rm x', 'npx -c "rm x"', 'env -S "rm x"', 'at now <<E\nrm x\nE', "PAGER='rm x' a", "git -c core.pager='rm x' log",
    // The ' counts for bash, and is a letter to zsh.
    `v="\${v//'"'/}"; rm x`, `v="\${v#'"'}"; rm x`, `a "\${v:-it's}"; rm x`, `a "\${v:-it's}"; rm x; a "\${w:-it's}"`]) {
    assert.ok(runs(text).includes('rm x'), text);
  }
  for (const text of ['if a; then echo "rm x"; fi; $(b)', '(echo "rm x"); $(b)', "a '$(rm x)'", 'a "\\$(rm x)"', "cat <<'E'\n$(rm x)\nE", "cat <<'E'\nrm x\nE", 'a # rm x', "a $(cat <<'E'\nrm x\nE\n)", 'a <<<"rm x"', 'a=(rm x)', 'case a in rm x) b;; esac', 'trap - rm x', 'cat -s <<E\nrm x\nE', 'bash\ncat <<E\nrm x\nE']) {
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

test('the short forms of zsh are read as zsh reads them', () => {
  for (const text of ['if [[ a ]] { rm x }', 'if [[ a ]] then rm x; fi', 'if [[ a ]] rm x', 'if [[ a ]] b && rm x', 'if (( a )) { rm x }', 'if (( a )) rm x', 'if (a) { rm x }', 'if { a } { rm x }', 'if { a; } then rm x; fi', 'if ! [[ a ]] "rm" x',
    'if [[ a ]] { b } else { rm x }', 'if [[ a ]] { b } elif [[ c ]] { rm x }', 'if [[ a ]] { b } elif (( c )) { d } else { rm x }', 'if [[ a ]] if [[ b ]] rm x', 'if [[ a ]] (rm x)', 'if [[ a ]] ((b)) && rm x', 'while [[ a ]] { rm x }', 'until (( a )) rm x',
    'for v (a b) rm x', 'for v (a b) { rm x }', 'for v (a b) (rm x)', '"$(for v (a b) rm x)"', 'time (rm x)', 'for v in a b; rm x', 'for v in a b\n{ rm x }', 'for v\nin a; do rm x; done', 'for v do rm x; done', 'for ((a; b; c)) rm x', 'foreach v (a b)\nrm x\nend', 'foreach v (a b) { rm x }', 'repeat 2 rm x', 'repeat 2 { rm x }', 'repeat 2 (rm x)', 'repeat 2; do rm x; done',
    'case a { (b|c) d;; a) rm x }', 'case a { b) c;; a) rm x;; }', 'case a\nin a) rm x;; esac', 'case a in ((a|b)(c|d)|e) rm x;; esac', '"$(case a in ((a|b)(c|d)|e) rm x;; esac)"', '"$(case a in b) if c; then d; fi;; e) rm x;; esac)"', 'v=b; [ a ] && v=c; "$(case $v in b) d;; e) rm x;; esac)"',
    '{ a } always { rm x }', '{rm x}', '{ a; rm x}', '{ { rm x}}', '{ rm x > f}', 'if true; then { a; } fi; rm x', '() { rm x } a', 'function { rm x }', 'f g() { rm x }', 'function f g { rm x }', 'if a; then function f { rm x }; fi',
    '[[ a && (b || c) ]] && rm x', '[[ a < b ]]; rm x', '[[ a ==\nb ]] && rm x', '([[ a ]]&&rm x)', '[[ $a == (#i)b* ]]; rm x', "a *(e:'rm x':)", 'a *(e["rm x"])', 'a *(N); rm x', '=rm x', "functions[f]='rm x'", "aliases[g]='rm x'", "a ${(e)v:-'$(rm x)'}", "v='$(rm x)'; a ${(e)v}", 'a =(rm x)', "zsh =(echo 'rm x')", 'coproc rm x', 'coproc { rm x }', 'nocorrect rm x', '[[ a =~ (b|c)#d ]]; rm x', 'case a in ((#i)b*) c;; esac; rm x', 'v=(b/*(#qN)); rm x', 'v=((b|c)d e); rm x', 'for v { rm x }', 'v=(rm); v+=x; "${v[@]}"', 'v=rm; v+=(x); "${v[@]}"']) {
    assert.ok(runs(text).includes('rm x'), text);
  }
  for (const text of ['a *.(rm|x) b', 'a (rm x)', 'a b(rm x)', '[[ a == (rm x) ]]', '[[ a == rm && x ]]', 'for v (rm x) a', 'foreach v (rm x); a; end', "a *(b:'rm x':)", 'case a { rm x) b }', 'case a in (rm x|b) c;; esac', "a ${v:-'$(rm x)'}"]) {
    assert.ok(!runs(text).some((x) => /^(?:rm|x)\b/.test(x)), `${text}: ${runs(text)}`);
  }
  assert.deepEqual(commands('[[ a > b ]]; [[ c<d ]]', '/w').flatMap((c) => [...c.reads, ...c.writes]), [], 'a comparison, and no file');
  for (const [text, what] of [['[[ a', 'a [['], ['(case a in b) c)', 'the case'], ['"$(if a; then b)"', 'the if'], ['a (b', 'a ('], ['v=(a', 'a ('], ['case a in b', 'the case']]) assert.throws(() => commands(text, '/w'), new RegExp(`${what.replace(/\W/g, '\\$&')} has no end`), text);
});

test('what a text prints, writes or keeps is read when it runs', () => {
  for (const text of ['c=(rm x); "${c[@]}"', 'c=(); c+=(rm); c+=(x); ${c[*]}', "alias a='rm x'", 'eval "$(echo rm x)"', '$(echo "rm x")', "sh -c \"$(printf '%s %s' rm x)\"", "source <(echo 'rm x')",
    "echo 'rm x' | sh", "(a; echo 'rm x') | sh", "for a in 1; do echo 'rm x'; done | (b; sh)", "echo 'rm x' | tee f | sh", "echo 'rm x' | docker exec -i a sh", "echo 'rm x' | ssh h 'bash -s'", "echo 'rm x' | . /dev/stdin", "printf 'rm x%s' | sh", "echo 'rm x' > f; sed s/a/b/ f | sh",
    "echo 'rm x' > f; sh f", "cat > f <<'E'\nrm x\nE\nchmod +x f; ./f", "echo 'rm x' | tee f; . ./f", "echo 'rm x' > f; mv f g; sh g", "echo 'rm x' > f; cat f | sh", "echo 'rm x' > f; python3 f; sh < f", "sh -c \"echo 'rm x' > f; sh f\"",
    "cat > f.py <<'E'\nos.system('rm x')\nE\npython3 f.py", "node -e \"execSync('rm x')\"", "rm $(cat <<'E'\nx\nE\n)", "$(cat <<'E'\nrm x\nE\n)", "bash < <(echo 'rm x')", 'c=(rm x); sh -c "b; ${c[*]}"', "alias b='rm'\nb x", "print 'rm x' | sh", "echo '#!/bin/sh\nrm x' > f; ./f", "echo '#!/usr/bin/env node\nexecSync(\"rm x\")' > f; ./f", 'f() { for v in "$@"; do $v x; done; }; f rm', 'f() { for v; do $v x; done; }; f rm', "python3 - <<'E'\nsubprocess.run('rm x', shell=True)\nE", "echo \"system('rm x')\" | ruby", "perl -e 'system(\"rm x\")'", "ruby -e '`rm x`'",
    "echo 'rm x' > f.sh; b f.sh", "echo 'rm x' > f; sh -- f", "echo 'rm x' >> .git/hooks/pre-commit", "echo 'rm x' | at now", 'f() { eval "$*"; }; f rm x',
    "git submodule foreach --recursive 'b; rm x'", 'git submodule foreach rm x', 'git bisect run rm x', "git rebase -i --exec 'rm x' b", "git rebase -x 'rm x' b", "git -c alias.y='!rm x' y"]) {
    assert.ok(runs(text).includes('rm x'), text);
  }
  assert.ok(runs('if a; then c=(rm x); else c=(b); fi; "${c[@]}"').some((x) => x.startsWith('rm x')));
  for (const text of ["echo 'rm x' > f; cat f", "echo 'rm x' > f; sh g", "echo 'rm x' > f; bash -n f", "echo 'rm x'; sh f", "echo 'rm x' | a; b | sh", "cat > f.py <<'E'\nprint('rm x')\nE\npython3 f.py", "echo \"execSync('rm x')\" > f.mjs; node --check f.mjs", 'c=(rm x); a "${#c[@]}"', "git log --grep 'rm x'", "git commit -m 'foreach rm x'",
    "echo 'rm x' | grep sh", "echo %s 'rm x' | sh", "echo 'rm x' > f; cat f; a | sh", "git submodule add 'rm x'", "git grep foreach 'rm x'", "git bisect start 'rm x'", "git grep run 'rm x'", "ssh h b && cat <<'E'\nrm x\nE", "ssh h 'cat > f' <<'E'\nrm x\nE", "echo '#!/usr/bin/env node\nrm x' > f; ./f"]) {
    assert.ok(!runs(text).includes('rm x'), text);
  }
  const by = (text) => Object.fromEntries(commands(text, '/w').map((c) => [command(c.words)[0], c]));
  const it = by('(a; b | c) | d; e');
  assert.deepEqual([...'abce'].map((x) => piped(it[x], it.d)), [true, true, true, false]);
  assert.deepEqual([piped(it.a, it.b), piped(it.b, it.c)], [false, true]);
  assert.deepEqual(['curl -o f x/y; sh f', 'curl -O x/f; chmod +x f; ./f', 'curl x/f -o f; cat f'].map((text) => by(text).curl.ran), [true, true, undefined]);
  assert.deepEqual(["echo a > f; sh f", "echo a > f; python3 f", "echo a > f; python3 f; sh f", "echo a > f; b f"].map((text) => by(text).echo.runs), [true, 'program', true, undefined]);
});

test('curl and wget say which files they write', () => {
  const files = { 'curl -o a x/b': 'a', 'curl --output a x/b': 'a', 'curl --output=a x/b': 'a', 'curl -fsSLo a x/b': 'a', 'curl -oa x/b': 'a', 'curl -fsSLoO.sh x/b': 'O.sh', 'curl -HOo:o x/b': '', 'curl -fLO https://h/b?c=1': 'b', 'curl x/b': '', 'curl -o - x/b': '', 'curl -o /dev/null x/b': '',
    'curl --output-dir d -O x/b': 'd/b', 'curl --output-dir d -o /a x/b': '/a', 'curl --remote-name-all x/b x/c': 'b c', 'wget x/b': 'b', 'wget -O a x/b': 'a', 'wget -qO- x/b': '', 'wget -qO - x/b': '', 'wget -q -P d x/b': 'd/b', 'wget --directory-prefix=d x/b': 'd/b' };
  for (const [text, want] of Object.entries(files)) assert.equal(savedBy(text.split(' ')).join(' '), want, text);
});

test('a command has a way for each value that its variables may hold', () => {
  const is = {
    'if x; then v=b; else v=c; fi; a $v d': ['a b d', 'a c d'], 'v=b; if x; then v=c; fi; a $v d': ['a b d', 'a c d'], 'for v in b c; do a "$v" d; done': ['a b d', 'a c d'], 'a ${1:-b}': ['a b'], 'v=${w:-b}; a $v': ['a b'], 'v=b; v+=c; a $v': ['a bc'],
    'read v <<< "b c"; a $v': ['a b c'], "printf 'b\\nc\\n' | while read v; do a $v; done": ['a b', 'a c'], 'f() { a "$1" $2; }; f b c': ['a b c'], 'f() { a "$@"; }; f b c; f d': ['a b c', 'a d'], "bash -c 'a \"$1\"' _ b": ['a b'], 'set -- b c; a "$1"': ['a b'],
    'if x; then c="a b"; else c="a d"; fi; $c e': ['a b e', 'a d e'], '$(which a) b': ['a b'], 'v=(b c); a "${v[@]}"': ['a b c'],
    '() { a "$1" $2 } b c': ['a b c'], 'function { a "$@" } b c': ['a b c'], "v='b c'; $=v d": ['b c d'], "v='b c'; ${=v} d": ['b c d'], "v='b c'; ${(z)v} d": ['b c d'], "v='b c'; ${(s: :)v}": ['b c'], 'v=(b c); a $v[1] d': ['a b d', 'a c d'], 'v=(b c); a "${v[@]:1}"': ['a c'], 'v=(b c); $v[1] d': ['b d', 'c d'],
    "v='b c'; a x$v/y": ['a xb c/y'], 'IFS=,; v=b,c; a $v': ['a b c'], 'v=$(echo b c); a "$v"': ['a b c'], "v=$(printf 'b %s' c); $v": ['b c'],
    "alias v='a b'\nalias w='v'\nw c": ['a b c'], 'alias b; a c': ['a c'], 'v=d/e; a $v:h': ['a $v:h'], 'a ${TMPDIR%/}/b ${TMPDIR:-/tmp}/c': ['a ${TMPDIR}/b ${TMPDIR}/c'], 'f() { shift; for v; do a $v; done; }; f b c': ['a $@'],
    'v=(b); if x; then v=(c d); fi; a "${v[@]}" e': ['a b e', 'a c d e'], 'v=(); x && v=(b); "${v[@]}" a': ['b a', 'a'], 'x && v=(b); "${v[@]}" a': ['b a', 'a'], 'if x; then v=(b); else v=(); fi; "${v[@]}" a': ['b a', 'a'], 'v=(b); x && v+=(c); y && v+=(d); a "${v[@]}"': ['a b', 'a b c', 'a b d', 'a b c d'],
    'v=(b); for w in 1 2; do v=(c d); done; "${v[@]}"': ['b', 'c d'], 'for x in 1 2; do y && v=(b); a "${v[@]}" e; v=(c d); done': ['a b e', 'a c d e'], 'v=(b); x && v=(c); w=(d); x && w=(e f); a "${v[@]}" "${w[@]}"': ['a b d', 'a b e f', 'a c d', 'a c e f'], 'v=b; x && v=c; w=d; x && w="e f"; a $v $w': ['a b d', 'a b e f', 'a c d', 'a c e f'], 'v=(b); v=("${v[@]}" c); a "${v[@]}"': ['a b c'], 'v=(); for w in b c; do v+=("$w"); done; a "${v[@]}"': ['a b c'], 'v=(a b); x && v=(c d); sh -c "${v[*]}"': ['a b', 'c d'],
    'v=b; a "${v[@]}"': ['a b'], 'v=b; if x; then v=(c d); fi; a "${v[*]}"': ['a b', 'a c d'],
    "echo 'a $1' > f.sh; time sh ./f.sh b": ['a b'], 'if x; then v=(b c); fi; a "${v[@]}"': ['a b c'],
  };
  for (const [text, want] of Object.entries(is)) {
    const all = commands(text, '/w').flatMap((c) => [c, ...(c.ways ?? [])]).map((c) => command(c.words).join(' '));
    for (const w of want) assert.ok(all.includes(w), `${text}: ${w}, not ${all}`);
  }
  assert.ok(!commands('v=(b c); a "${v[@]}"', '/w').some((c) => c.ways), 'an array is all of its words at once');
  assert.deepEqual(wordsOf('v=(b "c d"); a ${v[@]}').filter(([a]) => a === 'a'), [['a', 'b', 'c', 'd'], ['a', 'b', 'c d']], 'bash splits them once more, and zsh does not');
  assert.ok(!runs('v=(a env); "${v[@]}"').includes('env'), 'and none of them is a command of its own');
  // In quotes a value with a space is one word, and so it is in v=$w. Elsewhere it may be several.
  const last = (text) => { const { words, ways } = commands(text, '/w').at(-1); return [words, ways?.map((w) => w.words)]; };
  assert.deepEqual(last('v="b c"; if x; then v=d; fi; a "$v"'), [['a', 'b c', 'd'], [['a', 'b c'], ['a', 'd']]]);
  assert.deepEqual(last("w='b c'; a v=$w"), [['a', 'v=b', 'c', 'v=b c'], [['a', 'v=b', 'c'], ['a', 'v=b c']]]);
  // Whatever a value is split into, the words of the command have each of them.
  for (const text of ["v='b c'; a $v", "v='b c'; a x$v/y", "v=' b'; a x$v", "v='b '; a $v/y", "v='b c'; w='d e'; a $v$w", 'v="b c"; if a; then v=d; fi; a x$v/y', "IFS=,; v=b,c; a x$v"]) {
    const c = commands(text, '/w').at(-1);
    assert.ok(c.ways.length && c.ways.every((w) => w.words.every((x) => c.words.includes(x))), `${text}: ${JSON.stringify([c.words, c.ways])}`);
  }
  assert.ok(!commands('git checkout -- b; a "$1"', '/w').some((c) => c.ways), 'only set -- gives the words to $1');
  assert.deepEqual(commands('f() { a "$@"; }; f "b c"', '/w')[0].ways.map((c) => c.words), [['{', 'a', 'b c']], 'one word stays one word');
});

test('a text that is in the list as commands says so, and an error says what was read before it', () => {
  const read = (text) => commands(text, '/w').filter((c) => c.read).map((c) => command(c.words)[0]);
  assert.deepEqual([read("bash <<'E'\na\nE"), read("echo 'a' | sh"), read("echo 'a' > f; sh f"), read('echo a')], [['bash'], ['echo', 'sh'], ['echo'], []]);
  assert.ok(!read("awk '{ print \"a\" }' f | sh").includes('awk'), 'nobody knows what awk prints');
  assert.throws(() => commands("rm x\necho 'y", '/w'), (e) => e.ran.some((c) => c.words.join(' ') === 'rm x'));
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
  for (const text of ['('.repeat(1e5), '$(('.repeat(7000), 'eval '.repeat(5000), 'a{1,2}'.repeat(40), 'a; '.repeat(5001), '{ '.repeat(101),
    `find ${many.join(' ')} -name ${many.join(' -name ')} -exec a {} \\;`,
    // each text in it is read both ways, and that doubles it every time
    Array.from({ length: 45 }).reduce((t, _, k) => `bash <<'E${k}'\n: "\${v:-it's}"\n${t}\nE${k}`, 'a')]) read(text, /too long/);
  // Of more than 50 folders, the rest is one that nobody knows.
  for (const text of [`${'cd b c; '.repeat(300)}x`, `for v in ${many.join(' ')}; do cd $v; done; x`]) {
    read(text);
    const { dirs } = commands(text, '/w').at(-1);
    assert.ok(dirs.length === 50 && dirs.some(unknown), text.slice(0, 20));
  }
  // Texts in texts, and one file that is written and run again and again
  for (const f of [(t, _, k) => `cat > f <<'E${k}'\n${t}\nE${k}\nsh f; python3 f`, (t, _, k) => `cat <<'E${k}' | sh | sh\n${t}\nE${k}`, (t, _, k) => `eval "$(cat <<'E${k}'\n${t}\nE${k}\n)"`]) read(Array.from({ length: 40 }).reduce(f, 'a'));
  const files = (n) => Array.from({ length: n }, (_, k) => `echo a > f${k}; sh f${k}`).join('\n');
  read(files(1500), /too long/);
  read(`python3 - <<'E'\n${'os.system("a b")\n'.repeat(6000)}E`, /too long/);
  for (const text of [files(150), `echo a > f; ${'sh f; '.repeat(300)}`, `${'echo a | '.repeat(2000)}sh`, `${'{ '.repeat(90)}${'a | sh; '.repeat(2000)}`, `${'{ a | sh; } | '.repeat(1200)}sh`, `python3 - <<'E'\n${'os.system("a b\n'.repeat(3000)}E`, `python3 - <<'E'\n${'os.system("a b")\n'.repeat(2000)}E`]) read(text);
  for (const text of ["for v in {1..9}; do {b,c}'v=$v$v;".repeat(120), 'for v in {1..9}; do '.repeat(40) + 'a $v' + '; done'.repeat(40)]) read(text);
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
      'cd no; x': '. no', 'a; cd no; x': '. no', "sh -c 'mkdir no'; cd no; x": 'no', 'v=no; cd "$v"; x': '. no', 'cd b && cd ../d && a || x': '. b d', '{ cd b; } && cd ../d && a || x': '. b d', 
      'for a in 1; do if c; then a; fi; cd b; done; x': '$() . b', 'if a; then "fi"; cd b; fi; x': '. b',
      // The next round of a loop begins where this one ends. A function runs where it is called.
      'for v in no b; do cd $v; x; done': '$() . b no', 'for v in b d; do cd $v; x; cd ..; done': 'b d', 'while a; do x; cd ..; done': '$() . ..', 'while a; do cd ..; done; x': '$() . ..', 'f() { x; }; cd b; f': '$() ., b', 'f() { x; }; f': '., .', '(f() { cd b; }; a); x': '.',
      '[ -d no ] && cd no; x': '. no', 'cd b || x': '. b', 'cd b || a; x': '. b', 'cd b && a & x': '. b', 'a | cd b; x': '. b', 'if a; then cd b; fi; x': '. b', 'if a; then cd b; else x; fi': '.',
      'f() { cd b; }; x': '.', 'f() { cd b; x; }': 'b', 'f() ( cd b ); cd d; x': 'd', 'f() { cd b }; x': '.', 'function f { cd b; }; x': '.', 'for a in 1; do cd b; done; x': '$() . b', 'case a in 1) cd b;; 2) x;; esac': '.', "eval 'cd b'; x": '. b',
      // A function goes where it is called, with what it is called with, as far as it gets, and only if it is there.
      'f() { cd b; }; f; x': 'b', 'f() { cd ../b; }; cd d; f; x': 'b', 'g() { f; }; f() { cd b; }; g; x': 'b', 'f() { cd "$1"; }; f b; x': 'b', 'f() { a && return; cd b; }; f; x': '. b', 'f() ( cd b; x ); f; x': 'b, b, .',
      'f() { cd b; }; a | f; x': '. b', 'f() { cd b; }; (f); x': '.', 'f() { cd b; }; $a; x': '$() .', 'a && f() { cd b; }; f; x': '. b', 'f() { cd b; }; env f; x': '.', 'f() { cd b; }; time f; x': 'b', 'f() { cd b; f; }; f; x': 'b b/$()',
      'function f\n{ cd b; }; f; x': 'b', 'function f\n{ cd b; }\nf; x': 'b', 'function f\n{ cd b; }\nx': '.', 'f() cd b\nx\nf\nx': '., b', 'f() { cd b; } || a; f; x': 'b', 'f() { cd b; }; f() { cd d; }; f; x': 'd', 'if a; then f() { cd b; }; else f() { cd d; }; fi; f; x': '. b d', 'cd() { builtin cd "$1"; }; cd b; x': 'b',
      'die() { a; exit 1; }; cd no || die; x': 'no', 'die() { a && exit 1; }; cd no || die; x': '. no', 'cd no || { a && exit; }; x': '. no',
      // When a command behind which a cd stands fails, what follows runs where it was.
      'a && cd b; x': '. b', 'echo a && cd b; x': 'b', 'a && cd b && x': 'b', 'a && cd b || exit; x': 'b', 'v=$(a) && cd b; x': '. b', 'a | echo b && cd b; x': '. b', '(a) && cd b; x': '. b', '{ a && c; } && cd b; x': '. b', "eval 'cd b' && cd no; x": '. b b/no no',
      'if a; then cd b; else cd d; fi; x': '. b d', 'case a in 1) cd b;; 2) cd d;; esac; x': '. b d', 'case a in 1) cd b;& 2) x;; esac': '. b',
      'a && c; cd b; x': 'b', 'if a; then c; fi; v=1 && cd b; x': 'b', 'a && cd b &&\n(c)\nx': '. b', 'cd b || if a; then exit; fi; x': '. b', 'if cd b && a; then c; else x; fi': 'b',
      // Only mkdir makes a folder for sure, and $v/.. may be anywhere.
      'git clone a/no; cd no; x': '. no', 'git clone a/no && cd no && x': 'no', 'mkdir -p no/a; cd no; x': 'no', 'mkdir no; cd no/a; x': '. no/a', 'cd "$v/.."; x': '$()', 'cd "$v"; cd ../b; x': '$()/b', 'cd "${v%/*}/.."; x': '$()', 'cd a/$v/../b; x': '$()/b', 'cd $v/./..; x': '$()', 'cd $v; cd ..; cd ..; x': '$()',
      // Back to where it was, as far as somebody knows.
      'cd b; cd no; cd -; x': '. b', 'a | cd b; cd -; x': '$() .', 'cd b; f() { cd ../d; }; f; cd -; x': '. b', "cd d; eval 'cd ../b'; cd -; x": '. d', 'popd; x': '$() .', 'a | pushd b; popd; x': '$() . b', 'pushd b; f() { popd; }; f; x': 'b b/$()',
      'pushd b; popd; x': '.', 'pushd b; { popd; }; x': '.', 'cd b && popd && a; x': 'b b/$()', 'if a; then pushd b; else cd d && popd && a; fi; x': '. b d d/$()', 'if a; then pushd b; fi; popd; x': '$() . b', 'pushd b; if a; then c; fi; popd; x': '.', 'cd b; if a; then cd ../d; else cd -; x; fi': '. b',
      'cd b; a && cd ../d; cd -; x': '. b', 'cd b; cd ../d & cd -; x': '. b', 'cd b; cd ../d; a && cd ../b; cd -; x': 'b d', 'g() { cd b; cd ..; }; f() { g; }; f; cd -; x': '$() . b',
      // The next round of a loop goes back to where this one came from.
      'cd b; cd ../d; for v in 1 2; do cd -; x; done': 'b d/$()', 'for v in b d; do cd $v; x; cd -; done; x': 'b d, .', 'for v in b d; do pushd $v; x; popd; done; x': 'b d, .', 'pushd d; while a; do popd; cd d; x; done': 'd d/$()', 'cd -; for v in 1 2; do cd -; x; done': '$() .',
      // The short forms of zsh go where the long ones do.
      'if [[ a ]] { cd b }; x': '. b', 'if [[ a ]] cd b; x': '. b', 'if [[ a ]] cd b && x': 'b', 'if [[ a ]] { cd b } else { x }': '.', 'if [[ a ]] { cd b } else { cd d }; x': '. b d', 'if [[ a ]] { c } elif [[ e ]] { cd b }; x': '. b', 'if [[ a ]] if [[ c ]] cd b; x': '. b', 'if [[ a ]] { cd b } && c; x': '. b',
      'for v (b d) { cd $v; x }': '$() b d', 'for v (b d) cd $v; x': '$() . b d', 'for v in b; cd $v; x': '$() . b', 'while [[ a ]] { x; cd b }': '$() . b', 'repeat 2 cd ..; x': '$() . ..', 'repeat 2 { cd .. }; x': '$() . ..', 'foreach v (b); cd $v; end; x': '$() . b', 'until (( a )) c && { d } always { cd b }; x': '$() $()/b . b',
      'cd b && [[ a ]]||x': '. b', 'repeat 2 (b); cd d; x': 'd', 'while (a) { x; cd b }': '$() . b', 'for v (a b) (a $v); cd d; x': 'd', 'if [[ a ]] then cd b; c; else x; fi': '.', 'if cd b; [[ a ]] { c } else { x }': 'b', 'cd no || if [[ a ]] exit; x': '. no',
      'a || cd b && cd -; x': '$() .', 'a && cd b || cd -; x': '$() . b', 'cd b || exit; cd -; x': '.', 'cd b || a; cd -; x': '$() .',
      '{ cd b } always { x }': 'b b/$()', '{ cd b}; x': '. b}, b', '{cd b}; x': '., b', 'case a { a) cd b }; x': '. b', 'if a; then { cd b; } fi; x': '. b', '() { cd b }; x': '. b', '() { cd b; a && return; cd ../d }; x': '. b d', '() { cd "$1"; x } b': '$1', 'f g() { cd b }; f; x': 'b', 'function f g { cd b }; g; x': 'b', 'f() if [[ a ]] cd b\nx; f; x': '., . b',
      'x > f(N); cd b': '.', '[[ a ]] { cd b }; x': 'b', 'cd b && [[ a ]] && x': 'b', '[[ a ]] && cd b; x': '. b',
      // A definition neither fails nor leaves, whatever its body ends with.
      'cd no || f() { return 1; }; x': '. no', 'cd no || f() ( exit ); x': '. no', 'cd no || f() exit\nx': '. no', 'f() { a; } && cd b; x': 'b',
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
    'if x; then v=b; a $v; fi': 'a b', 'v=b; if x; then v=c; fi; a $v': 'a b c', 'v=b; (v=c); a $v': 'a b', 'v=b; x && v=c; a $v': 'a b c', 'v=b; for w in 1 2; do u=$v$w; a $u; done': 'a b1 b2', 'v=b; x && v=c; u=$v; a $u': 'a b c', 'v=b; x && v=c && y; a $v': 'a b c', 'v=b; if x; then v=c; else a $v; fi': 'a b', 'v[1]=b; v[2]=c; a "${v[@]}"': 'a b c', 'v=b; v=c a $v': 'a b', "v='{b,c}'; a $v": 'a {b,c}', 'v=$HOME/b; a $v': 'a $HOME/b', 'v=$PWD/b; cd c; a $v': 'a /w/b',
    // Set by something else, or perhaps not at all
    'v=b; for w in 1 2; do a $v; v=c; done': 'a $v', 'v=b; while a $v; do read v; done': 'a $v', 'v=b; for w in 1 2; do a $v; done; v=': 'a $v', 'v=b; f() { a $v; }; v=c; f': 'a $v, a c', 'v=b; for w in v; do a $v; done': 'a b',
    'v=b | x; a $v': 'a $v', 'v=b; v=c | a $v': 'a b', 'v=b; x | v=c; a $v': 'a b c', 'v=b & a $v': 'a $v', 'v=b; v=c && x & a $v': 'a b c',
    'a $v; v=b': 'a $v', 'if x; then v=b; fi; a $v': 'a $v', 'x || v=b; a $v': 'a $v', 'v=b a $v': 'a $v', 'v=b; read v; a $v': 'a $v', 'v=b; v+=c; a $v': 'a $v', 'v=b; v=$(x); a $v': 'a $v', 'v=b; ((v++)); a $v': 'a $v',
    'v=b; . x; a $v': 'a $v', 'v=b; eval "$x"; a $v': 'a $v', 'v=(b c); a $v': 'a $v', 'f() { v=b; }; a $v': 'a $v', 'v=b; f() { v+=c; }; f; a $v': 'a $v', 'v=b; f() { read v; }; f; a $v': 'a $v', 'v=b; f() { v=c; f; }; f; a $v': 'a $v', 'v=(b); for w in 1 2; do a "${v[@]}"; v+=(c); done': 'a ${v[@]}', 'if x; then v=c; else a $v; fi': 'a $v',
    // In zsh a loop may give words to several, and a function without a name runs where it stands.
    'for v w in b c; do a $v; a $w; done': 'a b c, a b c', 'w=b; for v w in c d; do a $w; done': 'a c d', 'for v (b c) a $v': 'a b c', 'v=b; for v (c $x) a $v': 'a $v', 'v=b; () { local v=c }; a $v': 'a b c', 'set -- b; () { a "$1" } c': 'a $1', 'v=b; if [[ x ]] v=c; a $v': 'a b c', 'v=b; if [[ x ]] { v=c } else { v=d }; a $v': 'a b c d',
    'v=b; () { { v=c }; a $v }': 'a c', 'v=b; () d; { v=c }; a $v': 'a c', 'f() { () { a "$1" } c }; f b': 'a $1, a $1', 'if v=b; [[ a ]] { v=c } else { a $v }': 'a b',
    // One word stays one word in name=...
    'IFS=,; v=b,c; a "$v"': 'a b,c', "w='b c'; x=1 v=$w; a \"$v\"": 'a b c', "w='b c'; if v=$w; then a \"$v\"; fi": 'a b c',
    "w='b c'; v=$w; a \"$v\"": 'a b c', "w='b c'; export v=$w; a \"$v\"": 'a b c', "v=$(echo b c); a \"$v\"": 'a b c',
    // A function, a group and a branch
    'f() { v=b; }; v=c; f; a $v': 'a b', 'f() { v=$1; }; f b; a $v': 'a b', 'f() { a "$1" "${2}"; }; f b': 'a $1 ${2}, a b ', 'f() { a "$1"; shift; }; f b': 'a $1, a $1', 'f() { local v=c; }; v=b; f; a $v': 'a b', 'f() { x || return; v=c; }; v=b; f; a $v': 'a b c', 'f() ( v=c ); v=b; f; a $v': 'a b', 'f() { v=b; }; x && f() { a $v; }; v=c; f': 'a $v, a c', 'v=b; f() { y; }; $x; a $v': 'a b',
    'v=b; { v=c; }; a $v': 'a c', 'v=b; if x; then v=c; else v=d; fi; a $v': 'a b c d', 'v=b; case x in 1) v=c;; 2) a $v;; esac': 'a b', 'v=b; case x in 1) v=c;& 2) a $v;; esac': 'a b c', 'v=b; x || v=c || v=d; a $v': 'a b c d', 'v=(b c); a 1"${v[@]}"2': 'a 1b c2', 'v=b; : ${v:=c}; a $v': 'a $v', 'for v; do a $v; done': 'a $v', 'for v in $(x) b; do a $v; done': 'a $v', 'v=b; sh -c "\$v"; a ${v%x}': 'a ${v%x}',
  };
  for (const [text, want] of Object.entries(is)) assert.equal(runs(text).filter((x) => /^a\b/.test(x)).join(', '), want, text);
  // Without quotes, bash makes a word of each part of a value, and zsh does not.
  assert.deepEqual(wordsOf('v="b c"; a $v; a "$v"').slice(1), [['a', 'b', 'c', 'b c'], ['a', 'b c']]);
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
// cannot judge. `p` writes down its folder and the words it was given, and so does `q`, which fails. KIT_SEEDS=<n> tries more.
const SEEDS = Array.from({ length: Number(process.env.KIT_SEEDS ?? 2) }, (_, k) => k + 1);
// own: with the short forms that only zsh knows.
function samplesOf(seed, own = false) {
  let s = seed;
  const rnd = (n) => { s = (s + 0x6d2b79f5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * n); };
  const pick = (l) => l[rnd(l.length)];
  const some = (l) => pick(l)();
  const quote = (w) => some([() => `'${w.replace(/'/g, "'\\''")}'`, () => `"${w.replace(/(["\\$`])/g, '\\$1')}"`, () => w.replace(/(\W)/g, (c) => (c === '\n' ? "'\n'" : `\\${c}`)) || '""']);
  const text = () => quote(pick(['a', 'b c', 'x=1', '#', "it's", '"', '\\', '(', ')', ';', '&', '|', '<', '>', '2', 'E', '{a,b}', '$', '`', '!', "don't (stop", 'x > y', '']));
  const file = () => pick(['f1', 'f2', '"f 3"', "f'4'", 'f\\ 5']);
  const inQuotes = (s) => s.replace(/\{([ab])(\\?),/g, '{$1$2');   // bash 3.2 takes braces apart even in "$('{a,b}')"
  const word = (d) => some([text, text, () => text() + text(), () => 'a{b,c}d', () => '$((1 << 2))', () => '"${u:-a}"', () => pick(['"$v"', '"b${v}c"', '"$x"', '"$1"', '"${2}"', '"${a[@]}"', '${a[@]}', '"$@"', '"$*"', "$(cat <<'EOT'\nr s\nt\nEOT\n)"]), () => `"\${u:-${pick(["'x'", '"a b"', 'a'])}}"`, ...(d ? [() => `$( ${line(0)})`, () => `"$( ${inQuotes(line(0))})"`] : [])]);
  const cd = () => `cd ${pick(['d1', 'd2', 'd1', 'gone', '..', 'd1/d3', '"$v"', '"$1"', '-'])}`;
  const set = () => pick(["v='b c'", 'v=d1', 'export v="d2"', 'v=d1/d3 w="$v"', 'unset v', "read v <<< 'r s'", 'v=`p x`', 'v+=e', 'v=d2 p "$v"', 'a=(d1 "b c")', 'a+=(x)', 'a+=y', 'a=(1 "2 3"); p "${a[*]}"', 'a=(q); p && a=(1 "2 3"); q || a+=(4); p "${a[@]}" "${a[*]}"', 'v+=(z)', 'pushd d1', 'popd']);
  const simple = (d) => (rnd(5) === 0 ? cd() : rnd(6) === 0 ? set() : `${pick(['', '', 'x=1 ', '((1 < 2)) && ', 'env -u u ', 'a=(1 "2 3"); '])}${pick(['p', 'p', 'p', 'q'])} ${Array.from({ length: rnd(4) }, () => word(d)).join(pick([' ', ' \\\n']))}${some([() => '', () => pick(['>', ' >> ', '2>', ' &>']) + file(), () => ' 2>&1', () => " <<< 'a > b'"])}`.replace(/(\[@\]\}")2>/, '$1 2>'));
  // A function: its body, and what it is called with.
  const body = () => pick([`{ ${line(0)}; }`, `{ ${line(0)}; }`, `( ${line(0)} )`, `{ ${line(0)}; ${pick(['q', 'p'])} || return; ${line(0)}; }`, `{ ${line(0)}; return 1; }`, `{ ${line(0)}; exit; }`, `{ for y${pick(['', ' in "$@"'])}; do p "$y" ${word(0)}; done; }`]);
  const call = () => `f${pick(['', '', ' d1', ' d2 "b c"', ' "$v" x'])}`;
  const test = () => pick(['[[ a == a ]]', '[[ a == b ]]', '(( 1 ))', '(( 0 ))', '[[ a == (a|b) && "x y" < z ]]', '(p)', '(q)', '{ p }', '! [[ -n $u ]]', '[[ -z $v ]] && (( 1 ))']);
  const inner = () => (rnd(4) ? line(0) : short());
  let loops = 0;   // each with a counter of its own, so that none goes on forever
  const short = () => some([() => `if ${test()} { ${inner()} }`, () => `if ${test()} { ${inner()} } else { ${inner()} }`, () => `if ${test()} { ${inner()} } elif ${test()} { ${inner()} }`, () => `if ${test()} ${simple(0)}`, () => `if ${test()} ${simple(0)} && ${simple(0)}`, () => `if ${test()} then ${inner()}; fi`,
    () => `for x (1 2) { ${inner()} }`, () => `for x (1 "2 3") ${simple(0)}`, () => `for x in 1 2; ${simple(0)}`, () => `for x (1 2) ${short()}`, () => `foreach x (1 2); ${inner()}; end`, () => `for x in 1 2\n{ ${inner()} }`, () => `repeat 2 { ${inner()} }`, () => `repeat 2 ${simple(0)}`, () => `while (( ++k${++loops} < 3 )) { ${inner()} }`, () => `until (( ++k${++loops} > 2 )) ${simple(0)}`,
    () => `case a { (b|c) p no;; a) ${inner()} }`, () => `case ab in (b(b|c)) p no;; (a(b|c)) ${inner()};; esac`, () => `{ ${inner()} } always { ${inner()} }`, () => `{${line(0)}}`, () => `{ ${line(0)}} > ${file()}`, () => `if p; then { ${inner()} } fi`,
    () => `() { ${inner()} } d1 "b c"`, () => `function { ${inner()} } d2`, () => `f g() { ${inner()} }; ${pick(['f', 'g'])} d1`, () => `function f g { ${inner()} }; ${pick([cd, set])()}; ${pick(['f', 'g'])}`, () => `p zz*(N) ${word(0)}`, () => `p (zz|yy)*(N) ${word(0)}`, () => `p ${pick(['$=v', '${=v}', '$v[1]', '${(z)v}', '$a[1]', '${a[2,-1]}', '$v:h', '"$v:t"'])} ${word(0)}`, () => `for x { ${inner()} }`, () => `p >! ${file()}`]);
  const part = (d) => some([...(own && d ? Array(12).fill(short) : []), () => simple(d), () => simple(d), () => `${simple(d)} | ${simple(d)}`, ...(d ? [() => `(${line(0)})`, () => `{ ${line(0)}; }${pick(['', ` > ${file()}`])}`,
    () => `${pick(['if p', 'if ! p', 'if q', `if ${simple(0)}`, 'if [[ b#1 =~ ^(a|b)#[0-9] ]]'])}; then ${line(0)}; ${pick(['', `else ${line(0)}; `])}fi`, () => `case a in${pick([' ', '\n'])}${pick(['(b|c)', 'b)'])} p no;; a) ${line(0)};; esac`, () => `for x in 1 2; do ${line(0)}; done${pick(['', ` >> ${file()}`])}`, () => `until ${pick(['p', 'q; p'])}; do ${line(0)}; done`,
    () => `f() ${body()}`, () => `f() ${body()}; ${call()}`, () => `f() ${body()}; ${pick([cd, set])()}; ${call()}`, () => `function f { ${line(0)}; }; ${call()}`, () => `f() ${body()}; g() { ${pick([cd, set])()}; ${call()}; }; ${pick(['', `${cd()}; `])}g`, () => 'f', () => `eval ${quote(simple(0))}`, () => `bash -c ${quote(simple(0))}`, () => `bash -c "$(cat <<'END'\n${inQuotes(simple(0))}\nEND\n)"`] : [])]);   // END is none of the words. A text cut short may end with \, and only bash 5 makes that a word
  const line = (d) => Array.from({ length: 1 + rnd(3) }, () => part(d)).join(pick(['; ', ' && ', ' || ', ' &&\n', '\n', " # don't \"stop\n"]));
  const doc = () => pick([" <<'E'\ndon't > f9\nE\n", ' <<E\nx\nE\n', ' <<-"E"\n\t(\n\tE\n', '\n']);
  return Array.from({ length: 150 }, () => `${line(1)}${doc()}p last`);
}

test('bash and zsh run no command and write no file that the reader does not see', async (t) => {
  const at = (c, folder) => c.dirs.some((d) => d === folder || unknown(d));
  // Every word it ran with, in order. A variable with several values gives the reader more words than one run has. An array
  // that is not set is an empty word for zsh and none for bash, 22>f has a word 22 for zsh, and a loop may add a word twice.
  const holds = (w, ran) => { let k = 0; for (const x of w) { if (/[$`]/.test(x)) return true; if (x !== ran[k] && ran[k] === '') k++; while (k < ran.length && x === ran[k]) k++; } return ran.slice(k).every((x) => x === ''); };
  const exact = (w, ran) => (!w.length ? !ran.length : /[$`]/.test(w[0]) ? [...ran, 0].some((_, k) => exact(w.slice(1), ran.slice(k))) : w[0] === ran[0] && ran.length > 0 && exact(w.slice(1), ran.slice(1)));
  const both = SEEDS.flatMap((s) => samplesOf(s));
  // Each runs in a folder of its own, so deep down that no row of cd .. leaves it, and cd - goes back no further.
  const deep = 'up/'.repeat(30);
  const script = `p() { printf '%s\\1' "$PWD" "$@" "$END" >&3; }; q() { p "$@"; return 1; }; END=$(printf '\\2'); env() { shift 2; "$@"; }; n=0
    bash() ( eval "$2" )
    while IFS= read -r -d '' T <&4; do n=$((n+1)); mkdir -p "$BOX/$n/${deep}w/d1/d3" "$BOX/$n/${deep}w/d2"; ( exec 3>>"$BOX/$n.log"; cd "$BOX/$n/${deep}"; cd w; eval "$T" ) </dev/null >/dev/null 2>/dev/null 4<&-; done 4<"$BOX/samples"; :`;
  let shells = 0;
  for (const shell of [process.env.KIT_BASH ?? 'bash', 'zsh']) {
    const box = sandbox(), samples = shell === 'zsh' ? [...both, ...SEEDS.flatMap((s) => samplesOf(s, true))] : both;
    try {
      const dir = join(box.dir, 'runs');
      mkdirSync(dir);
      writeFileSync(join(dir, 'samples'), samples.join('\0') + '\0');
      const r = spawnSync(shell, [shell === 'zsh' ? '-f' : '--norc', '-c', script], { cwd: dir, env: { ...box.env, BOX: dir, TMPPREFIX: join(box.dir, 'zsh') }, encoding: 'utf8' });
      if (r.error?.code === 'ENOENT') { t.diagnostic(`not checked: ${shell} is not here`); continue; }
      assert.equal(r.status, 0, r.stderr);
      shells++;
      let ran = 0;
      samples.forEach((sample, k) => {
        const start = join(dir, `${k + 1}`, deep, 'w'), said = JSON.stringify(sample), same = /\$(?:=|\{\(z\)|\{?=?)[avy12@*]|\$x|\$\(cat|\d\d\W*>|\(N\)/.test(sample.replaceAll('\\', '')) ? holds : exact;
        const read = commands(sample, start);
        const calls = readFileSync(join(dir, `${k + 1}.log`), 'utf8').split('\x02\x01').slice(0, -1).map((c) => c.split('\x01').slice(0, -1));
        if (calls.length) ran++;
        const mine = read.filter((c) => /^[pq]$/.test(command(c.words)[0]));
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
