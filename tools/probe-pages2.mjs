import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage();
p.on('pageerror', (e) => console.log('PAGEERR', String(e).slice(0, 120)));
await p.goto('https://austybarlow2357-commits.github.io/johnwick2d/unity/', { waitUntil: 'load' });
for (let i = 0; i < 40; i++) {
  const j = await p.evaluate(() => (window.__job ? JSON.parse(window.__job) : null)).catch(() => null);
  if (j?.phase === 'play') { console.log('LIVE PLAY', JSON.stringify({ phase: j.phase, wave: j.wave, px: Math.round(j.px) })); break; }
  await p.waitForTimeout(700);
}
const j = await p.evaluate(() => (window.__job ? JSON.parse(window.__job) : null)).catch(() => null);
console.log('FINAL', j ? j.phase : 'no __job');
await b.close();
