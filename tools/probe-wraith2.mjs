import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://localhost:4173/?auto=1');
await p.waitForFunction(() => window.__game?.state === 'playing', null, { timeout: 15000 });
await p.evaluate(() => {
  const g = window.__game;
  g.spawnEnemy('wraith', g.player.x + 200, g.player.y);
  const e = g.enemies[g.enemies.length - 1];
  g.enemies.forEach((o) => { if (o !== e) o.alive = false; });
});
for (let i = 0; i < 6; i++) {
  await p.waitForTimeout(400);
  const s = await p.evaluate(() => {
    const g = window.__game;
    const e = g.enemies.find((o) => o.kind === 'wraith');
    const d = Math.hypot(e.x - g.player.x, e.y - g.player.y);
    return { state: e.state, sees: g.canSee(e), d: Math.round(d), dashT: e.dashT.toFixed(2), cd: e.dashCd.toFixed(2), hp: e.hp };
  });
  console.log(i, JSON.stringify(s));
}
await b.close();