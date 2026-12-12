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
  let found = 0;
  let tica = 0;
  for (let i = 0; i < 40; i++) {
    const before = g.pickups.length;
    g.spawnEnemyFor('gunner', pl.x + 300 + Math.random() * 60, pl.y + Math.random() * 120 - 60, Math.PI);
    const e = g.enemies[g.enemies.length - 1];
    e.hp = 0;
    g.killEnemy(e, 0);
    // Collect anything the dead left: guns only, to test the sidearm drop.
    for (const k of g.pickups.slice(before)) {
      if (k.kind === 'weapon') {
        found++;
        if (k.weaponId === 'tica') tica++;
      }
    }
  }
  return { found, tica, katana: pl.katana, pickups: g.pickups.length };
});
console.log(JSON.stringify(out));
await b.close();