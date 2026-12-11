import type { EnemyKind, Suit } from '../game/types.js';
import { clamp, lerp } from '../core/math.js';
import { shade } from './props.js';

/**
 * Every person on screen is drawn here, from above.
 *
 * The whole trick of a top-down suited man is *order*: the far arm goes behind
 * the torso, the torso is a tailored silhouette rather than an oval, the shirt
 * and tie are clipped inside it so they read as cloth and not as paint, the
 * near arm and the gun sit on top, and the head last, small and offset toward
 * whatever he is looking at. Arms are two segments with a bend, because a
 * straight line from shoulder to hand reads as a coat sleeve glued to a wall.
 *
 * Silhouette does the identifying. A brute is bare-shouldered and enormous, a
 * sniper wears a long coat, the Cleaner wears tails and a hat, a rusher has his
 * sleeves rolled. You should be able to pick each one out of a crowd with the
 * colour turned off.
 */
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
  /** The angle the killing shot travelled — the body folds along it. */
  fallDir?: number;
  rim?: string;
  scale?: number;
  shadow?: boolean;
  melee?: number;
  /** Who this is. Drives the silhouette, the hair and the props he carries. */
  kind?: EnemyKind | 'john';
  /** Reload pose, 0..1 — the gun tips, the free hand goes to the magazine. */
  reload?: number;
  /** A suppressor is fitted: longer barrel, and no muzzle flare. */
  suppressed?: boolean;
  /** 0..1 — mid pistol whip; the gun arm swings across. */
  whip?: number;
  /** 0..1 — crouched: a lower stance and a compressed frame. */
  crouch?: number;
  /** Carrying the katana: it rides his back, sheathed. */
  katana?: boolean;
}

/** What the silhouette is, once you know who is wearing it. */
interface Build {
  /** Shoulder half-width and torso depth, in units of r. */
  shoulder: number;
  depth: number;
  /** 0..1 — how much a long coat flares out behind him. */
  coat: number;
  head: number;
  hair: 'wick' | 'crop' | 'bald' | 'slick';
  /** A band across the eyes — Kane, who does not need them. */
  blindfold?: boolean;
  /** Wire-rim spectacles — the manager's. */
  glasses?: boolean;
  beard: boolean;
  /** Sleeves end at the elbow and the forearm is bare. */
  rolled: boolean;
  earpiece: boolean;
  hat: 'fedora' | 'cap' | 'hood' | 'none';
  bandolier: boolean;
  plate: boolean;
  /** How much the coat flares as a skirt from the waist down — a sash. */
  coatTail?: number;
}

const BUILDS: Record<string, Build> = {
  john: {
    shoulder: 1.2, depth: 0.88, coat: 0, head: 0.44,
    hair: 'wick', beard: true, rolled: false, earpiece: false,
    hat: 'none', bandolier: false, plate: false,
  },
  rusher: {
    shoulder: 1.12, depth: 0.8, coat: 0, head: 0.42,
    hair: 'crop', beard: false, rolled: true, earpiece: false,
    hat: 'none', bandolier: false, plate: false,
  },
  flanker: {
    shoulder: 1.18, depth: 0.86, coat: 0.1, head: 0.43,
    hair: 'slick', beard: false, rolled: false, earpiece: true,
    hat: 'none', bandolier: false, plate: false,
  },
  gunner: {
    shoulder: 1.22, depth: 0.9, coat: 0.12, head: 0.44,
    hair: 'crop', beard: true, rolled: false, earpiece: false,
    hat: 'none', bandolier: false, plate: false,
  },
  shotgunner: {
    shoulder: 1.34, depth: 1.0, coat: 0.34, head: 0.46,
    hair: 'bald', beard: true, rolled: false, earpiece: false,
    hat: 'none', bandolier: true, plate: false,
  },
  shield: {
    shoulder: 1.4, depth: 1.02, coat: 0.06, head: 0.44,
    hair: 'crop', beard: false, rolled: false, earpiece: false,
    hat: 'none', bandolier: false, plate: true,
  },
  sniper: {
    shoulder: 1.1, depth: 0.84, coat: 0.52, head: 0.42,
    hair: 'slick', beard: false, rolled: false, earpiece: true,
    hat: 'none', bandolier: false, plate: false,
  },
  brute: {
    shoulder: 1.62, depth: 1.12, coat: 0, head: 0.48,
    hair: 'bald', beard: true, rolled: true, earpiece: false,
    hat: 'none', bandolier: true, plate: false,
  },
  sentinel: {
    shoulder: 1.52, depth: 1.08, coat: 0.08, head: 0.46,
    hair: 'crop', beard: false, rolled: false, earpiece: false,
    hat: 'none', bandolier: true, plate: true,
  },
  wraith: {
    shoulder: 0.98, depth: 0.72, coat: 0.62, head: 0.42,
    hair: 'bald', beard: false, rolled: true, earpiece: false,
    hat: 'hood', bandolier: false, plate: false,
  },
  boss: {
    shoulder: 1.3, depth: 0.96, coat: 0.72, head: 0.45,
    hair: 'slick', beard: true, rolled: false, earpiece: false,
    hat: 'fedora', bandolier: false, plate: false,
  },
  kane: {
    shoulder: 1.26, depth: 0.92, coat: 0.34, head: 0.44,
    hair: 'crop', beard: true, rolled: false, earpiece: false,
    hat: 'none', bandolier: false, plate: false, blindfold: true,
  },
  winston: {
    shoulder: 1.4, depth: 1.02, coat: 0.5, head: 0.45,
    hair: 'slick', beard: false, rolled: false, earpiece: false,
    hat: 'none', bandolier: false, plate: false, glasses: true, coatTail: 0,
  },
  ronin: {
    shoulder: 1.28, depth: 0.94, coat: 0.1, head: 0.44,
    hair: 'crop', beard: false, rolled: false, earpiece: false,
    hat: 'none', bandolier: true, plate: false, coatTail: 0.9,
  },
};

