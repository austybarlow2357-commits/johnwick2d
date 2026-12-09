import type { Biome, EnemyKind, Prop, Room, Wave } from './types.js';
import { RNG, clamp } from '../core/math.js';
import { biomeForFloor, budgetFor, costOf, enemyPoolFor } from '../data/palette.js';
import { makeFloorCanvas } from '../render/props.js';
import { inSpawnZone, makeProp, overlapsAny } from './physics.js';
import { propTint } from '../render/props.js';

const ROOM_NAMES: Record<string, string[]> = {
  continental: ['THE LOBBY', 'THE BAR', 'MEZZANINE', 'PRIVATE ROOM', 'THE BALLROOM'],
  osaka: ['THE GARDEN', 'NOODLE BAR', 'SKYBRIDGE', 'THE KARAOKE ROOM', 'THE PENTHOUSE'],
  berlin: ['THE SAFEHOUSE', 'THE MOTORPOOL', 'THE ATRIUM', 'THE CROSSING', 'THE VAULT'],
  paris: ['LE DÔME', 'THE GLASS HALL', 'THE MIRROR ROOM', 'THE OPERA BOX', 'THE ROOFTOP'],
};

export const BOSS_EVERY = 5;

interface LayoutCtx {
  rng: RNG;
  w: number;
  h: number;
  props: Prop[];
  id: number;
  biome: Biome;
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
  if (!opts.force && overlapsAny(p, ctx.props, kind === 'railing' ? 10 : 30)) return false;
  ctx.props.push(p);
  return true;
}

