import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('boot'));
const out = await page.evaluate(async () => {
  const g = window.__game;
  const p = g.player;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  g.enemies.length = 0; g.combo = 0; g.comboT = 0;
  g.streakN = 0; g.streakT = 0; g.streak = null;
  g.room.pendingSpawns.length = 0; g.room.waveTimer = 999;
  const log = [];
  const snap = (tag) => log.push({ tag, kills: g.kills, streakN: g.streakN, streakT: +g.streakT.toFixed(2), enemies: g.enemies.length, alive: g.enemies.filter(e=>e.alive).length, pending: g.room.pendingSpawns.length, waveTimer: +g.room.waveTimer.toFixed(1), bullets: g.bullets.length, cleared: g.room.cleared, hitStop: +g.hitStop.toFixed(2), timeScale: +g.timeScale.toFixed(2) });
  snap('init');
  for (let i = 0; i < 3; i++) {
    g.spawnEnemyFor('gunner', p.x + 150, p.y, Math.PI);
    const e = g.enemies[g.enemies.length - 1];
    g.damageEnemy(e, 99999, 0);
    snap(`kill${i}`);
    await wait(200);
    snap(`after${i}`);
  }
  return log;
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
