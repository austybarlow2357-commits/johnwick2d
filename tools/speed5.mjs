import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:4173/unity/', { waitUntil: 'domcontentloaded' });
const job = () => p.evaluate(() => (window.__job ? JSON.parse(window.__job) : null));
for (let i = 0; i < 60; i++) { if ((await job())?.phase === 'play') break; await p.waitForTimeout(500); }
await p.mouse.click(640, 360);
for (let i = 0; i < 30; i++) { if ((await job())?.locked) break; await p.waitForTimeout(300); }
await p.keyboard.down('KeyW');
await p.waitForTimeout(4000);
const j1 = await job();
console.log('frozen?', j1.px.toFixed(1), j1.yaw.toFixed(0));
// look right with the mouse: does yaw move (loop+publish alive)?
await p.mouse.move(1200, 360);
await p.waitForTimeout(600);
const j2 = await job();
console.log('yaw now', j2.yaw.toFixed(0), 'px', j2.px.toFixed(1));
await p.keyboard.up('KeyW');
await b.close();
