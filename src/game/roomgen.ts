import type { Biome, EnemyKind, Prop, Room, Wave } from './types.js';
import { RNG, clamp } from '../core/math.js';
import { biomeForFloor, budgetFor, costOf, enemyPoolFor, wantsRonin, BOSS_CYCLE } from '../data/palette.js';
import { makeFloorCanvas, propTint } from '../render/props.js';
import { inSpawnZone, makeProp, overlapsAny } from './physics.js';

const ROOM_NAMES: Record<string, string[]> = {
  continental: ['THE LOBBY', 'THE BAR', 'MEZZANINE', 'PRIVATE ROOM', 'THE BALLROOM'],
  osaka: ['THE GARDEN', 'NOODLE BAR', 'SKYBRIDGE', 'THE KARAOKE ROOM', 'THE PENTHOUSE'],
  berlin: ['THE SAFEHOUSE', 'THE MOTORPOOL', 'THE ATRIUM', 'THE CROSSING', 'THE VAULT'],
  paris: ['LE DÔME', 'THE GLASS HALL', 'THE MIRROR ROOM', 'THE OPERA BOX', 'THE ROOFTOP'],
};

export const BOSS_EVERY = 5;

/** Which boss takes the floor on a boss room — they rotate, every time. */
export function bossForRoom(index: number): { kind: EnemyKind; name: string; sub: string } {
  const nth = Math.max(0, Math.floor((index + 1) / BOSS_EVERY) - 1);
  return BOSS_CYCLE[nth % BOSS_CYCLE.length];
}

interface LayoutCtx {
  rng: RNG;
  w: number;
  h: number;
  props: Prop[];
  id: number;
  biome: Biome;
  /** Rooftops: no perimeter, an open sky. The furniture packs still fill them. */
  outdoor: boolean;
  /** The usable zones the structure cut out — rugs and dressing follow them. */
  zones: Zone[];
  /** Doorway gaps the walls leave, for baked jambs and thresholds. */
  gaps: { x: number; y: number; vertical: boolean; width: number }[];
}

function add(
  ctx: LayoutCtx, kind: Prop['kind'], x: number, y: number, w: number, h: number, height: number,
  opts: Partial<Prop> & { force?: boolean } = {},
) {
  const p = makeProp(ctx.id++, kind, x, y, w, h, height, {
    tint: opts.tint ?? propTint(kind, ctx.biome),
    phase: ctx.rng.range(0, 6.28),
    ...opts,
  });
  if (!opts.force && !overlapsAny(p, ctx.props, kind === 'railing' ? 10 : 30)) {
    ctx.props.push(p);
    return p;
  }
  if (opts.force) {
    ctx.props.push(p);
    return p;
  }
  return null;
}

// ---------------------------------------------------------------------------
// architecture — walls, doorways, and the zones they cut out
// ---------------------------------------------------------------------------

