import type { Biome, EnemyKind, Prop, Room, Wave } from './types.js';
import { RNG, clamp } from '../core/math.js';
import { biomeForFloor, budgetFor, costOf, enemyPoolFor, wantsRonin, BOSS_CYCLE } from '../data/palette.js';
import { makeFloorCanvas, propTint } from '../render/props.js';
import { inSpawnZone, makeProp, overlapsAny } from './physics.js';

const ROOM_NAMES: Record<string, string[]> = {
  continental: ['THE LOBBY', 'THE DINING ROOM', 'THE BALLROOM'],
  osaka: ['THE GARDEN', 'NOODLE BAR', 'THE KARAOKE ROOM'],
  berlin: ['THE SAFEHOUSE', 'THE MOTORPOOL', 'THE VAULT'],
  paris: ['THE SALON', 'THE GLASS HALL', 'THE MIRROR ROOM'],
  venice: ['THE CANAL HOUSE', 'THE DOGE\'S ANTECHAMBER', 'THE RIALTO BACKROOM'],
  sands: ['THE CARAVANSERAI', 'THE SILK EXCHANGE', 'THE CISTERN'],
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
  /** What the space is, for the floor bake: rug style, tile, or none. */
  kind?: 'great' | 'runner' | 'bath' | 'bed';
}

type Structure = 'apartment' | 'open';

/** An interior wall segment, centred like every other prop. Architecture. */
function wall(c: LayoutCtx, cx: number, cy: number, len: number, vertical: boolean) {
  const t = 30;
  const p = add(c, 'wall', cx, cy, vertical ? t : len, vertical ? len : t, 86, {
    solid: true, destructible: false, force: true,
  });
  // Every wall is architecture: the floor canvas bakes its skirt and shadow.
  if (p) p.baked = true;
}

/** A wall run between two coordinates, with doorway gaps cut out of it. */
function wallRun(
  c: LayoutCtx, from: number, to: number, fixed: number, vertical: boolean,
  gaps: { at: number; width: number }[] = [],
) {
  const inset = 64;
  // On the roof there is no perimeter to run walls between — only interior ones.
  if (c.outdoor && gaps.length === 0) return;
  const a = from + inset;
  const b = to - inset;
  let cursor = a;
  for (const gap of [...gaps].sort((p, q) => p.at - q.at)) {
    const g0 = gap.at - gap.width / 2;
    const g1 = gap.at + gap.width / 2;
    if (g0 - cursor > 70) {
      if (vertical) wall(c, fixed, (cursor + g0) / 2, g0 - cursor, true);
      else wall(c, (cursor + g0) / 2, fixed, g0 - cursor, false);
    }
    cursor = Math.max(cursor, g1);
    c.gaps.push({
      x: vertical ? fixed : gap.at,
      y: vertical ? gap.at : fixed,
      vertical,
      width: gap.width,
    });
  }
  if (b - cursor > 70) {
    if (vertical) wall(c, fixed, (cursor + b) / 2, b - cursor, true);
    else wall(c, (cursor + b) / 2, fixed, b - cursor, false);
  }
}

/**
 * Builds the interior walls and returns the usable zones they cut out.
 *
 * The apartment is one authored floor plan repeated for every room of the
 * house, taken from a real plan: the open living-and-kitchen great room at
 * the top left, the bath and a bedroom stacked down the right, a second
 * bedroom at the bottom left, a third at the bottom right, and the hall with
 * its front door running up the bottom centre. Zone order matters to the
 * dressers: zones[0] is the main fight space.
 */
