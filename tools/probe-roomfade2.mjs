import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('boot'));
await page.waitForFunction(() => window.__game?.state === 'playing');
const res = await page.evaluate(async () => {
  const g = window.__game;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = [];
  const room0 = g.roomIndex;
  g.leaveRoom();
  const started = g.roomFadeT;
  for (let i = 0; i < 5; i++) {
    await wait(60);
    log.push({ fade: +g.roomFadeT.toFixed(3), swap: g.roomSwap, room: g.roomIndex, state: g.state });
  }
  return { room0, started, log };
});
console.log(JSON.stringify(res, null, 1));
await browser.close();