interface Zone {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type Structure = 'chambers' | 'corridor' | 'split' | 'cross' | 'open';

/** An interior wall segment, centred like every other prop. Architecture. */
function wall(c: LayoutCtx, cx: number, cy: number, len: number, vertical: boolean) {
  const t = 30;
  const p = add(c, 'wall', cx, cy, vertical ? t : len, vertical ? len : t, 86, {
    solid: true, destructible: false, force: true,
  });
  // Every wall is architecture: the floor canvas bakes its skirt and shadow.
  if (p) p.baked = true;
}

/** A wall run between two coordinates, with an optional doorway gap in it. */
function wallRun(
  c: LayoutCtx, from: number, to: number, fixed: number, vertical: boolean,
  gap?: { at: number; width: number },
) {
  const inset = 64;
  // On the roof there is no perimeter to run walls between — only interior ones.
  if (c.outdoor && !gap) return;
  const a = from + inset;
  const b = to - inset;
  if (!gap) {
    wall(c, (a + b) / 2, fixed, b - a, vertical);
    return;
  }
  const g0 = gap.at - gap.width / 2;
  const g1 = gap.at + gap.width / 2;
  if (g0 - a > 70) wall(c, (a + g0) / 2, fixed, g0 - a, vertical);
  if (b - g1 > 70) wall(c, (g1 + b) / 2, fixed, b - g1, vertical);
  c.gaps.push({
    x: vertical ? fixed : gap.at,
    y: vertical ? gap.at : fixed,
    vertical,
    width: gap.width,
  });
}

/**
 * Builds the interior walls and returns the usable zones they cut out.
 * Zone order matters to the furniture packs: zones[0] is the main fight space.
 */
function buildStructure(c: LayoutCtx, s: Structure): Zone[] {
  const { w, h } = c;
  switch (s) {
    case 'chambers': {
      // Side chambers left and right, a corridor down the middle.
      wallRun(c, 0, h, w * 0.3, true, { at: h * 0.5, width: 220 });
      wallRun(c, 0, h, w * 0.7, true, { at: h * 0.5, width: 220 });
      return [
        { x0: w * 0.3 + 70, y0: 110, x1: w * 0.7 - 70, y1: h - 110 },
        { x0: 110, y0: 110, x1: w * 0.3 - 70, y1: h - 110 },
        { x0: w * 0.7 + 70, y0: 110, x1: w - 110, y1: h - 110 },
      ];
    }
    case 'corridor': {
      // Two long walls with staggered gaps — an S-route through the room.
      wallRun(c, 0, w, h * 0.34, false, { at: w * 0.3, width: 230 });
      wallRun(c, 0, w, h * 0.66, false, { at: w * 0.7, width: 230 });
      return [
        { x0: 110, y0: h * 0.34 + 70, x1: w - 110, y1: h * 0.66 - 70 },
        { x0: 110, y0: 110, x1: w - 110, y1: h * 0.34 - 70 },
        { x0: 110, y0: h * 0.66 + 70, x1: w - 110, y1: h - 110 },
      ];
    }
    case 'split': {
      // A front hall (the lobby) and two back rooms.
      wallRun(c, 0, w, h * 0.44, false, { at: w * 0.5, width: 280 });
      wallRun(c, 0, h * 0.44, w * 0.56, true, { at: h * 0.17, width: 190 });
      return [
        { x0: 110, y0: h * 0.44 + 70, x1: w - 110, y1: h - 110 },
        { x0: 110, y0: 110, x1: w * 0.56 - 70, y1: h * 0.44 - 70 },
        { x0: w * 0.56 + 70, y0: 110, x1: w - 110, y1: h * 0.44 - 70 },
      ];
    }
    case 'cross': {
      // Four stub walls around a central plaza — cover lanes, not a box.
      wall(c, w * 0.32, h * 0.2, h * 0.32, true);
      wall(c, w * 0.68, h * 0.8, h * 0.32, true);
      wall(c, w * 0.22, h * 0.56, w * 0.26, false);
      wall(c, w * 0.78, h * 0.44, w * 0.26, false);
      return [{ x0: 110, y0: 110, x1: w - 110, y1: h - 110 }];
    }
    default:
      return [{ x0: 110, y0: 110, x1: w - 110, y1: h - 110 }];
  }
}

// ---------------------------------------------------------------------------
// furniture helpers — rows and grids, so nothing is ever "randomly placed"
// ---------------------------------------------------------------------------

function row(
  c: LayoutCtx, x: number, y: number, n: number, dx: number, dy: number,
  kind: Prop['kind'], w: number, h: number, height: number, opts: Partial<Prop> = {},
) {
  for (let i = 0; i < n; i++) add(c, kind, x + dx * i, y + dy * i, w, h, height, opts);
}

function grid(
  c: LayoutCtx, x0: number, y0: number, cols: number, rowsN: number, dx: number, dy: number,
  kind: Prop['kind'], w: number, h: number, height: number, opts: Partial<Prop> = {},
) {
  for (let r = 0; r < rowsN; r++) {
    for (let i = 0; i < cols; i++) add(c, kind, x0 + i * dx, y0 + r * dy, w, h, height, opts);
  }
}

function chandelier(c: LayoutCtx, x: number, y: number) {
  add(c, 'chandelier', x, y, 96, 96, 150, { solid: false, blocksBullets: true, destructible: true, hp: 40 });
}

function plantPair(c: LayoutCtx, x: number, y: number, spread: number) {
  for (const sx of [-1, 1]) {
    add(c, 'plant', x + sx * spread, y, 46, 46, 22, { destructible: true, hp: 30 });
  }
}

/** Two sofas facing each other across a table — a lounge, not scattered seats. */
function sofaSet(c: LayoutCtx, x: number, y: number) {
  add(c, 'sofa', x, y - 92, 150, 50, 22);
  add(c, 'sofa', x, y + 92, 150, 50, 22);
  add(c, 'table', x, y, 88, 58, 15, { destructible: true, hp: 34 });
  add(c, 'plant', x - 130, y, 42, 42, 20, { destructible: true, hp: 26 });
}

// ---------------------------------------------------------------------------
// furniture packs — one per biome, three per biome. Each fills the zones the
// walls cut out with furniture that belongs in that kind of place.
// ---------------------------------------------------------------------------

type Pack = (c: LayoutCtx, z: Zone[]) => void;

/** Hotel lobby: a staff desk, luggage, a lounge, and doors flanked by plants. */
const lobbyPack: Pack = (c, z) => {
  const front = z[0];
  const cx = (front.x0 + front.x1) / 2;
  // The reception desk, staffed side against the back wall.
  const dx = cx + (front.x1 - front.x0) * 0.18;
  const dy = front.y0 + 96;
  add(c, 'desk', dx, dy, 320, 62, 30);
  row(c, dx - 74, dy - 66, 2, 74, 0, 'stool', 30, 30, 18);
  add(c, 'crate', dx + 208, dy + 16, 54, 54, 36);
  add(c, 'crate', dx + 258, dy + 22, 44, 44, 30);
  add(c, 'barrel', dx + 232, dy + 58, 40, 40, 34);
  // A lounge to wait in.
  sofaSet(c, front.x0 + 240, (front.y0 + front.y1) / 2 + 40);
  // The doors get plants, symmetric, and the middle gets a chandelier.
  plantPair(c, cx - 40, front.y1 - 60, 150);
  chandelier(c, cx - 60, (front.y0 + front.y1) / 2 - 40);
  // Pillars flanking the doorway through to the back rooms.
  add(c, 'pillar', c.w * 0.5 - 190, c.h * 0.44 - 6, 56, 56, 74);
  add(c, 'pillar', c.w * 0.5 + 190, c.h * 0.44 - 6, 56, 56, 74);
  // Side chambers get waiting chairs and a console table.
  for (const side of [z[1], z[2]]) {
    if (!side) continue;
    const sx = (side.x0 + side.x1) / 2;
    const sy = (side.y0 + side.y1) / 2;
    row(c, sx - 60, side.y0 + 90, 2, 60, 0, 'stool', 32, 32, 19);
    add(c, 'table', sx, sy + 60, 110, 46, 16);
    plantPair(c, sx, side.y1 - 70, 90);
  }
};

/** A bar: U-shaped counter with stools, tables in rows, a piano in the corner. */
const barPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  add(c, 'counter', cx + 130, cy - 40, 320, 56, 34);
  add(c, 'counter', cx + 262, cy + 66, 56, 150, 34);
  // Stools in a neat row down the front of the bar.
  row(c, cx + 20, cy + 34, 4, 66, 0, 'stool', 30, 30, 19);
  // Dining tables in a grid on the far side.
  grid(c, main.x0 + 120, main.y0 + 110, 2, 2, 150, 170, 'table', 92, 64, 16, {
    destructible: true, hp: 34,
  });
  add(c, 'piano', main.x1 - 130, main.y0 + 110, 150, 92, 44, { tint: '#191a20' });
  chandelier(c, cx, cy);
  plantPair(c, main.x0 + 70, main.y1 - 80, 60);
  for (const side of [z[1], z[2]]) {
    if (!side) continue;
    grid(c, side.x0 + 90, side.y0 + 120, 2, 1, 140, 0, 'table', 88, 62, 16, { destructible: true, hp: 34 });
    plantPair(c, (side.x0 + side.x1) / 2, side.y1 - 80, 80);
  }
};

