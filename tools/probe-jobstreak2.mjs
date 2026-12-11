import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://127.0.0.1:4173/unity/', { waitUntil: 'domcontentloaded' });
const job = () => page.evaluate(() => (window.__job ? JSON.parse(window.__job) : null));
for (let i = 0; i < 60; i++) { const j = await job(); if (j?.phase === 'play') break; await page.waitForTimeout(500); }
await page.mouse.click(640, 360);
for (let i = 0; i < 30; i++) { const j = await job(); if (j?.locked) break; await page.waitForTimeout(300); }

// Aim at the nearest host with full-strength turns and watch what happens.
for (let i = 0; i < 8; i++) {
  const j = await job();
  if (!j || j.hosts.length === 0) { console.log(i, 'no hosts'); break; }
  const sorted = [...j.hosts].sort((a, b) => ((a.x - j.px) ** 2 + (a.z - j.pz) ** 2) - ((b.x - j.px) ** 2 + (b.z - j.pz) ** 2));
  const best = sorted[0];
  const sy = Math.sin((j.yaw * Math.PI) / 180);
  const cy = Math.cos((j.yaw * Math.PI) / 180);
  const ex = best.x - j.px, ez = best.z - j.pz;
  const depth = ex * sy + ez * cy;
  const right = ex * cy - ez * sy;
  const want = depth > 1 ? Math.atan2(right, depth) : Math.sign(right || 1) * Math.PI / 2;
  let dyaw = want * 180 / Math.PI;
  while (dyaw > 180) dyaw -= 360;
  while (dyaw < -180) dyaw += 360;
  const px = Math.max(-700, Math.min(700, dyaw / 0.11));
  const yawBefore = j.yaw;
  await page.mouse.move(640 + px, 360);
  await page.waitForTimeout(150);
  const j2 = await job();
  await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up();
  await page.waitForTimeout(300);
  const j3 = await job();
  console.log(i, JSON.stringify({
    yawBefore, yawAfter: j2.yaw, wantDeg: +dyaw.toFixed(1), dist: +Math.hypot(ex, ez).toFixed(1),
    host: { x: +best.x.toFixed(1), z: +best.z.toFixed(1) }, me: { x: +j.px.toFixed(1), z: +j.pz.toFixed(1) },
    kills: j3.kills, daisy: j3.daisyKills, mag: j3.mag, enemies: j3.enemies,
  }));
}
await browser.close();
