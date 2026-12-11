import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://127.0.0.1:4173/unity/', { waitUntil: 'domcontentloaded' });
const job = () => page.evaluate(() => (window.__job ? JSON.parse(window.__job) : null));
for (let i = 0; i < 60; i++) { const j = await job(); if (j?.phase === 'play') break; await page.waitForTimeout(500); }
await page.mouse.click(640, 360);
for (let i = 0; i < 30; i++) { const j = await job(); if (j?.locked) break; await page.waitForTimeout(300); }
let vx = 640, streak = 0;
await page.keyboard.down('KeyW'); // walk toward them; they walk toward us
for (let i = 0; i < 40 && streak < 2; i++) {
  const j = await job();
  let info = {};
  if (j && j.hosts.length > 0) {
    let best = null, bd = 1e9;
    for (const h of j.hosts) {
      const d = (h.x - j.px) ** 2 + (h.z - j.pz) ** 2;
      if (d < bd) { bd = d; best = h; }
    }
    if (best) {
      const sy = Math.sin((j.yaw * Math.PI) / 180);
      const cy = Math.cos((j.yaw * Math.PI) / 180);
      const ex = best.x - j.px, ez = best.z - j.pz;
      const depth = ex * sy + ez * cy;
      const right = ex * cy - ez * sy;
      const want = depth > 1 ? Math.atan2(right, depth) : Math.sign(right || 1) * Math.PI / 2;
      let dyaw = want * 180 / Math.PI;
      while (dyaw > 180) dyaw -= 360;
      while (dyaw < -180) dyaw += 360;
      const px = Math.max(-1700, Math.min(1700, dyaw / 0.11));
      await page.mouse.move(vx + px, 360);
      vx += px;
      info = { dist: +Math.sqrt(bd).toFixed(1), err: +dyaw.toFixed(1) };
    }
  }
  await page.waitForTimeout(40);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.up();
  await page.waitForTimeout(220);
  const cur = await job();
  if (cur) streak = cur.streakN;
  if (i % 5 === 4) await page.keyboard.press('KeyR');
  if (i % 4 === 0 || streak >= 2) console.log(i, JSON.stringify({ ...info, yaw: cur?.yaw, kills: cur?.kills, daisy: cur?.daisyKills, streak: cur?.streakN, mag: cur?.mag, enemies: cur?.enemies, hp: cur?.hp }));
}
await page.keyboard.up('KeyW');
console.log('FINAL streak', streak, 'kills', (await job())?.kills);
await browser.close();
