import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 800, height: 600 } });
const logs = [];
p.on('console', m => logs.push(m.text()));
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(2500);
const out = await p.evaluate(async () => {
  const img = await new Promise((res) => { const i = new Image(); i.onload = () => res('ok'); i.onerror = () => res('err'); i.src = 'tex/wood2.png'; });
  return { img, floor: !!window.__game?.room?.floorCanvas };
});
console.log(JSON.stringify(out), logs.slice(0, 5).join(' | '));
await b.close();
