import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
await p.goto('http://127.0.0.1:4173/?auto=1');
await p.waitForFunction(() => window.__game?.state === 'playing', null, { timeout: 15000 });
const out = await p.evaluate(async () => {
  const g = window.__game;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const r = g.room;
  const res = {
    rw: r.w, rh: r.h,
    keys: Object.keys(r),
    props: r.props?.length,
    walls: r.walls?.length ?? null,
    obstacles: r.obstacles?.length ?? null,
  };
  return res;
});
console.log(JSON.stringify(out, null, 1));
await b.close();