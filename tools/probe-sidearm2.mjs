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
  let sidearm = null;
  let dropped = 0;
  for (let i = 0; i < 80 && !sidearm; i++) {
    const before = g.pickups.length;
    g.spawnEnemyFor('gunner', pl.x + 300 + Math.random() * 60, pl.y + Math.random() * 120 - 60, Math.PI);
    const e = g.enemies[g.enemies.length - 1];
    e.hp = 0;
    g.killEnemy(e, 0);
    dropped += g.pickups.length - before;
    sidearm = g.pickups.slice(before).find((k) => k.kind === 'weapon' && k.weaponId === 'tica') ?? null;
  }
  if (!sidearm) return { sidearm: false, dropped };
  g.collect(sidearm);
  return { sidearm: true, dropped, katana: pl.katana, slots: pl.weapons.length, held: pl.weapons.some((w) => w.def.id === 'tica'), weapons: pl.weapons.map((w) => w.id) };
});
console.log(JSON.stringify(out));
await b.close();
