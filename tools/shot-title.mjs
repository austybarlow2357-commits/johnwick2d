import { chromium } from 'playwright';
// Title-screen shot: verify the volume slider renders where expected.
const url = process.argv[2] ?? 'http://127.0.0.1:4173/';
const out = process.argv[3] ?? 'shots/title-volume.png';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
await p.goto(url, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state === 'title', null, { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(900);
await p.screenshot({ path: out });
console.log('title shot ->', out);
await b.close();