function buildStructure(c: LayoutCtx, s: Structure): Zone[] {
  const { w, h } = c;
  if (s === 'open') {
    return [{ x0: 110, y0: 110, x1: w - 110, y1: h - 110, kind: 'great' }];
  }
  const V1 = w * 0.6; // great room | bath, bedA, bedC
  const V2 = w * 0.44; // bedB | hall
  const H1 = h * 0.52; // great room | bedB and the hall head
  const H2 = h * 0.3; // bath | bedA
  const H3 = h * 0.62; // bedA | bedC
  // The great room's east wall carries three doorways: bath, bedA, bedC.
  wallRun(c, 64, h - 64, V1, true, [
    { at: h * 0.2, width: 150 },
    { at: h * 0.56, width: 170 },
    { at: h * 0.7, width: 170 },
  ]);
  // The hall's west wall carries the bedB doorway.
  wallRun(c, H1, h - 64, V2, true, [{ at: h * 0.7, width: 170 }]);
  // The great room's south wall, with a cased opening into the hall.
  wallRun(c, 64, V1, H1, false, [{ at: w * 0.52, width: w * 0.16 }]);
  // The right column's dividers.
  wallRun(c, V1, w - 64, H2, false);
  wallRun(c, V1, w - 64, H3, false);
  return [
    { x0: 134, y0: 134, x1: V1 - 70, y1: H1 - 70, kind: 'great' },
    { x0: V2 + 35, y0: H1 + 20, x1: V1 - 35, y1: h - 84, kind: 'runner' },
    { x0: V1 + 70, y0: 134, x1: w - 134, y1: H2 - 70, kind: 'bath' },
    { x0: V1 + 70, y0: H2 + 70, x1: w - 134, y1: H3 - 70, kind: 'bed' },
    { x0: 134, y0: H1 + 70, x1: V2 - 70, y1: h - 134, kind: 'bed' },
    { x0: V1 + 70, y0: H3 + 70, x1: w - 134, y1: h - 134, kind: 'bed' },
  ];
}

// ---------------------------------------------------------------------------
// furniture helpers — walls first, always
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
  // Forced: a fixture hangs over whatever is below it, so the overlap guard
  // must not reject it for standing above a table.
  add(c, 'chandelier', x, y, 96, 96, 150, { solid: false, blocksBullets: true, destructible: true, hp: 40, force: true });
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

// ---------------------------------------------------------------------------
// dressing — the apartment's fixed spaces and its themed great room. Every
// room of a house is the same plan; what changes is the theme, the way a
// real house repeats its rooms with different furniture.
// ---------------------------------------------------------------------------

type Pack = (c: LayoutCtx, z: Zone[]) => void;

/** The foyer and hall: plants flanking the front door, a console by the wall. */
function hallDress(c: LayoutCtx, z: Zone) {
  plantPair(c, (z.x0 + z.x1) / 2, z.y1 - 40, 108);
  add(c, 'table', z.x0 + 26, z.y1 - 120, 46, 116, 16, { destructible: true, hp: 34 });
}

/** The bath: tub against the north wall, toilet and sink opposite. */
function bathDress(c: LayoutCtx, z: Zone) {
  add(c, 'tub', z.x0 + 150, z.y0 + 52, 176, 76, 30);
  add(c, 'toilet', z.x1 - 74, z.y0 + 58, 46, 56, 26);
  add(c, 'sink', z.x0 + 110, z.y1 - 46, 58, 44, 34);
  add(c, 'plant', z.x1 - 66, z.y1 - 58, 42, 42, 20, { destructible: true, hp: 26 });
}

/**
 * A bedroom: the bed against its wall, a nightstand beside the head, the
 * wardrobe opposite, a plant in the far corner — the plan's bedrooms, every
 * time, only the head wall changes.
 */
function bedDress(c: LayoutCtx, z: Zone, head: 'n' | 'w' | 'e') {
  if (head === 'n') {
    const bx = z.x0 + 118;
    const by = z.y0 + 118;
    add(c, 'bed', bx, by, 130, 164, 26);
    add(c, 'table', z.x0 + 234, z.y0 + 64, 38, 38, 17, { destructible: true, hp: 30 });
    add(c, 'wardrobe', z.x1 - 52, z.y0 + 92, 44, 128, 74);
    add(c, 'plant', z.x1 - 58, z.y1 - 58, 42, 42, 20, { destructible: true, hp: 26 });
  } else if (head === 'w') {
    const bx = z.x0 + 104;
    const by = z.y0 + 96;
    add(c, 'bed', bx, by, 150, 128, 26);
    add(c, 'table', bx + 10, by + 100, 38, 38, 17, { destructible: true, hp: 30 });
    add(c, 'wardrobe', z.x0 + 84, z.y1 - 50, 120, 42, 74);
    add(c, 'plant', z.x1 - 58, z.y1 - 58, 42, 42, 20, { destructible: true, hp: 26 });
  } else {
    const bx = z.x1 - 104;
    const by = z.y0 + 96;
    add(c, 'bed', bx, by, 150, 128, 26);
    add(c, 'table', bx - 10, by + 100, 38, 38, 17, { destructible: true, hp: 30 });
    add(c, 'wardrobe', z.x1 - 84, z.y1 - 50, 120, 42, 74);
    add(c, 'plant', z.x0 + 58, z.y1 - 58, 42, 42, 20, { destructible: true, hp: 26 });
  }
}

