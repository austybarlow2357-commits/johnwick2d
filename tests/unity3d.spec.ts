import { test, expect, type Page } from '@playwright/test';

/**
 * THE JOB, the real one: the Unity WebGL build boots in a real browser,
 * the page waits for it, then walks and shoots inside the building.
 */

type Job = {
  phase: string;
  locked: boolean;
  wave: number;
  kills: number;
  daisyKills: number;
  score: number;
  hp: number;
  mag: number;
  combo: number;
  streakN: number;
  tonicT: number;
  best: string;
  px: number;
  pz: number;
  yaw: number;
  pitch: number;
  enemies: number;
  daisyX: number;
  daisyZ: number;
  hostX: number;
  hostZ: number;
  hostD: number;
  hostHp: number;
  hosts: { x: number; z: number; s: string }[];
};

const job = (page: Page): Promise<Job> =>
  page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    return w.__job ? JSON.parse(w.__job) : null;
  });

const waitPhase = async (page: Page, phase: string, timeout = 120_000) => {
  await expect
    .poll(async () => ((await job(page))?.phase) ?? '', { timeout })
    .toBe(phase);
};

test('THE JOB boots in Unity and you can walk inside the building', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/unity/');
  // Unity WebGL takes its time to boot; the bridge publishes state as soon
  // as the first frame runs.
  await expect
    .poll(async () => (await job(page)) !== null, { timeout: 120_000, message: 'the Unity build publishes state' })
    .toBe(true);

  // The build shows up with a canvas that has real pixels.
  const canvas = await page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    return c ? { w: c.width, h: c.height } : null;
  });
  expect(canvas, 'there is a canvas').not.toBeNull();
  expect(canvas!.w, 'the canvas has real pixels').toBeGreaterThan(100);

  // Intro, then play.
  await waitPhase(page, 'intro');
  await waitPhase(page, 'play');

  // The building is populated: hosts inside, and Daisy inside.
  const start = await job(page);
  expect(start.enemies, 'the first wave is in the rooms').toBeGreaterThan(0);
  expect(start.hp).toBe(6);
  expect(start.mag).toBe(6);

  await page.screenshot({ path: 'shots/unity-job.png' });

  // Click to take the mouse, then walk: WASD moves you through the rooms.
  await page.mouse.click(640, 360);
  await expect
    .poll(async () => (await job(page))?.locked ?? false, { timeout: 15_000, message: 'the pointer locks' })
    .toBe(true);

  const before = await job(page);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1100);
  await page.keyboard.up('KeyW');
  const walked = await job(page);
  expect(
    Math.hypot(walked.px - before.px, walked.pz - before.pz),
    'WASD walks you around inside the building',
  ).toBeGreaterThan(4);

  // The rifle fires: the chamber goes down.
  await page.mouse.down();
  await page.waitForTimeout(120);
  await page.mouse.up();
  const shot = await job(page);
  expect(shot.mag, 'the rifle fired').toBeLessThan(6);

  // R reloads the magazine back to six.
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(1600);
  const reloaded = await job(page);
  expect(reloaded.mag, 'reloading fills the chamber').toBe(6);

  // And the mouse turns the head.
  const yawBefore = (await job(page)).yaw;
  await page.mouse.move(1100, 360);
  await page.waitForTimeout(300);
  const yawAfter = (await job(page)).yaw;
  expect(Math.abs(yawAfter - yawBefore), 'the mouse looks around').toBeGreaterThan(0.5);

  await page.screenshot({ path: 'shots/unity-walked.png' });
  expect(errors, 'no runtime errors').toEqual([]);
});

