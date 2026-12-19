import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './helpers.mjs';

// The template ships its skills as files: a skill folder that .gitignore catches (a skill called build or dist)
// would be missing from every repository made from it.
const ignored = (rel) => spawnSync('git', ['check-ignore', '-q', '--no-index', rel], { cwd: ROOT }).status === 0;

test('every skill the docs name exists', () => {
  const named = [...readFileSync(join(ROOT, 'CLAUDE.md'), 'utf8').matchAll(/`\/([a-z][a-z-]+)`/g)].map((m) => m[1]).filter((n) => n !== 'ship');
  assert.ok(named.length >= 5, `skills named in CLAUDE.md: ${named}`);
  for (const n of named) assert.ok(existsSync(join(ROOT, '.claude/skills', n, 'SKILL.md')), `.claude/skills/${n}/SKILL.md`);
});

test('no skill file is caught by .gitignore', () => {
  for (const dir of ['.claude/skills', '.agents/skills']) {
    for (const e of readdirSync(join(ROOT, dir))) {
      const rel = `${dir}/${e}`;
      const file = lstatSync(join(ROOT, rel)).isSymbolicLink() ? rel : `${rel}/SKILL.md`;
      if (!existsSync(join(ROOT, file)) && !lstatSync(join(ROOT, rel)).isSymbolicLink()) continue;
      assert.equal(ignored(file), false, `${file} is ignored by git`);
    }
  }
});