const buildFor = (kind?: HumanoidOpts['kind']): Build => BUILDS[kind ?? 'john'] ?? BUILDS.john;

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
  ctx.ellipse(x + r * 0.3, y + r * 0.46, r * 1.02, r * 0.58, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * A tailored torso seen from above: narrow at the spine, broad across the
 * shoulders, rounded at the chest. Everything drawn on top of it gets clipped
 * to this path, which is what stops the shirt from looking painted on.
 */
function torsoPath(ctx: CanvasRenderingContext2D, d: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(-d * 0.92, 0);
  ctx.bezierCurveTo(-d * 1.02, -s * 0.66, -d * 0.42, -s * 0.99, d * 0.12, -s * 1.0);
  ctx.bezierCurveTo(d * 0.58, -s * 1.02, d * 0.88, -s * 0.6, d * 0.97, -s * 0.2);
  ctx.bezierCurveTo(d * 1.03, -s * 0.07, d * 1.03, s * 0.07, d * 0.97, s * 0.2);
  ctx.bezierCurveTo(d * 0.88, s * 0.6, d * 0.58, s * 1.02, d * 0.12, s * 1.0);
  ctx.bezierCurveTo(-d * 0.42, s * 0.99, -d * 1.02, s * 0.66, -d * 0.92, 0);
  ctx.closePath();
}

/**
 * One arm: shoulder, elbow, hand. The elbow is pushed out perpendicular to the
 * line between the two ends, and how far out depends on how straight the arm
 * already is — a reaching arm is nearly straight, a cocked one has a real bend.
 */
function drawArm(
  ctx: CanvasRenderingContext2D,
  sx: number, sy: number, hx: number, hy: number,
  width: number, sleeve: string, skin: string, rolled: boolean, bend: number,
) {
  const mx = (sx + hx) / 2;
  const my = (sy + hy) / 2;
  const dx = hx - sx;
  const dy = hy - sy;
  const len = Math.hypot(dx, dy) || 1;
  // Perpendicular, always outward from the body centre.
  const px = -dy / len;
  const py = dx / len;
  const out = px * sx + py * sy < 0 ? -1 : 1;
  const ex = mx + px * out * bend;
  const ey = my + py * out * bend;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = sleeve;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.lineTo(hx, hy);
  ctx.stroke();

  if (rolled) {
    // Bare forearm past the elbow, and a rolled cuff where the sleeve ends.
    ctx.strokeStyle = skin;
    ctx.lineWidth = width * 0.78;
    ctx.beginPath();
    ctx.moveTo(lerp(ex, hx, 0.18), lerp(ey, hy, 0.18));
    ctx.lineTo(hx, hy);
    ctx.stroke();
    ctx.strokeStyle = shade(sleeve, 26);
    ctx.lineWidth = width * 1.02;
    ctx.beginPath();
    ctx.moveTo(lerp(ex, hx, 0.1), lerp(ey, hy, 0.1));
    ctx.lineTo(lerp(ex, hx, 0.24), lerp(ey, hy, 0.24));
    ctx.stroke();
  }
  return { ex, ey };
}

/** A white sliver at the wrist. Small, and it does more than anything else. */
function cuff(ctx: CanvasRenderingContext2D, x: number, y: number, a: number, w: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.fillStyle = '#f4f5f8';
  rrect(ctx, -w * 0.3, -w * 0.62, w * 0.6, w * 1.24, w * 0.2);
  ctx.fill();
  ctx.restore();
}

/**
 * The gun, held two-handed. Drawn in aim space with the grip at the origin, so
 * the hands can be placed against it rather than the other way round.
 */
function drawGun(
  ctx: CanvasRenderingContext2D, o: HumanoidOpts, r: number, grip: number,
) {
  const sup = o.suppressed ? 1 : 0;
  const dark = '#23262d';
  const steel = '#3a3f4a';
  ctx.save();
  ctx.translate(grip, 0);

  if (o.gun === 'shotgun') {
    ctx.fillStyle = '#5b3a22';
    rrect(ctx, -r * 0.85, -r * 0.2, r * 0.85, r * 0.4, r * 0.14);
    ctx.fill();
    ctx.fillStyle = dark;
    rrect(ctx, -r * 0.1, -r * 0.17, r * 1.75, r * 0.34, r * 0.1);
    ctx.fill();
    // pump
    ctx.fillStyle = '#4a3020';
    rrect(ctx, r * 0.55, -r * 0.24, r * 0.5, r * 0.48, r * 0.12);
    ctx.fill();
    if (sup) {
      ctx.fillStyle = steel;
      rrect(ctx, r * 1.5, -r * 0.24, r * 0.6, r * 0.48, r * 0.16);
      ctx.fill();
    }
  } else if (o.gun === 'rifle') {
    ctx.fillStyle = '#33281e';
    rrect(ctx, -r * 0.95, -r * 0.18, r * 0.95, r * 0.38, r * 0.12);
    ctx.fill();
    ctx.fillStyle = dark;
    rrect(ctx, -r * 0.2, -r * 0.15, r * 2.15, r * 0.3, r * 0.08);
    ctx.fill();
    // scope
    ctx.fillStyle = steel;
    rrect(ctx, r * 0.25, -r * 0.34, r * 0.8, r * 0.26, r * 0.1);
    ctx.fill();
    ctx.fillStyle = 'rgba(160,210,240,0.85)';
    blob(ctx, r * 1.0, -r * 0.21, r * 0.1, r * 0.1, 0);
    if (sup) {
      ctx.fillStyle = steel;
      rrect(ctx, r * 1.75, -r * 0.2, r * 0.5, r * 0.4, r * 0.14);
      ctx.fill();
    }
  } else if (o.gun === 'smg') {
    ctx.fillStyle = dark;
    rrect(ctx, -r * 0.25, -r * 0.17, r * 1.45, r * 0.34, r * 0.09);
    ctx.fill();
    // magazine hangs below the receiver
    ctx.fillStyle = steel;
    rrect(ctx, r * 0.05, r * 0.1, r * 0.3, r * 0.7, r * 0.08);
    ctx.fill();
    if (sup) {
      ctx.fillStyle = steel;
      rrect(ctx, r * 1.1, -r * 0.14, r * 0.55, r * 0.28, r * 0.12);
      ctx.fill();
    }
  } else {
    // pistol: slide, frame, grip angled back into the palm
    ctx.fillStyle = dark;
    rrect(ctx, -r * 0.18, -r * 0.15, r * 1.0, r * 0.3, r * 0.08);
    ctx.fill();
    ctx.fillStyle = steel;
    rrect(ctx, -r * 0.05, -r * 0.02, r * 0.3, r * 0.52, r * 0.08);
    ctx.fill();
    // slide serrations and a brass glint on the rail
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    for (let i = 0; i < 3; i++) ctx.fillRect(r * 0.5 + i * r * 0.09, -r * 0.13, r * 0.04, r * 0.26);
    ctx.fillStyle = 'rgba(232,181,74,0.8)';
    ctx.fillRect(r * 0.62, -r * 0.11, r * 0.22, r * 0.07);
    if (sup) {
      ctx.fillStyle = steel;
      rrect(ctx, r * 0.8, -r * 0.17, r * 0.72, r * 0.34, r * 0.14);
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * A suited man seen from a tilted top-down camera.
 *
 * Order matters: far arm, torso, cloth, near arm and gun, head, hat. Blood is
 * the health bar and it does three things — it stains, it loosens the tie, and
 * past two thirds it tears the shoulder seam.
 */
export function drawHumanoid(ctx: CanvasRenderingContext2D, o: HumanoidOpts) {
  const s = o.scale ?? 1;
  const r = o.r * s;
  const dead = o.dead ?? 0;
  const b = buildFor(o.kind);
  const blood = clamp(o.blood, 0, 1);
  const reload = clamp(o.reload ?? 0, 0, 1);
  const whip = clamp(o.whip ?? 0, 0, 1);
  const cr = clamp(o.crouch ?? 0, 0, 1);
  const hat = o.suit.hat === 'fedora' || o.suit.hat === 'cap' || o.suit.hat === 'hood' ? o.suit.hat : b.hat;

  if (o.shadow !== false && dead < 0.6) drawShadow(ctx, o.x, o.y, r * (1 + b.coat * 0.2) * (1 + cr * 0.1), 0.36 * (1 - dead));

  ctx.save();
  ctx.translate(o.x, o.y);
  // Crouched: squashed low and wide, a little lower to the ground.
  if (cr > 0) ctx.scale(1 + cr * 0.1, 1 - cr * 0.18);
  if (dead > 0) {
    // He does not spin. He folds over along the line the bullet travelled:
    // shot from the front he lands on his back, shot from behind he lands on
    // his face, shot from the side he lands sideways. Then he stays.
    const e = dead * dead * (3 - 2 * dead); // smoothstep
    ctx.globalAlpha = 1 - e * 0.12;
    ctx.rotate(e * (o.fallDir ?? o.face));
    ctx.scale(1 + e * 0.24, 1 - e * 0.3);
  }

  const bob = o.moving ? Math.sin(o.walkPhase) * 1.5 * s : Math.sin(o.walkPhase * 0.4) * 0.35 * s;
  const kick = -o.firing * 3.6 * s;
  const depth = r * b.depth;
  const shoulder = r * b.shoulder;

  // ---------------------------------------------------------------------------
  // a long coat, flared out behind him, before anything else is drawn
  // ---------------------------------------------------------------------------
  if (b.coat > 0.02) {
    ctx.save();
    ctx.rotate(o.face);
    const flare = b.coat * (0.55 + (o.moving ? 0.45 : 0));
    ctx.fillStyle = shade(o.suit.jacket, -8);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-depth * 0.2, side * shoulder * 0.5);
      ctx.quadraticCurveTo(
        -depth * (1.1 + flare * 0.9), side * shoulder * (0.7 + flare * 0.5),
        -depth * (1.25 + flare * 1.1), side * shoulder * 0.16,
      );
      ctx.quadraticCurveTo(-depth * 0.9, side * shoulder * 0.1, -depth * 0.2, side * shoulder * 0.1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // where the hands are, in aim space — worked out once, then used by both arms
  // ---------------------------------------------------------------------------
  ctx.save();
  ctx.translate(kick, 0);
  ctx.rotate(o.aim);

  const reach = r * (o.melee ? 1.5 : 1.02);
  const gripX = reach * (0.86 + o.firing * 0.2);
  const supportX = gripX + r * (o.gun === 'pistol' ? 0.34 : 0.62);
  const supportY = r * (o.gun === 'pistol' ? 0.3 : 0.16);

  if (reload > 0) {
    // The gun tips down and away; the support hand drops to the magazine.
    ctx.rotate(reload * 0.5);
  }
  if (whip > 0) {
    ctx.rotate(-whip * 1.15);
  }

  const sleeve = b.rolled ? shade(o.suit.jacket, 14) : o.suit.jacket;
  const armW = r * (b.plate ? 0.5 : b.shoulder > 1.4 ? 0.52 : 0.4);

  // --- the far arm, behind the torso -----------------------------------------
  const farHandX = o.gun === 'none' || o.melee ? gripX * 0.8 : supportX;
  const farHandY = o.gun === 'none' || o.melee ? -r * 0.5 : supportY;
  ctx.save();
  drawArm(
    ctx,
    r * 0.06, -shoulder * 0.78,
    farHandX, farHandY,
    armW, shade(sleeve, -10), shade(o.suit.skin, -14), b.rolled,
    r * (0.34 - o.firing * 0.12),
  );
  ctx.fillStyle = shade(o.suit.skin, -14);
  blob(ctx, farHandX, farHandY, r * 0.21, r * 0.19, 0);
  ctx.restore();

  // --- torso -----------------------------------------------------------------
  ctx.save();
  ctx.translate(0, bob);
  ctx.rotate(o.face);

  // the jacket itself
  torsoPath(ctx, depth, shoulder);
  ctx.fillStyle = o.suit.jacket;
  ctx.fill();

  // a gradient so the back of him is darker than the chest
  ctx.save();
  torsoPath(ctx, depth, shoulder);
  ctx.clip();
  const lg = ctx.createLinearGradient(-depth, 0, depth, 0);
  lg.addColorStop(0, 'rgba(0,0,0,0.42)');
  lg.addColorStop(0.55, 'rgba(0,0,0,0.06)');
  lg.addColorStop(1, 'rgba(255,255,255,0.05)');
  ctx.fillStyle = lg;
  ctx.fillRect(-depth * 1.2, -shoulder * 1.2, depth * 2.4, shoulder * 2.4);

  // shoulder seams — the tailor's line, and the thing that says "suit"
  ctx.strokeStyle = 'rgba(0,0,0,0.34)';
  ctx.lineWidth = 1.3 * s;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(depth * 0.1, side * shoulder * 0.94);
    ctx.quadraticCurveTo(-depth * 0.1, side * shoulder * 0.6, -depth * 0.62, side * shoulder * 0.5);
    ctx.stroke();
  }

  // --- cloth: shirt, collar, tie, lapels, all clipped to the jacket ----------
  // shirt front
  ctx.fillStyle = o.suit.shirt;
  ctx.beginPath();
  ctx.moveTo(depth * 0.02, -shoulder * 0.24);
  ctx.lineTo(depth * 0.99, -shoulder * 0.11);
  ctx.lineTo(depth * 0.99, shoulder * 0.11);
  ctx.lineTo(depth * 0.02, shoulder * 0.24);
  ctx.closePath();
  ctx.fill();

  // collar wings
  ctx.fillStyle = shade(o.suit.shirt, -10);
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(depth * 0.12, side * shoulder * 0.1);
    ctx.lineTo(depth * 0.46, side * shoulder * 0.42);
    ctx.lineTo(depth * 0.6, side * shoulder * 0.12);
    ctx.closePath();
    ctx.fill();
  }

  // the tie. It loosens as he bleeds: the knot slides back down the placket and
  // the whole thing drifts off centre.
  const loosen = blood * 0.9;
  const knotX = lerp(depth * 0.24, depth * 0.06, loosen);
  const drift = loosen * shoulder * 0.22;
  ctx.fillStyle = o.suit.tie;
  ctx.beginPath();
  ctx.moveTo(knotX, -shoulder * 0.13 + drift * 0.3);
  ctx.quadraticCurveTo(
    depth * 0.7, -shoulder * 0.1 + drift * 0.7,
    depth * 1.02, -shoulder * 0.05 + drift,
  );
  ctx.lineTo(depth * 1.02, shoulder * 0.05 + drift);
  ctx.quadraticCurveTo(
    depth * 0.7, shoulder * 0.1 + drift * 0.7,
    knotX, shoulder * 0.13 + drift * 0.3,
  );
  ctx.closePath();
  ctx.fill();
  // knot
  ctx.fillStyle = shade(o.suit.tie, -18);
  blob(ctx, knotX, drift * 0.3, depth * 0.15, shoulder * 0.16, 0);

  // lapels over the shirt, leaving the tie visible between them
  ctx.fillStyle = o.suit.jacket;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-depth * 0.3, side * shoulder * 0.86);
    ctx.lineTo(depth * 0.66, side * shoulder * 0.16);
    ctx.lineTo(depth * 0.74, side * shoulder * 0.72);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 1 * s;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-depth * 0.3, side * shoulder * 0.86);
    ctx.lineTo(depth * 0.7, side * shoulder * 0.18);
    ctx.stroke();
  }

  // pocket square, on the chest side
  if (b.coat >= 0.1 || o.kind === 'john' || o.kind === 'boss') {
    ctx.fillStyle = o.suit.shirt;
    ctx.beginPath();
    ctx.moveTo(depth * 0.42, -shoulder * 0.62);
    ctx.lineTo(depth * 0.62, -shoulder * 0.66);
    ctx.lineTo(depth * 0.6, -shoulder * 0.44);
    ctx.closePath();
    ctx.fill();
  }

  // bandolier across the chest for the men who carry more than one magazine
  if (b.bandolier) {
    ctx.strokeStyle = '#4a3a26';
    ctx.lineWidth = r * 0.24;
    ctx.beginPath();
    ctx.moveTo(-depth * 0.5, shoulder * 0.9);
    ctx.lineTo(depth * 0.55, -shoulder * 0.8);
    ctx.stroke();
    ctx.fillStyle = '#8a7248';
    for (let i = 0; i < 4; i++) {
      const t = 0.15 + i * 0.22;
      blob(
        ctx,
        lerp(-depth * 0.5, depth * 0.55, t),
        lerp(shoulder * 0.9, -shoulder * 0.8, t),
        r * 0.1, r * 0.07, 0.5,
      );
    }
  }

  // blood: stains first, then the torn seam
  if (blood > 0.02) {
    ctx.save();
    ctx.globalAlpha = blood * 0.8;
    ctx.fillStyle = '#5e0e15';
    blob(ctx, depth * 0.24, -shoulder * 0.5, r * 0.52 * blood, r * 0.34 * blood, 0.4);
    blob(ctx, -depth * 0.42, shoulder * 0.44, r * 0.62 * blood, r * 0.42 * blood, -0.3);
    blob(ctx, depth * 0.72, shoulder * 0.24, r * 0.36 * blood, r * 0.3 * blood, 0.8);
    ctx.globalAlpha = blood * 0.5;
    ctx.fillStyle = '#7d1620';
    blob(ctx, depth * 0.1, shoulder * 0.1, r * 0.3 * blood, r * 0.5 * blood, 0);
    ctx.restore();
    if (blood > 0.66) {
      // the shoulder seam gives out
      ctx.save();
      ctx.strokeStyle = 'rgba(20,6,10,0.8)';
      ctx.lineWidth = 1.8 * s;
      ctx.beginPath();
      ctx.moveTo(depth * 0.1, -shoulder * 0.95);
      ctx.lineTo(-depth * 0.12, -shoulder * 0.5);
      ctx.lineTo(depth * 0.02, -shoulder * 0.24);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore(); // clip

  // outline, drawn after the clip so the silhouette stays crisp
  torsoPath(ctx, depth, shoulder);
  ctx.strokeStyle = 'rgba(6,7,11,0.72)';
  ctx.lineWidth = 1.8 * s;
  ctx.stroke();

  // holster on the strong side
  if (o.kind === 'john' || o.kind === 'gunner' || o.kind === 'flanker') {
    ctx.save();
    ctx.fillStyle = '#241a14';
    rrect(ctx, -depth * 0.1, shoulder * 0.86, depth * 0.5, shoulder * 0.3, 2 * s);
    ctx.fill();
    ctx.fillStyle = '#3a2a1e';
    ctx.fillRect(-depth * 0.06, shoulder * 0.9, depth * 0.42, shoulder * 0.08);
    ctx.restore();
  }

  // rim light along the light side (top-left in world space)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = o.rim ?? '#ffe9c0';
  ctx.lineWidth = 2.2 * s;
  ctx.beginPath();
  ctx.ellipse(0, 0, depth, shoulder, 0, Math.PI * 0.86, Math.PI * 1.94);
  ctx.stroke();
  ctx.restore();

  ctx.restore(); // body rotation + bob

  // ---------------------------------------------------------------------------
  // near arm, gun, cuffs — on top of the torso, rotated to the aim
  // ---------------------------------------------------------------------------
  ctx.save();
  const nearHandX = gripX;
  const nearHandY = -r * (o.gun === 'none' || o.melee ? 0.4 : 0.06);
  drawArm(
    ctx,
    r * 0.06, shoulder * 0.78,
    nearHandX, nearHandY,
    armW, sleeve, o.suit.skin, b.rolled,
    r * (0.4 - o.firing * 0.16),
  );
  cuff(ctx, lerp(nearHandX, r * 0.06, 0.16), lerp(nearHandY, shoulder * 0.78, 0.16),
    Math.atan2(nearHandY - shoulder * 0.78, nearHandX - r * 0.06), r * 0.2);

  if (o.gun !== 'none' && !o.melee) {
    drawGun(ctx, o, r, gripX);
    // hands over the gun, so the grip reads as held
    ctx.fillStyle = o.suit.skin;
    blob(ctx, nearHandX, nearHandY, r * 0.23, r * 0.21, 0);
    if (o.gun !== 'pistol') {
      blob(ctx, supportX, supportY, r * 0.22, r * 0.2, 0);
      cuff(ctx, lerp(supportX, r * 0.06, 0.2), lerp(supportY, -shoulder * 0.78, 0.2),
        Math.atan2(-shoulder * 0.78 - supportY, r * 0.06 - supportX), r * 0.19);
    }
  } else if (o.melee) {
    // the pistol whip: a fist, and the arm swung across
    ctx.fillStyle = o.suit.skin;
    blob(ctx, nearHandX, nearHandY, r * 0.28, r * 0.26, 0);
    ctx.fillStyle = 'rgba(255,240,200,0.5)';
    blob(ctx, nearHandX + r * 0.2, nearHandY, r * 0.12, r * 0.1, 0);
  } else if (o.kind === 'rusher') {
    // a knife, held low
    ctx.save();
    ctx.translate(nearHandX, nearHandY);
    ctx.rotate(-0.5);
    ctx.fillStyle = '#1b1d23';
    rrect(ctx, -r * 0.1, -r * 0.08, r * 0.42, r * 0.16, r * 0.06);
    ctx.fill();
    ctx.fillStyle = '#c8ccd6';
    ctx.beginPath();
    ctx.moveTo(r * 0.3, -r * 0.1);
    ctx.lineTo(r * 0.95, 0);
    ctx.lineTo(r * 0.3, r * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = o.suit.skin;
    blob(ctx, nearHandX, nearHandY, r * 0.22, r * 0.2, 0);
  }
  ctx.restore(); // aim rotation
  ctx.restore(); // the aim frame itself — the head and hat are drawn in body space

  // ---------------------------------------------------------------------------
  // head — last, small, and set toward whatever he is looking at.
  //
  // Seen from above the face is a crescent, not a disc: hair covers the crown
  // and the back, the face is a narrow strip of skin at the front edge, and a
  // beard is the outer rim of that strip. Carving the face out of a full head
  // of hair gets that right; arcs and pie slices do not.
  // ---------------------------------------------------------------------------
  const hy = bob - r * 0.04;
  // Big heads. It is a top-down game — the head is the part you read.
  const hr = r * b.head * 1.34;
  ctx.save();
  ctx.translate(-Math.cos(o.face) * r * 0.16, -Math.sin(o.face) * r * 0.16 + hy);

  // the neck, and the shadow the jaw throws across the collar
  ctx.fillStyle = 'rgba(8,9,13,0.5)';
  blob(ctx, 0, 0, hr * 1.08, hr * 1.04, 0);

  ctx.save();
  ctx.rotate(o.face); // +x is now the way he is looking

  // ears first, so the hair covers their roots
  ctx.fillStyle = shade(o.suit.skin, -12);
  for (const side of [-1, 1]) {
    blob(ctx, -hr * 0.06, side * hr * 0.94, hr * 0.2, hr * 0.14, side * 0.3);
  }

  // the skull
  const skull = () => {
    ctx.beginPath();
    ctx.ellipse(0, 0, hr, hr * 0.94, 0, 0, Math.PI * 2);
  };
  skull();
  ctx.fillStyle = o.suit.skin;
  ctx.fill();

  ctx.save();
  skull();
  ctx.clip();

  if (b.hair !== 'bald') {
    // hair over the whole crown, then the face carved back out of it
    ctx.fillStyle = o.suit.hair;
    ctx.fillRect(-hr * 1.1, -hr * 1.1, hr * 2.2, hr * 2.2);
    const open = b.hair === 'slick' ? 0.86 : b.hair === 'wick' ? 1 : 0.94;
    ctx.fillStyle = o.suit.skin;
    ctx.beginPath();
    ctx.ellipse(hr * 0.5 * open, 0, hr * 0.6 * open, hr * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    // the hairline, so the two do not meet in a straight line
    ctx.fillStyle = o.suit.hair;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(hr * 0.62 * open, side * hr * 0.5);
      ctx.quadraticCurveTo(hr * 0.86, side * hr * 0.26, hr * 0.98, 0);
      ctx.quadraticCurveTo(hr * 0.8, side * hr * 0.1, hr * 0.62 * open, side * hr * 0.28);
      ctx.closePath();
      ctx.fill();
    }
    // a parting, and a highlight across the crown
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath();
    ctx.moveTo(-hr * 0.72, -hr * 0.22);
    ctx.quadraticCurveTo(-hr * 0.1, -hr * 0.4, hr * 0.42, -hr * 0.3);
    ctx.stroke();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#fff';
    blob(ctx, -hr * 0.24, -hr * 0.36, hr * 0.46, hr * 0.2, -0.5);
    ctx.restore();
  } else {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = '#fff';
    blob(ctx, -hr * 0.22, -hr * 0.26, hr * 0.5, hr * 0.34, -0.5);
    ctx.restore();
  }

  // a beard is the rim of the face: jaw, chin and sideburns, hugging the front
  if (b.beard) {
    ctx.save();
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = shade(o.suit.hair, 8);
    ctx.beginPath();
    ctx.arc(0, 0, hr * 1.04, -1.24, 1.24);
    ctx.ellipse(-hr * 0.42, 0, hr * 0.74, hr * 0.66, 0, 1.24, -1.24, true);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // the nose, barely — a shadow at the very front edge
  ctx.fillStyle = 'rgba(120,74,52,0.4)';
  blob(ctx, hr * 0.9, 0, hr * 0.16, hr * 0.12, 0);

  // A blindfold is a band across the front of the head.
  if (b.blindfold) {
    ctx.fillStyle = '#191a22';
    ctx.fillRect(hr * 0.14, -hr * 1.02, hr * 0.66, hr * 2.04);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(hr * 0.14, -hr * 1.02, hr * 0.66, hr * 0.3);
  }

  // Spectacles: two lenses on the face strip, arms back to the ears.
  if (b.glasses) {
    ctx.strokeStyle = '#c9a24a';
    ctx.lineWidth = hr * 0.09;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(hr * 0.56, side * hr * 0.4, hr * 0.27, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(190,214,235,0.28)';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(hr * 0.56 + side * 0 + hr * 0.27 * 0.2, side * hr * 0.5);
      ctx.lineTo(-hr * 0.1, side * hr * 0.9);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(hr * 0.56, -hr * 0.14);
    ctx.lineTo(hr * 0.56, hr * 0.14);
    ctx.stroke();
  }

  ctx.restore(); // skull clip

  // The blindfold knot and its tails, trailing off the back of the skull —
  // outside the clip, so they can hang past the hairline.
  if (b.blindfold) {
    ctx.fillStyle = '#191a22';
    blob(ctx, -hr * 0.94, 0, hr * 0.2, hr * 0.16, 0);
    ctx.strokeStyle = '#191a22';
    ctx.lineWidth = hr * 0.14;
    ctx.beginPath();
    ctx.moveTo(-hr * 0.98, -hr * 0.06);
    ctx.quadraticCurveTo(-hr * 1.3, -hr * 0.3, -hr * 1.42, -hr * 0.52);
    ctx.moveTo(-hr * 0.98, hr * 0.06);
    ctx.quadraticCurveTo(-hr * 1.26, hr * 0.34, -hr * 1.34, hr * 0.6);
    ctx.stroke();
  }

  // outline
  skull();
  ctx.strokeStyle = 'rgba(8,9,13,0.5)';
  ctx.lineWidth = 1.2 * s;
  ctx.stroke();

  // an earpiece, on the ear
  if (b.earpiece) {
    ctx.fillStyle = '#15171d';
    blob(ctx, -hr * 0.02, -hr * 0.98, hr * 0.2, hr * 0.15, 0.4);
    ctx.fillStyle = 'rgba(232,181,74,0.85)';
    blob(ctx, -hr * 0.02, -hr * 0.98, hr * 0.07, hr * 0.05, 0.4);
  }

  ctx.restore(); // the face rotation
  ctx.restore(); // the head frame — the aim frame, so a hat rides the gaze

  // hat last of all: from above it is a disc, so it needs a brim edge and a
  // crown dent or it merges into the jacket. Fedoras are oval and the oval
  // follows the gaze — a perfect circle reads as a hat seen flat on a table.
  if (hat !== 'none') {
    const fed = hat === 'fedora';
    const hood = hat === 'hood';
    const tr = hr * (fed ? 1.42 : hood ? 1.5 : 1.28);
    const cw = fed ? tr * 1.24 : tr;
    const ch = fed ? tr * 0.94 : tr;
    // The hood sits low on the face: it shifts back so the brim overhangs.
    const hx = hood ? -tr * 0.34 : 0;
    ctx.save();
    ctx.rotate(o.face); // +x is the direction of the gaze

    // the brim, with a lighter rim so it never merges into the shoulders
    const brim = () => {
      ctx.beginPath();
      ctx.ellipse(hx, 0, cw, ch, 0, 0, Math.PI * 2);
    };
    brim();
    ctx.fillStyle = fed ? '#15171d' : hood ? '#1b1d26' : shade(o.suit.accent, -24);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.3 * s;
    ctx.stroke();

    // the crown: raised toward the front of the hat, with a lengthwise dent
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(hx - tr * 0.06, 0, cw * 0.66, ch * 0.66, 0, 0, Math.PI * 2);
    ctx.fillStyle = fed ? '#1d2028' : shade(o.suit.accent, -10);
    ctx.fill();
    ctx.clip();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 2.2 * s;
    ctx.beginPath();
    ctx.moveTo(-cw * 0.6, -ch * 0.05);
    ctx.quadraticCurveTo(0, ch * 0.16, cw * 0.6, -ch * 0.05);
    ctx.stroke();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = '#fff';
    blob(ctx, -tr * 0.2, -ch * 0.34, cw * 0.4, ch * 0.16, -0.1);
    ctx.restore();
    ctx.restore();

    // the band, sitting on the crown
    ctx.strokeStyle = fed ? 'rgba(232,181,74,0.45)' : 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.ellipse(hx - tr * 0.06, 0, cw * 0.7, ch * 0.7, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (hat === 'cap') {
      // the peak, jutting out past the brim at the front
      ctx.fillStyle = shade(o.suit.accent, -28);
      ctx.beginPath();
      ctx.moveTo(cw * 0.2, -ch * 0.62);
      ctx.quadraticCurveTo(cw * 1.16, -ch * 0.5, cw * 1.1, 0);
      ctx.quadraticCurveTo(cw * 1.16, ch * 0.5, cw * 0.2, ch * 0.62);
      ctx.closePath();
      ctx.fill();
      // the button on top
      ctx.fillStyle = shade(o.suit.accent, 10);
      blob(ctx, -tr * 0.06, 0, tr * 0.1, tr * 0.1, 0);
    } else if (hood) {
      // the shadowed face under the brim: two pale eyes, and nothing else
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(hx, 0, cw * 0.66, ch * 0.66, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = 'rgba(6,7,11,0.85)';
      ctx.beginPath();
      ctx.ellipse(cw * 0.34, 0, cw * 0.4, ch * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(210,220,240,0.8)';
      blob(ctx, cw * 0.42, -ch * 0.14, tr * 0.07, tr * 0.07, 0);
      blob(ctx, cw * 0.42, ch * 0.14, tr * 0.07, tr * 0.07, 0);
      ctx.restore();
    }
    ctx.restore();

  // The Wraith's veil: a soft ring of mist that follows him wherever he goes,
  // and one more ring every time he blinks.
  if (o.kind === 'wraith') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(150,164,200,0.22)';
    ctx.lineWidth = 2.4 * s;
    const vr = b.shoulder * 30 + 10;
    ctx.beginPath();
    ctx.ellipse(0, 0, vr, vr * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  }

  if (o.flash && o.flash > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = clamp(o.flash, 0, 1) * 0.8;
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
// ---------------------------------------------------------------------------
// the body he leaves behind
// ---------------------------------------------------------------------------

export interface CorpseOpts {
  x: number;
  y: number;
  /** World angle of the killing shot. He lies along it, head at the far end. */
  dir: number;
  r: number;
  suit: Suit;
  kind?: EnemyKind | 'john';
  scale?: number;
  /** He was carrying — the gun ends up in his flung hand. */
  gun?: boolean;
}

/**
 * A man at rest, seen from above: lying along the line the bullet travelled,
 * coat spread, one arm flung, the other across his chest, hat over his face.
 * Drawn once the fall animation has settled; the floor keeps him until the
 * room changes.
 */
export function drawCorpse(ctx: CanvasRenderingContext2D, o: CorpseOpts) {
  const s = o.scale ?? 1;
  const r = o.r * s;
  const b = buildFor(o.kind);
  const shoulder = r * b.shoulder;

  ctx.save();
  ctx.translate(o.x, o.y);

  // the shadow the whole body throws, elongated along him
  ctx.save();
  ctx.globalAlpha = 0.26;
  ctx.fillStyle = '#000';
  ctx.rotate(o.dir);
  ctx.beginPath();
  ctx.ellipse(-r * 0.1, r * 0.24, r * 2.15, r * 0.95, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.rotate(o.dir); // +x is where he fell — the head end

  const jacket = o.suit.jacket;

  // a long coat spreads out behind him, the way it does when he is standing
  if (b.coat > 0.02) {
    ctx.fillStyle = shade(jacket, -8);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.3, side * shoulder * 0.4);
      ctx.quadraticCurveTo(
        -r * 1.5, side * shoulder * (0.9 + b.coat * 0.5),
        -r * 1.9, side * shoulder * 0.2,
      );
      ctx.quadraticCurveTo(-r * 1.1, side * shoulder * 0.12, -r * 0.3, side * shoulder * 0.12);
      ctx.closePath();
      ctx.fill();
    }
  }

  // legs trailing behind, one straight, one knee bent up
  ctx.lineCap = 'round';
  ctx.strokeStyle = shade(jacket, -16);
  ctx.lineWidth = r * 0.34;
  ctx.beginPath();
  ctx.moveTo(-r * 0.45, -shoulder * 0.3);
  ctx.lineTo(-r * 1.6, -shoulder * 0.44);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-r * 0.45, shoulder * 0.3);
  ctx.quadraticCurveTo(-r * 1.05, shoulder * 0.52, -r * 1.3, shoulder * 0.82);
  ctx.stroke();
  ctx.fillStyle = '#17181d';
  blob(ctx, -r * 1.68, -shoulder * 0.46, r * 0.21, r * 0.13, -0.15);
  blob(ctx, -r * 1.36, shoulder * 0.88, r * 0.21, r * 0.13, 0.5);

  // the torso, on its back
  ctx.fillStyle = jacket;
  ctx.beginPath();
  ctx.ellipse(-r * 0.18, 0, r * 1.08, shoulder * 0.94, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(-r * 0.18, 0, r * 1.08, shoulder * 0.94, 0, 0, Math.PI * 2);
  ctx.clip();
  const lg = ctx.createLinearGradient(0, -shoulder, 0, shoulder);
  lg.addColorStop(0, 'rgba(255,255,255,0.07)');
  lg.addColorStop(0.55, 'rgba(0,0,0,0.05)');
  lg.addColorStop(1, 'rgba(0,0,0,0.4)');
  ctx.fillStyle = lg;
  ctx.fillRect(-r * 1.4, -shoulder * 1.2, r * 2.6, shoulder * 2.4);
  // the shirt front and lapels, chest up
  ctx.fillStyle = o.suit.shirt;
  ctx.beginPath();
  ctx.moveTo(r * 0.62, 0);
  ctx.lineTo(r * 0.05, -shoulder * 0.5);
  ctx.lineTo(r * 0.05, shoulder * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = shade(jacket, -22);
  ctx.lineWidth = r * 0.16;
  ctx.beginPath();
  ctx.moveTo(r * 0.66, -shoulder * 0.1);
  ctx.lineTo(r * 0.02, -shoulder * 0.62);
  ctx.moveTo(r * 0.66, shoulder * 0.1);
  ctx.lineTo(r * 0.02, shoulder * 0.62);
  ctx.stroke();
  // the tie, loosened and flung to one side
  ctx.fillStyle = o.suit.tie;
  ctx.beginPath();
  ctx.moveTo(r * 0.3, shoulder * 0.1);
  ctx.quadraticCurveTo(-r * 0.1, shoulder * 0.5, -r * 0.42, shoulder * 0.66);
  ctx.lineTo(-r * 0.3, shoulder * 0.86);
  ctx.quadraticCurveTo(r * 0.12, shoulder * 0.6, r * 0.44, shoulder * 0.24);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // arms: one flung wide, one folded across the chest
  ctx.strokeStyle = shade(jacket, -6);
  ctx.lineWidth = r * 0.3;
  ctx.beginPath();
  ctx.moveTo(r * 0.16, -shoulder * 0.72);
  ctx.quadraticCurveTo(r * 0.85, -shoulder * 1.42, r * 1.3, -shoulder * 1.18);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(r * 0.1, shoulder * 0.74);
  ctx.quadraticCurveTo(-r * 0.42, shoulder * 1.12, -r * 0.72, shoulder * 0.5);
  ctx.stroke();
  ctx.fillStyle = shade(o.suit.skin, -8);
  blob(ctx, r * 1.38, -shoulder * 1.14, r * 0.2, r * 0.17, 0.4);
  blob(ctx, -r * 0.78, shoulder * 0.44, r * 0.2, r * 0.17, -0.5);
  if (o.gun) {
    // his gun, still in the hand that was holding it
    ctx.save();
    ctx.translate(r * 1.44, -shoulder * 1.2);
    ctx.rotate(-0.7);
    ctx.fillStyle = '#20232a';
    rr2(ctx, -r * 0.1, -r * 0.08, r * 0.52, r * 0.18, r * 0.05);
    ctx.fill();
    rr2(ctx, -r * 0.08, 0, r * 0.16, r * 0.3, r * 0.04);
    ctx.fill();
    ctx.restore();
  }

  // the head, face up. Hair is the rim at the back of the skull; the face is
  // all skin; the beard is the jaw rim; the hat, if he wore one, fell over it.
  const hx = r * 1.06;
  const hr = r * b.head * 1.34;
  ctx.save();
  ctx.translate(hx, 0);
  if (b.hair !== 'bald') {
    ctx.fillStyle = o.suit.hair;
    ctx.beginPath();
    ctx.ellipse(0, 0, hr * 1.04, hr * 0.98, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = o.suit.skin;
  ctx.beginPath();
  ctx.ellipse(hr * 0.14, 0, hr * 0.9, hr * 0.86, 0, 0, Math.PI * 2);
  ctx.fill();
  if (b.beard) {
    ctx.strokeStyle = o.suit.hair === '#14131a' ? '#241f1c' : shade(o.suit.hair, -14);
    ctx.lineWidth = hr * 0.3;
    ctx.beginPath();
    ctx.ellipse(hr * 0.16, 0, hr * 0.78, hr * 0.74, 0, -1.15, 1.15);
    ctx.stroke();
  }
  // closed eyes and a nose — he is not getting up
  ctx.fillStyle = '#221a16';
  ctx.beginPath();
  ctx.arc(hr * 0.42, -hr * 0.3, hr * 0.09, 0, Math.PI * 2);
  ctx.arc(hr * 0.42, hr * 0.3, hr * 0.09, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shade(o.suit.skin, -12);
  blob(ctx, hr * 0.62, 0, hr * 0.14, hr * 0.1, 0);

  const hat = o.suit.hat === 'fedora' || o.suit.hat === 'cap' || o.suit.hat === 'hood' ? o.suit.hat : b.hat;
  if (hat !== 'none') {
    // the hat fell over his face, so it sits crooked and off-centre
    ctx.save();
    ctx.translate(-hr * 0.18, hr * 0.22);
    ctx.rotate(0.5);
    const fed = hat === 'fedora';
    const tr = hr * (fed ? 1.34 : hat === 'hood' ? 1.4 : 1.22);
    ctx.fillStyle = fed ? '#191a20' : hat === 'hood' ? '#1b1d26' : shade(o.suit.jacket, -18);
    ctx.beginPath();
    ctx.ellipse(0, 0, tr * (fed ? 1.18 : hat === 'hood' ? 1.06 : 1), tr * (fed ? 0.9 : hat === 'hood' ? 0.72 : 1), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = fed ? '#23242c' : hat === 'hood' ? '#242733' : shade(o.suit.jacket, -8);
    ctx.beginPath();
    ctx.ellipse(0, 0, tr * 0.62, tr * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    if (fed) {
      ctx.fillStyle = '#0d0e12';
      ctx.fillRect(-tr * 0.6, -tr * 0.1, tr * 1.2, tr * 0.2);
    }
    ctx.restore();
  }
  ctx.restore();

  ctx.restore();
}

/** A tiny local rounded-rect so the corpse gun does not need an import. */
function rr2(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
