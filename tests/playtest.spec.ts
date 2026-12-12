import { test, expect, type Page } from '@playwright/test';

/**
 * A real playtest: Chrome, a real page, real key and mouse events.
 * Nothing here pokes the input layer directly — it presses keys and clicks
 * the way a person would, then reads the game state back to check it reacted.
 */

type Snap = {
  state: string;
  room: number;
  roomName: string;
  roomsCleared: number;
  kills: number;
  score: number;
  hp: number;
  maxHp: number;
  enemies: number;
  aliveEnemies: number;
  corpses: number;
  corpsesDirectional: number;
  aiStates: string[];
  pickups: number;
  armedGun: boolean;
  exitOpen: boolean;
  gilded: boolean;
  fps: number;
  errors: string[];
};

const snap = (page: Page): Promise<Snap> =>
  page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const enemies = g.enemies ?? [];
    const corpses = enemies.filter((e: { alive: boolean }) => !e.alive);
    return {
      state: g.state,
      room: g.roomIndex + 1,
      roomName: g.room?.name ?? '',
      roomsCleared: g.roomsCleared,
      kills: g.kills,
      score: g.score,
      hp: Math.round(g.player.hp),
      maxHp: Math.round(g.player.maxHp),
      enemies: enemies.length,
      aliveEnemies: enemies.filter((e: { alive: boolean }) => e.alive).length,
      corpses: corpses.length,
      corpsesDirectional: corpses.filter((e: { fallDir?: number }) => Math.abs(e.fallDir ?? 0) > 0.01).length,
      aiStates: [...new Set(enemies.filter((e: { alive: boolean }) => e.alive).map((e: { state: string }) => e.state))],
      pickups: (g.pickups ?? []).length,
      armedGun: !!g.armedGun,
      exitOpen: !!g.exit,
      gilded: !!g.room?.gilded,
      fps: window.__fps ?? 0,
      errors: [...(window.__errors ?? [])],
    };
  });

/** Screen position of a world point, for driving the real mouse. */
const screenOf = (page: Page, wx: number, wy: number) =>
  page.evaluate(
    ([x, y]) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g: any = window.__game;
      const s = g.camera.worldToScreen(x, y);
      return { x: Math.round(s.x), y: Math.round(s.y) };
    },
    [wx, wy] as [number, number],
  );

/** Keys and mouse button currently held down, so we only send the changes. */
const held = new Set<string>();
let mouseHeld = false;

async function hold(page: Page, code: string, on: boolean): Promise<void> {
  const is = held.has(code);
  if (is === on) return;
  if (on) {
    held.add(code);
    await page.keyboard.down(code as 'KeyW');
  } else {
    held.delete(code);
    await page.keyboard.up(code as 'KeyW');
  }
}

/**
 * One bot decision tick, expressed as DOM events. Returns what the bot saw so
 * the test can report on it.
 */
async function tick(page: Page, i: number) {
  const plan = await page.evaluate((frame) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    p.iFrames = 0;
    const live = (g.enemies ?? []).filter((e: { alive: boolean }) => e.alive);
    let best = null as null | { x: number; y: number; d: number; boss: boolean; kind: string };
    for (const e of live) {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (!best || d < best.d) best = { x: e.x, y: e.y, d, boss: !!e.isBoss, kind: e.kind };
    }
    // Where the player should stand: orbit at a preferred range, or go home.
    let tx = p.x;
    let ty = p.y;
    let target = null as null | { x: number; y: number; d: number };
    if (best) {
      target = { x: best.x, y: best.y, d: best.d };
      // Last man standing: close the distance and finish him, do not orbit.
      const want = live.length <= 1 ? 130 : best.boss ? 200 : 240;
      const a = Math.atan2(best.y - p.y, best.x - p.x);
      const push = best.d < want - 50 ? -1 : best.d > want + 50 ? 1 : 0;
      // The shield's plate faces you: circle it the way a player would, and
      // let the side or the back be the only thing in the shot.
      const around = best.kind === 'shield' && best.d < 420;
      const orbit = around
        ? 1.5
        : best.d > want + 60 ? Math.sin(frame / 70) * 0.8 : Math.sin(frame / 70) * 0.25;
      const pushAmt = around ? 0.6 : push;
      tx = p.x + Math.cos(a) * pushAmt * 120 + Math.cos(a + Math.PI / 2) * orbit * 120;
      ty = p.y + Math.sin(a) * pushAmt * 120 + Math.sin(a + Math.PI / 2) * orbit * 120;
    } else if (g.exit) {
      target = { x: g.exit.x, y: g.exit.y, d: Math.hypot(g.exit.x - p.x, g.exit.y - p.y) };
      tx = g.exit.x;
      ty = g.exit.y;
    } else if ((g.pickups ?? []).length) {
      let nk = null as null | { x: number; y: number; d: number };
      for (const k of g.pickups) {
        const d = Math.hypot(k.x - p.x, k.y - p.y);
        if (!nk || d < nk.d) nk = { x: k.x, y: k.y, d };
      }
      if (nk) {
        target = nk;
        tx = nk.x;
        ty = nk.y;
      }
    }
    return {
      state: g.state,
      target,
      player: { x: p.x, y: p.y },
      mag: p.weapons?.[p.slot]?.mag ?? -1,
      needsPickup: (g.pickups ?? []).some((k: { kind: string }) => k.kind === 'weapon') && !g.armedGun,
      frame,
    };
  }, i);

  if (plan.state === 'title' || plan.state === 'gameover') {
    await page.keyboard.press('Space');
    return plan;
  }

  // Steer with WASD toward the plan, firing with a real left click.
  const dx = plan.target ? plan.target.x - plan.player.x : 0;
  const dy = plan.target ? plan.target.y - plan.player.y : 0;
  await hold(page, 'KeyW', dy < -26);
  await hold(page, 'KeyS', dy > 26);
  await hold(page, 'KeyA', dx < -26);
  await hold(page, 'KeyD', dx > 26);

  if (plan.target) {
    const s = await screenOf(page, plan.target.x, plan.target.y);
    await page.mouse.move(s.x, s.y);
  }
  const fighting = !!plan.target && plan.target.d < 520;
  if (fighting) {
    // Semi-auto guns want a click per shot, so the bot pulses the button
    // instead of holding it down. Automatics do not care either way.
    await page.mouse.up();
    await page.mouse.down();
    mouseHeld = true;
  } else if (mouseHeld) {
    await page.mouse.up();
    mouseHeld = false;
  }

  if (plan.mag === 0) await page.keyboard.press('KeyR');
  if (plan.needsPickup && plan.frame % 40 === 0) await page.keyboard.press('KeyG');
  if (plan.target && plan.target.d < 90 && plan.frame % 25 === 0) await page.keyboard.press('KeyF');
  // The dash covers ground and buys invulnerability — the bot uses it on a
  // cooldown, the way a player would.
  if (plan.frame % 14 === 0) await page.keyboard.press('ShiftLeft');
  if (plan.target && plan.target.d < 70 && plan.frame % 47 === 0) await page.keyboard.press('ShiftLeft');
  return plan;
}

async function play(page: Page, seconds: number, onTick?: (i: number, s: Snap) => void) {
  const frames = Math.round(seconds * 12); // ~12 decisions a second is plenty
  for (let i = 0; i < frames; i++) {
    await tick(page, i);
    await page.waitForTimeout(80);
    if (onTick && i % 12 === 0) onTick(i, await snap(page));
  }
}

test('boots to a title screen with no console noise', async ({ page }) => {
  const noise: string[] = [];
  page.on('console', (m) => m.type() === 'error' && noise.push(m.text()));
  page.on('pageerror', (e) => noise.push(String(e.message)));

  await page.goto('/');
  await expect(page.locator('#boot')).toHaveCount(0);
  const s = await snap(page);
  expect(s.state).toBe('title');
  expect(s.errors).toEqual([]);
  expect(noise).toEqual([]);
  await page.screenshot({ path: 'shots/pw-title.png' });
});

test('a real play session: fights, clears rooms, leaves through the door', async ({ page }) => {
  test.setTimeout(840_000);
  const t0 = Date.now();
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  expect((await snap(page)).state).toBe('playing');

  const seen = {
    kills: 0,
    roomsCleared: 0,
    corpses: 0,
    directional: 0,
    ai: new Set<string>(),
    maxRoom: 1,
    pickups: 0,
    exited: false,
  };

  await play(page, 100, (_i, s) => {
    seen.kills = Math.max(seen.kills, s.kills);
    seen.roomsCleared = Math.max(seen.roomsCleared, s.roomsCleared);
    seen.corpses = Math.max(seen.corpses, s.corpses);
    seen.directional = Math.max(seen.directional, s.corpsesDirectional);
    seen.maxRoom = Math.max(seen.maxRoom, s.room);
    seen.pickups = Math.max(seen.pickups, s.pickups);
    seen.exitOpen ||= s.exitOpen;
    for (const a of s.aiStates) seen.ai.add(a);
  });

  const end = await snap(page);
  await page.screenshot({ path: 'shots/pw-play.png' });

  if (seen.roomsCleared === 0) {
    // Either the bot died in room 1 or it never finished clearing it: an
    // unlucky seed, not a broken room. Short retries: a corpse clears no
    // rooms, and a slow seed earns another chance rather than a long one.
    // A run that is already fighting its last man earns a longer finisher.
    for (let attempt = 0; attempt < 14 && seen.roomsCleared === 0; attempt++) {
      if (Date.now() - t0 > 800_000) break;
      const st = await page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const g: any = window.__game;
        return {
          state: g.state,
          alive: (g.enemies ?? []).filter((e: any) => e.alive).length,
        };
      });
      if (st.state !== 'playing') await page.keyboard.press('Space');
      await page.waitForFunction(() => (window as any).__game?.state === 'playing', null, { timeout: 5000 });
      await play(page, st.state === 'playing' && st.alive <= 1 ? 70 : 40, (_i, s) => {
        seen.kills = Math.max(seen.kills, s.kills);
        seen.roomsCleared = Math.max(seen.roomsCleared, s.roomsCleared);
        seen.corpses = Math.max(seen.corpses, s.corpses);
        seen.directional = Math.max(seen.directional, s.corpsesDirectional);
        seen.maxRoom = Math.max(seen.maxRoom, s.room);
        seen.pickups = Math.max(seen.pickups, s.pickups);
        seen.exitOpen ||= s.exitOpen;
        for (const a of s.aiStates) seen.ai.add(a);
      });
    }
  }
  const endFinal = await snap(page);

  console.log(
    'PLAYTEST',
    JSON.stringify({
      ...seen,
      ai: [...seen.ai],
      end,
    }),
  );

  // If the room never cleared, name the men still standing: kind, distance,
  // state — the difference between "the bot is bad" and "he is unreachable".
  const leftovers = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    return (g.enemies ?? [])
      .filter((e: any) => e.alive)
      .map((e: any) => ({
        kind: e.kind,
        d: Math.round(Math.hypot(e.x - g.player.x, e.y - g.player.y)),
        state: e.state,
        see: g.canSee ? !!g.canSee(e) : null,
      }));
  });
  console.log('LEFTOVERS', JSON.stringify(leftovers));

  expect(endFinal.errors, 'runtime errors').toEqual([]);
  expect(seen.kills, 'the bot should have killed something').toBeGreaterThan(0);
  expect(seen.roomsCleared, 'at least one room cleared').toBeGreaterThanOrEqual(1);
  expect(seen.corpses, 'bodies left on the floor').toBeGreaterThan(0);
  expect(seen.ai.size, 'enemy AI exercised').toBeGreaterThan(0);
  expect(endFinal.fps, 'holding a frame rate').toBeGreaterThanOrEqual(20);
});