/** Ballroom: mirrors along the wall, a row of chandeliers, open floor. */
const ballroomPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  row(c, main.x0 + 120, main.y0 + 26, 4, (main.x1 - main.x0 - 240) / 3, 0, 'mirror', 150, 20, 52, {
    destructible: true, hp: 46,
  });
  row(c, cx - 240, cy, 3, 240, 0, 'chandelier', 90, 90, 140, {
    solid: false, blocksBullets: true, destructible: true, hp: 40,
  });
  add(c, 'piano', main.x0 + 140, main.y1 - 120, 150, 92, 44, { tint: '#191a20' });
  for (const sx of [-1, 1]) {
    add(c, 'statue', cx + sx * (main.x1 - main.x0) * 0.4, cy + (sx > 0 ? 140 : -140), 54, 54, 46, {
      destructible: true, hp: 70,
    });
  }
  plantPair(c, main.x0 + 80, main.y0 + 90, 40);
  plantPair(c, main.x1 - 80, main.y1 - 90, 40);
};

/** A garden: plants in rows, a statue centred, low tables among the beds. */
const gardenPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  grid(c, main.x0 + 110, main.y0 + 120, 3, 2, (main.x1 - main.x0 - 220) / 2, (main.y1 - main.y0 - 240) / 1, 'plant', 48, 48, 24, {
    destructible: true, hp: 30,
  });
  add(c, 'statue', cx, cy, 60, 60, 52, { destructible: true, hp: 80 });
  for (const sx of [-1, 1]) {
    add(c, 'railing', cx + sx * 130, cy, 16, 200, 30);
  }
  row(c, cx - 150, cy + 190, 3, 150, 0, 'table', 84, 60, 15, { destructible: true, hp: 34 });
};

