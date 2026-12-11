import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state !== 'title', null, { timeout: 15000 }).catch(() => {});
await p.evaluate(() => { const g = window.__game; g.roomIndex = 1; g.newRoom(true); g.state = 'playing'; });
await p.waitForTimeout(500);
console.log(await p.evaluate(() => {
  const r = window.__game.room;
  return JSON.stringify(r.props.filter(p => p.kind === 'stool' || p.kind === 'sofa').slice(0, 6).map(p => ({ k: p.kind, tint: p.tint, x: Math.round(p.x), y: Math.round(p.y) })));
}));
await b.close();
