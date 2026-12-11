import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
p.on('pageerror', (e) => errs.push(String(e).slice(0, 140)));
p.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 140)));
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state !== 'title', null, { timeout: 15000 }).catch(() => {});
for (let i = 0; i < 8; i++) {
  await p.waitForTimeout(8000);
  const s = await p.evaluate(() => {
    const g = window.__game;
    return {
      state: g.state, room: g.roomIndex, name: g.room?.name,
      fps: window.__fps, errors: (window.__errors ?? []).length,
      px: Math.round(g.player?.x ?? -1), py: Math.round(g.player?.y ?? -1),
      alive: g.player?.alive, enemies: (g.enemies ?? []).filter((e) => e.alive).length,
    };
  });
  console.log(i, JSON.stringify(s));
  await p.screenshot({ path: `shots/hunt-${i}.png` });
}
console.log('PAGEERRS', JSON.stringify(errs.slice(0, 6)));
await b.close();