/** Noodle bar: a short counter with stools, small tables, a sign. */
const noodlePack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  add(c, 'counter', cx, main.y0 + 110, 360, 54, 32);
  row(c, cx - 120, main.y0 + 196, 4, 80, 0, 'stool', 30, 30, 19);
  grid(c, main.x0 + 130, cy + 40, 3, 1, 160, 0, 'table', 76, 60, 15, { destructible: true, hp: 34 });
  add(c, 'sign', cx + 240, main.y0 + 90, 60, 26, 40, { solid: false });
  plantPair(c, main.x1 - 90, main.y1 - 90, 50);
  chandelier(c, cx, cy + 60);
};

/** Karaoke room: a stage, mirrors, and table clusters facing it. */
const karaokePack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  add(c, 'counter', cx, main.y0 + 90, 340, 70, 26); // the stage
  add(c, 'sign', cx, main.y0 + 40, 90, 24, 46, { solid: false });
  row(c, main.x0 + 110, main.y0 + 26, 3, (main.x1 - main.x0 - 220) / 2, 0, 'mirror', 140, 20, 52, {
    destructible: true, hp: 46,
  });
  grid(c, main.x0 + 170, main.y0 + 210, 3, 2, 250, 170, 'table', 92, 64, 16, { destructible: true, hp: 34 });
  chandelier(c, cx, (main.y0 + main.y1) / 2 + 40);
  plantPair(c, main.x0 + 80, main.y1 - 80, 50);
  plantPair(c, main.x1 - 80, main.y1 - 80, 50);
};

/** Motorpool: crates and barrels stacked along the walls, cars in a row. */
const motorpoolPack: Pack = (c, z) => {
  const main = z[0];
  row(c, main.x0 + 90, main.y0 + 60, 5, 96, 0, 'crate', 54, 54, 36, { destructible: true, hp: 40 });
  row(c, main.x0 + 120, main.y1 - 70, 4, 88, 0, 'barrel', 44, 44, 40, { destructible: true, hp: 36 });
  add(c, 'car', (main.x0 + main.x1) / 2 - 60, (main.y0 + main.y1) / 2 + 40, 190, 96, 48, { tint: '#3b4450' });
  add(c, 'car', (main.x0 + main.x1) / 2 + 170, (main.y0 + main.y1) / 2 + 40, 190, 96, 48, { tint: '#4a3b3b' });
  add(c, 'counter', main.x1 - 90, (main.y0 + main.y1) / 2 - 120, 56, 200, 32); // workbench
  add(c, 'railing', (main.x0 + main.x1) / 2, main.y0 + 170, 340, 16, 30);
};

/** Office floor: desks in facing rows, a meeting table, shelves. */
const officePack: Pack = (c, z) => {
  const main = z[0];
  // Two facing rows of desks with an aisle between — an office, not clutter.
  grid(c, main.x0 + 130, main.y0 + 120, 3, 2, 190, 210, 'desk', 140, 58, 28);
  add(c, 'counter', main.x1 - 80, (main.y0 + main.y1) / 2, 52, 240, 40); // shelving
  for (const side of [z[1], z[2]]) {
    if (!side) continue;
    const sx = (side.x0 + side.x1) / 2;
    const sy = (side.y0 + side.y1) / 2;
    add(c, 'table', sx, sy, 190, 104, 18);
    row(c, sx - 90, sy - 84, 3, 90, 0, 'stool', 30, 30, 19);
    row(c, sx - 90, sy + 84, 3, 90, 0, 'stool', 30, 30, 19);
  }
  plantPair(c, main.x0 + 80, main.y1 - 80, 50);
};