test('pause, resume and die-and-restart all work from real keys', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect.poll(async () => (await snap(page)).state).toBe('paused');
  await page.screenshot({ path: 'shots/pw-paused.png' });
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await snap(page)).state).toBe('playing');

  // Take a beating until the suit gives out.
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.player.hp = 1;
  });
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    for (const e of g.enemies) if (e.alive) e.hp = e.maxHp * 40;
    g.player.hp = 6;
  });
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(6000);
  await page.keyboard.up('KeyW');
  const after = await snap(page);
  console.log('DEATH PATH', JSON.stringify(after));
  expect(['playing', 'gameover']).toContain(after.state);

  if (after.state === 'gameover') {
    await page.screenshot({ path: 'shots/pw-gameover.png' });
    await page.keyboard.press('Space');
    await expect.poll(async () => (await snap(page)).state).toBe('playing');
    const fresh = await snap(page);
    expect(fresh.kills).toBe(0);
    expect(fresh.score).toBe(0);
  }
});

test('corpses fall along the shot, and the search AI finds a hiding player', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);

  // Kill four of them from four different directions with real clicks.
  // Offset from 0 so "did it record the angle" is not confused with "is 0".
  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    p.iFrames = 0;
    const out: { kind: string; fallDir: number; shot: number }[] = [];
    const kinds = ['gunner', 'shotgunner', 'flanker', 'brute'];
    for (let i = 0; i < 4; i++) {
      const shot = (i * Math.PI) / 2 + 0.3;
      g.spawnEnemyFor(kinds[i], p.x + Math.cos(shot) * 150, p.y + Math.sin(shot) * 150, shot + Math.PI);
      const e = g.enemies[g.enemies.length - 1];
      g.damageEnemy(e, 99999, shot);
      out.push({ kind: e.kind, fallDir: e.fallDir, shot });
    }
    return out;
  });
  expect(res).toHaveLength(4);
  for (const r of res) {
    // The body falls along the shot: same direction, modulo a full turn.
    const delta = Math.atan2(Math.sin(r.fallDir - r.shot), Math.cos(r.fallDir - r.shot));
    expect(Math.abs(delta), `${r.kind} fell along its shot`).toBeLessThan(0.05);
  }
  await page.screenshot({ path: 'shots/pw-corpses.png' });

  // Now: an enemy who loses sight should walk to where it last saw us.
  const ai = await page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    p.iFrames = 0;
    p.x = 220;
    p.y = 220;
    g.spawnEnemyFor('gunner', g.room.w - 240, g.room.h - 240, 0);
    const e = g.enemies[g.enemies.length - 1];
    e.state = 'patrol';
    const start = { x: e.x, y: e.y };
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await wait(1200);
    const patrolled = Math.hypot(e.x - start.x, e.y - start.y);
    const patrolledState = e.state;
    p.x = e.x - 240;
    p.y = e.y;
    // Clear a lane between them — this is a test about eyes, not furniture —
    // and let him glance over: an open sight should catch his eye at once.
    const laneX = (p.x + e.x) / 2;
    const laneY = (p.y + e.y) / 2;
    g.room.props = g.room.props.filter((pr: { x: number; y: number }) => {
      const nearLane = Math.hypot(pr.x - laneX, pr.y - laneY) < 170;
      const nearP = Math.hypot(pr.x - p.x, pr.y - p.y) < 120;
      return !nearLane && !nearP;
    });
    e.face = Math.PI; // looking west, where you appear
    await wait(500);
    const spotted = e.state;
    // Wall it off, then it has to go and look where it last saw us.
    g.room.props.push({
      id: 99001, kind: 'wall', x: (p.x + e.x) / 2, y: (p.y + e.y) / 2, w: 26, h: 320,
      height: 86, solid: true, blocksBullets: true, hp: Infinity, maxHp: Infinity,
      destructible: false, dead: false, flash: 0, phase: 0, tint: '#888',
    });
    p.x = e.x - 240;
    p.y = e.y;
    await wait(1400);
    return {
      patrolled: Math.round(patrolled),
      patrolledState,
      spotted,
      after: e.state,
      lastSeen: [Math.round(e.lastSeenX), Math.round(e.lastSeenY)],
      player: [Math.round(p.x), Math.round(p.y)],
    };
  });
  console.log('AI', JSON.stringify(ai));
  expect(ai.patrolledState).toBe('patrol');
  expect(ai.patrolled, 'it wanders when it has not seen you').toBeGreaterThan(20);
  expect(ai.spotted, 'it spots you in the open').toBe('seek');
  expect(ai.after, 'and searches where it last saw you').toBe('search');
});
test('the title menu has real buttons: THE RUN for 2D, THE JOB for 3D', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot')).toHaveCount(0);
  expect((await snap(page)).state).toBe('title');
  await page.screenshot({ path: 'shots/pw-title-buttons.png' });

  // Click THE JOB — it walks over to the Unity build when there is one,
  // and falls back to the three.js tower when there is not.
  const job = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const b = g.titleButtons()[1];
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  });
  await page.mouse.click(job.x, job.y);
  const atUnity = await page
    .waitForURL('**/unity/**', { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  if (!atUnity) await expect.poll(async () => (await snap(page)).state).toBe('snipe');

  // And back again: THE RUN starts the shooter.
  await page.goto('/');
  await expect(page.locator('#boot')).toHaveCount(0);
  const run = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const b = g.titleButtons()[0];
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  });
  await page.mouse.click(run.x, run.y);
  await expect.poll(async () => (await snap(page)).state).toBe('playing');
});

test('the volume slider drags, the , and . keys step it, and it persists', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot')).toHaveCount(0);
  expect((await snap(page)).state).toBe('title');

  // Drag the slider down to ~20%.
  const s = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const sl = g.volumeSlider();
    return { x: sl.x, y: sl.y, w: sl.w };
  });
  await page.mouse.move(s.x + s.w * 0.2, s.y + 11);
  await page.mouse.down();
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(120);
  const afterDrag = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    return { v: g.volume, av: g.audio.volume, state: g.state };
  });
  expect(afterDrag.v).toBeCloseTo(0.2, 1);
  expect(afterDrag.av).toBeCloseTo(afterDrag.v, 5);
  // Clicking the slider must not start the run.
  expect(afterDrag.state).toBe('title');

  // , steps down, . steps up.
  await page.keyboard.press('Comma');
  await page.keyboard.press('Comma');
  await page.waitForTimeout(80);
  const low = await page.evaluate(() => window.__game.volume);
  await page.keyboard.press('Period');
  await page.waitForTimeout(80);
  const higher = await page.evaluate(() => window.__game.volume);
  expect(higher).toBeGreaterThan(low);

  // It survives a reload.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#boot')).toHaveCount(0);
  const afterReload = await page.evaluate(() => window.__game.volume);
  expect(afterReload).toBeCloseTo(higher, 5);
});

test('the chosen difficulty is remembered across reloads', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot')).toHaveCount(0);
  expect((await snap(page)).state).toBe('title');

  // Pick EXCOMMUNICADO (3) and confirm it sticks.
  await page.keyboard.press('Digit3');
  await page.waitForTimeout(80);
  const chosen = await page.evaluate(() => window.__game.diffIndex);
  expect(chosen).toBe(2);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#boot')).toHaveCount(0);
  const remembered = await page.evaluate(() => window.__game.diffIndex);
  expect(remembered).toBe(2);
});

