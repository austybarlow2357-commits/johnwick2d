import { chromium } from 'playwright';
// The same apartment plan in every house: floor 1 continental, floor 2 osaka,
// floor 3 berlin, floor 4 paris — wide viewport so the plan reads whole.
const tag = process.argv[2] ?? 'house';
const floors = [
  [1, 'f1'], [2, 'f2'], [3, 'f3'], [4, 'f4'],
];
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 2200, height: 1500 } });
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state !== 'title', null, { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(600);
for (const [idx, name] of floors) {
  await p.evaluate((i) => {
    const g = window.__game;
    g.roomIndex = i * 10; // floor i starts at room i*10+1 in the run
    g.newRoom(true);
    g.state = 'playing';
  }, idx);
  await p.waitForTimeout(700);
  await p.screenshot({ path: `shots/${tag}-${name}.png` });
  console.log('shot', name);
}
await b.close();