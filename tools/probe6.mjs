import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game?.enemies?.length > 0, null, { timeout: 8000 }).catch(()=>{});
await p.waitForTimeout(300);
// Find game's world->screen so we aim correctly
const api = await p.evaluate(() => {
  const g = window.__game;
  return Object.keys(g).filter(k => typeof g[k]==='function' && /screen|world|cam|toS/i.test(k));
});
console.log('CAM FUNCS', JSON.stringify(api));
// aim at enemy0 screen pos via the game's own transform
const target = await p.evaluate(() => {
  const g = window.__game; const e = g.enemies[0];
  // common: g.cam exists with x,y; screen = (world - cam)*scale + center
  return { ex:e.x, ey:e.y, camx: g.cam?.x, camy: g.cam?.y, scale: g.scale ?? g.cam?.scale, vw:g.vw, vh:g.vh };
});
console.log('TARGET', JSON.stringify(target));
// just fire in the direction of the enemy using mouse; compute screen offset assuming player-centered camera
await p.mouse.move(640, 360);
await p.mouse.down(); await p.waitForTimeout(2600); await p.mouse.up();
await p.waitForTimeout(300);
const after = await p.evaluate(() => { const g=window.__game; return { kills:g.kills, score:g.score, alive:g.enemies.filter(e=>e.alive).length, ehp:g.enemies.map(e=>e.hp) }; });
console.log('AFTER', JSON.stringify(after));
await b.close();