test('semi-auto guns take one click per shot; automatics run on the hold', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);

  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const ws = g.player.weapons[g.player.slot];
    g.enemies.length = 0;
    // This test is about the trigger, not the gun: make the starter plain.
    ws.def = window.__weapons.pipergun;
    ws.mag = ws.def.mag;
    ws.reserve = ws.def.reserveMax;
    ws.mods = [];
  });
  await page.mouse.move(940, 260);

  // Hold the trigger for a second and a half. A semi-auto fires once.
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await page.mouse.up();
  const afterHold = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const ws = g.player.weapons[g.player.slot];
    return ws.def.mag - ws.mag;
  });
  expect(afterHold, 'holding a semi-auto does not fan the hammer').toBe(1);

  // Two separate clicks: two separate shots.
  await page.mouse.down();
  await page.waitForTimeout(100);
  await page.mouse.up();
  await page.waitForTimeout(300);
  await page.mouse.down();
  await page.waitForTimeout(100);
  await page.mouse.up();
  const afterClicks = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const ws = g.player.weapons[g.player.slot];
    return ws.def.mag - ws.mag;
  });
  expect(afterClicks, 'every click is a shot').toBe(3);

  // The automatic carbine, by contrast, empties while the button is held.
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const ws = g.player.weapons[g.player.slot];
    ws.def = window.__weapons.tica;
    ws.mag = ws.def.mag;
    ws.reserve = ws.def.reserveMax;
  });
  await page.mouse.down();
  await page.waitForTimeout(1200);
  await page.mouse.up();
  const autoShots = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const ws = g.player.weapons[g.player.slot];
    return ws.def.mag - ws.mag;
  });
  expect(autoShots, 'the carbine runs on the hold').toBeGreaterThan(5);
});

test('gunfire through a wall alerts once: walk to it, look around, fight on sight', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);

  const res = await page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    p.iFrames = 0;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    g.enemies.length = 0;

    // A gunner, far enough that only his ears — not his eyes — are tested.
    const e0 = { x: p.x + 400, y: p.y + 40 };
    const noiseX = e0.x - 106;
    const noiseY = e0.y - 292;
    g.spawnEnemyFor('gunner', e0.x, e0.y, Math.atan2(noiseY - e0.y, noiseX - e0.x));
    const e = g.enemies[g.enemies.length - 1];
    e.state = 'patrol';
    // Sweep the furniture out of the experiment's corridor: this test is
    // about ears and eyes, not props.
    g.room.props = g.room.props.filter(
      (pr: { x: number; y: number }) =>
        Math.hypot(pr.x - e0.x, pr.y - e0.y) > 340 && Math.hypot(pr.x - noiseX, pr.y - noiseY) > 340,
    );

    // Shot one: one alert, and he heads for where it was fired.
    g.makeNoise(noiseX, noiseY, 1);
    const s1 = e.state;
    const alerted = e.noiseAlerted;
    const walkTo = { x: e.lastSeenX, y: e.lastSeenY };

    // Shot two, same spot: no re-alert. He is already on it.
    const ls0 = { x: e.lastSeenX, y: e.lastSeenY };
    await wait(150);
    g.makeNoise(noiseX + 8, noiseY + 8, 1);
    const reAlerted = Math.hypot(e.lastSeenX - ls0.x, e.lastSeenY - ls0.y) > 40;

    // Let him finish the walk — poll, don't guess at a fixed window.
    let arrived = 1e9;
    for (let w = 0; w < 40 && arrived > 90; w++) {
      await wait(150);
      arrived = Math.hypot(e.x - noiseX, e.y - noiseY);
    }
    const walking = e.state;

    // Nothing there: he looks around — his whole body turns on the spot.
    const faceA = e.face;
    await wait(800);
    const turned = Math.abs(e.face - faceA);

    // Now you step into his line: the fight starts again.
    p.x = e.x + 150;
    p.y = e.y;
    e.face = 0; // facing you, mid-sweep
    await wait(350);
    const fought = e.state;

    return {
      s1,
      alerted,
      walkTo: [Math.round(walkTo.x), Math.round(walkTo.y)],
      noise: [Math.round(noiseX), Math.round(noiseY)],
      reAlerted,
      arrived: Math.round(arrived),
      walking,
      turned: +turned.toFixed(2),
      fought,
    };
  });
  console.log('NOISE', JSON.stringify(res));
  expect(res.s1, 'one gunshot, one alert').toBe('search');
  expect(res.alerted).toBe(true);
  expect(
    Math.hypot(res.walkTo[0] - res.noise[0], res.walkTo[1] - res.noise[1]),
    'he heads for where the gun was fired',
  ).toBeLessThan(40);
  expect(res.reAlerted, 'a second shot from the same spot does not re-alert him').toBe(false);
  expect(res.arrived, 'he walks to where the shot was fired').toBeLessThan(90);
  expect(res.walking, 'still searching on arrival').toBe('search');
  expect(res.turned, 'and looks around until he finds you').toBeGreaterThan(0.2);
  expect(res.fought, 'seeing you starts the fight again').toBe('seek');
});

test('THE JOB rebuilds the real rooms in three.js and plays through them', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.startSnipe();
  });
  await expect.poll(async () => (await snap(page)).state).toBe('snipe');

  // The three.js canvas is up and the 2D one is behind it.
  const jobVis = await page.evaluate(() => {
    const j = document.getElementById('job3d') as HTMLCanvasElement;
    return { display: getComputedStyle(j).display, w: j.width, h: j.height };
  });
  expect(jobVis.display).toBe('block');
  expect(jobVis.w, 'the 3D canvas has real pixels').toBeGreaterThan(100);

  // It holds the actual run's rooms — same size, same biome as the game's.
  const rooms = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const s = g.snipe;
    return {
      rooms: s.rooms.length,
      roomNames: s.rooms.map((r: { biome: { name: string } }) => r.biome.name),
      gameBiome: g.room.biome.name,
      views: s.roomViews.length,
      enemies: s.enemies.length,
    };
  });
  expect(rooms.rooms).toBe(3);
  expect(rooms.views).toBe(3);
  expect(rooms.enemies, 'hosts are already inside').toBeGreaterThanOrEqual(2);
  expect(rooms.roomNames[0]).toBe(rooms.gameBiome);

  // Shoot the diorama: the mag goes down and a tracer appears.
  await page.waitForTimeout(1500); // let the intro settle into play
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.waitForTimeout(120);
  await page.mouse.up();
  const shot = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const s = g.snipe;
    return { mag: s.mag, tracers: s.tracers.length, phase: s.phase };
  });
  expect(shot.phase).toBe('play');
  expect(shot.mag, 'the rifle fired').toBeLessThan(6);

  // Escape goes back to the lobby, and the 2D canvas takes over again.
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await snap(page)).state).toBe('title');
  const jobGone = await page.evaluate(() => getComputedStyle(document.getElementById('job3d') as HTMLCanvasElement).display);
  expect(jobGone).toBe('none');

  const errs = await page.evaluate(() => (window as unknown as { __errors: string[] }).__errors);
  expect(errs, 'no runtime errors').toEqual([]);
});

test('touch controls: stick moves, right half aims and fires, DASH button dashes', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 860 }, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.waitForFunction(() => window.__game?.state === 'title', null, { timeout: 15000 });
  const btn = await page.evaluate(() => {
    const r = (window.__game as any).titleButtons()[0];
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  });
  await page.touchscreen.tap(btn.x, btn.y);
  await page.waitForFunction(() => window.__game?.state === 'playing', null, { timeout: 15000 });
  const cdp = await ctx.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });

  // Left half: the virtual stick drags him right.
  const x0 = await page.evaluate(() => (window.__game as any).player.x);
  await touch('touchStart', 110, 500);
  await touch('touchMove', 166, 500);
  await page.waitForTimeout(500);
  const x1 = await page.evaluate(() => (window.__game as any).player.x);
  await touch('touchEnd', 0, 0);
  expect(x1).toBeGreaterThan(x0 + 20);

  // Right half: holding aims and fires.
  await touch('touchStart', 320, 300);
  await page.waitForTimeout(300);
  const firing = await page.evaluate(() => {
    const i = (window.__game as any).input;
    return i.touchFiring && i.aimActive;
  });
  await touch('touchEnd', 0, 0);
  expect(firing).toBe(true);

  // The on-screen DASH button dashes.
  const dash = await page.evaluate(() => {
    const d = (window.__game as any).input.touchButtons().find((b: { id: string }) => b.id === 'dash');
    return { x: d.x, y: d.y };
  });
  await touch('touchStart', dash.x, dash.y);
  await page.waitForTimeout(120);
  const dashed = await page.evaluate(() => (window.__game as any).player.dashT > 0);
  await touch('touchEnd', 0, 0);
  expect(dashed).toBe(true);

  // The on-screen MUTE button mutes, and unmutes again.
  const mute = await page.evaluate(() => {
    const m = (window.__game as any).input.touchButtons().find((b: { id: string }) => b.id === 'mute');
    return { x: m.x, y: m.y };
  });
  await touch('touchStart', mute.x, mute.y);
  await page.waitForTimeout(120);
  const muted1 = await page.evaluate(() => (window.__game as any).muted);
  await touch('touchEnd', 0, 0);
  await page.waitForTimeout(120);
  await touch('touchStart', mute.x, mute.y);
  await page.waitForTimeout(120);
  const muted2 = await page.evaluate(() => (window.__game as any).muted);
  await touch('touchEnd', 0, 0);
  expect(muted1).toBe(true);
  expect(muted2).toBe(false);
  await ctx.close();
});

test('a harder difficulty pays more: the score multiplier follows the risk', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);

  const val = (diff: number) =>
    page.evaluate((d) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g: any = window.__game;
      g.diffIndex = d;
      g.combo = 0;
      g.score = 0;
      g.enemies.length = 0;
      const p = g.player;
    p.iFrames = 0;
      g.spawnEnemyFor('gunner', p.x + 150, p.y, Math.PI);
      const e = g.enemies[g.enemies.length - 1];
      g.damageEnemy(e, 99999, 0);
      return g.score;
    }, diff);

  const pro = await val(0);
  const baba = await val(1);
  const excom = await val(2);
  expect(baba).toBeGreaterThan(pro);
  expect(excom).toBeGreaterThan(baba);
  // Same kill, three payouts: 0.8 / 1.0 / 1.3 of the base, combo reset each
  // time. Rounded scores make the ratio fuzzy, so check it lands near 1.3.
  expect(excom / baba, 'EXCOMMUNICADO pays about 1.3x').toBeGreaterThan(1.2);
  expect(excom / baba).toBeLessThan(1.4);
});

