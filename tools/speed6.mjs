import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('PAGEERR', String(e).slice(0, 200)));
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', m.type(), m.text().slice(0, 900)); });
await p.goto('http://127.0.0.1:4173/unity/', { waitUntil: 'domcontentloaded' });
const job = () => p.evaluate(() => (window.__job ? JSON.parse(window.__job) : null));
for (let i = 0; i < 60; i++) { if ((await job())?.phase === 'play') break; await p.waitForTimeout(500); }
await p.mouse.click(640, 360);
for (let i = 0; i < 30; i++) { if ((await job())?.locked) break; await p.waitForTimeout(300); }
await p.keyboard.down('KeyW');
let last = -1, frozenAt = -1;
for (let i = 0; i < 20; i++) {
  await p.waitForTimeout(400);
  const j = await job();
  if (Math.abs(j.px - last) < 0.01 && frozenAt < 0) { frozenAt = i; console.log('frozen at sample', i, 'px', j.px.toFixed(1)); }
  last = j.px;
}
console.log('done', frozenAt);
await b.close();