/** The vault: a ring of crates around heavy doors, light only from above. */
const vaultPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  for (const [ox, oy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    add(c, 'crate', cx + ox * 200, cy + oy * 150, 56, 56, 38, { destructible: true, hp: 42 });
    add(c, 'barrel', cx + ox * 260, cy + oy * 90, 44, 44, 40, { destructible: true, hp: 36 });
  }
  add(c, 'statue', cx, cy, 58, 58, 50, { destructible: true, hp: 80 });
  add(c, 'railing', cx, cy - 230, 380, 16, 30);
  add(c, 'railing', cx, cy + 230, 380, 16, 30);
  chandelier(c, cx, cy);
};

/** Paris salon: sofa clusters, mirrors, and a chandelier row. */
const salonPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  sofaSet(c, main.x0 + 200, cy - 120);
  sofaSet(c, main.x1 - 200, cy + 120);
  row(c, cx - 200, main.y0 + 30, 3, 200, 0, 'mirror', 140, 20, 52, { destructible: true, hp: 46 });
  row(c, cx - 180, cy, 2, 360, 0, 'chandelier', 90, 90, 140, {
    solid: false, blocksBullets: true, destructible: true, hp: 40,
  });
  add(c, 'piano', cx, main.y1 - 110, 150, 92, 44, { tint: '#191a20' });
};

/** Gallery: statues and mirrors on an alternating rhythm, benches between. */
const galleryPack: Pack = (c, z) => {
  const main = z[0];
  row(c, main.x0 + 120, main.y0 + 30, 4, (main.x1 - main.x0 - 240) / 3, 0, 'mirror', 130, 20, 52, {
    destructible: true, hp: 46,
  });
  row(c, main.x0 + 160, (main.y0 + main.y1) / 2, 3, (main.x1 - main.x0 - 320) / 2, 0, 'statue', 50, 50, 46, {
    destructible: true, hp: 70,
  });
  row(c, main.x0 + 200, (main.y0 + main.y1) / 2 + 130, 3, (main.x1 - main.x0 - 400) / 2, 0, 'stool', 90, 34, 20);
  chandelier(c, (main.x0 + main.x1) / 2, main.y0 + 160);
  chandelier(c, (main.x0 + main.x1) / 2, main.y1 - 160);
};

/** Mirror room: mirrored walls and a centrepiece — sightlines everywhere. */
const mirrorPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  for (let i = 0; i < 3; i++) {
    const y = main.y0 + 90 + i * ((main.y1 - main.y0 - 180) / 2);
    for (const sx of [-1, 1]) {
      add(c, 'mirror', cx + sx * (main.x1 - main.x0) * 0.24, y, 150, 20, 52, { destructible: true, hp: 46 });
    }
  }
  chandelier(c, cx, cy);
  for (const sx of [-1, 1]) {
    add(c, 'statue', cx + sx * (main.x1 - main.x0) * 0.38, cy, 54, 54, 46, { destructible: true, hp: 70 });
  }
};

/** The boss arena: open floor, corner pillars, railings to read the edges. */
const bossPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  add(c, 'railing', cx, main.y0 + 60, 420, 16, 30);
  add(c, 'railing', cx, main.y1 - 60, 420, 16, 30);
  for (const sx of [-1, 1]) {
    add(c, 'pillar', cx + sx * (main.x1 - main.x0) * 0.4, cy, 54, 54, 70);
    add(c, 'plant', cx + sx * (main.x1 - main.x0) * 0.36, cy + (sx > 0 ? 200 : -200), 44, 44, 20, {
      destructible: true, hp: 26,
    });
  }
  chandelier(c, cx, cy);
};

const PACKS: Record<string, Pack[]> = {
  continental: [lobbyPack, barPack, ballroomPack],
  osaka: [gardenPack, noodlePack, karaokePack],
  berlin: [motorpoolPack, officePack, vaultPack],
  paris: [salonPack, galleryPack, mirrorPack],
};

