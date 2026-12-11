import { chromium } from 'playwright';
const tag = process.argv[2] ?? 'play';
const idx = Number(process.argv[3] ?? 0);
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state !== 'title', null, { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(600);
await p.evaluate((i) => {
  const g = window.__game;
  g.roomIndex = i;
  g.newRoom(true);
  g.state = 'playing';
}, idx);
await p.waitForTimeout(2200);
await p.screenshot({ path: `shots/${tag}.png` });
console.log('shot', tag);
await b.close();
