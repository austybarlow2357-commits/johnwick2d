import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage();
await p.goto('http://127.0.0.1:4173/unity/', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(12000);
await p.mouse.click(640, 360);
await p.waitForTimeout(800);
const job = () => p.evaluate(() => window.__job ? JSON.parse(window.__job) : null);
const j0 = await job();
// The one host is at 309,23. Turn to face it: yaw for forward (sin,cos)=(dx,dz)
const dx = j0.hosts[0].x - j0.px, dz = j0.hosts[0].z - j0.pz;
const want = Math.atan2(dx, dz); // radians
console.log('want yaw deg', (want * 180 / Math.PI).toFixed(1), 'dist', Math.hypot(dx, dz).toFixed(1));
// yaw += deltaX * 0.11; move from current yaw
const dpx = (want * 180 / Math.PI - j0.yaw) / 0.11;
await p.mouse.move(640 + dpx, 360);
await p.waitForTimeout(300);
const j1 = await job();
console.log('now yaw', j1.yaw);
for (let i = 0; i < 6; i++) { await p.mouse.down(); await p.waitForTimeout(90); await p.mouse.up(); await p.waitForTimeout(300); }
const j2 = await job();
console.log('fired', JSON.stringify({ mag: j2.mag, kills: j2.kills, daisy: j2.daisyKills, score: j2.score, enemies: j2.enemies, hp: j2.hp, hostD: j2.hostD }));
await b.close();