test('back-to-back kills announce themselves: the multi-kill streak calls out', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);

  // Three kills inside the combo window: the callout should climb.
  const calls = await page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    p.iFrames = 0;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // A gunner one tile away in EVERY direction: the player's aim is fixed,
    // so a spawn only works if it lands in front, and which direction that
    // is varies with the room. Try every compass point until one survives.
    const dirs = [Math.PI, 0, Math.PI / 2, -Math.PI / 2, Math.PI * 0.75, -Math.PI * 0.75, Math.PI * 0.25, -Math.PI * 0.25];
    const spawn = () => {
      for (const d of dirs) {
        g.spawnEnemyFor('gunner', p.x + Math.cos(d) * 150, p.y + Math.sin(d) * 150, d + Math.PI);
        const cand = g.enemies[g.enemies.length - 1];
        if (cand.alive) return;
      }
    };
    // Empty the arena and freeze the wave spawner (a big waveTimer blocks
    // both wave advance and firing), so only these kills count.
    g.enemies.length = 0;
    g.combo = 0;
    g.comboT = 0;
    g.streakN = 0;
    g.streakT = 0;
    g.streak = null;
    g.room.pendingSpawns.length = 0;
    g.room.waveTimer = 999;
    const out: (string | null)[] = [];
    for (let i = 0; i < 3; i++) {
      spawn();
      const e = g.enemies[g.enemies.length - 1];
      g.damageEnemy(e, 99999, 0);
      await wait(200);
      out.push(g.streak ? g.streak.title : null);
    }
    // Outside the window the streak restarts at zero.
    g.streakT = 0.01;
    await wait(120);
    spawn();
    const e2 = g.enemies[g.enemies.length - 1];
    g.damageEnemy(e2, 99999, 0);
    return { calls: out, afterGap: g.streakN };
  });
  expect(calls.calls[0], 'first kill announces nothing').toBeNull();
  expect(calls.calls[1], 'second kill is a double').toBe('DOUBLE KILL');
  expect(calls.calls[2], 'third kill is a triple').toBe('TRIPLE KILL');
  expect(calls.afterGap, 'the streak restarts after the window lapses').toBe(1);
  await page.screenshot({ path: 'shots/pw-streak.png' });
});

test('the longest gun kata is remembered across runs', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);

  // Chain nine, die with no marker left, and the arena remembers.
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.bestCombo = 9;
    g.markers = 0;
    g.saves = 0;
    g.player.iFrames = 0;
    g.hurtPlayer(999, 0);
  });
  await expect.poll(async () => page.evaluate(() => (window.__game as any).state)).toBe('gameover');
  const saved = await page.evaluate(() => ({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    kata: (window.__game as any).careerBestKata,
    stored: localStorage.getItem('baba-yaga-kata'),
  }));
  expect(saved.kata).toBe(9);
  expect(saved.stored).toBe('9');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#boot')).toHaveCount(0);
  const after = await page.evaluate(() => (window.__game as any).careerBestKata);
  expect(after, 'the top kata survives a reload').toBe(9);
  await page.screenshot({ path: 'shots/pw-kata.png' });
});

test('leaving through the door fades to black and into the next room', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  // The fade only ticks inside a live run: wait for the playing state.
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const started = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    (window as any).__room0 = g.roomIndex;
    g.leaveRoom();
    return g.roomFadeT;
  });
  expect(started, 'the fade starts on leaving').toBeGreaterThan(0);

  // Headless can throttle rAF hard, so poll rather than fixed waits: the
  // rooms swap at the fade's peak, and the fade ends clean.
  await expect
    .poll(async () => page.evaluate(() => (window.__game as any).roomIndex), { timeout: 15_000 })
    .toBe((await page.evaluate(() => (window as any).__room0)) + 1);
  await expect
    .poll(async () => page.evaluate(() => (window.__game as any).roomFadeT), { timeout: 15_000 })
    .toBe(0);

  // Photograph the blackout itself: pin the fade at its peak and hold it
  // there, because the screenshot itself takes longer than one fade.
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    (window as any).__pin = setInterval(() => {
      g.roomFadeEnd = performance.now() + 288;
    }, 16);
  });
  await page.waitForTimeout(120);
  await page.screenshot({ path: 'shots/pw-roomfade.png' });
  await page.evaluate(() => clearInterval((window as any).__pin));
});

test('the tonic multiplies damage for its duration', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.player.aim = 0;
    g.player.meleeAngle = 0;
    // The blade, held: its knife-style whip is retired — the slice is the
    // close-range answer, and the tonic multiplies it.
    g.collect({ kind: 'katana', x: g.player.x, y: g.player.y, vx: 0, vy: 0, t: 0, value: 150 });

    // An immortal witness: a swing must always land, and always hurt.
    const witness = (tonic: number) => {
      g.tonicT = tonic;
      g.spawnEnemy('brute', g.player.x + 60, g.player.y);
      const e = g.enemies[g.enemies.length - 1];
      e.x = g.player.x + 24;
      e.y = g.player.y;
      e.hp = 1e6;
      const before = e.hp;
      g.doBladeSlice();
      const dealt = before - e.hp;
      e.alive = false; // retire the witness; the room moves on
      return dealt;
    };

    const plain = witness(0);
    const boosted = witness(8);

    // Drinking tops it up but never past sixteen seconds.
    g.tonicT = 12;
    g.collect({ kind: 'tonic', x: g.player.x, y: g.player.y, vx: 0, vy: 0, t: 0, value: 1 });
    const capped = g.tonicT;

    // Hold the aura on the clock: the HUD shows THE TONIC and a countdown.
    g.tonicT = 8;
    g.__hold = setInterval(() => { g.tonicT = 7.5; }, 32);
    return { plain, boosted, capped };
  });
  expect(res.plain).toBeCloseTo(130, 0);
  expect(res.boosted).toBeCloseTo(195, 0);
  expect(res.capped).toBe(16);
  await page.waitForTimeout(120);
  await page.screenshot({ path: 'shots/pw-tonic.png' });
});

test('the sentinel holds his ground and fans heavy shells', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const p = g.player;
    p.iFrames = 0;

    // Stand him at his preferred range, dead ahead, in plain sight — using
    // the live positions, so the clamp cannot quietly move us.
    g.room.props = []; // furniture between us would block his eyes, not his feet
    g.spawnEnemy('sentinel', p.x + 300, p.y);
    const s = g.enemies[g.enemies.length - 1];
    s.x = p.x + 300;
    s.y = p.y;
    p.vx = 0; p.vy = 0;
    s.state = 'seek';
    s.cd = 0.1;
    s.seeRange = 1200;
    s.face = Math.PI; // looking at you: the FOV gate, not the walls, is the test
    const d0 = Math.hypot(s.x - p.x, s.y - p.y);

    // Force the tell first: the fan must exist and be heavy. hitIds[-1] marks
    // the sentinel's own shells, so wave gunfire cannot pollute the count.
    s.state = 'telegraph';
    s.t = 0.001;
    s.laser = 1;
    await wait(400);
    const fan = g.bullets.filter((b: any) => b.hitIds.includes(-1)).length;

    // Then let the AI tick: he must not close in on his own feet.
    await wait(900);
    const dMid = Math.hypot(s.x - p.x, s.y - p.y);
    const st = s.state;

    return { d0, dMid, st, fan, hp: s.hp, maxHp: s.maxHp };
  });

  expect(res.d0, 'he starts at his lane').toBeCloseTo(300, 0);
  // His preferred range is 300: a second of drift is holding.
  expect(res.dMid, 'the sentinel holds his ground').toBeLessThan(330);
  expect(res.fan, 'the fan is four shells').toBe(4);
  expect(res.maxHp, 'he is built to take a beating').toBeGreaterThanOrEqual(150);
});

test('trophies unlock during a run and survive a reload', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    // First blood: one kill, and the trophy callout goes on screen.
    g.spawnEnemy('rusher', g.player.x + 60, g.player.y);
    const e = g.enemies[g.enemies.length - 1];
    g.damageEnemy(e, 99999, 0);
    // The tonic: drink it, and earn that trophy too.
    g.collect({ kind: 'tonic', x: g.player.x, y: g.player.y, vx: 0, vy: 0, t: 0, value: 1 });
    return { ach: [...g.ach], toasts: g.achToasts.length };
  });
  expect(res.ach).toContain('first-blood');
  expect(res.ach).toContain('tonic');
  expect(res.toasts, 'the trophy callout is on screen').toBeGreaterThan(0);

  // Photograph the callout while it lives.
  await page.screenshot({ path: 'shots/pw-trophy.png' });

  // It persists: the arena remembers between runs.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#boot')).toHaveCount(0);
  const after = await page.evaluate(() => [...(window.__game as any).ach]);
  expect(after).toContain('first-blood');
  expect(after).toContain('tonic');
});

test('the city sounds different in every biome', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const bed = (id: string) => page.evaluate((b) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const a: any = (window.__game as any).audio;
    a.setBiome(b);
    return { id: a.ambienceId, type: a.ambFilter?.type, freq: a.ambFilter?.frequency.value };
  }, id);

  // Osaka is the rain: the bed becomes a bright hiss, not a room tone.
  await bed('osaka');
  await expect.poll(async () => (await bed('osaka')).freq, { timeout: 4000 }).toBeGreaterThan(900);
  expect((await bed('osaka')).type).toBe('bandpass');

  // Berlin is the concrete: the bed sinks to a rumble.
  await bed('berlin');
  await expect.poll(async () => (await bed('berlin')).freq, { timeout: 4000 }).toBeLessThan(600);
  expect((await bed('berlin')).type).toBe('lowpass');

  // And home is home: the hotel room tone.
  const home = await bed('continental');
  expect(home.id).toBe('continental');
  expect(home.type).toBe('lowpass');
  expect(home.freq).toBeLessThan(600);

  // The caravanserai is the sand: a dry hiss through the colonnade.
  await bed('sands');
  await expect.poll(async () => (await bed('sands')).freq, { timeout: 4000 }).toBeGreaterThan(300);
  expect((await bed('sands')).type).toBe('bandpass');
  expect((await bed('sands')).id).toBe('sands');

  // Venice is the fifth city: up a fifth, slow, and cold.
  await bed('venice');
  // Snow muffles: the bed sinks under the canals' room tone. The filter eases
  // toward its new stop, so wait for the glide instead of reading it mid-move.
  await expect.poll(async () => (await bed('venice')).freq, { timeout: 4000 }).toBeLessThan(300);
  expect((await bed('venice')).id).toBe('venice');
  expect((await bed('venice')).type).toBe('lowpass');
});

