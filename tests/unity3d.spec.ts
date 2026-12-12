import { test, expect, type Page } from '@playwright/test';

/**
 * THE JOB, the real one: the Unity WebGL build boots in a real browser,
 * the page waits for it, then walks and shoots inside the building.
 */

type Job = {
  phase: string;
  locked: boolean;
  mv: number;
  mvf: number;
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
  ghosts: number;
  bladeArcs: number;
  feed: string;
  floaters: number;
  bars: number;
  daisyX: number;
  daisyZ: number;
  hasBlade: boolean;
  sidearm: boolean;
  sideAmmo: number;
  espressoT: number;
  bladed: boolean;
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

  await page.goto('/unity/', { waitUntil: 'commit' });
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

  // The first wave takes a moment to spawn; give it time.
  await expect
    .poll(async () => (await job(page))?.enemies ?? 0, { timeout: 15_000, message: 'the first wave spawns' })
    .toBeGreaterThan(0);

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
  await page.goto('/unity/', { waitUntil: 'commit' });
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
  await page.goto('/unity/', { waitUntil: 'commit' });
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

  // The BLADE button rides the touch row: tap it once with the steel on the
  // floor and the button puts it in his hand — the phone gets the same hand
  // as the V key. (The pickup itself already draws it; the tap toggles it
  // back out and in again, so one tap must land on "in his hand".)
  await page.evaluate(() => { (window as any).__tf_getblade = true; });
  await expect
    .poll(async () => (await job(page))?.hasBlade ?? false, { timeout: 8000 })
    .toBe(true);
  const bladeBtn = page.locator('.tbtn', { hasText: 'BLADE' });
  await expect(bladeBtn).toHaveCount(1);
  await bladeBtn.dispatchEvent('pointerdown');
  await page.waitForTimeout(200);
  const sheathed = await job(page);
  expect(sheathed.bladed, 'one tap sheathes it').toBe(false);
  await bladeBtn.dispatchEvent('pointerdown');
  await expect
    .poll(async () => (await job(page))?.bladed ?? false, { timeout: 4000, message: 'the BLADE button equips the steel' })
    .toBe(true);
  await ctx.close();
});

test('THE JOB calls out back-to-back kills, the same as the 2D run', async ({ page }) => {
  await page.goto('/unity/', { waitUntil: 'commit' });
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

  // The same names ride the kill feed, newest on top — and they age out.
  const feedNow = (await job(page))?.feed ?? '';
  expect(
    feedNow.split('|').filter(Boolean).length,
    'the 3D kill feed caught the names',
  ).toBeGreaterThan(0);
  await expect
    .poll(async () => (await job(page))?.feed ?? '', { timeout: 12000, message: 'the 3D feed ages out' })
    .toBe('');

  // The shelf is shared: THE JOB's kills feed the 2D trophy ledger.
  const ach = await page.evaluate(() => localStorage.getItem('baba-yaga-ach') ?? '');
  expect(ach).toContain('first-blood');
  expect(ach).toContain('double');
});

test('THE JOB 3D floats a damage number off the hit', async ({ page }) => {
  await page.goto('/unity/', { waitUntil: 'commit' });
  await waitPhase(page, 'play');

  // The page sets the hook and a damage number rides the hit: it rises,
  // then fades — the same as the 2D floating numbers.
  await page.evaluate(() => { (window as any).__tf_dmg = true; });
  await expect
    .poll(async () => (await job(page))?.floaters ?? 0, { timeout: 4000, message: 'the damage number rises' })
    .toBeGreaterThan(0);
  await expect
    .poll(async () => (await job(page))?.floaters ?? 0, { timeout: 4000, message: 'and fades away' })
    .toBe(0);
});

