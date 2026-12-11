import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('boot'));
await page.waitForTimeout(400);
const res = await page.evaluate(() => {
  const g = window.__game;
  const p = g.player;
  g.enemies.length = 0;
  g.room.pendingSpawns.length = 0;
  g.room.waveTimer = 999;
  const out = [];
  for (const d of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    g.spawnEnemyFor('gunner', p.x + Math.cos(d) * 150, p.y + Math.sin(d) * 150, d + Math.PI);
    const e = g.enemies[g.enemies.length - 1];
    const before = e.hp;
    g.damageEnemy(e, 99999, 0);
    out.push({ d, dist: Math.hypot(e.x - p.x, e.y - p.y), before, after: e.hp, alive: e.alive });
  }
  return out;
});
console.log(JSON.stringify(res, null, 1));
await browser.close();
