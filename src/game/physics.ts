import type { Prop, PropKind } from './types.js';
import { RNG, clamp } from '../core/math.js';

/** Circle vs. axis-aligned box push-out. Returns the corrected position. */
export function resolveCircleProps(
  x: number, y: number, r: number, props: Prop[], out: { x: number; y: number },
  pad = 0,
): boolean {
  let hit = false;
  for (const p of props) {
    if (p.dead || !p.solid) continue;
    const hw = p.w / 2 + r + pad;
    const hh = p.h / 2 + r + pad;
    const dx = x - p.x;
    const dy = y - p.y;
    if (Math.abs(dx) >= hw || Math.abs(dy) >= hh) continue;
    // Penetration depths on each axis; push out along the shallowest.
    const px = hw - Math.abs(dx);
    const py = hh - Math.abs(dy);
    if (px < py) {
      x += Math.sign(dx || 1) * px;
    } else {
      y += Math.sign(dy || 1) * py;
    }
    hit = true;
  }
  out.x = x;
  out.y = y;
  return hit;
}

export function clampToRoom(x: number, y: number, r: number, w: number, h: number, inset = 30) {
  return {
    x: clamp(x, inset + r, w - inset - r),
    y: clamp(y, inset + r, h - inset - r),
  };
}

/** Does a segment from (x,y) along (dx,dy) for `len` hit a solid prop? */
export function rayHitProp(
  x: number, y: number, dx: number, dy: number, len: number, props: Prop[],
  /** What is allowed to interrupt. Walls block sight and bullets. */
  blockers: (p: Prop) => boolean = (p) => p.blocksBullets,
): { prop: Prop; t: number } | null {
  let best: { prop: Prop; t: number } | null = null;
  for (const p of props) {
    if (p.dead || !blockers(p)) continue;
    // Slab test against the prop's AABB.
    const minX = p.x - p.w / 2;
    const maxX = p.x + p.w / 2;
    const minY = p.y - p.h / 2;
    const maxY = p.y + p.h / 2;
    let t0 = 0;
    let t1 = len;
    for (let axis = 0; axis < 2; axis++) {
      const o = axis === 0 ? x : y;
      const d = axis === 0 ? dx : dy;
      const lo = axis === 0 ? minX : minY;
      const hi = axis === 0 ? maxX : maxY;
      if (Math.abs(d) < 1e-6) {
        if (o < lo || o > hi) {
          t0 = 2;
          break;
        }
        continue;
      }
      let ta = (lo - o) / d;
      let tb = (hi - o) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) break;
    }
    if (t0 <= t1 && t0 >= 0 && t0 <= len && (!best || t0 < best.t)) best = { prop: p, t: t0 };
  }
  return best;
}

export function propAt(x: number, y: number, props: Prop[]): Prop | null {
  for (const p of props) {
    if (p.dead) continue;
    if (Math.abs(x - p.x) <= p.w / 2 && Math.abs(y - p.y) <= p.h / 2) return p;
  }
  return null;
}

export function overlaps(a: Prop, b: Prop, pad = 26): boolean {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 + pad &&
    Math.abs(a.y - b.y) < (a.h + b.h) / 2 + pad
  );
}

export function overlapsAny(p: Prop, props: Prop[], pad = 26): boolean {
  for (const q of props) if (overlaps(p, q, pad)) return true;
  return false;
}

/** Circle-vs-rect, centre/extent coords. The mop and the wall get along. */
export function circleRect(
  cx: number, cy: number, r: number,
  px: number, py: number, pw: number, ph: number,
): boolean {
  const dx = Math.abs(cx - px) - pw / 2;
  const dy = Math.abs(cy - py) - ph / 2;
  if (dx <= 0 && dy <= 0) return true;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return ox * ox + oy * oy <= r * r;
}

/** Keeps a spawn area around the player start clear. */
export function inSpawnZone(p: Prop, cx: number, cy: number, r: number): boolean {
  return Math.abs(p.x - cx) < p.w / 2 + r && Math.abs(p.y - cy) < p.h / 2 + r;
}

export function makeProp(
  id: number, kind: PropKind, x: number, y: number, w: number, h: number, height: number,
  opts: Partial<Prop> = {},
): Prop {
  const solid = opts.solid ?? true;
  return {
    id,
    kind,
    x,
    y,
    w,
    h,
    height,
    solid,
    blocksBullets: opts.blocksBullets ?? solid,
    hp: opts.hp ?? (opts.destructible ? 60 : Infinity),
    maxHp: opts.hp ?? (opts.destructible ? 60 : Infinity),
    destructible: opts.destructible ?? false,
    dead: false,
    flash: 0,
    phase: opts.phase ?? 0,
    tint: opts.tint ?? '#8b8069',
    ...opts,
  };
}

/** Deterministic prop scatter used by the layout templates. */
export function scatter(rng: RNG, count: number, kinds: PropKind[], w: number, h: number) {
  const out: { kind: PropKind; x: number; y: number }[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      kind: rng.pick(kinds),
      x: rng.range(90, w - 90),
      y: rng.range(110, h - 110),
    });
  }
  return out;
}