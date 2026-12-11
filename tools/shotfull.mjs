import { chromium } from 'playwright';
// Whole-floor plan shot at the photo's framing: forces the camera to zoom the
// room to fit, no pan — the reference photo shows the entire plan.
const url = process.argv[2] ?? 'http://127.0.0.1:4173/?auto=1';
const out = process.argv[3] ?? 'shots/fullroom.png';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 2000, height: 1430 } });
await p.goto(url, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state !== 'title', null, { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(700);
await p.evaluate(() => {
  const g = window.__game;
  g.roomIndex = 0;
  g.newRoom(true);
  g.state = 'playing';
});
await p.waitForTimeout(600);
await p.evaluate(() => {
  const g = window.__game;
  const cam = g.camera;
  const orig = cam.apply.bind(cam);
  cam.apply = (ctx, dpr) => {
    const r = g.room;
    if (r) {
      cam.zoom = Math.min(2000 / r.w, 1430 / r.h) * 0.985;
      cam.cx = r.w / 2;
      cam.cy = r.h / 2;
      cam.shakeX = 0; cam.shakeY = 0;
    }
    orig(ctx, dpr);
  };
});
await p.waitForTimeout(900);
await p.screenshot({ path: out });
console.log('shot', out);
await b.close();
