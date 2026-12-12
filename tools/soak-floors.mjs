// Walk every biome: jump the run to each floor, fight a while, collect errors.
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
p.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 160)));
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state === 'playing', null, { timeout: 15000 });
for (const idx of [0, 3, 6, 9, 12, 15, 18, 21]) {
  await p.evaluate((i) => {
    const g = window.__game;
    g.roomIndex = i;
    g.newRoom(true);
  }, idx);
  await p.waitForTimeout(5000);
  const s = await p.evaluate(() => {
    const g = window.__game;
    return {
      room: g.roomIndex, biome: g.room.biome.id, weather: g.room.biome.weather ?? null,
      fps: window.__fps, errors: (window.__errors ?? []).length,
      alive: (g.enemies ?? []).filter((e) => e.alive).length,
    };
  });
  console.log(idx, JSON.stringify(s));
}
console.log('PAGEERRS', JSON.stringify(errs.slice(0, 6)));
await b.close();