function spawnPointFor(door: { x: number; y: number }, rng: RNG, w: number, h: number) {
  const inward = 74;
  let x = door.x;
  let y = door.y;
  if (y < h / 2) y += inward;
  else y -= inward;
  if (x < w / 2) x += inward;
  else x -= inward;
  x += rng.range(-40, 40);
  y += rng.range(-30, 30);
  return { x, y };
}

function buildWaves(
  rng: RNG, index: number, isBoss: boolean, doors: Room['doors'], w: number, h: number, budgetMult: number,
): Wave[] {
  const pool = enemyPoolFor(index);
  const bossKind = bossForRoom(index).kind;
  const waves: Wave[] = [];
  const count = isBoss ? 2 : 1 + (index >= 3 ? 1 : 0) + (index >= 8 ? 1 : 0);
  const total = isBoss ? 0 : budgetFor(index, isBoss) * budgetMult;

  for (let wi = 0; wi < count; wi++) {
    let budget = total * (wi === count - 1 ? 0.55 : 0.45 / Math.max(1, count - 1)) + (wi === 0 ? total * 0.2 : 0);
    if (isBoss) budget = wi === 0 ? 0 : 3 + index * 0.8;
    const spawns: Wave['spawns'] = [];
    // The contract: a lone Ronin arrives with the last wave — one room before
    // the Cleaner without fail, and a coin-flip after that.
    const ronin = !isBoss && wi === count - 1 && wantsRonin(index, () => rng.range(0, 1));
    if (ronin) {
      const door = rng.pick(doors);
      const p = spawnPointFor(door, rng, w, h);
      spawns.push({ kind: 'ronin', x: p.x, y: p.y, dx: door.x, dy: door.y });
    }
    let guard = 0;
    while (budget > 0.8 && guard++ < 40) {
      const kind: EnemyKind = isBoss && wi === 0 && spawns.length === 0 ? bossKind : rng.pick(pool);
      const cost = costOf(kind);
      if (cost > budget + 1.2) continue;
      budget -= cost;
      const door = rng.pick(doors);
      const p = spawnPointFor(door, rng, w, h);
      spawns.push({ kind, x: p.x, y: p.y, dx: door.x, dy: door.y });
    }
    if (spawns.length === 0 && isBoss && wi === 0) {
      const door = rng.pick(doors);
      const p = spawnPointFor(door, rng, w, h);
      spawns.push({ kind: bossKind, x: p.x, y: p.y, dx: door.x, dy: door.y });
    }
    if (spawns.length) waves.push({ delay: wi === 0 ? 1.1 : rng.range(1.4, 2.6), spawns });
  }
  return waves;
}

