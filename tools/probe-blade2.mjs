import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('PAGEERR', String(e).slice(0, 160)));

await page.goto('http://127.0.0.1:4173/unity/', { waitUntil: 'domcontentloaded' });
const job = () => page.evaluate(() => (window.__job ? JSON.parse(window.__job) : null));
for (let i = 0; i < 60; i++) { const j = await job(); if (j?.phase === 'play') break; await page.waitForTimeout(500); }
await page.mouse.click(640, 360);
for (let i = 0; i < 30; i++) { const j = await job(); if (j?.locked) break; await page.waitForTimeout(300); }

for (const wait of [500, 3000, 5000, 8000, 12000]) {
  await page.waitForTimeout(wait);
  const j = await job();
  console.log(`t+${wait}ms  player(${j.px},${j.pz})  hostD=${j.hostD}  hostX=${j.hostX} hostZ=${j.hostZ}  enemies=${j.enemies}`);
  console.log('  hosts:', JSON.stringify(j.hosts));
}
await browser.close();