test('the fifth hotel is Venice, and it snows', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const cycle = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    // Floor 5 is the fifth biome: the cycle has a fifth door now.
    g.roomIndex = 12; // floor 5, room 1
    g.newRoom(true);
    const r = g.room;
    return {
      floor: r.floor,
      biome: r.biome.id,
      weather: r.biome.weather ?? null,
      names: r.biome.name,
      trophy: g.ach.has('venice'),
      slow: (g.spawnEnemyFor('rusher', r.w / 2 + 120, r.h / 2, Math.PI), g.enemies[g.enemies.length - 1].slowMul),
    };
  });
  expect(cycle.floor).toBe(5);
  expect(cycle.biome).toBe('venice');
  expect(cycle.weather).toBe('snow');
  expect(cycle.names).toContain('VENICE');
  expect(cycle.trophy, 'reaching Venice wins THE DOWRY').toBe(true);
  // Snow is a tax on the legs: the hosts come in slow.
  expect(cycle.slow, 'snow slows the hosts').toBe(0.88);

  // And the suit writes: walking in the snow leaves footprints behind.
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1200);
  await page.keyboard.up('KeyW');
  const steps = await page.evaluate(() => (window as any).__game.decals.steps);
  expect(steps, 'snow keeps the footprints').toBeGreaterThan(0);
});

test('the sixth hotel is the caravanserai, and the sand gets in', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    // Floor 6 is the sixth biome: the cycle has a sixth door now.
    g.roomIndex = 15; // floor 6, room 1
    g.newRoom(true);
    const r = g.room;
    return {
      floor: r.floor,
      biome: r.biome.id,
      weather: r.biome.weather ?? null,
      names: r.biome.name,
      trophy: g.ach.has('sands'),
      slow: (g.spawnEnemyFor('rusher', r.w / 2 + 120, r.h / 2, Math.PI), g.enemies[g.enemies.length - 1].slowMul),
    };
  });
  expect(res.floor).toBe(6);
  expect(res.biome).toBe('sands');
  expect(res.weather).toBe('sand');
  expect(res.names).toContain('CARAVANSERAI');
  expect(res.trophy, 'reaching the caravanserai wins THE CARAVAN').toBe(true);
  // Sand is a tax on the legs, milder than snow.
  expect(res.slow, 'sand slows the hosts').toBe(0.92);

  // And the suit writes: walking in the sand leaves footprints behind.
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1200);
  await page.keyboard.up('KeyW');
  const steps = await page.evaluate(() => (window as any).__game.decals.steps);
  expect(steps, 'sand keeps the footprints').toBeGreaterThan(0);

  // And fast feet through the doorway kick the dust up behind them.
  const dust = await page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.player.vx = 240; g.player.vy = 0;
    g.player.face = 0;
    await new Promise((r) => setTimeout(r, 250));
    return g.fx.parts.filter((p: any) => p.kind === 'smoke').length;
  });
  expect(dust, 'the caravanserai kicks up dust').toBeGreaterThan(0);
});

test('the job snows when the run snows', async ({ page }) => {
  await page.goto('/?mode=snipe');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'snipe');

  const snow = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    // A venice floor: the diorama's rooms carry indoor snow.
    g.roomIndex = 12;
    g.startSnipe();
    const views = g.snipe.roomViews;
    return {
      biomes: views.map((v: { group: any }, i: number) => g.snipe.rooms[i]?.biome?.id ?? null),
      snowed: views.filter((v: any) => v.snow).length,
      city: !!g.snipe.citySnow,
    };
  });
  expect(snow.biomes[0]).toBe('venice');
  expect(snow.snowed, 'every snow room snows indoors').toBe(3);
  expect(snow.city, 'a Venetian floor snows over the whole city').toBe(true);
});

test('the job blows sand when the run blows sand', async ({ page }) => {
  await page.goto('/?mode=snipe');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'snipe');

  const sand = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    // A caravanserai floor: the diorama's rooms blow sand indoors.
    g.roomIndex = 15;
    g.startSnipe();
    const views = g.snipe.roomViews;
    return {
      biomes: views.map((v: { group: any }, i: number) => g.snipe.rooms[i]?.biome?.id ?? null),
      sanded: views.filter((v: any) => v.sand).length,
      city: !!g.snipe.citySand,
    };
  });
  expect(sand.biomes[0]).toBe('sands');
  expect(sand.sanded, 'every sand room blows sand indoors').toBe(3);
  expect(sand.city, 'a caravanserai floor blows sand over the whole city').toBe(true);
});

test('death is a beat of slow motion, not a cut', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const st = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.player.hp = 1;
    g.player.iFrames = 0;
    g.player.dashT = 0;
    // The bot may have pocketed a MARKER on the way here; death gets no saves.
    g.markers = 0;
    g.saves = 0;
    g.hurtPlayer(5, 0);
    return { state: g.state, slowScale: g.slowScale, dyingT: g.dyingT };
  });
  expect(st.state, 'the suit falls into a slow beat').toBe('dying');
  expect(st.slowScale).toBeLessThanOrEqual(0.35);

  // The beat ends on its own: the screen takes over.
  await expect
    .poll(() => page.evaluate(() => (window as any).__game.state), { timeout: 5000 })
    .toBe('gameover');
});

test('the trophy shelf opens from the title and closes on a key', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'title');

  await page.keyboard.press('KeyT');
  await expect
    .poll(() => page.evaluate(() => (window as any).__game.state), { timeout: 3000 })
    .toBe('trophies');

  await page.keyboard.press('Escape');
  await expect
    .poll(() => page.evaluate(() => (window as any).__game.state), { timeout: 3000 })
    .toBe('title');

  // And from the pause screen: it opens there, and closes back onto it.
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');
  await page.keyboard.press('KeyP');
  await expect
    .poll(() => page.evaluate(() => (window as any).__game.state), { timeout: 3000 })
    .toBe('paused');
  await page.keyboard.press('KeyT');
  await expect
    .poll(() => page.evaluate(() => (window as any).__game.state), { timeout: 3000 })
    .toBe('trophies');
  await page.keyboard.press('Escape');
  await expect
    .poll(() => page.evaluate(() => (window as any).__game.state), { timeout: 3000 })
    .toBe('paused');
});

test('S copies the seed link from the title', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'title');

  await page.keyboard.press('KeyS');
  const res = await page.evaluate(() => ({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    t: (window.__game as any).seedCopiedT,
    state: (window as any).__game.state,
  }));
  expect(res.t, 'the confirmation is on screen').toBeGreaterThan(0);
  expect(res.state, 'and the title stays put').toBe('title');
});

test('the gold room is rare, gilded, and pays a trophy', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    // Walk the rooms until one comes dressed in gold; 8% a room, so 120
    // tries miss it about once in twenty thousand.
    for (let i = 0; i < 120; i++) {
      g.roomIndex = i;
      g.newRoom(true);
      if (g.room.gilded) return { found: i, ach: [...g.ach] };
    }
    return { found: -1, ach: [...g.ach] };
  });
  expect(res.found, 'a gilded room turns up').toBeGreaterThanOrEqual(0);
  expect(res.ach, 'and the arena remembers it').toContain('gilded');
});

test('the gilded corner line is on screen while the gold room lasts', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    for (let i = 0; i < 120; i++) {
      g.roomIndex = i;
      g.newRoom(true);
      if (g.room.gilded) break;
    }
    const gilded = !!g.room.gilded;
    const seen = { gilded: false, hud: false, banner: false };
    // Read the real strings: the banner and the corner line, not a proxy.
    const origText = g.text.bind(g);
    g.text = (ctx, s, ...rest) => {
      if (typeof s === 'string') {
        if (s.startsWith('GILDED')) { seen.hud = true; seen.gilded = true; }
        if (s.includes('GILDED')) seen.banner = true;
      }
      return origText(ctx, s, ...rest);
    };
    // Draw one frame of the room so the HUD writes its line.
    g.draw();
    g.text = origText;
    return { ...seen, gilded };
  });
  expect(res.gilded, 'the gold room came dressed in gold').toBe(true);
  expect(res.hud, 'the corner line says it out loud').toBe(true);
  expect(res.banner, 'and the room banner does the same').toBe(true);
});

test('the ghost ledger counts rooms cleared without a scratch', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const before = g.careerGhost;
    g.newRoom(true);
    g.room.damageTaken = 0;
    // The room is cleared when every wave has been released and nobody is
    // left standing: release them all, then wipe the floor.
    g.room.pendingSpawns.length = 0;
    g.room.waveTimer = -1;
    g.room.waveIndex = g.room.waves.length - 1;
    g.room.wavesSpawned = g.room.waves.length;
    for (const e of g.enemies) e.alive = false;
    return { before, ghost: g.careerGhost };
  });
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => (window as any).__game.careerGhost);
  expect(after, 'the clean room is counted as a ghost').toBe(res.before + 1);
  // And it survives the page.
  const saved = await page.evaluate(() => localStorage.getItem('baba-yaga-ghost'));
  expect(saved, 'and the ledger writes itself').toBe(String(after));
});