/**
 * The great room's living half — the plan's lounge: the sofa set with
 * armchairs facing it, or a dining grid, or a grand open floor. The variant
 * walks with the room index, so a house's rooms read as different rooms.
 */
function livingDress(c: LayoutCtx, z: Zone, variant: number) {
  const lw = (z.x1 - z.x0) * 0.62;
  const cx = z.x0 + lw * 0.5;
  const cy = (z.y0 + z.y1) / 2;
  if (variant === 1) {
    // dining: a grid of tables with aisles, plants at the wall
    grid(c, cx - 110, cy - 80, 2, 2, 220, 160, 'table', 96, 66, 16, { destructible: true, hp: 34 });
    plantPair(c, cx, z.y0 + 40, 150);
    return;
  }
  if (variant === 2) {
    // grand: open floor under a chandelier, statues flanking, mirror on the
    // north wall — the ballroom side of the house
    chandelier(c, cx, cy);
    add(c, 'statue', z.x0 + 60, z.y0 + 60, 52, 52, 46, { destructible: true, hp: 70 });
    add(c, 'statue', z.x0 + 60, z.y1 - 60, 52, 52, 46, { destructible: true, hp: 70 });
    add(c, 'mirror', cx, z.y0 + 30, 170, 20, 52, { destructible: true, hp: 46 });
    plantPair(c, cx, z.y1 - 44, 160);
    return;
  }
  // lounge: the sofa set with armchairs facing it — the plan's living room
  sofaSet(c, cx - 20, cy);
  add(c, 'sofa', cx - 90, cy - 168, 64, 56, 22);
  add(c, 'sofa', cx + 60, cy - 168, 64, 56, 22);
  chandelier(c, cx - 20, cy - 40);
}

/**
 * The great room's kitchen half — island, counter, fridge — and the way each
 * house themes it: noodle bars, workbenches, café counters.
 */
function kitchenDress(c: LayoutCtx, z: Zone) {
  const kx0 = z.x0 + (z.x1 - z.x0) * 0.62;
  const kcx = (kx0 + z.x1) / 2;
  const cy = (z.y0 + z.y1) / 2;
  switch (c.biome.id) {
    case 'osaka': {
      add(c, 'counter', kcx, z.y0 + 52, 340, 54, 32);
      row(c, kcx - 130, z.y0 + 142, 4, 86, 0, 'stool', 30, 30, 19);
      add(c, 'sign', kcx, z.y0 + 24, 70, 26, 40, { solid: false });
      break;
    }
    case 'berlin': {
      add(c, 'counter', kcx, z.y0 + 50, 300, 52, 34);
      add(c, 'car', kcx - 20, cy + 70, 190, 96, 48, { tint: '#3b4450' });
      add(c, 'crate', kx0 + 60, cy - 40, 54, 54, 36, { destructible: true, hp: 40 });
      add(c, 'barrel', z.x1 - 60, cy - 40, 44, 44, 40, { destructible: true, hp: 36 });
      break;
    }
    case 'paris': {
      add(c, 'counter', kcx, z.y0 + 52, 300, 52, 32);
      row(c, kcx - 80, z.y0 + 142, 3, 80, 0, 'stool', 30, 30, 19);
      add(c, 'piano', kcx + 40, z.y1 - 62, 150, 92, 44, { tint: '#191a20' });
      break;
    }
    default: {
      // continental: the island with its stools, the wall counter, the fridge
      add(c, 'counter', kx0 + 70, cy - 10, 56, 200, 34);
      row(c, kx0 + 132, cy - 80, 3, 0, 70, 'stool', 30, 30, 19);
      add(c, 'counter', kcx + 60, z.y0 + 48, 240, 54, 34);
      add(c, 'fridge', z.x1 - 56, z.y1 - 56, 62, 62, 66);
      break;
    }
  }
}

