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
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, relative, isAbsolute, dirname, basename, join, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { checkoutOf, git, readYaml, zoneOf, real, INSTALL_HINT } from '../../tools/kit/lib.mjs';
import { command, commands, dashC, nameOf, pathIn, piped, pipesOf, printed, readsCommands, savedBy, unknown, CONFIG_DIR, HOME, INTERPRETS, PATTERN_FIRST, PRINTS, SHELL, STARTUP_FILE } from './shell.mjs';

const builder = process.env.KIT_ROLE === 'builder';

const decisions = [];
function emit() {
  const level = decisions.some((d) => d.decision === 'deny') ? 'deny' : decisions.length ? 'ask' : null;
  if (level) {
    const reasons = [...new Set(decisions.filter((d) => d.decision === level).map((d) => d.reason))];
    // Short enough for the pipe to take in one piece: an answer that is cut off counts as none.
    const shown = reasons.slice(0, 8).map((r) => (r.length > 1500 ? `${r.slice(0, 1500)}...` : r));
    if (reasons.length > shown.length) shown.push(`And ${reasons.length - shown.length} more like these.`);
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: level, permissionDecisionReason: shown.join('\n\n') + (level === 'ask' ? '\nDo it anyway?' : '') },
    }));
  }
  process.exit(0);
}
const deny = (why, instead) => { decisions.push({ decision: 'deny', reason: `${why}\nInstead: ${instead}` }); };
// What the owner is asked about, a builder hands to the owner: every builder refusal says how.
const handOver = (instead) => (/\/request\b/.test(instead) ? instead : `${instead} You are a builder: hand this to the owner with /request.`);
const ask = (reason) => { decisions.push({ decision: 'ask', reason }); };
const careful = (why, instead) => (builder ? deny(why, handOver(instead)) : ask(`${why}\nInstead: ${instead}`));
// Claude Code waits 30 seconds for an answer (.claude/settings.json).
const late = () => performance.now() > 20_000 && (careful('This command does so much at once that it cannot be checked.', 'Split it into smaller steps.'), true);
// An error is never a pass: it asks the owner or denies a builder.
process.on('uncaughtException', (e) => { careful(`The guard could not check this request (${e?.message ?? e}).`, 'Split the command into simpler steps and try again.'); emit(); });

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { careful('The guard could not read its input.', 'Try again.'); emit(); }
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

const checkouts = new Map();
const checkoutAt = (dir) => { if (!checkouts.has(dir)) checkouts.set(dir, checkoutOf(dir)); return checkouts.get(dir); };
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
// folder and of the person. Another workspace's copy is not in it: it is a red file, and the pull request shows it.
let guarded;
function guardFiles() {
  if (guarded) return guarded;
  const here = checkoutOf(startDir);
  const kits = [join(dirname(fileURLToPath(import.meta.url)), '..', '..'), project?.main].filter(Boolean);
  const settings = [...kits, ...(here ? (sameRepo(here) ? [here.top] : []) : [startDir])].map((d) => join(d, '.claude')).concat(CONFIG_DIR, join(HOME, '.claude'));
  guarded = [
    ...settings.flatMap((d) => [join(d, 'settings.json'), join(d, 'settings.local.json')]),
    ...kits.flatMap((d) => [join(d, '.claude/hooks'), join(d, 'tools/kit/lib.mjs'), join(d, 'tools/kit/node_modules')]),
  ].map(onDisk);
  return guarded;
}
const PATTERN = /[*?[]/;
// Does a name fit one part of a path: *.json, [ab]?, or just the name. A leading dot has to be written out. [[:digit:]] may be
// any letter here, and a Mac may keep Korean names taken apart.
function fits(part) {
  const like = part.normalize('NFC').replace(/\[[!^]?\]?(?:\[:\w+:\]|[^\]])*\]|[\s\S]/g, (c) => (c === '*' ? '.*' : c === '?' || c.includes('[:') ? '..?' : c.length > 1 ? c.replace(/^\[!/, '[^') : c.replace(/[.+^$()|[\]\\{}]/, '\\$&')));
  let re;
  try { re = new RegExp(`^${/^[*?[]/.test(part) ? '(?!\\.)' : ''}${like}$`); } catch { return (x) => x === part; }   // app/[user-id] is a name
  return (x) => x === part || re.test(x.normalize('NFC'));
}
// Also true for a folder that holds one of them, since moving or replacing it takes them along. A pattern that is still in the
// path stands for new files, not for folders that are there.
const runsTheGuard = (p) => {
  const parts = p.split(sep).map(fits);
  return guardFiles().some((f) => { const g = f.split(sep); return (g.length <= parts.length || !PATTERN.test(basename(p))) && g.every((x, i) => !parts[i] || parts[i](x)); });
};
const isFolder = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const textOf = (p) => { try { return statSync(p).isFile() ? readFileSync(p, 'utf8') : ''; } catch { return ''; } };
const inside = (d) => { try { return readdirSync(d); } catch { return []; } };
// What ** stands for: the folder and every folder in it, but not what git or a build keeps there.
function foldersIn(d) {
  const all = [d];
  for (let k = 0; k < all.length && all.length <= 2000; k++) all.push(...inside(all[k]).filter((x) => x !== '.git' && !REBUILD.has(x)).map((x) => join(all[k], x)).filter(isFolder));
  return all;
}
// What fits a path with a pattern in it now, as the shell fills it in. null: too much to look at.
function matches(p) {
  let found = [sep];
  const parts = p.split(sep).filter(Boolean);
  for (const [k, s] of parts.entries()) {
    if (s === '**') {
      found = found.flatMap(foldersIn);
      if (k === parts.length - 1) found = [...new Set([...found, ...found.flatMap((d) => inside(d).filter((x) => !x.startsWith('.')).map((x) => join(d, x)))])];   // the files as well
    }
    else if (!PATTERN.test(s)) found = found.map((d) => join(d, s));
    else found = found.flatMap((d) => inside(d).filter(fits(s)).map((x) => join(d, x)));
    if (found.length > 2000) return null;
  }
  return found.filter((x) => existsSync(x));
}
// The files a path stands for. The pattern itself when nothing fits it yet.
const fill = (p) => { const found = PATTERN.test(p) ? matches(p) : []; return found?.length ? found : [p]; };
const OWN = 'The guard runs on it.';
// Quiet is for what a pull request shows: files of this repository that git does not ignore.
const seen = new Map();
const shown = (top, p) => { if (quiet && !seen.has(p)) seen.set(p, spawnSync('git', ['check-ignore', '-q', '--', p], { cwd: top }).status === 1); return quiet && seen.get(p); };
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
// A folder is red when a red file is somewhere in it, or when what is put into it is red.
function redRuleFor(absPath) {
  const p = onDisk(absPath);
  const c = checkoutAt(dirname(p));
  if (!sameRepo(c)) return null;
  const rel = relative(c.top, p).split(sep).join('/');
  if (!rel || rel.startsWith('..')) return null;
  const z = zonesAt(c.top);
  const files = isFolder(p) ? (git(c.top, ['ls-files', '--', rel]) ?? '').split('\n').slice(0, 1000) : [];
  for (const f of [rel, ...(isFolder(p) ? [`${rel}/`] : []), ...files]) {
    const hit = zoneOf(z, f.endsWith('/') ? `${f}x` : f);
    if (hit?.color === 'red') return { top: c.top, rel: f, rule: hit.rule };
  }
  return null;
}
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- shell commands
const GIT = String.raw`\bgit(?:\s+(?:-C|-c)\s+\S+|\s+--(?:git-dir|work-tree|namespace)(?:=|\s+)\S+|\s+--no-pager|\s+--no-optional-locks)*\s+`;
const GH = String.raw`\bgh(?:\s+(?:-R|--repo)(?:=|\s+)\S+)?\s+`;
const re = (s, f = '') => new RegExp(s, f);

const DOWNLOADED = ['This runs a downloaded script without looking at it.', 'Download it to a file and read it first.'];
const HIDES = ['This command hides what it runs.', 'Write the command out plainly.'];
const OFF = [/--dangerously-skip-permissions|--allow-dangerously-skip-permissions|--permission-mode[=\s]+bypassPermissions|"defaultMode"[\s_]*:[\s_]*"bypassPermissions"/,
  'This turns permission checks off.', 'Run it in a normal permission mode.'];
