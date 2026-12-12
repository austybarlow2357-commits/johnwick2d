import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('PE', String(e).slice(0, 120)));
await p.goto('http://localhost:4173/unity/');
for (let i = 0; i < 40; i++) {
  const j = await p.evaluate(() => window.__job ? JSON.parse(window.__job) : null);
  if (j?.phase === 'play') { console.log('play at', i); break; }
  await p.waitForTimeout(1000);
}
await p.mouse.click(640, 360);
await p.waitForTimeout(400);
const locked = await p.evaluate(() => { const j = window.__job && JSON.parse(window.__job); return j ? j.locked : 'no-job'; });
console.log('locked', locked);
await p.evaluate(() => { window['__tf_~sidearm'] = true; });
await p.waitForTimeout(1200);
const j = await p.evaluate(() => window.__job ? JSON.parse(window.__job) : null);
console.log('sidearm', j?.sidearm, 'ammo', j?.sideAmmo);
await b.close();
