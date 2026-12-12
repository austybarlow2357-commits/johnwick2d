/**
 * THE JOB — the run, rebuilt in three.js.
 *
 * Not a tower invented for the occasion: the actual rooms of the run you
 * just played, laid side by side in one long cutaway, each one a real box
 * built from its real props and its real furniture. You are outside, on the
 * street, with a rifle and the whole facade in one glance. Daisy is inside,
 * doing what corgis do. The hosts come in through the doors; you put them
 * down through the open fronts while she works the rooms.
 *
 * The camera is a fixed, slightly drifting perspective. Everything else —
 * enemies, daisy, tracers, blood — is cheap geometry and 2D sprites.
 */

import * as THREE from 'three';
import { TAU, clamp, damp } from '../core/math.js';
import type { Input } from '../core/input.js';
import type { Audio } from '../core/audio.js';
import type { Room } from './types.js';
import { BIOMES, ENEMIES } from '../data/palette.js';
import type { Biome, EnemyKind, Prop, Suit } from './types.js';
import { drawCorgi, drawHumanoid } from '../render/characters.js';

export type SnipeResult = 'title' | 'retry';

interface SEnemy {
  id: number;
  kind: EnemyKind;
  room: number;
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
  /** World position, updated every frame for hit tests and tracers. */
  wx: number;
  wy: number;
  wz: number;
  aware: boolean;
  nextRoom?: number;
  body?: THREE.Group;
  ghost?: THREE.Group;
  sprite?: THREE.Sprite;
}

interface RoomView {
  group: THREE.Group;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Doors on the side walls, in world z. */
  doors: number[];
  lights: THREE.PointLight[];
  lightPhases: number[];
  /** The weather inside: only snow rooms carry one. */
  snow?: { pts: THREE.Points; vel: Float32Array; phase: Float32Array };
  /** The weather inside: only sand rooms carry one. */
  sand?: { pts: THREE.Points; vel: Float32Array; phase: Float32Array };
}

interface Tracer {
  a: THREE.Vector3;
  b: THREE.Vector3;
  t: number;
  max: number;
  color: string;
  width: number;
  mesh?: THREE.Mesh;
}

const COLS = 3;

