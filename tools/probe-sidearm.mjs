import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
p.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)));
p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
await p.goto('http://localhost:4173/unity/');
for (let i = 0; i < 60; i++) {
  const j = await p.evaluate(() => window.__job ? JSON.parse(window.__job) : null);
  if (j?.phase === 'play') { console.log('phase play at', i); break; }
  await p.waitForTimeout(500);
  if (i === 59) console.log('never played, last:', JSON.stringify(j));
}
await p.mouse.click(640, 360);
await p.waitForTimeout(300);
const locked = await p.evaluate(() => { const j = window.__job && JSON.parse(window.__job); return j ? j.locked : 'no-job'; });
console.log('locked', locked);
await p.evaluate(() => { window['__tf_~sidearm'] = true; });
await p.waitForTimeout(1500);
const j = await p.evaluate(() => window.__job ? JSON.parse(window.__job) : null);
console.log('sidearm', j?.sidearm, 'ammo', j?.sideAmmo, 'phase', j?.phase, 'hp', j?.hp);
console.log('flag still set?', await p.evaluate(() => window['__tf_~sidearm']));
await b.close();
