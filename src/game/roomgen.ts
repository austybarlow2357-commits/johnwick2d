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
  /** The room's index — side rooms dress themselves differently per room. */
  index: number;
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

type Structure = 'chambers' | 'corridor' | 'split' | 'open';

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
    default:
      return [{ x0: 110, y0: 110, x1: w - 110, y1: h - 110 }];
  }
}

/**
 * The structure of a room is authored, not rolled: the opening room is the
 * hotel lobby, boss rooms are grand halls, and everything between walks the
 * player through a house — side chambers, a front hall with back rooms, then
 * a corridor — in a fixed cycle. Every room of the same kind is the same
 * plan, so a run reads as one building instead of a bag of rooms.
 */
function structureFor(index: number, isBoss: boolean): Structure {
  if (isBoss) return 'open';
  if (index === 0) return 'split';
  const CYCLE: Structure[] = ['chambers', 'split', 'corridor'];
  return CYCLE[(index - 1) % CYCLE.length];
}

// ---------------------------------------------------------------------------
// furniture helpers — walls first, always
// ---------------------------------------------------------------------------

/**
 * Places a prop against a zone wall at fraction t (0..1) along the wall,
 * hugging it. The floor-plan rule of the whole game: furniture lives against
 * the walls, and the middle of a room is for walking and fighting. Callers
 * swap w/h when hugging a side wall so the prop faces the room.
 */
function hug(
  c: LayoutCtx, z: Zone, side: 'n' | 's' | 'e' | 'w', t: number,
  kind: Prop['kind'], w: number, h: number, height: number,
  opts: Partial<Prop> & { force?: boolean } = {},
) {
  const inset = 52;
  const zw = z.x1 - z.x0;
  const zh = z.y1 - z.y0;
  if (side === 'n') return add(c, kind, z.x0 + zw * t, z.y0 + inset, w, h, height, opts);
  if (side === 's') return add(c, kind, z.x0 + zw * t, z.y1 - inset, w, h, height, opts);
  if (side === 'w') return add(c, kind, z.x0 + inset, z.y0 + zh * t, w, h, height, opts);
  return add(c, kind, z.x1 - inset, z.y0 + zh * t, w, h, height, opts);
}

/** The point m pixels inside a zone's corner (sx, sy ∈ {-1, 1}). */
function cornerPt(z: Zone, sx: number, sy: number, m = 90) {
  return { x: sx > 0 ? z.x1 - m : z.x0 + m, y: sy > 0 ? z.y1 - m : z.y0 + m };
}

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

/** Door surrounds: a pillar standing at each end of a wide interior doorway. */
function doorSurround(c: LayoutCtx, g: { x: number; y: number; vertical: boolean; width: number }) {
  const off = g.width / 2 + 46;
  for (const s of [-1, 1]) {
    const x = g.vertical ? g.x : g.x + s * off;
    const y = g.vertical ? g.y + s * off : g.y;
    add(c, 'pillar', x, y, 52, 52, 74, { force: true });
  }
}

/**
 * A shallow band (a corridor run) gets low dressing only — a table row and a
 * plant pair — because the deep furniture of the packs does not fit in it.
 */
function shallowDress(c: LayoutCtx, z: Zone) {
  const cx = (z.x0 + z.x1) / 2;
  const cy = (z.y0 + z.y1) / 2;
  row(c, cx - 160, cy, 3, 160, 0, 'table', 84, 60, 15, { destructible: true, hp: 34 });
  plantPair(c, cx, cy, 265);
}

/**
 * Dresses a side room (a chamber, a back room) as an authored plan of its own:
 * a waiting lounge, a study, or a service room — the variant walks with the
 * room index so every room of a house gets a different, fixed dressing.
 */
