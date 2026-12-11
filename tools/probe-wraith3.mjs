import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://localhost:4173/?auto=1');
await p.waitForFunction(() => window.__game?.state === 'playing', null, { timeout: 15000 });
// Park the wraith right beside the player, in the open.
const d0 = await p.evaluate(() => {
  const g = window.__game;
  g.spawnEnemy('wraith', g.player.x + 90, g.player.y);
  const e = g.enemies[g.enemies.length - 1];
  g.enemies.forEach((o) => { if (o !== e) o.alive = false; });
  e.dashCd = 0.1;
  return Math.round(Math.hypot(e.x - g.player.x, e.y - g.player.y));
});
await p.waitForTimeout(900);
const s = await p.evaluate(() => {
  const g = window.__game;
  const e = g.enemies.find((o) => o.kind === 'wraith');
  return { state: e.state, sees: g.canSee(e), d: Math.round(Math.hypot(e.x - g.player.x, e.y - g.player.y)), cd: e.dashCd.toFixed(2) };
});
console.log('d0', d0, '->', JSON.stringify(s), s.d < d0 - 30 ? 'BLINK OK' : 'NO BLINK');
await b.close();