import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:4173/unity/', { waitUntil: 'domcontentloaded' });
const job = () => p.evaluate(() => (window.__job ? JSON.parse(window.__job) : null));
for (let i = 0; i < 60; i++) { if ((await job())?.phase === 'play') break; await p.waitForTimeout(500); }
await p.mouse.click(640, 360);
for (let i = 0; i < 30; i++) { if ((await job())?.locked) break; await p.waitForTimeout(300); }
await p.keyboard.down('KeyW');
for (let i = 0; i < 12; i++) {
  await p.waitForTimeout(400);
  const j = await job();
  console.log(i, j.px.toFixed(1), 'locked', j.locked, 'phase', j.phase);
}
await p.keyboard.up('KeyW');
console.log('reclick:');
await p.mouse.click(640, 360);
await p.waitForTimeout(600);
await p.keyboard.down('KeyW');
await p.waitForTimeout(1200);
const j2 = await job();
console.log('after reclick', j2.px.toFixed(1), 'locked', j2.locked);
await b.close();
