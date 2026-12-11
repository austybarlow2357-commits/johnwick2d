import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state !== 'title', null, { timeout: 15000 }).catch(async () => { await p.keyboard.press('Space'); });
await p.waitForTimeout(600);
const spots = [[0.5, 120, 'n'], [140, 0.5, 'w'], [0.5, 0.88, 's'], [0.26, 200, 'door']];
for (const [fx, fy, name] of spots) {
  await p.evaluate(([fx, fy]) => {
    const g = window.__game;
    g.player.x = g.room.w * fx;
    g.player.y = g.room.h * fy;
    g.camera.cx = g.player.x;
    g.camera.cy = g.player.y;
  }, [fx, fy]);
  await p.waitForTimeout(500);
  await p.screenshot({ path: `shots/edge-${name}.png` });
  console.log('shot', name);
}
await b.close();