export function generateRoom(index: number, seed: number, budgetMult = 1): Room {
  const floor = Math.floor(index / 3) + 1;
  const biome = biomeForFloor((floor - 1) % 4 + 1);
  const isBoss = (index + 1) % BOSS_EVERY === 0;
  const rng = new RNG((seed + index * 7919) >>> 0);

  // Room shape follows the structure: corridors run wide, splits run tall.
  let structure: Structure;
  let w: number;
  let h: number;
  if (isBoss) {
    structure = 'open';
    w = 1340 + Math.min(300, index * 20);
    h = 1040 + Math.min(220, index * 14);
  } else if (index === 0) {
    // The opening room is always the hotel lobby.
    structure = 'split';
    w = 1360;
    h = 1120;
  } else {
    const pick = rng.pick(['chambers', 'corridor', 'split', 'cross'] as Structure[]);
    structure = pick;
    if (pick === 'chambers' || pick === 'corridor') {
      w = 1560 + Math.min(300, index * 18);
      h = 880 + Math.min(200, index * 12);
    } else {
      w = 1320 + Math.min(260, index * 16);
      h = 1080 + Math.min(200, index * 12);
    }
  }

  // Rooftops: the run ends on an open sky, so every side is a door and the
  // perimeter wall steps down to a knee-high ledge.
  const outdoor = index > 0 && (index + 1) % 10 === 0;

  // Doors sit on the outer wall, aligned with where the structure leads.
  const doors: Room['doors'] = [];
  if (outdoor || isBoss || structure === 'open') {
    doors.push({ x: w / 2, y: 17, side: 'n' });
    doors.push({ x: w / 2, y: h - 17, side: 's' });
    doors.push({ x: 17, y: h / 2, side: 'w' });
    doors.push({ x: w - 17, y: h / 2, side: 'e' });
  } else if (structure === 'chambers' || structure === 'corridor') {
    doors.push({ x: 17, y: h * 0.5, side: 'w' });
    doors.push({ x: w - 17, y: h * 0.5, side: 'e' });
  } else if (structure === 'split') {
    doors.push({ x: w * 0.5, y: h - 17, side: 's' });
    doors.push({ x: w * 0.26, y: 17, side: 'n' });
    doors.push({ x: w * 0.8, y: 17, side: 'n' });
  } else {
    doors.push({ x: w * 0.34, y: 17, side: 'n' });
    doors.push({ x: w * 0.66, y: h - 17, side: 's' });
  }

  const props: Prop[] = [];
  const ctx: LayoutCtx = { rng, w, h, props, id: 1, biome, outdoor, zones: [], gaps: [] };
  const zones = buildStructure(ctx, structure);
  ctx.zones = zones;
  const packs = PACKS[biome.id] ?? PACKS.continental;
  // The furniture answers to the room's name, not to a coin flip — every
  // third room of a house gets the matching pack, like an authored plan.
  const pack = isBoss ? bossPack : packs[index % packs.length];
  pack(ctx, zones);

  // Keep the player's start clear.
  const cx = w / 2;
  const cy = h / 2;
  for (const p of props) {
    if (p.solid && inSpawnZone(p, cx, cy, 120)) {
      p.x += (p.x < cx ? -1 : 1) * 100;
      p.y += (p.y < cy ? -1 : 1) * 80;
    }
  }

  // Keep the doorways walkable. A door you step into and find a table is the
  // single most annoying error this game can make, so nothing solid lives in
  // the threshold or the sixty pixels of approach in front of it.
  const DOOR_IN: Record<string, [number, number]> = { n: [0, 1], s: [0, -1], w: [1, 0], e: [-1, 0] };
  for (const p of props) {
    if (!p.solid || p.kind === 'wall') continue;
    for (const d of doors) {
      const [nx, ny] = DOOR_IN[d.side];
      const ax = d.x + nx * 60;
      const ay = d.y + ny * 60;
      const ox = Math.abs(p.x - ax) - (p.w / 2 + 46);
      const oy = Math.abs(p.y - ay) - (p.h / 2 + 46);
      if (ox > 0 || oy > 0) continue;
      // Slide it along the wall, away from the doorway, until it is clear.
      const tx = ny !== 0 ? 1 : 0;
      const ty = nx !== 0 ? 1 : 0;
      const dir = (p.x - ax) * tx + (p.y - ay) * ty >= 0 ? 1 : -1;
      const need = (ox < 0 ? -ox : 0) + (oy < 0 ? -oy : 0) + 40;
      p.x = clamp(p.x + dir * need * tx, 100, w - 100);
      p.y = clamp(p.y + dir * need * ty, 100, h - 100);
    }
  }

  // The next room's name and theme — the exit door is dressed for it.
  const nextIndex = index + 1;
  const nextFloor = Math.floor(nextIndex / 3) + 1;
  const nextBiome = biomeForFloor((nextFloor - 1) % 4 + 1);
  const nextIsBoss = (nextIndex + 1) % BOSS_EVERY === 0;
  const nextNames = ROOM_NAMES[nextBiome.id] ?? ROOM_NAMES.continental;
  const nextName = nextIsBoss ? bossForRoom(nextIndex).name : nextNames[nextIndex % nextNames.length];

  const names = ROOM_NAMES[biome.id] ?? ROOM_NAMES.continental;
  const room: Room = {
    index,
    floor,
    biome,
    w,
    h,
    props,
    doors,
    waves: buildWaves(rng, index, isBoss, doors, w, h, budgetMult),
    waveIndex: -1,
    wavesSpawned: 0,
    waveTimer: 0,
    pendingSpawns: [],
    isBoss,
    cleared: false,
    clearT: 0,
    time: 0,
    kills: 0,
    damageTaken: 0,
    floorCanvas: makeFloorCanvas(biome, w, h, (seed + index) >>> 0, doors, outdoor, zones, props, ctx.gaps),
    name: isBoss ? `FLOOR ${floor} — ${bossForRoom(index).name}` : names[index % names.length],
    nextName,
    nextBiome,
  };
  return room;
}