/**
 * One command to play.
 *
 *   npm run play                     build if stale, serve, open the browser
 *   npm run play -- --dev            vite dev server instead (hot reload)
 *   npm run play -- --seed=BABA      a reproducible run
 *   npm run play -- --auto           skip the title card
 *   npm run play -- --port=8080      somewhere other than 4173
 *   npm run play -- --no-open        serve, but do not open a browser
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const argv = process.argv.slice(2);
const flag = (name) => argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
const value = (name, fallback) => {
  const f = flag(name);
  if (!f) return fallback;
  const eq = f.indexOf('=');
  return eq === -1 ? true : f.slice(eq + 1);
};

/** Is something already serving from this project on that port? */
async function alreadyRunning(port) {
  try {
    // A newer server answers with a marker; an older one falls through to
    // index.html. Either way, something of ours is listening.
    const res = await fetch(`http://localhost:${port}/__ping`, { signal: AbortSignal.timeout(500) });
    if (!res.ok) return false;
    const body = (await res.text()).slice(0, 200);
    return body.includes('baba-yaga') || body.includes('<!doctype') || body.includes('<canvas');
  } catch {
    return false;
  }
}

/** The first port at or after `start` that nothing is listening on. */
async function freePort(start) {
  for (let p = start; p < start + 25; p++) {
    if (!(await alreadyRunning(p))) return p;
  }
  return start;
}

const wanted = Number(value('port', process.env.PORT ?? 4173));
const dev = Boolean(flag('dev'));
const open = !flag('no-open');

/** Newest mtime under src/ plus index.html — what a rebuild would have to beat. */
async function newestTime(dir) {
  let newest = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) newest = Math.max(newest, await newestTime(p));
    else if (entry.isFile()) newest = Math.max(newest, (await stat(p)).mtimeMs);
  }
  return newest;
}

async function needsBuild() {
  const out = join(root, 'dist', 'index.html');
  if (!existsSync(out)) return true;
  const built = (await stat(out)).mtimeMs;
  const src = await newestTime(join(root, 'src'));
  const shell = (await stat(join(root, 'index.html'))).mtimeMs;
  const cfg = (await stat(join(root, 'vite.config.ts'))).mtimeMs;
  return Math.max(src, shell, cfg) > built;
}

function run(cmd, args, opts = {}) {
  const child = spawn(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', ...opts });
  child.on('exit', (code) => {
    if (code !== 0 && opts.required !== false) process.exit(code ?? 1);
  });
  return child;
}

function openBrowser(url) {
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true });
  else if (process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore' });
  else spawn('xdg-open', [url], { stdio: 'ignore' });
}

const query = new URLSearchParams();
const seed = value('seed', null);
if (seed && seed !== true) query.set('seed', String(seed));
if (flag('auto')) query.set('auto', '1');
const qs = query.toString();
let port = wanted;

if (dev) {
  port = await freePort(wanted);
  console.log('vite dev — hot reload on save');
  run('npx', ['vite', '--port', String(port), '--open'].filter((a) => !(a === '--open' && !open)), { required: false });
} else if (await alreadyRunning(wanted)) {
  console.log(`a server is already up on ${wanted} — reusing it`);
} else {
  port = await freePort(wanted);
  if (await needsBuild()) {
    console.log('building…');
    run('npx', ['vite', 'build']);
  }
  run('node', ['tools/serve.mjs'], { env: { ...process.env, PORT: String(port) } });
}

const url = `http://localhost:${port}${qs ? `/?${qs}` : '/'}`;
if (open && !dev) setTimeout(() => openBrowser(url), 250);

console.log(`
  ${url}

  WASD move · mouse aim · hold left click to fire
  right click / F  pistol whip      SHIFT / SPACE  knee slide (i-frames)
  R reload · Q swap gun · hold E for bullet time · ESC pause
  1 2 3 on the title screen sets the difficulty
${seed ? '' : '\n  add -- --seed=ANYTHING for a run you can replay\n'}  ctrl-c to stop
`);