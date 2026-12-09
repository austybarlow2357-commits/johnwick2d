/**
 * Screenshot harness driven over CDP (no puppeteer).
 *   node tools/shot.mjs [query] [out.png] [width] [height] [waitMs] [jsToRun]
 * Waits in *real* time, captures, then kills Chrome so it can never hang.
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..');
const shots = join(root, 'shots');

const CHROME =
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => existsSync(p)) ?? 'chrome';

const [query = '?auto=1', out = 'game.png', w = '1600', h = '900', waitMs = '3500', js = '', lateJs = '', holdKeys = ''] =
  process.argv.slice(2);
const base = process.env.URL ?? 'http://localhost:4173';
const port = 9333;
// file:// bases (the school build) take the query as a suffix, not a path.
const url = base.endsWith('.html')
  ? base + (query && !query.endsWith('.html') ? (query.startsWith('?') ? query : `?${query}`) : '')
  : `${base}/${query.replace(/^\//, '')}`;

await mkdir(shots, { recursive: true });
const file = join(shots, out);

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${port}`,
  '--user-data-dir=' + join(root, '.chrome-tmp'),
  '--no-sandbox',
  '--disable-gpu',
  '--hide-scrollbars',
  '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
  `--window-size=${w},${h}`,
  'about:blank',
]);
chrome.stderr.on('data', () => {});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(path) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`);
  return res.json();
}

let ws;
let id = 0;
const pending = new Map();
function send(method, params = {}) {
  id++;
  const payload = { id, method, params };
  ws.send(JSON.stringify(payload));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

try {
  // Wait for the devtools endpoint.
  let ok = false;
  for (let i = 0; i < 40; i++) {
    try {
      await json('/json/version');
      ok = true;
      break;
    } catch {
      await sleep(250);
    }
  }
  if (!ok) throw new Error('chrome devtools never came up');

  const targets = await json('/json');
  const page = targets.find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id).resolve(msg.result);
      pending.delete(msg.id);
    }
  };

  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: Number(w), height: Number(h), deviceScaleFactor: 1, mobile: false,
  });
  await send('Page.navigate', { url });
  await sleep(Number(waitMs));
  if (holdKeys.trim()) {
    // Dispatch after boot: the game's key listeners attach on load.
    for (const code of holdKeys.split(',')) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: code.replace('Key', '').toLowerCase(), windowsVirtualKeyCode: code.charCodeAt(3) });
    }
    await sleep(300);
    const chk = await send('Runtime.evaluate', { expression: 'JSON.stringify({held:[...(window.__game?.input?.held??[])]})', returnByValue: true });
    console.log('held after dispatch:', chk?.result?.value);
  }
  if (js.trim()) {
    const res = await send('Runtime.evaluate', { expression: js, awaitPromise: false, returnByValue: true });
    if (res?.result?.value !== undefined) console.log(JSON.stringify(res.result.value));
    await sleep(900);
  }
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(file, Buffer.from(shot.data, 'base64'));
  // Late probes (setTimeout chains) may still be reporting; give them a beat.
  await sleep(4400);
  if (lateJs.trim()) {
    const late = await send('Runtime.evaluate', { expression: lateJs, returnByValue: true });
    if (late?.result?.value !== undefined) console.log(JSON.stringify(late.result.value));
  }
  const probe = await send('Runtime.evaluate', {
    expression:
      'JSON.stringify({state:window.__game&&window.__game.state,rooms:window.__game&&window.__game.roomsCleared,enemies:window.__game&&window.__game.enemies.length,fps:window.__fps,errors:window.__errors})',
    returnByValue: true,
  });
  console.log(probe?.result?.value ?? '');
  console.log(`ok -> ${file}`);
} catch (err) {
  console.log('failed:', err.message ?? err);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  chrome.kill('SIGKILL');
}