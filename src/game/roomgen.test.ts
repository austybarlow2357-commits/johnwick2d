import { beforeAll, describe, expect, it, vi } from 'vitest';
import { generateRoom, BOSS_EVERY } from './roomgen.js';
import { enemyPoolFor, costOf } from '../data/palette.js';
import { WEAPONS, STARTER_WEAPON, makeWeapon, WEAPON_POOL } from './weapons.js';

/**
 * generateRoom bakes its marble floor into an offscreen canvas; in Node we
 * hand it a canvas whose 2D context swallows every draw call.
 */
beforeAll(() => {
  const grad = { addColorStop: () => {} };
  const ctx = new Proxy({} as unknown as CanvasRenderingContext2D, {
    get: (_t, k) => (({ canvas: {} } as Record<string | symbol, unknown>)[k] ?? (() => grad)),
    set: () => true,
  });
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
  });
});

/**
 * The sim is pure and seedable — these are the determinism and sanity guards
 * the headless playtest relies on. (PLAN.md §3: vitest for sim determinism.)
 */
describe('room generation', () => {
  it('is deterministic for a seed', () => {
    const a = generateRoom(2, 1234);
    const b = generateRoom(2, 1234);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('changes with the seed', () => {
    const a = generateRoom(2, 1234);
    const b = generateRoom(2, 4321);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it('puts a boss in every BOSS_EVERY-th room', () => {
    for (let i = 4; i < 30; i += BOSS_EVERY) {
      expect(generateRoom(i, 7).isBoss, `room ${i}`).toBe(true);
    }
    for (let i = 0; i < 30; i++) {
      if (i % BOSS_EVERY === 4) continue;
      expect(generateRoom(i, 7).isBoss, `room ${i}`).toBe(false);
    }
  });

  it('keeps every prop inside the room', () => {
    for (let i = 0; i < 12; i++) {
      const r = generateRoom(i, 99);
      for (const p of r.props) {
        // x/y are wall-centre anchors: walls overhang the room on purpose.
        if (p.kind === 'wall') continue;
        expect(p.x - p.w / 2, `room ${i} prop ${p.kind} left`).toBeGreaterThanOrEqual(-8);
        expect(p.x + p.w / 2, `room ${i} prop ${p.kind} right`).toBeLessThanOrEqual(r.w + 8);
        expect(p.y - p.h / 2, `room ${i} prop ${p.kind} top`).toBeGreaterThanOrEqual(-8);
        expect(p.y + p.h / 2, `room ${i} prop ${p.kind} bottom`).toBeLessThanOrEqual(r.h + 8);
        expect(p.hp, `room ${i} prop ${p.kind} hp`).toBeGreaterThan(0);
      }
      expect(r.w).toBeGreaterThan(600);
      expect(r.h).toBeGreaterThan(400);
    }
  });

  it('builds every room as the apartment plan', () => {
    for (const i of [0, 1, 2, 5, 6]) {
      const r = generateRoom(i, 11);
      const kinds = new Set(r.props.map((p) => p.kind));
      expect(kinds.has('bed'), `room ${i} bed`).toBe(true);
      expect(kinds.has('tub'), `room ${i} tub`).toBe(true);
      expect(kinds.has('wardrobe'), `room ${i} wardrobe`).toBe(true);
      expect(kinds.has('counter'), `room ${i} kitchen counter`).toBe(true);
      // Two doors, like the plan: the front door and the way out.
      expect(r.doors.length, `room ${i} doors`).toBe(2);
      expect([...r.doors.map((d) => d.side)].sort()).toEqual(['n', 's']);
    }
  });

  it('always spawns enemies and a name', () => {
    for (let i = 0; i < 12; i++) {
      const r = generateRoom(i, 5);
      expect(r.name.length).toBeGreaterThan(0);
      expect(r.waves.length).toBeGreaterThan(0);
    }
  });

  it('the sentinel joins the pool from room 6 and is priced between shield and brute', () => {
    expect(enemyPoolFor(5)).not.toContain('sentinel');
    expect(enemyPoolFor(6)).toContain('sentinel');
    expect(costOf('sentinel')).toBeGreaterThan(costOf('shield'));
    expect(costOf('sentinel')).toBeLessThan(costOf('brute'));
  });
});

describe('weapons', () => {
  it('every weapon has a full magazine and damage', () => {
    for (const [id, def] of Object.entries(WEAPONS)) {
      if (def.blade) {
        // THE BLADE carries no magazine — its damage lives in the sweep and
        // the slice. It still has to be a real weapon, though.
        expect(def.name, id).toBeTruthy();
        expect(def.desc, id).toBeTruthy();
        continue;
      }
      expect(def.mag, id).toBeGreaterThan(0);
      expect(def.dmg, id).toBeGreaterThan(0);
      expect(def.name, id).toBeTruthy();
    }
  });

  it('makeWeapon fills to the magazine cap and tracks reserve', () => {
    const w = makeWeapon(STARTER_WEAPON);
    const def = WEAPONS[STARTER_WEAPON];
    expect(w.mag).toBe(def.mag);
    expect(w.reserve).toBe(def.reserveMax);
    const dry = makeWeapon(STARTER_WEAPON, 0);
    expect(dry.mag).toBe(0);
    for (const id of WEAPON_POOL) expect(makeWeapon(id).mag).toBe(WEAPONS[id].mag);
  });
});