import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
await p.goto('http://127.0.0.1:4173/?auto=1');
await p.waitForFunction(() => window.__game?.state === 'playing', null, { timeout: 15000 });
const out = await p.evaluate(async () => {
  const g = window.__game;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  g.room.props = [];
  g.spawnEnemy('sentinel', g.player.x + 300, g.player.y);
  const s = g.enemies[g.enemies.length - 1];
  s.x = g.player.x + 300;
  s.y = g.player.y;
  s.face = Math.PI;
  const d0 = Math.hypot(g.player.x - s.x, g.player.y - s.y);
  const cs0 = g.canSee(s);
  const los0 = g.hasLOS(s, g.player.x, g.player.y);
  const angTo = Math.atan2(g.player.y - s.y, g.player.x - s.x);
  const diff = Math.abs(((s.face - angTo + Math.PI) % (Math.PI * 2)) - Math.PI);
  await wait(400);
  return {
    d0, cs0, los0, angTo, face0: s.face, diff, fov: s.fov,
    after: { d: Math.hypot(g.player.x - s.x, g.player.y - s.y), face: s.face, st: s.state, cs: g.canSee(s) },
  };
});
console.log(JSON.stringify(out, null, 1));
await b.close();