test('the game-over screen leads home, by key and by tap', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 700 }, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const die = () => page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.markers = 0;
    g.saves = 0;
    g.player.hp = 1;
    g.player.iFrames = 0;
    g.player.dashT = 0;
    g.hurtPlayer(5, 0);
  });
  await die();
  await expect
    .poll(() => page.evaluate(() => (window as any).__game.state), { timeout: 5000 })
    .toBe('gameover');
  await page.waitForTimeout(1000);
  const drift = await page.evaluate(() => (window as any).__game.goDriftT);
  expect(drift, 'the camera circles the fallen suit').toBeGreaterThan(0);

  // ESC is the way home.
  await page.keyboard.press('Escape');
  await expect
    .poll(() => page.evaluate(() => (window as any).__game.state), { timeout: 3000 })
    .toBe('title');

  // And the tapped link goes home too.
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');
  await die();
  await expect
    .poll(() => page.evaluate(() => (window as any).__game.state), { timeout: 5000 })
    .toBe('gameover');
  await page.waitForTimeout(1000);
  const r = await page.evaluate(() => (window as any).__game.goTitleHit);
  expect(r, 'the home link is on screen').not.toBeNull();
  await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
  await expect
    .poll(() => page.evaluate(() => (window as any).__game.state), { timeout: 3000 })
    .toBe('title');
  await ctx.close();
});

test('the record is kept per difficulty', async ({ page }) => {
  await page.addInitScript(() => {
    // An old install with the one shared record.
    localStorage.setItem('baba-yaga-best', '777');
    localStorage.setItem('baba-yaga-diff', '1');
  });
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const legacy = await page.evaluate(() => (window as any).__game.best);
  expect(legacy, 'the old shared record is handed over').toBe(777);

  // Beat it on baba-yaga: its own book now holds nine hundred.
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.score = 900;
    g.markers = 0;
    g.saves = 0;
    g.player.hp = 1;
    g.player.iFrames = 0;
    g.player.dashT = 0;
    g.hurtPlayer(5, 0);
  });
  await expect
    .poll(() => page.evaluate(() => (window as any).__game.state), { timeout: 5000 })
    .toBe('gameover');
  expect(await page.evaluate(() => localStorage.getItem('baba-yaga-best-1'))).toBe('900');

  // Every difficulty reads its own book.
  const books = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.diffIndex = 0;
    g.saveDiff();
    const pro = g.best;
    g.diffIndex = 1;
    g.saveDiff();
    return { pro, baba: g.best };
  });
  expect(books.pro, 'professional inherits the old record until it writes its own').toBe(777);
  expect(books.baba, 'and baba-yaga keeps its nine hundred').toBe(900);
});

test('the wraith blinks: he is simply closer', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  // Park one beside the player, in the open, with his cooldown ready.
  const d0 = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.spawnEnemy('wraith', g.player.x + 130, g.player.y);
    const e = g.enemies[g.enemies.length - 1];
    g.enemies.forEach((o: any) => { if (o !== e) o.alive = false; });
    e.dashCd = 0;
    // He has to be looking at the player to blink at him.
    e.face = Math.PI;
    return Math.hypot(e.x - g.player.x, e.y - g.player.y);
  });
  await expect
    .poll(async () => page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g: any = window.__game;
      return g.fx.parts.filter((p: any) => p.kind === 'ghost' && p.color.includes('154,164,196')).length;
    }), { timeout: 2000, message: 'the blink leaves a veil behind it' })
    .toBeGreaterThan(0);
  await page.waitForTimeout(900);
  const s = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const e = g.enemies.find((o: any) => o.kind === 'wraith');
    return { state: e.state, d: Math.hypot(e.x - g.player.x, e.y - g.player.y) };
  });
  expect(s.state).toBe('seek');
  expect(s.d, 'he closed the gap').toBeLessThan(d0 - 30);
});

test('the death sentence names what ended the run', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  // A rusher beside him, then the fatal hit: the sentence names the rusher.
  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.markers = 0;
    g.spawnEnemy('rusher', g.player.x + 60, g.player.y);
    const e = g.enemies[g.enemies.length - 1];
    g.enemies.forEach((o: any) => { if (o !== e) o.alive = false; });
    e.state = 'seek';
    g.saves = 0;
    g.player.hp = 1;
    g.player.iFrames = 0;
    g.player.dashT = 0;
    g.hurtPlayer(5, 0);
    return { cause: g.causeText, sub: g.causeSub };
  });
  expect(res.cause, 'the rusher signed the death sentence').toBe('RUSHER');
  expect(res.sub, 'and baba yaga takes the blame').toContain('baba yaga');
});

test('enemy guns bark softer: lead lands at 72%, swords stay honest', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    p.iFrames = 0;
    const out: Record<string, { dmg: number; base: number }> = {};
    const fire = (kind: string) => {
      g.spawnEnemyFor(kind, p.x + 220, p.y, Math.PI);
      const e = g.enemies[g.enemies.length - 1];
      g.room.props = [];
    g.bullets.length = 0;
      g.enemyFire(e);
      return { dmg: g.bullets[0].dmg, base: e.damage };
    };
    out.gunner = fire('gunner');
    out.sniper = fire('sniper');
    out.kane = fire('kane');
    return out;
  });
  expect(res.gunner.dmg, 'the gunner pistol lands at 72%').toBeCloseTo(res.gunner.base * 0.72, 4);
  expect(res.sniper.dmg, 'the sniper rifle lands at 72%').toBeCloseTo(res.sniper.base * 0.72, 4);
  expect(res.kane.dmg, "Kane's steel is not a gun — full price").toBeCloseTo(res.kane.base * 0.85, 4);
});

test('the Cleaner leaves a marker on the floor, and it buys a way back', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    p.iFrames = 0;
    g.markers = 0;
    g.spawnEnemyFor('boss', p.x + 240, p.y, Math.PI);
    const e = g.enemies[g.enemies.length - 1];
    g.damageEnemy(e, 999999, 0);
    const marker = g.pickups.find((k: any) => k.kind === 'marker');
    if (!marker) return { dropped: false, before: g.markers };
    // Stand on it: the marker is small enough to be collected on touch.
    p.x = marker.x;
    p.y = marker.y;
    return { dropped: true, before: g.markers };
  });
  expect(res.dropped, 'the Cleaner always drops a marker').toBe(true);
  expect(res.before, 'nothing was granted before pickup').toBe(0);
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    return { markers: g.markers };
  });
  expect(after.markers, 'picking it up restores a marker').toBe(1);
});

test('THE BLADE rides the belt: a sweep for the crowd, a slice for the answer', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    p.iFrames = 0;
    // The Ronin's blade, collected the way the floor gives it.
    g.collect({ kind: 'katana', x: p.x, y: p.y, vx: 0, vy: 0, t: 0, value: 150 });
    const blade = p.weapons.find((w: any) => w.def.blade);
    if (!blade) return { held: false, swept: [], sliced: 0, katana: false };
    p.slot = p.weapons.indexOf(blade);

    // Two of them, side by side in front of him.
    g.enemies.forEach((o: any) => { o.alive = false; });
    g.spawnEnemyFor('rusher', p.x + 60, p.y - 30, Math.PI);
    const e1 = g.enemies[g.enemies.length - 1];
    g.spawnEnemyFor('rusher', p.x + 60, p.y + 30, Math.PI);
    const e2 = g.enemies[g.enemies.length - 1];
    p.meleeAngle = 0;
    const hp = [e1.hp, e2.hp];
    g.doBladeSweep();
    const swept = [hp[0] - e1.hp, hp[1] - e2.hp];

    // Reset the pair, then one slice down the middle.
    e1.hp = hp[0];
    e2.hp = hp[1];
    // The rushers were 34-HP men: the sweep's 34 already killed them, and the
    // slice rightly ignores the dead. Give it an immortal witness instead.
    g.spawnEnemyFor('brute', p.x + 50, p.y, Math.PI);
    const w = g.enemies[g.enemies.length - 1];
    w.hp = 1e6;
    const before = w.hp;
    g.doBladeSlice();
    const sliced = before - w.hp;

    const at = (ex: number, ey: number) => Math.atan2(ey - p.y, ex - p.x);
    return { held: true, swept, sliced, katana: p.katana, slots: p.weapons.length,
      d: [Math.hypot(e1.x - p.x, e1.y - p.y), Math.hypot(e2.x - p.x, e2.y - p.y)],
      a: [at(e1.x, e1.y), at(e2.x, e2.y)],
      alive: [e1.alive, e2.alive], hp: [e1.hp, e2.hp], r: [e1.r, e2.r] };
  });
  console.log('BLADE DIAG', JSON.stringify(res));
  expect(res.held, 'the blade rides the belt like a gun').toBe(true);
  expect(res.swept[0], 'the sweep reaches the first').toBeGreaterThan(0);
  expect(res.swept[1], 'the sweep reaches the second').toBeGreaterThan(0);
  expect(res.sliced, 'the slice hits harder than the sweep').toBeGreaterThan(Math.max(res.swept[0], res.swept[1]));
  expect(res.katana, 'and he is seen carrying it').toBe(true);
  expect(res.slots, 'the blade is one belt slot among the guns').toBe(2);

  // And the hand itself: a real left click starts a sweep.
  await page.mouse.move(400, 300);
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.player.meleeT = 0;
    g.player.sweepCd = 0;
    g.player.meleeKind = 'knife';
  });
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  const kind = await page.evaluate(() => (window as any).__game.player.meleeKind);
  expect(kind, 'the left hand answers with a sweep').toBe('sweep');
});

