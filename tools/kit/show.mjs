#!/usr/bin/env node
// Shows a page the way people will see it, and measures what the eye misses. Needs a Chrome or Edge on the machine. The page loads
// nothing from the internet: whatever it needs has to be in the file. Results go to out/, which git ignores.
//   node tools/kit/show.mjs <page.html>                   pictures as on a phone (390 wide) and on a computer (1280 wide)
//   node tools/kit/show.mjs <banner.html> --size 1200x630 one picture of exactly this size
//   node tools/kit/show.mjs <quote.html> --pdf            a PDF: A4, or the size in the page's own @page rule
//   --out puts it somewhere else: a file for one picture or a PDF, a folder for the pictures of both widths.
// Instead of a file: http://localhost:<port>/<path> of an app that runs here. A page can show several screens, states or directions, each in
// an element with data-screen, data-state and data-option: they come side by side, with their names.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkoutOf } from './lib.mjs';

const fail = (s) => { console.error(s); process.exit(1); };
const argv = process.argv.slice(2);
const option = (name) => { const i = argv.indexOf(name); return i < 0 ? undefined : argv.splice(i, 2)[1]; };
const size = option('--size');
const out = option('--out');
const pdf = argv.includes('--pdf');
const [page] = argv.filter((a) => a !== '--pdf');
const local = /^http:\/\/(?:localhost|127\.0\.0\.1)[:/]/.test(page ?? '');
if (!page || (size !== undefined && !/^\d{2,4}x\d{2,4}$/.test(size))) fail('Usage: show.mjs <page.html> [--size 1200x630 | --pdf] [--out <file, or a folder>]');
if (!local && !/\.(?:html?|svg)$/i.test(page)) fail(`${page}: a page is an .html or .svg file. Lay the text out as one HTML file first, with nothing to download`);
if (!local && !existsSync(page)) fail(`${page} is not there`);
const root = checkoutOf(process.cwd())?.top ?? process.cwd();
const name = local ? new URL(page).pathname.split('/').filter(Boolean).join('-') || 'home' : basename(page).replace(/\.\w+$/, '').replace(/^index$/, basename(dirname(resolve(page))));
const target = (tail) => { const f = out && (pdf || size) ? resolve(out) : join(out ? resolve(out) : join(root, 'out'), `${name}${tail}`); mkdirSync(dirname(f), { recursive: true }); return f; };

const ls = (d) => { try { return readdirSync(d); } catch { return []; } };
// The small headless Chrome first: on a Mac it is the one that starts inside Claude Code's sandbox.
function browsers() {
  const { platform, env } = process;
  const cache = env.PLAYWRIGHT_BROWSERS_PATH || { darwin: join(homedir(), 'Library/Caches/ms-playwright'), win32: join(env.LOCALAPPDATA ?? '', 'ms-playwright') }[platform] || join(homedir(), '.cache/ms-playwright');
  const small = ls(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .flatMap((d) => ls(join(cache, d)).flatMap((x) => ls(join(cache, d, x)).filter((f) => /^(?:chrome-)?headless[-_]shell(?:\.exe)?$/.test(f)).map((f) => join(cache, d, x, f))));
  const mac = (app) => `/Applications/${app}.app/Contents/MacOS/${app}`;
  const installed = {
    darwin: ['Google Chrome', 'Microsoft Edge', 'Chromium'].map(mac),
    win32: ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].flatMap((d) => ['Google/Chrome', 'Microsoft/Edge'].map((b) => join(env[d] ?? '', b, 'Application', b.endsWith('Edge') ? 'msedge.exe' : 'chrome.exe'))),
  }[platform] ?? ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'].map((b) => `/usr/bin/${b}`);
  return [env.CHROME_PATH, ...small, ...installed].filter((p) => p && existsSync(p));
}

