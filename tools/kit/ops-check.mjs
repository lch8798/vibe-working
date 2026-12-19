#!/usr/bin/env node
// First step of .github/workflows/ops.yml. Looks the action up in main's ops/actions.yaml and checks that the
// person who started the run, and the person who re-ran it, may run an action of that grade. Exits 1 if not.
//   read, safe: the owner or the bot (the agent)      risky: the owner only      forbidden or unknown: nobody
// A re-run uses the permissions of whoever started the run first, so both github.actor and
// github.triggering_actor are checked.
import { readFileSync, existsSync, appendFileSync } from 'node:fs';
import { readYaml, isUnset } from './lib.mjs';

const { ACTION = '', ACTOR = '', TRIGGERING = '' } = process.env;
const fail = (m) => { console.error(m); process.exit(1); };
const cfgFile = process.env.KIT_CONFIG || 'tools/kit/kit.config.json';
if (!existsSync(cfgFile)) fail(`No kit config at ${cfgFile}`);
const cfg = JSON.parse(readFileSync(cfgFile, 'utf8'));
const owner = String(cfg.owner ?? '').replace(/^@/, '');
const bot = String(cfg.bot ?? '').replace(/^@/, '');

if (!/^[a-z0-9][a-z0-9-]*$/.test(ACTION)) fail('The action id is empty or malformed.');
if (!owner || isUnset(owner)) fail('Set "owner" in tools/kit/kit.config.json first (node tools/kit/setup.mjs).');
const actions = readYaml(process.env.OPS_ACTIONS || 'ops/actions.yaml', process.cwd()) ?? [];
const action = (Array.isArray(actions) ? actions : []).find((a) => a.id === ACTION);
if (!action) fail(`Not in ops/actions.yaml: ${ACTION}`);
const people = { read: [owner, bot], safe: [owner, bot], risky: [owner] }[action.grade];
if (!people) fail(`${ACTION} has grade "${action.grade}" and does not run through this workflow.`);
const allowed = people.filter((p) => p && !isUnset(p));
for (const who of [ACTOR, TRIGGERING]) {
  if (!who || !allowed.includes(who)) {
    fail(`${ACTION} (grade ${action.grade}) may be run by: ${allowed.join(', ')}. Started by: ${ACTOR || '?'}, re-run by: ${TRIGGERING || '?'}.`);
  }
}
const script = String(action.run ?? '');
if (!/^ops\/run\/[a-z0-9][a-z0-9-]*\.sh$/.test(script) || !existsSync(script)) {
  fail(`${ACTION} has no script to run here (run: ops/run/<id>.sh). How to do it instead: ${action.how ?? 'see docs/operations.md'}`);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `script=${script}\n`);
console.log(`${ACTION}: grade ${action.grade}, started by ${ACTOR}, runs ${script}`);