/** Symmetric, architectural layouts. The room is a stage, so it gets mirrored. */
const LAYOUTS: ((c: LayoutCtx) => void)[] = [
  // Four pillars + central chandelier + side counters.
  (c) => {
    const { w, h } = c;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        add(c, 'pillar', w / 2 + sx * w * 0.26, h / 2 + sy * h * 0.24, 58, 58, 74);
      }
    }
    add(c, 'chandelier', w / 2, h / 2, 96, 96, 150, { solid: false, blocksBullets: true, destructible: true, hp: 40 });
    for (const sx of [-1, 1]) {
      add(c, 'counter', w / 2 + sx * (w / 2 - 130), h / 2, 60, 240, 30);
    }
  },
  // Central bar, corner plants, a piano.
  (c) => {
    const { w, h } = c;
    add(c, 'counter', w / 2, h / 2, 300, 70, 34);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        add(c, 'plant', w / 2 + sx * (w / 2 - 110), h / 2 + sy * (h / 2 - 120), 46, 46, 22, {
          destructible: true, hp: 30,
        });
      }
    }
    add(c, 'piano', w / 2 - w * 0.3, h * 0.28, 150, 92, 44, { tint: '#191a20' });
    for (let i = 0; i < 4; i++) {
      add(c, 'table', c.rng.range(w * 0.2, w * 0.8), c.rng.range(h * 0.2, h * 0.8), 92, 68, 16, {
        destructible: true, hp: 34,
      });
    }
  },
  // Mirror rows — sightlines and cover.
  (c) => {
    const { w, h } = c;
    for (let i = 0; i < 3; i++) {
      const y = h * (0.26 + i * 0.24);
      for (const sx of [-1, 1]) {
        add(c, 'mirror', w / 2 + sx * w * 0.2, y, 150, 20, 62, { destructible: true, hp: 46 });
      }
    }
    add(c, 'chandelier', w / 2, h * 0.5, 90, 90, 140, { solid: false, blocksBullets: true, destructible: true, hp: 40 });
    for (const sx of [-1, 1]) {
      add(c, 'statue', w / 2 + sx * (w / 2 - 100), h / 2, 54, 54, 46, { destructible: true, hp: 70 });
    }
  },
  // Crates and barrels — the warehouse / Berlin.
  (c) => {
    const { w, h } = c;
    for (let i = 0; i < 10; i++) {
      const x = c.rng.range(140, w - 140);
      const y = c.rng.range(160, h - 160);
      add(c, c.rng.chance(0.6) ? 'crate' : 'barrel', x, y, 52, 52, 34, {
        destructible: true, hp: 40,
      });
    }
    add(c, 'car', w / 2, h * 0.72, 190, 96, 48, { tint: '#3b4450' });
    add(c, 'railing', w / 2, h * 0.3, 320, 16, 30);
  },
  // Open arena with railings — boss-friendly.
  (c) => {
    const { w, h } = c;
    add(c, 'railing', w / 2, h * 0.22, 420, 16, 30);
    add(c, 'railing', w / 2, h * 0.78, 420, 16, 30);
    for (const sx of [-1, 1]) {
      add(c, 'pillar', w / 2 + sx * w * 0.34, h / 2, 54, 54, 70);
    }
    for (let i = 0; i < 4; i++) {
      add(c, 'plant', c.rng.range(120, w - 120), c.rng.chance(0.5) ? h * 0.16 : h * 0.84, 44, 44, 20, {
        destructible: true, hp: 26,
      });
    }
  },
];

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
  const waves: Wave[] = [];
  const count = isBoss ? 2 : 1 + (index >= 3 ? 1 : 0) + (index >= 8 ? 1 : 0);
  const total = isBoss ? 0 : budgetFor(index, isBoss) * budgetMult;

  for (let wi = 0; wi < count; wi++) {
    let budget = total * (wi === count - 1 ? 0.55 : 0.45 / Math.max(1, count - 1)) + (wi === 0 ? total * 0.2 : 0);
    if (isBoss) budget = wi === 0 ? 0 : 3 + index * 0.8;
    const spawns: Wave['spawns'] = [];
    let guard = 0;
    while (budget > 0.8 && guard++ < 40) {
      const kind: EnemyKind = isBoss && wi === 0 && spawns.length === 0 ? 'boss' : rng.pick(pool);
      const cost = costOf(kind);
      if (cost > budget + 1.2) continue;
      budget -= cost;
      const door = rng.pick(doors);
      const p = spawnPointFor(door, rng, w, h);
      spawns.push({ kind, x: p.x, y: p.y });
    }
    if (spawns.length === 0 && isBoss && wi === 0) {
      const door = rng.pick(doors);
      const p = spawnPointFor(door, rng, w, h);
      spawns.push({ kind: 'boss', x: p.x, y: p.y });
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

  const w = 1320 + Math.min(360, index * 26);
  const h = 900 + Math.min(260, index * 18);

  // Doors: 2 opposite, or 3-4 for bigger rooms.
  const doors: Room['doors'] = [];
  const horizontal = rng.chance(0.5);
  const doorCount = isBoss ? 4 : rng.chance(0.45) ? 4 : 2;
  if (doorCount === 2) {
    if (horizontal) {
      doors.push({ x: w * rng.range(0.3, 0.7), y: 17, side: 'n' });
      doors.push({ x: w * rng.range(0.3, 0.7), y: h - 17, side: 's' });
    } else {
      doors.push({ x: 17, y: h * rng.range(0.3, 0.7), side: 'w' });
      doors.push({ x: w - 17, y: h * rng.range(0.3, 0.7), side: 'e' });
    }
  } else {
    doors.push({ x: w / 2, y: 17, side: 'n' });
    doors.push({ x: w / 2, y: h - 17, side: 's' });
    doors.push({ x: 17, y: h / 2, side: 'w' });
    doors.push({ x: w - 17, y: h / 2, side: 'e' });
  }

  const props: Prop[] = [];
  const ctx: LayoutCtx = { rng, w, h, props, id: 1, biome };
  const layout = LAYOUTS[isBoss ? LAYOUTS.length - 1 : rng.int(0, LAYOUTS.length - 2)];
  layout(ctx);

  // A few extra scatter props for variety, respecting symmetry-ish placement.
  const extra = isBoss ? 2 : rng.int(2, 5);
  for (let i = 0; i < extra; i++) {
    const kind = rng.pick(biome.propKinds);
    const p: Prop = makeProp(ctx.id++, kind, rng.range(120, w - 120), rng.range(140, h - 140),
      kind === 'table' ? 92 : 52, kind === 'table' ? 68 : 52, kind === 'table' ? 16 : 30, {
        tint: propTint(kind, biome),
        destructible: kind !== 'pillar',
        hp: 40,
        solid: kind !== 'sign',
        phase: rng.range(0, 6.28),
      });
    if (!overlapsAny(p, props, 34)) props.push(p);
  }

  // Keep the player's start clear.
  const cx = w / 2;
  const cy = h / 2;
  for (const p of props) {
    if (p.solid && inSpawnZone(p, cx, cy, 130)) {
      p.x += (p.x < cx ? -1 : 1) * 90;
      p.y += (p.y < cy ? -1 : 1) * 70;
    }
  }

  // Keep the doorways walkable. A door you step into and find a table is the
  // single most annoying error this game can make, so nothing solid lives in
  // the threshold or the sixty pixels of approach in front of it.
  const DOOR_IN: Record<string, [number, number]> = { n: [0, 1], s: [0, -1], w: [1, 0], e: [-1, 0] };
  for (const p of props) {
    if (!p.solid) continue;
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
    floorCanvas: makeFloorCanvas(biome, w, h, (seed + index) >>> 0, doors),
    name: isBoss ? `FLOOR ${floor} — THE CLEANER` : names[index % names.length],
  };
  return room;
}