import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('boot'));
await page.waitForTimeout(400);
const res = await page.evaluate(async () => {
  const g = window.__game;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = [];
  g.leaveRoom();
  for (let i = 0; i < 8; i++) {
    await wait(80);
    log.push({ t: i * 80, fade: +g.roomFadeT.toFixed(3), swap: g.roomSwap, room: g.roomIndex, state: g.state, hitStop: +(g.hitStop ?? 0).toFixed(3) });
  }
  return log;
});
console.log(JSON.stringify(res, null, 1));
await browser.close();