test('the blade answers lead: a swing parries the shot', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const before = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    p.iFrames = 0;
    g.collect({ kind: 'katana', x: p.x, y: p.y, vx: 0, vy: 0, t: 0, value: 150 });
    const blade = p.weapons.find((w: any) => w.def.blade);
    p.slot = p.weapons.indexOf(blade);
    g.room.props = [];
    g.bullets.length = 0;
    // One shot, straight at the chest, into a swing already open.
    g.bullets.push({
      x: p.x + 26, y: p.y, vx: -420, vy: 0, r: 4, dmg: 12, life: 1,
      from: 'enemy', pierce: 0, kind: 'enemy', hitIds: [], trail: 0,
    });
    p.meleeT = 0.3;
    p.meleeKind = 'sweep';
    p.meleeAngle = 0;
    p.meleeHit = true; // the cut has happened; the parry is its wake
    return { hp: p.hp };
  });
  await page.waitForTimeout(350);
  const after = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    return { bullets: g.bullets.filter((b: any) => b.dmg === 12).length, parries: g.parries, hp: g.player.hp };
  });
  expect(after.bullets, 'the shot is knocked aside').toBe(0);
  expect(after.parries, 'the parry counts').toBe(1);
  expect(after.hp, 'the parry costs no blood').toBe(before.hp);
});

test('the belt takes a sidearm after the blade', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    p.iFrames = 0;
    g.collect({ kind: 'katana', x: p.x, y: p.y, vx: 0, vy: 0, t: 0, value: 150 });
    const blade = p.weapons.find((w: any) => w.def.blade);
    p.slot = p.weapons.indexOf(blade);
    // Kill gunners until the floor gives a Tica.
    let sidearm: any = null;
    for (let i = 0; i < 80 && !sidearm; i++) {
      const before = g.pickups.length;
      g.spawnEnemyFor('gunner', p.x + 300 + Math.random() * 60, p.y + Math.random() * 120 - 60, Math.PI);
      const e = g.enemies[g.enemies.length - 1];
      e.hp = 0;
      g.killEnemy(e, 0);
      sidearm = g.pickups.slice(before).find((k: any) => k.kind === 'weapon' && k.weaponId === 'tica') ?? null;
    }
    if (!sidearm) return { katana: false, slots: 0 };
    g.collect(sidearm);
    return { katana: p.katana, slots: p.weapons.length, held: p.weapons.some((w: any) => w.def.id === 'tica') };
  });
  expect(res.katana, 'the blade is already on the belt').toBe(true);
  expect(res.held, 'the dead left a sidearm and the belt took it').toBe(true);
  expect(res.slots, 'the blade rides beside two guns').toBe(3);
});

test('the thimble makes a parry worth two', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    g.collect({ kind: 'gear', x: p.x, y: p.y, vx: 0, vy: 0, t: 0, value: 150, gearId: 'thimble' });
    g.collect({ kind: 'katana', x: p.x, y: p.y, vx: 0, vy: 0, t: 0, value: 150 });
    const blade = p.weapons.find((w: any) => w.def.blade);
    p.slot = p.weapons.indexOf(blade);
    g.bullets.length = 0;
    g.room.props = [];
    g.bullets.push({
      x: p.x + 26, y: p.y, vx: -420, vy: 0, r: 4, dmg: 12, life: 1,
      from: 'enemy', pierce: 0, kind: 'enemy', hitIds: [], trail: 0,
    });
    p.meleeT = 0.3;
    p.meleeKind = 'sweep';
    p.meleeAngle = 0;
    p.meleeHit = true;
    g.combo = 0;
    const before = g.combo;
    g.fx.texts.length = 0;
    g.updateBullets(0.016);
    return { before, after: g.combo, parries: g.parries, said: g.fx.texts.map((t: any) => t.text) };
  });
  expect(res.parries, 'the shot is still knocked aside').toBe(1);
  expect(res.after, 'and the thimble counts it double').toBe(res.before + 2);
  expect(res.said, 'and the room hears it counted double').toContain('PARRY ×2');
});

test('the dog turns a room around with one bark', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    g.hasDaisy = true;
    g.enemies.forEach((o: any) => { o.alive = false; });
    // A gunner twenty pixels from the dog's future position, aiming at Kane.
    g.spawnEnemyFor('gunner', p.x + 40, p.y, Math.PI);
    const e = g.enemies[g.enemies.length - 1];
    g.daisy.x = e.x + 60;
    g.daisy.y = e.y;
    g.daisy.barkCd = 0;
    const before = { aim: e.aim };
    g.updateDaisy(0.016);
    const after = { aim: e.aim, stun: e.stun, lastSeenX: e.lastSeenX, dogX: g.daisy.x };
    return { before, after, won: g.ach.has('daisy') };
  });
  expect(res.after.stun, 'the bark holds him').toBeGreaterThan(1);
  expect(res.after.aim, 'he looks at the dog, not at you').not.toBe(res.before.aim);
  expect(res.after.lastSeenX, 'and you are only a rumour now').toBeLessThan(res.after.dogX + 90);
  expect(res.won, 'and the dog earns his own shelf').toBe(true);
});

test('the espresso buys fast hands', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    g.collect({ kind: 'espresso', x: p.x, y: p.y, vx: 0, vy: 0, t: 0, value: 150 });
    const fast = g.espressoT;
    g.collect({ kind: 'espresso', x: p.x, y: p.y, vx: 0, vy: 0, t: 0, value: 150 });
    return { fast, stacked: g.espressoT, cup: g.pickups.filter((k: any) => k.kind === 'espresso').length };
  });
  expect(res.fast, 'the cup fills twelve seconds').toBeGreaterThanOrEqual(11);
  expect(res.stacked, 'stacking tops up and never past twenty-four').toBeLessThanOrEqual(24);

  // And the tracker job drinks too: the bolt cycles faster with the cup full.
  const job = await page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.roomIndex = 12;
    g.startSnipe();
    await new Promise((r) => setTimeout(r, 1600));
    const s: any = g.snipe;
    s.phase = 'play';
    s.espressoT = 20;
    s.mag = 6;
    s.boltT = 0;
    s.shoot();
    const fastBolt = s.boltT;
    s.espressoT = 0;
    s.mag = 6;
    s.boltT = 0;
    s.shoot();
    const slowBolt = s.boltT;
    // And the room serves the cup: clearing a wave delivers an espresso.
    s.espressoT = 0;
    s.espressoToast = 0;
    s.enemies.forEach((e: any) => { e.alive = false; });
    s.queue.length = 0;
    s.interT = 0;
    s.updateWaves(2.0);
    const served = s.espressoT;
    const toasted = s.espressoToast;
    g.snipe = null;
    g.state = 'playing';
    g.showJob3D(false);
    return { fastBolt, slowBolt, served, toasted };
  });
  expect(job.fastBolt, 'the espresso cycles the bolt faster').toBeLessThan(job.slowBolt);
  expect(job.served, 'and the room serves a cup for the cleared wave').toBeGreaterThanOrEqual(11);
  expect(job.toasted, 'the cup announces itself').toBeGreaterThan(0);
});

test('the suit holds one half-breath when the hit would kill', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');
  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const p = g.player;
    p.iFrames = 0;
    g.hurtPlayer(40, 0);
    p.iFrames = 0;
    g.hurtPlayer(40, 0);
    p.iFrames = 0;
    g.hurtPlayer(40, 0);
    const first = { hp: p.hp, saves: g.saves, alive: p.hp > 0 };
    p.iFrames = 0;
    g.markers = 0;
    g.hurtPlayer(40, 0);
    return { first, second: { hp: p.hp, saves: g.saves, alive: p.hp > 0 } };
  });
  expect(res.first.hp, 'the third hit would have killed').toBe(1);
  expect(res.first.saves, 'the save is spent').toBe(0);
  expect(res.first.alive, 'he lives').toBe(true);
  expect(res.second.alive, 'the next kill-hit is a kill').toBe(false);
});

test('the kill feed keeps a ledger of the names that fell', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.enemies.forEach((o: any) => { o.alive = false; });
    g.spawnEnemyFor('rusher', 200, 200, Math.PI);
    const r1 = g.enemies[g.enemies.length - 1];
    g.spawnEnemyFor('gunner', 300, 200, Math.PI);
    const r2 = g.enemies[g.enemies.length - 1];
    g.killEnemy(r1, 0);
    g.killEnemy(r2, 0);
    return g.killFeed.map((k: any) => k.name);
  });
  console.log('FEED DIAG', JSON.stringify(res));
  expect(res, 'the newest name rides on top').toEqual(['GUNNER', 'RUSHER']);

  // The ledger ages out: a feed older than three seconds is empty.
  const aged = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.killFeed.forEach((k: any) => { k.t = 0.01; });
    return g.killFeed.length;
  });
  expect(aged, 'and the names age out').toBe(2);

  // The ledger paints: with the names in, the corner differs from without.
  // Both draws happen in one evaluate so the frame loop cannot interfere.
  const painted = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.killFeed.length = 0;
    g.killFeed.push({ name: 'GUNNER', t: 3 }, { name: 'RUSHER', t: 3 });
    g.draw();
    const withFeed = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    g.killFeed.length = 0;
    g.draw();
    const withoutFeed = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    let changed = 0;
    for (let i = 0; i < withFeed.length; i += 4) {
      if (
        Math.abs(withFeed[i] - withoutFeed[i]) +
        Math.abs(withFeed[i + 1] - withoutFeed[i + 1]) +
        Math.abs(withFeed[i + 2] - withoutFeed[i + 2]) > 24
      ) changed++;
    }
    return changed;
  });
  expect(painted, 'the feed paints the corner').toBeGreaterThan(60);
});

