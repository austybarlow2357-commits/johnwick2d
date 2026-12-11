import { chromium } from 'playwright';
// THE JOB (3D) end-screen shot with a NEW BEST celebration.
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
await p.goto('http://127.0.0.1:4173/?mode=snipe', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state === 'snipe', null, { timeout: 15000 });
await p.waitForTimeout(800);
await p.evaluate(() => {
  const g = window.__game;
  const s = g.snipe;
  s.score = 5150;
  s.best = 5150;
  s.newBest = true;
  s.kills = 23;
  s.daisyKills = 4;
  s.bestCombo = 11;
  s.waveIndex = 5;
  s.phase = 'done';
  s.phaseT = 2;
});
await p.waitForTimeout(600);
await p.screenshot({ path: 'shots/job3d-newbest.png' });
console.log('job3d shot -> shots/job3d-newbest.png');
await b.close();