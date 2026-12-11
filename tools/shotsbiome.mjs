import { chromium } from 'playwright';
const tag = process.argv[2] ?? 'biome';
const rooms = [
  [0, 'r0'], [1, 'r1'], [2, 'r2'], [3, 'r3'], [4, 'r4'], [5, 'r5'],
];
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state !== 'title', null, { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(600);
for (const [idx, name] of rooms) {
  await p.evaluate((i) => {
    const g = window.__game;
    g.roomIndex = i;
    g.newRoom(true);
    g.state = 'playing';
  }, idx);
  await p.waitForTimeout(700);
  await p.screenshot({ path: `shots/${tag}-${name}.png` });
  console.log('shot', name);
}
await b.close();