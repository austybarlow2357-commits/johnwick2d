import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
p.on('pageerror', e => errs.push('PAGEERROR: '+e.message));
p.on('console', m => { if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });
await p.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(900);
await p.evaluate(() => window.__game.startRun?.() ?? (window.__game.state='playing'));
await p.waitForTimeout(500);
// bot: wander + shoot for ~25s
const t0 = Date.now();
const keys = ['KeyW','KeyA','KeyS','KeyD'];
let i=0;
while (Date.now()-t0 < 25000) {
  const k = keys[i++ % keys.length];
  await p.keyboard.down(k);
  await p.mouse.move(300+Math.random()*700, 200+Math.random()*300);
  if (i%2===0){ await p.mouse.down(); await p.waitForTimeout(180); await p.mouse.up(); }
  await p.waitForTimeout(380);
  await p.keyboard.up(k);
}
const snap = await p.evaluate(() => { const g = window.__game; return { state: g.state, floor: g.floorIndex, room: g.roomIndex, name: g.room?.name, enemies: g.enemies?.length, hp: g.player?.hp, score: g.score, kills: g.kills }; });
console.log('SNAP', JSON.stringify(snap));
console.log('ERRS', errs.length ? errs.slice(0,8).join('\n') : 'none');
await b.close();
