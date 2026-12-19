#!/usr/bin/env node
// Runs the OpenSpec CLI pinned in tools/kit/package.json, with telemetry and update checks off.
//   node tools/kit/openspec.mjs validate --all --strict --no-interactive
// A fresh worktree has no node_modules of its own, so the main checkout's install is used there.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { KIT_DIR, checkoutOf, INSTALL_HINT } from './lib.mjs';

const BIN = join('node_modules', '@fission-ai', 'openspec', 'bin', 'openspec.js');
const main = checkoutOf(process.cwd())?.main;
const candidates = [join(KIT_DIR, BIN), main && join(main, 'tools', 'kit', BIN)].filter(Boolean);
const bin = candidates.find((p) => existsSync(p));
if (!bin) { console.error(`OpenSpec is not installed. Run: ${INSTALL_HINT}`); process.exit(2); }
const r = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, OPENSPEC_TELEMETRY: '0', OPENSPEC_NO_UPDATE_CHECK: '1' },
});
process.exit(r.status ?? 1);
