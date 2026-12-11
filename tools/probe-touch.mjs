import { chromium } from 'playwright';
// Touch controls probe: virtual stick moves, right half aims+fires, buttons work.
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const ctx = await b.newContext({ viewport: { width: 420, height: 860 }, hasTouch: true });
const p = await ctx.newPage();
await p.goto('http://localhost:5175/', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state === 'title', null, { timeout: 15000 });
// Tap THE RUN button (first title button centre).
const btn = await p.evaluate(() => {
  const r = window.__game.titleButtons()[0];
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
});
await p.touchscreen.tap(btn.x, btn.y);
await p.waitForFunction(() => window.__game.state === 'playing', null, { timeout: 15000 });

const cdp = await ctx.newCDPSession(p);
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
  type,
  touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
});

// --- stick: hold left half and drag right ---
const x0 = await p.evaluate(() => window.__game.player.x);
await touch('touchStart', 110, 500);
await touch('touchMove', 166, 500);
await p.waitForTimeout(500);
const x1 = await p.evaluate(() => window.__game.player.x);
await p.screenshot({ path: 'shots/touch-stick.png' });
await touch('touchEnd', 0, 0);

// --- right half: aim + fire ---
const aim0 = await p.evaluate(() => window.__game.player.aim);
await touch('touchStart', 320, 300);
await p.waitForTimeout(400);
const firing = await p.evaluate(() => window.__game.input.touchFiring && window.__game.input.aimActive);
await touch('touchEnd', 0, 0);

// --- DASH button ---
const dashBtn = await p.evaluate(() => {
  const d = window.__game.input.touchButtons().find((b) => b.id === 'dash');
  return { x: d.x, y: d.y };
});
await touch('touchStart', dashBtn.x, dashBtn.y);
await p.waitForTimeout(120);
const dashed = await p.evaluate(() => window.__game.player.dashT > 0);
await p.screenshot({ path: 'shots/touch-buttons.png' });
await touch('touchEnd', 0, 0);

console.log(JSON.stringify({ movedRight: x1 > x0 + 20, aimFiring: firing, dashed, aim0 }, null, 1));

// --- pause button: II pauses, II again resumes ---
const pauseBtn = await p.evaluate(() => {
  const b = window.__game.input.touchButtons().find((b) => b.id === 'pause');
  return { x: b.x, y: b.y };
});
await touch('touchStart', pauseBtn.x, pauseBtn.y);
await p.waitForTimeout(120);
await touch('touchEnd', 0, 0);
await p.waitForTimeout(120);
const paused = await p.evaluate(() => window.__game.state);
await p.screenshot({ path: 'shots/touch-paused.png' });
await touch('touchStart', pauseBtn.x, pauseBtn.y);
await p.waitForTimeout(120);
await touch('touchEnd', 0, 0);
await p.waitForTimeout(120);
const resumed = await p.evaluate(() => window.__game.state);
console.log(JSON.stringify({ paused, resumed }));
await b.close();