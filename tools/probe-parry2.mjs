import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game?.state === 'playing', null, { timeout: 15000 });
const out = await p.evaluate(() => {
  const g = window.__game;
  const pl = g.player;
  g.collect({ kind: 'katana', x: pl.x, y: pl.y, vx: 0, vy: 0, t: 0, value: 150 });
  const blade = pl.weapons.find((w) => w.def.blade);
  pl.slot = pl.weapons.indexOf(blade);
  g.room.props = [];
  g.bullets.length = 0;
  g.bullets.push({ x: pl.x + 26, y: pl.y, vx: -420, vy: 0, r: 4, dmg: 12, life: 1, from: 'enemy', pierce: 0, kind: 'enemy', hitIds: [], trail: 0 });
  pl.meleeT = 0.3;
  pl.meleeKind = 'sweep';
  pl.meleeAngle = 0;
  pl.meleeHit = true;
  const steps = [];
  for (let i = 0; i < 6; i++) {
    steps.push({
      open: g.parryOpen(g.bullets[0]?.x ?? -99, g.bullets[0]?.y ?? -99),
      meleeT: +pl.meleeT.toFixed(3),
      n: g.bullets.length,
      bx: g.bullets[0] ? Math.round(g.bullets[0].x - pl.x) : null,
      iFrames: +pl.iFrames.toFixed(2),
    });
    g.updateBullets(0.016);
    g.updatePlayer?.(0.016);
  }
  return { steps, parries: g.parries, hp: pl.hp };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
