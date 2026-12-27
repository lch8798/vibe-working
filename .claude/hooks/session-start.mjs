#!/usr/bin/env node
// SessionStart: gives Claude the working rules of this repository as context (kept well under 10,000 characters),
// and puts the kit's pinned OpenSpec CLI on PATH for the session's shell commands.
import { readFileSync, existsSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { checkoutOf, git, isUnset, INSTALL_HINT } from '../../tools/kit/lib.mjs';

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { /* no input */ }
const here = checkoutOf(input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd());
if (!here) process.exit(0);
const root = here.top;
const builder = process.env.KIT_ROLE === 'builder';
const quiet = !builder && process.env.KIT_BYPASS === 'quiet';   // the person's own choice, see guard.mjs
const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? '?';
const isMain = root === here.main && ['main', 'master'].includes(branch);
const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

const lines = [
  builder
    ? 'Role: builder (not a developer). Explain what changes and what to click to check it, not technical details.'
    : 'Role: owner. You approve red-zone changes and merge pull requests yourself.',
  `Branch: ${branch}${isMain ? '. This is the main checkout on main: do not change files here. Start a workspace first: the worktree tool (EnterWorktree) in this session, or `claude -w <name>` for a new session. The WorktreeCreate hook runs tools/kit/ws.mjs, which checks the disk, assigns a port and writes a label.' : ''}`,
  'Zones: zones.yaml decides what you may change. Red: stop and ask first (builders hand it over with /request). Yellow: a new feature ships behind a switch that starts off. `node tools/kit/zones.mjs explain <file>` tells the zone of a file.',
  'Specs first: product/ holds what and why, openspec/ holds the behavior. One flow = one OpenSpec change = one workspace = one pull request. Business rules are POL-<AREA>-<NNN> requirements with tests named after them.',
  ...(quiet ? ['The person at this computer chose not to be asked before red edits while bypass permissions mode is on (KIT_BYPASS=quiet in their settings). In that mode, make the red change the task needs and name the red files in your report. In every other mode, ask first.'] : []),
  'Before you finish, the Stop hook runs `node tools/kit/verify.mjs`. A test step that ran 0 tests is a failure. Never loosen a check to pass; fix the code. When you change a screen, update product/screens.yaml and the flow tests.',
  'A person types /ship to open the pull request. Never run gh pr create, gh pr merge or approve anything. A person merges.',
  'Production is reached only through the actions in ops/actions.yaml (/ops). Never look for, create or print production credentials. Check environment variables one at a time, by name.',
  'When you report something as done, include the command you ran and what it printed. If you could not check something, say "not checked".',
];

const kitInstalled = existsSync(join(here.main, 'tools/kit/node_modules/yaml'));
if (!kitInstalled) lines.push(`The kit is not installed yet, so the guard cannot read zones.yaml. Run in ${here.main}: ${INSTALL_HINT}`);
try {
  const cfg = JSON.parse(readFileSync(join(root, 'tools/kit/kit.config.json'), 'utf8'));
  if (!cfg.owner || isUnset(cfg.owner)) lines.push('Setup is not finished: the owner is not set. Suggest the /kickoff skill (or `node tools/kit/setup.mjs`).');
} catch { /* not this kit's layout */ }
try {   // written by the disk cleaner (machine/kit-clean.mjs)
  const d = JSON.parse(readFileSync(join(homedir(), '.kit/state/disk.json'), 'utf8'));
  if (typeof d.freeGB === 'number' && d.freeGB < d.minFreeGB) lines.push(`Disk: only ${d.freeGB} GB free (minimum ${d.minFreeGB} GB). Before new work, show \`node tools/kit/ws.mjs list\` and offer to finish workspaces that are done.`);
} catch { /* the cleaner has not run on this machine */ }

if (process.env.CLAUDE_ENV_FILE) {
  const bin = join(here.main, 'tools/kit/node_modules/.bin');
  appendFileSync(process.env.CLAUDE_ENV_FILE, `export PATH=${sq(bin)}:"$PATH"\nexport OPENSPEC_TELEMETRY=0\nexport OPENSPEC_NO_UPDATE_CHECK=1\n`);
}
process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: lines.join('\n') } }));
