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
const j = await job();
console.log('stopped at', JSON.stringify({ px: j.px, pz: j.pz, hp: j.hp, hosts: j.hosts, daisy: [j.daisyX, j.daisyZ] }));
// strafe north for 1s then resume: does it free up?
await p.keyboard.down('KeyD');
await p.waitForTimeout(1000);
await p.keyboard.up('KeyD');
await p.waitForTimeout(700);
console.log('after strafe', JSON.stringify((({ px, pz }) => ({ px, pz }))(await job())));
await p.keyboard.up('KeyW');
await b.close();
