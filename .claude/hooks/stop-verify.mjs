#!/usr/bin/env node
// Stop: when this checkout holds work that was not verified yet, run tools/kit/verify.mjs. If it fails, block once so
// Claude fixes it. If Claude stops again on the same failure (stop_hook_active), do not block again: tell the person.
// (Claude Code would release an endless block by itself after a few rounds anyway.)
//
// Work means uncommitted changes, or commits that are not on origin/main yet: a turn that ends with a commit is checked
// too. The state that passed (HEAD, the uncommitted diff, the untracked files) is recorded in this checkout's git
// folder, so stopping again without changes does not run the checks again.
import { readFileSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { checkoutOf, git } from '../../tools/kit/lib.mjs';

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { /* no input */ }
const here = checkoutOf(input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd());
if (!here) process.exit(0);
const root = here.top;
const verify = join(root, 'tools/kit/verify.mjs');
if (!existsSync(verify)) process.exit(0);

const untracked = (git(root, ['ls-files', '--others', '--exclude-standard', '-z']) ?? '').split('\0').filter(Boolean);
const diff = git(root, ['diff', 'HEAD', '--binary']) ?? '';
const hasBase = git(root, ['rev-parse', '--verify', '--quiet', 'origin/main']) !== null;
const ahead = hasBase ? Number(git(root, ['rev-list', '--count', 'origin/main..HEAD']) ?? 0) : 0;
if (!diff && !untracked.length && !ahead) process.exit(0);

const key = createHash('sha256')
  .update(`${git(root, ['rev-parse', 'HEAD']) ?? ''}\0${diff}\0`)
  .update(untracked.map((f) => { try { const s = statSync(join(root, f)); return `${f}\0${s.size}\0${s.mtimeMs}`; } catch { return f; } }).join('\n'))
  .digest('hex');
const gitDir = git(root, ['rev-parse', '--absolute-git-dir']);
const mark = gitDir ? join(gitDir, 'kit-verified') : null;
if (mark && existsSync(mark) && readFileSync(mark, 'utf8').trim() === key) process.exit(0);

const r = spawnSync(process.execPath, [verify], { cwd: root, encoding: 'utf8', timeout: 840_000, maxBuffer: 64 << 20 });
if (r.status === 0) {
  if (mark) writeFileSync(mark, `${key}\n`);
  process.exit(0);
}

const tail = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim().slice(-6000) || `verify.mjs ended with ${r.signal ?? r.status}`;
if (input.stop_hook_active) {
  process.stdout.write(JSON.stringify({ systemMessage: 'Verification still fails. Tell the person exactly what is not fixed. The gate runs the same checks on the pull request.' }));
  process.exit(0);
}
process.stdout.write(JSON.stringify({ decision: 'block', reason: `Verification failed. Fix the code (never loosen a check), then finish.\n${tail}` }));
