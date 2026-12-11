import { chromium } from 'playwright';
// Touch probe for THE JOB: virtual stick on the page's left zone moves the player.
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const ctx = await b.newContext({ viewport: { width: 860, height: 420 }, hasTouch: true });
const p = await ctx.newPage();
await p.goto('http://localhost:4173/unity/', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__jobState && window.__jobState.phase, null, { timeout: 120000 });
for (const phase of ['intro', 'play']) {
  await p.waitForFunction((ph) => window.__jobState && window.__jobState.phase === ph, phase, { timeout: 60000 });
}
// On a touch device the game runs unlocked: the stick IS the pointer.
const cdp = await ctx.newCDPSession(p);
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
  type,
  touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
});
const before = await p.evaluate(() => ({ x: window.__jobState.px, z: window.__jobState.pz }));
await touch('touchStart', 150, 300);
await touch('touchMove', 250, 300);
await p.waitForTimeout(900);
await p.screenshot({ path: 'shots/job-touch-stick.png' });
const mid = await p.evaluate(() => ({ tmx: window.__tmx, locked: window.__jobState.locked }));
await touch('touchEnd', 0, 0);
const after = await p.evaluate(() => ({ x: window.__jobState.px, z: window.__jobState.pz }));
const moved = Math.hypot(after.x - before.x, after.z - before.z);
console.log(JSON.stringify({ mid, moved: +moved.toFixed(1), before, after }));
await b.close();