#!/usr/bin/env node
// Guard for Claude Code: PreToolUse, PreSkillShellCommand and UserPromptSubmit. It judges shell commands and file edits. It
// runs for every other tool and every prompt as well, for the lock on bypass permissions mode.
//
// - Denies, for everyone, commands that cannot be undone or that only a person should run
//   (force push, push to main, merging PRs, production deploy CLIs, DB resets, reading secrets, dumping the environment).
// - "Careful" commands and edits of red files in zones.yaml: a builder (KIT_ROLE=builder) is denied, the owner is asked.
// - Bypass permissions mode is off: every prompt and every tool is refused in it. An owner can choose it in their own Claude
//   Code settings, which also have to say that they are the owner (KIT_ROLE=owner): a builder cannot, and neither can
//   somebody whose computer does not say who they are. KIT_BYPASS=ask: the guard works there as in every other mode.
//   KIT_BYPASS=quiet: it is also silent about what the pull request shows anyway (red files git tracks, packages that end
//   up in a manifest). It still asks before something that cannot be brought back, and before an edit of what the guard
//   runs on, those settings included. What it denies stays denied.
//
// The command categories follow gstack's `careful` list (MIT, Copyright (c) 2026 Garry Tan), rewritten for this kit.
// A hook is best effort, not a security boundary: the real locks are on the server (the gate, rulesets, token scopes).
// "Ask" only means something when a person can answer; in `claude -p` and denyInsteadOfPrompting sessions it denies.
// Every concern in a request is collected and the strongest decides (deny, then ask), so an early "ask" never hides a "deny".
import { readFileSync, existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, relative, isAbsolute, dirname, basename, join, sep } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { checkoutOf, git, readYaml, zoneOf, real, INSTALL_HINT } from '../../tools/kit/lib.mjs';

const builder = process.env.KIT_ROLE === 'builder';
const HOME = homedir();

const decisions = [];
function emit() {
  const level = decisions.some((d) => d.decision === 'deny') ? 'deny' : decisions.length ? 'ask' : null;
  if (level) {
    const reasons = [...new Set(decisions.filter((d) => d.decision === level).map((d) => d.reason))];
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: level, permissionDecisionReason: reasons.join('\n\n') + (level === 'ask' ? '\nDo it anyway?' : '') },
    }));
  }
  process.exit(0);
}
const deny = (why, instead) => { decisions.push({ decision: 'deny', reason: `${why}\nInstead: ${instead}` }); };
// What the owner is asked about, a builder hands to the owner: every builder refusal says how.
const handOver = (instead) => (/\/request\b/.test(instead) ? instead : `${instead} You are a builder: hand this to the owner with /request.`);
const ask = (reason) => { decisions.push({ decision: 'ask', reason }); };
const careful = (why, instead) => (builder ? deny(why, handOver(instead)) : ask(`${why}\nInstead: ${instead}`));
// An error is never a pass: it asks the owner or denies a builder.
process.on('uncaughtException', (e) => { careful(`The guard could not check this request (${e?.message ?? e}).`, 'Split the command into simpler steps and try again.'); emit(); });

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { careful('The guard could not read its input.', 'Try again.'); emit(); }
const CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || join(HOME, '.claude');
const bypass = input.permission_mode === 'bypassPermissions';
const choice = process.env.KIT_ROLE === 'owner' ? process.env.KIT_BYPASS : undefined;
const quiet = bypass && choice === 'quiet';
if (bypass && !quiet && choice !== 'ask') {
  const why = builder ? 'Bypass permissions mode is not for builders.' : 'Bypass permissions mode is off in this repository until its owner chooses it for themselves.';
  const how = 'Leave it with Shift+Tab, or start Claude Code again without it.' + (builder ? '' : ` To choose it, the owner adds
  "env": { "KIT_ROLE": "owner", "KIT_BYPASS": "ask" }
to ${join(CONFIG_DIR, 'settings.json')} and starts again. "quiet" instead of "ask": no questions about red files either (docs/how-it-works.md).`);
  if (input.hook_event_name === 'UserPromptSubmit') process.stdout.write(JSON.stringify({ decision: 'block', reason: `${why}\n${how}` }));
  else { deny(why, how); emit(); }
}
if (input.hook_event_name === 'UserPromptSubmit') process.exit(0);
const toolInput = input.tool_input ?? {};
const file = /^(?:Edit|Write|MultiEdit|NotebookEdit)$/.test(input.tool_name) ? toolInput.file_path ?? toolInput.notebook_path : undefined;
// Only the owner accepts what the AI review found (docs/github-setup.md), so no tool writes that for them: not the shell, not a
// browser or a connector, and not into a file that one of them could send.
const strings = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
if (strings(toolInput).some((s) => /owner-accepts-findings[^\n]{0,40}?(?:\b(?=[a-f]*\d)[0-9a-f]{7,40}\b|\$)/i.test(s))) {
  deny("This accepts the AI review's findings in the name of the owner.", 'Say which finding you think is wrong, and why. The owner decides, and writes it on GitHub themselves.');
}
if (typeof toolInput.command !== 'string' && !file) emit();
// Without git nothing here can be checked (zones, tracked files, branches): never a silent pass.
if (spawnSync('git', ['--version']).status !== 0) {
  careful('git cannot run here, so the guard cannot check this request against the repository and zones.yaml.', 'Install git or fix PATH, then try again.');
  emit();
}

const startDir = input.cwd || process.cwd();
const project = checkoutOf(process.env.CLAUDE_PROJECT_DIR || startDir);   // the repository this session belongs to
const sameRepo = (c) => Boolean(c && project && c.common === project.common);