/** The game's own rng — a mulberry-style LCG — for a stable skyline. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const RW = 240; // world units across
const RD = 170; // depth into the screen
const RH = 150; // floor to ceiling
const GAP = 26;
const MAG = 6;
const RELOAD_T = 1.25;
const BOLT_T = 0.42;
/** Espresso: the bolt cycles faster and the hand is quicker. */
const BOLT_FAST = 0.3;
const RELOAD_FAST = 0.95;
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
  private seed: number;
  private audio: Audio;
  private rooms: Room[];
  private t = 0;
  private phaseT = 0;

  // --- three -----------------------------------------------------------------
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private roomViews: RoomView[] = [];
  /** The same weather, but over the whole city. */
  private citySnow: { pts: THREE.Points; vel: Float32Array; phase: Float32Array } | null = null;
  /** City-wide blowing sand on a caravanserai floor. */
  private citySand: { pts: THREE.Points; vel: Float32Array; phase: Float32Array } | null = null;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private camBase = new THREE.Vector3();
  private camLook = new THREE.Vector3();

  // --- actors ------------------------------------------------------------------
  private enemies: SEnemy[] = [];
  private daisy = { room: 1, u: 0.5, d: 0.5, tu: 0.5, td: 0.5, moving: false, fade: 0, fadeTo: -1, barkCd: 4, biteCd: 0, t: 0, wx: 0, wz: 0, sprite: null as THREE.Sprite | null };
  private nextId = 1;

  // --- the tracker ---------------------------------------------------------------
  hp = 6;
  maxHp = 6;
  mag = MAG;
  private boltT = 0;
  private reloadT = 0;
  private recoil = 0;
  private hurtFlash = 0;
  private shake = 0;

  // --- score -----------------------------------------------------------------------
  score = 0;
  best = 0;
  /** True when this job beat the stored best. */
  newBest = false;
  kills = 0;
  daisyKills = 0;
  combo = 0;
  private comboT = 0;
  /** Espresso seconds left on the tracker's hands. */
  private espressoT = 0;
  /** The cup-served toast, seconds. */
  private espressoToast = 0;
  bestCombo = 0;

  // --- waves ------------------------------------------------------------------------
  waveIndex = 0;
  private queue: { kind: EnemyKind; delay: number }[] = [];
  private interT = 0;
  private banner: { title: string; sub: string; t: number; max: number } | null = null;

  // --- effects ------------------------------------------------------------------------
  private tracers: Tracer[] = [];
  private hitMark = 0;
  private killMark = 0;
  private firePrev = false;
  private disposed = false;

  constructor(seed: number, input: Input, audio: Audio, rooms: Room[]) {
    this.input = input;
    this.audio = audio;
    this.seed = seed;
    this.rooms = rooms.slice(0, COLS);
    while (this.rooms.length < COLS) {
      // The run was shorter than the diorama: loop what there is.
      this.rooms.push(rooms[this.rooms.length % Math.max(1, rooms.length)]);
    }
    this.best = Number(localStorage.getItem('continental-job-best') ?? 0) || 0;
    this.camera = new THREE.PerspectiveCamera(46, 16 / 9, 1, 4000);
    this.banner = { title: 'THE JOB', sub: 'the night you just worked — three rooms at a time', t: 2.6, max: 2.6 };

    this.buildWorld();
    // A couple of hosts already inside when you arrive.
    this.spawnEnemy('rusher', 1);
    this.spawnEnemy('flanker', 0);
    this.daisy.room = 1;
    this.startWave(0);
  }

  // --------------------------------------------------------------------------
  // world building — the actual rooms, side by side, cutaway fronts
  // --------------------------------------------------------------------------

  private buildWorld() {
    const canvas = document.getElementById('job3d') as HTMLCanvasElement | null;
    if (canvas) {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    }
    const scene = this.scene;
    scene.fog = new THREE.Fog(0x0a0c16, 700, 1600);

    // Camera: down on the pavement, looking up into the cutaway rooms — the
    // street-level angle that shows both the hosts and the skyline.
    const totalW = COLS * RW + (COLS - 1) * GAP;
    this.camBase.set(0, RH * 0.5, 520);
    this.camLook.set(0, RH * 0.62, -RD * 0.4);
    this.camera.position.copy(this.camBase);

    // Night sky, one big gradient dome.
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(1500, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {},
        vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `
          varying vec3 vP;
          void main(){
            float h = clamp(vP.y / 1500.0 * 0.5 + 0.5, 0.0, 1.0);
            vec3 top = vec3(0.027, 0.035, 0.07);
            vec3 mid = vec3(0.05, 0.066, 0.125);
            vec3 hor = vec3(0.08, 0.1, 0.17);
            vec3 c = h > 0.55 ? mix(mid, top, (h - 0.55) / 0.45) : mix(hor, mid, h / 0.55);
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    );
    scene.add(sky);

    // Stars.
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(360 * 3);
    for (let i = 0; i < 360; i++) {
      const a = Math.random() * TAU;
      const y = 200 + Math.random() * 900;
      const rr = 1200 + Math.random() * 200;
      starPos[i * 3] = Math.cos(a) * rr;
      starPos[i * 3 + 1] = y;
      starPos[i * 3 + 2] = Math.sin(a) * rr - 400;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xdde4ff, size: 2.2, sizeAttenuation: false, fog: false })));

    // Moon.
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(26, 20, 20),
      new THREE.MeshBasicMaterial({ color: 0xece8d8, fog: false }),
    );
    moon.position.set(560, 620, -900);
    scene.add(moon);

    // Ambient: dim blue night, with a warm key so interiors read.
    scene.add(new THREE.AmbientLight(0x4d5878, 1.9));
    const key = new THREE.DirectionalLight(0xffe2b0, 1.15);
    key.position.set(-200, 500, 400);
    scene.add(key);

    // The street: wet asphalt out in front.
    const street = new THREE.Mesh(
      new THREE.PlaneGeometry(3000, 1400),
      new THREE.MeshLambertMaterial({ color: 0x14121c }),
    );
    street.rotation.x = -Math.PI / 2;
    street.position.set(0, -1, 350);
    scene.add(street);

    // Distant skyline — dark boxes with lit windows, both sides of the road.
    const rnd = rng(this.seed || 1);
    // (seeded rng — the skyline is a backdrop, not a promise)
    const cityMat = new THREE.MeshLambertMaterial({ color: 0x0c0f1c });
    const winMat = new THREE.MeshBasicMaterial({ color: 0xe8b54a });
    for (let i = 0; i < 26; i++) {
      const w = 60 + rnd() * 120;
      const h = 120 + rnd() * 420;
      const x = (rnd() - 0.5) * 2600;
      const z = -500 - rnd() * 600;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), cityMat);
      b.position.set(x, h / 2, z);
      scene.add(b);
      // A few lit windows per building.
      const n = Math.floor(rnd() * 10);
      for (let k = 0; k < n; k++) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(6, 8), winMat);
        win.position.set(x + (rnd() - 0.5) * w * 0.8, 20 + rnd() * (h - 40), z + w / 2 + 0.5);
        scene.add(win);
      }
    }

    // Street lamps in front of the facade. Never dead centre — the middle
    // room is the one the camera frames, and a pole through it splits the
    // whole shot in half. Four lamps, flanking.
    for (const lx of [-680, -340, 340, 680]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3, 120, 6), new THREE.MeshLambertMaterial({ color: 0x241f2e }));
      post.position.set(lx, 60, 300);
      scene.add(post);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(6, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffdca0 }));
      bulb.position.set(lx, 122, 300);
      scene.add(bulb);
      const lamp = new THREE.PointLight(0xffcf90, 0.7, 420, 1.6);
      lamp.position.set(lx, 118, 300);
      scene.add(lamp);
    }

    // The rooms themselves.
    this.rooms.forEach((room, i) => this.buildRoom(room, i, totalW));

    // A Venetian floor snows over the whole city, not just the rooms. So does
    // a caravanserai floor — the sand blows across the whole skyline.
    if (this.rooms.every((r) => r.biome.weather === 'snow' || r.biome.weather === 'sand')) {
      const sand = this.rooms.every((r) => r.biome.weather === 'sand');
      const n = sand ? 500 : 420;
      const pos = new Float32Array(n * 3);
      const vel = new Float32Array(n);
      const phase = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        pos[i * 3] = (Math.random() - 0.5) * (totalW + 700);
        pos[i * 3 + 1] = Math.random() * (RH + 240);
        pos[i * 3 + 2] = -RD + Math.random() * (RD + 420);
        vel[i] = sand ? 90 + Math.random() * 130 : 34 + Math.random() * 52;
        phase[i] = Math.random() * TAU;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          color: sand ? 0xe6c88a : 0xe8eefc,
          size: sand ? 2.0 : 2.6,
          sizeAttenuation: true,
          transparent: true,
          opacity: sand ? 0.6 : 0.7,
          depthWrite: false,
        }),
      );
      this.scene.add(pts);
      if (sand) this.citySand = { pts, vel, phase };
      else this.citySnow = { pts, vel, phase };
    }

    // Cornice + sign over the middle.
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(totalW * 0.5, 26, 10),
      new THREE.MeshLambertMaterial({ color: 0x241f2b }),
    );
    sign.position.set(0, RH + 34, RD * 0 + 6);
    scene.add(sign);
    const signGlow = new THREE.Mesh(
      new THREE.BoxGeometry(totalW * 0.46, 14, 2),
      new THREE.MeshBasicMaterial({ color: 0xffd68c }),
    );
    signGlow.position.set(0, RH + 34, 12);
    scene.add(signGlow);
    // Entrance canopy under the middle room.
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(120, 8, 46),
      new THREE.MeshLambertMaterial({ color: 0x241f2b }),
    );
    canopy.position.set(0, RH - 16, 24);
    scene.add(canopy);
  }

  private buildRoom(room: Room, index: number, totalW: number) {
    const g = new THREE.Group();
    const x1 = -totalW / 2 + index * (RW + GAP) + RW;
    const x0 = x1 - RW;
    g.position.set((x0 + x1) / 2, 0, -RD / 2);
    this.scene.add(g);

    const biome = room.biome;
    const wallMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(biome.wall) });
    const wallDark = new THREE.MeshLambertMaterial({ color: new THREE.Color(biome.wall).multiplyScalar(0.7) });
    const floorMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(biome.floorB) });
    const trimMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(biome.wood) });
    const view: RoomView = { group: g, x0, x1, z0: -RD, z1: 0, doors: [], lights: [], lightPhases: [] };

    const box = (
      mat: THREE.Material, w: number, h: number, d: number,
      x: number, y: number, z: number,
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      g.add(m);
      return m;
    };
    const cx = RW / 2; // group-local centre

    // Back wall, side walls, floor, ceiling. The front is open to the street.
    box(wallMat, RW + 14, RH + 14, 12, cx, RH / 2, -RD + 6);
    box(wallDark, 12, RH + 14, RD, 6, RH / 2, -RD / 2);
    box(wallDark, 12, RH + 14, RD, RW - 6, RH / 2, -RD / 2);
    box(floorMat, RW, 8, RD, cx, -4, -RD / 2);
    box(wallMat, RW + 14, 10, RD, cx, RH + 5, -RD / 2);
    // Wainscot on the back wall — the house has taste.
    box(trimMat, RW - 20, 26, 4, cx, 13, -RD + 14);
    // Baseboard light strip so the floor reads.
    box(new THREE.MeshBasicMaterial({ color: new THREE.Color(biome.lightColor).multiplyScalar(0.35) }), RW - 30, 2, 3, cx, 27, -RD + 15);

    // Floor texture hint: a runner rug in the biome's accent.
    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(RW * 0.46, RD * 0.5),
      new THREE.MeshLambertMaterial({ color: new THREE.Color(biome.accent).multiplyScalar(0.55) }),
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(cx, 0.6, -RD * 0.52);
    g.add(rug);

    // Doorways: the real rooms' doors become actual openings in the side walls.
    const doorZs: number[] = [];
    for (const d of room.doors) {
      // Map the door's position along its wall to a z on this room's side walls.
      let sideZ: number;
      if (d.side === 'w') sideZ = (d.y / room.h) * RD;
      else if (d.side === 'e') sideZ = (d.y / room.h) * RD;
      else if (d.side === 'n') sideZ = RD * 0.25;
      else sideZ = RD * 0.75;
      sideZ = RD - sideZ; // group z runs 0 (front) .. -RD (back)
      doorZs.push(sideZ);
      // A door frame + light in the back wall where the door was.
      const dx = d.side === 'w' ? 26 : d.side === 'e' ? RW - 26 : (d.x / room.w) * RW;
      const dz = d.side === 'n' || d.side === 's' ? -RD + 13 : sideZ;
      const frame = box(trimMat, d.side === 'n' || d.side === 's' ? 64 : 10, 96, d.side === 'n' || d.side === 's' ? 8 : 64, dx, 48, dz);
      frame.material = trimMat;
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(d.side === 'n' || d.side === 's' ? 48 : 0.1, 80),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(biome.lightColor), transparent: true, opacity: 0.25 }),
      );
      if (d.side === 'w' || d.side === 'e') {
        glow.rotation.y = Math.PI / 2;
        glow.scale.x = 48;
        glow.position.set(dx + (d.side === 'w' ? 6 : -6), 46, dz);
      } else {
        glow.position.set(dx, 46, dz + 7);
      }
      g.add(glow);
    }
    view.doors = doorZs;

    // The real props of the real room, scaled into the diorama.
    const sx = RW / room.w;
    const sz = RD / room.h;
    for (const p of room.props) {
      if (p.dead) continue;
      this.buildProp(g, p, sx, sz, biome);
    }

    // A warm light inside each room — the one that flickers.
    const light = new THREE.PointLight(new THREE.Color(biome.lightColor), 1.9, RW * 2.2, 1.3);
    light.position.set(cx, RH - 24, -RD * 0.45);
    g.add(light);
    view.lights.push(light);
    view.lightPhases.push(Math.random() * TAU);

    // Snow rooms snow indoors too: the cutaway is open to the sky. Sand rooms
    // blow sand indoors instead — fast, horizontal, and it never settles.
    if (biome.weather === 'snow' || biome.weather === 'sand') {
      const sand = biome.weather === 'sand';
      const n = sand ? 160 : 140;
      const pos = new Float32Array(n * 3);
      const vel = new Float32Array(n);
      const phase = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        pos[i * 3] = (Math.random() - 0.5) * (RW - 16);
        pos[i * 3 + 1] = Math.random() * RH;
        pos[i * 3 + 2] = (Math.random() - 0.5) * (RD - 16);
        vel[i] = sand ? 60 + Math.random() * 90 : 26 + Math.random() * 40;
        phase[i] = Math.random() * TAU;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          color: sand ? 0xe6c88a : 0xe8eefc,
          size: sand ? 2.6 : 3.4,
          sizeAttenuation: true,
          transparent: true,
          opacity: sand ? 0.7 : 0.85,
          depthWrite: false,
        }),
      );
      g.add(pts);
      if (sand) view.sand = { pts, vel, phase };
      else view.snow = { pts, vel, phase };
    }

    this.roomViews.push(view);
  }

  /** A prop from the 2D room, rebuilt as boxes. Heights mirror the 2D render. */
  private buildProp(g: THREE.Group, p: Prop, sx: number, sz: number, biome: Biome) {
    const w = Math.max(10, p.w * sx);
    const d = Math.max(10, p.h * sz);
    const h = Math.max(8, p.height);
    const x = (p.x / 1) * sx; // group-local: room coords are already 0..w
    const z = -p.y * sz;
    const local = new THREE.Group();
    local.position.set(x - RW / 2, 0, z + RD / 2);
    // Wait — group origin is the room's left-front corner after positioning? No:
    // buildRoom positioned g at the room centre; prop x is 0..room.w, so offset
    // by -RW/2 to centre, and z: room y 0..h maps to 0..-RD in group space.
    local.position.set((p.x * sx) - RW / 2, 0, -(p.y * sz));

    const tint = new THREE.Color(p.tint || biome.wood);
    const mat = new THREE.MeshLambertMaterial({ color: tint });
    const dark = new THREE.MeshLambertMaterial({ color: tint.clone().multiplyScalar(0.65) });

    const add = (m: THREE.Mesh) => local.add(m);
    const box = (mm: THREE.Material, bw: number, bh: number, bd: number, bx: number, by: number, bz: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mm);
      m.position.set(bx, by, bz);
      add(m);
    };

    switch (p.kind) {
      case 'wall':
        box(mat, w, h, d, 0, h / 2, 0);
        break;
      case 'pillar': {
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, h, 10), mat);
        cyl.position.y = h / 2;
        add(cyl);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(w / 2 + 5, w / 2 + 5, 8, 10), dark);
        cap.position.y = h;
        add(cap);
        break;
      }
      case 'table':
      case 'desk':
      case 'counter':
        box(mat, w, 8, d, 0, h - 4, 0);
        box(dark, w * 0.86, h - 8, d * 0.8, 0, (h - 8) / 2, 0);
        break;
      case 'stool': {
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, h, 8), mat);
        cyl.position.y = h / 2;
        add(cyl);
        break;
      }
      case 'sofa':
        box(mat, w, h * 0.6, d, 0, h * 0.3, 0);
        box(dark, w, h * 0.55, d * 0.32, 0, h * 0.75, -d * 0.34);
        break;
      case 'crate':
        box(mat, w, h, d, 0, h / 2, 0);
        break;
      case 'barrel': {
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, h, 10), mat);
        cyl.position.y = h / 2;
        add(cyl);
        break;
      }
      case 'plant': {
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.4, w * 0.3, h * 0.5, 8), dark);
        pot.position.y = h * 0.25;
        add(pot);
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(w * 0.6, h * 1.6, 7), new THREE.MeshLambertMaterial({ color: 0x3f5a45 }));
        leaf.position.y = h + h * 0.5;
        add(leaf);
        break;
      }
      case 'chandelier': {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 40, 6), dark);
        stem.position.y = RH - 20;
        add(stem);
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(w / 2, 3, 6, 14),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(biome.lightColor) }),
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = RH - 42;
        add(ring);
        break;
      }
      case 'sign': {
        const panel = new THREE.Mesh(
          new THREE.BoxGeometry(w, h * 0.6, 6),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(biome.accent) }),
        );
        panel.position.y = h + 20;
        add(panel);
        break;
      }
      case 'mirror':
        box(mat, w, h, 5, 0, h / 2 + 10, 0);
        box(new THREE.MeshBasicMaterial({ color: 0x2c3444 }), w - 10, h - 12, 5.5, 0, h / 2 + 10, 0.5);
        break;
      case 'statue': {
        const base = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.4, d), dark);
        base.position.y = h * 0.2;
        add(base);
        const fig = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.28, w * 0.4, h * 0.8, 8), mat);
        fig.position.y = h * 0.4 + h * 0.4;
        add(fig);
        break;
      }
      case 'piano':
        box(mat, w, h, d, 0, h / 2, 0);
        box(dark, w * 0.7, h * 0.5, d * 0.7, 0, h + h * 0.2, 0);
        break;
      case 'car':
        box(mat, w, h * 0.62, d, 0, h * 0.36, 0);
        box(dark, w * 0.55, h * 0.5, d * 0.86, -w * 0.06, h * 0.85, 0);
        break;
      case 'railing':
        box(mat, w, 4, d, 0, h, 0);
        for (let i = 0; i <= 4; i++) {
          box(dark, 3, h, 3, -w / 2 + (w / 4) * i, h / 2, 0);
        }
        break;
      default:
        box(mat, w, h, d, 0, h / 2, 0);
    }
    g.add(local);
  }

  // --------------------------------------------------------------------------
  // actor sprites — the same 2D characters, drawn to canvases and billboards
  // --------------------------------------------------------------------------

  private spriteFor(kind: EnemyKind | 'john' | 'corgi', suit: Suit | null, gun: 'pistol' | 'shotgun' | 'rifle' | 'smg' | 'none', flash = 0): THREE.Sprite {
    const c = document.createElement('canvas');
    const S = 140;
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d')!;
    if (kind === 'corgi') {
      drawCorgi(ctx, S / 2, S * 0.72, Math.PI / 2, 0, false);
    } else {
      drawHumanoid(ctx, {
        x: S / 2, y: S * 0.72, aim: Math.PI / 2, face: Math.PI / 2, r: 26,
        suit: suit ?? BIOMES[0].suits[0],
        blood: 0, kind, gun, firing: 0, walkPhase: 0, moving: false,
        flash, rim: '#cfe0ff', shadow: false,
      });
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sprite.scale.set(64, 64, 1);
    return sprite;
  }

  // --------------------------------------------------------------------------
  // spawning and waves
  // --------------------------------------------------------------------------

  private spawnEnemy(kind: EnemyKind, roomIndex: number) {
    const def = ENEMIES[kind];
    // Daisies take the middle rooms; the brutes get the wide ones.
    if (kind === 'shield' || kind === 'sniper') {
      roomIndex = 1;
    } else if (kind === 'brute') {
      roomIndex = 0;
    }
    const e: SEnemy = {
      id: this.nextId++,
      kind,
      room: clamp(roomIndex, 0, this.roomViews.length - 1),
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
      suit: BIOMES[0].suits[(this.nextId + kind.length) % BIOMES[0].suits.length],
      weapon: def.weapon,
      walkPhase: Math.random() * 10,
      wx: 0, wy: 0, wz: 0,
      aware: false,
    };
    this.makeEnemyVisuals(e);
    this.enemies.push(e);
    return e;
  }

  private makeEnemyVisuals(e: SEnemy) {
    const big = e.kind === 'brute' || e.kind === 'boss' ? 1.3 : 1;
    e.sprite = this.spriteFor(e.kind, e.suit, e.weapon);
    e.sprite.scale.set(58 * big, 58 * big, 1);
    this.scene.add(e.sprite);
    // A ghost body under him: a dark capsule that reads as a person in shadow.
    e.ghost = new THREE.Group();
    const bodyMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(e.suit.jacket).multiplyScalar(0.8) });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(9 * big, 26 * big, 4, 8), bodyMat);
    body.position.y = 26 * big;
    const head = new THREE.Mesh(new THREE.SphereGeometry(8 * big, 10, 10), new THREE.MeshLambertMaterial({ color: new THREE.Color(e.suit.skin) }));
    head.position.y = 52 * big;
    e.ghost.add(body, head);
    this.scene.add(e.ghost);
    e.body = e.ghost;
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
    for (const tr of this.tracers) tr.t += dt;
    this.tracers = this.tracers.filter((tr) => tr.t < tr.max);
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
      const click = inp.wasPressed('Mouse0') || inp.btnPressed('dash');
      if ((this.phaseT > 0.7 && inp.anyPressed()) || click) {
        this.audio.ui();
        return this.phase === 'done' ? 'retry' : 'title';
      }
      return null;
    }

    if (inp.wasPressed('Escape')) {
      this.audio.ui(false);
      return 'title';
    }

    // --- shooting ------------------------------------------------------------
    const wantFire = inp.btn('fire') && !this.firePrev;
    this.firePrev = inp.btn('fire');
    const wantReload = inp.wasPressed('KeyR') || inp.btnPressed('reload');

    if (this.boltT > 0) this.boltT -= dt;
    if (this.espressoT > 0) this.espressoT = Math.max(0, this.espressoT - dt);
    if (this.espressoToast > 0) this.espressoToast = Math.max(0, this.espressoToast - dt);
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        this.mag = MAG;
        this.audio.reload(false);
      }
    }
    if (wantReload && this.reloadT <= 0 && this.mag < MAG) {
      this.reloadT = this.espressoT > 0 ? RELOAD_FAST : RELOAD_T;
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

    this.updateEnemies(dt);
    this.updateDaisy(dt);
    this.updateWaves(dt);
    this.updateSnow(dt);

    if (this.hp <= 0 && this.phase === 'play') {
      this.phase = 'over';
      this.phaseT = 0;
      this.audio.death();
      this.saveBest();
    }

    // The camera drifts, and the shot shakes it.
    const cam = this.camera;
    cam.position.x = this.camBase.x + Math.sin(this.t * 0.13) * 6 + (Math.random() - 0.5) * this.shake;
    cam.position.y = this.camBase.y + Math.cos(this.t * 0.11) * 4 + (Math.random() - 0.5) * this.shake;
    cam.position.z = this.camBase.z;
    cam.lookAt(this.camLook);

    this.render();
    return null;
  }

  /** Resize the 3D canvas to whatever the main canvas is. */
  resize(vw: number, vh: number) {
    this.lastVw = vw;
    this.lastVh = vh;
    if (this.renderer) {
      const dpr = this.renderer.getPixelRatio() || 1;
      this.renderer.setSize(Math.round(vw * dpr), Math.round(vh * dpr), false);
      this.camera.aspect = vw / vh;
      this.camera.updateProjectionMatrix();
    }
  }

  private saveBest() {
    if (this.score > this.best) {
      this.best = this.score;
      this.newBest = true;
      localStorage.setItem('continental-job-best', String(this.best));
    }
  }

  /** Ray from the crosshair through the scene; returns the hit point on the z-plane of the aim. */
  private aimPoint(): THREE.Vector3 {
    this.ndc.set((this.input.px / Math.max(1, this.lastVw)) * 2 - 1, -(this.input.py / Math.max(1, this.lastVh)) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const dir = this.raycaster.ray.direction;
    const o = this.raycaster.ray.origin;
    // Intersect the mid-room plane.
    const t = (-RD * 0.45 - o.z) / (dir.z || -1);
    return new THREE.Vector3(o.x + dir.x * t, o.y + dir.y * t, -RD * 0.45);
  }

  private shoot() {
    this.mag--;
    if (this.espressoT > 0) this.espressoT = Math.min(this.espressoT + 10, 24);
    this.boltT = this.espressoT > 0 ? BOLT_FAST : BOLT_T;
    this.recoil = 1;
    this.shake = Math.max(this.shake, 3.4);
    this.audio.shot('rifle');

    const aim = this.aimPoint();

    // Hit test against live enemies in world space.
    let best: SEnemy | null = null;
    let bd = 1e9;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(aim.x - e.wx, aim.y - (e.wy + 30));
      if (d < 46 && d < bd) {
        bd = d;
        best = e;
      }
    }

    const muzzle = new THREE.Vector3(this.lastVw * 0.76 > 0 ? 120 : 120, 40, 240);
    if (best) {
      this.tracers.push({ a: muzzle, b: new THREE.Vector3(best.wx, best.wy + 30, best.wz), t: 0, max: 0.14, color: '#ffe9b8', width: 2.6 });
      this.hitMark = 1;
      this.hurtEnemy(best, SHOT_DMG, false);
      // Railgun flavour: the round keeps going through whoever is behind them.
      for (const o of this.enemies) {
        if (o === best || !o.alive || o.room !== best.room) continue;
        if (Math.abs(o.wx - best.wx) < 70 && Math.abs(o.wz - best.wz) < 40) {
          this.tracers.push({ a: new THREE.Vector3(best.wx, best.wy + 30, best.wz), b: new THREE.Vector3(o.wx, o.wy + 30, o.wz), t: 0, max: 0.12, color: '#ffd98a', width: 1.8 });
          this.hurtEnemy(o, SHOT_DMG * 0.5, false);
          break;
        }
      }
    } else {
      this.tracers.push({ a: muzzle, b: aim, t: 0, max: 0.12, color: '#ffe9b8', width: 2 });
    }

    if (this.mag === 0 && this.reloadT <= 0) {
      this.reloadT = this.espressoT > 0 ? RELOAD_FAST : RELOAD_T;
      this.audio.reload(true);
    }
  }

  private hurtEnemy(e: SEnemy, dmg: number, byDaisy: boolean) {
    e.hp -= dmg;
    e.hitFlash = 1;
    e.td = clamp(e.td + 0.16, 0, 1); // knocked back into the room
    e.aware = true;
    if (e.hitFlash > 0.9) this.audio.hit();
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
      this.killMark = 1;
      this.audio.kill();
      this.shake = Math.max(this.shake, byDaisy ? 2 : 4);
    }
  }

  private roomPos(room: number, u: number, d: number) {
    const v = this.roomViews[room];
    return { x: v.x0 + u * (v.x1 - v.x0), z: -(d) * RD };
  }

  /** Snow indoors: each flake falls on its own speed and sways on its own
   * sine, and the top of the room hands it back down. */
  private updateSnow(dt: number) {
    const t = this.t;
    for (const v of this.roomViews) {
      const s = v.snow;
      if (!s) continue;
      const attr = s.pts.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < s.vel.length; i++) {
        arr[i * 3 + 1] -= s.vel[i] * dt;
        arr[i * 3] += Math.sin(t * 0.9 + s.phase[i]) * dt * 7;
        if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] = RH;
      }
      attr.needsUpdate = true;
    }
    // Sand rooms blow sand indoors instead: fast, horizontal, never settling.
    for (const v of this.roomViews) {
      const s = v.sand;
      if (!s) continue;
      const attr = s.pts.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < s.vel.length; i++) {
        arr[i * 3] += s.vel[i] * dt;
        arr[i * 3 + 1] += Math.sin(t * 2.4 + s.phase[i]) * dt * 30;
        if (arr[i * 3] > (RW - 16) / 2) arr[i * 3] = -(RW - 16) / 2;
        if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] = RH;
        if (arr[i * 3 + 1] > RH) arr[i * 3 + 1] = 0;
      }
      attr.needsUpdate = true;
    }
    // And over the city: the whole night snows when the floor is Venetian —
    // and the whole skyline blows sand when it is a caravanserai floor.
    const c = this.citySnow;
    if (c) {
      const attr = c.pts.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < c.vel.length; i++) {
        arr[i * 3 + 1] -= c.vel[i] * dt;
        arr[i * 3] += Math.sin(t * 0.7 + c.phase[i]) * dt * 9;
        if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] = RH + 240;
      }
      attr.needsUpdate = true;
    }
    const cs = this.citySand;
    if (cs) {
      const attr = cs.pts.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < cs.vel.length; i++) {
        // Sand blows: fast, sideways, and it never falls straight.
        arr[i * 3] += cs.vel[i] * dt;
        arr[i * 3 + 1] -= cs.vel[i] * 0.16 * dt;
        arr[i * 3 + 1] += Math.sin(t * 2.2 + cs.phase[i]) * dt * 26;
        if (arr[i * 3] > (COLS * RW + (COLS - 1) * GAP + 700) / 2) arr[i * 3] = -(COLS * RW + (COLS - 1) * GAP + 700) / 2;
        if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] = RH + 240;
      }
      attr.needsUpdate = true;
    }
  }

  private updateEnemies(dt: number) {
    for (const e of this.enemies) {
      if (!e.alive) {
        e.deathT = Math.min(1, e.deathT + dt * 3);
        if (e.sprite) (e.sprite.material as THREE.SpriteMaterial).opacity = 1 - e.deathT;
        if (e.ghost) e.ghost.position.y = -e.deathT * 30;
        continue;
      }
      if (e.hitFlash > 0) e.hitFlash -= dt * 5;
      e.walkPhase += dt * 11;

      if (e.state === 'enter') {
        e.t -= dt;
        e.d = damp(e.d, e.td, 4, dt);
        if (e.t <= 0 && Math.abs(e.d - e.td) < 0.08) e.state = 'walk';
      } else if (e.state === 'aim') {
        e.t -= dt;
        e.aware = true;
        if (e.t <= 0) {
          e.state = 'walk';
          this.enemyShoot(e);
          e.fireCd = 2.2 + Math.random() * 2.6;
        }
      } else if (e.state === 'lunge') {
        e.t -= dt;
        if (e.t <= 0) e.state = 'walk';
      } else {
        // --- walk -------------------------------------------------------------
        if (e.fireCd > 0) e.fireCd -= dt;
        const du = e.tu - e.u;
        const dd = e.td - e.d;
        const m = Math.hypot(du, dd);
        if (m > 0.02) {
          const sp = e.speed * (e.kind === 'rusher' || e.kind === 'brute' ? 1.5 : 1);
          e.u += (du / m) * sp * dt;
          e.d += (dd / m) * sp * dt;
          e.walkPhase += dt * 4;
        } else {
          e.t -= dt;
          if (e.t <= 0) {
            e.t = 0.6 + Math.random() * 1.8;
            if (Math.random() < 0.3) {
              // Head for a side door and slip into the next room.
              const dir = e.room === 0 ? 1 : e.room === this.roomViews.length - 1 ? -1 : Math.random() < 0.5 ? -1 : 1;
              e.nextRoom = e.room + dir;
              e.tu = dir < 0 ? 0.04 : 0.96;
              e.td = 0.4 + Math.random() * 0.3;
            } else {
              e.tu = 0.15 + Math.random() * 0.7;
              e.td = 0.2 + Math.random() * 0.6;
            }
          }
        }
        // Crossing a doorway.
        if (e.nextRoom !== undefined && Math.abs(e.u - (e.nextRoom > e.room ? 0.96 : 0.04)) < 0.03) {
          e.room = clamp(e.nextRoom, 0, this.roomViews.length - 1);
          e.u = e.nextRoom > e.room ? 0.94 : 0.06;
          e.nextRoom = undefined;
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
          if (Math.random() < 0.5) this.hurtTracker(1);
        }
      }

      const wp = this.roomPos(e.room, e.u, e.d);
      e.wx = wp.x;
      e.wz = wp.z;
      e.wy = 0;
      if (e.sprite) {
        e.sprite.position.set(e.wx, 34, e.wz);
        // A lunge lifts him toward the glass.
        if (e.state === 'lunge') e.sprite.position.z += 26;
        // Flash the silhouette when hit — the whole sprite goes white.
        const flash = clamp(e.hitFlash, 0, 1);
        const mat = e.sprite.material as THREE.SpriteMaterial;
        mat.color.setRGB(1 + flash * 2.2, 1 + flash * 2.2, 1 + flash * 2.2);
      }
      if (e.ghost) e.ghost.position.set(e.wx, 0, e.wz);
    }
    // Cull long-dead bodies.
    this.enemies = this.enemies.filter((e) => {
      if (e.alive || e.deathT < 1) return true;
      if (e.sprite) this.scene.remove(e.sprite);
      if (e.ghost) this.scene.remove(e.ghost);
      return false;
    });
  }

  private enemyShoot(e: SEnemy) {
    const from = new THREE.Vector3(e.wx, 34, e.wz);
    const to = new THREE.Vector3((Math.random() - 0.5) * 500, 40 + Math.random() * 60, 320);
    this.tracers.push({ a: from, b: to, t: 0, max: 0.16, color: '#ff9a6a', width: 2.2 });
    this.audio.shot(e.kind === 'sniper' ? 'rifle' : e.kind === 'shotgunner' ? 'shotgun' : 'enemy');
    const hitChance = e.kind === 'sniper' ? 0.62 : e.kind === 'shotgunner' ? 0.4 : 0.45;
    if (Math.random() < hitChance) this.hurtTracker(1);
  }

  private hurtTracker(_dmg: number) {
    this.hp -= 1;
    this.hurtFlash = 1;
    this.shake = Math.max(this.shake, 6);
    this.audio.hurt();
  }

  private updateDaisy(dt: number) {
    const dz = this.daisy;
    dz.t += dt;
    if (dz.barkCd > 0) dz.barkCd -= dt;
    if (dz.biteCd > 0) dz.biteCd -= dt;

    // Fade transition between rooms (the door between them).
    if (dz.fadeTo >= 0) {
      dz.fade -= dt * 3.2;
      if (dz.fade <= 0) {
        dz.fade = 0;
        dz.room = clamp(dz.fadeTo, 0, this.roomViews.length - 1);
        dz.fadeTo = -1;
      }
      return;
    }

    const here = this.enemies.filter((e) => e.alive && e.room === dz.room);
    if (here.length) {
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
    } else {
      // No one here: find a room with company and take the door.
      let target = -1;
      let bestN = 0;
      for (const a of [dz.room - 1, dz.room + 1]) {
        if (a < 0 || a >= this.roomViews.length) continue;
        const n = this.enemies.filter((e) => e.alive && e.room === a).length;
        if (n > bestN) {
          bestN = n;
          target = a;
        }
      }
      if (target >= 0) {
        const edgeU = target < dz.room ? 0.08 : 0.92;
        const du = edgeU - dz.u;
        const dd = 0.7 - dz.d;
        const m = Math.hypot(du, dd);
        if (m > 0.04) {
          dz.u += (du / m) * 0.5 * dt;
          dz.d += (dd / m) * 0.5 * dt;
        } else {
          dz.fadeTo = target;
          dz.fade = 1;
          dz.u = target < dz.room ? 0.9 : 0.1;
          dz.d = 0.7;
        }
      } else {
        dz.moving = true;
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
    }

    const wp = this.roomPos(dz.room, dz.u, dz.d);
    dz.wx = wp.x;
    dz.wz = wp.z;
    if (dz.sprite) {
      dz.sprite.position.set(dz.wx, 16, dz.wz);
      dz.sprite.material.opacity = dz.fadeTo >= 0 ? dz.fade : 1;
    }
  }

  private updateWaves(dt: number) {
    if (this.phase !== 'play') return;
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      q.delay -= dt;
      if (q.delay <= 0) {
        this.spawnEnemy(q.kind, Math.floor(Math.random() * this.roomViews.length));
        this.queue.splice(i, 1);
      }
    }
    const liveCount = this.enemies.filter((e) => e.alive).length;
    if (this.queue.length === 0 && liveCount === 0) {
      this.interT += dt;
      if (this.interT > 1.6) {
        this.interT = 0;
        // The room owes you a cup: every cleared wave serves an espresso.
        this.espressoT = Math.min(this.espressoT + 12, 24);
        this.espressoToast = 2.4;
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

  private render() {
    const r = this.renderer;
    if (!r) return;
    // Flicker the room lights — the house is old.
    for (const v of this.roomViews) {
      for (let i = 0; i < v.lights.length; i++) {
        const ph = v.lightPhases[i];
        v.lights[i].intensity = 1.7 + Math.sin(this.t * 2.4 + ph) * 0.14 + (Math.sin(this.t * 17 + ph) > 0.96 ? -0.4 : 0);
      }
    }
    // Tracers as thin glowing boxes between their endpoints.
    for (const tr of this.tracers) {
      if (!tr.mesh) {
        const mid = tr.a.clone().lerp(tr.b, 0.5);
        const len = tr.a.distanceTo(tr.b);
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(len, tr.width * 1.4, tr.width * 1.4),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(tr.color), transparent: true }),
        );
        mesh.position.copy(mid);
        mesh.lookAt(tr.b);
        this.scene.add(mesh);
        tr.mesh = mesh;
      }
      tr.mesh.material = tr.mesh.material as THREE.Material & { opacity: number };
      (tr.mesh.material as THREE.Material & { opacity: number }).opacity = 1 - tr.t / tr.max;
    }
    this.tracers = this.tracers.filter((tr) => {
      if (tr.t < tr.max) return true;
      if (tr.mesh) this.scene.remove(tr.mesh);
      return false;
    });
    r.render(this.scene, this.camera);
  }


  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer?.dispose();
  }

  // --------------------------------------------------------------------------
  // 2D overlay — rifle, crosshair, HUD (drawn on the main canvas over the 3D)
  // --------------------------------------------------------------------------

  private lastVw = 1280;
  private lastVh = 720;

  draw(ctx: CanvasRenderingContext2D, vw: number, vh: number) {
    this.resize(vw, vh);
    const t = this.t;

    // Hurt vignette.
    if (this.hurtFlash > 0) {
      const g = ctx.createRadialGradient(vw / 2, vh / 2, vh * 0.3, vw / 2, vh / 2, vh * 0.75);
      g.addColorStop(0, 'rgba(141,31,36,0)');
      g.addColorStop(1, `rgba(141,31,36,${0.5 * this.hurtFlash})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, vw, vh);
    }
    // Espresso: the world goes a shade quicker — a cool tint at the edges.
    if (this.espressoT > 0) {
      const g = ctx.createRadialGradient(vw / 2, vh / 2, vh * 0.34, vw / 2, vh / 2, vh * 0.8);
      g.addColorStop(0, 'rgba(143,214,230,0)');
      g.addColorStop(1, 'rgba(143,214,230,0.14)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, vw, vh);
    }

    // Daisy's own sprite — the canvas one is only made once, at construction.
    if (!this.daisy.sprite) this.daisy.sprite = this.spriteFor('corgi', null, 'none');
    {
      const dz = this.daisy;
      const wp = this.roomPos(dz.room, dz.u, dz.d);
      dz.wx = wp.x;
      dz.wz = wp.z;
      this.daisy.sprite.position.set(dz.wx, 15, dz.wz);
      (this.daisy.sprite.material as THREE.SpriteMaterial).opacity = dz.fadeTo >= 0 ? dz.fade : 1;
      if (!this.scene.getObjectById(this.daisy.sprite.id)) this.scene.add(this.daisy.sprite);
    }

    this.drawRifle(ctx, vw, vh);
    this.drawHud(ctx, vw, vh, t);
  }

  private drawRifle(ctx: CanvasRenderingContext2D, vw: number, vh: number) {
    const ax = vw * 0.76;
    const ay = vh + 26;
    const a = Math.atan2(this.input.py - ay, this.input.px - ax);
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(a);
    const rec = this.recoil * 10;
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
    ctx.fillRect(60 - rec, -12, 26, 6);
    if (this.boltT > 0) {
      const k = Math.sin((1 - this.boltT / BOLT_T) * Math.PI);
      ctx.fillStyle = '#4a4358';
      ctx.fillRect(30 - rec + k * 18, -4, 16, 8);
    }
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

    this.text(ctx, 'THE TRACKER', 26, 38, { size: 12, color: '#9aa0ad', spacing: '2px' });
    for (let i = 0; i < this.maxHp; i++) {
      const x = 26 + i * 20;
      ctx.save();
      ctx.translate(x + 7, 56);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = i < this.hp ? '#8d1f24' : 'rgba(244,242,234,0.14)';
      ctx.fillRect(-6, -6, 12, 12);
      ctx.restore();
    }

    this.text(ctx, `SCORE ${this.score}`, vw - 26, 38, { size: 15, color: '#f2d98a', align: 'right', spacing: '1px' });
    this.text(ctx, `BEST ${this.best}  ·  WAVE ${Math.min(this.waveIndex + 1, WAVES.length)}/${WAVES.length}  ·  KILLS ${this.kills}`, vw - 26, 60, {
      size: 11, color: '#9aa0ad', align: 'right', spacing: '1px',
    });
    if (this.combo >= 2) {
      this.text(ctx, `GUN KATA ×${this.combo}`, vw - 26, 84, { size: 14, color: '#ff7a5a', align: 'right', spacing: '2px', alpha: clamp(this.comboT, 0, 1) });
    }

    const mw = MAG * 16;
    const mx = vw / 2 - mw / 2;
    for (let i = 0; i < MAG; i++) {
      ctx.save();
      ctx.fillStyle = i < this.mag ? '#e8b54a' : 'rgba(244,242,234,0.13)';
      ctx.fillRect(mx + i * 16, vh - 40, 10, 20);
      ctx.restore();
    }
    if (this.reloadT > 0) {
      this.text(ctx, 'RELOADING', vw / 2, vh - 52, { size: 12, color: '#ffd36a', align: 'center', spacing: '3px', alpha: 0.6 + Math.sin(t * 10) * 0.3 });
    } else if (this.mag === 0) {
      this.text(ctx, 'R TO RELOAD', vw / 2, vh - 52, { size: 12, color: '#ff8f6a', align: 'center', spacing: '3px', alpha: 0.6 + Math.sin(t * 8) * 0.3 });
    } else {
      this.text(ctx, 'RIFLE — ONE IN THE CHAMBER', vw / 2, vh - 52, { size: 10, color: '#6b6f7d', align: 'center', spacing: '2px' });
    }
    if (this.espressoT > 0) {
      this.text(ctx, `THE ESPRESSO  fast hands  ${Math.ceil(this.espressoT)}s`, vw / 2, vh - 68, { size: 11, color: '#8fd6e6', align: 'center', spacing: '2px' });
    }
    if (this.espressoToast > 0) {
      this.text(ctx, 'THE ESPRESSO — a cup, for clearing the room', vw / 2, vh * 0.42, {
        size: 15, color: '#8fd6e6', align: 'center', spacing: '3px',
        alpha: clamp(this.espressoToast / 0.6, 0, 1),
      });
    }
    this.text(ctx, 'DAISY IS INSIDE', 26, vh - 24, { size: 10, color: '#ff9ab8', spacing: '2px', alpha: 0.75 });
    this.text(ctx, 'ESC — BACK TO THE LOBBY', vw - 26, vh - 24, { size: 10, color: '#6b6f7d', align: 'right', spacing: '2px' });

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

    if (this.phase === 'over' || this.phase === 'done') {
      const done = this.phase === 'done';
      ctx.save();
      ctx.fillStyle = 'rgba(6,7,11,0.72)';
      ctx.fillRect(0, 0, vw, vh);
      const k = clamp(this.phaseT / 0.6, 0, 1);
      ctx.globalAlpha = k;
      this.text(ctx, done ? 'JOB COMPLETE' : 'THE JOB BIT BACK', vw / 2, vh / 2 - 92, {
        size: 44, color: done ? '#f2d98a' : '#f4f2ea', align: 'center', spacing: '7px',
      });
      this.text(ctx, done ? 'the night is filed and forgotten' : 'they got the tracker', vw / 2, vh / 2 - 60, {
        size: 13, color: '#8d1f24', align: 'center', spacing: '3px',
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
      if (this.newBest) {
        const pulse = 0.7 + Math.sin(this.phaseT * 4) * 0.3;
        this.text(ctx, '★ NEW BEST ★', vw / 2, vh / 2 + 146, {
          size: 22, color: '#f2d98a', align: 'center', spacing: '6px', alpha: pulse,
        });
      }
      if (this.phaseT > 0.7) {
        const pulse = 0.5 + Math.sin(this.phaseT * 3) * 0.35;
        this.text(ctx, done ? 'ANY KEY — RUN IT AGAIN' : 'ANY KEY — BACK TO THE LOBBY', vw / 2, vh / 2 + 178, {
          size: 14, color: '#f2d98a', align: 'center', spacing: '4px', alpha: pulse,
        });
      }
      ctx.restore();
    }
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