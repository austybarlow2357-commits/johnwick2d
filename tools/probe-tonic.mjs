import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://127.0.0.1:4173/?auto=1');
await p.waitForFunction(() => window.__game?.state === 'playing', null, { timeout: 15000 });
const out = await p.evaluate(() => {
  const g = window.__game;
  const pl = g.player;
  pl.aim = 0;
  pl.meleeAngle = 0;
  const spawn = () => {
    g.spawnEnemy('rusher', pl.x + 60, pl.y);
    const n = g.enemies[g.enemies.length - 1];
    n.x = pl.x + 24;
    n.y = pl.y;
    return n;
  };
  const e = spawn();
  const before = e.hp;
  g.doMeleeHit();
  const dist = Math.hypot(e.x - pl.x, e.y - pl.y);
  const ang = Math.atan2(e.y - pl.y, e.x - pl.x);
  return { before, after: e.hp, dist, ang, alive: e.alive, meleeT: pl.meleeT };
});
console.log(JSON.stringify(out));
await b.close();