/**
 * THE JOB — a 3D diorama of the Continental, seen from the street.
 *
 * The tower is drawn as a cutaway dollhouse: a grid of rooms in one-point
 * perspective, every room a lit box you can see into. You are the tracker,
 * outside, with a rifle. Daisy is inside, doing what corgis do. Enemies come
 * in through the doors and the stairwells; you put them down through the
 * windows while she works the floors.
 *
 * Everything here is screen-space: no world camera, no room physics. The
 * projection is cheap (front rect lerped toward a vanishing point) and reads
 * as 3D without a depth buffer.
 */

import { TAU, clamp, damp, lerp } from '../core/math.js';
import type { Input } from '../core/input.js';
import type { Audio } from '../core/audio.js';
import { drawCorgi, drawCorpse, drawHumanoid } from '../render/characters.js';
import { BIOMES, ENEMIES } from '../data/palette.js';
import type { EnemyKind, Suit } from './types.js';

export type SnipeResult = 'title' | 'retry';

interface SEnemy {
  id: number;
  kind: EnemyKind;
  col: number;
  floor: number;
  /** Position inside the room: u across (0..1), d deep (0 = front glass, 1 = back wall). */
  u: number;
  d: number;
  tu: number;
  td: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  deathT: number;
  hitFlash: number;
  state: 'enter' | 'walk' | 'aim' | 'lunge';
  t: number;
  fireCd: number;
  speed: number;
  score: number;
  suit: Suit;
  weapon: 'pistol' | 'shotgun' | 'rifle' | 'none';
  walkPhase: number;
  /** Screen-space cache for hit testing and tracers. */
  sx: number;
  sy: number;
  cx: number;
  cy: number;
  cr: number;
  /** True while they are looking straight out at you. */
  aware: boolean;
}

interface Scar {
  col: number;
  floor: number;
  u: number;
  t: number;
}

interface Tracer {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  t: number;
  max: number;
  color: string;
  width: number;
}

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  max: number;
  size: number;
  color: string;
  grav: number;
}

interface FloatText {
  x: number;
  y: number;
  t: number;
  max: number;
  str: string;
  color: string;
  size: number;
}

const COLS = 4;
const FLOORS = 5;
const RW = 230;
const RH = 150;
/** How hard rooms converge on the vanishing point. 0 = flat, 1 = full collapse. */
const DEPTH = 0.22;
const MAG = 6;
const RELOAD_T = 1.25;
const BOLT_T = 0.42;
const SHOT_DMG = 62;

const WAVES: EnemyKind[][] = [
  ['rusher', 'rusher', 'flanker', 'flanker', 'gunner'],
  ['rusher', 'flanker', 'gunner', 'gunner', 'shotgunner', 'flanker'],
  ['flanker', 'gunner', 'shotgunner', 'shield', 'gunner', 'shotgunner', 'rusher'],
  ['gunner', 'shotgunner', 'shield', 'sniper', 'flanker', 'shotgunner', 'shield', 'gunner'],
  ['shotgunner', 'shield', 'sniper', 'brute', 'gunner', 'shield', 'sniper', 'shotgunner', 'brute'],
];

export class SnipeJob {
  phase: 'intro' | 'play' | 'over' | 'done' = 'intro';
  result: SnipeResult | null = null;

  private input: Input;
  private audio: Audio;
  private seed: number;
  private t = 0;
  private phaseT = 0;

  // --- the tower -------------------------------------------------------------
  private stars: { x: number; y: number; s: number; tw: number }[] = [];
  private skyline: { x: number; w: number; h: number; lit: number[] }[] = [];
  private flicker: number[] = [];

  // --- actors ----------------------------------------------------------------
  private enemies: SEnemy[] = [];
  private daisy = { col: 1, floor: 4, u: 0.5, d: 0.5, tu: 0.5, td: 0.5, moving: false, fade: 0, fadeTo: -1, barkCd: 4, biteCd: 0, t: 0, sx: 0, sy: 0 };
  private nextId = 1;

  // --- the tracker -----------------------------------------------------------
  hp = 6;
  maxHp = 6;
  mag = MAG;
  private boltT = 0;
  private reloadT = 0;
  private recoil = 0;
  private hurtFlash = 0;
  private shake = 0;

  // --- score -----------------------------------------------------------------
  score = 0;
  best = 0;
  kills = 0;
  daisyKills = 0;
  combo = 0;
  private comboT = 0;
  bestCombo = 0;

  // --- waves -----------------------------------------------------------------
  waveIndex = 0;
  private queue: { kind: EnemyKind; delay: number }[] = [];
  private interT = 0;
  private banner: { title: string; sub: string; t: number; max: number } | null = null;

  // --- effects ---------------------------------------------------------------
  private tracers: Tracer[] = [];
  private bits: Bit[] = [];
  private texts: FloatText[] = [];
  private scars: Scar[] = [];
  private hitMark = 0;
  private killMark = 0;

  private firePrev = false;

