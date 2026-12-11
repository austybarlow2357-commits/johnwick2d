import { chromium } from 'playwright';
// Verify the volume slider: drag changes volume, comma/period step it, persists.
const url = 'http://127.0.0.1:4173/';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
await p.goto(url, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state === 'title', null, { timeout: 15000 });

const before = await p.evaluate(() => ({ v: window.__game.volume, av: window.__game.audio.volume }));
console.log('before:', JSON.stringify(before));

// Drag the slider to ~20% (x = cx - 150 + 0.2*300 = 800 - 150 + 60 = 710, y = slider center)
const s = await p.evaluate(() => {
  const g = window.__game;
  const sl = g.volumeSlider();
  return { x: sl.x, y: sl.y, w: sl.w };
});
await p.mouse.move(s.x + s.w * 0.2, s.y + 11);
await p.mouse.down();
await p.waitForTimeout(120);
await p.mouse.up();
await p.waitForTimeout(120);
const afterDrag = await p.evaluate(() => ({ v: window.__game.volume, av: window.__game.audio.volume, state: window.__game.state }));
console.log('after drag:', JSON.stringify(afterDrag));

// Comma steps down, period steps up
await p.keyboard.press('Comma');
await p.keyboard.press('Comma');
await p.waitForTimeout(80);
const afterComma = await p.evaluate(() => window.__game.volume);
await p.keyboard.press('Period');
await p.waitForTimeout(80);
const afterPeriod = await p.evaluate(() => window.__game.volume);
console.log('after 2x comma:', afterComma, ' after period:', afterPeriod);

// Persistence: reload and check it survives
await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state === 'title', null, { timeout: 15000 });
const afterReload = await p.evaluate(() => ({ v: window.__game.volume, av: window.__game.audio.volume }));
console.log('after reload:', JSON.stringify(afterReload));

// Clicking the slider must NOT start the run
await p.mouse.move(s.x + s.w * 0.5, s.y + 11);
await p.mouse.down();
await p.waitForTimeout(80);
await p.mouse.up();
await p.waitForTimeout(150);
const stateAfterClick = await p.evaluate(() => window.__game.state);
console.log('state after slider click (should be title):', stateAfterClick);

await b.close();