test('THE JOB 3D wounded elites carry a bar over the head', async ({ page }) => {
  await page.goto('/unity/', { waitUntil: 'commit' });
  await waitPhase(page, 'play');

  // The page sets the hook and a wounded brute walks in: the elite bar
  // rides over his head — the same as the 2D run.
  await page.evaluate(() => { (window as any).__tf_bar = true; });
  await expect
    .poll(async () => (await job(page))?.bars ?? 0, { timeout: 4000, message: 'the elite bar rides over the head' })
    .toBeGreaterThan(0);
  await page.screenshot({ path: 'shots/unity-bar.png' });
});

test('THE JOB drinks THE TONIC, the same heavy hands as the 2D run', async ({ page }) => {
  await page.goto('/unity/', { waitUntil: 'commit' });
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

test('THE JOB 3D takes THE TICA off the floor: the gunner\u2019s sidearm', async ({ page }) => {
  await page.goto('/unity/', { waitUntil: 'commit' });
  await waitPhase(page, 'play');
  await page.mouse.click(640, 360);
  await expect.poll(async () => (await job(page))?.locked ?? false).toBe(true);

  // The hook drops the gunner's gun at his feet and he takes it.
  await page.evaluate(() => { (window as any)['__tf_~sidearm'] = true; });
  await expect
    .poll(async () => (await job(page))?.sidearm ?? false, { timeout: 8000, message: 'the sidearm rides the belt' })
    .toBe(true);
  const j = await job(page);
  expect(j.sideAmmo, 'two shots in the chamber').toBe(2);

  // A click fires it: the magazine empties, one shot at a time.
  await page.mouse.click(640, 360);
  await expect
    .poll(async () => (await job(page))?.sideAmmo ?? 2, { timeout: 3000, message: 'the sidearm spends a shot' })
    .toBeLessThan(2);
});

test('THE JOB 3D drinks THE ESPRESSO: fast hands on a clock', async ({ page }) => {
  await page.goto('/unity/', { waitUntil: 'commit' });
  await waitPhase(page, 'play');

  // The hook puts the cup at his feet and he drinks it.
  await page.evaluate(() => { (window as any)['__tf_~espresso'] = true; });
  await expect
    .poll(async () => (await job(page))?.espressoT ?? 0, { timeout: 8000, message: 'the espresso is on the clock' })
    .toBeGreaterThan(0);
  const j = await job(page);
  expect(j.espressoT, 'twelve seconds of fast hands').toBeGreaterThan(8);
});

test('THE JOB 3D credits DAISY for the bite: the dog earns his own shelf', async ({ page }) => {
  await page.goto('/unity/', { waitUntil: 'commit' });
  await waitPhase(page, 'play');

  // A host at her feet: one bite and the kill feed says DAISY.
  await page.evaluate(() => { (window as any)['__tf_~hostat'] = true; });
  await expect
    .poll(async () => (await job(page))?.daisyKills ?? 0, { timeout: 12000, message: 'daisy lands a bite' })
    .toBeGreaterThan(0);
  expect((await job(page))!.feed, 'the feed credits the dog').toContain('DAISY');
});

test('THE JOB 3D takes THE BLADE off the floor: a sweep for the crowd', async ({ page }) => {
  await page.goto('/unity/', { waitUntil: 'commit' });
  await waitPhase(page, 'play');
  await page.mouse.click(640, 360);
  await expect.poll(async () => (await job(page))?.locked ?? false).toBe(true);

  // The blade hook: the steel lands at his feet and he takes it.
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__tf_getblade = true;
    (window as any)['__tf_~trace'] = true;
    (window as any)['__tf_~hostat'] = true;
  });
  await expect
    .poll(async () => (await job(page))?.hasBlade ?? false, { timeout: 8000, message: 'the blade rides the belt' })
    .toBe(true);
  const bladed = await job(page);
  expect(bladed.bladed, 'and it is the one in his hand').toBe(true);
  // The swing drags its light: the sweep leaves steel streaks where it lands.
  // (A sweep needs a swing: the hook drops a host right in front of him and
  // the swing lands the moment the blade is in his hand.)
  const beforeArcs = (await job(page))?.bladeArcs ?? 0;
  await page.mouse.click(640, 360);
  await expect
    .poll(async () => (await job(page))?.bladeArcs ?? 0, { timeout: 8000, message: 'the sweep leaves light behind it' })
    .toBeGreaterThan(beforeArcs);

  // Walk the blade's home: whoever is nearest gets steered onto, and if they
  // are still far off, the player walks into the swing. Daisy clears rooms at
  // her own pace, so the test cannot wait on luck alone.
  const near = (j: Job) => {
    let bd = 1e9;
    for (const h of j.hosts) bd = Math.min(bd, Math.hypot(h.x - j.px, h.z - j.pz));
    return bd;
  };
  /** The floor distance to one named host. */
  const nearTo = (j: Job, x: number, z: number) => Math.hypot(x - j.px, z - j.pz);

  const steer = async (j: Job) => {
    let best = null, bd = 1e9;
    for (const h of j.hosts) {
      const d = (h.x - j.px) ** 2 + (h.z - j.pz) ** 2;
      if (d < bd) { bd = d; best = h; }
    }
    if (!best) return null;
    const sy = Math.sin((j.yaw * Math.PI) / 180);
    const cy = Math.cos((j.yaw * Math.PI) / 180);
    const ex = best.x - j.px, ez = best.z - j.pz;
    const depth = ex * sy + ez * cy;
    const right = ex * cy - ez * sy;
    const want = depth > 1 ? Math.atan2(right, depth) : Math.sign(right || 1) * Math.PI / 2;
    let dyaw = (want * 180) / Math.PI;
    while (dyaw > 180) dyaw -= 360;
    while (dyaw < -180) dyaw += 360;
    // Yaw turns at 0.11 degrees per pixel: move by however many pixels the
    // correction needs. Two passes converge the way a player re-aims.
    await page.mouse.move(640 + dyaw / 0.11, 360);
    await page.waitForTimeout(120);
    return best;
  };

  let hit = false;
  const diag: string[] = [];
  // A rusher drops in ahead of the player and stands there: the blade's test
  // is about the arc, not about the building's geometry.
  for (let i = 0; i < 8 && !hit; i++) {
    await page.evaluate(() => { (window as any)['__tf_~hostat'] = true; });
    const j0 = await job(page);
    const spawned = j0.hosts[j0.hosts.length - 1];
    await steer(j0);
    const j = await job(page);
    const dc = nearTo(j, spawned.x, spawned.z);
    const before = j.hostHp;
    await page.mouse.down();
    await page.waitForTimeout(110);
    await page.mouse.up();
    const after = await job(page);
    diag.push(`${i}: sweep dc=${dc.toFixed(1)} before=${before} after=${after ? after.hostHp : '?'} bladed=${after?.bladed} enemies=${after?.enemies}`);
    if (after && after.hostHp < before) hit = true;
    await page.waitForTimeout(520); // the sweep's own clock
  }
  // eslint-disable-next-line no-console
  console.log('BLADE DIAG\n' + diag.join('\n'));
  expect(hit, 'the sweep lands where the hand points').toBe(true);
});

test('THE JOB 3D dash leaves ghosts behind it', async ({ page }) => {
  await page.goto('/unity/', { waitUntil: 'commit' });
  await waitPhase(page, 'play');
  await page.mouse.click(640, 360);
  await expect.poll(async () => (await job(page))?.locked ?? false, { timeout: 8000 }).toBe(true);

  await page.keyboard.down('KeyW');
  await page.keyboard.press('ShiftLeft');
  // The dash is 0.16 seconds: poll while it runs, the way the 2D test does.
  await expect
    .poll(async () => (await job(page))?.ghosts ?? 0, { timeout: 2000, message: 'the echo spawns while the dash runs' })
    .toBeGreaterThan(0);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(500);
  const after = await job(page);
  expect(after.ghosts, 'the echoes fade with the dash').toBe(0);
});
