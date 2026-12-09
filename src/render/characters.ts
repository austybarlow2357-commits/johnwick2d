import type { Suit } from '../game/types.js';
import { clamp } from '../core/math.js';
import { shade } from './props.js';

export interface HumanoidOpts {
  x: number;
  y: number;
  aim: number;
  face: number;
  r: number;
  suit: Suit;
  /** 0..1 — how soaked the suit is. This is the health bar. */
  blood: number;
  gun: 'pistol' | 'shotgun' | 'rifle' | 'smg' | 'none';
  /** 0..1 recoil / firing pose. */
  firing: number;
  walkPhase: number;
  moving: boolean;
  flash?: number;
  dead?: number;
  rim?: string;
  scale?: number;
  shadow?: boolean;
  melee?: number;
}

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot: number) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fill();
}

function rrect(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function drawShadow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, a = 0.34) {
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(x + r * 0.28, y + r * 0.42, r * 0.95, r * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * A suited man seen from a tilted top-down camera: shoulders across the aim
 * axis, shirt + tie down the chest, arms and gun rotated to the aim angle,
 * head on top. Blood accumulates on the jacket as he takes damage.
 */
export function drawHumanoid(ctx: CanvasRenderingContext2D, o: HumanoidOpts) {
  const s = o.scale ?? 1;
  const r = o.r * s;
  const dead = o.dead ?? 0;

  if (o.shadow !== false && dead < 0.6) drawShadow(ctx, o.x, o.y, r, 0.34 * (1 - dead));

  ctx.save();
  ctx.translate(o.x, o.y);
  if (dead > 0) {
    ctx.globalAlpha = 1 - dead * 0.85;
    ctx.rotate(dead * 1.4);
    ctx.scale(1 + dead * 0.25, 1 - dead * 0.35);
  }

  const bob = o.moving ? Math.sin(o.walkPhase) * 1.4 * s : 0;
  const kick = -o.firing * 3.4 * s;

  // --- body -----------------------------------------------------------------
  ctx.save();
  ctx.translate(0, bob);
  ctx.rotate(o.face);

  const shoulder = r * 1.2;
  const depth = r * 0.86;

  // --- torso: an oval whose long axis is across the shoulders ---------------
  ctx.fillStyle = o.suit.jacket;
  ctx.beginPath();
  ctx.ellipse(0, 0, depth, shoulder, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(8,8,12,0.7)';
  ctx.lineWidth = 1.7 * s;
  ctx.stroke();

  // shirt front, down the chest — sits in front of the head so the white and
  // the tie stay visible from directly above
  ctx.fillStyle = o.suit.shirt;
  ctx.beginPath();
  ctx.ellipse(depth * 0.5, 0, depth * 0.74, shoulder * 0.6, 0, 0, Math.PI * 2);
  ctx.fill();

  // collar wings
  ctx.fillStyle = o.suit.shirt;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(depth * 0.1, side * shoulder * 0.18);
    ctx.lineTo(depth * 0.62, side * shoulder * 0.66);
    ctx.lineTo(depth * 0.78, side * shoulder * 0.18);
    ctx.closePath();
    ctx.fill();
  }

  // tie, running out past the chest so it always reads
  ctx.fillStyle = o.suit.tie;
  ctx.beginPath();
  ctx.moveTo(depth * 0.2, -shoulder * 0.15);
  ctx.lineTo(depth * 1.16, -shoulder * 0.09);
  ctx.lineTo(depth * 1.16, shoulder * 0.09);
  ctx.lineTo(depth * 0.2, shoulder * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(depth * 0.34, 0, depth * 0.17, shoulder * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // lapels cut into the shirt
  ctx.fillStyle = o.suit.jacket;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-depth * 0.2, side * shoulder * 0.62);
    ctx.lineTo(depth * 0.7, side * shoulder * 0.2);
    ctx.lineTo(depth * 0.7, side * shoulder * 0.66);
    ctx.closePath();
    ctx.fill();
  }

  // blood soaks the suit
  if (o.blood > 0.02) {
    ctx.save();
    ctx.globalAlpha = clamp(o.blood, 0, 1) * 0.85;
    ctx.fillStyle = '#6d1018';
    blob(ctx, depth * 0.2, -shoulder * 0.5, r * 0.5 * o.blood, r * 0.34 * o.blood, 0.4);
    blob(ctx, -depth * 0.4, shoulder * 0.42, r * 0.6 * o.blood, r * 0.4 * o.blood, -0.3);
    blob(ctx, depth * 0.7, shoulder * 0.2, r * 0.34 * o.blood, r * 0.3 * o.blood, 0.8);
    ctx.restore();
  }

  // rim light along the light side (top-left in world space)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.26;
  ctx.strokeStyle = o.rim ?? '#ffe9c0';
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.ellipse(0, 0, depth, shoulder, 0, Math.PI * 0.85, Math.PI * 1.95);
  ctx.stroke();
  ctx.restore();

  ctx.restore(); // body rotation

  // --- arms + gun (rotate to aim) ------------------------------------------
  ctx.save();
  ctx.translate(kick, 0);
  ctx.rotate(o.aim);

  const armLen = r * 1.5;
  const handX = armLen * (o.melee ? 1.15 : 0.92);
  ctx.strokeStyle = o.suit.jacket;
  ctx.lineCap = 'round';
  ctx.lineWidth = r * 0.42;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(r * 0.1, side * r * 0.62);
    ctx.lineTo(handX, side * r * 0.2);
    ctx.stroke();
  }
  // hands
  ctx.fillStyle = o.suit.skin;
  blob(ctx, handX, -r * 0.18, r * 0.2, r * 0.2, 0);
  blob(ctx, handX, r * 0.18, r * 0.2, r * 0.2, 0);

  if (o.gun !== 'none' && !o.melee) {
    const gx = handX + r * 0.1;
    ctx.fillStyle = '#22242b';
    if (o.gun === 'shotgun') {
      ctx.fillRect(gx - r * 0.2, -r * 0.16, r * 1.5, r * 0.32);
      ctx.fillStyle = '#5b3a22';
      ctx.fillRect(gx - r * 0.75, -r * 0.2, r * 0.7, r * 0.4);
    } else if (o.gun === 'rifle') {
      ctx.fillRect(gx - r * 0.35, -r * 0.14, r * 1.85, r * 0.28);
      ctx.fillStyle = '#3a3d47';
      ctx.fillRect(gx - r * 0.5, -r * 0.05, r * 0.7, r * 0.24);
    } else if (o.gun === 'smg') {
      ctx.fillRect(gx - r * 0.2, -r * 0.15, r * 1.15, r * 0.3);
      ctx.fillRect(gx + r * 0.05, 0, r * 0.26, r * 0.55);
    } else {
      ctx.fillRect(gx - r * 0.12, -r * 0.14, r * 0.85, r * 0.28);
      ctx.fillRect(gx - r * 0.05, -r * 0.02, r * 0.24, r * 0.46);
    }
    // brass glint
    ctx.fillStyle = 'rgba(232,181,74,0.75)';
    ctx.fillRect(gx + r * 0.5, -r * 0.1, r * 0.3, r * 0.08);
  }
  ctx.restore();

  // --- head: smaller, and set back so the chest reads -----------------------
  const hy = bob - r * 0.06;
  ctx.save();
  ctx.translate(-Math.cos(o.face) * r * 0.2, -Math.sin(o.face) * r * 0.2 + hy);
  // neck / collar shadow
  ctx.fillStyle = 'rgba(10,10,14,0.5)';
  blob(ctx, 0, 0, r * 0.46, r * 0.46, 0);
  ctx.fillStyle = o.suit.skin;
  blob(ctx, 0, 0, r * 0.54, r * 0.54, 0);
  ctx.strokeStyle = 'rgba(8,8,12,0.6)';
  ctx.lineWidth = 1.4 * s;
  ctx.stroke();
  // hair: a wedge over the back of the skull only
  ctx.fillStyle = o.suit.hair;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, r * 0.58, o.face + Math.PI * 0.34, o.face + Math.PI * 1.66);
  ctx.closePath();
  ctx.fill();
  // beard / jaw shadow toward the aim
  ctx.save();
  ctx.rotate(o.face);
  ctx.globalAlpha = 0.4;
  ctx.fillStyle = o.suit.hair;
  blob(ctx, r * 0.34, 0, r * 0.2, r * 0.3, 0);
  ctx.restore();
  if (o.suit.hat === 'fedora' || o.suit.hat === 'cap') {
    // Seen from above a hat is a disc — give it a rim so it doesn't merge into
    // the jacket.
    ctx.fillStyle = o.suit.hat === 'fedora' ? '#1c1e26' : shade(o.suit.accent, -10);
    blob(ctx, 0, 0, r * 0.62, r * 0.62, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.3 * s;
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    blob(ctx, Math.cos(o.face) * r * 0.3, Math.sin(o.face) * r * 0.3, r * 0.3, r * 0.3, 0);
  }
  ctx.restore();

  if (o.flash && o.flash > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = clamp(o.flash, 0, 1) * 0.85;
    ctx.fillStyle = '#fff';
    blob(ctx, 0, bob, r * 0.95, r * 1.05, 0);
    ctx.restore();
  }

  ctx.restore();
}

/** Daisy. Corgi. Non-negotiable. */
export function drawCorgi(
  ctx: CanvasRenderingContext2D, x: number, y: number, face: number, t: number, moving: boolean,
) {
  drawShadow(ctx, x, y, 9, 0.3);
  ctx.save();
  ctx.translate(x, y);
  const bob = moving ? Math.sin(t * 22) * 1.6 : Math.sin(t * 2) * 0.4;
  ctx.translate(0, bob);
  ctx.rotate(face);

  // body
  ctx.fillStyle = '#e2a05a';
  rrect(ctx, -11, -6, 22, 12, 6);
  ctx.fill();
  // white belly/chest
  ctx.fillStyle = '#f6f1e6';
  rrect(ctx, -2, -4, 12, 8, 4);
  ctx.fill();
  // tail wag
  const wag = Math.sin(t * 18) * 0.7;
  ctx.strokeStyle = '#e2a05a';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-10, 0);
  ctx.lineTo(-16, Math.sin(wag) * 6);
  ctx.stroke();
  // head
  ctx.fillStyle = '#e2a05a';
  ctx.beginPath();
  ctx.arc(12, 0, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f6f1e6';
  ctx.beginPath();
  ctx.ellipse(16, 0, 4.5, 3.4, 0, 0, Math.PI * 2);
  ctx.fill();
  // ears
  ctx.fillStyle = '#c9863f';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(9, s * 5);
    ctx.lineTo(13, s * 10);
    ctx.lineTo(15, s * 4);
    ctx.closePath();
    ctx.fill();
  }
  // nose + eyes
  ctx.fillStyle = '#221a16';
  ctx.beginPath();
  ctx.arc(19.5, 0, 1.7, 0, Math.PI * 2);
  ctx.fill();
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(15, s * 3.4, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  // collar
  ctx.strokeStyle = '#8d1f24';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(6, 0, 6.4, -1.1, 1.1);
  ctx.stroke();
  ctx.restore();
}