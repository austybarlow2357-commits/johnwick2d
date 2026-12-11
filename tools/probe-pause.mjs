import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
for (const [w, h, name] of [[1280, 720, 'pause-wide'], [420, 760, 'pause-narrow']]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !document.getElementById('boot'));
  await page.evaluate(() => { const g = window.__game; g.score = 4820; g.kills = 17; g.bestCombo = 6; g.runTime = 194; g.roomIndex = 3; });
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `shots/probe-${name}.png` });
  await page.close();
}
await browser.close();
console.log('ok');