  constructor(seed: number, input: Input, audio: Audio) {
    this.input = input;
    this.audio = audio;
    this.seed = seed >>> 0 || 7;
    this.best = Number(localStorage.getItem('continental-job-best') ?? 0) || 0;
    // Deterministic scenery.
    let s = this.seed;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 90; i++) {
      this.stars.push({ x: rnd(), y: rnd() * 0.5, s: 0.6 + rnd() * 1.4, tw: rnd() * TAU });
    }
    let x = -0.05;
    while (x < 1.1) {
      const w = 0.05 + rnd() * 0.09;
      const h = 0.1 + rnd() * 0.24;
      const lit: number[] = [];
      const rows = Math.floor(h * 40);
      for (let i = 0; i < rows; i++) if (rnd() < 0.4) lit.push(i);
      this.skyline.push({ x, w, h, lit });
      x += w + 0.008 + rnd() * 0.02;
    }
    for (let i = 0; i < 24; i++) this.flicker.push(rnd() * TAU);
    this.banner = { title: 'THE JOB', sub: 'the Continental, floor by floor — daisy is already inside', t: 2.6, max: 2.6 };
    // A couple of hosts already on the floors when you arrive.
    this.spawnEnemy('rusher', 2, 3);
    this.spawnEnemy('flanker', 1, 2);
    this.daisy.col = 2;
    this.daisy.floor = 3;
    this.startWave(0);
  }

  // --------------------------------------------------------------------------
  // projection — front rects on a grid, backs converged on a vanishing point
  // --------------------------------------------------------------------------

  private proj(vw: number, vh: number) {
    const s = Math.min((vw * 0.74) / (COLS * RW), (vh * 0.64) / (FLOORS * RH));
    const bw = COLS * RW * s;
    const bh = FLOORS * RH * s;
    const ox = vw / 2 - bw / 2;
    const oy = vh * 0.5 - bh / 2 - vh * 0.03;
    return { s, ox, oy, bw, bh, vpx: ox + bw / 2, vpy: oy + bh / 2 };
  }

  private roomRect(c: number, f: number, p: ReturnType<SnipeJob['proj']>) {
    return { x: p.ox + c * RW * p.s, y: p.oy + f * RH * p.s, w: RW * p.s, h: RH * p.s };
  }

  /** A point on the floor of a room: u across, d deep. Returns screen pos + scale. */
  private footPoint(c: number, f: number, u: number, d: number, p: ReturnType<SnipeJob['proj']>) {
    const r = this.roomRect(c, f, p);
    const fx = r.x + u * r.w;
    const fy = r.y + r.h;
    const bx = lerp(fx, p.vpx, DEPTH);
    const by = lerp(fy, p.vpy, DEPTH);
    return { x: lerp(fx, bx, d), y: lerp(fy, by, d), k: lerp(1, 1 - DEPTH, d) };
  }

  // --------------------------------------------------------------------------
  // spawning and waves
  // --------------------------------------------------------------------------

  private spawnEnemy(kind: EnemyKind, col: number, floor: number) {
    const def = ENEMIES[kind];
    const suits = BIOMES[0].suits;
    const e: SEnemy = {
      id: this.nextId++,
      kind,
      col: clamp(col, 0, COLS - 1),
      floor: clamp(floor, 0, FLOORS - 1),
      u: 0.25 + Math.random() * 0.5,
      d: 0.92,
      tu: 0.25 + Math.random() * 0.5,
      td: 0.35 + Math.random() * 0.3,
      hp: def.hp,
      maxHp: def.hp,
      alive: true,
      deathT: 0,
      hitFlash: 0,
      state: 'enter',
      t: 0.5,
      fireCd: 1.6 + Math.random() * 2.4,
      speed: 0.16 + Math.random() * 0.1 + (kind === 'rusher' ? 0.14 : 0),
      score: def.scoreVal,
      suit: suits[(this.nextId + kind.length) % suits.length],
      weapon: def.weapon,
      walkPhase: Math.random() * 10,
      sx: 0, sy: 0, cx: 0, cy: 0, cr: 20,
      aware: false,
    };
    this.enemies.push(e);
    return e;
  }

  private startWave(n: number) {
    this.waveIndex = n;
    const list = WAVES[Math.min(n, WAVES.length - 1)];
    this.queue = list.map((kind, i) => ({ kind, delay: 0.4 + i * 0.55 + Math.random() * 0.4 }));
    this.banner = {
      title: `WAVE ${n + 1} / ${WAVES.length}`,
      sub: n === WAVES.length - 1 ? 'they are sending everything' : 'more coming through the doors',
      t: 2,
      max: 2,
    };
    this.audio.ui();
  }

  // --------------------------------------------------------------------------
  // update
  // --------------------------------------------------------------------------

  update(dt: number): SnipeResult | null {
    this.t += dt;
    this.phaseT += dt;
    const inp = this.input;

    if (this.banner) {
      this.banner.t -= dt;
      if (this.banner.t <= 0) this.banner = null;
    }
    this.updateFx(dt);
    this.recoil = damp(this.recoil, 0, 10, dt);
    this.shake = damp(this.shake, 0, 8, dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.4);
    this.hitMark = Math.max(0, this.hitMark - dt * 3);
    this.killMark = Math.max(0, this.killMark - dt * 1.6);
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) this.combo = 0;
    }

    if (this.phase === 'intro') {
      if (this.phaseT > 1.2) {
        this.phase = 'play';
        this.phaseT = 0;
      }
    }

    if (this.phase === 'over' || this.phase === 'done') {
      // Any key or click leaves — back to the lobby.
      const click = inp.wasPressed('Mouse0') || inp.btnPressed('dash');
      if ((this.phaseT > 0.7 && inp.anyPressed()) || click) {
        this.audio.ui();
        return this.phase === 'done' ? 'retry' : 'title';
      }
      return null;
    }

    // ESC backs out to the title mid-job.
    if (inp.wasPressed('Escape')) {
      this.audio.ui(false);
      return 'title';
    }

    // --- shooting ------------------------------------------------------------
    const wantFire = inp.btn('fire') && !this.firePrev;
    this.firePrev = inp.btn('fire');
    const wantReload = inp.wasPressed('KeyR') || inp.btnPressed('reload');

    if (this.boltT > 0) this.boltT -= dt;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        this.mag = MAG;
        this.audio.reload(false);
      }
    }
    if (wantReload && this.reloadT <= 0 && this.mag < MAG) {
      this.reloadT = RELOAD_T;
      this.audio.reload(true);
    }
    if (wantFire && this.phase === 'play') {
      if (this.reloadT > 0) {
        // tap through the reload
      } else if (this.mag <= 0) {
        this.audio.dry();
        this.reloadT = RELOAD_T;
        this.audio.reload(true);
      } else if (this.boltT <= 0) {
        this.shoot();
      }
    }

    // --- actors ---------------------------------------------------------------
    const p = this.proj(this.input.px + 0.001, 1); // only for shapes; real draw uses vw/vh
    void p;
    this.updateEnemies(dt);
    this.updateDaisy(dt);
    this.updateWaves(dt);

    if (this.hp <= 0 && this.phase === 'play') {
      this.phase = 'over';
      this.phaseT = 0;
      this.audio.death();
      this.saveBest();
    }

    return null;
  }

  private saveBest() {
    if (this.score > this.best) {
      this.best = this.score;
      localStorage.setItem('continental-job-best', String(this.best));
    }
  }

  private shoot() {
    this.mag--;
    this.boltT = BOLT_T;
    this.recoil = 1;
    this.shake = Math.max(this.shake, 3.4);
    this.audio.shot('rifle');

    const vw = this.lastVw;
    const vh = this.lastVh;
    const m = this.muzzlePoint();

    // Hit test against live enemies in screen space.
    let best: SEnemy | null = null;
    let bd = 1e9;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(this.input.px - e.cx, this.input.py - e.cy);
      if (d < e.cr * 1.5 && d < bd) {
        bd = d;
        best = e;
      }
    }

    if (best) {
      this.tracers.push({ x0: m.x, y0: m.y, x1: best.cx, y1: best.cy, t: 0, max: 0.14, color: '#ffe9b8', width: 2.6 });
      this.hitMark = 1;
      this.hurtEnemy(best, SHOT_DMG, false);
      // Railgun flavour: the round keeps going through whoever is behind them.
      for (const o of this.enemies) {
        if (o === best || !o.alive || o.col !== best.col || o.floor !== best.floor) continue;
        if (Math.hypot(o.cx - best.cx, o.cy - best.cy) < best.cr * 3.2) {
          this.tracers.push({ x0: best.cx, y0: best.cy, x1: o.cx, y1: o.cy, t: 0, max: 0.12, color: '#ffd98a', width: 1.8 });
          this.hurtEnemy(o, SHOT_DMG * 0.5, false);
          break;
        }
      }
    } else {
      // Miss: the round punches the back wall of whichever room it landed in.
      const sc = this.roomAt(this.input.px, this.input.py);
      this.tracers.push({ x0: m.x, y0: m.y, x1: this.input.px, y1: this.input.py, t: 0, max: 0.12, color: '#ffe9b8', width: 2 });
      if (sc) {
        this.scars.push({ col: sc.c, floor: sc.f, u: clamp((this.input.px - sc.x) / sc.w, 0.08, 0.92), t: 0 });
        if (this.scars.length > 40) this.scars.shift();
        this.bits.push(...this.puff(this.input.px, this.input.py, 6, '#c9c2b2', 60));
      }
      this.audio.shellPing();
    }

    // Brass.
    this.bits.push({
      x: vw * 0.72, y: vh * 0.92,
      vx: 120 + Math.random() * 80, vy: -160 - Math.random() * 80,
      t: 0, max: 0.9, size: 3, color: '#e8b54a', grav: 620,
    });

    if (this.mag === 0 && this.reloadT <= 0) {
      this.reloadT = RELOAD_T;
      this.audio.reload(true);
    }
  }

  private hurtEnemy(e: SEnemy, dmg: number, byDaisy: boolean) {
    e.hp -= dmg;
    e.hitFlash = 1;
    e.td = clamp(e.td + 0.16, 0, 1); // knocked back into the room
    e.aware = true;
    this.bits.push(...this.puff(e.cx, e.cy, byDaisy ? 8 : 10, '#a3242c', 120));
    if (e.hp <= 0) {
      e.alive = false;
      e.deathT = 0;
      this.kills++;
      if (byDaisy) this.daisyKills++;
      this.combo++;
      this.comboT = 2.4;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      const gained = Math.round(e.score * (1 + (this.combo - 1) * 0.25));
      this.score += gained;
      this.texts.push({
        x: e.cx, y: e.cy - 26, t: 0, max: 0.9,
        str: byDaisy ? `+${gained} DAISY` : `+${gained}`,
        color: byDaisy ? '#ff9ab8' : this.combo >= 3 ? '#ffd36a' : '#f0e6d2',
        size: this.combo >= 3 ? 19 : 15,
      });
      if (this.combo >= 3) {
        this.texts.push({ x: e.cx, y: e.cy - 48, t: 0, max: 0.9, str: `×${this.combo}`, color: '#ff7a5a', size: 17 });
      }
      this.killMark = 1;
      this.audio.kill();
      this.shake = Math.max(this.shake, byDaisy ? 2 : 4);
    } else {
      this.audio.hit();
    }
  }

  private updateEnemies(dt: number) {
    for (const e of this.enemies) {
      if (!e.alive) {
        e.deathT = Math.min(1, e.deathT + dt * 3);
        continue;
      }
      if (e.hitFlash > 0) e.hitFlash -= dt * 5;
      e.walkPhase += dt * 11;

      if (e.state === 'enter') {
        // Walking in from the back door of the room.
        e.t -= dt;
        e.d = damp(e.d, e.td, 4, dt);
        if (e.t <= 0 && Math.abs(e.d - e.td) < 0.08) e.state = 'walk';
        continue;
      }

      if (e.state === 'aim') {
        e.t -= dt;
        e.aware = true;
        if (e.t <= 0) {
          e.state = 'walk';
          this.enemyShoot(e);
          e.fireCd = 2.2 + Math.random() * 2.6;
        }
        continue;
      }

      if (e.state === 'lunge') {
        e.t -= dt;
        if (e.t <= 0) e.state = 'walk';
        continue;
      }

      // --- walk ---------------------------------------------------------------
      if (e.fireCd > 0) e.fireCd -= dt;
      const du = e.tu - e.u;
      const dd = e.td - e.d;
      const m = Math.hypot(du, dd);
      if (m > 0.02) {
        const sp = e.speed * (e.kind === 'rusher' || e.kind === 'brute' ? 1.5 : 1);
        e.u += (du / m) * sp * dt;
        e.d += (dd / m) * sp * dt;
      } else {
        // Reached the target: idle, then pick another — or leave through the door.
        e.t -= dt;
        if (e.t <= 0) {
          e.t = 0.6 + Math.random() * 1.8;
          if (Math.random() < 0.3 && (e.col > 0 || e.col < COLS - 1)) {
            // Head for a side door and slip into the next room.
            const dir = e.col === 0 ? 1 : e.col === COLS - 1 ? -1 : Math.random() < 0.5 ? -1 : 1;
            e.tu = dir < 0 ? 0.04 : 0.96;
            e.td = 0.4 + Math.random() * 0.3;
            // Remember where we are going: stash on fireCd sign trick.
            (e as SEnemy & { nextCol?: number }).nextCol = e.col + dir;
          } else {
            e.tu = 0.15 + Math.random() * 0.7;
            e.td = 0.2 + Math.random() * 0.6;
          }
        }
      }
      // Crossing a doorway.
      const nx = (e as SEnemy & { nextCol?: number }).nextCol;
      if (nx !== undefined && Math.abs(e.u - (nx > e.col ? 0.96 : 0.04)) < 0.03) {
        e.col = clamp(nx, 0, COLS - 1);
        e.u = nx > 0 ? 0.94 : 0.06;
        (e as SEnemy & { nextCol?: number }).nextCol = undefined;
        e.tu = 0.3 + Math.random() * 0.4;
        e.td = 0.35 + Math.random() * 0.3;
      }

      // Shooters take aim at you; chargers close to the glass and lunge.
      if (e.weapon !== 'none' && e.fireCd <= 0 && e.d < 0.85) {
        e.state = 'aim';
        e.t = e.kind === 'sniper' ? 0.95 : 0.65;
      } else if ((e.kind === 'rusher' || e.kind === 'brute') && e.d < 0.16 && e.fireCd <= 0) {
        e.state = 'lunge';
        e.t = 0.4;
        e.fireCd = 1.5 + Math.random();
        this.shake = Math.max(this.shake, 2.5);
        if (Math.random() < 0.5) this.hurtTracker(1, e);
        else this.texts.push({ x: e.cx, y: e.cy - 30, t: 0, max: 0.6, str: 'miss', color: '#9aa0ad', size: 12 });
      }
    }
    // Cull long-dead bodies once the fade is done — the room keeps the scar.
    this.enemies = this.enemies.filter((e) => e.alive || e.deathT < 1 || this.t < 40);
  }

  private enemyShoot(e: SEnemy) {
    const vw = this.lastVw;
    const vh = this.lastVh;
    // A tracer from their window toward the street. Where it lands is mostly
    // theatre; the hit chance is the sting.
    const tx = vw / 2 + (Math.random() - 0.5) * vw * 0.24;
    const ty = vh * 0.78 + (Math.random() - 0.5) * vh * 0.1;
    this.tracers.push({ x0: e.cx, y0: e.cy, x1: tx, y1: ty, t: 0, max: 0.16, color: '#ff9a6a', width: 2.2 });
    this.audio.shot(e.kind === 'sniper' ? 'rifle' : e.kind === 'shotgunner' ? 'shotgun' : 'enemy');
    const hitChance = e.kind === 'sniper' ? 0.62 : e.kind === 'shotgunner' ? 0.4 : 0.45;
    if (Math.random() < hitChance) this.hurtTracker(1, e);
    else this.bits.push(...this.puff(tx, ty, 5, '#8a8272', 50));
  }

  private hurtTracker(dmg: number, _by: SEnemy) {
    this.hp -= dmg;
    this.hurtFlash = 1;
    this.shake = Math.max(this.shake, 6);
    this.audio.hurt();
  }

  private updateDaisy(dt: number) {
    const dz = this.daisy;
    dz.t += dt;
    if (dz.barkCd > 0) dz.barkCd -= dt;
    if (dz.biteCd > 0) dz.biteCd -= dt;

    // Fade transition between rooms (the stairwell).
    if (dz.fadeTo >= 0) {
      dz.fade -= dt * 3.2;
      if (dz.fade <= 0) {
        dz.fade = 0;
        dz.floor = clamp(dz.fadeTo, 0, FLOORS - 1);
        dz.fadeTo = -1;
      }
      return;
    }

    const here = this.enemies.filter((e) => e.alive && e.col === dz.col && e.floor === dz.floor);
    if (here.length) {
      // Chase the closest one and bite.
      let best = here[0];
      let bd = 1e9;
      for (const e of here) {
        const d = Math.hypot(e.u - dz.u, e.d - dz.d);
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      dz.moving = true;
      const du = best.u - dz.u;
      const dd = best.d - dz.d;
      const m = Math.hypot(du, dd) || 1;
      const sp = 0.52;
      dz.u = clamp(dz.u + (du / m) * sp * dt, 0.06, 0.94);
      dz.d = clamp(dz.d + (dd / m) * sp * dt, 0.08, 0.92);
      if (bd < 0.12 && dz.biteCd <= 0) {
        dz.biteCd = 0.55;
        this.audio.bark();
        this.hurtEnemy(best, 85, true);
        best.td = clamp(best.td + 0.2, 0, 1);
      }
      if (dz.barkCd <= 0 && bd < 0.4) {
        dz.barkCd = 5 + Math.random() * 5;
        if (Math.random() < 0.5) this.audio.bark();
      }
      return;
    }

    // No one here: find a room with company and take the stairs or the door.
    dz.moving = true;
    let target: { col: number; floor: number } | null = null;
    let bestN = 0;
    const around = [
      { col: dz.col - 1, floor: dz.floor }, { col: dz.col + 1, floor: dz.floor },
      { col: dz.col, floor: dz.floor - 1 }, { col: dz.col, floor: dz.floor + 1 },
    ];
    for (const a of around) {
      if (a.col < 0 || a.col >= COLS || a.floor < 0 || a.floor >= FLOORS) continue;
      const n = this.enemies.filter((e) => e.alive && e.col === a.col && e.floor === a.floor).length;
      if (n > bestN) {
        bestN = n;
        target = a;
      }
    }
    if (target && bestN > 0) {
      // Walk to the nearest edge, then fade through.
      const edgeU = target.col < dz.col ? 0.08 : target.col > dz.col ? 0.92 : dz.u;
      const edgeD = target.floor < dz.floor ? 0.1 : target.floor > dz.floor ? 0.9 : dz.d;
      const du = edgeU - dz.u;
      const dd = edgeD - dz.d;
      const m = Math.hypot(du, dd);
      if (m > 0.04) {
        dz.u += (du / m) * 0.5 * dt;
        dz.d += (dd / m) * 0.5 * dt;
      } else {
        dz.col = clamp(target.col, 0, COLS - 1);
        dz.fadeTo = target.floor;
        dz.fade = 1;
        dz.u = clamp(target.col < dz.col ? 0.9 : target.col > dz.col ? 0.1 : dz.u, 0.1, 0.9);
        dz.d = 0.7;
      }
      return;
    }

    // Otherwise patrol her own floor.
    const du = dz.tu - dz.u;
    const dd = dz.td - dz.d;
    const m = Math.hypot(du, dd);
    if (m > 0.03) {
      dz.u += (du / m) * 0.4 * dt;
      dz.d += (dd / m) * 0.4 * dt;
    } else {
      dz.tu = 0.15 + Math.random() * 0.7;
      dz.td = 0.2 + Math.random() * 0.6;
    }
  }

  private updateWaves(dt: number) {
    if (this.phase !== 'play') return;
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      q.delay -= dt;
      if (q.delay <= 0) {
        const col = Math.floor(Math.random() * COLS);
        const floor = Math.floor(Math.random() * FLOORS);
        this.spawnEnemy(q.kind, col, floor);
        this.queue.splice(i, 1);
      }
    }
    const liveCount = this.enemies.filter((e) => e.alive).length;
    if (this.queue.length === 0 && liveCount === 0) {
      this.interT += dt;
      if (this.interT > 1.6) {
        this.interT = 0;
        if (this.waveIndex + 1 < WAVES.length) this.startWave(this.waveIndex + 1);
        else {
          this.phase = 'done';
          this.phaseT = 0;
          this.saveBest();
          this.audio.clear();
        }
      }
    } else {
      this.interT = 0;
    }
  }

  private updateFx(dt: number) {
    for (const t of this.tracers) t.t += dt;
    this.tracers = this.tracers.filter((t) => t.t < t.max);
    for (const b of this.bits) {
      b.t += dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy += b.grav * dt;
    }
    this.bits = this.bits.filter((b) => b.t < b.max);
    for (const t of this.texts) t.t += dt;
    this.texts = this.texts.filter((t) => t.t < t.max);
    for (const s of this.scars) s.t += dt;
  }

  private puff(x: number, y: number, n: number, color: string, speed: number): Bit[] {
    const out: Bit[] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const v = speed * (0.4 + Math.random() * 0.8);
      out.push({
        x, y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30,
        t: 0, max: 0.4 + Math.random() * 0.35,
        size: 1.6 + Math.random() * 2.4, color, grav: 260,
      });
    }
    return out;
  }

  private roomAt(x: number, y: number): { c: number; f: number; x: number; y: number; w: number; h: number } | null {
    const p = this.proj(this.lastVw, this.lastVh);
    let best: { c: number; f: number; x: number; y: number; w: number; h: number } | null = null;
    for (let f = 0; f < FLOORS; f++) {
      for (let c = 0; c < COLS; c++) {
        const r = this.roomRect(c, f, p);
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
          // Prefer the room whose front rect contains the point, nearest to front.
          if (!best || f > best.f) best = { c, f, ...r };
        }
      }
    }
    return best;
  }

  /** Where the rifle barrel points from — bottom right, toward the crosshair. */
  private muzzlePoint() {
    const vw = this.lastVw;
    const vh = this.lastVh;
    const ax = vw * 0.76;
    const ay = vh + 26;
    const a = Math.atan2(this.input.py - ay, this.input.px - ax);
    const len = Math.hypot(this.input.px - ax, this.input.py - ay) * 0.62 + 120;
    const rec = this.recoil * 26;
    return { x: ax + Math.cos(a) * (len - rec), y: ay + Math.sin(a) * (len - rec), a };
  }

  // --------------------------------------------------------------------------
  // draw
  // --------------------------------------------------------------------------

  private lastVw = 1280;
  private lastVh = 720;

  draw(ctx: CanvasRenderingContext2D, vw: number, vh: number) {
    this.lastVw = vw;
    this.lastVh = vh;
    const t = this.t;
    const p = this.proj(vw, vh);

    // Parallax: the whole tower breathes with the pointer.
    const px = (this.input.px / vw - 0.5) * -16 + Math.sin(t * 0.13) * 5;
    const py = (this.input.py / vh - 0.5) * -9 + Math.cos(t * 0.11) * 3;
    const shx = (Math.random() - 0.5) * this.shake;
    const shy = (Math.random() - 0.5) * this.shake;

    ctx.save();
    ctx.translate(px + shx, py + shy);

    this.drawSky(ctx, vw, vh, t);
    this.drawStreet(ctx, vw, vh, p, t);
    this.drawTower(ctx, p, t);

    ctx.restore();

    // Screen-space bits that should not parallax: the rifle, the crosshair, HUD.
    this.drawRifle(ctx, vw, vh);
    this.drawFxScreen(ctx);
    this.drawHud(ctx, vw, vh, t);
  }

  private drawSky(ctx: CanvasRenderingContext2D, vw: number, vh: number, t: number) {
    const g = ctx.createLinearGradient(0, 0, 0, vh);
    g.addColorStop(0, '#070912');
    g.addColorStop(0.55, '#0d1120');
    g.addColorStop(1, '#151a2c');
    ctx.fillStyle = g;
    ctx.fillRect(-40, -40, vw + 80, vh + 80);

    for (const s of this.stars) {
      const a = 0.35 + Math.sin(t * 1.4 + s.tw) * 0.3;
      ctx.fillStyle = `rgba(230,236,255,${clamp(a, 0.08, 0.8)})`;
      ctx.fillRect(s.x * vw, s.y * vh, s.s, s.s);
    }

    // Moon.
    const mx = vw * 0.82;
    const my = vh * 0.14;
    const mg = ctx.createRadialGradient(mx, my, 4, mx, my, 90);
    mg.addColorStop(0, 'rgba(240,238,220,0.9)');
    mg.addColorStop(0.25, 'rgba(240,238,220,0.25)');
    mg.addColorStop(1, 'rgba(240,238,220,0)');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(mx, my, 90, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ece8d8';
    ctx.beginPath();
    ctx.arc(mx, my, 17, 0, TAU);
    ctx.fill();

    // Distant skyline.
    const groundY = vh * 0.86;
    for (const b of this.skyline) {
      const bx = b.x * vw;
      const bw = b.w * vw;
      const bh = b.h * vh;
      ctx.fillStyle = '#0c0f1c';
      ctx.fillRect(bx, groundY - bh, bw, bh);
      ctx.fillStyle = 'rgba(232,181,74,0.5)';
      const cols = Math.max(1, Math.floor(bw / 14));
      const rows = Math.max(1, Math.floor(bh / 18));
      for (let i = 0; i < b.lit.length && i < cols * rows; i++) {
        const c = i % cols;
        const r = Math.floor(i / cols);
        ctx.fillRect(bx + 4 + c * (bw / cols), groundY - bh + 6 + r * (bh / rows), 3, 4);
      }
    }
  }

  private drawStreet(ctx: CanvasRenderingContext2D, vw: number, vh: number, p: ReturnType<SnipeJob['proj']>, t: number) {
    const gy = p.oy + p.bh;
    const g = ctx.createLinearGradient(0, gy, 0, vh + 40);
    g.addColorStop(0, '#191521');
    g.addColorStop(1, '#0a0810');
    ctx.fillStyle = g;
    ctx.fillRect(-40, gy, vw + 80, vh - gy + 80);

    // Wet-street light pools under the lamps.
    for (let i = 0; i < 3; i++) {
      const lx = vw * (0.16 + i * 0.34);
      const lg = ctx.createRadialGradient(lx, gy + 26, 4, lx, gy + 26, 120);
      lg.addColorStop(0, 'rgba(255,207,144,0.16)');
      lg.addColorStop(1, 'rgba(255,207,144,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.ellipse(lx, gy + 30, 130, 34, 0, 0, TAU);
      ctx.fill();
      // Lamp posts.
      ctx.strokeStyle = '#241f2e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(lx, gy + 26);
      ctx.lineTo(lx, gy - 46);
      ctx.stroke();
      ctx.fillStyle = `rgba(255,220,160,${0.8 + Math.sin(t * 9 + i * 3) * 0.1})`;
      ctx.beginPath();
      ctx.arc(lx, gy - 50, 4.4, 0, TAU);
      ctx.fill();
    }
  }

  private drawTower(ctx: CanvasRenderingContext2D, p: ReturnType<SnipeJob['proj']>, t: number) {
    const biome = BIOMES[0];
    const wall = biome.wall;
    const wood = biome.wood;

    // Roof cornice + sign.
    const topY = p.oy;
    ctx.fillStyle = '#241f2b';
    ctx.fillRect(p.ox - 18, topY - 26, p.bw + 36, 30);
    ctx.fillStyle = wall;
    ctx.fillRect(p.ox - 10, topY - 8, p.bw + 20, 10);
    // Sign.
    const signGlow = 0.75 + Math.sin(t * 2.2) * 0.1 + (Math.sin(t * 17.3) > 0.96 ? -0.3 : 0);
    ctx.save();
    ctx.font = '700 21px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.shadowColor = biome.accent;
    ctx.shadowBlur = 22 * signGlow;
    ctx.fillStyle = `rgba(255,214,140,${signGlow})`;
    ctx.letterSpacing = '7px';
    ctx.fillText('THE CONTINENTAL', p.ox + p.bw / 2, topY - 40);
    ctx.letterSpacing = '0px';
    ctx.restore();

    // Room shells, back walls first (painter's order: top floors, then down).
    for (let f = 0; f < FLOORS; f++) {
      for (let c = 0; c < COLS; c++) {
        this.drawRoomShell(ctx, c, f, p, wall, wood, t);
      }
    }

    // Actors, y-sorted so front rooms overlap back ones correctly.
    type Item = { y: number; draw: () => void };
    const items: Item[] = [];

    for (const e of this.enemies) {
      const fp = this.footPoint(e.col, e.floor, e.u, e.d, p);
      const scale = p.s * 1.5 * fp.k * (e.kind === 'brute' ? 1.25 : 1);
      e.sx = fp.x;
      e.sy = fp.y;
      const bodyH = 46 * scale;
      e.cx = fp.x;
      e.cy = fp.y - bodyH * 0.52;
      e.cr = Math.max(13, bodyH * 0.42);
      if (!e.alive && e.deathT >= 1) {
        items.push({
          y: fp.y,
          draw: () => {
            ctx.save();
            ctx.translate(fp.x, fp.y);
            ctx.scale(scale, scale);
            drawCorpse(ctx, { x: 0, y: 0, dir: Math.PI / 2, r: 13, suit: e.suit, kind: e.kind, scale: 1, gun: e.weapon !== 'none' });
            ctx.restore();
          },
        });
        continue;
      }
      items.push({
        y: fp.y,
        draw: () => {
          const moving = e.state === 'walk' || e.state === 'enter';
          drawHumanoid(ctx, {
            x: fp.x, y: fp.y - bodyH * 0.34, aim: Math.PI / 2, face: Math.PI / 2,
            r: 13, suit: e.suit,
            blood: clamp(1 - e.hp / e.maxHp, 0, 1) * 0.8,
            kind: e.kind,
            gun: e.weapon,
            firing: e.state === 'aim' ? clamp(1 - e.t, 0, 1) * 0.5 : 0,
            walkPhase: e.walkPhase,
            moving,
            flash: e.hitFlash,
            dead: e.alive ? 0 : e.deathT,
            rim: '#cfe0ff',
            scale,
            shadow: true,
          });
          // Aim tell: they have spotted you.
          if (e.state === 'aim') {
            ctx.save();
            ctx.globalAlpha = 0.5 + Math.sin(t * 22) * 0.2;
            ctx.strokeStyle = e.kind === 'sniper' ? '#ff5a5a' : '#ffb05a';
            ctx.lineWidth = 1.6;
            ctx.setLineDash(e.kind === 'sniper' ? [7, 5] : []);
            ctx.beginPath();
            ctx.moveTo(e.cx, e.cy);
            ctx.lineTo(this.input.px, this.input.py);
            ctx.stroke();
            ctx.restore();
          }
        },
      });
    }

    // Daisy.
    {
      const dz = this.daisy;
      const fp = this.footPoint(dz.col, dz.floor, dz.u, dz.d, p);
      dz.sx = fp.x;
      dz.sy = fp.y;
      const scale = p.s * 1.5 * fp.k;
      const alpha = dz.fadeTo >= 0 ? dz.fade : 1;
      items.push({
        y: fp.y + 0.5,
        draw: () => {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(fp.x, fp.y - 10 * scale);
          ctx.scale(scale, scale);
          drawCorgi(ctx, 0, 0, Math.PI / 2 + Math.sin(dz.t * 3) * 0.2, dz.t, dz.moving);
          ctx.restore();
          // A little name tag so you never lose her.
          if (alpha > 0.5) {
            ctx.save();
            ctx.globalAlpha = 0.55 * alpha;
            ctx.font = '700 9px ui-monospace, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#ff9ab8';
            ctx.fillText('DAISY', fp.x, fp.y + 12 * scale);
            ctx.restore();
          }
        },
      });
    }

    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();

    // Front frame last: slabs and pilasters occlude room edges, which is what
    // sells the "looking into boxes" read.
    this.drawFrame(ctx, p, wall);

    // Scars from missed shots.
    ctx.save();
    for (const s of this.scars) {
      const r = this.roomRect(s.col, s.floor, p);
      const bx = lerp(r.x + s.u * r.w, p.vpx, DEPTH);
      const by = lerp(r.y + r.h * 0.55, p.vpy, DEPTH);
      ctx.fillStyle = 'rgba(20,16,14,0.75)';
      ctx.beginPath();
      ctx.arc(bx, by, 2.6, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(240,230,210,0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(bx, by, 5, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawRoomShell(
    ctx: CanvasRenderingContext2D, c: number, f: number,
    p: ReturnType<SnipeJob['proj']>, wall: string, wood: string, t: number,
  ) {
    const r = this.roomRect(c, f, p);
    // Back rect: every corner lerped toward the vanishing point.
    const bl = { x: lerp(r.x, p.vpx, DEPTH), y: lerp(r.y, p.vpy, DEPTH) };
    const br = { x: lerp(r.x + r.w, p.vpx, DEPTH), y: lerp(r.y, p.vpy, DEPTH) };
    const btl = { x: lerp(r.x, p.vpx, DEPTH), y: lerp(r.y + r.h, p.vpy, DEPTH) };
    const btr = { x: lerp(r.x + r.w, p.vpx, DEPTH), y: lerp(r.y + r.h, p.vpy, DEPTH) };

    const quad = (a: { x: number; y: number }[], fill: string) => {
      ctx.beginPath();
      ctx.moveTo(a[0].x, a[0].y);
      for (let i = 1; i < a.length; i++) ctx.lineTo(a[i].x, a[i].y);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };

    const seed = (c * 31 + f * 17) % 7;
    const warm = seed % 3 === 0;
    const litA = warm ? 'rgba(255,214,150,1)' : 'rgba(214,226,255,1)';

    // Back wall, lit from within.
    const bg = ctx.createLinearGradient(0, bl.y, 0, btr.y);
    bg.addColorStop(0, shade(wall, warm ? 0.62 : 0.55));
    bg.addColorStop(1, shade(wall, 0.4));
    quad([bl, br, btr, btl], '#000');
    ctx.save();
    ctx.globalAlpha = 0.9;
    quad([bl, br, btr, btl], bg as unknown as string);
    ctx.restore();
    // Warm pool of light on the back wall.
    const lg = ctx.createRadialGradient(
      (bl.x + br.x) / 2, (bl.y + btr.y) / 2, 4,
      (bl.x + br.x) / 2, (bl.y + btr.y) / 2, r.w * 0.55,
    );
    const flick = 0.86 + Math.sin(t * 2.4 + this.flicker[(c + f * COLS) % this.flicker.length]) * 0.08;
    lg.addColorStop(0, withA(litA, 0.34 * flick));
    lg.addColorStop(1, withA(litA, 0));
    quad([bl, br, btr, btl], lg as unknown as string);

    // Side walls, ceiling, floor — darker the further from the light.
    quad([{ x: r.x, y: r.y }, bl, btl, { x: r.x, y: r.y + r.h }], shade(wall, 0.34));
    quad([{ x: r.x + r.w, y: r.y }, br, btr, { x: r.x + r.w, y: r.y + r.h }], shade(wall, 0.3));
    quad([{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, br, bl], shade(wall, 0.26));
    // Floor: wood with a sheen.
    const fg = ctx.createLinearGradient(0, btl.y, 0, r.y + r.h);
    fg.addColorStop(0, shade(wood, 0.5));
    fg.addColorStop(1, shade(wood, 0.85));
    quad([bl, br, btr, btl], fg as unknown as string);
    // Floor boards.
    ctx.save();
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const u = i / 4;
      ctx.beginPath();
      ctx.moveTo(lerp(r.x + u * r.w, bl.x + u * (br.x - bl.x), 1), r.y + r.h);
      ctx.lineTo(lerp(bl.x, br.x, u), lerp(bl.y, btr.y, u));
      ctx.stroke();
    }
    ctx.restore();

    // Baseboard line where floor meets back wall.
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(bl.x, bl.y);
    ctx.lineTo(br.x, br.y);
    ctx.stroke();

    // A rug or furniture silhouette in some rooms, so they are not empty boxes.
    if (seed % 2 === 0) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = shade(biomeAccent(c, f), 0.5);
      const rw = r.w * 0.4;
      const rh = (btr.y - bl.y) * 0.2;
      ctx.beginPath();
      ctx.ellipse(lerp(r.x + r.w / 2, p.vpx, DEPTH * 0.6), lerp(r.y + r.h, bl.y, 0.45), rw / 2, rh / 2, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawFrame(ctx: CanvasRenderingContext2D, p: ReturnType<SnipeJob['proj']>, wall: string) {
    ctx.save();
    // Pilasters between columns and slabs between floors.
    ctx.fillStyle = shade(wall, 0.42);
    for (let c = 0; c <= COLS; c++) {
      const x = p.ox + c * RW * p.s;
      ctx.fillRect(x - 4, p.oy - 6, 8, p.bh + 12);
    }
    for (let f = 0; f <= FLOORS; f++) {
      const y = p.oy + f * RH * p.s;
      ctx.fillRect(p.ox - 10, y - 4, p.bw + 20, 8);
    }
    // Highlight edges so the grid reads as architecture.
    ctx.strokeStyle = 'rgba(255,230,180,0.14)';
    ctx.lineWidth = 1;
    for (let f = 0; f <= FLOORS; f++) {
      const y = p.oy + f * RH * p.s;
      ctx.beginPath();
      ctx.moveTo(p.ox - 10, y - 4.5);
      ctx.lineTo(p.ox + p.bw + 10, y - 4.5);
      ctx.stroke();
    }
    // Entrance at street level.
    const ex = p.ox + p.bw / 2;
    const ey = p.oy + p.bh;
    ctx.fillStyle = '#171320';
    ctx.fillRect(ex - 34, ey - 2, 68, 26);
    ctx.fillStyle = 'rgba(255,214,150,0.5)';
    ctx.fillRect(ex - 26, ey + 2, 52, 18);
    ctx.fillStyle = '#241f2b';
    ctx.fillRect(ex - 40, ey - 10, 80, 9);
    ctx.restore();
  }

  private drawRifle(ctx: CanvasRenderingContext2D, vw: number, vh: number) {
    const m = this.muzzlePoint();
    const ax = vw * 0.76;
    const ay = vh + 26;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(m.a);
    const rec = this.recoil * 10;
    // Stock + barrel, silhouette style.
    ctx.fillStyle = '#191621';
    ctx.beginPath();
    ctx.moveTo(-30 - rec, -13);
    ctx.lineTo(150 - rec, -7);
    ctx.lineTo(210 - rec, -5);
    ctx.lineTo(210 - rec, 5);
    ctx.lineTo(120 - rec, 8);
    ctx.lineTo(-20 - rec, 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2c2738';
    ctx.fillRect(60 - rec, -12, 26, 6); // scope
    // Bolt cycling.
    if (this.boltT > 0) {
      const k = Math.sin((1 - this.boltT / BOLT_T) * Math.PI);
      ctx.fillStyle = '#4a4358';
      ctx.fillRect(30 - rec + k * 18, -4, 16, 8);
    }
    // Muzzle flash.
    if (this.recoil > 0.55) {
      ctx.globalCompositeOperation = 'lighter';
      const fg = ctx.createRadialGradient(214 - rec, 0, 2, 214 - rec, 0, 46);
      fg.addColorStop(0, 'rgba(255,240,196,0.95)');
      fg.addColorStop(0.4, 'rgba(255,190,110,0.5)');
      fg.addColorStop(1, 'rgba(255,190,110,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(214 - rec, 0, 46, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawFxScreen(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const t of this.tracers) {
      const k = 1 - t.t / t.max;
      ctx.globalAlpha = k;
      ctx.strokeStyle = t.color;
      ctx.lineWidth = t.width * k + 0.6;
      ctx.beginPath();
      ctx.moveTo(t.x0, t.y0);
      ctx.lineTo(lerp(t.x0, t.x1, Math.min(1, t.t / t.max + 0.35)), lerp(t.y0, t.y1, Math.min(1, t.t / t.max + 0.35)));
      ctx.stroke();
    }
    ctx.restore();

    for (const b of this.bits) {
      const k = 1 - b.t / b.max;
      ctx.save();
      ctx.globalAlpha = k;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.size * k + 0.4, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    for (const t of this.texts) {
      const k = 1 - t.t / t.max;
      this.text(ctx, t.str, t.x, t.y - t.t * 34, { size: t.size, color: t.color, align: 'center', alpha: k });
    }

    // Hurt vignette.
    if (this.hurtFlash > 0) {
      const g = ctx.createRadialGradient(
        this.lastVw / 2, this.lastVh / 2, this.lastVh * 0.3,
        this.lastVw / 2, this.lastVh / 2, this.lastVh * 0.75,
      );
      g.addColorStop(0, 'rgba(141,31,36,0)');
      g.addColorStop(1, `rgba(141,31,36,${0.5 * this.hurtFlash})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.lastVw, this.lastVh);
    }
  }

  private drawHud(ctx: CanvasRenderingContext2D, vw: number, vh: number, t: number) {
    // Crosshair.
    const cx = this.input.px;
    const cy = this.input.py;
    const spread = 10 + this.recoil * 14;
    ctx.save();
    ctx.strokeStyle = this.killMark > 0 ? '#ff6a5a' : 'rgba(244,242,234,0.9)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * spread, cy + Math.sin(a) * spread);
      ctx.lineTo(cx + Math.cos(a) * (spread + 7), cy + Math.sin(a) * (spread + 7));
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, 1.6, 0, TAU);
    ctx.fillStyle = '#f4f2ea';
    ctx.fill();
    if (this.hitMark > 0) {
      ctx.strokeStyle = `rgba(255,211,106,${this.hitMark})`;
      ctx.lineWidth = 2;
      const s = 7 + (1 - this.hitMark) * 5;
      ctx.beginPath();
      ctx.moveTo(cx - s, cy - s); ctx.lineTo(cx - s * 0.4, cy - s * 0.4);
      ctx.moveTo(cx + s, cy - s); ctx.lineTo(cx + s * 0.4, cy - s * 0.4);
      ctx.moveTo(cx - s, cy + s); ctx.lineTo(cx - s * 0.4, cy + s * 0.4);
      ctx.moveTo(cx + s, cy + s); ctx.lineTo(cx + s * 0.4, cy + s * 0.4);
      ctx.stroke();
    }
    ctx.restore();

    // --- top left: the tracker ---
    this.text(ctx, 'THE TRACKER', 26, 38, { size: 12, color: '#9aa0ad', spacing: '2px' });
    for (let i = 0; i < this.maxHp; i++) {
      const x = 26 + i * 20;
      ctx.save();
      ctx.translate(x + 7, 56);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = i < this.hp ? '#8d1f24' : 'rgba(244,242,234,0.14)';
      ctx.fillRect(-6, -6, 12, 12);
      if (i < this.hp) {
        ctx.strokeStyle = 'rgba(255,180,180,0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(-6, -6, 12, 12);
      }
      ctx.restore();
    }

    // --- top right: score ---
    this.text(ctx, `SCORE ${this.score}`, vw - 26, 38, { size: 15, color: '#f2d98a', align: 'right', spacing: '1px' });
    this.text(ctx, `BEST ${this.best}  ·  WAVE ${Math.min(this.waveIndex + 1, WAVES.length)}/${WAVES.length}  ·  KILLS ${this.kills}`, vw - 26, 60, {
      size: 11, color: '#9aa0ad', align: 'right', spacing: '1px',
    });
    if (this.combo >= 2) {
      this.text(ctx, `GUN KATA ×${this.combo}`, vw - 26, 84, { size: 14, color: '#ff7a5a', align: 'right', spacing: '2px', alpha: clamp(this.comboT, 0, 1) });
    }

    // --- bottom: magazine ---
    const mw = MAG * 16;
    const mx = vw / 2 - mw / 2;
    for (let i = 0; i < MAG; i++) {
      const x = mx + i * 16;
      ctx.save();
      ctx.fillStyle = i < this.mag ? '#e8b54a' : 'rgba(244,242,234,0.13)';
      ctx.fillRect(x, vh - 40, 10, 20);
      ctx.restore();
    }
    if (this.reloadT > 0) {
      this.text(ctx, 'RELOADING', vw / 2, vh - 52, { size: 12, color: '#ffd36a', align: 'center', spacing: '3px', alpha: 0.6 + Math.sin(t * 10) * 0.3 });
    } else if (this.mag === 0) {
      this.text(ctx, 'R TO RELOAD', vw / 2, vh - 52, { size: 12, color: '#ff8f6a', align: 'center', spacing: '3px', alpha: 0.6 + Math.sin(t * 8) * 0.3 });
    } else {
      this.text(ctx, 'RIFLE — ONE IN THE CHAMBER', vw / 2, vh - 52, { size: 10, color: '#6b6f7d', align: 'center', spacing: '2px' });
    }
    this.text(ctx, 'DAISY IS INSIDE', 26, vh - 24, { size: 10, color: '#ff9ab8', spacing: '2px', alpha: 0.75 });
    this.text(ctx, 'ESC — BACK TO THE LOBBY', vw - 26, vh - 24, { size: 10, color: '#6b6f7d', align: 'right', spacing: '2px' });

    // Banner.
    if (this.banner) {
      const b = this.banner;
      const k = clamp(b.t / b.max, 0, 1);
      const a = k > 0.85 ? (1 - k) / 0.15 : Math.min(1, k / 0.3);
      ctx.save();
      ctx.globalAlpha = a;
      this.text(ctx, b.title, vw / 2, vh * 0.3, { size: 40, color: '#f4f2ea', align: 'center', spacing: '7px' });
      this.text(ctx, b.sub, vw / 2, vh * 0.3 + 30, { size: 13, color: '#e8b54a', align: 'center', spacing: '2px' });
      ctx.restore();
    }

    // End cards.
    if (this.phase === 'over' || this.phase === 'done') {
      const done = this.phase === 'done';
      this.veil(ctx, vw, vh, 0.72);
      const k = clamp(this.phaseT / 0.6, 0, 1);
      ctx.save();
      ctx.globalAlpha = k;
      this.text(ctx, done ? 'JOB COMPLETE' : 'THE JOB BIT BACK', vw / 2, vh / 2 - 92, {
        size: 44, color: done ? '#f2d98a' : '#f4f2ea', align: 'center', spacing: '7px',
      });
      this.text(ctx, done ? 'the Continental is quiet again' : 'they got the tracker', vw / 2, vh / 2 - 60, {
        size: 13, color: done ? '#8d1f24' : '#8d1f24', align: 'center', spacing: '3px',
      });
      const rows: [string, string][] = [
        ['SCORE', String(this.score)],
        ['BEST', String(this.best)],
        ['WAVES', `${done ? WAVES.length : this.waveIndex + 1} / ${WAVES.length}`],
        ['YOUR KILLS', String(this.kills - this.daisyKills)],
        ['DAISY\u2019S KILLS', String(this.daisyKills)],
        ['BEST GUN KATA', `×${this.bestCombo}`],
      ];
      rows.forEach(([label, val], i) => {
        const y = vh / 2 - 16 + i * 26;
        this.text(ctx, label, vw / 2 - 160, y, { size: 13, color: '#9aa0ad', spacing: '2px' });
        this.text(ctx, val, vw / 2 + 160, y, { size: 15, color: '#e8e6df', align: 'right', spacing: '1px' });
      });
      if (this.phaseT > 0.7) {
        const pulse = 0.5 + Math.sin(this.phaseT * 3) * 0.35;
        this.text(ctx, done ? 'ANY KEY — RUN IT AGAIN' : 'ANY KEY — BACK TO THE LOBBY', vw / 2, vh / 2 + 178, {
          size: 14, color: '#f2d98a', align: 'center', spacing: '4px', alpha: pulse,
        });
      }
      ctx.restore();
    }
  }

  private veil(ctx: CanvasRenderingContext2D, vw: number, vh: number, a: number) {
    ctx.save();
    ctx.fillStyle = `rgba(6,7,11,${a})`;
    ctx.fillRect(0, 0, vw, vh);
    ctx.restore();
  }

  private text(
    ctx: CanvasRenderingContext2D, str: string, x: number, y: number,
    opts: { size?: number; color?: string; align?: CanvasTextAlign; weight?: string; spacing?: string; alpha?: number } = {},
  ) {
    ctx.save();
    ctx.font = `${opts.weight ?? '700'} ${opts.size ?? 16}px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`;
    ctx.textAlign = opts.align ?? 'left';
    ctx.textBaseline = 'alphabetic';
    if (opts.spacing) {
      (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = opts.spacing;
    }
    ctx.globalAlpha = opts.alpha ?? 1;
    ctx.fillStyle = opts.color ?? '#e8e6df';
    ctx.fillText(str, x, y);
    if (opts.spacing) (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '0px';
    ctx.restore();
  }
}

// --- small colour helpers -----------------------------------------------------

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(clamp(((n >> 16) & 255) * k, 0, 255));
  const g = Math.round(clamp(((n >> 8) & 255) * k, 0, 255));
  const b = Math.round(clamp((n & 255) * k, 0, 255));
  return `rgb(${r},${g},${b})`;
}

function withA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function biomeAccent(c: number, f: number): string {
  const accents = ['#5a4130', '#6e3636', '#3f5a45', '#8a6a3a'];
  return accents[(c + f) % accents.length];
}