import { RNG, clamp } from '../core/math.js';

/**
 * The crime scene. Blood, brass and bullet holes are painted once into an
 * offscreen canvas and stay for the whole room — the floor remembers.
 */
export class DecalLayer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  private rng: RNG;
  bloodCount = 0;
  steps = 0;
  painted = false;

  constructor(w: number, h: number, seed: number) {
    this.w = w;
    this.h = h;
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.ceil(w);
    this.canvas.height = Math.ceil(h);
    this.ctx = this.canvas.getContext('2d')!;
    this.rng = new RNG(seed ^ 0x51ed);
  }

  reset(w: number, h: number, seed: number) {
    this.w = w;
    this.h = h;
    this.canvas.width = Math.ceil(w);
    this.canvas.height = Math.ceil(h);
    this.rng = new RNG(seed ^ 0x51ed);
    this.bloodCount = 0;
    this.steps = 0;
    this.ctx.clearRect(0, 0, this.w, this.h);
  }

  blood(x: number, y: number, amount = 1, dir = 0) {
    const ctx = this.ctx;
    this.painted = true;
    const rng = this.rng;
    this.bloodCount++;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    const base = amount * rng.range(11, 19);
    ctx.fillStyle = '#7c1420';
    ctx.globalAlpha = 0.82;
    ctx.beginPath();
    ctx.ellipse(x, y, base, base * rng.range(0.7, 1), rng.range(0, 6.28), 0, Math.PI * 2);
    ctx.fill();
    // satellite droplets thrown along the shot direction
    const n = Math.floor(rng.range(3, 9) * amount);
    for (let i = 0; i < n; i++) {
      const a = dir + rng.range(-1.1, 1.1);
      const d = rng.range(base * 0.6, base * 3.4);
      const s = rng.range(1.4, 4.6) * amount;
      ctx.globalAlpha = rng.range(0.4, 0.85);
      ctx.beginPath();
      ctx.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d, s, s * rng.range(0.6, 1.3), a, 0, Math.PI * 2);
      ctx.fill();
    }
    // darker core
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#4d0a12';
    ctx.beginPath();
    ctx.ellipse(x, y, base * 0.5, base * 0.42, rng.range(0, 6.28), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** A footprint pressed into snow: a cool dimple, not a stain. */
  step(x: number, y: number, dir: number) {
    const ctx = this.ctx;
    this.painted = true;
    this.steps++;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(dir);
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#5a6478';
    ctx.beginPath();
    ctx.ellipse(0, 0, 7.5, 4.6, 0, 0, Math.PI * 2);
    ctx.fill();
    // The heel: a second, lighter press behind the toe.
    ctx.globalAlpha = 0.1;
    ctx.beginPath();
    ctx.ellipse(-9, 0, 4.2, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** A long smear, used when something is dragged or thrown. */
  smear(x: number, y: number, dir: number, len: number) {
    const ctx = this.ctx;
    this.painted = true;
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#7c1420';
    ctx.translate(x, y);
    ctx.rotate(dir);
    ctx.beginPath();
    ctx.ellipse(len / 2, 0, len / 2, 5 + this.rng.range(0, 5), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  shell(x: number, y: number, ang: number) {
    const ctx = this.ctx;
    this.painted = true;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#c9a24a';
    ctx.fillRect(-3, -1.2, 6, 2.4);
    ctx.fillStyle = '#f0d68a';
    ctx.fillRect(-3, -1.2, 6, 0.9);
    ctx.restore();
  }

  hole(x: number, y: number, r = 2.6) {
    const ctx = this.ctx;
    this.painted = true;
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#1b1a1c';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(x, y, r * 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  scorch(x: number, y: number, r: number) {
    const ctx = this.ctx;
    this.painted = true;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(18,14,12,0.55)');
    g.addColorStop(0.6, 'rgba(24,18,14,0.28)');
    g.addColorStop(1, 'rgba(24,18,14,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  glass(x: number, y: number, r: number) {
    const ctx = this.ctx;
    this.painted = true;
    ctx.save();
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = '#dff2ff';
    ctx.lineWidth = 1.2;
    const rng = this.rng;
    for (let i = 0; i < 9; i++) {
      const a = rng.range(0, 6.28);
      const d = rng.range(r * 0.2, r);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * d * 0.4, y + Math.sin(a) * d * 0.4);
      ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
      ctx.stroke();
    }
    ctx.restore();
  }

  scuff(x: number, y: number, ang: number) {
    const ctx = this.ctx;
    this.painted = true;
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#000';
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Fades the whole layer (used between rooms). */
  fade(amount: number) {
    const ctx = this.ctx;
    this.painted = true;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = clamp(amount, 0, 1);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.restore();
  }
}