// Talks to the browser over two pipes, so it needs no port.
function open(path) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-show-'));
  const alone = process.platform === 'darwin' && /headless[-_]shell$/.test(path) ? ['--single-process', '--no-zygote', '--in-process-gpu'] : [];
  // Without the browser's own sandbox, which cannot start inside another one or as root: it only opens your own file.
  const child = spawn(path, ['--headless', '--remote-debugging-pipe', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${dir}`,
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', ...alone, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: { ...process.env, MAC_CHROMIUM_TMPDIR: tmpdir() } });
  const [, , , to, from] = child.stdio;
  const waiting = new Map();
  const heard = [];
  let n = 0;
  let rest = '';
  const gone = () => { for (const w of waiting.values()) w.no(new Error('the browser stopped')); waiting.clear(); };
  for (const s of [child, to, from]) s.on('error', gone);
  child.on('exit', gone);
  from.setEncoding('utf8').on('data', (d) => {
    const parts = (rest + d).split('\0');
    rest = parts.pop();
    for (const m of parts.map((p) => JSON.parse(p))) {
      const w = waiting.get(m.id);
      if (w) { waiting.delete(m.id); if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result); } else heard.push(m);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    waiting.set(++n, { ok, no });
    to.write(`${JSON.stringify({ id: n, method, params, sessionId })}\0`);
  });
  const close = () => new Promise((done) => {
    const end = () => { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); done(); };
    if (child.exitCode !== null || child.signalCode) return end();
    child.once('exit', end);
    child.kill('SIGKILL');
  });
  return { send, close, heard, dir };
}

// Runs in the page. What someone would trip over, in the words the design playbook uses.
function measure(phone) {
  const paint = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = (color) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = color; paint.fillRect(0, 0, 1, 1); const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
  const over = (top, under) => top.slice(0, 3).map((c, i) => c * top[3] + under[i] * (1 - top[3]));
  const light = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const hex = (c) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const words = (e) => { const s = (e.innerText || e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.value || e.tagName.toLowerCase()).trim().replace(/\s+/g, ' '); return `"${s.length > 30 ? `${s.slice(0, 30)}...` : s}"`; };
  const called = ({ dataset: d }, screen) => [screen && d.screen, d.state, d.option].filter(Boolean).join(' ');
  const where = (e) => { const s = e.closest('[data-state]'); return s ? ` (${called(s)})` : ''; };
  const seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 1;
  const said = [];
  const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (wide > 0) {
    const past = [...document.body.querySelectorAll('*')].filter((e) => seen(e) && e.getBoundingClientRect().right > document.documentElement.clientWidth + 1);
    said.push(`wider than the screen by ${wide} pixels, from ${past.filter((e) => !past.some((o) => o !== e && e.contains(o))).slice(0, 3).map((e) => words(e) + where(e)).join(', ') || 'its margins'}`);
  }
  for (const e of document.querySelectorAll('button, [role=button], a[href], select, textarea, input:not([type=checkbox], [type=radio], [type=hidden], [type=range])')) {
    const h = Math.round(e.getBoundingClientRect().height);
    if (phone && seen(e) && h < 44 && getComputedStyle(e).display !== 'inline') said.push(`${words(e)} is ${h} pixels high, a finger needs 44${where(e)}`);
  }
  for (const e of document.body.querySelectorAll('*')) {
    if (![...e.childNodes].some((c) => c.nodeType === 3 && c.data.trim()) || !seen(e) || e.closest('[disabled], [aria-disabled=true], [aria-hidden=true], svg, script, style')) continue;
    const s = getComputedStyle(e);
    const layers = [];
    let picture = false;
    let shown = 1;
    for (let p = e; p; p = p.parentElement) {
      const c = getComputedStyle(p);
      shown *= Number(c.opacity);
      if (!layers.some((l) => l[3] === 1)) { layers.push(rgba(c.backgroundColor)); picture ||= c.backgroundImage !== 'none'; }
    }
    if (picture) continue;
    const back = layers.reverse().reduce((under, l) => over(l, under), [255, 255, 255]);
    const ink = rgba(s.color);
    const text = over([...ink.slice(0, 3), ink[3] * shown], back);
    const [a, b] = [light(text), light(back)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const px = parseFloat(s.fontSize);
    const need = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio < need) said.push(`${words(e)} is hard to read: ${hex(text)} on ${hex(back)} is ${ratio.toFixed(1)} to 1, it takes ${need}${where(e)}`);
  }
  for (const e of document.querySelectorAll('img:not([alt])')) said.push(`a picture has no text for those who cannot see it: ${e.getAttribute('src')?.slice(0, 60)}${where(e)}`);
  const box = (e) => { const r = e.getBoundingClientRect(); return { x: 0, y: r.top + scrollY, width: Math.max(innerWidth, r.right), height: r.height }; };
  const states = [...document.querySelectorAll('[data-state]')].filter(seen).map((e) => ({ name: called(e, true), ...box(e) }));
  const whole = { width: Math.max(innerWidth, document.documentElement.scrollWidth), height: Math.max(document.documentElement.scrollHeight, 1) };
  return { said: [...new Set(said)], states, whole };
}

async function run(browser) {
  const { send, heard, dir } = browser;
  let sheets = 0;
  const temporary = (html) => { const f = join(dir, `sheet-${++sheets}.html`); writeFileSync(f, `<!doctype html><meta charset="utf-8">${html}`); return pathToFileURL(f).href; };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const tab = (method, params) => send(method, params, sessionId);
  const evaluate = async (expression) => {
    const r = await tab('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const visit = async (url, width, height, scale = 1) => {
    await tab('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: width < 600 });
    heard.length = 0;
    const { errorText } = await tab('Page.navigate', { url });
    if (errorText) throw new Error(`${page}: ${errorText}`);
    for (let i = 0; i < 100 && !heard.some((m) => m.method === 'Page.loadEventFired'); i++) await new Promise((r) => { setTimeout(r, 50); });
    await evaluate('document.fonts.ready.then(() => new Promise((r) => { setTimeout(r, 150); }))');
  };
  const shoot = async (clip) => Buffer.from((await tab('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { scale: 1, x: 0, y: 0, ...clip } })).data, 'base64');
  const save = (tail, bytes, more = '') => { const f = target(tail); writeFileSync(f, bytes); console.log(`${relative(process.cwd(), f) || f}${more}`); };
  const outside = () => [...new Set(heard.filter((m) => m.method === 'Network.requestWillBeSent').map((m) => m.params.request.url))]
    .filter((u) => /^(?:https?|wss?):/.test(u) && !/^\w+:\/\/(?:localhost|127\.0\.0\.1)[:/]/.test(u)).map((u) => `it loads ${u.slice(0, 90)} from the internet: put it into the file`);

  await tab('Page.enable');
  await tab('Network.enable');
  const file = local ? page : pathToFileURL(resolve(page)).href;
  const url = /\.svg$/i.test(page) ? temporary(`<body style="margin:0"><img src="${file}" alt="" style="display:block;width:100%">`) : file;
  if (pdf) {
    await visit(url, 794, 1123);
    const bytes = Buffer.from((await tab('Page.printToPDF', { preferCSSPageSize: true, printBackground: true, paperWidth: 8.27, paperHeight: 11.69 })).data, 'base64');
    const pages = bytes.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g)?.length ?? 0;
    save('.pdf', bytes, `: ${pages === 1 ? '1 page' : `${pages} pages`}. Look at every page of it`);
    return outside();
  }
  if (size) {
    const [width, height] = size.split('x').map(Number);
    await visit(url, width, height);
    const { said, whole } = await evaluate(`(${measure})(false)`);
    save(`-${size}.png`, await shoot({ width, height }));
    if (whole.height > height) said.push(`${whole.height - height} pixels at the bottom are cut off`);
    return [...said, ...outside()];
  }
  const found = new Map();   // what is said, and at which widths
  for (const [width, height, across] of [[390, 844, 5], [1280, 800, 2]]) {
    await visit(url, width, height);
    const { said, states, whole } = await evaluate(`(${measure})(${width < 600})`);
    for (const s of [...said, ...outside()]) found.set(s, [...(found.get(s) ?? []), width]);
    // One picture that can be read at a glance: the states side by side, or a long page in columns.
    const step = height * 2;
    const parts = states.length ? states : Array.from({ length: Math.ceil(whole.height / step) }, (_, i) => ({ name: '', x: 0, y: i * step, width: whole.width, height: Math.min(step, whole.height - i * step) }));
    const tiles = [];
    for (const p of parts.slice(0, 20)) tiles.push(`<figure><figcaption>${p.name.replace(/[<&]/g, '')}</figcaption><img src="data:image/png;base64,${(await shoot(p)).toString('base64')}" width="${Math.round(p.width)}"></figure>`);
    if (parts.length > 20) found.set(`only the first 20 of ${parts.length} parts are in the picture`, [width]);
    const columns = Math.min(across, tiles.length);
    const sheet = temporary(`<style>body{margin:0;padding:16px;background:#777;display:grid;grid-template-columns:repeat(${columns},max-content);gap:16px;width:max-content}figure{margin:0}figcaption{font:14px system-ui;color:#fff;padding:0 0 4px}img{display:block}</style>${tiles.join('')}`);
    await visit(sheet, 800, 100);
    save(`-${width}.png`, await shoot(await evaluate('(({ width, height }) => ({ width, height }))(document.body.getBoundingClientRect())')), states.length ? `: ${states.map((s) => s.name).join(', ')}` : '');
  }
  return [...found].map(([s, widths]) => (widths.length > 1 ? s : `at ${widths[0]}: ${s}`));
}

const tried = [];
for (const path of browsers()) {
  const browser = open(path);
  const slow = setTimeout(() => browser.close(), 60_000);
  try {
    // One that cannot start here says so at once, or never answers.
    await Promise.race([browser.send('Browser.getVersion'), new Promise((_, no) => { setTimeout(() => no(new Error('no answer')), 15_000).unref(); })]);
  } catch (e) { clearTimeout(slow); tried.push(`${path}: ${e.message}`); await browser.close(); continue; }
  try {
    const said = await run(browser);
    if (said.length) console.log(`Look at this:\n${said.map((s) => `  ${s}`).join('\n')}`);
    await browser.close();
    process.exit(0);
  } catch (e) { await browser.close(); fail(e.message); }
}
fail(`${tried.length ? `No browser starts here:\n${tried.map((t) => `  ${t}`).join('\n')}` : 'There is no Chrome on this machine.'}
Ask the person to type this once, it installs a small one for pictures and PDFs: ! npx -y playwright install chromium-headless-shell`);