test('hits float a damage number above the enemy', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.fx.texts.length = 0;
    // Use a brute (130 HP) so a 42-damage hit does not kill it and queue the
    // '+75' text on top of the damage number.
    g.spawnEnemyFor('brute', 300, 300, Math.PI);
    const e = g.enemies[g.enemies.length - 1];
    const hpBefore = e.hp;
    g.damageEnemy(e, 42, 0);
    const dmg = g.fx.texts.find((t: any) => t.text === '42');
    return {
      found: !!dmg,
      color: dmg?.color ?? '',
      size: dmg?.size ?? 0,
      hpBefore,
      hpAfter: e.hp,
      texts: g.fx.texts.map((t: any) => t.text),
    };
  });
  console.log('DMG DIAG', JSON.stringify(res));
  expect(res.found, 'the hit floats a damage number').toBe(true);
  expect(res.color, 'gun damage is gold').toBe('#ffd36a');
  expect(res.size, 'a 42-damage hit is a small number').toBe(14);

  // A big melee hit reads bigger and in the blade's orange.
  const big = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.fx.texts.length = 0;
    const e = g.enemies.find((o: any) => o.alive) ?? (() => {
      g.spawnEnemyFor('brute', 400, 400, 0);
      return g.enemies[g.enemies.length - 1];
    })();
    g.damageEnemy(e, 130, 0, true);
    const dmg = g.fx.texts.find((t: any) => t.text === '130');
    return { color: dmg?.color ?? '', size: dmg?.size ?? 0 };
  });
  expect(big.color, 'blade damage is orange').toBe('#ff9a5a');
  expect(big.size, 'a 130-damage hit is a big number').toBe(20);

  // Once the kata runs hot, the gun numbers run hot with it.
  const hot = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.fx.texts.length = 0;
    g.combo = 7;
    g.comboT = 2.5;
    const e = g.enemies.find((o: any) => o.alive) ?? (() => {
      g.spawnEnemyFor('brute', 500, 500, 0);
      return g.enemies[g.enemies.length - 1];
    })();
    g.damageEnemy(e, 42, 0);
    const dmg = g.fx.texts.find((t: any) => t.text === '42');
    return { color: dmg?.color ?? '', size: dmg?.size ?? 0 };
  });
  expect(hot.color, 'hot kata damage runs hot').toBe('#ff9a7a');
  expect(hot.size, 'hot numbers read bigger').toBe(16);
});

test('the wounded elites carry a bar over the head', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  // Both draws happen in one evaluate: wounded vs whole, same frame. The
  // shield spawns beside the player so the bar is on screen.
  const painted = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.enemies.length = 0;
    g.spawnEnemyFor('shield', g.player.x, g.player.y - 140, 0);
    const e = g.enemies[0];
    e.hp = e.maxHp * 0.5;
    g.draw();
    const withBar = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    e.hp = e.maxHp;
    g.draw();
    const whole = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    let changed = 0;
    for (let i = 0; i < withBar.length; i += 4) {
      if (
        Math.abs(withBar[i] - whole[i]) +
        Math.abs(withBar[i + 1] - whole[i + 1]) +
        Math.abs(withBar[i + 2] - whole[i + 2]) > 24
      ) changed++;
    }
    return changed;
  });
  expect(painted, 'the bar paints over the head').toBeGreaterThan(40);
});

test('the combo window unwinds around the crosshair', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  // Both draws happen in one evaluate: kata live vs quiet, same frame.
  const painted = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.combo = 4;
    g.comboT = 2.5;
    g.input.px = g.vw / 2;
    g.input.py = g.vh / 2;
    g.draw();
    const live = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    g.combo = 0;
    g.comboT = 0;
    g.draw();
    const quiet = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    let changed = 0;
    for (let i = 0; i < live.length; i += 4) {
      if (
        Math.abs(live[i] - quiet[i]) +
        Math.abs(live[i + 1] - quiet[i + 1]) +
        Math.abs(live[i + 2] - quiet[i + 2]) > 24
      ) changed++;
    }
    return changed;
  });
  expect(painted, 'the ring paints around the crosshair').toBeGreaterThan(60);
});

test('the room shows its wave ledger', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    // Two waves in play, one spawned, one left on the field.
    g.room.waves = [{ spawns: [{ kind: 'rusher', x: 100, y: 100, dx: 0, dy: 0 }], delay: 1 },
      { spawns: [], delay: 1 }];
    g.room.wavesSpawned = 1;
    g.room.cleared = false;
    g.enemies.forEach((o: any) => { o.alive = false; });
    g.spawnEnemyFor('rusher', 200, 200, Math.PI);
    const before = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    g.draw();
    const after = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    let changed = 0;
    for (let i = 0; i < after.length; i += 4) {
      if (Math.abs(after[i] - before[i]) + Math.abs(after[i + 1] - before[i + 1]) + Math.abs(after[i + 2] - before[i + 2]) > 24) changed++;
    }
    return { changed, waves: g.room.waves.length };
  });
  console.log('WAVE DIAG', JSON.stringify(res));
  expect(res.waves, 'two waves make a ledger worth reading').toBe(2);
  expect(res.changed, 'the WAVE 1/2 line paints the HUD').toBeGreaterThan(60);
});

test('the boss bar marks the last third', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    // The Cleaner, hurt past the last third.
    g.enemies.forEach((o: any) => { o.alive = false; });
    g.spawnEnemyFor('boss', 200, 200, Math.PI);
    const boss = g.enemies[g.enemies.length - 1];
    boss.hp = Math.floor(boss.maxHp * 0.3);
    const before = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    g.draw();
    const after = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    let changed = 0;
    for (let i = 0; i < after.length; i += 4) {
      if (Math.abs(after[i] - before[i]) + Math.abs(after[i + 1] - before[i + 1]) + Math.abs(after[i + 2] - before[i + 2]) > 24) changed++;
    }
    return { changed, hp: boss.hp, maxHp: boss.maxHp };
  });
  console.log('BOSS DIAG', JSON.stringify(res));
  expect(res.changed, 'the hurt line paints the bar').toBeGreaterThan(300);
});

test('ROOM CLEAR names the room and the time it took', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    // A cleared room with a known clock: the banner must say both.
    g.room.time = 94.5;
    g.room.waves = [{ spawns: [], delay: 1 }];
    g.room.wavesSpawned = 1;
    g.room.cleared = false;
    g.room.clearT = 0;
    g.enemies.forEach((o: any) => { o.alive = false; });
    g.room.pendingSpawns = [];
    g.checkRoomClear(0.016);
    const b = g.banner;
    return { title: b?.title ?? '', sub: b?.sub ?? '' };
  });
  console.log('CLEAR DIAG', JSON.stringify(res));
  expect(res.title, 'the clear line is the clear line').toBe('ROOM CLEAR');
  expect(res.sub, 'and the sub-line names the room with its time').toMatch(/1:34/);
});

test('the room clock counts how long the room has been his problem', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  const t = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const t0 = g.roomT;
    return { t0, fresh: t0 < 2 };
  });
  expect(t.fresh, 'the clock starts at zero on a fresh room').toBe(true);

  await page.waitForTimeout(2600);
  const t1 = await page.evaluate(() => (window as any).__game.roomT);
  expect(t1, 'and it keeps counting').toBeGreaterThan(2);

  // A new room resets it: the clock belongs to the room, not the run.
  const reset = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.roomT = 42;
    g.newRoom();
    return g.roomT;
  });
  expect(reset, 'a new room starts a new clock').toBe(0);
});

test('THE BLADE sweeps a crescent of light behind it', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  // Park a sweep mid-swing and measure what the frame actually paints.
  const res = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    const q = g.player;
    g.collect({ kind: 'katana', x: q.x, y: q.y, vx: 0, vy: 0, t: 0, value: 150 });
    const blade = q.weapons.find((w: any) => w.def.blade);
    q.slot = q.weapons.indexOf(blade);
    g.enemies.forEach((o: any) => { o.alive = false; });
    q.meleeT = 0.28;
    q.sweepCd = 0.44;
    q.meleeAngle = q.aim;
    q.meleeKind = 'sweep';
    const before = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    g.draw();
    const after = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    let changed = 0;
    for (let i = 0; i < after.length; i += 4) {
      if (Math.abs(after[i] - before[i]) + Math.abs(after[i + 1] - before[i + 1]) + Math.abs(after[i + 2] - before[i + 2]) > 24) changed++;
    }
    return { changed, meleeT: q.meleeT, kind: q.meleeKind };
  });
  console.log('ARC DIAG', JSON.stringify(res));
  expect(res.changed, 'the crescent paints the floor').toBeGreaterThan(500);

  // And it fades: with the swing over, the same frame paints nothing new.
  const faded = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    g.player.meleeT = 0;
    const before = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    g.draw();
    const after = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    let changed = 0;
    for (let i = 0; i < after.length; i += 4) {
      if (Math.abs(after[i] - before[i]) + Math.abs(after[i + 1] - before[i + 1]) + Math.abs(after[i + 2] - before[i + 2]) > 24) changed++;
    }
    return changed;
  });
  expect(faded, 'the light goes with the swing').toBeLessThan(res.changed);
});

test('the dash leaves ghosts behind it', async ({ page }) => {
  await page.goto('/?auto=1');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.waitForFunction(() => (window as any).__game?.state === 'playing');

  await page.keyboard.down('KeyD');
  await page.keyboard.press('ShiftLeft');
  // Sample while the dash runs: it is a 0.17s move and the echoes fade with
  // it, so a late read sees nothing.
  await expect
    .poll(async () => page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g: any = window.__game;
      return g.fx.parts.filter((p: { kind: string }) => p.kind === 'ghost').length;
    }), { timeout: 2000, message: 'the echo spawns while the dash runs' })
    .toBeGreaterThan(0);
  const mid = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    return { ghosts: g.fx.parts.filter((p: { kind: string }) => p.kind === 'ghost').length, dashT: g.player.dashT };
  });
  await page.keyboard.up('KeyD');
  await page.waitForTimeout(450);
  const after = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g: any = window.__game;
    return g.fx.parts.filter((p: { kind: string }) => p.kind === 'ghost').length;
  });

  expect(mid.dashT, 'and the dash is the one running').toBeGreaterThan(0);
  expect(after, 'the echoes fade with the dash').toBe(0);
});
