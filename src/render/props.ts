import type { Biome, Prop, PropKind } from '../game/types.js';
import { RNG, clamp } from '../core/math.js';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function roundRect(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
) {
  rr(ctx, x, y, w, h, r);
}

export function shade(hex: string, amt: number): string {
  if (!hex) hex = '#888888';
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(((n >> 16) & 255) + amt, 0, 255);
  const g = clamp(((n >> 8) & 255) + amt, 0, 255);
  const b = clamp((n & 255) + amt, 0, 255);
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

/** A box seen from a tilted top-down camera: side face + top face offset upward. */
function box(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, height: number,
  top: string, side: string, radius = 4, outline = true,
) {
  // side / front faces
  ctx.fillStyle = side;
  rr(ctx, x - w / 2, y - h / 2 - height, w, h + height, radius);
  ctx.fill();
  // top face
  ctx.fillStyle = top;
  rr(ctx, x - w / 2, y - h / 2 - height, w, h, radius);
  ctx.fill();
  if (outline) {
    ctx.strokeStyle = 'rgba(10,10,14,0.45)';
    ctx.lineWidth = 1.4;
    rr(ctx, x - w / 2, y - h / 2 - height, w, h + height, radius);
    ctx.stroke();
  }
}

/** Material per prop kind, per biome — stops the room reading as one beige. */
export function propTint(kind: PropKind, biome: Biome): string {
  switch (kind) {
    case 'pillar':
    case 'statue':
    case 'wall':
      return biome.stone;
    case 'table':
    case 'counter':
    case 'crate':
    case 'piano':
    case 'plant':
    case 'desk':
      return biome.wood;
    case 'barrel':
    case 'railing':
    case 'car':
    case 'mirror':
      return biome.metal;
    case 'sofa':
      return shade(biome.accent, -18);
    case 'stool':
      // Leather seats catch the light: too dark and they read as cannonballs.
      return shade(biome.wood, 34);
    case 'sign':
    case 'chandelier':
      return biome.accent;
    default:
      return biome.wall;
  }
}

function groundShadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, a = 0.28) {
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(x + w * 0.1, y + h * 0.16, w * 0.62, h * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// floor
// ---------------------------------------------------------------------------

/**
 * A double door set into the wall band, swung open into the room — from above
 * an open door reads as "you can walk through", and the dress says which house
 * you are about to be shot in. Also used by the exit door in the world pass.
 */
export function themedDoor(
  ctx: CanvasRenderingContext2D, x: number, y: number,
  side: 'n' | 's' | 'e' | 'w', biome: Biome, scale = 1,
) {
  const dw = 168 * scale;
  const band = 34 * scale;
  const t = 12 * scale;
  const L = dw * 0.47;
  const open = 0.95; // how far the leaves stand open, radians from the wall

  ctx.save();
  ctx.translate(x, y);
  // Local frame: the wall runs along x, the room is on +y.
  if (side === 's') ctx.rotate(Math.PI);
  else if (side === 'w') ctx.rotate(-Math.PI / 2);
  else if (side === 'e') ctx.rotate(Math.PI / 2);

  // the recess in the wall
  ctx.fillStyle = shade(biome.wall ?? '#8a8d94', -56);
  ctx.fillRect(-dw / 2 - 8 * scale, -band / 2 - 2, dw + 16 * scale, band + 6);
  // jambs
  ctx.fillStyle = shade(biome.wall ?? '#8a8d94', -24);
  ctx.fillRect(-dw / 2 - 10 * scale, -band / 2 - 2, 10 * scale, band + 6);
  ctx.fillRect(dw / 2, -band / 2 - 2, 10 * scale, band + 6);
  // threshold strip in the house accent
  ctx.fillStyle = biome.accent ?? '#8a8d94';
  ctx.globalAlpha = 0.4;
  ctx.fillRect(-dw / 2, -2 * scale, dw, 4 * scale);
  ctx.globalAlpha = 1;

  // the two leaves, swung into the room
  for (const sideSign of [-1, 1]) {
    const hx = sideSign * (dw / 2 - 4 * scale);
    ctx.save();
    ctx.translate(hx, 0);
    // shadow the open leaf throws on the floor
    ctx.save();
    ctx.rotate(sideSign < 0 ? open : Math.PI - open);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, -t, L, t * 2.4);
    ctx.restore();

    ctx.rotate(sideSign < 0 ? open : Math.PI - open);
    let leaf: string;
    let edge: string;
    switch (biome.id) {
      case 'osaka': leaf = '#8a7355'; edge = '#5d4c37'; break;
      case 'berlin': leaf = shade(biome.metal, -8); edge = shade(biome.metal, -44); break;
      case 'paris': leaf = shade(biome.wood, -20); edge = '#a8862f'; break;
      default: leaf = shade(biome.wood, -26); edge = shade(biome.wood, -56); break;
    }
    ctx.fillStyle = leaf;
    rr(ctx, 0, -t / 2, L, t, 2 * scale);
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.4 * scale;
    rr(ctx, 0, -t / 2, L, t, 2 * scale);
    ctx.stroke();

    if (biome.id === 'osaka') {
      // shoji paper and lattice
      ctx.fillStyle = '#efe9d8';
      ctx.fillRect(4 * scale, -t / 2 + 2 * scale, L - 8 * scale, t - 4 * scale);
      ctx.strokeStyle = edge;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const px = (L * i) / 4;
        ctx.beginPath();
        ctx.moveTo(px, -t / 2 + 2 * scale);
        ctx.lineTo(px, t / 2 - 2 * scale);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (biome.id === 'paris') {
      // glass with a reflection
      ctx.fillStyle = 'rgba(196,224,238,0.5)';
      ctx.fillRect(4 * scale, -t / 2 + 2 * scale, L - 8 * scale, t - 4 * scale);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.6 * scale;
      ctx.beginPath();
      ctx.moveTo(L * 0.2, t / 2 - 3 * scale);
      ctx.lineTo(L * 0.55, -t / 2 + 3 * scale);
      ctx.stroke();
    } else if (biome.id === 'berlin') {
      // rivets and a porthole
      ctx.fillStyle = shade(biome.metal, 30);
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(8 * scale + (i * (L - 16 * scale)) / 3, 0, 1.6 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#10141c';
      ctx.beginPath();
      ctx.arc(L * 0.62, 0, t * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = shade(biome.metal, 36);
      ctx.lineWidth = 1.4 * scale;
      ctx.beginPath();
      ctx.arc(L * 0.62, 0, t * 0.42, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // wood panels and a brass knob
      ctx.strokeStyle = edge;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 1.2 * scale;
      rr(ctx, L * 0.12, -t / 2 + 2 * scale, L * 0.3, t - 4 * scale, 1.5 * scale);
      ctx.stroke();
      rr(ctx, L * 0.56, -t / 2 + 2 * scale, L * 0.3, t - 4 * scale, 1.5 * scale);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#d9b45c';
      ctx.beginPath();
      ctx.arc(L - 7 * scale, 0, 2.4 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // a plaque over the door
  ctx.fillStyle = shade(biome.wall, -30);
  rr(ctx, -34 * scale, -band / 2 - 12 * scale, 68 * scale, 11 * scale, 3 * scale);
  ctx.fill();
  ctx.fillStyle = biome.accent;
  ctx.globalAlpha = 0.85;
  rr(ctx, -28 * scale, -band / 2 - 10 * scale, 56 * scale, 7 * scale, 2 * scale);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.restore();
}

/** Places a themed door for a door position baked into a floor. */
function drawFloorDoor(
  ctx: CanvasRenderingContext2D, x: number, y: number, biome: Biome, h: number,
) {
  const side: 'n' | 's' | 'e' | 'w' =
    y < 1 ? 'n' : y > h - 40 ? 's' : x < 1 ? 'w' : 'e';
  themedDoor(ctx, x, y, side, biome);
}

/**
 * Bakes the whole room floor into an offscreen canvas once. Tile grid, marble
 * veining, grout, edge wainscot and door thresholds. Painted at world scale so
 * the camera can zoom it without re-baking.
 */
/**
 * The floor plate. `paint` is the house's own surface treatment — tilework,
 * veining, grain. On a rooftop there is no perimeter wall: the edge is a
 * knee-high ledge, and the sky is the ceiling.
 */
export function makeFloorCanvas(
  biome: Biome, w: number, h: number, seed: number, doors: { x: number; y: number }[], outdoor = false,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  const ctx = c.getContext('2d')!;
  const rng = new RNG(seed);

  ctx.fillStyle = biome.floorA;
  ctx.fillRect(0, 0, w, h);

  if (outdoor) {
    drawRooftopSurface(ctx, w, h, rng, doors);
    return c;
  }

  // Tile grid with per-tile tint variation.
  const tile = biome.id === 'berlin' ? 96 : 128;
  const cols = Math.ceil(w / tile);
  const rows = Math.ceil(h / tile);
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const v = rng.range(-14, 14);
      ctx.fillStyle = (tx + ty) % 2 === 0 ? biome.floorA : biome.floorB;
      ctx.globalAlpha = 1;
      ctx.fillRect(tx * tile, ty * tile, tile, tile);
      ctx.fillStyle = shade(biome.floorA, v);
      ctx.globalAlpha = 0.55;
      ctx.fillRect(tx * tile, ty * tile, tile, tile);
      ctx.globalAlpha = 1;
    }
  }

  // Grout lines.
  ctx.strokeStyle = biome.grout;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 2.4;
  for (let tx = 0; tx <= cols; tx++) {
    ctx.beginPath();
    ctx.moveTo(tx * tile, 0);
    ctx.lineTo(tx * tile, h);
    ctx.stroke();
  }
  for (let ty = 0; ty <= rows; ty++) {
    ctx.beginPath();
    ctx.moveTo(0, ty * tile);
    ctx.lineTo(w, ty * tile);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Marble / concrete veining.
  const veins = biome.id === 'berlin' ? 26 : 60;
  for (let i = 0; i < veins; i++) {
    const x = rng.range(0, w);
    const y = rng.range(0, h);
    ctx.strokeStyle = rng.chance(0.5) ? shade(biome.floorA, -26) : shade(biome.floorA, 22);
    ctx.globalAlpha = rng.range(0.06, 0.2);
    ctx.lineWidth = rng.range(0.6, 2.4);
    ctx.beginPath();
    ctx.moveTo(x, y);
    let px = x;
    let py = y;
    for (let s = 0; s < rng.int(2, 5); s++) {
      const nx = px + rng.range(-150, 150);
      const ny = py + rng.range(-110, 110);
      ctx.quadraticCurveTo(px + rng.range(-60, 60), py + rng.range(-60, 60), nx, ny);
      px = nx;
      py = ny;
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Stippled grain.
  for (let i = 0; i < Math.floor((w * h) / 900); i++) {
    ctx.fillStyle = rng.chance(0.5) ? '#000' : '#fff';
    ctx.globalAlpha = rng.range(0.015, 0.05);
    const s = rng.range(1, 2.6);
    ctx.fillRect(rng.range(0, w), rng.range(0, h), s, s);
  }
  ctx.globalAlpha = 1;

  // Edge wainscot so the arena bounds read as walls.
  const band = 34;
  ctx.fillStyle = biome.wall;
  ctx.globalAlpha = 0.9;
  ctx.fillRect(0, 0, w, band);
  ctx.fillRect(0, h - band, w, band);
  ctx.fillRect(0, 0, band, h);
  ctx.fillRect(w - band, 0, band, h);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = shade(biome.wall, 30);
  ctx.lineWidth = 3;
  ctx.strokeRect(band, band, w - band * 2, h - band * 2);
  ctx.strokeStyle = shade(biome.wall, -40);
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);

  // Door thresholds — real doors now, themed to the house.
  for (const d of doors) {
    drawFloorDoor(ctx, d.x, d.y, biome, h);
  }
  ctx.globalAlpha = 1;

  // Corner darkening.
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  return c;
}

// ---------------------------------------------------------------------------
// props
// ---------------------------------------------------------------------------

/** A rooftop: poured concrete slabs, vents of the building below, and a ledge. */
function drawRooftopSurface(
  ctx: CanvasRenderingContext2D, w: number, h: number,
  rng: RNG, doors: { x: number; y: number }[],
) {
  // Concrete slabs.
  const slab = 168;
  const cols = Math.ceil(w / slab);
  const rows = Math.ceil(h / slab);
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      ctx.fillStyle = (tx + ty) % 2 === 0 ? '#63656c' : '#5d5f66';
      ctx.fillRect(tx * slab, ty * slab, slab, slab);
      ctx.fillStyle = rng.chance(0.5) ? '#000' : '#fff';
      ctx.globalAlpha = 0.04;
      ctx.fillRect(tx * slab, ty * slab, slab, slab);
      ctx.globalAlpha = 1;
    }
  }
  // Expansion joints.
  ctx.strokeStyle = '#4c4e54';
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.8;
  for (let tx = 0; tx <= cols; tx++) {
    ctx.beginPath();
    ctx.moveTo(tx * slab, 0);
    ctx.lineTo(tx * slab, h);
    ctx.stroke();
  }
  for (let ty = 0; ty <= rows; ty++) {
    ctx.beginPath();
    ctx.moveTo(0, ty * slab);
    ctx.lineTo(w, ty * slab);
    ctx.stroke();
  }
  // Weathering: stains and patches, the way rain leaves them.
  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = rng.chance(0.6) ? '#000' : '#fff';
    ctx.globalAlpha = rng.range(0.03, 0.09);
    ctx.beginPath();
    ctx.ellipse(rng.range(0, w), rng.range(0, h), rng.range(24, 120), rng.range(18, 80), rng.range(0, 3.1), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // The ledge: a knee-high parapet all the way around, with a capstone line.
  const ledge = 30;
  ctx.fillStyle = '#75777e';
  ctx.fillRect(0, 0, w, ledge);
  ctx.fillRect(0, h - ledge, w, ledge);
  ctx.fillRect(0, 0, ledge, h);
  ctx.fillRect(w - ledge, 0, ledge, h);
  ctx.strokeStyle = '#8b8d95';
  ctx.lineWidth = 4;
  ctx.strokeRect(ledge - 2, ledge - 2, w - ledge * 2 + 4, h - ledge * 2 + 4);
  ctx.strokeStyle = '#43454b';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);

  // Door thresholds, same as everywhere else.
  for (const d of doors) {
    drawFloorDoor(ctx, d.x, d.y, { wall: '#75777e' } as Biome, h);
  }

  // A little haze at the edges — the drop.
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.7);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(10,12,22,0.42)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export function propShadow(ctx: CanvasRenderingContext2D, p: Prop) {
  if (p.dead && (p.kind === 'chandelier' || p.kind === 'plant' || p.kind === 'sign')) return;
  const w = p.kind === 'chandelier' ? p.w * 1.4 : p.w;
  const h = p.kind === 'chandelier' ? p.h * 1.4 : p.h;
  const a = p.kind === 'railing' ? 0.16 : p.kind === 'chandelier' ? 0.15 : 0.3;
  groundShadow(ctx, p.x + p.height * 0.16, p.y + p.height * 0.1, w, h, a);
}

export function drawProp(ctx: CanvasRenderingContext2D, p: Prop, biome: Biome, time: number) {
  const { x, y, w, h } = p;
  const dmg = 1 - p.hp / p.maxHp;

  if (p.dead) {
    // Rubble stays as a low, dark silhouette.
    // Chandeliers, plants and signs leave no rubble at all — and no shadow:
    // a hanging light with a slab of grey on the floor reads as a glitch.
    if (p.kind === 'chandelier' || p.kind === 'plant' || p.kind === 'sign') return;
    ctx.save();
    ctx.globalAlpha = 0.85;
    box(ctx, x, y, w * 0.96, h * 0.9, 8, shade(p.tint, -34), shade(p.tint, -58), 5);
    ctx.restore();
    return;
  }

  switch (p.kind) {
    case 'pillar': {
      const H = p.height;
      // plinth
      ctx.fillStyle = shade(p.tint, -52);
      rr(ctx, x - w * 0.66, y - h * 0.66 - 10, w * 1.32, h * 1.32, 5);
      ctx.fill();
      box(ctx, x, y, w, h, H, shade(p.tint, 26), shade(p.tint, -30), 6);
      // fluting
      ctx.strokeStyle = shade(p.tint, -46);
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 2;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(x + i * (w * 0.24), y - h / 2 - H + 6);
        ctx.lineTo(x + i * (w * 0.24), y + h / 2 - 6);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // capital
      ctx.fillStyle = shade(p.tint, 46);
      rr(ctx, x - w * 0.62, y - h / 2 - H - 10, w * 1.24, 14, 4);
      ctx.fill();
      break;
    }
    case 'table': {
      box(ctx, x, y, w, h, p.height, shade(p.tint, 18), shade(p.tint, -40), 6);
      const ty = y - h / 2 - p.height;
      ctx.strokeStyle = biome.accent;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 2;
      rr(ctx, x - w / 2 + 8, ty + 8, w - 16, h - 16, 4);
      ctx.stroke();
      ctx.globalAlpha = 1;
      // a glass and a bottle, because the room is a stage
      ctx.fillStyle = 'rgba(220,240,250,0.75)';
      ctx.beginPath();
      ctx.ellipse(x - w * 0.22, ty + h * 0.4, 5, 3.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2f4a34';
      ctx.fillRect(x + w * 0.2, ty + h * 0.24, 5, 12);
      break;
    }
    case 'counter': {
      box(ctx, x, y, w, h, p.height, shade(p.tint, 22), shade(p.tint, -44), 5);
      const ty = y - h / 2 - p.height;
      ctx.fillStyle = shade(p.tint, 60);
      ctx.globalAlpha = 0.5;
      ctx.fillRect(x - w / 2 + 6, ty + 5, w - 12, 4);
      ctx.globalAlpha = 1;
      // bottle row on the back bar
      const n = Math.max(3, Math.floor(Math.min(w, h) / 26));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const bx = w > h ? x - w / 2 + 14 + t * (w - 28) : x;
        const by = w > h ? ty + 14 : ty + 14 + t * (h - 28);
        ctx.fillStyle = i % 3 === 0 ? '#7a5a2a' : i % 3 === 1 ? '#2f4a34' : '#4a2f3a';
        ctx.fillRect(bx - 3, by - 9, 6, 13);
        ctx.fillStyle = 'rgba(255,240,200,0.5)';
        ctx.fillRect(bx - 1, by - 7, 2, 5);
      }
      break;
    }
    case 'crate': {
      box(ctx, x, y, w, h, p.height, shade(p.tint, 14), shade(p.tint, -38), 3);
      ctx.strokeStyle = shade(p.tint, -56);
      ctx.lineWidth = 3;
      const ty = y - h / 2 - p.height;
      ctx.beginPath();
      ctx.moveTo(x - w / 2 + 4, ty + 4);
      ctx.lineTo(x + w / 2 - 4, ty + h - 4);
      ctx.moveTo(x + w / 2 - 4, ty + 4);
      ctx.lineTo(x - w / 2 + 4, ty + h - 4);
      ctx.stroke();
      break;
    }
    case 'barrel': {
      const H = p.height;
      ctx.fillStyle = shade(p.tint, -34);
      rr(ctx, x - w / 2, y - h / 2 - H, w, h + H, w / 2);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, 16);
      ctx.beginPath();
      ctx.ellipse(x, y - h / 2 - H + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = biome.accent;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(x, y - h / 2 - H + h / 2, w * 0.3, h * 0.3, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case 'mirror': {
      const H = p.height;
      box(ctx, x, y, w, h + 10, H, shade(p.tint, -10), shade(p.tint, -50), 3);
      const gy = y - h / 2 - H;
      const g = ctx.createLinearGradient(x - w / 2, gy, x + w / 2, gy + h);
      g.addColorStop(0, 'rgba(190,225,245,0.85)');
      g.addColorStop(0.45, 'rgba(120,160,190,0.55)');
      g.addColorStop(0.5, 'rgba(235,250,255,0.9)');
      g.addColorStop(1, 'rgba(140,180,210,0.6)');
      ctx.fillStyle = g;
      rr(ctx, x - w / 2 + 5, gy + 5, w - 10, h - 2, 2);
      ctx.fill();
      ctx.strokeStyle = biome.accent;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 3;
      rr(ctx, x - w / 2 + 2, gy + 2, w - 4, h + 4, 3);
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case 'chandelier': {
      // Hangs from above: glow + rings, with a ground shadow already drawn.
      const sway = Math.sin(time * 1.1 + p.phase) * 3;
      const cy = y - p.height;
      ctx.save();
      ctx.translate(x + sway, cy);
      ctx.strokeStyle = 'rgba(40,36,30,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -140);
      ctx.lineTo(0, -10);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const rr2 = p.w * (0.5 - i * 0.13);
        ctx.strokeStyle = i === 0 ? '#e8c778' : '#c9a34a';
        ctx.lineWidth = 4 - i;
        ctx.beginPath();
        ctx.ellipse(0, i * 12, rr2, rr2 * 0.42, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + time * 0.2;
        const px = Math.cos(a) * p.w * 0.44;
        const py = Math.sin(a) * p.w * 0.44 * 0.42 + 12;
        ctx.fillStyle = 'rgba(255,236,190,0.95)';
        ctx.beginPath();
        ctx.arc(px, py, 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'plant': {
      const H = p.height;
      // Terracotta pot: body, rim, soil.
      const pw = w * 0.72;
      const ph = h * 0.62;
      box(ctx, x, y, pw, ph, H * 0.55, shade(p.tint, 16), shade(p.tint, -38), 4);
      ctx.fillStyle = shade(p.tint, 34);
      rr(ctx, x - pw * 0.62, y - ph / 2 - H * 0.55 - 6, pw * 1.24, 8, 3);
      ctx.fill();
      ctx.fillStyle = '#3a2c20';
      ctx.beginPath();
      ctx.ellipse(x, y - ph / 2 - H * 0.55 - 2, pw * 0.5, h * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      // Foliage: a fan of leaves swaying over the pot.
      const sway = Math.sin(time * 0.9 + p.phase) * 4;
      const topY = y - H - 10;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const rad = w * 0.42;
        ctx.fillStyle = i % 2 ? '#2f6b3d' : '#357a46';
        ctx.beginPath();
        ctx.ellipse(
          x + Math.cos(a) * rad * 0.6 + sway, topY + Math.sin(a) * rad * 0.4,
          rad * 0.5, rad * 0.36, a, 0, Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.fillStyle = '#48a05c';
      ctx.beginPath();
      ctx.ellipse(x + sway, topY - 8, w * 0.28, h * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.ellipse(x + sway - w * 0.1, topY - 14, w * 0.14, h * 0.1, -0.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'piano': {
      const H = p.height;
      box(ctx, x, y, w, h, H, '#191a20', '#0d0e12', 8);
      ctx.fillStyle = '#f4f2ea';
      ctx.fillRect(x - w / 2 + 10, y + h / 2 - 16, w - 20, 12);
      ctx.fillStyle = '#111';
      for (let i = 0; i < 14; i++) {
        ctx.fillRect(x - w / 2 + 14 + i * ((w - 28) / 14), y + h / 2 - 16, 4, 7);
      }
      break;
    }
    case 'car': {
      const H = p.height;
      box(ctx, x, y, w, h, H, shade(p.tint, 12), shade(p.tint, -34), 16);
      ctx.fillStyle = 'rgba(180,215,235,0.75)';
      rr(ctx, x - w / 2 + 22, y - h / 2 - H + 12, w - 44, h - 26, 8);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, -60);
      ctx.fillRect(x - w / 2 + 8, y + h / 2 - 8, w - 16, 6);
      break;
    }
    case 'statue': {
      const H = p.height;
      box(ctx, x, y, w, h, H * 0.55, shade(p.tint, 24), shade(p.tint, -34), 4);
      ctx.fillStyle = shade(p.tint, 40);
      ctx.beginPath();
      ctx.ellipse(x, y - h / 2 - H * 0.55 - 16, w * 0.22, h * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y - h / 2 - H * 0.55 - 34, w * 0.15, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'railing': {
      const H = p.height;
      ctx.fillStyle = shade(p.tint, -20);
      ctx.fillRect(x - w / 2, y - H - 2, w, 6);
      ctx.strokeStyle = shade(p.tint, 10);
      ctx.lineWidth = 3;
      const n = Math.max(2, Math.floor(w / 22));
      for (let i = 0; i <= n; i++) {
        const px = x - w / 2 + (i * w) / n;
        ctx.beginPath();
        ctx.moveTo(px, y - H);
        ctx.lineTo(px, y + 2);
        ctx.stroke();
      }
      break;
    }
    case 'sign': {
      const H = p.height;
      const flick = 0.6 + Math.sin(time * 11 + p.phase) * 0.16 + (Math.sin(time * 47 + p.phase) > 0.94 ? -0.4 : 0);
      ctx.save();
      ctx.globalAlpha = clamp(flick, 0.25, 1);
      ctx.fillStyle = 'rgba(10,8,14,0.85)';
      rr(ctx, x - w / 2, y - h / 2 - H, w, h, 6);
      ctx.fill();
      ctx.strokeStyle = biome.accent;
      ctx.lineWidth = 4;
      rr(ctx, x - w / 2 + 6, y - h / 2 - H + 6, w - 12, h - 12, 4);
      ctx.stroke();
      ctx.fillStyle = biome.accent;
      for (let i = 0; i < 4; i++) {
        ctx.globalAlpha = clamp(flick, 0.2, 1) * (0.5 + ((i * 37) % 5) / 10);
        ctx.fillRect(x - w / 2 + 14 + i * (w - 28) / 4, y - h / 2 - H + h / 2 - 4, (w - 28) / 4 - 8, 8);
      }
      ctx.restore();
      break;
    }
    case 'wall': {
      const H = p.height;
      const horiz = w >= h;
      // The wall body, then a coping light along the top and a shadowed skirt
      // where it meets the floor, so interior walls read as architecture.
      box(ctx, x, y, w, h, H, shade(p.tint, 34), shade(p.tint, -38), 3);
      const ty = y - h / 2 - H;
      ctx.fillStyle = shade(p.tint, 58);
      ctx.globalAlpha = 0.55;
      if (horiz) ctx.fillRect(x - w / 2 + 3, ty + 2.5, w - 6, 5);
      else ctx.fillRect(x - w / 2 + 2.5, ty + 3, 5, h - 6);
      ctx.globalAlpha = 1;
      // panel seams
      ctx.strokeStyle = shade(p.tint, -52);
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 2;
      const seam = 96;
      if (horiz) {
        for (let px = x - w / 2 + seam; px < x + w / 2 - 20; px += seam) {
          ctx.beginPath();
          ctx.moveTo(px, ty + 6);
          ctx.lineTo(px, ty + h - 4);
          ctx.stroke();
        }
      } else {
        for (let py = ty + seam; py < ty + h - 20; py += seam) {
          ctx.beginPath();
          ctx.moveTo(x - w / 2 + 5, py);
          ctx.lineTo(x + w / 2 - 5, py);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      // end posts, so a wall run has finished ends
      ctx.fillStyle = shade(p.tint, -58);
      if (horiz) {
        ctx.fillRect(x - w / 2 - 3, y - h / 2 - H + 2, 8, h + H - 2);
        ctx.fillRect(x + w / 2 - 5, y - h / 2 - H + 2, 8, h + H - 2);
      } else {
        ctx.fillRect(x - w / 2, y - h / 2 - H + 2, w, 8);
        ctx.fillRect(x - w / 2, y + h / 2 - 10, w, 10);
      }
      break;
    }
    case 'desk': {
      box(ctx, x, y, w, h, p.height, shade(p.tint, 26), shade(p.tint, -44), 4);
      const ty = y - h / 2 - p.height;
      // papers, a ledger, and a bell — a desk someone works at
      ctx.fillStyle = '#efe9d8';
      rr(ctx, x - w * 0.3, ty + h * 0.24, 26, 17, 2);
      ctx.fill();
      ctx.fillStyle = '#e2dcc8';
      rr(ctx, x - w * 0.3 + 7, ty + h * 0.24 - 4, 26, 17, 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,50,40,0.5)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(x - w * 0.3 + 4, ty + h * 0.24 + 2 + i * 4);
        ctx.lineTo(x - w * 0.3 + 22, ty + h * 0.24 + 2 + i * 4);
        ctx.stroke();
      }
      ctx.fillStyle = '#6e3a2e';
      rr(ctx, x + w * 0.06, ty + h * 0.26, 36, 22, 3);
      ctx.fill();
      ctx.strokeStyle = '#d9b45c';
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1.4;
      rr(ctx, x + w * 0.06 + 3, ty + h * 0.26 + 3, 30, 16, 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#d9b45c';
      ctx.beginPath();
      ctx.arc(x + w * 0.32, ty + h * 0.4, 5, Math.PI, 0);
      ctx.fill();
      break;
    }
    case 'sofa': {
      const horiz = w >= h;
      box(ctx, x, y, w, h, p.height, shade(p.tint, 30), shade(p.tint, -26), 9);
      const ty = y - h / 2 - p.height;
      // backrest along the far edge, arms at the ends, cushions between
      ctx.fillStyle = shade(p.tint, -4);
      if (horiz) {
        rr(ctx, x - w / 2 + 2, ty + 1, w - 4, 13, 6);
        ctx.fill();
        ctx.fillStyle = shade(p.tint, 12);
        rr(ctx, x - w / 2 + 1, ty + 4, 13, h - 6, 6);
        ctx.fill();
        rr(ctx, x + w / 2 - 14, ty + 4, 13, h - 6, 6);
        ctx.fill();
        ctx.strokeStyle = shade(p.tint, -46);
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 2;
        for (let i = 1; i < 3; i++) {
          const px = x - w / 2 + 14 + ((w - 28) * i) / 3;
          ctx.beginPath();
          ctx.moveTo(px, ty + 16);
          ctx.lineTo(px, ty + h - 5);
          ctx.stroke();
        }
      } else {
        rr(ctx, x - w / 2 + 1, ty + 2, 13, h - 4, 6);
        ctx.fill();
        ctx.fillStyle = shade(p.tint, 12);
        rr(ctx, x - w / 2 + 4, ty + 1, w - 8, 13, 6);
        ctx.fill();
        rr(ctx, x - w / 2 + 4, ty + h - 14, w - 8, 13, 6);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'stool': {
      const H = p.height;
      const ty = y - h / 2 - H;
      // base on the floor, a slim stem, and a padded leather seat
      ctx.fillStyle = shade(p.tint, -52);
      ctx.beginPath();
      ctx.ellipse(x, y + 2, w * 0.34, h * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, -34);
      ctx.fillRect(x - 2, ty + h * 0.4, 4, H + h * 0.34);
      // seat: rim first, then the pad on top of it
      ctx.fillStyle = shade(p.tint, -44);
      ctx.beginPath();
      ctx.ellipse(x, ty + h / 2 + 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, 18);
      ctx.beginPath();
      ctx.ellipse(x, ty + h / 2, w / 2 - 1.5, h / 2 - 1.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // button tuft + a broad sheen, so it reads as upholstery not a ball
      ctx.strokeStyle = shade(p.tint, -30);
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(x, ty + h / 2, (w / 2) * 0.55, (h / 2) * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = shade(p.tint, -26);
      ctx.beginPath();
      ctx.arc(x, ty + h / 2, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,246,224,0.28)';
      ctx.beginPath();
      ctx.ellipse(x - w * 0.13, ty + h * 0.34, w * 0.22, h * 0.15, -0.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  // Damage cracks + hit flash.
  if (p.destructible && dmg > 0.25) {
    ctx.save();
    ctx.globalAlpha = clamp(dmg, 0, 1) * 0.7;
    ctx.strokeStyle = 'rgba(20,16,14,0.9)';
    ctx.lineWidth = 2;
    const rng = new RNG(p.id * 7919);
    for (let i = 0; i < 4; i++) {
      const sx = x + rng.range(-w / 2, w / 2);
      const sy = y - p.height + rng.range(-h / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + rng.range(-14, 14), sy + rng.range(6, 22));
      ctx.stroke();
    }
    ctx.restore();
  }
  if (p.flash > 0) {
    ctx.save();
    ctx.globalAlpha = p.flash * 0.7;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#fff';
    rr(ctx, x - w / 2, y - h / 2 - p.height, w, h + p.height, 5);
    ctx.fill();
    ctx.restore();
  }
}