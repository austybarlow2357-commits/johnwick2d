import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
await p.goto('http://localhost:4173/unity/');
for (let i = 0; i < 40; i++) {
  const j = await p.evaluate(() => window.__job ? JSON.parse(window.__job) : null);
  console.log(i, j ? j.phase : 'null');
  if (j?.phase === 'play') break;
  await p.waitForTimeout(1000);
}
await b.close();