// A path as it will be on disk, with symlinked parents resolved (/tmp and /private/tmp on macOS).
function onDisk(p) {
  let d = resolve(p);
  const rest = [];
  while (!existsSync(d)) { rest.unshift(basename(d)); const up = dirname(d); if (up === d) break; d = up; }
  return join(real(d), ...rest);
}
// What the guard runs on: the running copy, the main checkout's (the next session's), and the settings of the session's
// folder and of the person. The copy in another workspace is for its pull request to show.
let guarded;
function guardFiles() {
  if (guarded) return guarded;
  const here = checkoutOf(startDir);
  const kits = [join(dirname(fileURLToPath(import.meta.url)), '..', '..'), project?.main].filter(Boolean);
  const settings = [...kits, ...(here ? (sameRepo(here) ? [here.top] : []) : [startDir])].map((d) => join(d, '.claude')).concat(CONFIG_DIR);
  guarded = [
    ...settings.flatMap((d) => [join(d, 'settings.json'), join(d, 'settings.local.json')]),
    ...kits.flatMap((d) => [join(d, '.claude/hooks'), join(d, 'tools/kit/lib.mjs'), join(d, 'tools/kit/node_modules')]),
  ].map(onDisk);
  return guarded;
}
// Also true for a folder that holds one of them: moving or replacing the folder takes them along.
const runsTheGuard = (p) => guardFiles().some((f) => p === f || p.startsWith(f + sep) || f.startsWith(p + sep));
const OWN = 'The guard runs on it.';
// Quiet is for what a pull request shows: files of this repository that git does not ignore.
const shown = (top, p) => quiet && spawnSync('git', ['check-ignore', '-q', '--', p], { cwd: top }).status === 1;
const zoneCache = new Map();
function zonesAt(top) {
  if (zoneCache.has(top)) return zoneCache.get(top);
  const f = join(top, 'zones.yaml');
  let z = null;
  if (existsSync(f)) {
    try { z = readYaml(f, top, project?.main); } catch (e) {
      if (e.code === 'KIT_NOT_INSTALLED') careful('The kit is not installed, so zones.yaml cannot be checked.', `Run in the main checkout: ${INSTALL_HINT}`);
      else careful(`zones.yaml could not be read (${e.message}).`, 'Fix the YAML syntax in zones.yaml.');
    }
  }
  zoneCache.set(top, z);
  return z;
}
function redRuleFor(absPath) {
  const p = onDisk(absPath);
  const c = checkoutOf(dirname(p));
  if (!sameRepo(c)) return null;
  const rel = relative(c.top, p).split(sep).join('/');
  if (!rel || rel.startsWith('..')) return null;
  const z = zonesAt(c.top);
  const hit = z ? zoneOf(z, rel) : null;
  return hit?.color === 'red' ? { top: c.top, rel, rule: hit.rule } : null;
}
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- shell commands
const GIT = String.raw`\bgit(?:\s+(?:-C|-c)\s+\S+|\s+--(?:git-dir|work-tree|namespace)(?:=|\s+)\S+|\s+--no-pager|\s+--no-optional-locks)*\s+`;
const GH = String.raw`\bgh(?:\s+(?:-R|--repo)(?:=|\s+)\S+)?\s+`;
const re = (s, f = '') => new RegExp(s, f);