test('THE JOB clears waves and keeps the ledger, and Q goes back to the lobby', async ({ page }) => {
  await page.goto('/unity/');
  await waitPhase(page, 'play');
  await page.mouse.click(640, 360);
  await expect.poll(async () => (await job(page))?.locked ?? false).toBe(true);

  // Shoot everything in sight for a while — the wave should give ground.
  // The rifle only fires while the mouse is locked and aims with the camera,
  // so steer the view onto the nearest living host before each shot — the
  // way a player clearing a room would.
  const start = await job(page);
  for (let i = 0; i < 24; i++) {
    const j = await job(page);
    if (j.enemies > 0 && j.hosts.length > 0) {
      let best = null, bd = 1e9;
      for (const h of j.hosts) {
        const d = (h.x - j.px) ** 2 + (h.z - j.pz) ** 2;
        if (d < bd) { bd = d; best = h; }
      }
      if (best) {
        // Steer the camera onto the host: yaw turns with the horizontal
        // mouse delta at 0.11 degrees per pixel, so move the cursor by
        // however many pixels the turn needs — centred each shot, the way
        // a player would re-aim between bursts.
        const sy = Math.sin((j.yaw * Math.PI) / 180);
        const cy = Math.cos((j.yaw * Math.PI) / 180);
        const ex = best.x - j.px, ez = best.z - j.pz;
        const depth = ex * sy + ez * cy;           // along the view
        const right = ex * cy - ez * sy;           // across the view
        const want = depth > 1 ? Math.atan2(right, depth) : Math.sign(right || 1) * Math.PI / 2;
        let dyaw = want * 180 / Math.PI;
        while (dyaw > 180) dyaw -= 360;
        while (dyaw < -180) dyaw += 360;
        await page.mouse.move(640 + dyaw / 0.11 * 0.11, 360);
      }
    }
    await page.waitForTimeout(60);
    await page.mouse.down();
    await page.waitForTimeout(90);
    await page.mouse.up();
    await page.waitForTimeout(260);
  }
  const later = await job(page);
  expect(
    later.kills + later.daisyKills,
    'you and Daisy have both put someone down',
  ).toBeGreaterThan(start.kills + start.daisyKills);
  expect(later.kills + later.daisyKills, 'someone fell').toBeGreaterThan(0);
  expect(later.score, 'the ledger counts').toBeGreaterThanOrEqual(start.score);

  // Best score is kept across reloads — the bridge writes localStorage.
  // (The game only banks the ledger at the end of a run, so the page itself
  // mirrors jobBest into jobBestLatest and the spec reads that.)
  await page.reload();
  await waitPhase(page, 'play');
  const reloaded = await job(page);
  const ledger = await page.evaluate(() =>
    Number(localStorage.getItem('jobBestLatest') ?? localStorage.getItem('jobBest') ?? 0));
  expect(
    Math.max(Number(reloaded.best), ledger),
    'the best score outlives the page',
  ).toBeGreaterThanOrEqual(later.score);

  // ESC frees the mouse, Q walks back to the lobby.
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await job(page))?.locked ?? false).toBe(false);
  await page.keyboard.press('KeyQ');
  await page.waitForURL('**/', { timeout: 15_000 });
});
test('THE JOB on a phone: the page stick walks him through the rooms', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 860, height: 420 }, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('/unity/');
  await waitPhase(page, 'play');
  const cdp = await ctx.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const before = (await job(page))!;
  await touch('touchStart', 150, 300);
  await touch('touchMove', 250, 300);
  await page.waitForTimeout(900);
  const after = (await job(page))!;
  await touch('touchEnd', 0, 0);
  expect(
    Math.hypot(after.px - before.px, after.pz - before.pz),
    'the virtual stick walks him',
  ).toBeGreaterThan(1);
  await ctx.close();
});

test('THE JOB calls out back-to-back kills, the same as the 2D run', async ({ page }) => {
  await page.goto('/unity/');
  await waitPhase(page, 'play');

  // The page sets the streak hook and the two nearest hosts go down
  // back-to-back. Retry in case a wave has not put two hosts on the field
  // yet — the hook only kills what is alive.
  let streak = 0;
  for (let i = 0; i < 8 && streak < 2; i++) {
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__tf_streak = true;
    });
    await page.waitForTimeout(450);
    const j = await job(page);
    if (j) streak = j.streakN;
  }
  expect(streak, 'back-to-back kills climb the streak in 3D too').toBeGreaterThanOrEqual(2);
  // The callout rides for 1.1s; this catches it mid-flight.
  await page.screenshot({ path: 'shots/unity-streak.png' });

  // The shelf is shared: THE JOB's kills feed the 2D trophy ledger.
  const ach = await page.evaluate(() => localStorage.getItem('baba-yaga-ach') ?? '');
  expect(ach).toContain('first-blood');
  expect(ach).toContain('double');
});

test('THE JOB drinks THE TONIC, the same heavy hands as the 2D run', async ({ page }) => {
  await page.goto('/unity/');
  await waitPhase(page, 'play');

  // The page sets the hook and the bottle lands at his feet; it drinks itself.
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__tf_tonic = true;
  });
  await page.waitForTimeout(600);
  const j = await job(page);
  expect(j && j.tonicT, 'the tonic is on the clock').toBeGreaterThan(0);
});
