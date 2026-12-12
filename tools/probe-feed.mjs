import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:4173/?auto=1');
await p.waitForFunction(() => window.__game?.state === 'playing');
const res = await p.evaluate(() => {
  const g = window.__game;
  g.enemies.forEach(o => { o.alive = false; });
  g.spawnEnemyFor('rusher', 200, 200, Math.PI);
  const r1 = g.enemies[g.enemies.length - 1];
  g.spawnEnemyFor('gunner', 300, 200, Math.PI);
  const r2 = g.enemies[g.enemies.length - 1];
  g.killEnemy(r1, 0);
  g.killEnemy(r2, 0);
  g.killFeed.forEach(k => { k.t = 3; });
  const before = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
  g.draw();
  const after = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
  let changed = 0;
  for (let i = 0; i < after.length; i += 4) {
    if (Math.abs(after[i] - before[i]) + Math.abs(after[i+1] - before[i+1]) + Math.abs(after[i+2] - before[i+2]) > 24) changed++;
  }
  return { changed, feed: g.killFeed.map(k => k.name), state: g.state, vw: g.vw };
});
console.log(JSON.stringify(res));
await b.close();
