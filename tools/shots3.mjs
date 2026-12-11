import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:4173/unity/', { waitUntil: 'domcontentloaded' });
const job = () => p.evaluate(() => (window.__job ? JSON.parse(window.__job) : null));
for (let i = 0; i < 60; i++) {
  const j = await job();
  if (j?.phase === 'play') break;
  await p.waitForTimeout(500);
}
await p.mouse.click(640, 360);
for (let i = 0; i < 30; i++) {
  if ((await job())?.locked) break;
  await p.waitForTimeout(300);
}
const j0 = await job();
console.log('start', JSON.stringify({ px: j0.px, pz: j0.pz, yaw: j0.yaw, locked: j0.locked }));

let mx = 640;
const look = async (deg) => {
  // Re-centre first: the reset move's delta is measured, so the cursor's true
  // position is known (640) and the remaining turn can be delivered in chunks
  // that survive Chrome's viewport clamp.
  await p.mouse.move(640, 360);
  await p.waitForTimeout(120);
  const j = await job();
  const dpx = (deg - j.yaw) / 0.11;
  const target = mx + dpx;
  const step = dpx >= 0 ? 300 : -300;
  for (let t = mx + step; dpx >= 0 ? t <= target : t >= target; t += step)
  {
    await p.mouse.move(t, 360);
    await p.waitForTimeout(40);
  }
  await p.mouse.move(target, 360);
  mx = Math.max(0, Math.min(1279, target));
  await p.waitForTimeout(250);
  // The viewport clamp can leave a turn short; correct up to twice more.
  for (let k = 0; k < 2; k++) {
    const after = (await job()).yaw;
    if (Math.abs(after - deg) < 1.5) break;
    await p.mouse.move(640, 360);
    await p.waitForTimeout(120);
    const j2 = await job();
    const d2 = (deg - j2.yaw) / 0.11;
    const t2 = 640 + d2;
    const s2 = d2 >= 0 ? 300 : -300;
    for (let t = 640 + s2; d2 >= 0 ? t <= t2 : t >= t2; t += s2)
    {
      await p.mouse.move(t, 360);
      await p.waitForTimeout(40);
    }
    await p.mouse.move(t2, 360);
    await p.waitForTimeout(250);
  }
};
// Walk east (+x) until past targetX, in bounded chunks; if a partition blocks
// the way, strafe along it until the door gap lines up.
const walkTo = async (targetX) => {
  await p.keyboard.down('ShiftLeft');
  await p.keyboard.down('KeyW');
  let lastX = -1, stuck = 0, held = null;
  const setHeld = async (k) => {
    if (held === k) return;
    if (held) await p.keyboard.up(held);
    held = k;
    if (k) await p.keyboard.down(k);
  };
  for (let i = 0; i < 240; i++) {
    const j = await job();
    if (j.px >= targetX) break;
    if (Math.abs(j.px - lastX) < 0.4) stuck++;
    else { stuck = 0; await setHeld(null); }
    lastX = j.px;
    if (stuck === 6) await setHeld('KeyD');
    if (stuck === 14) await setHeld('KeyA');
    if (stuck === 24) { stuck = 0; await setHeld(null); }
    await p.waitForTimeout(300);
  }
  await p.keyboard.up('KeyW');
  await p.keyboard.up('ShiftLeft');
  await setHeld(null);
  await p.waitForTimeout(300);
};

// 1. The lobby from the entry: look north across the conversation group.
await look(0);
await p.screenshot({ path: 'shots/rm-lobby.png' });

// 2. The bar: walk east through the inner door, back off to mid-room,
//    then look at the bar wall.
await look(90);
await walkTo(205);
await p.keyboard.down('KeyD');
await p.waitForTimeout(1200);
await p.keyboard.up('KeyD');
await p.waitForTimeout(250);
await look(0);
await p.screenshot({ path: 'shots/rm-bar.png' });

// 3. The study: walk east into the last room and look at the desk.
await look(90);
await walkTo(355);
await look(0);
await p.screenshot({ path: 'shots/rm-study.png' });

const j = await job();
console.log('end', JSON.stringify({ px: j.px, pz: j.pz, yaw: j.yaw, kills: j.kills }));
await b.close();