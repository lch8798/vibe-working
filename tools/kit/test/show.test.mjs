import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { KIT, repo, sandbox, sh, write } from './helpers.mjs';

let box, root, env;
let none = false;   // no browser starts on this machine
const show = (...args) => sh(root, env, process.execPath, [join(KIT, 'show.mjs'), ...args]);
const size = (file) => { const b = readFileSync(join(root, file)); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; };
const page = (body, css = '') => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:0;background:#fff}${css}</style><body>${body}</body></html>`;
before(() => {
  box = sandbox();
  root = repo(box, 'show');
  env = { ...box.env, HOME: homedir(), ...Object.fromEntries(['CHROME_PATH', 'PLAYWRIGHT_BROWSERS_PATH', 'LOCALAPPDATA'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])) };
  write(root, {
    'good.html': page('<h1>Invite a friend</h1><button style="height:48px;font-size:16px;background:#1f6f5c;color:#fff">Copy the link</button><p>In a sentence, <a href="#">a link</a> may be small.</p>'),
    'bad.html': page(`<section data-screen="SCR-INVITE" data-state="default"><button style="height:30px">Copy</button><p style="color:#bbb">Up to ten friends</p><button disabled style="color:#ccc;height:44px">Send</button></section>
<section data-screen="SCR-INVITE" data-state="failed" data-option="B"><p style="width:600px">Something went wrong</p><img src="https://example.com/a.png"></section>`),
    'quote.html': page('<h1>Quote</h1><h1 style="break-before:page">Terms</h1>', '@page{size:A5}'),
    'banner.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 200"><rect width="600" height="200" fill="#1f6f5c"/></svg>',
    'notes.md': '# Notes\n',
  });
  none = /No browser starts here|There is no Chrome/.test(show('good.html').stderr);
});
after(() => box.cleanup());
function needs(t) {
  if (!none) return false;
  assert.ok(!process.env.CI, 'no browser starts here, and in CI there is one: a test that is skipped there checks nothing');
  t.skip('no browser starts here');
  return true;
}

test('show says what to give it', () => {
  for (const [args, re] of [[[], /^Usage/], [['good.html', '--size', 'big'], /^Usage/], [['gone.html'], /gone\.html is not there/], [['notes.md'], /Lay the text out as one HTML file first/], [['https://example.com/x'], /a page is an \.html/]]) {
    const r = show(...args);
    assert.equal(r.status, 1);
    assert.match(r.stderr, re);
  }
});

test('show draws a page as on a phone and on a computer, and says nothing about a good one', (t) => {
  if (needs(t)) return;
  const r = show('good.html');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'out/good-390.png\nout/good-1280.png\n');
  assert.match(size('out/good-390.png'), /^422x/);   // the page and a margin of 16 on both sides
  assert.match(size('out/good-1280.png'), /^1312x/);
});

test('show puts the states side by side and measures what people trip over', (t) => {
  if (needs(t)) return;
  const said = show('bad.html').stdout;
  assert.match(said, /^out\/bad-390\.png: SCR-INVITE default, SCR-INVITE failed B$/m);
  assert.match(said, /at 390: wider than the screen by \d+ pixels, from "Something went wrong" \(failed B\)/);
  assert.match(said, /at 390: "Copy" is 30 pixels high, a finger needs 44 \(default\)/);
  assert.match(said, /^ {2}"Up to ten friends" is hard to read: #bbbbbb on #ffffff is 1\.9 to 1, it takes 4\.5 \(default\)$/m);
  assert.match(said, /^ {2}a picture has no text for those who cannot see it: https:\/\/example\.com\/a\.png \(failed B\)$/m);
  assert.match(said, /^ {2}it loads https:\/\/example\.com\/a\.png from the internet: put it into the file$/m);
  assert.doesNotMatch(said, /Send/);
});

test('show makes a picture of an exact size, and a PDF', (t) => {
  if (needs(t)) return;
  assert.equal(show('banner.svg', '--size', '1200x400', '--out', 'work/banner.png').stdout, 'work/banner.png\n');
  assert.equal(size('work/banner.png'), '1200x400');
  assert.equal(show('good.html', '--out', 'work/design/invite').stdout, 'work/design/invite/good-390.png\nwork/design/invite/good-1280.png\n');
  assert.match(show('good.html', '--size', '300x60').stdout, /out\/good-300x60\.png\nLook at this:\n {2}\d+ pixels at the bottom are cut off\n/);
  assert.match(show('quote.html', '--pdf').stdout, /^out\/quote\.pdf: 2 pages\. Look at every page of it\n$/);
  assert.match(readFileSync(join(root, 'out/quote.pdf'), 'latin1'), /^%PDF-[\s\S]*\/MediaBox \[0 0 (?:419|420)/);
  assert.deepEqual(readdirSync(join(root, 'out')).filter((f) => !/\.(?:png|pdf)$/.test(f)), []);
});
