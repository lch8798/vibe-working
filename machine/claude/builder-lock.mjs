#!/usr/bin/env node
// A builder's computer: checks that Claude Code's settings are locked there, and says how to lock them when they are not.
// setup.sh --builder runs it. Alone: node machine/claude/builder-lock.mjs
// Locking needs an administrator, so it prints the command and stops (exit 2). Run it again afterwards to check.
// The tests pass a folder of their own instead of the system's.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const lock = join(dirname(fileURLToPath(import.meta.url)), 'managed-settings.builder.json');
const system = process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode' : '/etc/claude-code';
// A file of its own in the drop-in folder: an organization's managed-settings.json stays as it is, and both apply.
const target = join(process.argv[2] ?? system, 'managed-settings.d', '50-kit-builder.json');

const want = readFileSync(lock, 'utf8');
let now = null;
try { now = readFileSync(target, 'utf8'); } catch { /* not installed, or not readable: Claude Code cannot read it either */ }

if (now === want) {
  console.log(`Claude Code's settings are locked for a builder: ${target}`);
  console.log('To see it in Claude Code, type /status: "Setting sources" lists the managed settings.');
  process.exit(0);
}

const quote = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
console.log(`
[For you] Claude Code's settings are not locked on this computer yet${now === null ? '' : ' (the lock there is from another version of the kit)'}. As an administrator, run:
  sudo install -d -m 755 ${quote(dirname(target))} && sudo install -m 644 ${quote(lock)} ${quote(target)}
Then run this again, and restart Claude Code.`);
process.exit(2);
