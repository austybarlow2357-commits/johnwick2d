import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
p.on('console', (m) => console.log('PAGE:', m.type(), m.text()));
p.on('pageerror', (e) => console.log('ERR:', e.message));
await p.goto('http://localhost:4173/');
await p.waitForTimeout(2500);
console.log('state', await p.evaluate(() => window.__game?.state));
await b.close();