const DUMPS = ['This prints the whole environment or config, which carries tokens.', 'Check one value by name, e.g. [ -n "${NAME:-}" ] && echo set'];
// Denied for everyone: cannot be undone, or only a person should do it.
const DENY = [
  [/\brm\s+(?![^;&|]*--cached\b)(?:-\S+\s+)*-[a-zA-Z]*[rR][a-zA-Z]*\s+(?:-\S+\s+)*(["']?)(?:\/\*?|~\/?\*?|\$HOME\/?\*?|\$\{HOME\}\/?\*?|\*|\.\.?\/?\*?)\1(?=\s|$|[;&|)])/,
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
  OFF,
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
  [/\bprisma\s+migrate\s+reset\b|\bprisma\s+db\s+push\b[^;&|]*--(?:force-reset|accept-data-loss)|\b(?:rails|rake)\s+db:(?:drop|reset|purge|schema:load)\b|\bmanage\.py\s+flush\b|(?:^|[\s;&|(])dropdb\s|\bredis-cli\b[^;&|]*\bflush(?:all|db)\b|\balembic\s+downgrade\s+(?:base|-\d)|\bdrizzle-kit\s+drop\b|\btypeorm\s+schema:drop\b|\bsequelize\s+db:drop\b|\bknex\s+migrate:rollback\b[^;&|]*--all|\bbq\s+(?:-\S+\s+)*rm\s/i,
    'This empties or rolls back a database.', 'Test on a preview database branch; production goes through /request.'],
  // A shell or an interpreter that reads its program from a download: piped in, or as $(...) / <(...).
  [/\b(?:curl|wget)\b[^|;&]*\|\s*(?:sudo\s+(?:-\S+\s+)*)?(?:(?:ba|z|da|k)?sh\b|(?:python[\d.]*|node|ruby|perl|php|bun|deno)(?:\s+-)?\s*(?=$|[;&|)]))|\b(?:(?:ba|z|da|k)?sh|source|\.)\s+(?:-\S+\s+)*(?:<\s*)?<\(\s*(?:curl|wget)\b|\b(?:ba|z|da|k)?sh\s+(?:-\S+\s+)*-[a-zA-Z]*c\s+["']?\$\(\s*(?:curl|wget)\b/,
    ...DOWNLOADED],
  [/\$\{IFS\}|\$IFS\b|\bbase64\s+(?:-d|--decode|-D)\b[^|]*\|\s*(?:ba|z|da)?sh\b|\beval\s+["']?\$\(|\bxxd\s+-r\b[^|]*\|\s*(?:ba|z)?sh\b/,
    ...HIDES],
  [/\b(?:npm|pnpm|yarn|bun)\s+publish\b|\bdocker\s+push\b|\bdocker\s+buildx\s+build\b[^;&|]*--push\b|\bcargo\s+publish\b|\btwine\s+upload\b|\bgem\s+push\b|\bpoetry\s+publish\b|\buv\s+publish\b/,
    'This publishes a package or an image.', 'The release pipeline publishes.'],
  [/(?:^|[;&|(]\s*)(?:env|printenv|set|export(?:\s+-p)?|declare\s+-[a-zA-Z]*[px][a-zA-Z]*|typeset\s+-[a-zA-Z]*p[a-zA-Z]*|compgen\s+-v)\s*(?:$|[;&|)])|\/proc\/[\w$]+\/environ|\bgit\s+config\s+(?:--\S+\s+)*(?:--list|-l|list)\b|\bdocker\s+inspect\b[^;&|]*\bEnv\b/,
    ...DUMPS],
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
  [/\bdocker\s+(?:(?:container\s+)?rm\s+(?:-f|--force)|system\s+prune|volume\s+(?:rm|prune)|image\s+prune\s+-a)|\bdocker(?:\s+|-)compose\s+down\b[^;&|]*(?:\s-v\b|--volumes)/,
    'This deletes containers or volumes (local database data).', '`node tools/kit/ws.mjs finish` removes a workspace and its data.'],
  [/\b(?:shred|unlink)\s(?<!\b(?:npm|pnpm|yarn|bun|supabase)\b[^;]{0,200}\sunlink\s)|\brsync\b[^;&|]*--delete\b|\bfd\b[^;&|]*\s(?:-[xX]|--exec(?:-batch)?)\s+(?:\S*\/)?rm\b|\bfind\b[^;&|]*\s(?:-delete|-exec(?:dir)?\s+(?:\S*\/)?rm)\b|\bxargs\s+(?:-\S+\s+(?:\d+\s+|\{\}\s+)?)*(?:\S*\/)?rm\b/,
    'This deletes files chosen while it runs.', 'List what it would delete first, then delete those.'],
  [/\bps\s+(?:aux|-ef|[^;&|]*-o\s*(?:args|command|cmd))/,
    'This lists every process with its full command line, which can carry tokens.', 'Look for one process by name: pgrep -l <name>'],
  [/\bsudo\s/, 'This runs as the administrator of this machine.', 'A person runs administrator commands.'],
  [/\bcrontab\s+(?!-l\b)|\blaunchctl\s+(?:load|bootstrap|enable|kickstart)\b|\bsystemctl\s+(?:--user\s+)?(?:enable|disable|start|stop|restart|mask)\b/,
    "This changes this machine's background services.", 'A person sets up machine services (machine/ in this repository).'],
  [re(GIT + String.raw`config\s+(?:--global|--system)\s+(?!--get\b|-l\b|--list\b|\w[\w.-]*\s*(?:$|;))`),   // a name alone reads it
    "This changes git settings for the whole machine.", 'Change the setting for this repository only, or ask a person.'],
  [/\bsupabase\s+db\s+reset\b/, 'This empties the local Supabase database.', 'Check that the local data can be lost.'],
];

// Git commands that lose work, judged in their folder: a clone in a scratch folder is nobody's work.
const LOSES = [re(GIT + String.raw`(?:reset\b[^;&|]*?\s--hard\b|clean\b(?![^;&|]*\s(?:-[a-zA-Z]*n|--dry-run))[^;&|]*?\s(?:-[a-zA-Z]*f[a-zA-Z]*|--force)(?=\s|$|[;&|])|checkout\b[^;&|]*?(?:\s-f\b|\s--force\b|\s--(?=\s|$)|\s\.(?=\s*$|\s*[;&|]))|switch\b[^;&|]*(?:\s-f\b|--discard-changes|--force)|stash\s+(?:drop|clear)|branch\s+(?:-[a-zA-Z]*D|-d\s+-f\b|-df\b|-fd\b|--delete\s+--force\b|--force\s+--delete\b)|update-ref\s+-d\b)`),
  'This git command can throw away work that is not saved anywhere.', 'Check that nothing is lost; commit first if needed.'];

const DB_CLIENT = /\b(?:psql|pgcli|usql|mysql|mycli|mariadb|sqlite3|litecli|duckdb|sqlcmd|sqlplus|snowsql|snow\s+sql|bq\s+(?:-\S+\s+)*query|clickhouse(?:-client)?|cockroach|turso|mongosh|prisma\s+db\s+execute|wrangler\s+d1|supabase\s+db|pscale)\b/;
const SQL_DESTRUCTIVE = new RegExp([
  String.raw`\bdrop\s+(?:table|database|schema|index|view|column|materialized\s+view|type|sequence|function|trigger|collection)\b`,
  String.raw`\btruncate\s+(?:table\s+)?[\w."\x60]+`, String.raw`\balter\s+table\b[^;]*\bdrop\b`,
  String.raw`\bdelete\s+from\s+[\w."\x60]+\s*(?:;|$|"|'|\))`, String.raw`\bupdate\s+[\w."\x60]+\s+set\b(?![^;]*\bwhere\b)`,
  String.raw`\bdropDatabase\(\)|\.drop\(\s*\)|\.deleteMany\(\s*(?:\{\s*\})?\s*\)|\.remove\(\s*\{\s*\}\s*\)`,
].join('|'), 'i');

const REBUILD = new Set(['node_modules', '.next', '.nuxt', '.turbo', '.svelte-kit', '.vite', '.parcel-cache', 'dist', 'build', 'out',
  'coverage', 'playwright-report', 'test-results', '.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', 'target', '.gradle']);
const SCRATCH = [tmpdir(), '/tmp', '/var/tmp', '/private/tmp', resolve(HOME, '.cache')].map(real);
const isScratch = (p) => SCRATCH.some((x) => p === x || p.startsWith(x + sep));

// git's subcommand and its arguments, past global options such as -C <dir>, and the folder it works in. words: with what stands
// in front of the command.
function gitCall(words, dir) {
  const w = command(words);
  if (basename(w[0] ?? '') !== 'git') return null;
  const says = (name) => words.findLast((x) => x.startsWith(`${name}=`))?.slice(name.length + 1);
  let i = 1, at = says('GIT_DIR'), tree = says('GIT_WORK_TREE');
  while (i < w.length && w[i].startsWith('-')) {
    const [name, value = w[i + 1] ?? ''] = w[i].split(/=(.*)/s);
    if (name === '-C') dir = pathIn(dir, value);
    if (name === '--git-dir') at = value;
    if (name === '--work-tree') tree = value;
    i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(w[i]) ? 2 : 1;
  }
  if (tree || at) dir = pathIn(dir, tree ?? at.replace(/(^|\/)\.git\/?$/, '$1.'));
  return { sub: w[i], args: w.slice(i + 1), dir };
}

// A command without the options in front of its subcommand (kubectl -n prod delete), which its rule does not expect there.
const GLOBAL = /^(?:-[aCcefFHlnpRsuw]|--(?:account|app|as|cluster|config|context|cwd|dir|directory|endpoint-url|env|env-file|file|filter|host|kube-context|kubeconfig|log-level|namespace|org|output|prefix|profile|project|project-directory|project-name|region|registry|repo|scope|server|site|stack|team|token|user|workdir|workspace))$/;
function core(w, words, valued) {
  const kept = w.slice(0, 1);
  let i = 1;
  while (i < w.length && kept.length < words) if (!w[i].startsWith('-')) kept.push(w[i++]); else i += valued.test(w[i]) ? 2 : 1;
  return [...kept, ...w.slice(i)];
}
// Which options take the next word depends on the program, so both ways of reading count. words: how many are free of options.
const cores = (w, words = 3) => [core(w, words, GLOBAL), core(w, words, /^$/)];
// Options that take the next word with them, so it is not a file.
const VALUED = {
  scp: /^-[a-zA-Z]*[cDFiJloPSX]$/,
  rsync: /^(?:-[a-zA-Z]*[efTBM]|--(?:exclude|include|exclude-from|include-from|files-from|filter|rsh|rsync-path|backup-dir|suffix|chmod|chown|(?:max|min)-size|(?:compare|copy|link)-dest|partial-dir|temp-dir|timeout|bwlimit|port|password-file|log-file|out-format))$/,
  install: /^(?:-[a-zA-Z]*[mogSB]|--(?:mode|owner|group|suffix))$/, cp: /^--suffix$/, mv: /^--suffix$/, ln: /^--suffix$/,
  sed: /^(?:-[a-zA-Z]*[ef]|--(?:expression|file))$/, perl: /^-\w*[eE]$/, tar: /^--exclude$/, openssl: /^-(?:out|keyout)$/, curl: /^(?:-[a-zA-Z]*o|--output)$/,
  rg: /^(?:-[a-zA-Z]*[ABCmegtTEjMr]|--(?:regexp|i?glob|type|type-not|(?:max-)?count|(?:after-|before-)?context|replace|max-(?:columns|depth)|threads|sortr?|encoding))$/,
};
VALUED.grep = VALUED.egrep = VALUED.fgrep = /^(?:-[a-zA-Z]*[ABCmedD]|--(?:regexp|include|exclude|exclude-dir|max-count|(?:after-|before-)?context|label|binary-files|directories|devices))$/;
const WRITES_LAST = new Set(['cp', 'mv', 'scp', 'rsync', 'install']);
// Files a simple command writes, moves or deletes (best effort).
function writeTargets({ words, writes, dir }) {
  const targets = writes.filter((t) => !t.startsWith('/dev/')), into = [];   // into: folders that get files nobody knows the names of
  const w = command(words);
  const cmd0 = basename(w[0] ?? '');
  const args = w.slice(1).filter((t, i, all) => t && !t.startsWith('-') && !VALUED[cmd0]?.test(all[i - 1] ?? ''));
  const has = (letter, name) => w.findIndex((t) => t === name || new RegExp(`^-[a-zA-Z]*${letter}$`).test(t));
  if (['tee', 'sponge', 'touch', 'truncate', 'rm', 'rmdir', 'unlink', 'shred'].includes(cmd0) || (cmd0 === 'install' && has('d', '--directory') > 0)) targets.push(...args);
  else if (/^(?:rsync|scp)$/.test(cmd0) && /^[^/]*:/.test(args.at(-1) ?? '')) { /* it writes on another machine */ }
  else if (['cp', 'mv', 'install', 'ln', 'rsync', 'scp'].includes(cmd0) && args.length) {
    // Into a folder, each file keeps its name. A folder with a / behind it gives what is in it (rsync, and cp on a Mac).
    // mv takes its sources away too.
    const t = cmd0 === 'rsync' ? -1 : has('t', '--target-directory');
    const named = w.find((x) => x.startsWith('--target-directory='))?.slice(19) ?? (t > 0 ? w[t + 1] : undefined);
    const to = named ?? args.at(-1);
    const from = named === undefined ? args.slice(0, -1).map((x) => (/^(?:rsync|scp)$/.test(cmd0) ? x.replace(/^[^/]*:/, '') : x)) : args.filter((x) => x !== named);
    const folder = isFolder(pathIn(dir, to)) || (!unknown(to) && (named !== undefined || to.endsWith('/')));
    // $APP/.claude may be a folder. A file counts there when that folder makes it red, and not its name alone: package.json
    const lands = (f) => `${basename(f)}${isFolder(pathIn(dir, f)) ? '/x' : ''}`, red = (...p) => redRuleFor(pathIn(dir, join(...p)));
    for (const x of from) {
      const found = PATTERN.test(x) ? matches(pathIn(dir, x)) ?? [x] : [x];
      if (!found.length) into.push(to);
      for (const f of found) {
        const contents = f.endsWith('/') && ['cp', 'rsync'].includes(cmd0);
        if (!folder || contents) targets.push(to);
        if (folder && !(contents && cmd0 === 'rsync')) targets.push(`${to}/${basename(f)}`);
        if (!folder && unknown(to) && red(to, lands(f)) && !red(to.match(/^.*\$[^/]*/)?.[0] ?? '', lands(f))) targets.push(join(to, lands(f)));
      }
    }
    if (cmd0 === 'mv') targets.push(...from);
  }
  else if (/^g?sed$/.test(cmd0) && w.some((t) => /^-[a-zA-Z]*i|^--in-place/.test(t))) targets.push(...args.slice(w.some((t) => VALUED.sed.test(t.split('=')[0])) ? 0 : 1));
  else if (cmd0 === 'perl' && w.some((t) => /^-\w*i/.test(t))) targets.push(...args);
  else if (cmd0 === 'yq' && w.some((t) => /^-[a-zA-Z]*i|^--inplace/.test(t))) targets.push(...args.slice(1));
  else if (cmd0 === 'patch') targets.push(...args.slice(0, 1));
  else if (/^p?npm$/.test(cmd0) && w[1] === 'pkg' && /^(?:set|delete|fix)$/.test(w[2] ?? '')) targets.push('package.json');
  else if (cmd0 === 'curl' || cmd0 === 'wget') targets.push(...savedBy(w));
  else if (cmd0 === 'unzip' || (cmd0 === 'tar' && w.some((x, i) => (i === 1 ? /^-?[a-zA-Z]*x|^--(?:extract|get)$/ : /^(?:-[a-zA-Z]*x|--extract|--get)/).test(x)))) into.push(...w.filter((_, i) => (cmd0 === 'tar' ? /^(?:-[a-zA-Z]*C|--directory)$/ : /^-d$/).test(w[i - 1] ?? '')));
  else if (cmd0 === 'git') { const g = gitCall(words, dir); if (['rm', 'mv'].includes(g.sub)) targets.push(...g.args.filter((a) => !a.startsWith('-')).map((a) => pathIn(g.dir, a))); }
  else if (cmd0 === 'dd') for (const t of w) if (t.startsWith('of=')) targets.push(t.slice(3));
  return [...new Set([...targets.flatMap((t) => fill(pathIn(dir, t))), ...into.map((t) => join(pathIn(dir, t), '*'))])];
}

// rm: rebuildable folders and files, files git can bring back unchanged, and scratch folders outside the repository pass.
// Anything else (untracked or ignored files, uncommitted changes, folders elsewhere) is careful: it may be paid-for output.
const REBUILD_FILE = /\.(?:log|tmp|pyc|tsbuildinfo)$|^(?:\.DS_Store|Thumbs\.db)$/;
const WIDE = /^(?:\/|\/\*|~|~\/|~\/\*|\$HOME|\$\{HOME\}|\$HOME\/\*?|\$\{HOME\}\/\*?|\*|\.|\.\/|\.\/\*|\.\.|\.\.\/|\.\.\/\*)$/;
// Nothing but variables, and then "/" or "*": with an empty DIR, $DIR/* is /*.
const WIDE_IF_EMPTY = /^(?=.*[/*]$)(?:(?:\$\w+|\$\{\w+\}|\$\([^()]*\))\/?)+\*?$/;
// Commands and options that take a file away from where it was.
const MOVES = /^(?:mv|ln|rename|mount|stash|--(?:remove-(?:source-)?files|move)|-sdel)$|\b(?:renameSync|os\.rename|os\.replace|shutil\.move)\b/;
// gzip x leaves only x.gz, and gzip -k x both. zstd and lz4 keep x without being told.
function movesFiles({ words }) {
  const name = nameOf(words), has = (r) => words.some((x) => r.test(x));
  if (/^(?:(?:un)?(?:pigz|xz|lzma|compress)|g(?:un)?zip|b(?:un)?zip2)$/.test(name)) return !has(/^(?:-\w*[kctl]\w*|--(?:keep|(?:to-)?stdout|test|list))$/);
  return has(MOVES) || (/^(?:un)?(?:zstd|lz4)$/.test(name) && has(/^--rm$/)) || (name === 'zip' && has(/^-[a-zA-Z]*m/));
}
function checkDelete({ words, dir, far }, list) {
  const w = command(words);
  if (!['rm', 'rimraf'].includes(basename(w[0] ?? ''))) return;
  const args = w.slice(1);
  const recursive = w[0] !== 'rm' || args.some((f) => /^-[a-zA-Z]*[rR]/.test(f) || f === '--recursive');
  const end = args.indexOf('--');
  const targets = args.filter((t, i) => t && ((end >= 0 && i > end) || (!t.startsWith('-') && (end < 0 || i < end))));
  // What is not there can only be what this command makes itself, unless it moves something there. ^a, *~a, ~a and {a may be more
  // than a name to the shell.
  const moves = list.some(movesFiles), before = list.slice(0, list.findIndex((x) => x.words === words)).filter(movesFiles);
  // Did one of those before it bring something here from outside the scratch folders?
  const brought = (p) => before.some((c) => {
    const its = command(c.words).slice(1).filter((x) => !x.startsWith('-')).map((x) => onDisk(pathIn(c.dirs[0], x)));
    return its.some((x) => x === p || x.startsWith(p + sep) || p.startsWith(x + sep)) && its.some((x) => (!isScratch(x) || sameRepo(checkoutAt(dirname(x)))) && !x.split(sep).some((s) => REBUILD.has(s)));
  });
  const there = (t, p) => moves || /[~^{}]/.test(t.replace(/^~\//, '')) || existsSync(p) || (PATTERN.test(p) && matches(p)?.length !== 0);
  for (const t of targets) {
    if (recursive && WIDE.test(t)) { deny('This deletes everything under a wide path.', 'Name each thing to delete.'); continue; }
    if (recursive && WIDE_IF_EMPTY.test(t)) { deny(`If the variable is empty, this deletes far too much: ${t}`, 'Write the path, or "${NAME:?}", which stops the command when NAME is empty.'); continue; }
    const p = pathIn(t.startsWith('../') ? onDisk(dir) : dir, t), folder = dirname(p);
    const folders = PATTERN.test(folder) ? matches(folder) : [folder];   // null: too many to look at
    // /tmp/out/$i, whatever $i is. Not /tmp/$i, which may be all of /tmp.
    const [known] = p.split(/[$`]/), under = onDisk(dirname(`${known}x`));
    if (unknown(p) && !unknown(dir) && !moves && !far && !t.includes('..') && (!/^[$`]/.test(t) || pathIn(sep, t) === p) && isScratch(under) && !sameRepo(checkoutAt(under)) && (!recursive || !known.endsWith(sep) || isScratch(dirname(under)))) continue;
    if (/(?:^|\/)\.\.(?:\/|$)|\{\}/.test(t.replace(/^(?:\.\.\/)+/, '')) || unknown(p) || (folders?.length ?? 99) > 50) { careful(`The target of this delete is only known when it runs: ${t}`, 'Write the actual path.'); continue; }
    if (late()) return;
    for (const abs of new Set((folders.length ? folders.map((d) => join(d, basename(p))) : [p]).map(onDisk))) {
      if (!brought(abs) && (abs.split(sep).some((seg) => REBUILD.has(seg)) || REBUILD_FILE.test(basename(abs)))) continue;
      if (far) { if (!isScratch(abs)) careful(`This deletes on another machine: ${abs}`, 'Check what it deletes, or ask a person.'); continue; }
      if (brought(abs)) careful(`This deletes what the same command moved there: ${abs}`, 'Leave it there, or check that it can be lost.');
      else if (there(t, abs)) judgeDelete(abs, recursive, t);
    }
  }
}
// One path. Its name may be a pattern: then all that fits it now. rm without -r leaves the folders among them.
function judgeDelete(path, recursive, said) {
  const found = PATTERN.test(basename(path)) ? matches(path) : [path];
  if (!found) { careful(`The target of this delete is only known when it runs: ${said}`, 'Write the actual path.'); return; }
  const inRepo = new Map(), kept = (p) => REBUILD.has(basename(p)) || REBUILD_FILE.test(basename(p)) || (found[0] !== path && !recursive && isFolder(p));
  for (const abs of found.length ? found : [path]) {
    if (kept(abs)) continue;
    const c = checkoutAt(existsSync(join(abs, '.git')) ? abs : dirname(abs.replace(/([\\/]\.git)[\\/].*$/, '$1')));
    if (sameRepo(c) && c.top === abs) careful(`This deletes a whole checkout: ${abs}`, '`node tools/kit/ws.mjs finish` removes a workspace.');
    else if (sameRepo(c)) inRepo.set(c.top, [...(inRepo.get(c.top) ?? []), relative(c.top, abs).split(sep).join('/')]);
    else if (!isScratch(abs)) careful(`This deletes ${recursive ? 'a folder' : 'a file'} outside the repository: ${abs}`, '`node tools/kit/ws.mjs finish` removes workspaces; the disk cleaner (machine/kit-clean.mjs) removes caches.');
  }
  for (const [top, rels] of inRepo) {
    const spec = rels.map((rel) => `:(literal)${rel}`);
    const tracked = git(top, ['ls-files', '--', ...spec]);
    // Untracked and ignored files under the target, leaving out rebuildable ones, and uncommitted changes to tracked ones.
    const loose = [...rels.filter((rel) => rel.split('/').includes('.git')), ...(git(top, ['ls-files', '--others', '--directory', '--', ...spec]) ?? 'unknown')
      .split('\n').filter((p) => p && !p.split('/').some((seg) => REBUILD.has(seg)) && !REBUILD_FILE.test(basename(p)))];
    const changed = tracked ? (git(top, ['diff', '--name-only', 'HEAD', '--', ...spec]) ?? 'unknown').split('\n').filter(Boolean) : [];
    if (tracked && !loose.length && !changed.length) continue;
    if (changed.length && !loose.length) careful(`This deletes changes that are not committed: ${changed.slice(0, 5).join(', ')}`, 'Commit them first, or check that they can be lost.');
    else careful(`This deletes files that git cannot bring back: ${loose.slice(0, 5).join(', ') || rels.slice(0, 5).join(', ')}`,
      'They may be paid-for outputs. Move them to ~/Outputs, or ask a person.');
  }
}

// git push, judged on its unquoted words: force, delete, and pushes to main.
const PUSH_FORCE = /^(?:--force|--force-with-lease(?:=.*)?|--force-if-includes|--mirror|--delete|--prune|-[a-zA-Z]*[fd][a-zA-Z]*)$/;
// The branch that is there behind these commands, as far as they say where they go.
function branchAfter(before, top) {
  let now = git(top, ['rev-parse', '--abbrev-ref', 'HEAD']), last = null;
  for (const { sub, args, dir } of before.map((c) => gitCall(c.words, c.dir)).filter(Boolean)) {
    if (!/^(?:checkout|switch)$/.test(sub) || args.includes('--') || checkoutOf(dir)?.top !== top) continue;
    const made = args.findIndex((a) => /^(?:-[bBcC]|--orphan|--create|--force-create)$/.test(a)), names = args.filter((a) => a === '-' || !a.startsWith('-'));
    const to = made >= 0 ? args[made + 1] : names.length !== 1 ? null : names[0] === '-' ? last ?? git(top, ['rev-parse', '--abbrev-ref', '@{-1}']) : names[0];
    if (to && (made >= 0 || /^(?:main|master)$/.test(to) || git(top, ['rev-parse', '--verify', '--quiet', to]) !== null)) [now, last] = [to, now];   // not a file
  }
  return now;
}
function checkGit(sc, before = () => []) {
  const g = gitCall(sc.words, sc.dir);
  if (!g) return;
  const opts = g.args.filter((a) => a.startsWith('-'));
  const pos = g.args.filter((a) => !a.startsWith('-'));
  if (g.sub === 'push') {
    const c = checkoutOf(g.dir);
    const def = c ? (git(c.top, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']) ?? '').replace(/^origin\//, '') : '';
    const mains = new Set(['main', 'master', def].filter(Boolean));
    const refspecs = pos.slice(1);
    if (opts.some((o) => PUSH_FORCE.test(o)) || refspecs.some((r) => r.startsWith('+') || r.startsWith(':'))) {
      deny('This push overwrites or deletes history on the remote.', 'Fix forward with a new commit and a normal push.');
    }
    if (refspecs.some((r) => mains.has(r.split(':').pop().replace(/^\+/, '').replace(/^refs\/heads\//, '')))) {
      deny('This pushes straight to main.', 'Finish on a work branch; a person types /ship to open the pull request.');
    }
    if (opts.some((o) => o === '--all' || o === '--branches') || refspecs.some((r) => PATTERN.test(r))) deny('This pushes every branch, main included.', 'Push the work branch by its name.');
    // `git push` with no branch named (or HEAD, or one that is only known when it runs) pushes the current branch, which may be main.
    if (refspecs.every((r) => r === 'HEAD' || r === '@' || unknown(r))) {
      const branch = c ? branchAfter(before(), c.top) : null;
      if (branch && mains.has(branch)) deny(`This pushes the current branch, ${branch}, straight to the remote.`, 'Work on a branch; a person types /ship to open the pull request.');
    }
  }
  const folder = onDisk(g.dir);
  if (isScratch(folder) && !sameRepo(checkoutAt(folder))) return;
  if (saidBy(sc).some((s) => LOSES[0].test(s))) careful(LOSES[1], LOSES[2]);
  // `git checkout <commit> <paths>` overwrites those files without a word, like `git checkout -- <paths>`.
  if (g.sub === 'checkout') {
    const valued = new Set(['-b', '-B', '--orphan', '--conflict', '-t', '--track']);
    const names = g.args.filter((a, i) => !a.startsWith('-') && !valued.has(g.args[i - 1]));
    const top = names.length === 1 && existsSync(pathIn(g.dir, names[0])) ? checkoutOf(g.dir)?.top : null;   // a file, or a branch of that name
    const changed = top && git(top, ['rev-parse', '--verify', '--quiet', names[0]]) === null && git(top, ['diff', '--name-only', '--', pathIn(g.dir, names[0])]);
    if (names.length >= 2 || changed) careful('This git command overwrites files with another version and throws away their changes.', 'Check that nothing is lost; commit first if needed.');
  }
  if (g.sub === 'rm' && opts.some((o) => /^(?:-[a-zA-Z]*f|--force$)/.test(o)) && !opts.includes('--cached')) {
    const top = checkoutOf(g.dir)?.top;
    if (top && git(top, ['diff', '--name-only', 'HEAD', '--', ...pos.map((p) => pathIn(g.dir, p))])) careful('This deletes changes that are not committed.', 'Commit them first, or check that they can be lost.');
  }
  if (g.sub === 'restore') {
    const flag = (name, letter) => opts.some((o) => o === name || new RegExp(`^-[a-zA-Z]*${letter}`).test(o));
    if (!flag('--staged', 'S') || flag('--worktree', 'W')) careful('This git command throws away changes that are not committed.', 'Check that nothing is lost; commit first if needed.');
  }
}

// Reading or copying a secret file. Judged on the words of each command, so `grep -rn "process.env" src/` and
// `cp .env.example .env` pass while `diff .env.example .env` or `export $(cat .env | xargs)` do not.
const SECRET_DIR = /(?:^|\/)(?:\.aws|\.ssh|\.gnupg)(?:\/|$)|(?:^|\/)\.kube(?:\/config)?$|(?:^|\/)\.docker\/config\.json$|(?:^|\/)\.config\/gh[\w-]*(?:\/hosts\.yml)?$|(?:^|\/)\.kit\/notify\.env$|^\/proc\/[^/]+\/environ$/;
function isSecret(p) {
  const base = p.split(/[\\/]/).pop();
  if (/^\.env/.test(base)) return !/^\.env\.(?:example|sample|template|defaults?|dist)$/.test(base);
  return /^(?:\.dev\.vars|\.netrc|\.git-credentials|\.pypirc|\.pgpass|id_(?:rsa|ed25519|ecdsa|dsa))$|\.(?:pem|p12|pfx|key)$/.test(base) || SECRET_DIR.test(p) || p === join(HOME, '.npmrc');
}
const READERS = new Set(['cat', 'less', 'more', 'head', 'tail', 'bat', 'batcat', 'nl', 'tac', 'rev', 'diff', 'cmp', 'sdiff', 'comm', 'cut', 'sort',
  'uniq', 'tr', 'paste', 'fold', 'strings', 'od', 'xxd', 'hexdump', 'base64', 'base32', 'openssl', 'gpg', 'jq', 'yq', 'source', '.',
  'grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'sed', 'awk', 'gawk', 'mawk', 'perl', 'python', 'python3', 'node', 'ruby', 'php', 'bun', 'deno',
  'cp', 'mv', 'scp', 'rsync', 'install', 'tar', 'zip', '7z', 'gzip', 'bzip2', 'xz', 'zstd', 'curl', 'wget', 'http', 'nc', 'ncat', 'socat',
  'xclip', 'pbcopy', 'code', 'vi', 'vim', 'nvim', 'nano', 'emacs', 'open', 'aws', 'gh', 'gsutil', 'rclone']);
const RUNTIMES = new Set(['perl', 'python', 'python3', 'node', 'ruby', 'php', 'bun', 'deno']);
function checkSecretRead({ words, reads: redirected, dir }) {
  const reads = [...redirected];
  const w = command(words);
  const cmd0 = basename(w[0] ?? '');
  if (READERS.has(cmd0)) {
    const args = cmd0 === 'zip' && w.includes('-x') ? w.slice(1, w.indexOf('-x')) : w.slice(1);
    let pos = args.filter((a, i) => !a.startsWith('-') && !VALUED[cmd0]?.test(args[i - 1] ?? '') && !(RUNTIMES.has(cmd0) && args[i - 1]?.startsWith('-') && !args[i - 1].includes('=')));
    if (PATTERN_FIRST.has(cmd0) && !args.some((a) => (/^[jy]q$/.test(cmd0) ? /^(?:-[a-zA-Z]*f$|--from-file)/ : /^(?:-[a-zA-Z]*[ef]$|--regexp|--file|--expression)/).test(a))
      && !(cmd0 === 'yq' && pos.length === 1 && existsSync(pathIn(dir, pos[0])))) pos = pos.slice(1);
    if (WRITES_LAST.has(cmd0)) pos = pos.slice(0, -1);   // the destination is written, not read
    reads.push(...pos, ...args.filter((a) => a.includes('@')).map((a) => a.slice(a.indexOf('@') + 1)));   // curl -F f=@.env, --data @.env
    args.forEach((a, i) => { const [, , pick] = (/^(?:--include|--i?glob|-g)$/.test(a) ? `${a}=${args[i + 1]}` : a).match(/^(--include|--i?glob|-g)=?(.+)/) ?? []; if (pick && !pick.startsWith('!')) reads.push(pick); });   // grep --include .env, rg -g .env
  }
  if (reads.some((t) => !t.includes('\n') && fill(pathIn(dir, t)).some(isSecret))) deny('This reads or copies a secret file with the shell.', 'The app reads secrets from its secret store; agents only handle their names.');
}

// Adds a dependency: supply chain, so the owner confirms the name. "manifest": the pull request will show it.
const VALUE_FLAGS = new Set(['--prefix', '-C', '--dir', '--directory', '--filter', '-F', '-w', '--workspace', '--cwd', '--registry', '--project', '-r', '--requirement', '-c', '--constraint', '--index-url', '--extra-index-url',
  '--omit', '--include', '--loglevel', '--cache', '--cache-dir', '--userconfig', '--target', '--python', '--path']);
const OWN_FOLDER = /^\.(?:\/[\w./@-]*)?(?:\[[\w,-]*\])?$/, ARCHIVE = /\.(?:tgz|tar\.\w+|zip|whl)$/;   // pip install -e . is no new package
function addsDependency({ words, dir }) {
  let all = command(words).map((t) => t.trim());
  if (/^python[\d.]*$/.test(basename(all[0] ?? '')) && all[1] === '-m') all = all.slice(2);   // python3 -m pip install
  const ADD = { npm: ['install', 'i', 'add'], pnpm: ['add', 'install', 'i'], yarn: ['add'], bun: ['add', 'install', 'i'],
    pip: ['install'], pip3: ['install'], pipx: ['install'], uv: ['add'], poetry: ['add'], cargo: ['add', 'install'], go: ['get', 'install'], gem: ['install'], bundle: ['add'], composer: ['require'], brew: ['install'] };
  let pm, args;
  for (const w of cores(all, 2)) {
    const [name, sub, ...rest] = w[1] === 'workspace' ? [w[0], ...w.slice(3)] : w;   // yarn workspace web add
    if (name === 'uv' && ['pip', 'tool'].includes(sub) && rest[0] === 'install') [pm, args] = ['pip', rest.slice(1)];
    else if (ADD[basename(name ?? '')]?.includes(sub)) [pm, args] = [basename(name), rest];
  }
  if (!args) return null;
  const names = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (VALUE_FLAGS.has(a) && !(a === '-w' && pm === 'pnpm')) { i++; continue; }
    if (a.startsWith('-') || (OWN_FOLDER.test(a) && !ARCHIVE.test(a) && !(pm === 'go' && args.includes('-u')) && sameRepo(checkoutAt(onDisk(pathIn(dir, a.replace(/\[.*|\.{3}$/, ''))))))) continue;
    names.push(a);
  }
  if (!names.length) return null;
  const local = ['npm', 'pnpm', 'yarn', 'bun'].includes(pm) ? !all.some((a) => /^(?:-g|--global|--location\b.*|--no-save)$/.test(a)) : ['add', 'get', 'require'].includes(all.find((a) => ADD[pm].includes(a)));
  const elsewhere = all.map((a, i) => (/^(?:--prefix|-C|--dir|--directory|--cwd|--project)$/.test(a) ? all[i + 1] : a.match(/^--(?:prefix|dir|directory|cwd|project)=(.*)/)?.[1])).find(Boolean);
  // Its package.json (or pyproject.toml and the like) is in the pull request, and the guard does not load what is next to it.
  const folder = onDisk(elsewhere ? pathIn(dir, elsewhere) : dir);
  const c = checkoutAt(folder);
  return { names, manifest: local && !unknown(folder) && sameRepo(c) && shown(c.top, join(folder, 'package.json')) && !runsTheGuard(join(folder, 'node_modules')) };
}

// A shell, an interpreter or eval that gets its program from a download, or from a text that does not show what it says.
const RUNS_INPUT = /^(?:python[\d.]*|node|ruby|perl|php|bun|deno)$/;
const PROGRAM = /^(?:-[a-zA-Z]*[cepr]|--eval|--print|eval)$/;   // behind it stands a program
const SETS_UP = /^(?:mise|asdf|direnv|fnm|volta|nodenv|pyenv|rbenv|conda|brew|ssh-agent|dircolors|starship|zoxide)$/;   // eval "$(mise activate bash)"
// A program that is not known here may run the one behind it: chronic node -e "..."
function runnerIn(words) {
  const w = command(words);
  return TAKES_DATA.has(nameOf(words)) ? w : w.slice(Math.max(0, w.findIndex((x) => SHELL.test(basename(x)) || RUNS_INPUT.test(basename(x)) || /^(?:eval|source)$/.test(x))));
}
function checkProgram(sc, list) {
  const w = runnerIn(sc.words), name = basename(w[0] ?? ''), shell = SHELL.test(name);
  if (!shell && !RUNS_INPUT.test(name) && !/^(?:eval|source|\.)$/.test(name)) return;
  const own = name === 'eval' ? [w[1] === '--' ? w[2] : w[1]] : shell ? [w.slice(1)[dashC(w.slice(1))]] : w.filter((_, i) => PROGRAM.test(w[i - 1] ?? ''));
  const program = name === 'eval' || own.some(Boolean) ? own.filter(Boolean) : [...w.slice(1), ...sc.reads, ...sc.given];
  const from = program.some((x) => /^(?:\$\(\)|\/dev\/fd\/63)/.test(x)) ? [...sc.inner] : [];
  if (shell || (RUNS_INPUT.test(name) && (w.length === 1 || w[1] === '-'))) from.push(...list.slice(0, list.indexOf(sc)).filter((c) => c.pipe === sc.pipe || (piped(c, sc) && (!shell || readsCommands(sc.words)))));
  // S=$(curl ...); bash -c "$S"
  const names = [...program, ...from.flatMap((c) => c.words)].flatMap((x) => [...x.matchAll(/\$\{?(\w+)/g)].map((m) => `${m[1]}=$()`)), held = list.filter((c) => c.inner.length && c.words.some((x) => names.some((n) => x.startsWith(n)))).flatMap((c) => c.inner);
  const is = (c, names, option) => !PRINTS.has(nameOf(c.words)) && c.words.some((x) => names.test(basename(x))) && (!option || c.words.some((x) => option.test(x)));
  if ([...from, ...held].some((c) => is(c, /^(?:curl|wget)$/))) deny(...DOWNLOADED);
  if ([...from, ...held].some((c) => is(c, /^base64$/, /^-[dD]$|^--decode$/) || is(c, /^xxd$/, /^-\w*r/)) || (name === 'eval' && from.length && !from.every((c) => SETS_UP.test(nameOf(c.words)) || PRINTS.has(nameOf(c.words)) || /^(?:true|:|cd|)$/.test(nameOf(c.words))))) deny(...HIDES);
}

// What the rules read of a command: its words without their quotes, and once more without the options in front of the subcommand.
// A text in it is not taken for a command, unless the program may run it: node -e "...", docker exec app sh -c "...", make x="...".
// Such a text counts as one word, and so does a message.
const PLAIN = new Set(['git', 'gh', 'claude', 'curl', 'wget', 'find', 'eval', 'trap', 'ssh', 'playwright', 'vitest', 'jest', 'pytest', 'openspec', 'say']);
const MESSAGE = /^(?:-[a-zA-Z]*m|--(?:message|title|body|notes|description))$/;
// Programs that take what comes to them as data. For any other a text it gets is judged like a command.
const TAKES_DATA = new Set([...PRINTS, ...PLAIN, ...READERS, 'tee', 'sponge', 'patch', 'wc', 'dd', 'read', 'mapfile', 'readarray', 'done', '}', 'fi', 'esac', ':', 'true', 'false',
  'mail', 'column', 'fmt', 'pandoc', 'prettier', 'shellcheck', 'shasum', 'sha256sum', 'md5', 'md5sum', 'iconv', 'sleep', 'export', 'local', 'declare', 'typeset', 'readonly', 'return', 'cd', '']);
function takesData({ words }) {
  const w = command(words), name = nameOf(words);
  if (INTERPRETS.test(name)) return !w.includes('-') && w.slice(1).some((x) => !x.startsWith('-'));   // node x.mjs < data
  if (SHELL.test(name) || name === 'eval') return !w.some((x) => /^\$\{?\w+\}?$/.test(x));   // what a shell reads is in the list by itself
  return TAKES_DATA.has(name);
}
const runsText = (name, w) => !PLAIN.has(name) && !SHELL.test(name) && (RUNTIMES.has(name) || /^(?:tsx|ts-node)$/.test(name) ? w.some((x) => PROGRAM.test(x)) && RUNS_ONE.test(w.join(' ')) : name !== 'osascript' || /\bdo\s+(?:shell\s+)?script\b|\bwrite\s+text\b|\bcommand\s+"/.test(w.join(' ')));
// In a program of these languages, only a text can be a command, and only when the program can run one.
const RUNS_ONE = /\b(?:child_process|subprocess|shell_exec|passthru|Deno\.(?:run|Command)|do\s+(?:shell\s+)?script|write\s+text)\b|\b(?:spawn\w*|exec\w*|popen\d?|system)\s*[("'`]|\$`/i;
// A program in the words of a command that prints the whole environment.
const PRINTS_ENV = (t) => { const rest = t.match(/\b(?:node|bun|deno|tsx|ts-node|zx|perl|python[\d.]*|ruby|php)\s([\s\S]*)/)?.[1] ?? ''; return /(?:^|\s)(?:-[a-zA-Z]*[cepr]|--eval|--print|eval)\s/.test(rest) && /\bprocess\.env(?![\w.[])|\bos\.environ(?![\w.[])/.test(rest); };
const kind = (c) => (/^(?:python[\d.]*|node|bun|deno|tsx|ts-node|zx|osascript)$/.test(nameOf(c.words)) ? 'program' : true);
const LITERAL = /'''([\s\S]*?)'''|"""([\s\S]*?)"""|`((?:\\[\s\S]|[^\\`])*)`|"((?:\\.|[^"\\\n])*)"|'((?:\\.|[^'\\\n])*)'/g;
const literals = (t) => [...t.matchAll(LITERAL)].map((m) => m.slice(1).find((x) => x !== undefined));
// Commands that such a program may run: 'git push' in it, and the words of spawn('git', ['push']) and run(["git", "push"]).
function mayRun(t) {
  if (!RUNS_ONE.test(t)) return [];
  const lists = [...t.matchAll(/\b(?:spawn\w*|exec\w*|run|call|check_\w+|Popen|Command)\s*\(\s*(?:(["'`][\w./~-]+["'`])\s*,\s*(?:\{\s*args\s*:\s*)?)?\[([^\]]*)\]/g)].map((m) => literals(`${m[1] ?? ''} ${m[2]}`).join(' '));
  // A name like 'env' is no command, a sentence ("Now run ...") is for a person, and a long text is another program.
  return [...literals(t), ...lists].filter((s) => /\S\s+\S/.test(s) && !/^\s*[A-Z][a-z]+[\s:,]/.test(s) && s.length < 500 && s.split('\n').length < 6 && (runsOne(s) || DENY.some(([r]) => r.test(s))));
}
// What it does with a file that it names: open('.env') is cat .env, shutil.rmtree('renders') is rm -rf renders.
const FILE_CALLS = [
  [/(?:\brmtree|\b(?:rm|rmdir|unlink)Sync|\bos\.(?:remove|unlink|rmdir)|\bfs\.(?:promises\.)?(?:rm|rmdir|unlink)|\bFileUtils\.rm\w*|\bFile\.delete)\s*\(?\s*(["'`])([^"'`\n]+)\1/g, 'rm -rf'],
  [/\b(?:(?:write|append)File(?:Sync)?|createWriteStream|file_put_contents|File\.write)\s*\(?\s*(["'`])([^"'`\n]+)\1/g, 'tee'],
  [/\b(?:open|Path)\s*\(\s*(["'])([^"'\n]+)\1(?=\s*(?:,\s*(?:mode\s*=\s*)?["'][wax]|\)\.write_))/g, 'tee'],
  [/\b(?:open|readFile(?:Sync)?|createReadStream|file_get_contents|dotenv_values|load_dotenv|Path|File\.(?:read|open)|IO\.read)\s*\(?\s*(["'`])([^"'`\n]+)\1(?!\s*(?:,\s*(?:mode\s*=\s*)?["'][wax]|\)\.write_))/g, 'cat'],
];
const filesIn = (t) => FILE_CALLS.flatMap(([r, does]) => [...t.matchAll(r)].map((m) => `${does} '${m[2]}'`));
// What a command prints may be run: by one behind it in the pipeline, or by the one that has $(...) in its words.
function markRuns(list) {
  for (const how of ['program', true]) {
    const last = new Map();   // for each pipeline, the last command that runs its input: in it, and in each group of it
    list.forEach((c, k) => { if (kind(c) === how && (!takesData(c) || readsCommands(c.words))) for (const [p, group] of pipesOf(c)) last.set(p, (last.get(p) ?? new Map()).set(group, k)); });
    if (last.size) list.forEach((c, k) => { for (const [p, group] of pipesOf(c)) for (const [other, n] of last.get(p) ?? []) if (n > k && (!group || group !== other)) c.runs = c.runs === true || how; });
  }
  list.forEach((c) => {
    if (c.inner.length && !takesData(c) && runsText(nameOf(c.words), command(c.words))) for (const x of c.inner) x.runs = true;
  });
}
// awk can run a command: system("..."), print | "sh", "..." | getline. And so can the sed of Linux: 1e ls, s/a/b/e
const inAwk = (name, w, text = w.join(' ')) => /\bsystem\s*\(/.test(text) || (/awk$/.test(name) && /\|&?\s*(?:"|getline|\w+\s*(?:[;}]|$))/.test(text))
  || (/^g?sed$/.test(name) && w.slice(1).some((x) => /(?:^|[;{\n])\s*(?:\d+|\$|\/[^/]*\/)?e\s+\w|^s(\W).*\1.*\1[gpiI\d]*e/.test(x)));
// redis-cli gets its commands from <<< or a pipe as well, a line for each, also in a container or on another machine.
const ELSEWHERE = /^(?:docker|docker-compose|podman|nerdctl|kubectl|ssh)$/;
function saidBy(c, _, list) {
  const { words, reads, given } = c, runs = c.read ? false : c.runs;
  const w = command(words), name = nameOf(words), text = w.join(' ');
  const piece = (x) => x.replace(/[\s;&|()<>]+/g, '_');
  const before = words.slice(0, words.length - w.length).map((x) => piece(x.replace(/^(\w+\+?=)[\s\S]*/, '$1')));   // sudo, NAME=
  const program = !c.read && (runs || (!takesData(c) && kind(c))) === true ? given : [];
  const gets = (r, behind) => program.push(...[c, ...list.filter((x) => x !== c && piped(x, c))].flatMap((x) => [...x.given, printed(x)]).flatMap((x) => x.match(r) ?? []).map((x) => `${behind} ${x}`));
  if (name === 'redis-cli' || (ELSEWHERE.test(name) && w.some((x) => /(?:^|[\s/])redis-cli\b/.test(x)))) gets(/^\s*flush\w+/gim, 'redis-cli');
  if (name === 'gh' && w.includes('api')) gets(/\w+PullRequest\w*/g, 'gh api');
  if (PRINTS.has(name) && runs !== true && !inAwk(name, w)) return [`${before.join(' ')} `, ...program];
  const asText = runs === true || (runsText(name, w) && !DECLARES.test(name));
  const own = w.map((x, i) => (!x ? '""' : !i && /[\w-]@[\w.^~-]+$/.test(x) ? x.replace(/@[^@]*$/, '') : asText && !MESSAGE.test(w[i - 1] ?? '') && !MESSAGE.test(x.split('=')[0]) ? x : piece(x)));
  if (/^(?:docker|podman|nerdctl)$/.test(name)) return [own, own.map((x) => x.replace(/:[\w.-]+$/, ''))].flatMap((v) => [v, ...cores(v, 2), ...cores(v, 4)]).map((v) => [...before, ...v, ...reads, ''].join(' ')).concat(program);   // hashicorp/terraform:1.5 -chdir=infra apply
  // Without its options `set -e` would be `set`, which is another command: only where a subcommand stays.
  return [own, ...(w.includes('--dry-run') ? [] : [...cores(own), ...cores(own, 2)].filter((v) => v.length > 1))].map((v) => [...before, ...v, ...reads, ''].join(' ')).concat(program);
}
// The texts in NAME="..." that a program gets and may run: CMD="git push" make run, export CMD="git push", CMD="git push"; export CMD.
// With set -a, all of them.
const DECLARES = /^(?:export|declare|typeset|local|readonly)$/;
const exports = ({ words }) => DECLARES.test(nameOf(words)) && (nameOf(words) === 'export' || words.some((x) => /^-\w*x/.test(x)));
function valuesOf(c, _, list) {
  const w = command(c.words), front = c.words.slice(0, c.words.length - w.length);
  const its = exports(c) ? w : !w.length ? front.filter((x) => list.some((o) => (exports(o) && o.words.includes(x.split(/\+?=/)[0])) || (nameOf(o.words) === 'set' && o.words.some((y) => /^-[a-z]*a|^allexport$/.test(y))))) : TAKES_DATA.has(nameOf(c.words)) ? [] : front;
  return its.flatMap((x) => x.match(/^\w+\+?=([\s\S]*\S\s+\S[\s\S]*)/)?.[1] ?? []).map((text) => [text, c.dirs[0]]);
}
// The programs in other languages that a command has in its words, gets, or prints for one behind it.
function programsOf(c) {
  const w = command(c.words), name = nameOf(c.words);
  if (/awk$/.test(name)) return w.slice(1);
  return [...(INTERPRETS.test(name) ? w.filter((_, i) => PROGRAM.test(w[i - 1] ?? '')) : []), ...((c.runs || (!takesData(c) && kind(c))) === 'program' ? [...c.given, ...(c.runs ? [printed(c)] : [])] : [])];
}
// Deletes or overwrites stored data: SQL that does, anywhere in a text that also runs a database client. Not when it is only
// looked for, said in a message or printed for a person to read.
const keeps = (c) => c.writes.some((x) => !x.startsWith('/dev/')) || /^(?:tee|sponge|dd)$/.test(nameOf(c.words));   // what it gets goes into a file
const TALKS = new Set([...PRINTS, 'git', 'gh', 'openspec', 'say', 'playwright', 'vitest', 'jest', 'pytest']);
function dropsData(list) {
  const talks = (c) => !c.runs && TALKS.has(nameOf(c.words)) && !inAwk(nameOf(c.words), command(c.words));
  const clients = list.filter((c) => !talks(c) && DB_CLIENT.test([...c.words, ...(c.runs || !takesData(c) ? c.given : [])].join(' ')));
  return clients.length > 0 && list.some((c) => [c.words.join(' '), ...c.words, ...c.given, printed(c)].some((s) => SQL_DESTRUCTIVE.test(s))
    && (!talks(c) || clients.some((sc) => piped(c, sc) || sc.inner.includes(c)) || list.some((x) => ((x === c || piped(x, c)) && keeps(x)) || (x.inner.includes(c) && !talks(x)))));   // the last: cat <(echo "..."), V=$(echo "...")
}

// Bypass mode is for the owner to choose: no command may set it, for a session it starts or in a file the next one reads.
const CHOOSES = ['This chooses bypass permissions mode for a person.', 'They add the line to their own Claude Code settings themselves (docs/how-it-works.md).'];
const CHOICE = /KIT_BYPASS|KIT_ROLE\W+owner/i;
const GIVES_IT = /\bKIT_(?:BYPASS["'\]]*\s*[=:]\s*["']?\w|ROLE["'\]]*\s*[=:]\s*["']?owner)/;
const SETTINGS_FILE = /["'][^"'`\s]*(?:settings[\w.-]*\.json|\.(?:zshrc|zshenv|zprofile|bashrc|bash_profile|profile))["']/;   // the name of one, in a program
const SETS_IT = /^(?:-\w+|--[\w-]+=)?KIT_(?:BYPASS=.|ROLE=owner)/;   // also docker run -eKIT_BYPASS=quiet
function choosesBypass(raw, list, powershell) {
  // claude --settings x.json: what is in the file, and anywhere in this text, which may write it.
  const own = list.filter((c) => nameOf(c.words) === 'claude').flatMap((c) => c.words.flatMap((x, i) => (x === '--settings' ? [[c, c.words[i + 1] ?? '']] : x.startsWith('--settings=') ? [[c, x.slice(11)]] : [])));
  const says = (s) => GIVES_IT.test(s) || /bypassPermissions/.test(s);
  if (own.length && [raw, ...list.flatMap((c) => [...c.words, ...c.given]), ...own.map(([c, x]) => textOf(pathIn(c.dir, x)))].some(says)) return true;
  if (!CHOICE.test(raw)) return false;
  return (powershell && /\$env:KIT_\w+\s*=|SetEnvironmentVariable\([^)]*KIT_|\$PROFILE\b/i.test(raw)) || list.some((sc) => {
    const w = command(sc.words), name = nameOf(sc.words);
    const talks = !sc.runs && (PRINTS.has(name) || PLAIN.has(name)), its = talks ? sc.words.slice(0, sc.words.length - w.length) : sc.words;
    return its.some((x) => SETS_IT.test(x)) || (!talks && runsText(name, w) && w.some((x) => GIVES_IT.test(x))) || programsOf(sc).some((x) => GIVES_IT.test(x) && SETTINGS_FILE.test(x))
      || (/^(?:launchctl|setx|setenv|set)$/.test(name) && w.some((x) => /^KIT_(?:BYPASS|ROLE)$/.test(x)))
      || writeTargets(sc).some((p) => STARTUP_FILE.test(basename(p)));
  });
}
// A program that is not known here may run the command behind it, or a text in its words: direnv exec . git restore src/,
// docker compose exec web cat .env, concurrently "git reset --hard" "ls". In a container, rm deletes what is there.
const RUN_BEHIND = /^(?:git|gh|rm|rimraf|cat|less|more|head|tail|tac|nl|grep|sed|awk|base64|xxd|strings)$/, FIRST = /^\s*(?:[\w./-]+=\S*\s+|sudo\s+|cd\s+\S+\s*(?:&&|;)\s*)*([\w./-]+)\s+\S/;
const runsOne = (t) => t.length < 500 && t.split('\n').length < 6 && RUN_BEHIND.test(basename(t.match(FIRST)?.[1] ?? ''));
function behind(sc) {
  const w = command(sc.words), name = nameOf(sc.words);
  if (TAKES_DATA.has(name) || SHELL.test(name) || RUNTIMES.has(name)) return [];
  const its = w.flatMap((x, i) => (i > 0 && RUN_BEHIND.test(basename(x)) ? [{ ...sc, words: w.slice(i) }] : [])).slice(0, 20);
  for (const t of w.slice(1).flatMap((x) => [x, x.match(/^[\w.-]+=([\s\S]+)/)?.[1] ?? '']).filter(runsOne).slice(0, 20)) try { its.push(...commands(t, sc.dir).flatMap((c) => c.dirs.map((dir) => ({ ...c, dir })))); } catch { /* no shell can read it */ }
  return /^(?:docker|docker-compose|podman|kubectl|nerdctl|vagrant|gcloud)$/.test(name) ? its.filter((c) => !/^(?:rm|rimraf)$/.test(nameOf(c.words))) : its;
}

if (typeof toolInput.command === 'string') {
  const raw = toolInput.command;
  const powershell = input.tool_name === 'PowerShell';
  // Every command in it, once for each folder it may run in.
  let list = [], text = null;
  try { list = commands(raw, startDir, { windows: powershell }); } catch (e) {
    careful(`The guard could not read this command: ${e.message}.`, 'Write it more simply, or put it into a file and run that.');
    [text, list] = [raw, e.ran ?? []];   // the lines before the one that cannot be read do run
  }
  markRuns(list);
  list = list.flatMap((c) => [c, ...(c.ways ?? []).map((w) => ({ ...c, ...w, first: c }))]);   // and with each value that its variables may hold
  // A value, and a text in a program, counts from its first word on: export MSG="how git push works" says nothing.
  const values = [];
  for (const from of [valuesOf, (c) => programsOf(c).flatMap((t) => [...mayRun(t), ...(/awk$/.test(nameOf(c.words)) ? [] : filesIn(t))]).map((s) => [s, c.dirs[0]])]) {
    for (const [s, dir] of new Map(list.flatMap(from).map((x) => [x.join('\0'), x])).values()) try { const its = commands(s, dir); markRuns(its); values.push(...its); } catch { /* no shell can read it */ }
    for (const c of values) if (!c.value) { c.value = true; list.push(c); }
  }
  const each = list.flatMap((c) => c.dirs.map((dir) => ({ ...c, dir })));
  // The rules read the words of each command, not the text as it stands: quotes, comments and messages do not count. In
  // PowerShell, and where the words are not known, they read the text too.
  if (powershell) text = raw.replace(/(\s(?:-m|--message|--title|--body|-t|-b|--notes))(\s+|=)(@'\r?\n[\s\S]*?\n'@|@"\r?\n[\s\S]*?\n"@|"(?:[^"\\]|\\.)*"|'[^']*')/g, '$1$2""');
  const stand = list.filter((c) => !c.value), texts = [...new Set(stand.flatMap(saidBy)), ...(text ? [text] : [])], said = texts.join('; ');
  const starts = values.flatMap((c, _, l) => [c.words.join(' '), ...saidBy({ ...c, words: command(c.words) }, 0, l)]);
  const says = (r) => r.test(said) || starts.some((s) => new RegExp(r, `${r.flags}y`).test(s));

  for (const [r, why, instead] of DENY) if (says(r)) deny(why, instead);
  if (dropsData(list) || (text && DB_CLIENT.test(text) && SQL_DESTRUCTIVE.test(text))) deny('This SQL deletes or overwrites stored data.', 'Write a migration and send it through /request; test on a preview database branch.');
  if (powershell) {
    for (const [r, why, instead] of PS_DENY) if (r.test(text)) deny(why, instead);
    for (const [r, why, instead] of PS_CAREFUL) if (r.test(text)) careful(why, instead);
  }
  for (const [r, why, instead] of CAREFUL) if (says(r)) careful(why, instead);
  if (LOSES[0].test([text ?? '', ...stand.filter((c) => nameOf(c.words) !== 'git').flatMap(saidBy)].join('; '))) careful(LOSES[1], LOSES[2]);   // node -e "... git reset --hard"
  for (const sc of list) checkProgram(sc, list);
  if (list.some((c) => c.ran && /^(?:curl|wget)$/.test(nameOf(c.words)))) deny('This runs what it downloads without looking at it.', 'Download it first, read it, and run it with a second command.');
  if ([...texts, ...starts, ...list.filter((c) => INTERPRETS.test(nameOf(c.words))).map((c) => command(c.words).join(' '))].some(PRINTS_ENV)) deny(...DUMPS);
  if (choosesBypass(raw, each, powershell)) deny(...CHOOSES);

  for (const sc of each) {
    if (late()) break;
    const w = command(sc.words), name = nameOf(sc.words);
    for (const c of [sc, ...(sc.value ? [] : behind(sc))]) {
      checkGit(c, () => each.slice(0, each.indexOf(sc)));
      if (!sc.first || !/^(?:rm|rimraf)$/.test(nameOf(sc.first.words)) || sc.first.words.some(unknown)) checkDelete(c, list);   // rm $a has all of them already
      checkSecretRead(c);
    }
    if (['env', 'printenv'].includes(name) && w.slice(1).every((x) => x.startsWith('-'))) deny(...DUMPS);
    const added = addsDependency(sc);
    if (added && !added.manifest) careful(`This adds a dependency: ${added.names.join(', ')}. New packages are supply chain.`, 'Check the exact package name and why it is needed, and say so in the pull request.');
    for (const p of (sc.value && !(name && (TAKES_DATA.has(name) || /^(?:rm|ln|touch|truncate)$/.test(name))) ? [] : writeTargets(sc)).map(onDisk)) {
      if (/^settings[\w.-]*\.json$/.test(basename(p)) && /"defaultMode"\s*:\s*"bypassPermissions"/.test(raw)) deny('This turns permission checks off.', 'A person chooses that in their own settings.');
      const hit = redRuleFor(p);
      const silent = hit && !unknown(p) && shown(hit.top, p);
      if ((!hit || silent) && runsTheGuard(p)) careful(`This shell command changes ${p}\n${OWN}`, 'Change the copy in a workspace, or ask a person.');
      else if (hit && !silent) careful(`This shell command changes a red-zone file: ${hit.rel}\nWhy: ${oneLine(hit.rule.why)}`, oneLine(hit.rule.instead) || 'Use /request to hand it to the owner of that area.');
    }
  }
  emit();
}

// ---------------------------------------------------------------- file edits
const abs = onDisk(isAbsolute(file) ? file : resolve(startDir, file));
if (STARTUP_FILE.test(basename(abs))) {
  const said = [toolInput, ...(Array.isArray(toolInput.edits) ? toolInput.edits : [])].map((x) => `${x?.content ?? ''} ${x?.new_string ?? ''}`).join('\n');
  if (CHOICE.test(said)) deny(...CHOOSES);
  if (OFF[0].test(said)) deny(OFF[1], 'A person chooses that in their own settings.');
}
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