function dressSideRoom(c: LayoutCtx, z: Zone | undefined, zi: number) {
  if (!z) return;
  const variant = (c.index + zi) % 3;
  const horiz = z.x1 - z.x0 >= z.y1 - z.y0;
  const cx = (z.x0 + z.x1) / 2;
  const cy = (z.y0 + z.y1) / 2;
  if (variant === 0) {
    // A waiting lounge: the sofa against the long wall, a console before it.
    if (horiz) {
      add(c, 'sofa', cx, z.y0 + 56, 150, 50, 22);
      add(c, 'table', cx, z.y0 + 168, 96, 52, 16, { destructible: true, hp: 34 });
    } else {
      add(c, 'sofa', z.x0 + 56, cy, 50, 150, 22);
      add(c, 'table', z.x0 + 168, cy, 52, 96, 16, { destructible: true, hp: 34 });
    }
    const p = cornerPt(z, 1, 1, 78);
    add(c, 'plant', p.x, p.y, 44, 44, 22, { destructible: true, hp: 28 });
  } else if (variant === 1) {
    // A study: the desk against the north wall, the bookcase on a side wall.
    add(c, 'desk', cx, z.y0 + 62, 150, 56, 28);
    add(c, 'stool', cx, z.y0 + 152, 30, 30, 18);
    add(c, 'counter', z.x1 - 54, cy + 30, 44, 180, 40);
    const p = cornerPt(z, -1, 1, 78);
    add(c, 'plant', p.x, p.y, 44, 44, 22, { destructible: true, hp: 28 });
  } else {
    // A service room: crates stacked along one wall, a work table opposite.
    row(c, z.x0 + 92, z.y0 + 62, 3, 84, 0, 'crate', 52, 52, 36, { destructible: true, hp: 40 });
    add(c, 'barrel', z.x0 + 92 + 2 * 84 + 58, z.y0 + 66, 42, 42, 38, { destructible: true, hp: 36 });
    add(c, 'table', cx, z.y1 - 92, 96, 56, 16, { destructible: true, hp: 34 });
  }
}

// ---------------------------------------------------------------------------
// furniture packs — one per biome, three per biome. Each is an authored plan:
// furniture hugs the walls of the zones the structure cut out, the middle of
// each room stays open, and side rooms get their own dressing.
// ---------------------------------------------------------------------------

type Pack = (c: LayoutCtx, z: Zone[]) => void;

