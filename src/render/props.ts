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
      return biome.stone;
    case 'table':
    case 'counter':
    case 'crate':
    case 'piano':
    case 'plant':
      return biome.wood;
    case 'barrel':
    case 'railing':
    case 'car':
    case 'mirror':
      return biome.metal;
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
 * Bakes the whole room floor into an offscreen canvas once. Tile grid, marble
 * veining, grout, edge wainscot and door thresholds. Painted at world scale so
 * the camera can zoom it without re-baking.
 */
export function makeFloorCanvas(
  biome: Biome, w: number, h: number, seed: number, doors: { x: number; y: number }[],
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  const ctx = c.getContext('2d')!;
  const rng = new RNG(seed);

  ctx.fillStyle = biome.floorA;
  ctx.fillRect(0, 0, w, h);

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

  // Door thresholds.
  for (const d of doors) {
    const dw = 150;
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.fillStyle = shade(biome.wall, -20);
    if (Math.abs(d.y) < 1 || d.y > h - band - 1) {
      ctx.fillRect(-dw / 2, -band / 2 - 4, dw, band + 8);
    } else {
      ctx.fillRect(-band / 2 - 4, -dw / 2, band + 8, dw);
    }
    ctx.fillStyle = biome.accent;
    ctx.globalAlpha = 0.5;
    if (Math.abs(d.y) < 1 || d.y > h - band - 1) {
      ctx.fillRect(-dw / 2, -4, dw, 8);
    } else {
      ctx.fillRect(-4, -dw / 2, 8, dw);
    }
    ctx.restore();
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

export function propShadow(ctx: CanvasRenderingContext2D, p: Prop) {
  if (p.dead && (p.kind === 'chandelier' || p.kind === 'plant')) return;
  const w = p.kind === 'chandelier' ? p.w * 1.4 : p.w;
  const h = p.kind === 'chandelier' ? p.h * 1.4 : p.h;
  groundShadow(ctx, p.x + p.height * 0.16, p.y + p.height * 0.1, w, h, p.kind === 'railing' ? 0.16 : 0.3);
}

export function drawProp(ctx: CanvasRenderingContext2D, p: Prop, biome: Biome, time: number) {
  const { x, y, w, h } = p;
  const dmg = 1 - p.hp / p.maxHp;

  if (p.dead) {
    // Rubble stays as a low, dark silhouette.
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
      box(ctx, x, y, w * 0.8, h * 0.8, H, shade(p.tint, 10), shade(p.tint, -40), 4);
      const sway = Math.sin(time * 0.9 + p.phase) * 4;
      ctx.fillStyle = '#2f6b3d';
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const rad = w * 0.42;
        ctx.beginPath();
        ctx.ellipse(
          x + Math.cos(a) * rad * 0.6 + sway, y - H - 10 + Math.sin(a) * rad * 0.4,
          rad * 0.55, rad * 0.42, a, 0, Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.fillStyle = '#3f8a4f';
      ctx.beginPath();
      ctx.ellipse(x + sway, y - H - 18, w * 0.3, h * 0.28, 0, 0, Math.PI * 2);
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