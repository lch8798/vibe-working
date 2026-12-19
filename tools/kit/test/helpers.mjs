// Test helpers: throwaway git repositories with no access to the real home folder or git settings.
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, realpathSync, cpSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KIT = dirname(dirname(fileURLToPath(import.meta.url)));   // tools/kit
export const ROOT = dirname(dirname(KIT));                              // the repository

export function sandbox() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kit-test-')));
  const home = join(dir, 'home');
  mkdirSync(home);
  const env = {
    PATH: process.env.PATH, HOME: home, TMPDIR: process.env.TMPDIR ?? '/tmp', USER: process.env.USER ?? 'test', LANG: 'C',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  writeFileSync(env.GIT_CONFIG_GLOBAL, '[init]\n\tdefaultBranch = main\n[advice]\n\tdetachedHead = false\n');
  return { dir, home, env, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export function sh(cwd, env, cmd, args, input) {
  const r = spawnSync(cmd, args, { cwd, env, input, encoding: 'utf8' });
  if (r.error) throw r.error;
  return r;
}

export function git(cwd, env, ...args) {
  const r = sh(cwd, env, 'git', args);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

export function write(root, files) {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
}

// A repository with a bare origin, one commit on main, and the given files.
export function repo(box, name, files = {}) {
  const origin = join(box.dir, `${name}-origin.git`);
  const root = join(box.dir, name);
  git(box.dir, box.env, 'init', '-q', '--bare', origin);
  git(box.dir, box.env, 'init', '-q', root);
  write(root, { 'README.md': '# test\n', ...files });
  git(root, box.env, 'add', '-A');
  git(root, box.env, 'commit', '-q', '-m', 'first');
  git(root, box.env, 'remote', 'add', 'origin', origin);
  git(root, box.env, 'push', '-q', '-u', 'origin', 'main');
  git(root, box.env, 'remote', 'set-head', 'origin', 'main');
  return root;
}

export const copyZones = (root) => cpSync(join(ROOT, 'zones.yaml'), join(root, 'zones.yaml'));
