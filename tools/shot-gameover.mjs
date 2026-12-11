import { chromium } from 'playwright';
// Game-over shot with a NEW BEST celebration.
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state === 'playing', null, { timeout: 15000 });
await p.evaluate(() => {
  const g = window.__game;
  g.score = 4242;
  g.kills = 17;
  g.roomsCleared = 3;
  g.bestCombo = 9;
  g.runTime = 245;
  g.player.hp = 0;
  g.player.alive = false;
  g.newBest = true;
  g.best = 4242;
  g.careerRuns = 14;
  g.careerKills = 387;
  g.careerDeepest = 7;
  g.state = 'gameover';
  g.gameOverT = 2;
});
await p.waitForTimeout(600);
await p.screenshot({ path: 'shots/gameover-newbest.png' });
console.log('gameover shot -> shots/gameover-newbest.png');
await b.close();