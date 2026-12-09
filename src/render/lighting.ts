/**
 * Noir lighting: the room is darkened by a flat "night" pass, then lights cut
 * holes in it, then bloom is added on top. That is the whole trick that makes
 * flat 2D shapes feel like they have volume and air.
 */
export class Lighting {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  private lights: { x: number; y: number; r: number; i: number }[] = [];
  /** Visible world rect — we only ever clear/fill/composite this much. */
  private view = { x: 0, y: 0, w: 0, h: 0 };

  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;
  }

  resize(w: number, h: number) {
    this.w = Math.ceil(w);
    this.h = Math.ceil(h);
    this.canvas.width = this.w;
    this.canvas.height = this.h;
  }

  setView(x: number, y: number, w: number, h: number) {
    this.view.x = Math.max(0, Math.floor(x));
    this.view.y = Math.max(0, Math.floor(y));
    this.view.w = Math.min(this.w - this.view.x, Math.ceil(w) + 2);
    this.view.h = Math.min(this.h - this.view.y, Math.ceil(h) + 2);
  }

  begin(ambient: number, tint: string) {
    this.lights.length = 0;
    const ctx = this.ctx;
    const v = this.view;
    if (v.w <= 0 || v.h <= 0) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(v.x, v.y, v.w, v.h);
    ctx.fillStyle = tint;
    ctx.globalAlpha = ambient;
    ctx.fillRect(v.x, v.y, v.w, v.h);
    ctx.globalAlpha = 1;
  }

  /** Cuts a hole in the darkness. */
  add(x: number, y: number, r: number, intensity = 1) {
    this.lights.push({ x, y, r, i: clamp01(intensity) });
  }

  composite(ctx: CanvasRenderingContext2D) {
    const c = this.ctx;
    const v = this.view;
    if (v.w <= 0 || v.h <= 0) return;
    c.globalCompositeOperation = 'destination-out';
    for (const l of this.lights) {
      const g = c.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
      g.addColorStop(0, `rgba(0,0,0,${l.i})`);
      g.addColorStop(0.55, `rgba(0,0,0,${l.i * 0.55})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(l.x, l.y, l.r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.canvas, v.x, v.y, v.w, v.h, v.x, v.y, v.w, v.h);
  }
}

/**
 * Additive bloom, drawn after the darkness pass. Uses one cached radial sprite
 * per colour instead of building a gradient every frame — this is the difference
 * between 60fps and 20fps once a few muzzle flashes are on screen.
 */
const glowCache = new Map<string, HTMLCanvasElement>();

function glowSprite(color: string): HTMLCanvasElement {
  const hit = glowCache.get(color);
  if (hit) return hit;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g2 = c.getContext('2d')!;
  const g = g2.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, withAlpha(color, 1));
  g.addColorStop(0.35, withAlpha(color, 0.42));
  g.addColorStop(0.7, withAlpha(color, 0.1));
  g.addColorStop(1, withAlpha(color, 0));
  g2.fillStyle = g;
  g2.fillRect(0, 0, size, size);
  glowCache.set(color, c);
  return c;
}

export function glow(
  ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha = 1,
) {
  if (r <= 0 || alpha <= 0.01) return;
  const sprite = glowSprite(color);
  const d = r * 2;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = clamp01(alpha);
  ctx.drawImage(sprite, x - r, y - r, d, d);
  ctx.restore();
}

function withAlpha(color: string, a: number): string {
  if (color.startsWith('rgb(')) return color.replace('rgb(', 'rgba(').replace(')', `,${a})`);
  const n = parseInt(color.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${a})`;
}

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}