// Denied for everyone: cannot be undone, or only a person should do it.
const DENY = [
  [/\brm\s+(?:-\S+\s+)*-[a-zA-Z]*[rR][a-zA-Z]*\s+(?:-\S+\s+)*(["']?)(?:\/\*?|~\/?\*?|\$HOME\/?\*?|\$\{HOME\}\/?\*?|\*|\.\.?\/?\*?)\1(?=\s|$|[;&|)])/,
    'This deletes everything under a wide path.', 'Name each thing to delete.'],
  [/\bdd\s+[^|;&]*\bof=\/dev\/|\bmkfs(\.\w+)?\s|\bdiskutil\s+(erase\w*|zeroDisk|secureErase|partitionDisk)\b/,
    'This erases a disk.', 'A person does this by hand.'],
  [re(GIT + String.raw`push\b[^;&|]*(--force\b|--force-with-lease\b|--force-if-includes\b|--mirror\b|--delete\b|--prune\b|\s-[a-zA-Z]*[fd][a-zA-Z]*\b|\s\+\S|\s:\S)`),
    'This push overwrites or deletes history on the remote.', 'Fix forward with a new commit and a normal push.'],
  [re(GIT + String.raw`push\b[^;&|]*\s(?:\S*:)?(?:refs\/heads\/)?(?:main|master)(?=\s|$|[;&|)])`),
    'This pushes straight to main.', 'Finish on a work branch; a person types /ship to open the pull request.'],
  [re(GIT + String.raw`(?:filter-branch|filter-repo)\b|\bbfg\b|` + GIT + String.raw`reflog\s+expire\b[^;&|]*--expire=(?:now|all)|` + GIT + String.raw`gc\b[^;&|]*--prune=now`),
    'This rewrites or erases history.', 'A person does this by hand.'],
  [re(GIT + String.raw`worktree\s+(?:add|remove|prune|move)\b`),
    'This creates or removes a worktree directly, skipping the disk and budget checks.',
    'In a session use the worktree tool (EnterWorktree); the WorktreeCreate hook runs ws.mjs. In a terminal: `claude -w <name>` or `node tools/kit/ws.mjs new <name>`.'],
  [re(GH + String.raw`pr\s+(?:merge|create)\b|` + GH + String.raw`pr\s+review\b[^;&|]*(?:--approve|\s-a\b)|` + GH + String.raw`api\b[^;&|]*(?:\/merge\b|mergePullRequest|enablePullRequestAutoMerge|addPullRequestReview|submitPullRequestReview)`),
    'This opens, merges or approves a pull request.', 'A person types /ship to open it; a person merges or approves on GitHub.'],
  [re(GH + String.raw`(?:repo\s+(?:delete|edit|archive|rename|transfer)|release\s+(?:delete|create|upload|edit)|secret\s+(?:set|delete|remove)|variable\s+(?:set|delete)|workflow\s+(?:disable|enable)|label\s+delete)\b|` +
      GH + String.raw`api\b[^;&|]*\/(?:actions\/(?:secrets|variables|permissions)|environments|rulesets|protection|collaborators|invitations|keys|hooks)\b`),
    'This changes repository settings, secrets or releases.', 'A person does it in the GitHub settings (see docs/github-setup.md).'],
  [re(GH + String.raw`auth\s+(?:login|logout|switch|refresh|token|setup-git)\b|` + GH + String.raw`auth\s+status\b[^;&|]*(?:\s-t\b|--show-token)|\b(?:GH_CONFIG_DIR|GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN)=`),
    "This changes or shows this machine's GitHub sign-in.", 'A person signs in (docs/github-setup.md).'],
  [/--dangerously-skip-permissions|--allow-dangerously-skip-permissions|--permission-mode[=\s]+["']?bypassPermissions|"defaultMode"\s*:\s*"bypassPermissions"/,
    'This turns permission checks off.', 'Run it in a normal permission mode.'],
  [/\bKIT_(?:BYPASS=["']?(?:ask|quiet)|ROLE=["']?owner)\b/, 'This chooses bypass permissions mode for a person.', 'They add the line to their own Claude Code settings themselves (docs/how-it-works.md).'],
  [/\b(?:terraform|tofu|terragrunt)\s+(?:apply|destroy|import|taint|untaint|state\s+(?:rm|mv|push|replace-provider))\b|\bpulumi\s+(?:up|destroy|stack\s+rm)\b|\bcdk\s+(?:deploy|destroy)\b|\bsst\s+(?:deploy|remove)\b|\b(?:serverless|sls)\s+(?:deploy|remove)\b/,
    'This changes infrastructure directly.', 'Change the infrastructure code only; the pipeline on main applies it.'],
  [/\baws\s+cloudformation\s+(?:deploy|create-stack|update-stack|delete-stack|execute-change-set)\b|\baws\s+[\w-]+\s+(?:delete|terminate|remove|detach|deregister|revoke|disable|put-bucket-policy|update-function-code|modify)[\w-]*|\baws\s+s3\s+(?:rm|rb|mv)\b|\baws\s+s3\s+sync\b[^;&|]*--delete/,
    'This changes or deletes cloud resources.', 'Use an action from ops/actions.yaml (the /ops skill).'],
  [/\b(?:gcloud|az|doctl)\s[^;&|]*\b(?:delete|destroy|purge)\b|\b(?:fly|flyctl)\s+(?:deploy|destroy|apps\s+destroy|volumes\s+destroy|secrets\s+(?:set|unset|import))\b|\bheroku\s+(?:apps:destroy|pg:reset|config:(?:set|unset))\b|\brailway\s+(?:up|down|delete|redeploy)\b|\bfirebase\s+(?:deploy|hosting:disable|firestore:delete|database:remove)\b/,
    'This deploys to or deletes production resources.', 'Production deploys come from merging to main; other changes go through /ops.'],
  [/\bwrangler\s+(?:deploy|publish|delete|rollback|versions\s+deploy|secret\s+(?:put|delete|bulk))\b|\bwrangler\s+pages\s+(?:deploy|publish|project\s+delete|deployment\s+delete|secret\s+(?:put|delete|bulk))\b|\bwrangler\s+d1\s+(?:execute|migrations\s+apply)\b[^;&|]*--remote|\bwrangler\s+(?:kv|r2)\b[^;&|]*\bdelete\b|\bneonctl\s[^;&|]*\b(?:delete|reset)\b/,
    'This deploys to or deletes production resources.', 'Production deploys come from merging to main; other changes go through /ops.'],
  [/\bvercel\s+(?:rm|remove|promote|rollback|redeploy)\b|\bvercel\s+(?:env|domains|dns|certs|project|projects|alias|teams|blob|integration)\s+(?:rm|remove|add|set|pull)\b|\bvercel\b[^;&|]*\s--prod(?:uction)?\b/,
    "This changes production or its secrets on Vercel.", 'Production deploys come from merging to main. Rollback is a person in the Vercel dashboard or the /ops skill.'],
  [/\bnetlify\s+(?:sites:delete|env:(?:unset|set|import|get|list)|link|unlink|api)\b|\bnetlify\s+deploy\b[^;&|]*--prod\b/,
    "This changes production or its secrets on Netlify.", 'Production deploys come from merging to main.'],
  [/\bsupabase\s+(?:db\s+push|functions\s+deploy|secrets\s+(?:set|unset)|projects\s+delete|branches\s+delete|link)\b|\bsupabase\s+db\s+reset\b[^;&|]*--linked/,
    'This changes the hosted Supabase project.', 'Migrations reach production through the pipeline on main.'],
  [/\b(?:kubectl|helm)\s+(?:delete|drain|uninstall|rollback|scale|apply|upgrade|install|patch|replace|edit|cordon|taint)\b/,
    'This changes a cluster directly.', 'Use the deploy pipeline.'],
  [/\bprisma\s+migrate\s+reset\b|\bprisma\s+db\s+push\b[^;&|]*--(?:force-reset|accept-data-loss)|\b(?:rails|rake)\s+db:(?:drop|reset|purge|schema:load)\b|\bmanage\.py\s+flush\b|(?:^|[\s;&|(])dropdb\s|\bredis-cli\b[^;&|]*\bflush(?:all|db)\b|\balembic\s+downgrade\s+(?:base|-\d)|\bdrizzle-kit\s+drop\b|\btypeorm\s+schema:drop\b|\bsequelize\s+db:drop\b|\bknex\s+migrate:rollback\b[^;&|]*--all/i,
    'This empties or rolls back a database.', 'Test on a preview database branch; production goes through /request.'],
  // A shell or an interpreter that reads its program from a download: piped in, or as $(...) / <(...).
  [/\b(?:curl|wget)\b[^|;&]*\|\s*(?:sudo\s+(?:-\S+\s+)*)?(?:(?:ba|z|da|k)?sh\b|(?:python[\d.]*|node|ruby|perl|php|bun|deno)(?:\s+-)?\s*(?=$|[;&|)]))|\b(?:(?:ba|z|da|k)?sh|source|\.)\s+(?:-\S+\s+)*<\(\s*(?:curl|wget)\b|\b(?:ba|z|da|k)?sh\s+(?:-\S+\s+)*-c\s+["']?\$\(\s*(?:curl|wget)\b/,
    'This runs a downloaded script without looking at it.', 'Download it to a file and read it first.'],
  [/\$\{IFS\}|\$IFS\b|\bbase64\s+(?:-d|--decode|-D)\b[^|]*\|\s*(?:ba|z|da)?sh\b|\beval\s+["']?\$\(|\bxxd\s+-r\b[^|]*\|\s*(?:ba|z)?sh\b/,
    'This command hides what it runs.', 'Write the command out plainly.'],
  [/\b(?:npm|pnpm|yarn|bun)\s+publish\b|\bdocker\s+push\b|\bdocker\s+buildx\s+build\b[^;&|]*--push\b|\bcargo\s+publish\b|\btwine\s+upload\b|\bgem\s+push\b|\bpoetry\s+publish\b|\buv\s+publish\b/,
    'This publishes a package or an image.', 'The release pipeline publishes.'],
  [/(?:^|[;&|(]\s*)(?:env|printenv|set|export(?:\s+-p)?|declare\s+-[a-zA-Z]*[px][a-zA-Z]*|typeset\s+-[a-zA-Z]*p[a-zA-Z]*|compgen\s+-v)\s*(?:$|[;&|)])|\/proc\/[\w$]+\/environ|\bgit\s+config\s+(?:--list|-l)\b|\bdocker\s+inspect\b[^;&|]*\bEnv\b|\bnode\s+-(?:e|p)\s+["'][^"']*process\.env(?![.[])|\bpython3?\s+-c\s+["'][^"']*os\.environ(?![.[])/,
    'This prints the whole environment or config, which carries tokens.', 'Check one value by name, e.g. [ -n "${NAME:-}" ] && echo set'],
];

// PowerShell (native Windows and PreSkillShellCommand).
const PS_DENY = [
  [/\b(?:Format-Volume|Clear-Disk|Remove-Partition|Initialize-Disk)\b/i, 'This erases a disk.', 'A person does this by hand.'],
  [/\b(?:Invoke-WebRequest|iwr|Invoke-RestMethod|irm|curl|wget)\b[^;|]*\|\s*(?:Invoke-Expression|iex)\b|\b(?:Invoke-Expression|iex)\b[^;|]*\b(?:Invoke-WebRequest|iwr|Invoke-RestMethod|irm|DownloadString)\b/i,
    'This runs a downloaded script without looking at it.', 'Download it to a file and read it first.'],
  [/\b(?:Get-ChildItem|gci|dir|ls|Get-Item)\s+(?:-Path\s+)?Env:(?:\s|$|[;|])|\[Environment\]::GetEnvironmentVariables\(/i,
    'This prints the whole environment, which carries tokens.', 'Check one value by name.'],
  [/\b(?:pwsh|powershell)(?:\.exe)?\b[^;|]*\s-(?:EncodedCommand|enc|ec|e)\s/i, 'This command hides what it runs.', 'Write the command out plainly.'],
  [/\b(?:Get-Content|gc|cat|type|Select-String|sls|Copy-Item|copy|cpi|Import-Csv)\b[^;|]*?(?:^|[\s'"=\\/])\.env(?:rc|\.(?!example\b|sample\b|template\b)[\w.-]+)?(?=$|[\s'";|)])/i,
    'This reads or copies a secret file with the shell.', 'The app reads secrets from its secret store; agents only handle their names.'],
];
const PS_CAREFUL = [
  [/\b(?:Remove-Item|ri|rmdir|rd|del|erase)\b[^;|]*\s-(?:Recurse|r)\b/i, 'This deletes a folder and everything in it.', 'Check what it deletes and remove things one by one.'],
];

// Careful: the owner is asked, a builder is denied.
const CAREFUL = [
  [re(GIT + String.raw`(?:reset\s+--hard|clean\b[^;&|]*?\s(?:-[a-zA-Z]*f[a-zA-Z]*|--force)(?=\s|$|[;&|])|checkout\b[^;&|]*?(?:\s-f\b|\s--force\b|\s--(?=\s|$)|\s\.(?=\s*$|\s*[;&|]))|switch\b[^;&|]*(?:\s-f\b|--discard-changes|--force)|stash\s+(?:drop|clear)|branch\s+(?:-D\b|-d\s+-f\b|--delete\s+--force\b)|update-ref\s+-d\b)`),
    'This git command can throw away work that is not saved anywhere.', 'Check that nothing is lost; commit first if needed.'],
  [/\bdocker\s+(?:rm\s+-f|system\s+prune|volume\s+(?:rm|prune)|image\s+prune\s+-a|compose\s+down\b[^;&|]*(?:\s-v\b|--volumes))/,
    'This deletes containers or volumes (local database data).', '`node tools/kit/ws.mjs finish` removes a workspace and its data.'],
  [/\b(?:shred|unlink)\s|\brsync\b[^;&|]*--delete\b|\bfind\b[^;&|]*\s(?:-delete|-exec\s+rm)\b|\bxargs\s+(?:-\S+\s+)*rm\b/,
    'This deletes files chosen while it runs.', 'List what it would delete first, then delete those.'],
  [/\bps\s+(?:aux|-ef|[^;&|]*-o\s*(?:args|command|cmd))/,
    'This lists every process with its full command line, which can carry tokens.', 'Look for one process by name: pgrep -l <name>'],
  [/\bsudo\s/, 'This runs as the administrator of this machine.', 'A person runs administrator commands.'],
  [/\bcrontab\s+(?!-l\b)|\blaunchctl\s+(?:load|bootstrap|enable|kickstart)\b|\bsystemctl\s+(?:--user\s+)?(?:enable|disable|start|stop|restart|mask)\b/,
    "This changes this machine's background services.", 'A person sets up machine services (machine/ in this repository).'],
  [re(GIT + String.raw`config\s+(?:--global|--system)\s+(?!--get\b|-l\b|--list\b)`),
    "This changes git settings for the whole machine.", 'Change the setting for this repository only, or ask a person.'],
  [/\bsupabase\s+db\s+reset\b/, 'This empties the local Supabase database.', 'Check that the local data can be lost.'],
];

const DB_CLIENT = /\b(?:psql|mysql|mariadb|sqlite3|duckdb|sqlcmd|clickhouse(?:-client)?|cockroach|turso|mongosh|prisma\s+db\s+execute|wrangler\s+d1|supabase\s+db|pscale)\b/;
const SQL_DESTRUCTIVE = new RegExp([
  String.raw`\bdrop\s+(?:table|database|schema|index|view|column|materialized\s+view|type|sequence|function|trigger|collection)\b`,
  String.raw`\btruncate\s+(?:table\s+)?[\w."\x60]+`, String.raw`\balter\s+table\b[^;]*\bdrop\b`,
  String.raw`\bdelete\s+from\s+[\w."\x60]+\s*(?:;|$|"|'|\))`, String.raw`\bupdate\s+[\w."\x60]+\s+set\b(?![^;]*\bwhere\b)`,
  String.raw`\bdropDatabase\(\)|\.drop\(\s*\)|\.deleteMany\(\s*(?:\{\s*\})?\s*\)|\.remove\(\s*\{\s*\}\s*\)`,
].join('|'), 'i');

const REBUILD = new Set(['node_modules', '.next', '.nuxt', '.turbo', '.svelte-kit', '.vite', '.parcel-cache', 'dist', 'build', 'out',
  'coverage', 'playwright-report', 'test-results', '.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', 'target', '.gradle']);
const SCRATCH = [tmpdir(), '/tmp', '/var/tmp', '/private/tmp', resolve(HOME, '.cache')].map(real);

// Splits a command into simple commands at ; && || | and newlines outside quotes, with the directory each one runs in
// (following `cd`).
function simpleCommands(cmd) {
  const parts = [];
  let cur = '', q = null;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) { cur += c; if (c === q) q = null; else if (c === '\\' && q === '"') cur += cmd[++i] ?? ''; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '\\') { cur += c + (cmd[++i] ?? ''); continue; }
    if (c === '\n' || c === ';' || c === '|' || (c === '&' && cmd[i + 1] === '&')) {
      parts.push(cur); cur = '';
      if ((c === '|' && cmd[i + 1] === '|') || c === '&') i++;
      continue;
    }
    cur += c;
  }
  parts.push(cur);
  const out = [];
  let dir = startDir;
  for (const part of parts) {
    const toks = tokenize(part);
    if (toks[0] === 'cd' && toks[1]) { dir = absIn(dir, toks[1]); continue; }
    if (toks.length) out.push({ toks, dir, text: part });
  }
  return out;
}
// Words as the shell sees them: "$HOME"/x is one word, and so is --flag="a b". A redirection starts a word, however close it
// stands to the one before ('{}'>file), and "&" and ")" end one.
const QUOTED = String.raw`"(?:[^"\\]|\\[^])*"|'[^']*'|\\[^]`;
const PIECE = String.raw`(?:${QUOTED}|\$\((?:[^()"'\\]|${QUOTED})*\)|[^\s<>&)])`;
const WORD = re(String.raw`(?:\d|&)?[<>]+&?${PIECE}*|${PIECE}+`, 'g');
function tokenize(s) {
  return (s.match(WORD) ?? []).map((w) => w.replace(/"((?:[^"\\]|\\[^])*)"|'([^']*)'|\\[^]/g, (all, a, b) => a ?? b ?? all));
}
// The bodies of $(...), <(...), >(...) and `...`: they run as commands of their own.
function substitutions(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    if ('$<>'.includes(s[i]) && s[i + 1] === '(' && s[i + 2] !== '(') {
      let depth = 0, j = i + 1;
      for (; j < s.length; j++) { if (s[j] === '(') depth++; else if (s[j] === ')' && --depth === 0) break; }
      const inner = s.slice(i + 2, j);
      out.push(inner, ...substitutions(inner));
      i = j;
    } else if (s[i] === '`') {
      const j = s.indexOf('`', i + 1);
      if (j < 0) break;
      out.push(s.slice(i + 1, j));
      i = j;
    }
  }
  return out;
}
// A path as the shell will see it, as far as the guard knows the variables.
const absIn = (dir, t) => resolve(dir, t.replace(/^~(?=$|\/)/, HOME).replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a, b) =>
  ({ HOME, PWD: dir, TMPDIR: tmpdir(), CLAUDE_CONFIG_DIR: CONFIG_DIR, CLAUDE_PROJECT_DIR: process.env.CLAUDE_PROJECT_DIR })[a ?? b] ?? all));
// The words of the command itself: leading VAR=value assignments and wrappers such as sudo or env are skipped.
const WRAPPERS = new Set(['sudo', 'doas', 'command', 'exec', 'nohup', 'time', 'nice', 'env', 'builtin']);
// Redirections and their files are not words of the command.
function words(toks) {
  const w = [];
  for (let i = 0; i < toks.length; i++) {
    if (/^(?:\d|&)?>>?$|^\d*<$/.test(toks[i])) { i++; continue; }
    if (/^(?:\d|&)?>>?|^\d*<(?!<|\()/.test(toks[i])) continue;
    w.push(toks[i]);
  }
  let i = 0;
  while (i < w.length && (/^[A-Za-z_]\w*=/.test(w[i]) || WRAPPERS.has(basename(w[i])) || (i > 0 && w[i].startsWith('-') && WRAPPERS.has(basename(w[i - 1]))))) i++;
  return w.slice(i);
}
// git's subcommand and its arguments, past global options such as -C <dir>.
function gitCall(w) {
  if (basename(w[0] ?? '') !== 'git') return null;
  let i = 1;
  while (i < w.length && w[i].startsWith('-')) i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(w[i]) ? 2 : 1;
  return { sub: w[i], args: w.slice(i + 1) };
}

const isFolder = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
// Files a simple command writes, moves or deletes (best effort).
function writeTargets({ toks, dir }) {
  const targets = [];
  for (let i = 0; i < toks.length; i++) {
    const m = toks[i].match(/^(?:\d|&)?>>?(.*)$/);
    if (m) { const t = m[1] || toks[i + 1]; if (t && !t.startsWith('&') && t !== '/dev/null') targets.push(t); }
  }
  const w = words(toks);
  const cmd0 = basename(w[0] ?? '');
  const args = w.slice(1).filter((t) => !t.startsWith('-'));
  if (['tee', 'touch', 'truncate', 'rm', 'rmdir', 'unlink', 'shred'].includes(cmd0)) targets.push(...args);
  else if (['cp', 'mv', 'install', 'ln', 'rsync'].includes(cmd0) && args.length) {
    // Into a folder, each file keeps its name. "folder/" stands for what is in it (rsync, and cp on a Mac), and a pattern for
    // any name. mv takes its sources away too.
    const to = args[args.length - 1];
    const into = to.endsWith('/') || isFolder(absIn(dir, to));
    for (const from of args.slice(0, -1)) {
      targets.push(into && !(cmd0 === 'rsync' && from.endsWith('/')) ? `${to}/${basename(from)}` : to);
      if (into && from.endsWith('/')) targets.push(to);
      if (into && /[*?[{]/.test(from)) targets.push(...guardFiles().filter((f) => dirname(f) === onDisk(absIn(dir, to))));
    }
    if (cmd0 === 'mv') targets.push(...args.slice(0, -1));
  }
  else if (cmd0 === 'sed' && w.some((t) => /^-[a-zA-Z]*i|^--in-place/.test(t))) targets.push(...args.slice(1));
  else if (cmd0 === 'perl' && w.some((t) => /^-[a-zA-Z]*i/.test(t))) targets.push(...args);
  else if (cmd0 === 'git' && ['rm', 'mv'].includes(args[0])) targets.push(...args.slice(1));
  else if (cmd0 === 'dd') for (const t of w) if (t.startsWith('of=')) targets.push(t.slice(3));
  return targets;
}

// rm: rebuildable folders and files, files git can bring back unchanged, and scratch folders outside the repository pass.
// Anything else (untracked or ignored files, uncommitted changes, folders elsewhere) is careful: it may be paid-for output.
const REBUILD_FILE = /\.(?:log|tmp|pyc|tsbuildinfo)$|^(?:\.DS_Store|Thumbs\.db)$/;
const WIDE = /^(?:\/|\/\*|~|~\/|~\/\*|\$HOME|\$\{HOME\}|\$HOME\/\*?|\$\{HOME\}\/\*?|\*|\.|\.\/|\.\/\*|\.\.|\.\.\/|\.\.\/\*)$/;
// Nothing but variables, and then "/" or "*": with an empty DIR, $DIR/* is /*.
const WIDE_IF_EMPTY = /^(?=.*[/*]$)(?:(?:\$\w+|\$\{\w+\}|\$\([^()]*\)|`[^`]*`)\/?)+\*?$/;
function checkDelete({ toks, dir }) {
  const w = words(toks);
  if (basename(w[0] ?? '') !== 'rm') return;
  const args = w.slice(1);
  const recursive = args.some((f) => /^-[a-zA-Z]*[rR]/.test(f) || f === '--recursive');
  const end = args.indexOf('--');
  const targets = args.filter((t, i) => (end >= 0 && i > end) || (!t.startsWith('-') && (end < 0 || i < end)));
  for (const t of targets) {
    if (recursive && WIDE.test(t)) { deny('This deletes everything under a wide path.', 'Name each thing to delete.'); continue; }
    if (recursive && WIDE_IF_EMPTY.test(t)) { deny(`If the variable is empty, this deletes far too much: ${t}`, 'Write the path, or "${NAME:?}", which stops the command when NAME is empty.'); continue; }
    if (t.includes('..') || /[$`*?[]/.test(t)) { careful(`The target of this delete is only known when it runs: ${t}`, 'Write the actual path.'); continue; }
    const abs = onDisk(absIn(dir, t));
    if (abs.split(sep).some((seg) => REBUILD.has(seg)) || REBUILD_FILE.test(basename(abs))) continue;
    const c = checkoutOf(abs);   // a folder is its own nearest directory, so a checkout's root counts as inside it
    if (sameRepo(c)) {
      const rel = relative(c.top, abs).split(sep).join('/');
      const inRepo = rel && !rel.startsWith('..');
      const tracked = inRepo ? git(c.top, ['ls-files', '--', rel]) : '';
      // Untracked and ignored files under the target, leaving out rebuildable ones, and uncommitted changes to tracked ones.
      const loose = inRepo ? (git(c.top, ['ls-files', '--others', '--directory', '--', rel]) ?? 'unknown')
        .split('\n').filter((p) => p && !p.split('/').some((seg) => REBUILD.has(seg)) && !REBUILD_FILE.test(basename(p))) : [];
      const changed = inRepo && tracked ? (git(c.top, ['diff', '--name-only', 'HEAD', '--', rel]) ?? 'unknown').split('\n').filter(Boolean) : [];
      if (tracked && !loose.length && !changed.length) continue;
      if (changed.length && !loose.length) careful(`This deletes changes that are not committed: ${changed.slice(0, 5).join(', ')}`, 'Commit them first, or check that they can be lost.');
      else careful(`This deletes files that git cannot bring back: ${loose.length ? loose.slice(0, 5).join(', ') : rel || abs}`,
        'They may be paid-for outputs. Move them to ~/Outputs, or ask a person.');
      continue;
    }
    if (SCRATCH.some((x) => abs === x || abs.startsWith(x + sep))) continue;
    careful(`This deletes ${recursive ? 'a folder' : 'a file'} outside the repository: ${abs}`, '`node tools/kit/ws.mjs finish` removes workspaces; the disk cleaner (machine/kit-clean.mjs) removes caches.');
  }
}

// git push, judged on its unquoted words: force, delete, and pushes to main.
const PUSH_FORCE = /^(?:--force|--force-with-lease(?:=.*)?|--force-if-includes|--mirror|--delete|--prune|-[a-zA-Z]*[fd][a-zA-Z]*)$/;
function checkGit({ toks, dir }) {
  const g = gitCall(words(toks));
  if (!g) return;
  const opts = g.args.filter((a) => a.startsWith('-'));
  const pos = g.args.filter((a) => !a.startsWith('-'));
  if (g.sub === 'push') {
    const c = checkoutOf(dir);
    const def = c ? (git(c.top, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']) ?? '').replace(/^origin\//, '') : '';
    const mains = new Set(['main', 'master', def].filter(Boolean));
    const refspecs = pos.slice(1);
    if (opts.some((o) => PUSH_FORCE.test(o)) || refspecs.some((r) => r.startsWith('+') || r.startsWith(':'))) {
      deny('This push overwrites or deletes history on the remote.', 'Fix forward with a new commit and a normal push.');
    }
    if (refspecs.some((r) => mains.has(r.split(':').pop().replace(/^\+/, '').replace(/^refs\/heads\//, '')))) {
      deny('This pushes straight to main.', 'Finish on a work branch; a person types /ship to open the pull request.');
    }
    // `git push` with no branch named (or HEAD) pushes the current branch, which may be main.
    if (refspecs.every((r) => r === 'HEAD' || r === '@')) {
      const branch = c ? git(c.top, ['rev-parse', '--abbrev-ref', 'HEAD']) : null;
      if (branch && mains.has(branch)) deny(`This pushes the current branch, ${branch}, straight to the remote.`, 'Work on a branch; a person types /ship to open the pull request.');
    }
  }
  // `git checkout <commit> <paths>` overwrites those files without a word, like `git checkout -- <paths>`.
  if (g.sub === 'checkout') {
    const valued = new Set(['-b', '-B', '--orphan', '--conflict', '-t', '--track']);
    const names = g.args.filter((a, i) => !a.startsWith('-') && !valued.has(g.args[i - 1]));
    if (names.length >= 2 || names[0] === '.') careful('This git command overwrites files with another version and throws away their changes.', 'Check that nothing is lost; commit first if needed.');
  }
}

// Reading or copying a secret file. Judged on the words of each command, so `grep -rn "process.env" src/` and
// `cp .env.example .env` pass while `diff .env.example .env` or `export $(cat .env | xargs)` do not.
const SECRET_DIR = /(?:^|\/)(?:\.aws|\.ssh|\.gnupg)\/|(?:^|\/)\.kube\/config$|(?:^|\/)\.docker\/config\.json$|(?:^|\/)\.config\/gh[\w-]*\/hosts\.yml$|(?:^|\/)\.kit\/notify\.env$/;
function isSecret(t) {
  const p = t.replace(/^~(?=\/)/, HOME);
  const base = p.split('/').pop();
  if (/^\.env/.test(base)) return !/^\.env\.(?:example|sample|template|defaults?|dist)$/.test(base);
  return /^(?:\.dev\.vars|\.netrc|\.git-credentials|\.pypirc|\.pgpass|id_(?:rsa|ed25519|ecdsa|dsa))$|\.(?:pem|p12|pfx|key)$/.test(base) || SECRET_DIR.test(p);
}
const READERS = new Set(['cat', 'less', 'more', 'head', 'tail', 'bat', 'batcat', 'nl', 'tac', 'rev', 'diff', 'cmp', 'sdiff', 'comm', 'cut', 'sort',
  'uniq', 'tr', 'paste', 'fold', 'strings', 'od', 'xxd', 'hexdump', 'base64', 'base32', 'openssl', 'gpg', 'jq', 'yq', 'source', '.',
  'grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'sed', 'awk', 'gawk', 'mawk', 'perl', 'python', 'python3', 'node', 'ruby', 'php', 'bun', 'deno',
  'cp', 'mv', 'scp', 'rsync', 'install', 'tar', 'zip', '7z', 'gzip', 'bzip2', 'xz', 'zstd', 'curl', 'wget', 'http', 'nc', 'ncat', 'socat',
  'xclip', 'pbcopy', 'code', 'vi', 'vim', 'nvim', 'nano', 'emacs', 'open']);
const PATTERN_FIRST = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'sed', 'awk', 'gawk', 'mawk']);
const RUNTIMES = new Set(['perl', 'python', 'python3', 'node', 'ruby', 'php', 'bun', 'deno']);
function checkSecretRead({ toks }) {
  const reads = [];
  toks.forEach((t, i) => {   // input redirects: `< .env`
    const m = t.match(/^\d*<(?!<|\()(.*)$/);
    if (m) reads.push(m[1] || toks[i + 1] || '');
  });
  const w = words(toks);
  const cmd0 = basename(w[0] ?? '');
  if (READERS.has(cmd0)) {
    const args = w.slice(1);
    let pos = args.filter((a, i) => !a.startsWith('-') && !(RUNTIMES.has(cmd0) && args[i - 1]?.startsWith('-') && !args[i - 1].includes('=')));
    if (PATTERN_FIRST.has(cmd0) && !args.some((a) => /^(?:-[a-zA-Z]*[ef]$|--regexp|--file|--expression)/.test(a))) pos = pos.slice(1);
    if (['cp', 'mv', 'scp', 'rsync', 'install'].includes(cmd0)) pos = pos.slice(0, -1);   // the destination is written, not read
    reads.push(...pos, ...args.filter((a) => a.includes('@')).map((a) => a.slice(a.indexOf('@') + 1)));   // curl -F f=@.env, --data @.env
  }
  if (reads.some(isSecret)) deny('This reads or copies a secret file with the shell.', 'The app reads secrets from its secret store; agents only handle their names.');
}

// Adds a dependency: supply chain, so the owner confirms the name. "manifest": the pull request will show it.
const VALUE_FLAGS = new Set(['--prefix', '-C', '--dir', '--filter', '-F', '-w', '--workspace', '--cwd', '--registry', '--project', '-r', '--requirement', '--index-url', '--extra-index-url']);
function addsDependency({ toks, dir }) {
  const [pm, sub, ...rest] = words(toks).map((t) => t.trim());
  const ADD = { npm: ['install', 'i', 'add'], pnpm: ['add', 'install', 'i'], yarn: ['add'], bun: ['add', 'install', 'i'],
    pip: ['install'], pip3: ['install'], uv: ['add'], poetry: ['add'], cargo: ['add', 'install'], go: ['get', 'install'], gem: ['install'], brew: ['install'] };
  let args = rest;
  if (pm === 'uv' && sub === 'pip' && rest[0] === 'install') args = rest.slice(1);
  else if (!ADD[basename(pm ?? '')]?.includes(sub)) return null;
  const names = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (VALUE_FLAGS.has(a)) { i++; continue; }
    if (a.startsWith('-')) continue;
    names.push(a);
  }
  if (!names.length) return null;
  const local = ['npm', 'pnpm', 'yarn', 'bun'].includes(basename(pm)) ? !args.some((a) => /^(?:-g|--global|--location\b.*|--no-save)$/.test(a)) : ['add', 'get'].includes(sub);
  const elsewhere = args.map((a, i) => (/^(?:--prefix|-C|--dir|--cwd|--project)$/.test(a) ? args[i + 1] : a.match(/^--(?:prefix|dir|cwd|project)=(.*)/)?.[1])).find(Boolean);
  return { names, manifest: local && sameRepo(checkoutOf(elsewhere ? absIn(dir, elsewhere) : dir)) };
}

if (typeof toolInput.command === 'string') {
  const raw = toolInput.command;
  const powershell = input.tool_name === 'PowerShell';
  // Heredoc bodies are data (file contents, messages), unless a shell reads them: then they are commands too.
  // The rest of a heredoc's first line (such as "> file" or "| bash") stays: it is part of the command.
  const shellBodies = [];
  const SHELL = /(?:^|[\s;&|(/])(?:ba|z|da|k)?sh(?=\s|$)|(?:^|[\s;&|(])ssh\s/;
  const cmd = raw
    .replace(/(<<-?\s*(['"]?)(\w+)\2)([^\n]*)\n((?:[\s\S]*?\n)?)[ \t]*\3(?=\s|$|[);&|])/g, (all, open, q, tag, rest, body, offset) => {
      const line = raw.slice(raw.lastIndexOf('\n', offset) + 1, offset);
      if (SHELL.test(line) || SHELL.test(rest)) shellBodies.push(body);
      return `${open}${rest}`;
    })
    // Words inside commit messages, PR titles and bodies are not commands.
    .replace(/(\s(?:-m|--message|--title|--body|-t|-b|--notes))(\s+|=)("(?:[^"\\]|\\.)*"|'[^']*')/g, '$1$2""');
  const full = [cmd, ...shellBodies].join('\n');

  for (const [r, why, instead] of DENY) if (r.test(full)) deny(why, instead);
  if (DB_CLIENT.test(raw) && SQL_DESTRUCTIVE.test(raw)) deny('This SQL deletes or overwrites stored data.', 'Write a migration and send it through /request; test on a preview database branch.');
  if (powershell) {
    for (const [r, why, instead] of PS_DENY) if (r.test(full)) deny(why, instead);
    for (const [r, why, instead] of PS_CAREFUL) if (r.test(full)) careful(why, instead);
  }

  for (const [r, why, instead] of CAREFUL) if (r.test(full)) careful(why, instead);
  const restore = full.match(re(GIT + String.raw`restore\b([^;&|]*)`));
  if (restore && !(/--staged\b|\s-S\b/.test(restore[1]) && !/--worktree\b|\s-W\b/.test(restore[1]))) {
    careful('This git command throws away changes that are not committed.', 'Check that nothing is lost; commit first if needed.');
  }

  for (const sc of simpleCommands([full, ...substitutions(full)].join('\n'))) {
    checkGit(sc);
    checkDelete(sc);
    checkSecretRead(sc);
    const added = addsDependency(sc);
    if (added && !(quiet && added.manifest)) careful(`This adds a dependency: ${added.names.join(', ')}. New packages are supply chain.`, 'Check the exact package name and why it is needed, and say so in the pull request.');
    for (const t of writeTargets(sc)) {
      const p = onDisk(absIn(sc.dir, t));
      const hit = redRuleFor(p);
      const silent = hit && !/[$`]/.test(p) && shown(hit.top, p);
      if ((!hit || silent) && runsTheGuard(p)) careful(`This shell command changes ${p}\n${OWN}`, 'Change the copy in a workspace, or ask a person.');
      else if (hit && !silent) careful(`This shell command changes a red-zone file: ${hit.rel}\nWhy: ${oneLine(hit.rule.why)}`, oneLine(hit.rule.instead) || 'Use /request to hand it to the owner of that area.');
    }
  }
  emit();
}

// ---------------------------------------------------------------- file edits
const abs = onDisk(isAbsolute(file) ? file : resolve(startDir, file));
if (abs.split(sep).includes('.git')) careful(`This edits git's internal files: ${abs}`, 'Use git commands instead.');
const where = checkoutOf(dirname(abs));
if (!sameRepo(where)) {
  if (builder) deny(`This file is outside the repository: ${abs}`, 'Work inside this repository.');
  else if (runsTheGuard(abs)) ask(`This edits ${abs}\n${OWN}`);
  emit();
}
const rel = relative(where.top, abs).split(sep).join('/');
const zones = zonesAt(where.top);
const z = zones ? zoneOf(zones, rel) : null;
const own = runsTheGuard(abs);
if (z?.color === 'red') {
  const msg = `This is a red-zone file: ${rel}\nWhy: ${oneLine(z.rule.why)}`;
  if (builder) deny(msg, handOver(oneLine(z.rule.instead) || 'Use /request to hand it to the owner of that area.'));
  else if (!shown(where.top, abs)) ask(`${msg}\nA pull request with this change needs the owner's approval to merge.`);
  else if (own) ask(`${msg}\n${OWN}`);
} else if (own) careful(`This edits ${rel}\n${OWN}`, 'Change the copy in a workspace, or ask a person.');
emit();
