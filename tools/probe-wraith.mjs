import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://localhost:4173/?auto=1');
await p.waitForFunction(() => window.__game?.state === 'playing', null, { timeout: 15000 });
const spawn = await p.evaluate(() => {
  const g = window.__game;
  g.spawnEnemy('wraith', g.player.x + 200, g.player.y);
  const e = g.enemies[g.enemies.length - 1];
  g.enemies.forEach((o) => { if (o !== e) o.alive = false; });
  return { kind: e.kind, dashCd: e.dashCd, d0: Math.round(Math.hypot(e.x - g.player.x, e.y - g.player.y)) };
});
await p.waitForTimeout(1500);
const state = await p.evaluate(() => {
  const g = window.__game;
  const e = g.enemies.find((o) => o.kind === 'wraith');
  return e ? { alive: e.alive, dashCd: e.dashCd, d: Math.round(Math.hypot(e.x - g.player.x, e.y - g.player.y)) } : null;
});
console.log('spawn', JSON.stringify(spawn), '->', JSON.stringify(state));
await p.screenshot({ path: 'shots/wraith.png' });
await b.close();