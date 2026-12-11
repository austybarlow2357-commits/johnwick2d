import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:4173/?auto=1';
const tag = process.argv[3] ?? '2d';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const snap = () => p.evaluate(() => {
  const g = window.__game;
  return { state: g.state, room: g.roomIndex, name: g.room?.name, px: g.player?.x, py: g.player?.y };
});
await p.goto(url, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state !== 'title', null, { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(800);
console.log('snap', await snap());
await p.screenshot({ path: `shots/${tag}-00.png` });
const legs = [
  ['KeyD', 900, 'r'], ['KeyS', 700, 'd'], ['KeyA', 900, 'l'], ['KeyD', 900, 'r2'],
];
let i = 1;
for (const [code, ms, name] of legs) {
  await p.keyboard.down(code);
  await p.waitForTimeout(ms);
  await p.keyboard.up(code);
  await p.waitForTimeout(250);
  await p.screenshot({ path: `shots/${tag}-${String(i).padStart(2, '0')}-${name}.png` });
  i++;
}
console.log('final', await snap());
await b.close();