/** Hotel lobby: a staffed reception against the wall, a lounge to wait in. */
const lobbyPack: Pack = (c, z) => {
  const front = z[0];
  const cx = (front.x0 + front.x1) / 2;
  const cy = (front.y0 + front.y1) / 2;
  // The reception desk against the east wall, its stools behind it, luggage
  // stacked in the corner — a desk you can see the whole room from.
  hug(c, front, 'e', 0.32, 'desk', 62, 300, 30);
  hug(c, front, 'e', 0.19, 'stool', 30, 30, 18);
  hug(c, front, 'e', 0.47, 'stool', 30, 30, 18);
  const se = cornerPt(front, 1, 1, 96);
  add(c, 'crate', se.x, se.y, 54, 54, 36, { destructible: true, hp: 40 });
  add(c, 'crate', se.x - 58, se.y + 8, 44, 44, 30, { destructible: true, hp: 36 });
  add(c, 'barrel', se.x - 18, se.y + 58, 40, 40, 34, { destructible: true, hp: 36 });
  // The lounge, set back from the west wall on its rug.
  sofaSet(c, front.x0 + 235, cy);
  // The front door gets plants, symmetric.
  plantPair(c, c.w * 0.5, front.y1 - 64, 175);
  chandelier(c, cx - 40, cy - 20);
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** A bar: the U tucked into the east corner, dining tables on the west. */
const barPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  // The bar itself: the long counter against the east wall with a return at
  // its foot, and the stools in a neat row down the front of it. The counter
  // is as long as the room allows, so the U closes in every plan.
  const barLen = clamp((main.y1 - main.y0) * 0.45, 200, 340);
  hug(c, main, 'e', 0.38, 'counter', 56, barLen, 34);
  const footY = main.y0 + (main.y1 - main.y0) * 0.38 + barLen / 2 + 28;
  add(c, 'counter', main.x1 - 176, footY, 220, 56, 34);
  row(c, main.x1 - 134, main.y0 + 150, 4, 0, 74, 'stool', 30, 30, 19);
  // Dining tables on the far side, in a grid with aisles between.
  grid(c, main.x0 + 130, main.y0 + 130, 2, 2, 170, 200, 'table', 92, 64, 16, {
    destructible: true, hp: 34,
  });
  // The piano in the north-west corner, against the wall.
  const nw = cornerPt(main, -1, -1, 108);
  add(c, 'piano', nw.x + 34, nw.y + 12, 150, 92, 44, { tint: '#191a20' });
  chandelier(c, cx, cy);
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** Ballroom: mirrors along the north wall, a chandelier row, open floor. */
const ballroomPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  const mx0 = main.x0 + 140;
  const span = main.x1 - main.x0 - 280;
  for (let i = 0; i < 4; i++) {
    add(c, 'mirror', mx0 + (span * i) / 3, main.y0 + 36, 150, 20, 52, { destructible: true, hp: 46 });
  }
  row(c, cx - 240, cy, 3, 240, 0, 'chandelier', 90, 90, 140, {
    solid: false, blocksBullets: true, destructible: true, hp: 40,
  });
  // The orchestra corner in the south-west, statues flanking the north-east.
  const sw = cornerPt(main, -1, 1, 118);
  add(c, 'piano', sw.x + 36, sw.y - 12, 150, 92, 44, { tint: '#191a20' });
  for (const sy of [-1, 1]) {
    const p = cornerPt(main, 1, sy, 88);
    add(c, 'statue', p.x, p.y, 54, 54, 46, { destructible: true, hp: 70 });
  }
  plantPair(c, main.x0 + 88, main.y1 - 76, 46);
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** A garden: hedge rows on the walls, a statue on the centre rug. */
const gardenPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  row(c, main.x0 + 110, main.y0 + 46, 4, (main.x1 - main.x0 - 220) / 3, 0, 'plant', 48, 48, 24, {
    destructible: true, hp: 30,
  });
  row(c, main.x0 + 110, main.y1 - 46, 4, (main.x1 - main.x0 - 220) / 3, 0, 'plant', 48, 48, 24, {
    destructible: true, hp: 30,
  });
  add(c, 'statue', cx, cy, 60, 60, 52, { destructible: true, hp: 80 });
  for (const sx of [-1, 1]) {
    add(c, 'railing', cx + sx * 150, cy, 16, 210, 30);
  }
  row(c, cx - 160, cy + 210, 3, 160, 0, 'table', 84, 60, 15, { destructible: true, hp: 34 });
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** Noodle bar: the counter along the north wall, tables on the west wall. */
const noodlePack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  add(c, 'counter', cx + 60, main.y0 + 52, 380, 54, 32);
  row(c, cx - 90, main.y0 + 142, 5, 76, 0, 'stool', 30, 30, 19);
  row(c, main.x0 + 52, cy - 60, 3, 0, 130, 'table', 60, 76, 15, { destructible: true, hp: 34 });
  add(c, 'sign', cx + 60, main.y0 + 26, 60, 26, 40, { solid: false });
  const se = cornerPt(main, 1, 1, 88);
  add(c, 'plant', se.x, se.y, 46, 46, 22, { destructible: true, hp: 28 });
  chandelier(c, cx, cy + 40);
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** Karaoke room: the stage against the north wall, tables facing it. */
const karaokePack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  add(c, 'counter', cx, main.y0 + 62, 360, 70, 26); // the stage
  add(c, 'sign', cx, main.y0 + 24, 90, 24, 46, { solid: false });
  // Mirrors on the side walls flanking the stage.
  for (const sx of [-1, 1]) {
    add(c, 'mirror', sx < 0 ? main.x0 + 26 : main.x1 - 26, (main.y0 + main.y1) / 2, 20, 160, 52, {
      destructible: true, hp: 46,
    });
  }
  grid(c, main.x0 + 190, main.y0 + 250, 3, 2, 240, 190, 'table', 92, 64, 16, { destructible: true, hp: 34 });
  chandelier(c, cx, (main.y0 + main.y1) / 2 + 60);
  plantPair(c, main.x0 + 88, main.y1 - 74, 46);
  plantPair(c, main.x1 - 88, main.y1 - 74, 46);
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** Motorpool: stores along the walls, cars in bays, a workbench. */
const motorpoolPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  row(c, main.x0 + 100, main.y0 + 56, 5, 96, 0, 'crate', 54, 54, 36, { destructible: true, hp: 40 });
  row(c, main.x0 + 130, main.y1 - 62, 4, 88, 0, 'barrel', 44, 44, 40, { destructible: true, hp: 36 });
  add(c, 'car', cx - 130, cy - 60, 190, 96, 48, { tint: '#3b4450' });
  add(c, 'car', cx + 130, cy - 60, 190, 96, 48, { tint: '#4a3b3b' });
  add(c, 'railing', cx, cy + 46, 560, 16, 30); // the bay line
  hug(c, main, 'e', 0.5, 'counter', 52, 220, 34); // the workbench
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** Office floor: facing desk rows with an aisle, filing against the wall. */
const officePack: Pack = (c, z) => {
  const main = z[0];
  grid(c, main.x0 + 150, main.y0 + 130, 3, 2, 200, 220, 'desk', 140, 58, 28);
  hug(c, main, 'e', 0.5, 'counter', 48, 260, 42); // filing cabinets
  const se = cornerPt(main, 1, 1, 82);
  add(c, 'plant', se.x, se.y, 44, 44, 22, { destructible: true, hp: 28 });
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** The vault: crate stacks in the corners, a statue on the centre rug. */
const vaultPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  for (const [ox, oy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const p = cornerPt(main, ox, oy, 96);
    add(c, 'crate', p.x, p.y, 56, 56, 38, { destructible: true, hp: 42 });
    add(c, 'crate', p.x - ox * 62, p.y + oy * 10, 56, 56, 38, { destructible: true, hp: 42 });
    add(c, 'barrel', p.x - ox * 8, p.y + oy * 60, 44, 44, 40, { destructible: true, hp: 36 });
  }
  add(c, 'statue', cx, cy, 58, 58, 50, { destructible: true, hp: 80 });
  add(c, 'railing', cx, cy - 210, 380, 16, 30);
  add(c, 'railing', cx, cy + 210, 380, 16, 30);
  chandelier(c, cx, cy);
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** Paris salon: conversations along the side walls, a clear middle. */
const salonPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  sofaSet(c, main.x0 + 195, cy - 110);
  sofaSet(c, main.x1 - 195, cy + 110);
  row(c, cx - 200, main.y0 + 34, 3, 200, 0, 'mirror', 140, 20, 52, { destructible: true, hp: 46 });
  row(c, cx - 180, cy, 2, 360, 0, 'chandelier', 90, 90, 140, {
    solid: false, blocksBullets: true, destructible: true, hp: 40,
  });
  add(c, 'piano', cx + 190, main.y1 - 62, 150, 92, 44, { tint: '#191a20' });
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** Gallery: mirrors on the north wall, statues on the centre axis. */
const galleryPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  const mx0 = main.x0 + 130;
  const span = main.x1 - main.x0 - 260;
  for (let i = 0; i < 4; i++) {
    add(c, 'mirror', mx0 + (span * i) / 3, main.y0 + 32, 130, 20, 52, { destructible: true, hp: 46 });
  }
  row(c, cx - 300, cy, 3, 300, 0, 'statue', 50, 50, 46, { destructible: true, hp: 70 });
  row(c, cx - 300, cy + 124, 3, 300, 0, 'stool', 90, 34, 20);
  chandelier(c, cx, main.y0 + 170);
  chandelier(c, cx, main.y1 - 170);
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** Mirror room: glass on the side walls, statues guarding the ends. */
const mirrorPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const y = main.y0 + 140 + (i * (main.y1 - main.y0 - 280)) / 1;
      add(c, 'mirror', sx < 0 ? main.x0 + 28 : main.x1 - 28, y, 20, 150, 52, { destructible: true, hp: 46 });
    }
  }
  chandelier(c, cx, cy);
  for (const sy of [-1, 1]) {
    add(c, 'statue', cx, sy < 0 ? main.y0 + 62 : main.y1 - 62, 54, 54, 46, { destructible: true, hp: 70 });
  }
  dressSideRoom(c, z[1], 1);
  dressSideRoom(c, z[2], 2);
};

