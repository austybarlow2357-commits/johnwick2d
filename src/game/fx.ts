import type { FloatText, Particle } from './types.js';
import { TAU, clamp } from '../core/math.js';
import { glow } from '../render/lighting.js';

/** Particles, casings, blood sprays and floating score text. */
export class FX {
  parts: Particle[] = [];
  texts: FloatText[] = [];
  /** Called when a casing settles, so it can be baked into the decal layer. */
  onShellSettle: ((x: number, y: number, ang: number) => void) | null = null;
  onBloodSettle: ((x: number, y: number, amount: number, dir: number) => void) | null = null;

  clear() {
    this.parts.length = 0;
    this.texts.length = 0;
  }

  private push(p: Particle) {
    if (this.parts.length > 1400) this.parts.shift();
    this.parts.push(p);
  }

  sparks(x: number, y: number, dir: number, n: number, color = '#ffd98a', spread = 0.9) {
    for (let i = 0; i < n; i++) {
      const a = dir + (Math.random() - 0.5) * spread * 2;
      const sp = 180 + Math.random() * 520;
      this.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.12 + Math.random() * 0.22, maxLife: 0.34,
        size: 1.2 + Math.random() * 2, color, kind: 'spark',
        rot: a, vrot: 0, drag: 5,
      });
    }
  }

  blood(x: number, y: number, dir: number, n: number, amount = 1) {
    for (let i = 0; i < n; i++) {
      const a = dir + (Math.random() - 0.5) * 1.5;
      const sp = 90 + Math.random() * 380 * amount;
      this.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.25 + Math.random() * 0.4, maxLife: 0.65,
        size: 1.8 + Math.random() * 3.4 * amount,
        color: Math.random() < 0.3 ? '#a3182a' : '#7c1420',
        kind: 'blood', rot: a, vrot: 0, drag: 3.4,
      });
    }
  }

  smoke(x: number, y: number, n: number, color = 'rgba(190,190,200,1)', rise = -30) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = 20 + Math.random() * 70;
      this.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + rise,
        life: 0.5 + Math.random() * 0.8, maxLife: 1.3,
        size: 6 + Math.random() * 14, color, kind: 'smoke',
        rot: Math.random() * TAU, vrot: (Math.random() - 0.5) * 2, drag: 1.4,
      });
    }
  }

  glass(x: number, y: number, n: number, color = '#cfeaf7') {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = 120 + Math.random() * 420;
      this.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.4 + Math.random() * 0.6, maxLife: 1,
        size: 2 + Math.random() * 5, color, kind: 'glass',
        rot: Math.random() * TAU, vrot: (Math.random() - 0.5) * 14, drag: 2.2,
      });
    }
  }

  debris(x: number, y: number, n: number, color: string) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = 80 + Math.random() * 340;
      this.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.4 + Math.random() * 0.7, maxLife: 1.1,
        size: 2.5 + Math.random() * 6, color, kind: 'debris',
        rot: Math.random() * TAU, vrot: (Math.random() - 0.5) * 10, drag: 2.6,
      });
    }
  }

  ring(x: number, y: number, size: number, color: string, life = 0.35) {
    this.push({
      x, y, vx: 0, vy: 0, life, maxLife: life, size, color, kind: 'ring',
      rot: 0, vrot: 0, drag: 0,
    });
  }

  /** The dash echo: a stretched oval along the dash line, fading behind. */
  ghost(x: number, y: number, size: number, dir: number, life = 0.24, color = 'rgba(232,181,74,0.5)') {
    this.push({
      x, y, vx: 0, vy: 0, life, maxLife: life, size, color,
      kind: 'ghost', rot: dir, vrot: 0, drag: 0,
    });
  }

  muzzle(x: number, y: number, size: number, color = '#ffe6ad') {
    this.push({
      x, y, vx: 0, vy: 0, life: 0.07, maxLife: 0.07, size, color, kind: 'flash',
      rot: 0, vrot: 0, drag: 0,
    });
  }

  casing(x: number, y: number, dir: number) {
    const a = dir + (Math.random() - 0.5) * 0.9 + 1.2;
    const sp = 130 + Math.random() * 150;
    this.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: 0.55 + Math.random() * 0.25, maxLife: 0.8,
      size: 3.2, color: '#d9b45c', kind: 'shell',
      rot: Math.random() * TAU, vrot: (Math.random() - 0.5) * 26, drag: 3.2, settle: true,
    });
  }

  text(x: number, y: number, str: string, color = '#f2d98a', size = 18) {
    this.texts.push({ x, y, vy: -46, life: 0.9, maxLife: 0.9, text: str, color, size });
    if (this.texts.length > 40) this.texts.shift();
  }

  update(dt: number) {
    const parts = this.parts;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0) {
        if (p.settle && this.onShellSettle && p.kind === 'shell') this.onShellSettle(p.x, p.y, p.rot);
        parts.splice(i, 1);
        continue;
      }
      const d = Math.exp(-p.drag * dt);
      p.vx *= d;
      p.vy *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
    }
    const texts = this.texts;
    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i];
      t.life -= dt;
      t.y += t.vy * dt;
      t.vy *= Math.exp(-3 * dt);
      if (t.life <= 0) texts.splice(i, 1);
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    for (const p of this.parts) {
      const k = clamp(p.life / p.maxLife, 0, 1);
      switch (p.kind) {
        case 'spark': {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = k;
          ctx.lineWidth = p.size * 0.7;
          ctx.lineCap = 'round';
          const len = 4 + Math.hypot(p.vx, p.vy) * 0.02;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - (p.vx / (Math.hypot(p.vx, p.vy) || 1)) * len, p.y - (p.vy / (Math.hypot(p.vx, p.vy) || 1)) * len);
          ctx.stroke();
          ctx.restore();
          break;
        }
        case 'flash': {
          glow(ctx, p.x, p.y, p.size * (0.6 + k * 0.6), p.color, 0.95 * k);
          break;
        }
        case 'blood': {
          ctx.save();
          ctx.globalAlpha = 0.9 * k + 0.1;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          const sp = Math.hypot(p.vx, p.vy);
          const st = clamp(sp * 0.012, 1, 2.6);
          ctx.ellipse(p.x, p.y, p.size * st, p.size, Math.atan2(p.vy, p.vx), 0, TAU);
          ctx.fill();
          ctx.restore();
          break;
        }
        case 'smoke': {
          ctx.save();
          ctx.globalAlpha = 0.22 * k;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1.6 - k), 0, TAU);
          ctx.fill();
          ctx.restore();
          break;
        }
        case 'glass': {
          ctx.save();
          ctx.globalAlpha = 0.75 * k;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 6, p.size, p.size / 3);
          ctx.restore();
          break;
        }
        case 'debris': {
          ctx.save();
          ctx.globalAlpha = k;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
          ctx.restore();
          break;
        }
        case 'shell': {
          ctx.save();
          ctx.globalAlpha = clamp(k * 2, 0, 1);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-3, -1.3, 6, 2.6);
          ctx.fillStyle = '#f2dc9a';
          ctx.fillRect(-3, -1.3, 6, 0.9);
          ctx.restore();
          break;
        }
        case 'ring': {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = k * 0.8;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 2 + 5 * k;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1.4 - k), 0, TAU);
          ctx.stroke();
          ctx.restore();
          break;
        }
        case 'ghost': {
          // The suit's echo: a stretched oval along the dash line, fading
          // out behind him. No shadow, no face — just where he was.
          ctx.save();
          ctx.globalAlpha = k * 0.55;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * 1.25, p.size * 0.8, 0, 0, TAU);
          ctx.fill();
          ctx.restore();
          break;
        }
      }
    }

    for (const t of this.texts) {
      const k = clamp(t.life / t.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = k;
      ctx.font = `700 ${t.size}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(8,8,12,0.85)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
      ctx.restore();
    }
  }
}