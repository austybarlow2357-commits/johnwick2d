import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
await p.goto('http://localhost:4173/unity/');
for (let i = 0; i < 20; i++) await p.waitForTimeout(1000);
console.log(await p.evaluate(() => ({
  bar: document.querySelector('#unity-progress-bar-full')?.style.width,
  loadingShown: getComputedStyle(document.querySelector('#unity-loading-container')).display,
  canvasW: document.querySelector('canvas')?.width,
  canvasH: document.querySelector('canvas')?.height,
  warn: document.querySelector('#unity-warning')?.textContent?.slice(0, 120),
})));
await b.close();