/** The great room: the living half, the kitchen half, and the light over it. */
function greatRoomDress(c: LayoutCtx, z: Zone, variant: number) {
  livingDress(c, z, variant);
  kitchenDress(c, z);
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// the boss arena
// ---------------------------------------------------------------------------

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
  const biome = biomeForFloor(floor);
  const isBoss = (index + 1) % BOSS_EVERY === 0;
  const rng = new RNG((seed + index * 7919) >>> 0);

  // Rooftops: the run ends on an open sky, so every side is a door and the
  // perimeter wall steps down to a knee-high ledge.
  const outdoor = index > 0 && (index + 1) % 10 === 0;
  // Every room of the house is the same authored apartment plan; boss rooms
  // and rooftops are grand open halls instead. Boss rooms grow with the run.
  const structure: Structure = isBoss || outdoor ? 'open' : 'apartment';
  const DIMS: Record<Structure, [number, number]> = {
    apartment: [1760, 1260],
    open: [1660, 1240],
  };
  let [w, h] = DIMS[structure];
  if (isBoss) {
    w += Math.min(300, index * 20);
    h += Math.min(220, index * 14);
  }

  // The apartment has exactly two doors, like the plan it is built from: the
  // front door at the bottom centre of the hall, and the way out through the
  // great room's north wall. Enter at the foyer, fight in the open room,
  // leave by the far door.
  const doors: Room['doors'] = [];
  if (outdoor || isBoss || structure === 'open') {
    doors.push({ x: w / 2, y: 17, side: 'n' });
    doors.push({ x: w / 2, y: h - 17, side: 's' });
    doors.push({ x: 17, y: h / 2, side: 'w' });
    doors.push({ x: w - 17, y: h / 2, side: 'e' });
  } else {
    doors.push({ x: w * 0.52, y: h - 17, side: 's' });
    doors.push({ x: w * 0.3, y: 17, side: 'n' });
  }

  const props: Prop[] = [];
  const ctx: LayoutCtx = { rng, w, h, props, id: 1, biome, index, outdoor, zones: [], gaps: [] };
  const zones = buildStructure(ctx, structure);
  ctx.zones = zones;
  // Door surrounds go down before the furniture, so nothing lands on them.
  for (const g of ctx.gaps) {
    if (g.width >= 200) doorSurround(ctx, g);
  }
  // The apartment's fixed spaces dress themselves; the great room takes the
  // house's theme and the room's own variant, the way a real house repeats
  // its plan with different furniture in every room.
  if (structure === 'apartment') {
    hallDress(ctx, zones[1]);
    bathDress(ctx, zones[2]);
    bedDress(ctx, zones[3], 'n');
    bedDress(ctx, zones[4], 'w');
    bedDress(ctx, zones[5], 'e');
    greatRoomDress(ctx, zones[0], index % 3);
  } else {
    bossPack(ctx, zones);
  }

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
  const nextBiome = biomeForFloor(nextFloor);
  const nextIsBoss = (nextIndex + 1) % BOSS_EVERY === 0;
  const nextNames = ROOM_NAMES[nextBiome.id] ?? ROOM_NAMES.continental;
  const nextOutdoor = nextIndex > 0 && (nextIndex + 1) % 10 === 0;
  const nextName = nextOutdoor
    ? 'THE ROOFTOP'
    : nextIsBoss
      ? bossForRoom(nextIndex).name
      : nextNames[nextIndex % nextNames.length];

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
    zones,
    gaps: ctx.gaps,
    outdoor,
    // The odd room comes dressed in gold: richer drops, and a trophy.
    gilded: !isBoss && rng.range(0, 1) < 0.08,
    name: outdoor
      ? 'THE ROOFTOP'
      : isBoss
        ? `FLOOR ${floor} — ${bossForRoom(index).name}`
        : names[index % names.length],
    nextName,
    nextBiome,
  };
  return room;
}