import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: process.argv[2] === 'port' ? 420 : 860, height: process.argv[2] === 'port' ? 860 : 420 } });
await p.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state === 'title', null, { timeout: 15000 });
await p.waitForTimeout(900);
await p.screenshot({ path: 'shots/title-mobile-' + (process.argv[2] === 'port' ? 'port' : 'land') + '.png' });
console.log('mobile title -> shots/title-mobile-' + (process.argv[2] === 'port' ? 'port' : 'land') + '.png');
await b.close();
