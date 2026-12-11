import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
for (const s of ['1', '2', '3', '5', '8', '11', '17', '23']) {
  await page.goto(`http://127.0.0.1:4173/?auto=1&seed=${s}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !document.getElementById('boot'));
  await page.waitForTimeout(300);
  const res = await page.evaluate(async () => {
    const g = window.__game;
    const p = g.player;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    g.enemies.length = 0;
    g.combo = 0; g.comboT = 0; g.streakN = 0; g.streakT = 0; g.streak = null;
    g.room.pendingSpawns.length = 0;
    g.room.waveTimer = 999;
    const out = [];
    for (let i = 0; i < 3; i++) {
      g.spawnEnemyFor('gunner', p.x + 150, p.y, Math.PI);
      const e = g.enemies[g.enemies.length - 1];
      g.damageEnemy(e, 99999, 0);
      await wait(200);
      out.push(g.streak ? g.streak.title : null);
    }
    g.streakT = 0.01;
    await wait(120);
    g.spawnEnemyFor('gunner', p.x + 150, p.y, Math.PI);
    g.damageEnemy(g.enemies[g.enemies.length - 1], 99999, 0);
    return { calls: out, afterGap: g.streakN };
  });
  console.log(`seed=${s}`, JSON.stringify(res));
}
await browser.close();
