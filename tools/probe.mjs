import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type()+': '+m.text()); });
p.on('pageerror', e => errs.push('PAGEERROR: '+e.message));
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.state !== 'title', null, { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(600);
// play a bit: move + shoot
await p.keyboard.down('KeyD'); await p.waitForTimeout(700); await p.keyboard.up('KeyD');
await p.keyboard.down('KeyS'); await p.waitForTimeout(500); await p.keyboard.up('KeyS');
await p.mouse.move(640, 360);
await p.mouse.down(); await p.waitForTimeout(400); await p.mouse.up();
await p.waitForTimeout(800);
const snap = await p.evaluate(() => {
  const g = window.__game;
  return { state: g.state, room: g.roomIndex, name: g.room?.name, enemies: g.enemies?.length, hp: g.player?.hp, score: g.score };
});
console.log('SNAP', JSON.stringify(snap));
console.log('ERRORS', errs.length ? errs.join('\n') : 'none');
await b.close();
