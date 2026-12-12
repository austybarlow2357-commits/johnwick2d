import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => { if (m.type() === 'error' || m.text().includes('JOB')) console.log('CONSOLE:', m.text()); });
page.on('pageerror', (e) => console.log('PAGEERROR:', String(e)));

await page.goto('http://127.0.0.1:4173/unity/');
await page.waitForFunction(() => window.__job && JSON.parse(window.__job).phase === 'play', null, { timeout: 120000 });
await page.mouse.click(640, 360);
await page.waitForTimeout(500);
await page.evaluate(() => { window.__tf_getblade = true; });
await page.waitForTimeout(1500);
const j = await page.evaluate(() => JSON.parse(window.__job));
console.log('phase', j.phase, 'hasBlade', j.hasBlade, 'bladed', j.bladed, 'mag', j.mag, 'hp', j.hp);
const raw = await page.evaluate(() => window.__job.includes('hasBlade'));
console.log('publishes hasBlade:', raw);
await browser.close();