/** The boss arena: open floor, corner pillars, railings to read the edges. */
const bossPack: Pack = (c, z) => {
  const main = z[0];
  const cx = (main.x0 + main.x1) / 2;
  const cy = (main.y0 + main.y1) / 2;
  add(c, 'railing', cx, main.y0 + 56, 420, 16, 30);
  add(c, 'railing', cx, main.y1 - 56, 420, 16, 30);
  for (const sx of [-1, 1]) {
    add(c, 'pillar', cx + sx * (main.x1 - main.x0) * 0.42, cy, 54, 54, 70);
    add(c, 'plant', cx + sx * (main.x1 - main.x0) * 0.36, cy + (sx > 0 ? 210 : -210), 44, 44, 20, {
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

  // The house is built on a fixed grid: rooms of the same kind are the same
  // size, so doors and corridors line up from room to room. Boss rooms grow.
  const structure = structureFor(index, isBoss);
  const DIMS: Record<Structure, [number, number]> = {
    chambers: [1560, 1000],
    corridor: [1560, 1000],
    split: [1400, 1120],
    open: [1660, 1240],
  };
  let [w, h] = DIMS[structure];
  if (isBoss) {
    w += Math.min(300, index * 20);
    h += Math.min(220, index * 14);
  }

  // Rooftops: the run ends on an open sky, so every side is a door and the
  // perimeter wall steps down to a knee-high ledge.
  const outdoor = index > 0 && (index + 1) % 10 === 0;

  // Doors sit on the outer wall, aligned with where the structure leads:
  // through-rooms get doors on opposite walls on the same axis, so the walk
  // through a room is a straight line — the way a house is walked.
  const doors: Room['doors'] = [];
  if (outdoor || isBoss || structure === 'open') {
    doors.push({ x: w / 2, y: 17, side: 'n' });
    doors.push({ x: w / 2, y: h - 17, side: 's' });
    doors.push({ x: 17, y: h / 2, side: 'w' });
    doors.push({ x: w - 17, y: h / 2, side: 'e' });
  } else if (structure === 'split') {
    // The front hall: the front door and the door through to the house,
    // both on the centre axis.
    doors.push({ x: w * 0.5, y: h - 17, side: 's' });
    doors.push({ x: w * 0.5, y: 17, side: 'n' });
  } else {
    doors.push({ x: 17, y: h * 0.5, side: 'w' });
    doors.push({ x: w - 17, y: h * 0.5, side: 'e' });
  }

  const props: Prop[] = [];
  const ctx: LayoutCtx = { rng, w, h, props, id: 1, biome, index, outdoor, zones: [], gaps: [] };
  const zones = buildStructure(ctx, structure);
  ctx.zones = zones;
  // Door surrounds go down before the furniture, so nothing lands on them.
  for (const g of ctx.gaps) {
    if (g.width >= 200) doorSurround(ctx, g);
  }
  const packs = PACKS[biome.id] ?? PACKS.continental;
  // The furniture answers to the room's name, not to a coin flip — every
  // third room of a house gets the matching pack, like an authored plan. A
  // shallow main band (a corridor run) gets the low dressing instead, so no
  // pack's deep furniture ever spills through a wall.
  const chosen = isBoss ? bossPack : packs[index % packs.length];
  const pack: Pack = zones[0].y1 - zones[0].y0 < 300
    ? (c, z) => {
        shallowDress(c, z[0]);
        dressSideRoom(c, z[1], 1);
        dressSideRoom(c, z[2], 2);
      }
    : chosen;
  pack(ctx, zones);

  // Keep the player's start clear — shoved straight out along the long axis,
  // never diagonally into a corner.
  const cx = w / 2;
  const cy = h / 2;
  for (const p of props) {
    if (p.solid && inSpawnZone(p, cx, cy, 90)) {
      if (p.w >= p.h) p.x += (p.x < cx ? -1 : 1) * 130;
      else p.y += (p.y < cy ? -1 : 1) * 110;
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