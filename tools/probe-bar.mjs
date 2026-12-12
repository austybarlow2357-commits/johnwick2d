import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
await p.goto('http://127.0.0.1:4173/?auto=1');
await p.waitForFunction(() => window.__game?.state === 'playing');
const r = await p.evaluate(() => {
  const g = window.__game;
  g.enemies.length = 0;
  g.spawnEnemyFor('shield', 400, 400, 0);
  const e = g.enemies[0];
  e.hp = e.maxHp * 0.5;
  g.draw();
  const a = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
  e.hp = e.maxHp;
  g.draw();
  const c = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
  const W = g.canvas.width;
  let changed8 = 0; const samples = [];
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.abs(a[i]-c[i]) + Math.abs(a[i+1]-c[i+1]) + Math.abs(a[i+2]-c[i+2]);
    if (d > 8) changed8++;
    if (d > 24 && samples.length < 6) {
      const px = (i/4) % W, py = Math.floor((i/4)/W);
      samples.push({ px, py, bar: [a[i],a[i+1],a[i+2]], whole: [c[i],c[i+1],c[i+2]] });
    }
  }
  return { changed8, samples };
});
console.log(JSON.stringify(r, null, 1));
await b.close();
