import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 750 } });
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state === 'playing', null, { timeout: 15000 });
await p.waitForTimeout(400);
await p.evaluate(() => {
  const g = window.__game;
  g.grade = { letter: 'S', t: 2.9 };
});
await p.waitForTimeout(60);
await p.screenshot({ path: 'shots/grade-pop.png' });
await b.close();
console.log('done');
