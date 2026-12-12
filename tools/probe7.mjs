import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('console', (m) => { const t = m.text(); if (!/memorysetup|UnityMemory|Configuration|GL Driver/.test(t)) console.log('C', t.slice(0, 130)); });
p.on('pageerror', (e) => console.log('PE', String(e).slice(0, 130)));
await p.goto('http://localhost:4173/unity/', { waitUntil: 'commit' });
console.log('committed at', Date.now() % 100000);
for (let i = 0; i < 90; i++) {
  const j = await p.evaluate(() => window.__job ? JSON.parse(window.__job) : null);
  if (j?.phase === 'play') { console.log('play at', i); break; }
  if (i === 39) console.log('never; last job:', JSON.stringify(j)?.slice(0, 80));
  await p.waitForTimeout(1000);
}
await b.close();
