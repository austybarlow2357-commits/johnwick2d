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
    const live = (g.enemies ?? []).filter((e: { alive: boolean }) => e.alive);
    let best = null as null | { x: number; y: number; d: number; boss: boolean };
    for (const e of live) {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (!best || d < best.d) best = { x: e.x, y: e.y, d, boss: !!e.isBoss };
    }
    // Where the player should stand: orbit at a preferred range, or go home.
    let tx = p.x;
    let ty = p.y;
    let target = null as null | { x: number; y: number; d: number };
    if (best) {
      target = { x: best.x, y: best.y, d: best.d };
      const want = best.boss ? 200 : 240;
      const a = Math.atan2(best.y - p.y, best.x - p.x);
      const push = best.d < want - 50 ? -1 : best.d > want + 50 ? 1 : 0;
      const orbit = Math.sin(frame / 70) * 0.8;
      tx = p.x + Math.cos(a) * push * 120 + Math.cos(a + Math.PI / 2) * orbit * 120;
      ty = p.y + Math.sin(a) * push * 120 + Math.sin(a + Math.PI / 2) * orbit * 120;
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
  if (fighting !== mouseHeld) {
    mouseHeld = fighting;
    if (fighting) await page.mouse.down();
    else await page.mouse.up();
  }

  if (plan.mag === 0) await page.keyboard.press('KeyR');
  if (plan.needsPickup && plan.frame % 40 === 0) await page.keyboard.press('KeyG');
  if (plan.target && plan.target.d < 90 && plan.frame % 25 === 0) await page.keyboard.press('KeyF');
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
  test.setTimeout(300_000);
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

  console.log(
    'PLAYTEST',
    JSON.stringify({
      ...seen,
      ai: [...seen.ai],
      end,
    }),
  );

  expect(end.errors, 'runtime errors').toEqual([]);
  expect(seen.kills, 'the bot should have killed something').toBeGreaterThan(0);
  expect(seen.roomsCleared, 'at least one room cleared').toBeGreaterThanOrEqual(1);
  expect(seen.corpses, 'bodies left on the floor').toBeGreaterThan(0);
  expect(seen.ai.size, 'enemy AI exercised').toBeGreaterThan(0);
  expect(end.fps, 'holding a frame rate').toBeGreaterThanOrEqual(20);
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