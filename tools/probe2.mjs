import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
p.on('pageerror', e => errs.push('PAGEERROR: '+e.message));
await p.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1200);
await p.screenshot({ path: 'shots/pol-title.png' });
// start the run
await p.evaluate(() => { const g = window.__game; if (g.startRun) g.startRun(); else g.state='playing'; });
await p.waitForTimeout(900);
// fight a little
await p.keyboard.down('KeyD'); await p.waitForTimeout(600); await p.keyboard.up('KeyD');
await p.mouse.move(900, 300); await p.mouse.down(); await p.waitForTimeout(500); await p.mouse.up();
await p.waitForTimeout(600);
await p.screenshot({ path: 'shots/pol-play.png' });
const snap = await p.evaluate(() => { const g = window.__game; return { state: g.state, room: g.roomIndex, enemies: g.enemies?.length, hp: g.player?.hp, score: g.score, kills: g.kills }; });
console.log('SNAP', JSON.stringify(snap));
console.log('ERRS', errs.length ? errs.join('\n') : 'none');
await b.close();
