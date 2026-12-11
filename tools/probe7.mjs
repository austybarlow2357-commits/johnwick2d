import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
p.on('pageerror', e => errs.push('PAGEERROR: '+e.message));
await p.goto('http://127.0.0.1:4173/?auto=1', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game?.enemies?.length > 0, null, { timeout: 8000 }).catch(()=>{});
await p.waitForTimeout(300);
// trigger focus/bullet time via key E hold
await p.keyboard.down('KeyE');
await p.waitForTimeout(600);
const focus = await p.evaluate(() => { const g=window.__game; return { ts: g.timeScale, focus: g.player.focus, active: g.player.focusActive }; });
console.log('FOCUS', JSON.stringify(focus));
await p.screenshot({ path: 'shots/pol-focus.png' });
await p.keyboard.up('KeyE');
await p.waitForTimeout(500);
// finisher: damage an enemy to death and see slow-mo
const fin = await p.evaluate(async () => {
  const g=window.__game; const e=g.enemies.find(e=>e.alive);
  const before=g.timeScale;
  g.damageEnemy(e, 99999, 0);
  await new Promise(r=>setTimeout(r,150));
  return { before, after: g.timeScale, kills: g.kills };
});
console.log('FINISHER', JSON.stringify(fin));
console.log('ERRS', errs.length?errs.join('\n'):'none');
await b.close();
