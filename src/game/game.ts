import type {
  Bullet, Enemy, EnemyKind, Pickup, PlayerState, Prop, Room, Suit,
} from './types.js';
import { TAU, angleTo, angDiff, approachAngle, clamp, damp, dampAngle, dist2, formatSeed, hashString } from '../core/math.js';
import { Camera } from '../core/camera.js';
import { Input } from '../core/input.js';
import { Audio } from '../core/audio.js';
import { DecalLayer } from '../render/decals.js';
import { glow } from '../render/lighting.js';
import { drawProp, propShadow, roundRect, themedDoor, makeFloorCanvas } from '../render/props.js';
import { drawCorgi, drawCorpse, drawHumanoid, drawShadow } from '../render/characters.js';
import { ENEMIES, JOHN, BOSS_CYCLE } from '../data/palette.js';
import { STARTER_WEAPON, WEAPONS, WEAPON_POOL, makeWeapon } from './weapons.js';
import {
  attachmentById, attachmentTag, dropGunFor, gearById, gearFor,
  pickMods, randomGun, weaponStats,
} from './loot.js';
import { generateRoom } from './roomgen.js';
import { FX } from './fx.js';
import { SnipeJob } from './snipe.js';
import { clampToRoom, circleRect, propAt, rayHitProp, resolveCircleProps } from './physics.js';

export type GameState = 'title' | 'playing' | 'paused' | 'gameover' | 'snipe' | 'dying' | 'trophies';

interface Glow {
  x: number;
  y: number;
  r: number;
  color: string;
  a: number;
}

interface Mods {
  speed: number;
  dashCd: number;
  comboWindow: number;
  focusMax: number;
  iframes: number;
}

/** Keep a list of things found short — the HUD only ever shows the tail. */
function pushKit(list: string[], id: string) {
  list.push(id);
  if (list.length > 8) list.splice(0, list.length - 8);
}

const DIFFS = [
  { id: 'professional', name: 'PROFESSIONAL', hp: 0.82, dmg: 0.72, budget: 0.85, score: 0.8 },
  { id: 'baba-yaga', name: 'BABA YAGA', hp: 1, dmg: 1, budget: 1, score: 1 },
  { id: 'excommunicado', name: 'EXCOMMUNICADO', hp: 1.28, dmg: 1.3, budget: 1.25, score: 1.3 },
];

/** Multi-kill callouts, John Wick style. */
const STREAK_TITLES = ['DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'RAMPAGE', 'OVERKILL', 'GODLIKE', 'LEGENDARY'];

/** Trophies: things the arena remembers between runs. */
const ACHIEVEMENTS = [
  { id: 'first-blood', name: 'FIRST BLOOD', sub: 'the first of many' },
  { id: 'double', name: 'DOUBLE TROUBLE', sub: 'two in the same breath' },
  { id: 'boss', name: 'THE CLEANER', sub: 'the mop has been answered' },
  { id: 'kane', name: 'DEAF AND DANGEROUS', sub: 'kane, put down' },
  { id: 'winston', name: 'THE MANAGER SIGNS', sub: 'winston, down' },
  { id: 'ronin', name: 'BLADE QUIETED', sub: "the ronin's last duel" },
  { id: 'tonic', name: 'THE TONIC', sub: 'eight seconds of heavy hands' },
  { id: 'espresso', name: 'THE ESPRESSO', sub: 'fast hands, twelve seconds' },
  { id: 'katana', name: 'THE BLADE', sub: 'the whip is retired' },
  { id: 'arsenal', name: 'THE ARMOURER', sub: 'five guns in the kit, ever' },
  { id: 'flawless', name: 'NOT A HAIR OUT OF PLACE', sub: 'a room cleared untouched' },
  { id: 'professional', name: 'PROFESSIONAL', sub: 'a room cleared on professional' },
  { id: 'deeper', name: 'DEEPER', sub: 'the second floor is yours' },
  { id: 'kills-100', name: 'ONE HUNDRED', sub: 'a hundred career kills' },
  { id: 'kills-500', name: 'FIVE HUNDRED', sub: 'five hundred career kills' },
  { id: 'kata-10', name: 'GUN KATA ×10', sub: 'ten in one breath' },
  { id: 'regular', name: 'A REGULAR', sub: 'ten runs at the Continental' },
  { id: 'gilded', name: 'THE GOLD ROOM', sub: 'everything it holds is worth more' },
  { id: 'venice', name: 'THE DOWRY', sub: 'venice, and its snow' },
  { id: 'parry', name: 'THE PARRY', sub: 'the blade answers lead' },
  { id: 'holds', name: 'THE SUIT HOLDS', sub: 'one half-breath left' },
  { id: 'sands', name: 'THE CARAVAN', sub: 'sand in the colonnade' },
  { id: 'daisy', name: 'THE DOG', sub: 'one bark, one room turned' },
];

/** Each boss wears his own suit. */
const BOSS_SUITS: Record<string, Suit> = {
  boss: { jacket: '#0f1015', shirt: '#f4f5f8', tie: '#c9a24a', hair: '#14131a', skin: '#d2a071', accent: '#e8b54a', hat: 'fedora' },
  kane: { jacket: '#1a1c23', shirt: '#e8e9ee', tie: '#3a3f4d', hair: '#2a2622', skin: '#c99a6c', accent: '#dfe6f2', hat: 'none' },
  winston: { jacket: '#23262e', shirt: '#f2f3f7', tie: '#c9a24a', hair: '#8f9299', skin: '#d2a071', accent: '#e8b54a', hat: 'none' },
  // The sentinel: slate on slate, with a copper accent so he reads against
  // every biome.
  sentinel: { jacket: '#2c2f38', shirt: '#9aa0ad', tie: '#c07a3a', hair: '#1c1a18', skin: '#c99a6c', accent: '#c07a3a', hat: 'none' },
};

function segCircle(
  x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, r: number,
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((cx - x0) * dx + (cy - y0) * dy) / len2;
  t = clamp(t, 0, 1);
  const px = x0 + dx * t;
  const py = y0 + dy * t;
  return dist2(px, py, cx, cy) <= r * r;
}

export class Game {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  dpr = 1;
  vw = 0;
  vh = 0;

  input = new Input(document.body);
  camera = new Camera();
  audio = new Audio();
  fx = new FX();
  decals: DecalLayer | null = null;
  /** Footprint cadence in the snow: distance walked and which foot next. */
  footDist = 0;
  footSide = 1;
  /** Sand-dust timing: how long since the last puff behind his heels. */
  dustT = 0;
  /** Daisy's paw prints: distance walked and which paw next. */
  dogFootDist = 0;
  dogFootSide = 1;
  /** The dash-echo clock: the suit leaves ghosts behind it. */
  private dashGhostT = 0;
  /** The wraith's veil clock: the blink leaves a pale echo behind it. */
  private wraithGhostT = 0;
  /** The shop dog on the title screen: where she is, and which way she walks. */
  private titleDogX = -80;
  private titleDogFace = 1;

  state: GameState = 'title';
  /** The 3D tower job, when it is running. */
  snipe: SnipeJob | null = null;
  /** Title menu: 0 = the run, 1 = the job. */
  menuIndex = 0;
  /** Which title button the pointer is over, for hover styling. -1 = none. */
  menuHover = -1;
  /** Master volume 0..1, saved to localStorage. */
  volume = 0.85;

  // --- run ------------------------------------------------------------------
  seed = 1;
  seedText = '';
  diffIndex = 1;
  roomIndex = 0;
  room: Room;
  player: PlayerState;
  enemies: Enemy[] = [];
  bullets: Bullet[] = [];
  pickups: Pickup[] = [];
  /** The gun on the floor that G would pick up, if the player is standing on it. */
  armedGun: Pickup | null = null;
  /** Whether a gun has already hit the floor in this room — the last-kill
   *  guarantee only fires when the room still owes you one. */
  roomGunDropped = false;
  mods: Mods = { speed: 1, dashCd: 1, comboWindow: 1, focusMax: 1, iframes: 1 };
  /** Everything found this run, for the end-of-run card. */
  kit: { guns: string[]; mods: string[]; gear: string[] } = { guns: [], mods: [], gear: [] };
  /** Where the way out is, once the room is clear. */
  exit: { x: number; y: number; t: number; dx: number; dy: number; side: 'n' | 's' | 'e' | 'w' } | null = null;
  exitDwell = 0;
  /**
   * How far the last shot carried: 1 for an unsuppressed gun, lower with a
   * suppressor fitted. Enemies turn and re-fire more slowly while it is down.
   */
  playerNoise = 1;
  moveNoise = 0;
  /** The angle of the way out while the room is clear — the guide arrow rides it. */
  exitAngle: number | null = null;
  /** How loud the player currently is, for the ears: 0 crouched or still, 1 walking. */
  hasDaisy = false;
  daisy = { x: 0, y: 0, face: 0, barkCd: 6, t: 0 };

  score = 0;
  kills = 0;
  combo = 0;
  comboT = 0;
  /** Shots the blade has knocked aside this run. */
  parries = 0;
  /** Barks the dog has landed this run, for the ledger. */
  barks = 0;
  /** The suit holds: one hit that would kill leaves you at 1 instead. */
  saves = 1;
  /** The one marker is owed once per run, however many it drops. */
  usedMarker = false;
  bestCombo = 0;
  markers = 1;
  roomsCleared = 0;
  runTime = 0;
  /** How long the current room has been his problem. */
  roomT = 0;
  best = 0;
  /** True when the run that just ended beat the stored best. */
  newBest = false;
  /** Lifetime totals across every run, persisted so the arena remembers you. */
  careerRuns = 0;
  /** Rooms cleared without taking a single hit, across every run. */
  careerGhost = 0;
  careerKills = 0;
  careerDeepest = 0;
  /** The longest gun kata ever chained, across every run. */
  careerBestKata = 0;

  // --- timing ---------------------------------------------------------------
  hitStop = 0;
  timeScale = 1;
  slowT = 0;
  slowScale = 1;
  private lastT = 0;
  private rafId = 0;
  running = false;

  // --- ui -------------------------------------------------------------------
  banner: { title: string; sub: string; t: number; max: number } | null = null;
  grade: { letter: string; t: number } | null = null;
  /** Multi-kill callout: DOUBLE KILL, TRIPLE KILL… */
  streak: { title: string; t: number; max: number } | null = null;
  /** The kill feed: the last few names that fell, newest first. */
  killFeed: { name: string; t: number }[] = [];
  private streakN = 0;
  private streakT = 0;
  /** THE TONIC: seconds of ×1.5 damage left on the clock. */
  tonicT = 0;
  /** The espresso: fast hands. Stacks to 24, never past. */
  espressoT = 0;
  /** The thimble: what a parry is worth in the kata. */
  parryValue = 1;
  /** Trophies won, across every run. */
  ach = new Set<string>();
  private achToasts: { name: string; sub: string; t: number; max: number }[] = [];
  private gunsEver = new Set<string>();
  gameOverT = 0;
  /** The beat between the suit falling and the screen: slow motion, no input. */
  dyingT = 0;
  /** The title footer line: tap it (or press T) to see the trophy shelf. */
  private trophyHit: { x: number; y: number; w: number; h: number } | null = null;
  /** Seconds left on the "seed link copied" confirmation. */
  private seedCopiedT = 0;
  /** The game-over link home: tap it (or press ESC) to return to the title. */
  private goTitleHit: { x: number; y: number; w: number; h: number } | null = null;
  /** Where the trophy shelf was opened from, so closing it lands back there. */
  private shelfFrom: 'title' | 'paused' = 'title';
  /** Seconds of orbital pan over the fallen suit on the game-over screen. */
  private goDriftT = 0;
  /** The death sentence, earned: who ended the run and how. */
  private causeText = '';
  /** The difficulty's own words for the same ending. */
  private causeSub = '';
  /** Fade-from-black on every state change; '' means "not initialised yet". */
  private fadeT = 0;
  private fadeState = '';
  /** The room-to-room fade: out to black, swap at the peak, back in.
   *  A deadline on the real clock — a throttled tab must not stretch it. */
  private roomFadeEnd = 0;
  private roomSwap = false;

  private get roomFadeT(): number {
    return this.roomFadeEnd <= 0 ? 0 : Math.max(0, (this.roomFadeEnd - performance.now()) / 1000);
  }
  titleT = 0;
  muted = false;
  glows: Glow[] = [];

  private nextId = 1;
  private firePrev = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // Transparent from the start: in 2D the draw() paints the night-black
    // backdrop itself; in THE JOB the canvas is a HUD layer over the 3D world.
    this.ctx = canvas.getContext('2d', { alpha: true })!;
    this.player = this.makePlayer();
    this.room = generateRoom(0, 12345);
    this.resize();
    window.addEventListener('resize', () => this.resize());

    const params = new URLSearchParams(location.search);
    const seedParam = params.get('seed');
    this.seed = seedParam ? hashString(seedParam) : (Math.floor(Math.random() * 1e9) >>> 0);
    this.seedText = seedParam ?? formatSeed(this.seed);
    this.careerRuns = Number(localStorage.getItem('baba-yaga-runs') ?? 0) || 0;
    this.careerGhost = Number(localStorage.getItem('baba-yaga-ghost') ?? 0) || 0;
    this.careerKills = Number(localStorage.getItem('baba-yaga-kills') ?? 0) || 0;
    this.careerDeepest = Number(localStorage.getItem('baba-yaga-deepest') ?? 0) || 0;
    this.careerBestKata = Number(localStorage.getItem('baba-yaga-kata') ?? 0) || 0;
    // Trophies and the armoury ledger survive every run between them.
    try {
      for (const id of JSON.parse(localStorage.getItem('baba-yaga-ach') ?? '[]')) this.ach.add(String(id));
    } catch { /* a broken save simply starts empty */ }
    try {
      for (const id of JSON.parse(localStorage.getItem('baba-yaga-guns') ?? '[]')) this.gunsEver.add(String(id));
    } catch { /* same */ }
    const savedDiff = Number(localStorage.getItem('baba-yaga-diff') ?? NaN);
    if (Number.isInteger(savedDiff) && savedDiff >= 0 && savedDiff < DIFFS.length) this.diffIndex = savedDiff;
    // The record is kept per difficulty: the multiplier must not muddy it.
    this.best = this.loadBest(this.diffIndex);
    const savedVol = Number(localStorage.getItem('baba-yaga-vol') ?? NaN);
    if (Number.isFinite(savedVol)) {
      this.volume = clamp(savedVol, 0, 1);
      this.audio.volume = this.volume;
    }

    this.newRun(this.seed, true);
    this.state = 'title';
    if (params.get('auto')) {
      this.state = 'playing';
      this.audio.started = true;
      this.audio.startMusic();
      this.banner = { title: 'ROOM 1', sub: this.room.name, t: 2.2, max: 2.2 };
    }
    if (params.get('mode') === 'snipe') this.startSnipe();

    canvas.addEventListener('pointerdown', () => {
      this.audio.resume();
      if (!this.audio.muted) this.audio.started = true;
    });
    window.addEventListener('keydown', () => this.audio.resume(), { once: true });

    this.fx.onShellSettle = (x, y, a) => this.decals?.shell(x, y, a);
  }

  // --------------------------------------------------------------------------
  // setup
  // --------------------------------------------------------------------------

  private makePlayer(): PlayerState {
    return {
      x: 0, y: 0, vx: 0, vy: 0, r: 17,
      aim: 0, face: 0,
      hp: 100, maxHp: 100, speed: 245,
      weapons: [makeWeapon(STARTER_WEAPON)],
      slot: 0,
      fireCd: 0, reloadT: 0, reloadTotal: 0,
      dashT: 0, dashCd: 0, dashDirX: 1, dashDirY: 0,
      iFrames: 0, hitFlash: 0,
      meleeT: 0, meleeCd: 0, meleeAngle: 0, meleeKind: 'knife', sweepCd: 0,
      recoil: 0, firing: 0,
      kills: 0, alive: true,
      focus: 3, focusActive: false,
      invulnTell: 0, walkPhase: 0, muzzle: 0,
      meleeHit: false,
      crouch: false, crouchT: 0, moveNoise: 0,
      katana: false,
      launchedT: 0, launchedDirX: 1, launchedDirY: 0, launchedHit: false,
    };
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.vw = Math.max(320, rect.width || window.innerWidth);
    this.vh = Math.max(240, rect.height || window.innerHeight);
    this.canvas.width = Math.floor(this.vw * this.dpr);
    this.canvas.height = Math.floor(this.vh * this.dpr);
    this.camera.resize(this.vw, this.vh);
    if (!this.input.hasPointer) {
      this.input.px = this.vw / 2 + 140;
      this.input.py = this.vh / 2;
    }
  }

  newRun(seed: number, quiet = false) {
    this.seed = seed >>> 0;
    this.seedText = formatSeed(this.seed);
    this.roomIndex = 0;
    this.score = 0;
    this.kills = 0;
    this.combo = 0;
    this.parries = 0;
    this.barks = 0;
    this.saves = 1;
    this.usedMarker = false;
    this.comboT = 0;
    this.bestCombo = 0;
    this.roomsCleared = 0;
    this.runTime = 0;
    this.newBest = false;
    this.markers = 1;
    this.hasDaisy = false;
    this.kit = { guns: [], mods: [], gear: [] };
    this.exit = null;
    this.exitDwell = 0;
    this.playerNoise = 1;
    this.mods = { speed: 1, dashCd: 1, comboWindow: 1, focusMax: 1, iframes: 1 };
    this.player = this.makePlayer();
    this.bullets.length = 0;
    this.pickups.length = 0;
    this.enemies.length = 0;
    this.fx.clear();
    this.grade = null;
    this.banner = null;
    this.streak = null;
    this.killFeed.length = 0;
    this.streakN = 0;
    this.streakT = 0;
    this.tonicT = 0;
    this.espressoT = 0;
    this.parryValue = 1;
    this.gameOverT = 0;
    this.goDriftT = 0;
    this.newRoom(quiet);
    if (!quiet) this.state = 'playing';
  }

  newRoom(quiet = false) {
    const d = DIFFS[this.diffIndex];
    this.room = generateRoom(this.roomIndex, this.seed, d.budget);
    this.roomT = 0;
    const r = this.room;
    // Each biome gets its own key and tempo: the score travels with him.
    this.audio.setBiome(r.biome.id);
    if (r.gilded) this.unlock('gilded');
    if (r.biome.id === 'venice') this.unlock('venice');
    if (r.biome.id === 'sands') this.unlock('sands');
    this.decals = new DecalLayer(r.w, r.h, (this.seed + this.roomIndex * 31) >>> 0);
    this.footDist = 0;
    this.footSide = 1;
    this.dustT = 0;
    this.camera.setRoom(r.w, r.h);
    this.player.x = r.w / 2;
    this.player.y = r.h / 2;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.alive = true;
    this.player.iFrames = 1.2;
    this.player.reloadT = 0;
    this.daisy.x = this.player.x - 40;
    this.daisy.y = this.player.y + 30;
    this.enemies.length = 0;
    this.bullets.length = 0;
    this.pickups.length = 0;
    this.roomGunDropped = false;
    this.exit = null;
    this.exitDwell = 0;
    this.fx.clear();
    this.combo = 0;
    this.comboT = 0;
    this.streakN = 0;
    this.streakT = 0;
    if (!quiet) {
      this.banner = {
        title: r.isBoss ? `FLOOR ${r.floor}` : `ROOM ${this.roomIndex + 1}`,
        sub: r.name + (r.gilded ? '  ·  GILDED' : ''),
        t: 2.4,
        max: 2.4,
      };
    }
  }

  /** Re-bakes the current room's floor plate — used when textures land late. */
  rebakeRoom() {
    const r = this.room;
    if (!r) return;
    r.floorCanvas = makeFloorCanvas(
      r.biome, r.w, r.h, (this.seed + this.roomIndex) >>> 0,
      r.doors, r.outdoor, r.zones, r.props, r.gaps,
    );
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastT = performance.now();
    const tick = (t: number) => {
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.max(0, Math.min(0.05, (t - this.lastT) / 1000));
      this.lastT = t;
      this.frame(dt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  dispose() {
    cancelAnimationFrame(this.rafId);
    this.running = false;
  }

  // --------------------------------------------------------------------------
  // main loop
  // --------------------------------------------------------------------------

  private frame(rawDt: number) {
    const dt = rawDt;

    // Global keys that work in every state.
    if (this.input.consumePressed('KeyM') || this.input.consumeBtn('mute')) {
      this.muted = !this.muted;
      this.audio.setMuted(this.muted);
    }
    if (this.input.consumePressed('Comma')) {
      this.setVolume(this.volume - 0.05);
      this.audio.ui();
    }
    if (this.input.consumePressed('Period')) {
      this.setVolume(this.volume + 0.05);
      this.audio.ui();
    }

    // State changes fade in from black instead of hard-cutting.
    if (this.state !== this.fadeState) {
      this.fadeState = this.state;
      this.fadeT = 0.4;
    }
    this.fadeT = Math.max(0, this.fadeT - dt);
    // The room fade only belongs to a live run. Paused keeps its pending
    // swap: the clock runs on, so resuming finishes the transition at once.
    if (this.state === 'title' || this.state === 'gameover') {
      this.roomFadeEnd = 0;
      this.roomSwap = false;
    }
    // Trophy callouts tick in every state: career ones land at game over.
    if (this.achToasts.length) {
      for (const t of this.achToasts) t.t -= dt;
      this.achToasts = this.achToasts.filter((t) => t.t > 0);
    }

    switch (this.state) {
      case 'title': this.updateTitle(dt); break;
      case 'playing': this.updatePlaying(dt); break;
      case 'paused': this.updatePaused(dt); break;
      case 'gameover': this.updateGameOver(dt); break;
      case 'dying': this.updateDying(dt); break;
      case 'trophies': this.updateTrophies(dt); break;
      case 'snipe': this.updateSnipe(dt); break;
    }

    this.draw();
    this.input.endFrame();
  }

  private updateTitle(dt: number) {
    this.titleT += dt;
    // The shop dog walks the title edge: back and forth along the bottom, at
    // a pace that never quite catches the player's eye.
    this.titleDogX += 46 * dt * this.titleDogFace;
    if (this.titleDogX > this.vw - 40) this.titleDogFace = -1;
    if (this.titleDogX < 40) this.titleDogFace = 1;
    if (this.seedCopiedT > 0) this.seedCopiedT = Math.max(0, this.seedCopiedT - dt);
    this.camera.update(dt, { x: this.player.x, y: this.player.y });
    this.camera.setZoomBias(Math.sin(this.titleT * 0.3) * 0.02);
    this.fx.update(dt);
    this.daisy.t += dt;
    if (this.input.wasPressed('Digit1')) { this.diffIndex = 0; this.saveDiff(); }
    if (this.input.wasPressed('Digit2')) { this.diffIndex = 1; this.saveDiff(); }
    if (this.input.wasPressed('Digit3')) { this.diffIndex = 2; this.saveDiff(); }

    // The shelf: T opens it, or a tap on the footer line under the buttons.
    if (this.input.wasPressed('KeyT')) {
      this.audio.ui();
      this.shelfFrom = 'title';
      this.state = 'trophies';
      return;
    }
    // The seed link: S puts this room's URL on the clipboard, seed and all.
    if (this.input.wasPressed('KeyS')) {
      const url = `${location.origin}${location.pathname}?seed=${this.seedText}`;
      if (navigator.clipboard) navigator.clipboard.writeText(url).catch(() => { /* denied: the text is on screen anyway */ });
      this.seedCopiedT = 2.4;
      this.audio.ui();
      return;
    }
    const th = this.trophyHit;
    if (
      th && (this.input.wasPressed('Mouse0') || this.input.tapped) &&
      this.input.px >= th.x && this.input.px <= th.x + th.w &&
      this.input.py >= th.y && this.input.py <= th.y + th.h
    ) {
      this.audio.ui();
      this.state = 'trophies';
      return;
    }

    // --- volume: drag the slider, or , and . step it (handled globally) ---
    const grab = this.volumeGrab();
    const dragging = grab !== null && (this.input.btn('fire') || this.input.tapped);
    if (dragging) {
      this.setVolume(grab);
      this.audio.ui();
    }

    const nav =
      this.input.wasPressed('ArrowUp') || this.input.wasPressed('ArrowDown') ||
      this.input.wasPressed('KeyW') || this.input.wasPressed('KeyS') ||
      this.input.wasPressed('Tab');
    if (nav) {
      this.menuIndex = this.menuIndex === 0 ? 1 : 0;
      this.audio.ui();
    }
    const quiet =
      nav ||
      this.input.wasPressed('Digit1') || this.input.wasPressed('Digit2') || this.input.wasPressed('Digit3') ||
      this.input.wasPressed('KeyM') || this.input.wasPressed('KeyJ') ||
      this.input.wasPressed('Comma') || this.input.wasPressed('Period');

    // The buttons: the pointer hovers one, and a click or tap picks it outright.
    // And when the pointer rests on a button, it owns the keyboard choice too:
    // the arrows move the highlight there, and ENTER picks what is highlighted.
    // Nobody has to guess which of two inputs the next keypress belongs to.
    const btns = this.titleButtons();
    this.menuHover = -1;
    for (let i = 0; i < btns.length; i++) {
      const b = btns[i];
      if (this.input.px >= b.x && this.input.px <= b.x + b.w && this.input.py >= b.y && this.input.py <= b.y + b.h) {
        this.menuHover = i;
      }
    }
    if (this.menuHover >= 0) {
      const nav =
        this.input.wasPressed('ArrowUp') || this.input.wasPressed('ArrowDown') ||
        this.input.wasPressed('KeyW') || this.input.wasPressed('KeyS') || this.input.wasPressed('Tab');
      if (nav) {
        // The pointer owns the highlight while it rests on a button; a click
        // picks it. ENTER and SPACE stay the keyboard's own, untouched.
        this.menuIndex = this.menuHover;
      }
    }
    let pick = -1;
    const volHit = this.volumeGrab() !== null;
    if (this.input.wasPressed('KeyJ')) {
      pick = 1;
    } else if (this.menuHover >= 0 && (this.input.wasPressed('Mouse0') || this.input.tapped)) {
      pick = this.menuHover;
    } else if (this.input.wasPressed('Enter') || this.input.wasPressed('Space')) {
      pick = this.menuIndex;
    } else if (!quiet && !volHit && (this.input.anyPressed() || this.input.btn('fire'))) {
      pick = this.menuIndex;
    }
    if (pick < 0) return;

    this.menuIndex = pick;
    this.audio.ui();
    if (pick === 1) {
      // THE JOB lives in Unity when it is built; the three.js tower otherwise.
      fetch('./unity/', { method: 'HEAD' })
        .then((r) => {
          if (r.ok) window.location.href = './unity/';
          else this.startSnipe();
        })
        .catch(() => this.startSnipe());
      return;
    } else {
      // THE RUN is always a fresh run: the title is the Continental's door,
      // and it opens onto room one, not onto the body left lying there.
      this.newRun((Math.random() * 1e9) >>> 0);
      this.state = 'playing';
      this.audio.resume();
      this.audio.startMusic();
      this.banner = { title: `ROOM 1`, sub: this.room.name, t: 2.2, max: 2.2 };
    }
  }

  // --------------------------------------------------------------------------
  // THE JOB — the 3D tower
  // --------------------------------------------------------------------------

  startSnipe() {
    this.snipe = new SnipeJob((Math.random() * 1e9) >>> 0, this.input, this.audio, this.roomsForJob());
    this.state = 'snipe';
    this.showJob3D(true);
    this.resize();
    this.audio.resume();
    if (!this.audio.muted) this.audio.started = true;
    this.audio.startMusic();
    this.audio.setIntensity(0.5);
    this.audio.ui();
  }

  private updateSnipe(dt: number) {
    const s = this.snipe;
    if (!s) {
      this.state = 'title';
      return;
    }
    const res = s.update(dt);
    if (res === 'title') {
      this.snipe = null;
      this.state = 'title';
      this.showJob3D(false);
      this.resize();
      this.menuIndex = 1;
      this.audio.setIntensity(0.3);
    } else if (res === 'retry') {
      s.dispose();
      this.snipe = new SnipeJob((Math.random() * 1e9) >>> 0, this.input, this.audio, this.roomsForJob());
    }
  }

  /** THE JOB owns the second canvas; the 2D game owns the first. */
  private showJob3D(on: boolean) {
    const job = document.getElementById('job3d');
    if (job) job.style.display = on ? 'block' : 'none';
    // The HUD canvas sits over the 3D world while THE JOB is up; otherwise it
    // is the whole game and the 3D canvas hides behind it.
    this.canvas.style.zIndex = on ? '2' : '1';
    this.canvas.style.position = on ? 'absolute' : '';
  }

  /** The three rooms currently being worked — THE JOB rebuilds them in 3D. */
  private roomsForJob(): Room[] {
    const out: Room[] = [];
    for (let i = 0; i < 3; i++) {
      out.push(generateRoom(this.roomIndex + i, this.seed));
    }
    return out;
  }

  private updatePaused(dt: number) {
    this.camera.update(dt, { x: this.player.x, y: this.player.y });
    // The shelf from the pause screen too: T opens it, closing lands back here.
    if (this.input.wasPressed('KeyT')) {
      this.audio.ui();
      this.shelfFrom = 'paused';
      this.state = 'trophies';
      return;
    }
    if (this.input.wasPressed('Escape') || this.input.wasPressed('KeyP') || this.input.btnPressed('pause')) {
      this.state = 'playing';
      this.audio.ui();
    }
    if (this.input.wasPressed('KeyR')) {
      this.newRun((Math.random() * 1e9) >>> 0);
      this.state = 'playing';
    }
  }

  private updateGameOver(dt: number) {
    this.gameOverT += dt;
    // The camera walks a slow circle around the fallen suit: the room keeps
    // breathing while the screen reads.
    this.goDriftT += dt;
    const dr = 9;
    this.camera.update(dt, {
      x: this.player.x + Math.cos(this.goDriftT * 0.22) * dr,
      y: this.player.y + Math.sin(this.goDriftT * 0.22) * dr,
    });
    this.fx.update(dt);
    if (this.gameOverT > 0.8) {
      // Home, or again: ESC and the tapped link go to the Continental.
      const th = this.goTitleHit;
      const onHome =
        th !== null &&
        (this.input.wasPressed('Mouse0') || this.input.tapped) &&
        this.input.px >= th.x && this.input.px <= th.x + th.w &&
        this.input.py >= th.y && this.input.py <= th.y + th.h;
      if (this.input.wasPressed('Escape') || onHome) {
        this.audio.ui(false);
        this.state = 'title';
        return;
      }
      if (this.input.anyPressed() || this.input.btn('fire') || this.input.tapped) {
        this.audio.ui();
        this.newRun((Math.random() * 1e9) >>> 0);
        this.state = 'playing';
        this.audio.startMusic();
      }
    }
  }

  /** The shelf is read-only: anything at all puts it back on the wall. */
  private updateTrophies(_dt: number) {
    if (this.input.anyPressed() || this.input.tapped) {
      this.audio.ui();
      this.state = this.shelfFrom;
    }
  }

  /** Every trophy the arena keeps, won in gold and missed in the dark. */
  private drawTrophies(ctx: CanvasRenderingContext2D) {
    this.drawTitle(ctx);
    ctx.save();
    ctx.fillStyle = 'rgba(8,8,12,0.82)';
    ctx.fillRect(0, 0, this.vw, this.vh);
    const cx = this.vw / 2;
    this.text(ctx, `TROPHIES  ${this.ach.size} / ${ACHIEVEMENTS.length}`, cx, this.vh * 0.09, {
      size: 22, color: '#e8b54a', align: 'center', spacing: '6px',
    });
    const cols = this.vw >= 700 ? 4 : 2;
    const rows = Math.ceil(ACHIEVEMENTS.length / cols);
    const cw = Math.min(300, (this.vw - 48) / cols);
    const ch = Math.min(88, (this.vh * 0.74) / rows);
    const gx = cx - (cols * cw) / 2;
    const gy = this.vh * 0.14;
    ACHIEVEMENTS.forEach((a, i) => {
      const col = i % cols;
      const row = (i / cols) | 0;
      const x = gx + col * cw;
      const y = gy + row * ch;
      const won = this.ach.has(a.id);
      ctx.save();
      ctx.fillStyle = won ? 'rgba(232,181,74,0.10)' : 'rgba(255,255,255,0.03)';
      roundRect(ctx, x + 6, y + 4, cw - 12, ch - 10, 8);
      ctx.fill();
      ctx.strokeStyle = won ? 'rgba(232,181,74,0.5)' : 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      roundRect(ctx, x + 6.5, y + 4.5, cw - 13, ch - 11, 8);
      ctx.stroke();
      ctx.restore();
      this.text(ctx, won ? '★' : '☆', x + cw / 2, y + ch * 0.32, {
        size: 16, color: won ? '#e8b54a' : '#4a4e59', align: 'center',
      });
      this.text(ctx, a.name, x + cw / 2, y + ch * 0.6, {
        size: 10, color: won ? '#f2d98a' : '#5d616d', align: 'center', spacing: '1px',
      });
      this.text(ctx, a.sub, x + cw / 2, y + ch * 0.82, {
        size: 9, color: won ? '#b9b4a6' : '#43464f', align: 'center', spacing: '1px',
      });
    });
    this.text(ctx, 'PRESS ANY KEY', cx, this.vh * 0.95, { size: 11, color: '#6b6f7d', align: 'center', spacing: '3px' });
    ctx.restore();
  }

  /**
   * The beat after the suit falls: the room keeps moving in slow motion —
   * the shells still in the air land, the dead keep circling — then the
   * screen takes over. No input lives here.
   */
  private updateDying(dt: number) {
    this.slowT = 1;
    this.dyingT -= dt;
    this.timeScale = damp(this.timeScale, 0.3, 10, dt);
    this.camera.setZoomBias((this.timeScale - 1) * 0.16);
    this.audio.slow = clamp((1 - this.timeScale) / 0.6, 0, 1);
    const sdt = dt * this.timeScale;
    this.updateProps(sdt);
    for (const e of this.enemies) this.updateEnemy(e, sdt);
    this.updateBullets(sdt);
    this.updatePickups(sdt);
    this.updateDaisy(sdt);
    this.fx.update(sdt);
    // The callouts keep their clocks while the suit is falling.
    if (this.banner) {
      this.banner.t -= dt;
      if (this.banner.t <= 0) this.banner = null;
    }
    if (this.grade) {
      this.grade.t -= dt;
      if (this.grade.t <= 0) this.grade = null;
    }
    if (this.streak) {
      this.streak.t -= dt;
      if (this.streak.t <= 0) this.streak = null;
    }
    this.camera.update(dt, { x: this.player.x, y: this.player.y });
    if (this.dyingT <= 0) {
      // The room the suit fell in is the room the career keeps: deepest
      // floor is decided here, while the floor is still this one.
      this.careerDeepest = Math.max(this.careerDeepest, this.room.floor);
      this.state = 'gameover';
      this.gameOverT = 0;
      this.timeScale = 1;
    }
  }

  // --------------------------------------------------------------------------
  // the way out, and what is lying around the room
  // --------------------------------------------------------------------------
  /**
   * A cleared room is not a menu. The door opens, the dead leave their guns,
   * and whatever was in the parts box is on the floor. Walk out when you are
   * done picking.
   */
  private openExit() {
    const r = this.room;
    const p = this.player;
    // The door furthest from where you are standing.
    let best = r.doors[0];
    let bd = -1;
    for (const d of r.doors) {
      const dd = dist2(d.x, d.y, p.x, p.y);
      if (dd > bd) {
        bd = dd;
        best = d;
      }
    }
    const inward = 52;
    let x = best.x;
    let y = best.y;
    if (best.side === 'n') y += inward;
    else if (best.side === 's') y -= inward;
    else if (best.side === 'w') x += inward;
    else x -= inward;
    this.exit = { x, y, t: 0, dx: best.x, dy: best.y, side: best.side };
    this.exitAngle = angleTo(p.x, p.y, best.x, best.y);
    this.exitDwell = 0;
    this.banner = {
      title: 'THE DOOR IS OPEN',
      sub: 'take what you want — the rest stays here',
      t: 2.2,
      max: 2.2,
    };
  }

  private updateExit(dt: number) {
    const e = this.exit;
    if (!e) return;
    e.t += dt;
    const p = this.player;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < 34 && p.alive) {
      this.exitDwell += dt;
      if (this.exitDwell > 0.35) this.leaveRoom();
    } else {
      this.exitDwell = Math.max(0, this.exitDwell - dt * 2);
    }
  }

  private leaveRoom() {
    this.exit = null;
    this.exitAngle = null;
    this.exitDwell = 0;
    this.audio.ui(true);
    this.roomFadeEnd = performance.now() + 560;
    this.roomSwap = true;
  }

  private applyGear(id: string) {
    const p = this.player;
    this.kit.gear.push(id);
    switch (id) {
      case 'suit':
        p.maxHp += 25;
        p.hp = Math.min(p.maxHp, p.hp + 25);
        break;
      case 'armor': this.mods.iframes *= 1.45; break;
      case 'boots': this.mods.speed *= 1.12; break;
      case 'espresso': this.mods.dashCd *= 0.65; break;
      case 'watch': this.mods.focusMax *= 1.6; break;
      case 'glove': this.mods.comboWindow *= 1.5; break;
      case 'thimble': this.parryValue = 2; break;
      case 'marker': this.markers++; break;
      case 'daisy': this.hasDaisy = true; break;
      default: break;
    }
  }

  // --------------------------------------------------------------------------
  // simulation
  // --------------------------------------------------------------------------

  private updatePlaying(dt: number) {
    if (this.input.wasPressed('Escape') || this.input.wasPressed('KeyP') || this.input.btnPressed('pause')) {
      this.state = 'paused';
      this.audio.ui(false);
      return;
    }
    if (this.input.wasPressed('KeyQ') || this.input.btnPressed('swap')) this.swapWeapon();

    // The room fade runs on the real clock: out to black, the rooms swap at
    // the peak, and the new one fades back in.
    if (this.roomSwap && this.roomFadeT <= 0.28) {
      this.roomSwap = false;
      this.roomIndex++;
      this.roomT = 0;
      this.newRoom();
    }
    if (this.tonicT > 0) this.tonicT = Math.max(0, this.tonicT - dt);
    if (this.espressoT > 0) this.espressoT = Math.max(0, this.espressoT - dt);

    // Hit stop: everything freezes for a few frames. This is most of the juice.
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      this.camera.update(dt, { x: this.player.x, y: this.player.y });
      return;
    }

    // Time scale from focus + finisher slow motion.
    let scale = 1;
    if (this.slowT > 0) {
      this.slowT -= dt;
      scale = this.slowScale;
    } else if (this.player.focusActive && this.player.focus > 0) {
      scale = 0.55;
    }
    this.timeScale = damp(this.timeScale, scale, 18, dt);
    this.camera.setZoomBias((this.timeScale - 1) * 0.16);
    this.audio.slow = clamp((1 - this.timeScale) / 0.6, 0, 1);
    // The score only gets its combat layer while the room is actually fighting.
    this.audio.setIntensity(
      this.state === 'playing' && this.enemies.some((e) => e.alive) ? 1 : 0.3,
    );
    // A nearly-gone suit quickens the heartbeat.
    this.audio.setDanger(
      this.state === 'playing' && this.player.alive
        ? clamp(1 - this.player.hp / this.player.maxHp, 0, 1)
        : 0,
    );

    const sdt = dt * this.timeScale;
    this.runTime += sdt;
    this.room.time += sdt;
    this.roomT += sdt;

    this.updatePlayer(sdt);
    this.updateProps(sdt);
    this.updateSpawns(sdt);
    for (const e of this.enemies) this.updateEnemy(e, sdt);
    this.updateBullets(sdt);
    this.updatePickups(sdt);
    this.updateExit(sdt);
    this.updateDaisy(sdt);
    this.playerNoise = damp(this.playerNoise, 1, 1.6, sdt);
    this.fx.update(sdt);

    // Combo decay.
    if (this.comboT > 0) {
      this.comboT -= sdt;
      if (this.comboT <= 0) this.combo = 0;
    }
    if (this.streakT > 0) {
      this.streakT -= sdt;
      if (this.streakT <= 0) this.streakN = 0;
    }

    if (this.banner) {
      this.banner.t -= dt;
      if (this.banner.t <= 0) this.banner = null;
    }
    if (this.grade) {
      this.grade.t -= dt;
      if (this.grade.t <= 0) this.grade = null;
    }
    if (this.streak) {
      this.streak.t -= dt;
      if (this.streak.t <= 0) this.streak = null;
    }
    // The kill feed ages out of the ledger, one name at a time.
    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].t -= dt;
      if (this.killFeed[i].t <= 0) this.killFeed.splice(i, 1);
    }

    this.checkRoomClear(dt);

    this.camera.update(dt, { x: this.player.x, y: this.player.y });
  }

  private updateProps(dt: number) {
    for (const p of this.room.props) {
      if (p.flash > 0) p.flash = Math.max(0, p.flash - dt * 6);
    }
  }

  private get mult(): number {
    return clamp(1 + this.combo * 0.25, 1, 8 + (this.mods.comboWindow > 1 ? 2 : 0));
  }

  private swapWeapon() {
    const p = this.player;
    if (p.weapons.length < 2) return;
    p.slot = (p.slot + 1) % p.weapons.length;
    p.reloadT = 0;
    p.fireCd = Math.max(p.fireCd, 0.18);
    this.audio.reload(true);
  }

  private updatePlayer(dt: number) {
    const p = this.player;
    const r = this.room;

    // --- the mop: he put you in the air, and a wall is coming ---
    if (p.launchedT > 0) {
      p.launchedT -= dt;
      p.walkPhase += dt * 9;
      p.x += p.launchedDirX * 640 * dt;
      p.y += p.launchedDirY * 640 * dt;
      this.fx.smoke(p.x, p.y, 3, 'rgba(232,181,74,0.7)', -34);
      const cl = clampToRoom(p.x, p.y, p.r, r.w, r.h, 30);
      p.x = cl.x;
      p.y = cl.y;
      if (this.wallAhead(p.launchedDirX, p.launchedDirY) || p.launchedT <= 0) this.landFromLaunch();
      p.focusActive = false;
      this.updateBullets(dt);
      this.updateEnemies(dt);
      this.updatePickups(dt);
      this.fx.update(dt);
      return;
    }

    // Aim: mouse in world space, or the right-half touch aim.
    const world = this.camera.screenToWorld(this.input.px, this.input.py);
    if (this.input.usingTouch && this.input.aimActive) {
      const tw = this.camera.screenToWorld(this.input.aimPX, this.input.aimPY);
      p.aim = angleTo(p.x, p.y, tw.x, tw.y);
      this.input.aimX = Math.cos(p.aim);
      this.input.aimY = Math.sin(p.aim);
    } else {
      p.aim = angleTo(p.x, p.y, world.x, world.y);
      this.input.aimX = Math.cos(p.aim);
      this.input.aimY = Math.sin(p.aim);
    }

    const move = this.input.moveAxis();
    const moving = Math.hypot(move.x, move.y) > 0.05;

    // --- crouch: slow, low, and almost inaudible ---
    if (this.input.btnPressed('crouch') && p.dashT <= 0) {
      p.crouch = !p.crouch;
      p.crouchT = 0;
      this.audio.ui();
    }
    p.crouchT += dt;
    const crouching = p.crouch && p.dashT <= 0;

    // Focus / bullet time.
    const wantFocus = this.input.btn('focus');
    p.focusActive = wantFocus && p.focus > 0.02;
    if (p.focusActive) p.focus = Math.max(0, p.focus - dt * 0.55);
    else p.focus = Math.min(3 * this.mods.focusMax, p.focus + dt * 0.06);

    // Dash.
    if (p.dashCd > 0) p.dashCd -= dt;
    if (p.dashT > 0) {
      p.dashT -= dt;
      p.vx = p.dashDirX * 760;
      p.vy = p.dashDirY * 760;
      if (Math.random() < 0.6) {
        this.fx.smoke(p.x, p.y + 6, 1, 'rgba(200,200,210,1)', -6);
      }
      if (Math.random() < 0.25) this.decals?.scuff(p.x, p.y, Math.atan2(p.vy, p.vx));
      // The suit leaves ghosts behind it: three echoes, fading down the line.
      this.dashGhostT -= dt;
      if (this.dashGhostT <= 0) {
        this.dashGhostT = this.espressoT > 0 ? 0.03 : 0.05;
        this.fx.ghost(
          p.x, p.y, p.r * 1.05, Math.atan2(p.dashDirY, p.dashDirX), 0.24,
          this.espressoT > 0 ? 'rgba(143,214,230,0.55)' : 'rgba(232,181,74,0.5)',
        );
      }
    } else if (this.input.btnPressed('dash') && p.dashCd <= 0) {
      const dx = moving ? move.x : Math.cos(p.aim);
      const dy = moving ? move.y : Math.sin(p.aim);
      const m = Math.hypot(dx, dy) || 1;
      p.dashDirX = dx / m;
      p.dashDirY = dy / m;
      p.dashT = 0.17;
      p.dashCd = 1.15 * this.mods.dashCd;
      p.iFrames = Math.max(p.iFrames, 0.3);
      this.audio.dash();
      this.camera.addShake(2);
      this.fx.ring(p.x, p.y, 26, 'rgba(240,230,200,0.8)', 0.25);
    }

    // Movement. Crouching is half speed and half a footprint.
    const speed = p.speed * this.mods.speed * (p.reloadT > 0 ? 0.94 : 1) * (crouching ? 0.52 : 1) * (this.espressoT > 0 ? 1.18 : 1);
    // Espresso steam: the cup works, and you can see it.
    if (this.espressoT > 0 && Math.random() < dt * 7) {
      this.fx.smoke(p.x + (Math.random() - 0.5) * 10, p.y - p.r - 6, 1, 'rgba(214,228,234,0.45)', -26);
    }
    if (p.dashT <= 0) {
      const tx = move.x * speed;
      const ty = move.y * speed;
      p.vx = damp(p.vx, tx, 22, dt);
      p.vy = damp(p.vy, ty, 22, dt);
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    const out = { x: p.x, y: p.y };
    resolveCircleProps(out.x, out.y, p.r, r.props, out);
    const clamped = clampToRoom(out.x, out.y, p.r, r.w, r.h, 30);
    p.x = clamped.x;
    p.y = clamped.y;

    if (moving && p.dashT <= 0) {
      p.walkPhase += dt * (crouching ? 8 : 14);
      p.face = dampAngle(p.face, Math.atan2(move.y, move.x), 14, dt);
      // Sand kicks up behind fast feet: dust in the caravanserai's doorway.
      if (r.biome.weather === 'sand' && !crouching) {
        this.dustT -= dt;
        if (this.dustT <= 0) {
          this.dustT = 0.1;
          this.fx.smoke(
            p.x - Math.cos(p.face) * 10, p.y - Math.sin(p.face) * 10 + 4,
            1, 'rgba(214,186,132,0.4)', -14,
          );
        }
      }
      // Footprints in the snow: the suit writes where it has been, and
      // crouching writes them half as often.
      if ((r.biome.weather === 'snow' || r.biome.weather === 'sand') && this.decals) {
        this.footDist += Math.hypot(p.vx, p.vy) * dt;
        const stride = crouching ? 60 : 30;
        if (this.footDist > stride) {
          this.footDist = 0;
          this.footSide *= -1;
          const dir = Math.atan2(p.vy, p.vx);
          const off = this.footSide * 6;
          this.decals?.step(
            p.x + Math.cos(dir + Math.PI / 2) * off,
            p.y + Math.sin(dir + Math.PI / 2) * off,
            dir,
          );
        }
      }
    } else {
      p.face = dampAngle(p.face, p.aim, 16, dt);
    }

    // How loud is he, for the ears of the room. Crouched: nobody.
    p.moveNoise = crouching || !moving ? 0 : 1;

    // Timers.
    if (p.fireCd > 0) p.fireCd -= dt;
    if (p.meleeCd > 0) p.meleeCd -= dt;
    if (p.sweepCd > 0) p.sweepCd -= dt;
    if (p.iFrames > 0) p.iFrames -= dt;
    if (p.hitFlash > 0) p.hitFlash -= dt * 4;
    if (p.recoil > 0) p.recoil = damp(p.recoil, 0, 12, dt);
    if (p.muzzle > 0) p.muzzle -= dt;
    p.firing = damp(p.firing, 0, 14, dt);

    // Reload.
    const ws = p.weapons[p.slot];
    const st = weaponStats(ws);
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) {
        const want = Math.min(st.mag - ws.mag, ws.reserve);
        ws.mag += Math.max(0, want);
        ws.reserve -= Math.max(0, want);
        this.audio.reload(false);
      }
    } else if ((this.input.btnPressed('reload') || ws.mag === 0) && ws.reserve > 0 && ws.mag < st.mag) {
      this.startReload();
    }

    // Melee: the knife's whip with a gun in hand; the blade's slice when
    // THE BLADE is the weapon he is holding.
    if (p.meleeT > 0) {
      p.meleeT -= dt;
      if (!p.meleeHit && p.meleeT < 0.22) {
        p.meleeHit = true;
        if (p.meleeKind === 'sweep') this.doBladeSweep();
        else if (p.meleeKind === 'slice') this.doBladeSlice();
        else this.doMeleeHit();
      }
    } else if (this.input.btn('melee') && p.meleeCd <= 0) {
      const blade = !!ws.def.blade;
      p.meleeT = blade ? 0.38 : 0.3;
      p.meleeCd = blade ? 0.95 : 0.46;
      p.meleeAngle = p.aim;
      p.meleeHit = false;
      p.meleeKind = blade ? 'slice' : 'knife';
      this.audio.melee();
    }

    // Fire. Automatic guns run on the hold. Everything else is one click, one
    // shot — holding the button down does not fan the hammer.
    const firingNow = this.input.btn('fire');
    const clickEdge = this.input.wasPressed('Mouse0');
    const edge = st.auto ? firingNow : clickEdge || (firingNow && !this.firePrev);
    this.firePrev = firingNow;
    if (ws.def.blade) {
      // THE BLADE, held: the left hand answers with a sweep — wide, quick,
      // and it goes through everything in the arc. A question, not an answer.
      if (edge && p.sweepCd <= 0 && p.meleeT <= 0 && p.reloadT <= 0) {
        p.meleeT = 0.28;
        p.sweepCd = 0.44;
        p.meleeAngle = p.aim;
        p.meleeHit = false;
        p.meleeKind = 'sweep';
        this.audio.melee();
      }
    } else {
      const canFire = edge || (firingNow && st.auto);
      if (canFire && p.fireCd <= 0 && p.reloadT <= 0 && p.meleeT <= 0) {
        if (ws.mag > 0) this.fire(st);
        else if (ws.reserve > 0) this.startReload();
        else {
          this.audio.dry();
          p.fireCd = 0.3;
        }
      }
    }
  }

  /**
   * Somebody fired. Every ear in the room turns toward it — but each enemy is
   * alerted only ONCE per noise. He walks to where the shot was fired, then
   * looks around until he finds you; a second shot from the same spot does not
   * re-alert him. Only seeing you, or a genuinely new noise, starts him again.
   */
  private makeNoise(x: number, y: number, loud: number) {
    this.fx.ring(x, y, 30 + loud * 26, 'rgba(215,220,232,0.8)', 0.3);
    for (const e of this.enemies) {
      if (!e.alive || e.stun > 0) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      const reach = this.noiseReach(e) * (loud > 0.8 ? 1.15 : 1);
      if (d > reach) continue;
      // One alert per noise: already chasing THIS shot? Leave him to it.
      if (e.noiseAlerted && Math.hypot(e.noiseX - x, e.noiseY - y) < 160) continue;
      e.noiseAlerted = true;
      e.noiseX = x;
      e.noiseY = y;
      e.lastSeenX = x + (Math.random() - 0.5) * 30;
      e.lastSeenY = y + (Math.random() - 0.5) * 30;
      if (e.kind === 'kane' && e.state !== 'telegraph') {
        // He heard it. He knows where you are.
        e.lastSeenX = x;
        e.lastSeenY = y;
        e.state = 'seek';
      } else if (e.state !== 'seek' && e.state !== 'telegraph' && e.state !== 'enter') {
        // Not already fighting: go and look where the shot came from.
        e.state = 'search';
        e.searchT = 4.2;
        e.scanT = 0;
        e.scanDir = Math.random() < 0.5 ? -1 : 1;
        this.fx.text(e.x, e.y - e.r * 2.8, '!', '#e8b54a', 15);
      }
    }
  }

  /**
   * The noise floor for one enemy. A crouched player whispers: only a pair
   * of ears built for it — Kane's — picks that up, and only up close.
   */
  private noiseReach(e: Enemy): number {
    if (this.player.crouch) return e.kind === 'kane' ? 270 : 0;
    return e.seeRange * 0.9 * Math.max(0.4, this.playerNoise);
  }

  /** How far footsteps carry. Crouched: nobody. Kane: a long way. */
  private footReach(e: Enemy): number {
    if (this.player.crouch) return e.kind === 'kane' ? 270 : 0;
    return e.kind === 'kane' ? 520 : 340;
  }

  /**
   * Kane: he has no eyes to follow, so his aim goes where the last sound was.
   */
  private soundDir(e: Enemy): number | null {
    if (e.kind !== 'kane') return null;
    if (e.state === 'seek' || e.state === 'search' || e.state === 'patrol') {
      return angleTo(e.x, e.y, e.lastSeenX, e.lastSeenY);
    }
    const d = dist2(e.x, e.y, this.player.x, this.player.y);
    return d < this.noiseReach(e) * this.noiseReach(e) ? angleTo(e.x, e.y, this.player.x, this.player.y) : null;
  }

  private updateEnemies(dt: number) {
    for (const e of this.enemies) this.updateEnemy(e, dt);
  }

  private startReload() {
    const p = this.player;
    const ws = p.weapons[p.slot];
    const st = weaponStats(ws);
    if (ws.mag >= st.mag || ws.reserve <= 0) return;
    p.reloadT = st.reloadTime;
    p.reloadTotal = p.reloadT;
    this.audio.reload(true);
  }

  private fire(st: ReturnType<typeof weaponStats>) {
    const p = this.player;
    const ws = p.weapons[p.slot];
    ws.mag--;
    p.fireCd = (60 / st.rpm) * (this.espressoT > 0 ? 0.85 : 1);
    p.firing = 1;
    p.recoil = st.recoil;
    p.muzzle = 0.08;
    // How loud is this shot? Suppressed guns whisper.
    const sup = ws.mods.some((m) => attachmentById(m)?.id === 'supp');
    this.playerNoise = st.noise;
    this.makeNoise(p.x, p.y, st.noise * (sup ? 0.55 : 1));

    const spread = st.spread * (p.dashT > 0 ? 1.6 : 1);
    const muzzleX = p.x + Math.cos(p.aim) * (p.r * 1.9);
    const muzzleY = p.y + Math.sin(p.aim) * (p.r * 1.9);

    for (let i = 0; i < st.pellets; i++) {
      const a = p.aim + (Math.random() - 0.5) * spread * 2 + (st.pellets > 1 ? (i - (st.pellets - 1) / 2) * spread * 0.5 : 0);
      const sp = st.speed * (0.94 + Math.random() * 0.12);
      this.bullets.push({
        x: muzzleX, y: muzzleY,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        r: st.pellets > 1 ? 2.6 : 3.2,
        dmg: st.dmg,
        life: st.life,
        from: 'player',
        pierce: st.pierce,
        kind: st.sound as 'pistol' | 'smg' | 'shotgun' | 'rifle',
        hitIds: [],
        trail: 0,
      });
    }

    // Feel: flash, light, brass, shake, pushback.
    this.fx.muzzle(muzzleX, muzzleY, 18 + st.recoil * 10, '#fff0c4');
    this.glows.push({ x: muzzleX, y: muzzleY, r: 80 + st.recoil * 40, color: '#ffcf90', a: 0.4 });
    this.fx.sparks(muzzleX, muzzleY, p.aim, 5, '#ffd98a', 0.5);
    this.fx.casing(p.x - Math.cos(p.aim) * 6, p.y - Math.sin(p.aim) * 6, p.aim + 1.4);
    this.camera.addShake(st.shake);
    this.camera.addPunch(st.recoil * 0.02);
    this.audio.shot(
      st.sound as 'pistol' | 'smg' | 'shotgun' | 'rifle',
      ws.mods.some((m) => attachmentById(m)?.id === 'supp'),
    );
    p.vx -= Math.cos(p.aim) * st.knock * 0.5;
    p.vy -= Math.sin(p.aim) * st.knock * 0.5;
  }

  private doMeleeHit() {
    const p = this.player;
    // The knife's whip: short, tight, and honest. THE BLADE has its own
    // answers now — sweep and slice — and rides the belt instead.
    const reachK = p.r * 2.9;
    const arcK = 1.5;
    const dmgK = 62;
    let hitAny = false;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d > reachK + e.r) continue;
      const a = angleTo(p.x, p.y, e.x, e.y);
      let diff = Math.abs(((a - p.meleeAngle + Math.PI) % TAU) - Math.PI);
      if (diff > Math.PI) diff = TAU - diff;
      if (diff > arcK) continue;
      hitAny = true;
      e.stun = Math.max(e.stun, 0.75);
      e.knockX += Math.cos(a) * 420;
      e.knockY += Math.sin(a) * 420;
      this.damageEnemy(e, dmgK * (this.tonicT > 0 ? 1.5 : 1), a, true, false);
      this.fx.sparks(e.x, e.y, a, 8, '#fff2c8', 1.1);
    }
    // Whipping a prop breaks it.
    for (const pr of this.room.props) {
      if (pr.dead || !pr.destructible) continue;
      if (Math.hypot(pr.x - p.x, pr.y - p.y) < reachK + Math.max(pr.w, pr.h) / 2) {
        this.hitProp(pr, 40, p.meleeAngle);
      }
    }
    this.fx.ring(
      p.x + Math.cos(p.meleeAngle) * reachK * 0.6,
      p.y + Math.sin(p.meleeAngle) * reachK * 0.6,
      26, 'rgba(255,240,200,0.9)', 0.22,
    );
    this.camera.addShake(hitAny ? 5 : 2);
    if (hitAny) {
      this.hitStop = Math.max(this.hitStop, 0.055);
      this.audio.hit();
      this.combo += 1;
      this.comboT = 2.5 * this.mods.comboWindow;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
    }
  }

  /**
   * THE BLADE's sweep: a wide arc that answers to everyone in front of it.
   * Cheap on damage — it is there to keep the room honest, not to end it.
   */
  private doBladeSweep() {
    const p = this.player;
    const reach = p.r * 3.9;
    const arc = 2.15;
    const dmg = 34 * (this.tonicT > 0 ? 1.5 : 1);
    let hitAny = false;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d > reach + e.r) continue;
      const a = angleTo(p.x, p.y, e.x, e.y);
      let diff = Math.abs(((a - p.meleeAngle + Math.PI) % TAU) - Math.PI);
      if (diff > Math.PI) diff = TAU - diff;
      if (diff > arc) continue;
      hitAny = true;
      e.stun = Math.max(e.stun, 0.5);
      e.knockX += Math.cos(a) * 300;
      e.knockY += Math.sin(a) * 300;
      this.damageEnemy(e, dmg, a, true, true);
      this.fx.sparks(e.x, e.y, a, 8, '#dfe8f6', 1);
    }
    for (const pr of this.room.props) {
      if (pr.dead || !pr.destructible) continue;
      if (Math.hypot(pr.x - p.x, pr.y - p.y) < reach + Math.max(pr.w, pr.h) / 2) {
        this.hitProp(pr, 45, p.meleeAngle);
      }
    }
    this.fx.ring(
      p.x + Math.cos(p.meleeAngle) * reach * 0.55,
      p.y + Math.sin(p.meleeAngle) * reach * 0.55,
      40, 'rgba(223,232,246,0.85)', 0.2,
    );
    this.camera.addShake(hitAny ? 3.5 : 1.5);
    if (hitAny) {
      this.hitStop = Math.max(this.hitStop, 0.045);
      this.audio.hit();
      this.combo += 1;
      this.comboT = 2.5 * this.mods.comboWindow;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
    }
  }

  /**
   * THE BLADE's slice: one line, one answer. It goes through shields, and
   * through the man behind the shield.
   */
  private doBladeSlice() {
    const p = this.player;
    const reach = p.r * 4.6;
    const arc = 0.9;
    const dmg = 130 * (this.tonicT > 0 ? 1.5 : 1);
    let hitAny = false;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d > reach + e.r) continue;
      const a = angleTo(p.x, p.y, e.x, e.y);
      let diff = Math.abs(((a - p.meleeAngle + Math.PI) % TAU) - Math.PI);
      if (diff > Math.PI) diff = TAU - diff;
      if (diff > arc) continue;
      hitAny = true;
      e.stun = Math.max(e.stun, 0.9);
      e.knockX += Math.cos(a) * 520;
      e.knockY += Math.sin(a) * 520;
      this.damageEnemy(e, dmg, a, true, true);
      this.fx.sparks(e.x, e.y, a, 14, '#dfe8f6', 1.3);
    }
    for (const pr of this.room.props) {
      if (pr.dead || !pr.destructible) continue;
      if (Math.hypot(pr.x - p.x, pr.y - p.y) < reach + Math.max(pr.w, pr.h) / 2) {
        this.hitProp(pr, 90, p.meleeAngle);
      }
    }
    this.fx.ring(
      p.x + Math.cos(p.meleeAngle) * reach * 0.65,
      p.y + Math.sin(p.meleeAngle) * reach * 0.65,
      46, 'rgba(223,232,246,0.95)', 0.26,
    );
    this.camera.addShake(hitAny ? 6 : 2.5);
    this.camera.addPunch(0.05);
    if (hitAny) {
      this.hitStop = Math.max(this.hitStop, 0.06);
      this.audio.hit();
      this.combo += 1;
      this.comboT = 2.5 * this.mods.comboWindow;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
    }
  }

  // --------------------------------------------------------------------------
  // enemies
  // --------------------------------------------------------------------------

  /** Public only for the character review harness in tools/cast.js. */
  spawnEnemyFor(kind: EnemyKind, x: number, y: number, face: number) {
    this.spawnEnemy(kind, x, y);
    const e = this.enemies[this.enemies.length - 1];
    e.aim = face;
    e.face = face;
  }

  /** The weather tax on the hosts' legs: snow 0.88, sand 0.92, dry ground 1. */
  private weatherSlow(): number {
    const w = this.room.biome.weather;
    return w === 'snow' ? 0.88 : w === 'sand' ? 0.92 : 1;
  }

  private spawnEnemy(kind: EnemyKind, x: number, y: number, door?: { x: number; y: number }) {
    const def = ENEMIES[kind];
    const d = DIFFS[this.diffIndex];
    const scale = 1 + this.roomIndex * 0.045;
    const isBoss = kind === 'boss' || kind === 'kane' || kind === 'winston';
    const suit = BOSS_SUITS[kind] ?? this.room.biome.suits[(this.nextId + kind.length) % this.room.biome.suits.length];

    const e: Enemy = {
      id: this.nextId++,
      kind,
      x, y, vx: 0, vy: 0,
      r: def.r * 1.15 * (isBoss ? 1.25 : 1),
      hp: def.hp * (isBoss ? 1 + this.roomIndex * 0.22 : scale) * d.hp,
      maxHp: def.hp * (isBoss ? 1 + this.roomIndex * 0.22 : scale) * d.hp,
      aim: angleTo(x, y, this.player.x, this.player.y),
      face: angleTo(x, y, this.player.x, this.player.y),
      state: 'seek',
      t: 0.35,
      cd: 0.6 + Math.random() * 0.9,
      stun: 0,
      hitFlash: 0,
      suit,
      weapon: def.weapon,
      speed: def.speed * (isBoss ? 1.1 : 0.94 + Math.random() * 0.16) * this.weatherSlow(),
      damage: def.damage * d.dmg,
      scoreVal: def.scoreVal,
      preferred: def.preferred,
      strafe: Math.random() < 0.5 ? -1 : 1,
      alive: true,
      deathT: 0,
      laser: 0,
      knockX: 0,
      knockY: 0,
      contactCd: 0,
      barkCd: 0,
      isBoss,
      bossPhase: 0,
      fallDir: 0,
      seeRange: def.seeRange,
      fov: def.fov,
      entryX: x,
      entryY: y,
      auxT: 0,
      auxCd: kind === 'boss' ? 3.2 : 2,
      launchedCd: 0,
      hearCd: 0,
      noiseAlerted: false,
      noiseX: x,
      noiseY: y,
      scanDir: Math.random() < 0.5 ? -1 : 1,
      lastSeenX: x,
      lastSeenY: y,
      loseT: 0,
      searchT: 0,
      wpX: x,
      wpY: y,
      wpT: 0.5 + Math.random() * 2,
      scanT: Math.random() * 6,
      spotT: 0,
      dashT: 0,
      dashDirX: 1,
      dashDirY: 0,
      dashCd: 1.6,
      stuckT: 0,
      stuckX: x,
      stuckY: y,
      footD: Math.random() * 30,
      footSide: 1,
      slowMul: this.weatherSlow(),
    };
    // He comes in through the door: walk in first, then make himself known.
    if (door) {
      e.entryX = door.x;
      e.entryY = door.y;
      e.x = door.x - (door.x - x) * 0.08;
      e.y = door.y - (door.y - y) * 0.08;
      e.state = 'enter';
      e.aim = angleTo(e.x, e.y, x, y);
      e.face = e.aim;
    } else {
      // If he can already see you, he comes. If not, he starts looking.
      const sees = Math.hypot(this.player.x - x, this.player.y - y) < def.seeRange
        && this.hasLOS(e, this.player.x, this.player.y);
      e.state = sees ? 'seek' : 'patrol';
      if (!sees) this.pickWaypoint(e);
    }
    this.enemies.push(e);
    this.fx.ring(x, y, 30, 'rgba(255,120,120,0.8)', 0.4);
    if (isBoss) {
      const info = BOSS_CYCLE.find((b) => b.kind === kind) ?? { name: 'THE CLEANER', sub: '' };
      this.audio.boss();
      this.camera.addShake(12);
      this.banner = { title: info.name, sub: info.sub, t: 2.6, max: 2.6 };
    }
  }

  private updateSpawns(dt: number) {
    const r = this.room;
    if (r.cleared) return;
    const pending = r.pendingSpawns;
    const release = (s: { kind: EnemyKind; x: number; y: number; dx: number; dy: number }) => {
      this.spawnEnemy(s.kind, s.x, s.y, { x: s.dx, y: s.dy });
      if (s.kind === 'ronin') {
        // The contract made: he walks in, takes in the room, and names himself.
        this.banner = { title: 'THE RONIN', sub: 'a blade, and a business', t: 2.4, max: 2.4 };
        this.audio.boss();
        this.camera.addShake(6);
      }
    };
    for (let i = pending.length - 1; i >= 0; i--) {
      const s = pending[i];
      s.t -= dt;
      if (s.t <= 0) {
        release(s);
        pending.splice(i, 1);
      }
    }
    // Nothing on the field and waves left → wind up the next one.
    if (
      pending.length === 0 && this.aliveEnemyCount() === 0 &&
      r.waveIndex < r.waves.length - 1 && r.waveTimer <= 0
    ) {
      r.waveIndex++;
      r.waveTimer = r.waves[r.waveIndex].delay;
    }
    if (r.waveIndex >= 0 && r.waveTimer > 0) {
      r.waveTimer -= dt;
      if (r.waveTimer <= 0) {
        const w = r.waves[r.waveIndex];
        for (const s of w.spawns) pending.push({ kind: s.kind, x: s.x, y: s.y, dx: s.dx, dy: s.dy, t: 0.55 });
        r.wavesSpawned++;
      }
    }
  }

  private aliveEnemyCount(): number {
    let n = 0;
    for (const e of this.enemies) if (e.alive) n++;
    return n;
  }

  private updateEnemy(e: Enemy, dt: number) {
    const p = this.player;
    const r = this.room;

    if (!e.alive) {
      e.deathT = Math.min(1, e.deathT + dt * 3);
      return;
    }

    if (e.hitFlash > 0) e.hitFlash -= dt * 5;
    if (e.contactCd > 0) e.contactCd -= dt;
    if (e.barkCd > 0) e.barkCd -= dt;
    if (e.hearCd > 0) e.hearCd -= dt;

    // Anti-stuck: two seconds pressed against the furniture earns a
    // sidestep — the way a player would never accept being wedged.
    const moved2 = dist2(e.x, e.y, e.stuckX, e.stuckY);
    e.stuckX = e.x;
    e.stuckY = e.y;
    if (e.state === 'seek' || e.state === 'search') {
      const slow = e.speed * dt * 0.35;
      if (moved2 < slow * slow) e.stuckT += dt;
      else e.stuckT = 0;
      if (e.stuckT > 2.2) {
        e.stuckT = 0;
        const side = angleTo(e.x, e.y, p.x, p.y) + (Math.random() < 0.5 ? 1 : -1) * Math.PI * 0.5;
        e.knockX += Math.cos(side) * 320;
        e.knockY += Math.sin(side) * 320;
      }
      // The snow keeps everyone: the hosts write their own way through it.
      if ((this.room.biome.weather === 'snow' || this.room.biome.weather === 'sand') && moved2 > 0.01) {
        e.footD += Math.sqrt(moved2);
        if (e.footD > 46) {
          e.footD = 0;
          e.footSide *= -1;
          const off = e.footSide * 5;
          this.decals?.step(
            e.x + Math.cos(e.face + Math.PI / 2) * off,
            e.y + Math.sin(e.face + Math.PI / 2) * off,
            e.face,
          );
        }
      }
    }

    // Knockback impulse.
    if (Math.abs(e.knockX) > 1 || Math.abs(e.knockY) > 1) {
      e.x += e.knockX * dt;
      e.y += e.knockY * dt;
      e.knockX = damp(e.knockX, 0, 9, dt);
      e.knockY = damp(e.knockY, 0, 9, dt);
    }

    if (e.stun > 0) {
      e.stun -= dt;
      e.state = 'stun';
      const out = { x: e.x, y: e.y };
      resolveCircleProps(out.x, out.y, e.r, r.props, out);
      const c = clampToRoom(out.x, out.y, e.r, r.w, r.h, 30);
      e.x = c.x;
      e.y = c.y;
      return;
    }

    // --- coming in through the door ---
    if (e.state === 'enter') {
      const a = angleTo(e.x, e.y, e.entryX, e.entryY);
      e.face = dampAngle(e.face, a, 8, dt);
      e.aim = dampAngle(e.aim, a, 8, dt);
      const sp = e.speed * 0.9;
      e.vx = damp(e.vx, Math.cos(a) * sp, 10, dt);
      e.vy = damp(e.vy, Math.sin(a) * sp, 10, dt);
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      const ce = clampToRoom(e.x, e.y, e.r, r.w, r.h, 30);
      e.x = ce.x;
      e.y = ce.y;
      if (dist2(e.x, e.y, e.entryX, e.entryY) < 70 * 70) {
        e.state = this.canSee(e) ? 'seek' : 'patrol';
        e.lastSeenX = p.x;
        e.lastSeenY = p.y;
        if (e.state === 'patrol') this.pickWaypoint(e);
        else this.fx.text(e.x, e.y - e.r * 2.8, '!', '#ffd36a', 19);
        e.wpT = 0.5 + Math.random() * 2;
      }
      return;
    }

    const dToP = Math.hypot(p.x - e.x, p.y - e.y);
    const toP = angleTo(e.x, e.y, p.x, p.y);

    // Sight has a range, walls get a say, and his vision is a cone — what
    // happens behind him does not count. Kane has no eyes at all; he hears.
    const sees = this.canSee(e);
    // Where he heads: at you, if he can see you. At the last place he saw or
    // heard you, if not — nobody charges straight at a ghost.
    const tgtX = sees ? p.x : e.lastSeenX;
    const tgtY = sees ? p.y : e.lastSeenY;
    const tgtD = Math.hypot(tgtX - e.x, tgtY - e.y);
    const tgtA = angleTo(e.x, e.y, tgtX, tgtY);
    if (sees) {
      if (e.state !== 'seek' && e.state !== 'telegraph') {
        this.fx.text(e.x, e.y - e.r * 2.8, '!', '#ffd36a', 19);
      }
      e.state = e.state === 'telegraph' ? 'telegraph' : 'seek';
      e.lastSeenX = p.x;
      e.lastSeenY = p.y;
      e.loseT = 0;
      // He has seen you: the noise that woke him is old news. A fresh shot
      // can alert him all over again once this fight ends.
      e.noiseAlerted = false;
    }
    // Footsteps. Crouched, you are furniture. Walking, the room hears you —
    // and Kane, who has never needed eyes, hears you from further than anyone.
    // A footstep is a clue, not a leash: everyone else goes to look at where
    // it was, looks around, and carries on. Only Kane tracks sound live.
    if (!sees && p.moveNoise > 0 && dToP < this.footReach(e)) {
      if (e.kind === 'kane') {
        e.lastSeenX = p.x;
        e.lastSeenY = p.y;
        if (e.state === 'patrol' || e.state === 'search') e.state = 'seek';
      } else if (e.state === 'patrol' && e.hearCd <= 0) {
        e.hearCd = 4;
        e.lastSeenX = p.x + (Math.random() - 0.5) * 110;
        e.lastSeenY = p.y + (Math.random() - 0.5) * 110;
        e.state = 'search';
        e.searchT = 3;
        e.scanT = 0;
        this.fx.text(e.x, e.y - e.r * 2.8, '?', '#9aa0ad', 17);
      }
    }
    if (e.spotT > 0) e.spotT -= dt;

    if (e.state === 'seek' || e.state === 'telegraph') {
      // Kane aims by sound, not by sight. Everyone else aims at you — or,
      // with no eyes on you, at the last place they had you.
      const aimAt = this.soundDir(e) ?? (sees ? toP : tgtA);
      e.aim = approachAngle(e.aim, aimAt, 5 * (0.7 + this.playerNoise * 0.3) * dt);
      e.face = dampAngle(e.face, aimAt, 7, dt);
    }

    // --- boss set-piece timers: every one of them runs on his own clock ---
    e.auxCd -= dt;
    if (e.auxT > 0) e.auxT -= dt;
    let noMove = false;
    // Kane runs his sword work while he is tracking a sound, not just while
    // he has eyes on you — he has none.
    if (e.isBoss && (e.state === 'seek' || (e.kind === 'kane' && e.state === 'search'))) {
      if (e.kind === 'boss' && e.auxCd <= 0) {
        // The mop. One swing, down the line you are standing, and you are gone.
        if (e.aim === toP || dToP < 520) {
          e.auxT = 0.62;
          e.auxCd = 6.5 + Math.random() * 2.5;
          e.launchedCd = 1;
          noMove = true;
          this.audio.bark();
          this.fx.ring(e.x, e.y, 70, 'rgba(232,181,74,0.9)', 0.4);
        }      } else if (e.kind === 'kane') {
        // The sword: thrown at range, hurled home when you close in.
        const sa = this.soundDir(e) ?? toP;
        if (dToP > 260 && e.auxCd <= 0) {
          this.throwSword(e, sa, false);
          e.auxCd = 3.6;
          noMove = true;
        } else if (dToP < 200 && e.auxCd <= 0) {
          this.throwSword(e, sa, true);
          e.auxCd = 3.2;
        }
      } else if (e.kind === 'winston' && e.auxCd <= 0) {
        // The manager throws his weight around: a fan of gold, and coins rain.
        if (dToP < 620) {
          for (let i = 0; i < 3; i++) {
            const a = toP + (i - 1) * 0.17 + (Math.random() - 0.5) * 0.05;
            this.bullets.push({
              x: e.x + Math.cos(a) * e.r * 1.8, y: e.y + Math.sin(a) * e.r * 1.8,
              vx: Math.cos(a) * 620, vy: Math.sin(a) * 620,
              r: 4, dmg: 16 * 0.72, life: 1.2, from: 'enemy', pierce: 0,
              kind: 'coin', hitIds: [], trail: 0,
            });
          }
          e.auxCd = 5.2;
          e.cd = Math.max(e.cd, 0.6);
          this.audio.shot('rifle', false);
          this.fx.sparks(e.x, e.y, toP, 8, '#e8b54a', 1.4);
          noMove = true;
        }
      }
    }

    // Desired movement.
    let mvx = 0;
    let mvy = 0;
    const def = ENEMIES[e.kind];

    if (e.state === 'telegraph') {
      e.t -= dt;
      e.laser = clamp(1 - e.t / Math.max(0.001, def.tell), 0, 1);
      if (e.t <= 0) {
        this.enemyFire(e);
        e.state = 'seek';
        // A suppressed gun means they hesitate before the next one.
        e.cd = def.fireCd * (0.75 + Math.random() * 0.6) * (0.65 + this.playerNoise * 0.35);
        e.laser = 0;
      }
    } else if (e.state === 'seek') {
      if (e.cd > 0) e.cd -= dt;

      // Boss phase logic.
      if (e.isBoss) {
        const frac = e.hp / e.maxHp;
        e.bossPhase = frac < 0.35 ? 2 : frac < 0.7 ? 1 : 0;
      }

      const want = e.preferred;
      if (!sees) {
        // No eyes on you: he goes to where you were last seen or heard — not
        // through walls to wherever you happen to be right now.
        if (tgtD > 26) {
          const step = this.nextWalkStep(e, tgtX, tgtY);
          const a = angleTo(e.x, e.y, step.x, step.y);
          mvx = Math.cos(a);
          mvy = Math.sin(a);
          if (tgtD > 240) {
            e.wpT = Math.min(e.wpT, 0.6);
            e.wpX = step.x;
            e.wpY = step.y;
          }
        }
      } else if (e.kind === 'rusher' || e.kind === 'brute') {
        if (dToP > want) {
          mvx = Math.cos(toP);
          mvy = Math.sin(toP);
        }
      } else if (e.kind === 'sentinel') {
        // The anchor: he holds his ground and keeps the room honest. Too
        // close, he backs away; too far, he steps back into his lane. The
        // lane matters even when his cone is not on you — he is watching it.
        if (sees || tgtD > want * 0.5) {
          if (dToP < want * 0.6) {
            mvx = -Math.cos(toP);
            mvy = -Math.sin(toP);
          } else if (dToP > want * 1.5) {
            mvx = Math.cos(toP) * 0.7;
            mvy = Math.sin(toP) * 0.7;
          }
        }
      } else if (e.kind === 'shield') {
        if (dToP > want) {
          mvx = Math.cos(toP) * 0.9;
          mvy = Math.sin(toP) * 0.9;
        }
      } else if (e.kind === 'wraith') {
        // The Wraith does not run at you. He is simply closer.
        if (e.dashT > 0) {
          e.dashT -= dt;
          mvx = e.dashDirX;
          mvy = e.dashDirY;
          if (Math.random() < 0.6) {
            this.fx.smoke(e.x, e.y, 1, 'rgba(150,160,190,0.7)', -10);
          }
          // The veil stays where he was: a pale echo of the blink.
          this.wraithGhostT -= dt;
          if (this.wraithGhostT <= 0) {
            this.wraithGhostT = 0.05;
            this.fx.ghost(e.x, e.y, e.r * 1.1, Math.atan2(e.dashDirY, e.dashDirX), 0.26, 'rgba(154,164,196,0.5)');
          }
        } else if (e.dashCd <= 0 && sees && dToP < 520 && dToP > 70) {
          e.dashT = 0.19;
          e.dashCd = 1.5 + Math.random() * 0.7;
          e.dashDirX = Math.cos(toP);
          e.dashDirY = Math.sin(toP);
          e.face = toP;
          this.audio.dash();
          this.fx.ring(e.x, e.y, 18, 'rgba(154,164,196,0.8)', 0.18);
          if (this.room.biome.weather === 'snow' || this.room.biome.weather === 'sand') {
            // The push-off kicks the weather up behind him.
            const kick = this.room.biome.weather === 'sand' ? '#e6c88a' : '#e8eefc';
            this.fx.sparks(e.x - e.dashDirX * 10, e.y - e.dashDirY * 10, toP + Math.PI, 6, kick, 0.7);
          }
          this.fx.text(e.x, e.y - e.r * 3, '·', '#6a7386', 15);
          mvx = 0;
          mvy = 0;
        } else if (dToP > want) {
          mvx = Math.cos(toP) * 0.75;
          mvy = Math.sin(toP) * 0.75;
        }
        if (e.dashCd <= 0 && e.dashT <= 0) e.dashCd -= dt;
      } else if (e.kind === 'kane') {
        // He does not keep his distance. He comes in close, and he is fast.
        mvx = Math.cos(toP);
        mvy = Math.sin(toP);
      } else if (e.kind === 'ronin') {
        // The blade keeps its distance — then closes it in a heartbeat.
        if (e.dashCd > 0) e.dashCd -= dt;
        if (e.dashT > 0) {
          // The dash itself: a straight, fast line of intent.
          e.dashT -= dt;
          mvx = e.dashDirX;
          mvy = e.dashDirY;
          if (Math.random() < 0.7) {
            this.fx.smoke(e.x - e.dashDirX * 14, e.y - e.dashDirY * 14, 1, 'rgba(200,205,215,0.8)', -8);
          }
          this.decals?.scuff(e.x, e.y, Math.atan2(e.dashDirY, e.dashDirX));
        } else if (e.dashCd <= 0 && sees && dToP < 470 && dToP > 90) {
          // He plants his feet, and then he is simply there.
          e.dashT = 0.24;
          e.dashCd = 2.3 + Math.random();
          e.dashDirX = Math.cos(toP);
          e.dashDirY = Math.sin(toP);
          e.face = toP;
          this.audio.dash();
          this.fx.ring(e.x, e.y, 26, 'rgba(223,232,246,0.85)', 0.22);
          if (this.room.biome.weather === 'snow' || this.room.biome.weather === 'sand') {
            const kick = this.room.biome.weather === 'sand' ? '#e6c88a' : '#e8eefc';
            this.fx.sparks(e.x - e.dashDirX * 12, e.y - e.dashDirY * 12, toP + Math.PI, 7, kick, 0.7);
          }
          mvx = 0;
          mvy = 0;
        } else if (dToP > want * 1.15) {
          mvx = Math.cos(toP);
          mvy = Math.sin(toP);
        } else if (e.dashCd <= 1.2 && dToP < 240 && sees) {
          // Too close for the draw-cut: slide along his edge instead.
          mvx = Math.cos(toP + Math.PI / 2) * e.strafe;
          mvy = Math.sin(toP + Math.PI / 2) * e.strafe;
          if (Math.random() < dt * 0.8) e.strafe *= -1;
        } else if (Math.random() < dt * 0.5) {
          e.strafe *= -1;
        }
      } else if (e.kind === 'winston') {
        // The manager stays back, behind his gold.
        const radial = dToP > want * 1.25 ? 1 : dToP < want * 0.7 ? -1 : 0;
        const tang = e.strafe;
        if (Math.random() < dt * 0.4) e.strafe *= -1;
        mvx = Math.cos(toP) * radial + Math.cos(toP + Math.PI / 2) * tang * 0.8;
        mvy = Math.sin(toP) * radial + Math.sin(toP + Math.PI / 2) * tang * 0.8;
      } else {
        // Ranged: keep distance and strafe.
        const radial = dToP > want * 1.25 ? 1 : dToP < want * 0.7 ? -1 : 0;
        const tang = e.strafe;
        if (Math.random() < dt * 0.4) e.strafe *= -1;
        mvx = Math.cos(toP) * radial + Math.cos(toP + Math.PI / 2) * tang * 0.8;
        mvy = Math.sin(toP) * radial + Math.sin(toP + Math.PI / 2) * tang * 0.8;
      }

      // Separation so they do not stack.
      for (const o of this.enemies) {
        if (o === e || !o.alive) continue;
        const dd = Math.hypot(o.x - e.x, o.y - e.y);
        const min = e.r + o.r + 6;
        if (dd < min && dd > 0.01) {
          mvx += ((e.x - o.x) / dd) * 0.9;
          mvy += ((e.y - o.y) / dd) * 0.9;
        }
      }

      const m = Math.hypot(mvx, mvy);
      if (m > 0.01) {
        mvx /= m;
        mvy /= m;
      }

      // Start an attack when in range with line of sight. Kane attacks by
      // ear alone — no sight needed, just a sound and the reach of his arm.
      const soundAim = this.soundDir(e);
      const canAttack =
        e.kind === 'ronin'
          ? e.cd <= 0 && dToP < Math.max(e.preferred * 1.8, 150) && this.hasLOS(e, p.x, p.y)
          : e.weapon !== 'none'
            ? e.cd <= 0 && dToP < want * 1.9 && dToP > want * 0.45 && this.hasLOS(e, p.x, p.y)
            : soundAim !== null && dToP < e.preferred * 1.6;
      if (canAttack) {
        e.state = 'telegraph';
        e.t = def.tell;
        mvx = 0;
        mvy = 0;
      }

      // Lost you? Give it half a beat, then go and look where you were.
      // Unless you are Kane, and you are still making noise: he has not lost you.
      const stillHeard = e.kind === 'kane' && p.moveNoise > 0 && dToP < this.footReach(e);
      if (!sees && !stillHeard) {
        e.loseT += dt;
        if (e.loseT > 0.55) {
          e.state = 'search';
          e.searchT = 3.4;
          e.scanT = 0;
          e.scanDir = Math.random() < 0.5 ? -1 : 1;
          this.fx.text(e.x, e.y - e.r * 2.8, '?', '#9aa0ad', 17);
        }
      }
    } else if (e.state === 'patrol') {
      // Nobody has seen you. He walks his patch with his head on a swivel.
      e.wpT -= dt;
      const dwp = Math.hypot(e.wpX - e.x, e.wpY - e.y);
      if (dwp < 36 || e.wpT <= 0) this.pickWaypoint(e);
      const a = angleTo(e.x, e.y, e.wpX, e.wpY);
      mvx = Math.cos(a) * 0.62;
      mvy = Math.sin(a) * 0.62;
      e.scanT += dt;
      const look = a + Math.sin(e.scanT * 2.1) * 0.55;
      e.aim = approachAngle(e.aim, look, 4 * dt);
      e.face = dampAngle(e.face, look, 5, dt);
    } else if (e.state === 'search') {
      // You slipped away. He goes to where he last saw you, then looks around.
      const dls = Math.hypot(e.lastSeenX - e.x, e.lastSeenY - e.y);
      if (dls > 34) {
        // Around the walls, not into them: the route to where you were.
        const step = this.nextWalkStep(e, e.lastSeenX, e.lastSeenY);
        const a = angleTo(e.x, e.y, step.x, step.y);
        mvx = Math.cos(a);
        mvy = Math.sin(a);
        e.aim = approachAngle(e.aim, a, 6 * dt);
        e.face = dampAngle(e.face, a, 6, dt);
        e.searchT = Math.max(e.searchT, 1.4);
      } else {
        e.searchT -= dt;
        e.scanT += dt;
        // Arrived, and nothing there: look around. Turn slow on the spot and
        // sweep the head wider than the body — until you step out and meet his
        // eyes, or he gives up and walks his patch again.
        e.face += e.scanDir * 0.95 * dt;
        const look = e.face + Math.sin(e.scanT * 1.9) * 1.9;
        e.aim = approachAngle(e.aim, look, 5 * dt);
        if (e.searchT <= 0) {
          e.state = 'patrol';
          e.noiseAlerted = false;
          this.pickWaypoint(e);
        }
      }
    }

    const mm = Math.hypot(mvx, mvy);
    if (mm > 1.01) {
      mvx /= mm;
      mvy /= mm;
    }
    if (noMove) {
      mvx = 0;
      mvy = 0;
    }

    const sp = e.speed * (e.state === 'telegraph' ? 0.25 : 1);
    e.vx = damp(e.vx, mvx * sp, 10, dt);
    e.vy = damp(e.vy, mvy * sp, 10, dt);
    e.x += e.vx * dt;
    e.y += e.vy * dt;

    const out = { x: e.x, y: e.y };
    resolveCircleProps(out.x, out.y, e.r, r.props, out);
    const c = clampToRoom(out.x, out.y, e.r, r.w, r.h, 30);
    e.x = c.x;
    e.y = c.y;

    // The mop swing lands: you go, down the line he aimed it.
    if (e.isBoss && e.kind === 'boss' && e.auxT > 0 && e.launchedCd > 0) {
      e.launchedCd -= dt;
      if (!p.launchedT) {
        p.launchedDirX = Math.cos(e.aim);
        p.launchedDirY = Math.sin(e.aim);
        p.launchedT = 1.4;
        p.launchedHit = false;
        p.crouch = false;
        p.vx = 0;
        p.vy = 0;
        this.camera.addShake(8);
        this.audio.mop();
        this.fx.text(e.x, e.y - e.r * 3, 'MOP!', '#e8b54a', 20);
      }
      if (p.launchedT > 0) {
        const perp = Math.abs(-Math.sin(e.aim) * (p.x - e.x) + Math.cos(e.aim) * (p.y - e.y));
        const along = Math.cos(e.aim) * (p.x - e.x) + Math.sin(e.aim) * (p.y - e.y);
        if (perp < e.r + p.r + 20 && along > 0) p.launchedHit = true;
      }
    }

    // Contact damage.
    const touch = e.r + p.r + 2;
    if (dToP < touch && e.contactCd <= 0 && p.iFrames <= 0 && p.dashT <= 0) {
      e.contactCd = 0.85;
      this.hurtPlayer(e.damage * (e.kind === 'brute' || e.isBoss ? 1.3 : 1), toP);
      e.knockX -= Math.cos(toP) * 260;
      e.knockY -= Math.sin(toP) * 260;
    }
  }

  /** Vision cone, range, and walls. Kane sees nothing at all — hence canSee. */
  private canSee(e: Enemy): boolean {
    const p = this.player;
    const d = Math.hypot(p.x - e.x, p.y - e.y);
    if (d > e.seeRange) return false;
    // Close enough to feel, even with a wall between.
    if (d < 80) return true;
    if (!this.hasLOS(e, p.x, p.y)) return false;
    return Math.abs(angDiff(e.face, angleTo(e.x, e.y, p.x, p.y))) < e.fov;
  }
  private hasLOS(e: Enemy, tx: number, ty: number): boolean {
    const a = angleTo(e.x, e.y, tx, ty);
    const d = Math.hypot(tx - e.x, ty - e.y);
    return rayHitProp(e.x, e.y, Math.cos(a), Math.sin(a), d, this.room.props) === null;
  }
  /** Anything a body would bump into — the search walks the plan, not the ghosts. */
  private blocksWalk(p: Prop): boolean {
    return p.solid && p.kind !== 'sign' && p.kind !== 'mirror';
  }
  /** A straight, walkable line between two points — walls block it, air does not. */
  private walkable(x0: number, y0: number, x1: number, y1: number): boolean {
    const a = angleTo(x0, y0, x1, y1);
    const d = Math.hypot(x1 - x0, y1 - y0);
    return rayHitProp(x0, y0, Math.cos(a), Math.sin(a), d, this.room.props, this.blocksWalk) === null;
  }

  /**
   * A wander target for an enemy who has not seen you — clear of the walls,
   * and on a walkable route to him. Nobody plans to walk into a wall and
   * find out the hard way.
   */
  private pickWaypoint(e: Enemy) {
    const r = this.room;
    for (let i = 0; i < 18; i++) {
      const x = 130 + Math.random() * (r.w - 260);
      const y = 130 + Math.random() * (r.h - 260);
      const at = propAt(x, y, r.props);
      if (at && at.solid) continue;
      if (!this.walkable(e.x, e.y, x, y)) continue;
      e.wpX = x;
      e.wpY = y;
      e.wpT = 2.5 + Math.random() * 4;
      return;
    }
    e.wpX = e.x;
    e.wpY = e.y;
    e.wpT = 2;
  }

  /**
   * The search walk: a straight line toward where you were last seen, but if
   * a wall is in the way he follows it around — waypoint to waypoint — instead
   * of pressing his face into it. Up to three hops.
   */
  private nextWalkStep(e: Enemy, tx: number, ty: number): { x: number; y: number } {
    if (this.walkable(e.x, e.y, tx, ty)) return { x: tx, y: ty };
    const a = angleTo(e.x, e.y, tx, ty);
    const d = Math.hypot(tx - e.x, ty - e.y);
    // Fan out from the blocked bearing until one of them is a clean route.
    const tries = [0.4, -0.4, 0.8, -0.8, 1.3, -1.3];
    for (const t of tries) {
      const a2 = a + t;
      const x2 = clamp(e.x + Math.cos(a2) * d, 90, this.room.w - 90);
      const y2 = clamp(e.y + Math.sin(a2) * d, 90, this.room.h - 90);
      if (this.walkable(e.x, e.y, x2, y2)) return { x: x2, y: y2 };
      // And if even the detour is blocked, take half a step around it.
      const hx = clamp(e.x + Math.cos(a2) * 170, 90, this.room.w - 90);
      const hy = clamp(e.y + Math.sin(a2) * 170, 90, this.room.h - 90);
      if (this.walkable(e.x, e.y, hx, hy)) {
        const a3 = angleTo(hx, hy, tx, ty);
        return { x: clamp(hx + Math.cos(a3) * 60, 90, this.room.w - 90), y: clamp(hy + Math.sin(a3) * 60, 90, this.room.h - 90) };
      }
    }
    return { x: tx, y: ty };
  }

  private enemyFire(e: Enemy) {
    const p = this.player;
    const a0 = angleTo(e.x, e.y, p.x, p.y);
    // Guns bark softer than they used to: lead got cheaper. Swords are not
    // guns — Kane's steel and the Ronin's cut stay at full price.
    const gun = (dmg: number, kind: Bullet['kind']) => (kind === 'sword' ? dmg : dmg * 0.72);
    const mk = (a: number, speed: number, dmg: number, kind: Bullet['kind'], r = 3, life = 0.9) => {
      this.bullets.push({
        x: e.x + Math.cos(a) * e.r * 1.7,
        y: e.y + Math.sin(a) * e.r * 1.7,
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        r, dmg: gun(dmg, kind), life, from: 'enemy', pierce: 0, kind, hitIds: [], trail: 0,
      });
    };
    switch (e.kind) {
      case 'shotgunner':
        for (let i = 0; i < 5; i++) mk(a0 + (i - 2) * 0.14, 780, e.damage * 0.6, 'enemy', 2.8, 0.42);
        this.audio.shot('enemy');
        break;
      case 'sniper':
        mk(a0, 1500, e.damage, 'enemy', 3.4, 1.2);
        this.audio.shot('rifle');
        break;
      case 'shield':
        for (let i = 0; i < 2; i++) mk(a0 + (i - 0.5) * 0.1, 820, e.damage * 0.7, 'enemy', 3, 0.7);
        this.audio.shot('enemy');
        break;
      case 'sentinel':
        // A fan of heavy shells: slow enough to read, heavy enough to hurt.
        // hitIds[-1] tags them as his: the test counts these, not the room's.
        for (let i = 0; i < 4; i++) this.bullets.push({
          x: e.x + Math.cos(a0 + (i - 1.5) * 0.13) * e.r * 1.7,
          y: e.y + Math.sin(a0 + (i - 1.5) * 0.13) * e.r * 1.7,
          vx: Math.cos(a0 + (i - 1.5) * 0.13) * 560, vy: Math.sin(a0 + (i - 1.5) * 0.13) * 560,
          r: 4, dmg: e.damage * 0.72, life: 0.8, from: 'enemy', pierce: 0, kind: 'enemy', hitIds: [-1], trail: 0,
        });
        this.audio.shot('shotgun');
        this.camera.addShake(2);
        break;
      case 'boss': {
        const phase = e.bossPhase ?? 0;
        const n = phase === 2 ? 9 : phase === 1 ? 7 : 5;
        for (let i = 0; i < n; i++) mk(a0 + (i - (n - 1) / 2) * 0.13, 900, e.damage * 0.7, 'boss', 3.4, 0.9);
        this.audio.shot('shotgun');
        this.camera.addShake(4);
        if (phase >= 1 && Math.random() < 0.5) {
          // Fan of extra shells on a delay-free second burst.
          for (let i = 0; i < 3; i++) mk(a0 + (i - 1) * 0.3, 700, e.damage * 0.5, 'boss', 3, 0.8);
        }
        break;
      }
      case 'kane': {
        // The jab. A long, fast lunge of steel — block it with your knees.
        const dmg = e.damage * 0.85;
        mk(a0, 980, dmg, 'sword', 6.5, 0.34);
        mk(a0 + 0.05, 760, dmg * 0.7, 'sword', 5.5, 0.42);
        mk(a0 - 0.05, 760, dmg * 0.7, 'sword', 5.5, 0.42);
        this.audio.melee();
        this.fx.sparks(e.x + Math.cos(a0) * e.r * 1.8, e.y + Math.sin(a0) * e.r * 1.8, a0, 8, '#dfe6f2');
        break;
      }
      case 'winston': {
        // The manager's gold. It hurts more than it looks.
        mk(a0, 940, e.damage, 'coin', 4.2, 0.85);
        this.audio.shot('pistol');
        this.fx.sparks(e.x + Math.cos(a0) * e.r * 1.8, e.y + Math.sin(a0) * e.r * 1.8, a0, 5, '#e8b54a');
        break;
      }
      case 'ronin': {
        // The draw-cut. One long line of steel, faster than the eye agrees with.
        const a = angleTo(e.x, e.y, p.x, p.y);
        e.aim = a;
        e.face = a;
        mk(a, 1250, e.damage, 'sword', 5.5, 0.3);
        this.audio.melee();
        this.fx.sparks(e.x + Math.cos(a) * e.r * 1.8, e.y + Math.sin(a) * e.r * 1.8, a, 10, '#dfe8f6', 1.2);
        this.camera.addShake(2.5);
        break;
      }
      default:
        mk(a0 + (Math.random() - 0.5) * 0.08, 900, e.damage, 'enemy', 3, 0.85);
        this.audio.shot('enemy');
    }
    this.fx.muzzle(e.x + Math.cos(a0) * e.r * 1.9, e.y + Math.sin(a0) * e.r * 1.9, 18, '#ffd9a0');
    this.glows.push({ x: e.x, y: e.y, r: 90, color: '#ffcf90', a: 0.35 });
  }

  /**
   * Kane's sword: thrown, or hurled home. Either way it is going to pass
   * through whatever it meets on the way.
   */
  private throwSword(e: Enemy, a: number, back: boolean) {
    const speed = back ? 820 : 940;
    this.bullets.push({
      x: e.x + Math.cos(a) * e.r * 1.6, y: e.y + Math.sin(a) * e.r * 1.6,
      vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
      r: 5.5, dmg: e.damage * (back ? 0.9 : 0.75), life: back ? 0.62 : 0.8,
      from: 'enemy', pierce: 99, kind: 'sword',
      hitIds: [], trail: 0, ret: back, homeId: e.id, spin: 0,
    });
    this.audio.melee();
    this.fx.ring(e.x, e.y, 30, 'rgba(223,230,242,0.9)', 0.22);
  }

  /** The parry window: a blade swing open, and the shot inside its arc. */
  private parryOpen(bx: number, by: number): boolean {
    const p = this.player;
    if (p.meleeT <= 0) return false;
    const ws = p.weapons[p.slot];
    if (!ws?.def.blade) return false;
    const d = Math.hypot(bx - p.x, by - p.y);
    if (d > p.r + 56) return false;
    const a = angleTo(p.x, p.y, bx, by);
    let diff = Math.abs(((a - p.meleeAngle + Math.PI) % TAU) - Math.PI);
    if (diff > Math.PI) diff = TAU - diff;
    return diff < 1.35;
  }

  private damageEnemy(e: Enemy, dmg: number, dir: number, melee = false, pierceShield = false) {
    if (!e.alive) return;
    let d = dmg;
    if (e.kind === 'shield' && !pierceShield) {
      // Frontal plate: only hurt him from the side or behind.
      const facing = angleTo(e.x, e.y, this.player.x, this.player.y);
      let diff = Math.abs(((dir - facing + Math.PI) % TAU) - Math.PI);
      if (diff > Math.PI) diff = TAU - diff;
      if (diff < 1.15) {
        d *= 0.22;
        this.fx.sparks(e.x + Math.cos(dir + Math.PI) * e.r, e.y + Math.sin(dir + Math.PI) * e.r, dir + Math.PI, 6, '#cfe4ff', 1.2);
        this.audio.hit();
      }
    }
    e.hp -= d;
    e.hitFlash = 1;
    // Floating damage number: how much HP this hit took off, in gold for guns
    // and orange for the blade. Bigger numbers for bigger hits. And once the
    // kata is running hot (×1.5 and up), the numbers run hot with it.
    const hot = this.combo >= 6;
    this.fx.text(
      e.x + (Math.random() - 0.5) * 16,
      e.y - e.r * 2.2,
      String(Math.round(d)),
      melee ? '#ff9a5a' : hot ? '#ff9a7a' : '#ffd36a',
      (d >= 60 ? 20 : 14) + (hot ? 2 : 0),
    );
    // Somebody is shooting: even the ones who never saw you turn around.
    e.spotT = 2.2;
    e.loseT = 0;
    if (e.state === 'patrol') {
      e.state = 'seek';
      e.face = dir;
      e.aim = dir;
    } else if (e.state === 'search' && e.searchT > 1.2) {
      e.state = 'seek';
    }
    if (!melee) {
      const kb = e.kind === 'brute' || e.isBoss ? 40 : 130;
      e.knockX += Math.cos(dir) * kb;
      e.knockY += Math.sin(dir) * kb;
    }
    this.fx.blood(e.x, e.y, dir, melee ? 10 : 6);
    if (e.hp <= 0) this.killEnemy(e, dir);
    else this.audio.hit();
  }

  /** Win a trophy: it is remembered forever, and it calls out once. */
  private unlock(id: string) {
    if (this.ach.has(id)) return;
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (!def) return;
    this.ach.add(id);
    localStorage.setItem('baba-yaga-ach', JSON.stringify([...this.ach]));
    this.achToasts.push({ name: def.name, sub: def.sub, t: 2.8, max: 2.8 });
    this.audio.achievement();
  }

  private killEnemy(e: Enemy, dir: number) {
    e.alive = false;
    e.deathT = 0;
    // The body will fall along the line the bullet travelled.
    e.fallDir = dir;
    this.kills++;
    this.player.kills++;
    this.room.kills++;

    // Trophies: the arena keeps score of these, not just the floor.
    this.unlock('first-blood');
    if (this.streakN >= 2) this.unlock('double');
    if (e.isBoss) this.unlock(e.kind);
    if (e.kind === 'ronin') this.unlock('ronin');

    // Gun kata.
    this.combo++;
    this.comboT = 2.5 * this.mods.comboWindow;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    // Back-to-back kills within the window announce themselves.
    this.streakN = this.streakT > 0 ? this.streakN + 1 : 1;
    this.streakT = 2.5 * this.mods.comboWindow;
    if (this.streakN >= 2) {
      // streakN 2 is a double: the titles are zero-based from there.
      const idx = Math.min(this.streakN - 2, STREAK_TITLES.length - 1);
      this.streak = {
        title: `${STREAK_TITLES[idx] ?? `×${this.streakN}`}`, t: 1.1, max: 1.1,
      };
      this.audio.streak(this.streakN);
    }
    const gained = Math.round(e.scoreVal * this.mult * DIFFS[this.diffIndex].score);
    this.score += gained;
    this.fx.text(e.x, e.y - 26, `+${gained}`, this.combo >= 4 ? '#ffd36a' : '#f0e6d2', this.combo >= 4 ? 22 : 16);
    if (this.combo >= 3) {
      this.fx.text(e.x, e.y - 48, `×${this.combo}`, '#ff7a5a', 20);
    }
    // The kill feed: the last few names that fell, so the corner of the
    // screen keeps a ledger of the room you are killing.
    this.killFeed.unshift({ name: ENEMIES[e.kind].name, t: 3 });
    if (this.killFeed.length > 3) this.killFeed.length = 3;

    // The floor remembers.
    this.decals?.blood(e.x, e.y, e.isBoss ? 3.4 : 1.1 + Math.random() * 0.7, dir);
    this.decals?.smear(e.x, e.y, dir, 30 + Math.random() * 40);
    this.decals?.blood(e.x + Math.cos(dir) * 26, e.y + Math.sin(dir) * 26, 0.6, dir);
    this.fx.blood(e.x, e.y, dir, e.isBoss ? 34 : 16, e.isBoss ? 1.6 : 1);
    this.fx.ring(e.x, e.y, e.r * 2.2, 'rgba(255,90,90,0.7)', 0.3);

    this.hitStop = Math.max(this.hitStop, e.isBoss ? 0.16 : 0.05);
    this.camera.addShake(e.isBoss ? 16 : 4.5);
    this.audio.kill();
    if (e.isBoss) {
      this.slowT = 1.1;
      this.slowScale = 0.28;
      this.camera.addPunch(0.16);
      this.audio.clear();
    } else if (this.aliveEnemyCount() === 0 && this.room.pendingSpawns.length === 0) {
      // Last kill in the room: finisher slow-mo.
      this.slowT = 0.55;
      this.slowScale = 0.3;
      this.camera.addPunch(0.1);
    }

    // Drops: everything a man was carrying goes down where he fell — no
    // end-of-room dump, the floor is stocked kill by kill. Gilded rooms pay
    // richer: the dead leave more behind.
    const dm = this.room.gilded ? 2.2 : 1;
    if (Math.random() < (e.isBoss ? 1 : 0.4 * dm)) this.dropPickup(e.x, e.y, 'ammo');
    if (Math.random() < (e.isBoss ? 1 : 0.09 * dm)) this.dropPickup(e.x, e.y, 'health');
    // The Continental's little bottle: rare on the floor, guaranteed on a boss.
    if (Math.random() < (e.isBoss ? 1 : 0.05 * dm)) this.dropPickup(e.x, e.y, 'tonic');
    if (Math.random() < (e.isBoss ? 1 : 0.04 * dm)) this.dropPickup(e.x + 14, e.y - 12, 'espresso');
    // The Cleaner always leaves a way back from the dead on the floor.
    if (e.kind === 'boss') this.dropPickup(e.x - 26, e.y + 12, 'marker');
    if (e.kind === 'ronin') {
      // The blade is his whole business. It goes down with him, and it goes.
      this.dropPickup(e.x, e.y, 'katana');
      if (Math.random() < 0.6) this.dropPickup(e.x + 30, e.y + 10, 'health');
    }
    const gunChance = e.isBoss ? 1 : e.kind === 'rusher' ? 0.06 : 0.24;
    if (Math.random() < gunChance) {
      let gun = dropGunFor(e.kind, this.roomIndex, Math.random);
      // The blade was collected and the room is out of lead: the dead still
      // leave their sidearms on the floor, and the belt takes it.
      if (!gun && this.player.katana && Math.random() < 0.3) {
        gun = { id: 'tica', mods: pickMods(1, this.roomIndex, Math.random) };
      }
      if (gun) {
        this.dropPickup(e.x, e.y, 'weapon', undefined, gun.id, gun.mods);
        this.roomGunDropped = true;
      }
    }
    // Somebody was carrying spare parts.
    if (!e.isBoss && Math.random() < 0.14) {
      const mod = pickMods(1, this.roomIndex, Math.random)[0];
      if (mod) this.dropPickup(e.x, e.y, 'mod', mod);
    }
    // Gear comes off a man, or off the Cleaner — never off a table at the end.
    if (e.isBoss || Math.random() < 0.05) {
      const gear = gearFor(this.roomIndex, Math.random, this.kit.gear);
      if (gear) this.dropPickup(e.x + 22, e.y - 10, 'gear', undefined, undefined, undefined, gear);
    }
    // Last man down: the room still owes you the gun it would have stocked.
    if (
      !e.isBoss && !this.roomGunDropped &&
      this.aliveEnemyCount() === 0 && this.room.pendingSpawns.length === 0 &&
      (this.roomIndex % 2 === 0 || this.room.isBoss)
    ) {
      const carried = this.player.weapons.map((w) => w.def.id);
      const gun = randomGun(this.roomIndex, carried, Math.random);
      const mods = pickMods(1, this.roomIndex, Math.random);
      this.dropPickup(e.x, e.y, 'weapon', undefined, gun, mods);
      this.roomGunDropped = true;
    }
  }

  private dropPickup(
    x: number, y: number, kind: Pickup['kind'],
    modId?: string, weaponId?: string, mods?: string[], gearId?: string,
  ) {
    const a = Math.random() * TAU;
    const s = 60 + Math.random() * 120;
    this.pickups.push({
      kind,
      x, y,
      vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      t: 0,
      modId,
      weaponId,
      mods,
      gearId,
      value: kind === 'ammo' ? 1 : kind === 'health' ? 22 : 150,
    });
  }

  private updatePickups(dt: number) {
    const p = this.player;
    // Guns are not vacuumed up. They sit on the floor with a prompt until you
    // press G — otherwise a full inventory swaps the same gun back and forth
    // forever, one drop per frame.
    this.armedGun = null;
    let armedD = 1e9;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const k = this.pickups[i];
      k.t += dt;
      const d = Math.hypot(p.x - k.x, p.y - k.y);
      const still = k.kind === 'weapon' || k.kind === 'katana';
      if (d < 150 && !still) {
        // magnet — small things lean toward you; guns and blades do not move
        // after they land. What you see on the floor is where they fell.
        const a = angleTo(k.x, k.y, p.x, p.y);
        const pull = 620 * (1 - d / 150);
        k.vx += Math.cos(a) * pull * dt;
        k.vy += Math.sin(a) * pull * dt;
      }
      k.vx = damp(k.vx, 0, 3, dt);
      k.vy = damp(k.vy, 0, 3, dt);
      k.x += k.vx * dt;
      k.y += k.vy * dt;
      if (still) {
        if (d < 64 && d < armedD) {
          armedD = d;
          this.armedGun = k;
        }
        continue;
      }
      if (d < p.r + 14) {
        this.pickups.splice(i, 1);
        this.collect(k);
      }
    }
    if (this.armedGun && this.input.btnPressed('pickup')) {
      const i = this.pickups.indexOf(this.armedGun);
      if (i >= 0) this.pickups.splice(i, 1);
      this.collect(this.armedGun);
      this.armedGun = null;
    }
  }

  private collect(k: Pickup) {
    const p = this.player;
    switch (k.kind) {
      case 'ammo': {
        for (const ws of p.weapons) ws.reserve = Math.min(ws.def.reserveMax, ws.reserve + Math.round(ws.def.reserveMax * 0.28));
        this.fx.text(p.x, p.y - 34, 'AMMO', '#e8b54a', 14);
        this.audio.reload(false);
        break;
      }
      case 'health':
        p.hp = Math.min(p.maxHp, p.hp + k.value);
        this.fx.text(p.x, p.y - 34, '+SUIT', '#ff8f8f', 15);
        this.audio.coin();
        break;
      case 'espresso':
        // Twelve seconds of fast hands. Stacking tops it up, never past 24.
        this.espressoT = Math.min(this.espressoT + 12, 24);
        this.fx.text(p.x, p.y - 40, 'THE ESPRESSO', '#8fd6e6', 17);
        this.fx.text(p.x, p.y - 62, 'fast hands', '#c9c6bd', 12);
        this.audio.coin();
        this.unlock('espresso');
        break;
      case 'tonic':
        // Eight seconds of heavy hands. Stacking tops it up, never past 16.
        this.tonicT = Math.min(this.tonicT + 8, 16);
        this.fx.text(p.x, p.y - 40, 'THE TONIC', '#f2d98a', 17);
        this.fx.text(p.x, p.y - 62, '×1.5 DAMAGE', '#e8b54a', 12);
        this.audio.coin();
        this.unlock('tonic');
        break;
      case 'marker':
        // The Cleaner's marker: one more trip back from the dead.
        this.markers++;
        this.score += 150;
        this.fx.text(p.x, p.y - 40, 'THE MARKER', '#e8b54a', 17);
        this.fx.text(p.x, p.y - 62, 'owed a way back', '#c9c6bd', 12);
        this.audio.coin();
        break;
      case 'katana': {
        // THE BLADE is a weapon now, not an upgrade: it rides the belt like
        // any other gun, and Q brings it out. A second blade is just score.
        if (p.weapons.some((w) => w.def.blade)) {
          this.score += 250;
          this.fx.text(p.x, p.y - 40, 'ANOTHER EDGE', '#dfe8f6', 16);
          this.audio.ui(true);
          break;
        }
        p.weapons.push(makeWeapon('katana'));
        p.slot = p.weapons.length - 1;
        p.katana = true;
        this.gunsEver.add('katana');
        localStorage.setItem('baba-yaga-guns', JSON.stringify([...this.gunsEver]));
        this.fx.text(p.x, p.y - 40, 'THE BLADE', '#dfe8f6', 17);
        this.fx.text(p.x, p.y - 62, 'L SWEEP · R SLICE', '#c9c6bd', 12);
        this.score += 200;
        this.audio.ui(true);
        this.unlock('katana');
        break;
      }
      case 'weapon': {
        const id = k.weaponId ?? WEAPON_POOL[Math.floor(Math.random() * WEAPON_POOL.length)];
        const ws = makeWeapon(id, 0.7, k.mods ?? []);
        pushKit(this.kit.guns, id);
        for (const m of ws.mods) if (!this.kit.mods.includes(m)) pushKit(this.kit.mods, m);
        const gunCount = p.weapons.filter((w) => !w.def.blade).length;
        // The armoury ledger: every gun ever carried, across every run.
        this.gunsEver.add(id);
        localStorage.setItem('baba-yaga-guns', JSON.stringify([...this.gunsEver]));
        if (this.gunsEver.size >= 5) this.unlock('arsenal');
        if (gunCount < 2) {
          p.weapons.push(ws);
          p.slot = p.weapons.length - 1;
        } else {
          // Swap, never a vanish: the old gun lands where he was standing,
          // with its magazine still in it, and stays there for whoever wants it.
          // THE BLADE keeps its slot — the swap never touches it.
          const target = p.weapons[p.slot]?.def.blade
            ? p.weapons.reduce((last, w, i) => (w.def.blade ? last : i), -1)
            : p.slot;
          const dropped = p.weapons[target];
          p.weapons[target] = ws;
          const sameGun = dropped && dropped.def.id === id && !dropped.mods.length;
          if (sameGun) {
            // A like-for-like swap: the spare magazine goes back in the box.
          } else if (dropped) {
            const a = Math.random() * TAU;
            this.pickups.push({
              kind: 'weapon',
              x: p.x + Math.cos(a) * 24, y: p.y + Math.sin(a) * 24,
              vx: Math.cos(a) * 90, vy: Math.sin(a) * 90,
              t: 0,
              weaponId: dropped.def.id,
              mods: dropped.mods,
              value: 150,
            });
          }
        }
        this.fx.text(p.x, p.y - 40, WEAPONS[id].name, '#f2d98a', 16);
        if (ws.mods.length) {
          this.fx.text(p.x, p.y - 60, ws.mods.map(attachmentTag).join(' + '), '#8fd6e6', 13);
        }
        this.audio.ui(true);
        break;
      }
      case 'mod': {
        const id = k.modId;
        const a = id ? attachmentById(id) : undefined;
        if (!a) break;
        this.fitMod(a.id);
        break;
      }
      case 'gear': {
        const id = k.gearId;
        if (!id) break;
        const g = gearById(id);
        this.applyGear(id);
        this.kit.gear.push(id);
        this.fx.text(p.x, p.y - 40, g?.name ?? id, '#f2d98a', 17);
        this.fx.text(p.x, p.y - 62, g?.desc ?? '', '#c9c6bd', 12);
        this.score += 150;
        this.audio.ui(true);
        break;
      }
    }
  }

  /**
   * Fit a modifier: onto the gun in your hand if that slot is free, otherwise
   * onto whichever gun you are carrying has one free, and failing that it
   * replaces what was already there. Nothing is wasted.
   */
  private fitMod(id: string) {
    const a = attachmentById(id);
    if (!a) return;
    const p = this.player;
    const slotFree = (ws: typeof p.weapons[number]) => !ws.mods.some((m) => attachmentById(m)?.slot === a.slot);
    let target = slotFree(p.weapons[p.slot]) ? p.weapons[p.slot] : null;
    if (!target) target = p.weapons.find(slotFree) ?? null;
    if (!target) {
      target = p.weapons[p.slot];
      const old = target.mods.find((m) => attachmentById(m)?.slot === a.slot);
      if (old) target.mods.splice(target.mods.indexOf(old), 1);
      target.mods.push(id);
      this.fx.text(p.x, p.y - 40, `${a.name} — swapped`, '#8fd6e6', 15);
    } else {
      target.mods.push(id);
      this.fx.text(p.x, p.y - 40, a.name, '#8fd6e6', 15);
      this.fx.text(p.x, p.y - 60, a.desc, '#c9c6bd', 12);
    }
    if (!this.kit.mods.includes(id)) pushKit(this.kit.mods, id);
    this.audio.reload(false);
    this.audio.ui();
  }

  private updateDaisy(dt: number) {
    if (!this.hasDaisy) return;
    const p = this.player;
    const d = this.daisy;
    d.t += dt;
    const tx = p.x - Math.cos(p.aim) * 46 + Math.cos(d.t * 0.7) * 22;
    const ty = p.y - Math.sin(p.aim) * 46 + Math.sin(d.t * 0.9) * 22;
    const dx = tx - d.x;
    const dy = ty - d.y;
    const dd = Math.hypot(dx, dy);
    const moving = dd > 6;
    if (moving) {
      const sp = Math.min(420, dd * 4);
      d.x += (dx / dd) * sp * dt;
      d.y += (dy / dd) * sp * dt;
      d.face = dampAngle(d.face, Math.atan2(dy, dx), 12, dt);
    }
    d.barkCd -= dt;
    // Her paws write where she has gone, the same as the suit's footprints.
    if (moving && this.decals) {
      this.dogFootDist += dd;
      if (this.dogFootDist > 26) {
        this.dogFootDist = 0;
        this.dogFootSide *= -1;
        const dir = Math.atan2(dy, dx);
        const off = this.dogFootSide * 4;
        this.decals?.step(
          d.x + Math.cos(dir + Math.PI / 2) * off,
          d.y + Math.sin(dir + Math.PI / 2) * off,
          dir,
        );
      }
    }
    if (d.barkCd <= 0) {
      // Bark: nearby enemies turn around and lose their nerve.
      let someone = false;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (Math.hypot(e.x - d.x, e.y - d.y) < 210) {
          e.stun = Math.max(e.stun, 1.1);
          e.cd = Math.max(e.cd, 0.8);
          // The turn: he looks at the dog instead of at you, and the last
          // place he had you becomes a rumour until the bark wears off.
          e.aim = Math.atan2(d.y - e.y, d.x - e.x);
          e.face = e.aim;
          e.lastSeenX = d.x + (Math.random() - 0.5) * 160;
          e.lastSeenY = d.y + (Math.random() - 0.5) * 160;
          someone = true;
        }
      }
      this.audio.bark();
      this.fx.ring(d.x, d.y, 40, 'rgba(255,220,160,0.8)', 0.4);
      if (someone) this.fx.text(d.x, d.y - 26, 'BARK', '#ffd9a0', 15);
      // The dog earns his own shelf: one bark, one room turned around.
      this.barks++;
      if (someone) this.unlock('daisy');
      d.barkCd = 8 + Math.random() * 4;
    }
  }

  // --------------------------------------------------------------------------
  // bullets, props, damage
  // --------------------------------------------------------------------------

  private updateBullets(dt: number) {
    const r = this.room;
    const p = this.player;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      const px = b.x;
      const py = b.y;

      // The sword coming home bends back toward the hand that threw it.
      if (b.ret && b.homeId !== undefined) {
        const home = this.enemies.find((o) => o.id === b.homeId && o.alive);
        if (home) {
          const a = angleTo(b.x, b.y, home.x, home.y);
          const sp = Math.hypot(b.vx, b.vy) || 820;
          b.vx = Math.cos(a) * sp;
          b.vy = Math.sin(a) * sp;
          b.spin = (b.spin ?? 0) + dt * 22;
          if (dist2(b.x, b.y, home.x, home.y) < (home.r + 14) * (home.r + 14)) {
            this.bullets.splice(i, 1);
            continue;
          }
        } else {
          b.ret = false;
        }
      }

      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      const stepLen = Math.hypot(b.x - px, b.y - py);
      const dx = b.vx;
      const dy = b.vy;
      let dead = b.life <= 0;

      if (!dead) {
        // Props. Swords and coins pass straight through them.
        if (b.kind !== 'sword' && b.kind !== 'coin') {
          const hit = rayHitProp(px, py, dx / (Math.hypot(dx, dy) || 1), dy / (Math.hypot(dx, dy) || 1), stepLen, r.props);
          if (hit) {
            const hx = px + (dx / (Math.hypot(dx, dy) || 1)) * hit.t;
            const hy = py + (dy / (Math.hypot(dx, dy) || 1)) * hit.t;
            this.hitProp(hit.prop, b.dmg, Math.atan2(dy, dx));
            this.decals?.hole(hx, hy, b.from === 'player' ? 2.4 : 2);
            dead = true;
          }
        }
      }

      if (!dead && b.from === 'player') {
        for (const e of this.enemies) {
          if (!e.alive || b.hitIds.includes(e.id)) continue;
          if (segCircle(px, py, b.x, b.y, e.x, e.y, e.r + b.r)) {
            const a = Math.atan2(dy, dx);
            b.hitIds.push(e.id);
            this.damageEnemy(e, b.dmg * (this.tonicT > 0 ? 1.5 : 1), a);
            this.decals?.hole(e.x - Math.cos(a) * e.r * 0.6, e.y - Math.sin(a) * e.r * 0.6, 2);
            if (b.pierce > 0) b.pierce--;
            else dead = true;
            break;
          }
        }
      } else if (!dead && b.from === 'enemy') {
        // THE BLADE answers lead: a swing mid-flight knocks the shot aside.
        if (this.parryOpen(b.x, b.y)) {
          dead = true;
          this.parries++;
          this.unlock('parry');
          this.combo += this.parryValue;
          this.comboT = 2.5 * this.mods.comboWindow;
          this.fx.sparks(b.x, b.y, Math.atan2(b.y - p.y, b.x - p.x), 7, '#dfe6f2', 1.1);
          this.fx.text(
            p.x, p.y - p.r * 3.4,
            this.parryValue > 1 ? `PARRY ×${this.parryValue}` : 'PARRY',
            this.parryValue > 1 ? '#8fd6e6' : '#dfe6f2', 15,
          );
          this.audio.hit();
        } else if (p.iFrames <= 0 && p.dashT <= 0 && segCircle(px, py, b.x, b.y, p.x, p.y, p.r + b.r)) {
          this.hurtPlayer(b.dmg, Math.atan2(dy, dx));
          dead = true;
        }
      }

      // Bounds. Walls stop bullets; Kane's sword ricochets off them.
      if (!dead && (b.x < 20 || b.x > r.w - 20 || b.y < 20 || b.y > r.h - 20)) {
        if (b.kind === 'sword' && !b.ret) {
          b.vx *= -0.9;
          b.vy *= -0.9;
          b.x = clamp(b.x, 20, r.w - 20);
          b.y = clamp(b.y, 20, r.h - 20);
          this.audio.hit();
          this.fx.sparks(b.x, b.y, Math.atan2(b.vy, b.vx), 5, '#dfe6f2');
        } else {
          this.decals?.hole(clamp(b.x, 20, r.w - 20), clamp(b.y, 20, r.h - 20), 2);
          dead = true;
        }
      }

      if (dead) this.bullets.splice(i, 1);
    }
  }

  private hitProp(pr: Prop, dmg: number, dir: number) {
    if (pr.dead || !pr.destructible) return;
    pr.hp -= dmg;
    pr.flash = 1;
    const col = pr.kind === 'mirror' ? '#cfeaf7' : pr.tint;
    this.fx.debris(pr.x, pr.y, 6, col);
    if (pr.kind === 'mirror') this.fx.glass(pr.x, pr.y, 12);
    if (pr.hp <= 0) {
      pr.dead = true;
      this.audio.glass();
      this.fx.glass(pr.x, pr.y, 22);
      this.fx.debris(pr.x, pr.y, 16, col);
      this.fx.smoke(pr.x, pr.y, 6);
      this.decals?.glass(pr.x, pr.y, Math.max(pr.w, pr.h));
      this.decals?.blood(pr.x, pr.y, 0.4, dir);
      if (pr.kind === 'chandelier') {
        this.fx.ring(pr.x, pr.y, 60, 'rgba(255,220,150,0.9)', 0.5);
        this.audio.explosion();
        this.camera.addShake(9);
        this.decals?.scorch(pr.x, pr.y, 70);
        // Falling crystal damages everyone nearby.
        for (const e of this.enemies) {
          if (e.alive && Math.hypot(e.x - pr.x, e.y - pr.y) < 120) this.damageEnemy(e, 45, angleTo(pr.x, pr.y, e.x, e.y));
        }
      }
      this.score += 15;
    }
  }

  private hurtPlayer(dmg: number, dir: number) {
    const p = this.player;
    if (p.iFrames > 0 || p.dashT > 0 || !p.alive) return;
    // The suit holds at half a breath: a hit that would kill leaves one.
    if (p.hp - dmg <= 0 && this.saves > 0) {
      this.saves--;
      p.hp = 1;
      p.iFrames = 1.2;
      this.unlock('holds');
      this.fx.ring(p.x, p.y, 54, 'rgba(232,181,74,0.85)', 0.5);
      this.fx.text(p.x, p.y - 44, 'THE SUIT HOLDS', '#f2d98a', 17);
      this.fx.text(p.x, p.y - 66, 'one half-breath left', '#c9c6bd', 12);
      this.audio.hurt();
      return;
    }
    p.hp -= dmg;
    p.iFrames = 0.75 * this.mods.iframes;
    p.hitFlash = 1;
    this.room.damageTaken += dmg;
    this.combo = 0;
    this.comboT = 0;
    this.camera.addShake(6 + dmg * 0.2);
    this.audio.hurt();
    this.fx.blood(p.x, p.y, dir, 10);
    this.decals?.blood(p.x, p.y, 0.5, dir);
    this.hitStop = Math.max(this.hitStop, 0.06);
    if (p.hp <= 0) {
      if (this.markers > 0 && !this.usedMarker) {
        this.usedMarker = true;
        this.markers--;
        p.hp = p.maxHp * 0.6;
        p.iFrames = 2.2;
        this.fx.ring(p.x, p.y, 120, 'rgba(232,181,74,0.95)', 0.7);
        this.fx.text(p.x, p.y - 60, 'THE MARKER', '#e8b54a', 26);
        this.audio.boss();
        this.camera.addPunch(0.14);
        this.slowT = 0.9;
        this.slowScale = 0.35;
        for (const e of this.enemies) {
          if (e.alive && Math.hypot(e.x - p.x, e.y - p.y) < 220) {
            e.stun = 1.4;
            e.knockX += ((e.x - p.x) / 40) * 200;
            e.knockY += ((e.y - p.y) / 40) * 200;
          }
        }
      } else {
        p.alive = false;
        p.hp = 0;
        this.audio.death();
        this.audio.stopMusic();
        // The death sentence, earned: name what ended the run, and let the
        // difficulty speak for itself. The killer is the nearest living enemy
        // at the moment the suit fell — honest enough, and it never lies.
        let killer: Enemy | null = null;
        let kd = 1e9;
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const d = Math.hypot(e.x - p.x, e.y - p.y);
          if (d < kd) { kd = d; killer = e; }
        }
        this.causeText = killer && kd < 320 ? ENEMIES[killer.kind].name : 'THE ROOM';
        this.causeSub =
          this.diffIndex === 0
            ? 'professional — and it still ended you'
            : this.diffIndex === 2
              ? 'excommunicated, as ever'
              : 'baba yaga, in the end';
        // Death is not a cut. One beat of slow motion while the room keeps
        // moving, then the screen.
        this.state = 'dying';
        this.dyingT = 1.15;
        this.goDriftT = 0;
        this.slowT = 1;
        this.slowScale = 0.3;
        this.camera.addPunch(0.15);
        this.decals?.blood(p.x, p.y, 2.6, dir);
        this.fx.blood(p.x, p.y, dir, 30, 1.4);
        if (this.score > this.best) {
          this.best = this.score;
          this.newBest = true;
          localStorage.setItem(`baba-yaga-best-${this.diffIndex}`, String(this.best));
        }
        this.careerRuns += 1;
        this.careerKills += this.kills;
        this.careerDeepest = Math.max(this.careerDeepest, this.room.floor);
        this.careerBestKata = Math.max(this.careerBestKata, this.bestCombo);
        localStorage.setItem('baba-yaga-runs', String(this.careerRuns));
        localStorage.setItem('baba-yaga-ghost', String(this.careerGhost));
        localStorage.setItem('baba-yaga-kills', String(this.careerKills));
        localStorage.setItem('baba-yaga-deepest', String(this.careerDeepest));
        localStorage.setItem('baba-yaga-kata', String(this.careerBestKata));
        // The career trophies, judged on the totals that just landed.
        if (this.careerKills >= 100) this.unlock('kills-100');
        if (this.careerKills >= 500) this.unlock('kills-500');
        if (this.careerBestKata >= 10) this.unlock('kata-10');
        if (this.careerRuns >= 10) this.unlock('regular');
        if (this.careerDeepest >= 2) this.unlock('deeper');
      }
    }
  }

  // --------------------------------------------------------------------------
  // room flow
  // --------------------------------------------------------------------------

  private remainingEnemies(): number {
    return this.aliveEnemyCount() + this.room.pendingSpawns.length;
  }

  private checkRoomClear(dt: number) {
    const r = this.room;
    if (r.cleared) {
      r.clearT += dt;
      if (r.clearT > 1.5 && !this.exit && this.state === 'playing') {
        this.openExit();
      }
      return;
    }
    if (
      r.wavesSpawned >= r.waves.length &&
      r.waves.length > 0 &&
      this.remainingEnemies() === 0
    ) {
      r.cleared = true;
      r.clearT = 0;
      this.roomsCleared++;
      this.audio.clear();
      this.grade = { letter: this.gradeForRoom(), t: 3 };
      // A clean room, every time: the ledger counts the ghosts, and the
      // ledger writes itself while you are still standing.
      if (r.damageTaken === 0) {
        this.careerGhost += 1;
        localStorage.setItem('baba-yaga-ghost', String(this.careerGhost));
      }
      // The clear line names the room AND the time: the clock you just
      // watched becomes the trophy you read.
      const ct = Math.floor(r.time);
      this.banner = {
        title: 'ROOM CLEAR',
        sub: `${this.room.name}  ·  ${Math.floor(ct / 60)}:${String(ct % 60).padStart(2, '0')}`,
        t: 1.6, max: 1.6,
      };
      if (r.gilded) {
        // The gilded rooms pay a bonus on top of the richer drops.
        this.score += 150;
        this.fx.text(this.player.x, this.player.y - 50, 'GILDED  +150', '#f2d98a', 18);
      }
      if (r.damageTaken === 0) this.unlock('flawless');
      if (this.diffIndex === 0) this.unlock('professional');
      // Top up mags between rooms.
      for (const ws of this.player.weapons) {
        ws.reserve = Math.min(ws.def.reserveMax, ws.reserve + Math.round(ws.def.reserveMax * 0.3));
      }
    }
  }

  private gradeForRoom(): string {
    const r = this.room;
    const par = 18 + r.waves.length * 12 + (r.isBoss ? 30 : 0);
    let pts = 0;
    if (r.time < par) pts += 2;
    else if (r.time < par * 1.6) pts += 1;
    if (r.damageTaken < 20) pts += 2;
    else if (r.damageTaken < 55) pts += 1;
    if (this.bestCombo >= 6) pts += 1;
    return pts >= 5 ? 'S' : pts >= 3 ? 'A' : pts >= 1 ? 'B' : 'C';
  }

  // --------------------------------------------------------------------------
  // render
  // --------------------------------------------------------------------------

  private draw() {
    const ctx = this.ctx;
    const r = this.room;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // THE JOB shows the 3D world through the clear canvas; everything else
    // gets the night-black backdrop.
    ctx.clearRect(0, 0, this.vw, this.vh);
    if (this.state !== 'snipe') {
      ctx.fillStyle = '#06070b';
      ctx.fillRect(0, 0, this.vw, this.vh);
    }

    // THE JOB draws its own world, its own HUD, and all.
    if (this.state === 'snipe' && this.snipe) {
      this.snipe.draw(ctx, this.vw, this.vh);
      return;
    }

    this.glows.length = 0;
    ctx.save();
    this.camera.apply(ctx, this.dpr);

    // Floor + crime scene. Only the visible slice of each big canvas is blitted.
    const view = this.camera.visibleRect(2);
    const sx = clamp(view.x, 0, r.w - 1);
    const sy = clamp(view.y, 0, r.h - 1);
    const sw = clamp(view.w + 2, 1, r.w - sx);
    const sh = clamp(view.h + 2, 1, r.h - sy);
    // The baked floor plate, or a plain field until the bake lands.
    if (r.floorCanvas) {
      ctx.drawImage(r.floorCanvas, sx, sy, sw, sh, sx, sy, sw, sh);
    } else {
      ctx.fillStyle = r.biome.floorA;
      ctx.fillRect(sx, sy, sw, sh);
    }
    if (this.decals && this.decals.painted) ctx.drawImage(this.decals.canvas, sx, sy, sw, sh, sx, sy, sw, sh);

    this.drawSpawnTelegraphs(ctx);

    // Y-sorted renderables: props, pickups, enemies, the player, Daisy.
    type Item = { y: number; draw: () => void };
    const items: Item[] = [];
    const time = performance.now() / 1000;

    for (const p of r.props) {
      // Baked walls live in the floor canvas; drawing them live would stack a
      // second copy over the y-sort. Rubble (dead) is still drawn.
      if (p.kind === 'wall' && p.baked && !p.dead) continue;
      items.push({
        y: p.y + p.h / 2,
        draw: () => {
          propShadow(ctx, p, r.biome);
          drawProp(ctx, p, r.biome, time);
          if (p.kind === 'chandelier' && !p.dead) {
            this.glows.push({ x: p.x, y: p.y - p.height, r: 240, color: r.biome.lightColor, a: 0.5 });
          }
          if (p.kind === 'sign') {
            this.glows.push({ x: p.x, y: p.y - p.height, r: 190, color: r.biome.accent, a: 0.55 });
          }
        },
      });
    }

    for (const k of this.pickups) {
      items.push({ y: k.y, draw: () => this.drawPickup(ctx, k, time) });
    }

    if (this.exit) this.drawExit(ctx, time);

    for (const e of this.enemies) {
      items.push({ y: e.y + (e.alive ? 0 : -1), draw: () => this.drawEnemy(ctx, e, time) });
    }

    if (this.hasDaisy) {
      items.push({
        y: this.daisy.y,
        draw: () => {
          drawCorgi(ctx, this.daisy.x, this.daisy.y, this.daisy.face, this.daisy.t, true);
        },
      });
    }

    items.push({
      y: this.player.y,
      draw: () => {
        const p = this.player;
        const ws = p.weapons[p.slot];
        const blood = clamp(1 - p.hp / p.maxHp, 0, 1);
        // Crouched: a lower stance and a smaller frame. Quiet looks quiet.
        const cr = p.crouch ? clamp(p.crouchT / 0.18, 0, 1) : 0;
        drawHumanoid(ctx, {
          x: p.x, y: p.y, aim: p.aim, face: p.face, r: p.r * (1 - cr * 0.16),
          suit: JOHN, blood,
          kind: 'john',
          gun: p.meleeT > 0 || ws.def.blade ? 'none' : (ws.def.sound === 'smg' ? 'smg' : ws.def.sound),
          firing: p.firing,
          walkPhase: p.walkPhase,
          moving: Math.hypot(p.vx, p.vy) > 30,
          flash: p.hitFlash,
          dead: p.alive ? 0 : 1,
          melee: p.meleeT > 0 ? 1 : 0,
          reload: p.reloadT > 0 && p.reloadTotal > 0
            ? clamp(1 - Math.abs(p.reloadT / p.reloadTotal - 0.5) * 2, 0, 1) : 0,
          whip: p.meleeT > 0 && !ws.def.blade ? clamp(p.meleeT / 0.22, 0, 1) : 0,
          suppressed: ws.mods.some((m) => attachmentById(m)?.id === 'supp'),
          rim: '#ffe6b8',
          crouch: cr,
          katana: p.katana && !ws.def.blade,
        });
        // THE BLADE, held: steel in his hand. At rest it rides low; through a
        // swing it arcs across the aim — a sweep travels the whole arc, a
        // slice stays on the line.
        if (ws.def.blade && p.alive) {
          const hx = p.x + Math.cos(p.aim) * p.r * 1.1;
          const hy = p.y + Math.sin(p.aim) * p.r * 1.1;
          let ba: number;
          let swept = 0;
          if (p.meleeT > 0) {
            const k = clamp(p.meleeT / (p.meleeKind === 'slice' ? 0.38 : 0.28), 0, 1);
            if (p.meleeKind === 'slice') {
              ba = p.meleeAngle + (k - 0.5) * 0.5;
            } else {
              ba = p.meleeAngle + (1 - k) * 2.2 - 1.1;
              swept = k;
            }
          } else {
            ba = p.aim + 0.85;
          }
          const len = p.r * 3.1;
          ctx.save();
          if (swept > 0) {
            // The light the sweep drags behind it.
            ctx.globalAlpha = 0.22 * swept;
            ctx.strokeStyle = '#dfe8f6';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(p.x, p.y, len * 0.92, p.meleeAngle + 1.1, ba, true);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
          ctx.strokeStyle = '#dfe8f6';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(hx, hy);
          ctx.lineTo(hx + Math.cos(ba) * len, hy + Math.sin(ba) * len);
          ctx.stroke();
          // The hilt: a dark wrap and a gold collar.
          ctx.strokeStyle = '#23252e';
          ctx.lineWidth = 3.4;
          ctx.beginPath();
          ctx.moveTo(hx - Math.cos(ba) * 5, hy - Math.sin(ba) * 5);
          ctx.lineTo(hx + Math.cos(ba) * 4, hy + Math.sin(ba) * 4);
          ctx.stroke();
          ctx.fillStyle = '#c9a24a';
          ctx.beginPath();
          ctx.arc(hx + Math.cos(ba) * 4.5, hy + Math.sin(ba) * 4.5, 1.8, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
        if (p.iFrames > 0 && p.alive) {
          ctx.save();
          ctx.globalAlpha = 0.35 + Math.sin(time * 30) * 0.15;
          ctx.strokeStyle = '#e8b54a';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * 1.7, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
        if (this.tonicT > 0 && p.alive) {
          // The tonic's gold aura: a slow breath of light around the hands.
          ctx.save();
          ctx.globalAlpha = 0.3 + Math.sin(time * 8) * 0.12;
          ctx.strokeStyle = '#f2d98a';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * 1.9, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
      },
    });

    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();

    // Bullets on top.
    this.drawBullets(ctx);
    this.fx.draw(ctx);

    // X-ray: whatever stands between you and the player, or between you and
    // an enemy, is dimmed so the silhouette behind it still reads.
    this.drawXray(ctx);

    // Bloom.
    const vis = this.camera.visibleRect(0);
    const inView = (x: number, y: number, rad: number) =>
      x + rad > vis.x && x - rad < vis.x + vis.w && y + rad > vis.y && y - rad < vis.y + vis.h;
    let glowBudget = 16;
    for (const g of this.glows) {
      if (glowBudget-- <= 0) break;
      if (!inView(g.x, g.y, g.r)) continue;
      glow(ctx, g.x, g.y, g.r * 0.7, g.color, g.a * 0.5);
    }

    ctx.restore();

    // The blade's sweep light rides in world space, with the player.
    this.drawBladeArc(ctx);

    this.drawScreenFx(ctx);
    this.drawExitArrow(ctx, performance.now() / 1000);
    this.drawEnemyMarkers(ctx);
    this.drawHud(ctx);
    this.drawRoomFade(ctx);
    this.drawOverlays(ctx);
    this.drawFade(ctx);
  }

  /** The blackout between rooms: a triangle wave that peaks when the swap. */
  private drawRoomFade(ctx: CanvasRenderingContext2D) {
    if (this.roomFadeT <= 0 || this.state !== 'playing') return;
    const k = clamp(1 - Math.abs(this.roomFadeT - 0.28) / 0.28, 0, 1);
    ctx.save();
    ctx.fillStyle = `rgba(6,7,11,${k * 0.96})`;
    ctx.fillRect(0, 0, this.vw, this.vh);
    ctx.restore();
  }

  /**
   * The light the blade drags: a crescent along the swing arc, fading as
   * the swing ends. The sweep sweeps; the slice cuts a line.
   */
  private drawBladeArc(ctx: CanvasRenderingContext2D) {
    const p = this.player;
    if (p.meleeT <= 0 || p.meleeKind === 'knife') return;
    const slice = p.meleeKind === 'slice';
    const k = clamp(p.meleeT / (slice ? 0.38 : 0.28), 0, 1);
    const arc = slice ? 0.9 : 2.15;
    const reach = p.r * (slice ? 4.6 : 3.9);
    const cam = this.camera;
    ctx.save();
    // Re-apply the camera transform: this rides after the restore, so the
    // canvas is back in screen space and the arc would otherwise land in the
    // wrong corner.
    cam.apply(ctx, this.dpr);
    ctx.globalAlpha = k * (slice ? 0.75 : 0.6);
    ctx.strokeStyle = '#eef4fc';
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (slice) {
      // The slice: a line straight down the cut.
      const hx = p.x + Math.cos(p.meleeAngle) * p.r;
      const hy = p.y + Math.sin(p.meleeAngle) * p.r;
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + Math.cos(p.meleeAngle) * reach, hy + Math.sin(p.meleeAngle) * reach);
    } else {
      // The sweep: a crescent from the far edge, opening as the swing ends.
      ctx.arc(p.x, p.y, reach * 0.92, p.meleeAngle - arc, p.meleeAngle + arc, false);
    }
    ctx.lineWidth = slice ? 6 : 8;
    ctx.stroke();
    // The soft bloom under it.
    ctx.globalAlpha = k * k * 0.45;
    ctx.lineWidth = slice ? 11 : 15;
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Edge ticks for living enemies that are off screen, so you always know
   * which way the room is attacking from. Bosses get a bigger, gold tick.
   */
  private drawEnemyMarkers(ctx: CanvasRenderingContext2D) {
    if (this.state !== 'playing') return;
    const cam = this.camera;
    const pad = 26;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const s = cam.worldToScreen(e.x, e.y);
      const onX = s.x > pad && s.x < this.vw - pad;
      const onY = s.y > pad && s.y < this.vh - pad;
      if (onX && onY) continue;
      // Clamp to the screen edge along the direction from the player.
      const cx = this.vw / 2;
      const cy = this.vh / 2;
      let dx = s.x - cx;
      let dy = s.y - cy;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      // Hit the rectangle border.
      const tx = dx !== 0 ? (dx > 0 ? this.vw - pad - cx : pad - cx) / dx : Infinity;
      const ty = dy !== 0 ? (dy > 0 ? this.vh - pad - cy : pad - cy) / dy : Infinity;
      const t = Math.min(tx, ty);
      const ex = cx + dx * t;
      const ey = cy + dy * t;
      const a = Math.atan2(dy, dx);
      const boss = e.isBoss;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(a);
      ctx.fillStyle = boss ? 'rgba(242,217,138,0.9)' : 'rgba(207,224,255,0.7)';
      const sz = boss ? 9 : 6;
      ctx.beginPath();
      ctx.moveTo(sz, 0);
      ctx.lineTo(-sz * 0.6, -sz * 0.7);
      ctx.lineTo(-sz * 0.6, sz * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawSpawnTelegraphs(ctx: CanvasRenderingContext2D) {
    const t = performance.now() / 1000;
    for (const s of this.room.pendingSpawns) {
      const k = 1 - clamp(s.t / 0.55, 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#ff6a5a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 34 * (1.3 - k * 0.3) + Math.sin(t * 20) * 2, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = '#ff6a5a';
      ctx.beginPath();
      ctx.ellipse(s.x, s.y + 4, 20 * k, 10 * k, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * X-ray sight. Walls and tall furniture stand between you and the player,
   * or between you and a live enemy: draw the blocking piece again, dimmed,
   * so the man behind it is still there. The one that hides YOU reads the
   * strongest — that is the one you need to see through.
   */
  private drawXray(ctx: CanvasRenderingContext2D) {
    const p = this.player;
    const time = performance.now() / 1000;
    const targets: { x: number; y: number; str: number }[] = [
      { x: p.x, y: p.y, str: p.alive ? 1 : 0.5 },
    ];
    for (const e of this.enemies) {
      if (e.alive) targets.push({ x: e.x, y: e.y, str: 0.75 });
    }
    const seen = new Set<Prop>();
    for (const t of targets) {
      const a = angleTo(p.x, p.y, t.x, t.y);
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (d < 40) continue;
      const hit = rayHitProp(p.x, p.y, Math.cos(a), Math.sin(a), d, this.room.props, (pr) => pr.solid);
      if (!hit || seen.has(hit.prop)) continue;
      seen.add(hit.prop);
      // Baked walls are floor art; a silhouette copy would stack over them.
      if (hit.prop.kind === 'wall' && hit.prop.baked && !hit.prop.dead) continue;
      ctx.save();
      ctx.globalAlpha = t === targets[0] ? 0.55 : 0.4;
      drawProp(ctx, hit.prop, this.room.biome, time);
      // A whisper of the silhouette inside it — a ghost outline where he stands.
      ctx.globalAlpha = 0.2 * t.str;
      ctx.fillStyle = t === targets[0] ? '#f2d98a' : '#cfe0ff';
      ctx.beginPath();
      ctx.ellipse(t.x, t.y - t.str * 14, 7 * t.str + 4, 10 * t.str + 5, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * The way out, once the room is quiet: an arrow that orbits the player and
   * always points at the door. It lives in screen space, so it is the same
   * size and the same speed wherever you walk.
   */
  private drawExitArrow(ctx: CanvasRenderingContext2D, time: number) {
    if (this.exitAngle === null || this.state !== 'playing') return;
    const p = this.player;
    const cam = this.camera;
    // The player's screen position — worldToScreen includes shake, so the
    // arrow rides exactly on top of him.
    const s = cam.worldToScreen(p.x, p.y);
    const px = s.x;
    const py = s.y;
    // Direction to the exit in screen space — the camera never rotates, so
    // the world angle IS the screen angle.
    const a = this.exitAngle;
    const pulse = 0.5 + Math.sin(time * 3.4) * 0.5;
    const R = 54;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(a);
    // A soft trail of dots behind the arrow — the orbit it came from.
    for (let i = 1; i <= 3; i++) {
      ctx.globalAlpha = 0.08 * (4 - i);
      ctx.fillStyle = '#f2d98a';
      ctx.beginPath();
      ctx.arc(-R + i * 9, 0, 2.4, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // The arrow itself, pointing out at the door, breathing.
    const lunge = pulse * 5;
    ctx.translate(R + lunge, 0);
    ctx.fillStyle = `rgba(242,217,138,${0.75 + pulse * 0.25})`;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-5, -7.5);
    ctx.lineTo(-1.5, 0);
    ctx.lineTo(-5, 7.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,18,12,0.55)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  private drawPickup(ctx: CanvasRenderingContext2D, k: Pickup, time: number) {
    const bob = Math.sin(time * 4 + k.x) * 2;
    const find = k.kind === 'weapon' || k.kind === 'mod' || k.kind === 'gear' || k.kind === 'katana' || k.kind === 'tonic' || k.kind === 'marker' || k.kind === 'espresso';
    ctx.save();
    ctx.translate(k.x, k.y + bob);
    drawShadow(ctx, 0, 4, find ? 11 : 7, 0.25);
    if (find) {
      // Anything worth walking over gets a slow pulse of light.
      const pulse = 0.5 + Math.sin(time * 3 + k.x) * 0.5;
      const col = k.kind === 'mod' ? '#8fd6e6' : k.kind === 'katana' ? '#dfe8f6' : '#e8b54a';
      this.glows.push({ x: k.x, y: k.y, r: 52 + pulse * 16, color: col, a: 0.22 + pulse * 0.12 });
      ctx.save();
      ctx.globalAlpha = 0.25 + pulse * 0.25;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(0, 3, 16 + pulse * 3, 7 + pulse * 1.5, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    if (k.kind === 'ammo') {
      ctx.fillStyle = '#3a3d47';
      roundRect(ctx, -7, -5, 14, 10, 2);
      ctx.fill();
      ctx.fillStyle = '#d9b45c';
      ctx.fillRect(-5, -3, 3, 6);
      ctx.fillRect(-1, -3, 3, 6);
      ctx.fillRect(3, -3, 3, 6);
    } else if (k.kind === 'health') {
      ctx.fillStyle = '#f2f3f7';
      roundRect(ctx, -7, -8, 14, 16, 3);
      ctx.fill();
      ctx.fillStyle = '#8d1f24';
      ctx.fillRect(-1.6, -5, 3.2, 10);
      ctx.fillRect(-5, -1.6, 10, 3.2);
    } else if (k.kind === 'tonic') {
      // The Continental's little bottle: amber, corked, and worth having.
      ctx.fillStyle = '#241d14';
      roundRect(ctx, -4.5, -2, 9, 11, 2.5);
      ctx.fill();
      ctx.fillStyle = '#e8a33d';
      roundRect(ctx, -3.2, 0.5, 6.4, 7, 2);
      ctx.fill();
      ctx.fillStyle = '#241d14';
      ctx.fillRect(-2, -6, 4, 4.5);
      ctx.fillStyle = '#f2d98a';
      ctx.fillRect(-2.8, -8, 5.6, 2.4);
    } else if (k.kind === 'espresso') {
      // A little cup: dark roast, one crema, no sugar.
      ctx.fillStyle = '#f2f3f7';
      roundRect(ctx, -6, -3, 12, 9, 3);
      ctx.fill();
      ctx.fillStyle = '#3a2a1e';
      roundRect(ctx, -4.6, -1.8, 9.2, 4, 1.6);
      ctx.fill();
      ctx.strokeStyle = '#f2f3f7';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(7.4, 1.5, 3, -1.2, 1.2);
      ctx.stroke();
    } else if (k.kind === 'weapon') {
      // A gun on the floor: slide, grip, and a magazine if it has one fitted.
      const def = WEAPONS[k.weaponId ?? ''];
      const big = (def?.mag ?? 14) > 20;
      ctx.save();
      ctx.scale(1.4, 1.4);
      ctx.rotate(-0.5);
      ctx.fillStyle = '#20232a';
      roundRect(ctx, -14, -4.5, big ? 32 : 23, 7, 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(242,217,138,0.75)';
      ctx.lineWidth = 1;
      roundRect(ctx, -14, -4.5, big ? 32 : 23, 7, 2);
      ctx.stroke();
      ctx.fillStyle = '#20232a';
      ctx.save();
      ctx.rotate(0.5);
      roundRect(ctx, -6.5, 0, 6.5, 11, 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#f2d98a';
      ctx.fillRect(big ? 13 : 4, -4.5, 4, 2.4);
      if (k.mods?.length) {
        ctx.fillStyle = '#8fd6e6';
        ctx.fillRect(-2, -8.5, 11, 3.4);
      }
      ctx.restore();
      if (def) {
        // Screen-constant labels: divide by the camera zoom so a prompt is the
        // same size whether you are across the room or standing on the gun.
        const z = this.camera.zoom || 1;
        const armed = k === this.armedGun;
        this.text(
          ctx,
          armed ? `[G]  ${def.name}` : def.name,
          0, -26 / z - bob,
          { size: (armed ? 12 : 10) / z, color: '#f2d98a', align: 'center', spacing: `${1.5 / z}px`, alpha: armed ? 1 : 0.8 },
        );
        if (armed && this.player.weapons.length >= 2) {
          this.text(ctx, 'SWAPS YOUR CURRENT', 0, -13 / z - bob, {
            size: 9 / z, color: '#9aa0ad', align: 'center', spacing: `${1.5 / z}px`,
          });
        }
      }
    } else if (k.kind === 'katana') {
      // The blade on the floor: a long line of steel with a wrapped hilt,
      // glinting as it turns.
      ctx.save();
      ctx.rotate(-0.6 + Math.sin(time * 0.8) * 0.06);
      ctx.scale(1.35, 1.35);
      ctx.strokeStyle = '#e8eef8';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-16, 0);
      ctx.lineTo(15, 0);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-14, -0.9);
      ctx.lineTo(14, -0.9);
      ctx.stroke();
      ctx.strokeStyle = '#23252e';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(-16, 0);
      ctx.lineTo(-26, 0);
      ctx.stroke();
      ctx.fillStyle = '#c9a24a';
      ctx.beginPath();
      ctx.ellipse(-15.5, 0, 1.8, 3.4, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      const z = this.camera.zoom || 1;
      const armed = Math.hypot(this.player.x - k.x, this.player.y - k.y) < 64;
      this.text(ctx, armed ? '[G]  KATANA' : 'KATANA', 0, -26 / z - bob, {
        size: (armed ? 12 : 10) / z, color: '#dfe8f6', align: 'center', spacing: `${1.5 / z}px`, alpha: armed ? 1 : 0.85,
      });
    } else if (k.kind === 'mod') {
      // A parts box: an open crate with something machined in it.
      ctx.fillStyle = '#3b2f26';
      roundRect(ctx, -11, -7, 22, 15, 2);
      ctx.fill();
      ctx.fillStyle = '#574538';
      roundRect(ctx, -11, -9, 22, 5, 2);
      ctx.fill();
      ctx.fillStyle = '#8fd6e6';
      ctx.fillRect(-6, -3, 12, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(-6, 1, 5, 2);
    } else if (k.kind === 'marker') {
      // THE MARKER: a gold chip, stamped — the Continental's IOU.
      ctx.fillStyle = '#e8b54a';
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#241d14';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, 5.6, 0, TAU);
      ctx.stroke();
      this.text(ctx, 'M', 0, 3.2, { size: 10, color: '#241d14', align: 'center' });
    } else {
      // Gear: a wrapped parcel with a ribbon.
      ctx.fillStyle = '#2b2e37';
      roundRect(ctx, -10, -9, 20, 18, 3);
      ctx.fill();
      ctx.fillStyle = '#e8b54a';
      ctx.fillRect(-1.5, -9, 3, 18);
      ctx.fillRect(-10, -1.5, 20, 3);
      ctx.fillStyle = '#f2d98a';
      ctx.beginPath();
      ctx.ellipse(0, -9, 5, 3, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /** The way out: a lit doorway on the floor of a cleared room. */
  private drawExit(ctx: CanvasRenderingContext2D, time: number) {
    const e = this.exit;
    if (!e) return;
    const pulse = 0.5 + Math.sin(time * 3.4) * 0.5;
    // The door itself, dressed for the room it leads to.
    themedDoor(ctx, e.dx, e.dy, e.side, this.room.nextBiome);
    ctx.save();
    ctx.translate(e.x, e.y);
    // light pool
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 90);
    g.addColorStop(0, `rgba(232,181,74,${0.2 + pulse * 0.12})`);
    g.addColorStop(1, 'rgba(232,181,74,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, 90, 52, 0, 0, TAU);
    ctx.fill();
    // ring
    ctx.strokeStyle = `rgba(242,217,138,${0.45 + pulse * 0.3})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 30 + pulse * 3, 14 + pulse * 1.5, 0, 0, TAU);
    ctx.stroke();
    // Venetian floors open onto snow; the caravanserai onto sand.
    const exitW = this.room.biome.weather;
    if (exitW === 'snow' || exitW === 'sand') {
      ctx.strokeStyle = exitW === 'sand' ? `rgba(255,201,138,${0.35 + pulse * 0.25})` : `rgba(210,228,248,${0.35 + pulse * 0.25})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, 44 + pulse * 4, 22 + pulse * 2, 0, 0, TAU);
      ctx.stroke();
    }
    // dwell ring while you stand in it
    if (this.exitDwell > 0) {
      ctx.strokeStyle = '#f2d98a';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, 30, 14, 0, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(this.exitDwell / 0.35, 0, 1));
      ctx.stroke();
    }
    // an arrow pointing up out of the room
    ctx.fillStyle = `rgba(242,217,138,${0.6 + pulse * 0.3})`;
    ctx.beginPath();
    ctx.moveTo(0, -48 - pulse * 4);
    ctx.lineTo(-8, -36 - pulse * 4);
    ctx.lineTo(8, -36 - pulse * 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    this.text(ctx, 'THE DOOR', e.x, e.y - 58 - pulse * 3, {
      size: 11, color: '#f2d98a', align: 'center', spacing: '3px', alpha: 0.55 + pulse * 0.35,
    });
    this.text(ctx, `NEXT — ${this.room.nextName}`, e.x, e.y - 44 - pulse * 3, {
      size: 9, color: '#9aa0ad', align: 'center', spacing: '2px', alpha: 0.6 + pulse * 0.25,
    });
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, e: Enemy, time: number) {
    const dead = e.alive ? 0 : e.deathT;
    if (!e.alive && e.deathT >= 1) {
      // The fall has settled. What is left is a body, lying where it fell.
      drawCorpse(ctx, {
        x: e.x, y: e.y, dir: e.fallDir, r: e.r, suit: e.suit, kind: e.kind,
        scale: e.isBoss ? 1.1 : 1, gun: e.weapon !== 'none',
      });
      return;
    }
    // Telegraph tell.
    if (e.state === 'telegraph' && e.alive) {
      const k = e.laser;
      ctx.save();
      ctx.globalAlpha = 0.35 + k * 0.5;
      ctx.strokeStyle = e.kind === 'sniper' ? '#ff5a5a' : '#ffb05a';
      ctx.lineWidth = e.kind === 'sniper' ? 1.6 : 2.4;
      ctx.setLineDash(e.kind === 'sniper' ? [10, 6] : []);
      const len = e.kind === 'sniper' ? 900 : 90;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x + Math.cos(e.aim) * len * k, e.y + Math.sin(e.aim) * len * k);
      ctx.stroke();
      ctx.restore();
      this.glows.push({
        x: e.x + Math.cos(e.aim) * e.r * 2, y: e.y + Math.sin(e.aim) * e.r * 2,
        r: 60 * k, color: '#ffb05a', a: 0.4 * k,
      });
    }
    if (e.stun > 0 && e.alive) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#ffd9a0';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        const a = time * 6 + (i / 3) * TAU;
        ctx.beginPath();
        ctx.arc(e.x + Math.cos(a) * 16, e.y - 26 + Math.sin(a) * 5, 2.2, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (e.isBoss && e.alive) this.glows.push({ x: e.x, y: e.y, r: e.r * 2.6, color: '#e8b54a', a: 0.3 });

    drawHumanoid(ctx, {
      x: e.x, y: e.y, aim: e.aim, face: e.face, r: e.r,
      suit: e.suit,
      blood: clamp(1 - e.hp / e.maxHp, 0, 1) * 0.8,
      kind: e.kind,
      gun: e.weapon,
      firing: e.state === 'telegraph' ? 0.4 : 0,
      walkPhase: time * 12 + e.id,
      moving: Math.hypot(e.vx, e.vy) > 24,
      flash: e.hitFlash,
      dead,
      fallDir: e.fallDir,
      rim: e.isBoss ? '#ffd98a' : '#cfe0ff',
      scale: e.isBoss ? 1.1 : 1,
      shadow: e.alive,
    });

    if (e.isBoss && e.alive) {
      // A marker ring, so the boss reads as the thing to respect.
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.scale(1, 0.42);
      ctx.strokeStyle = 'rgba(232,181,74,0.5)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, e.r * 1.6, e.r * 1.8, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    if (e.kind === 'boss' && e.alive) {
      // The mop: a broom head on a long handle, and a windup arc before it swings.
      const swing = e.auxT > 0 ? 1 - e.auxT / 0.62 : 0;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.aim);
      if (e.auxT > 0) {
        // Windup tell: a golden wedge showing where you are about to go.
        ctx.save();
        ctx.globalAlpha = 0.22 + swing * 0.3;
        ctx.fillStyle = '#e8b54a';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, 520, -0.16, 0.16);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      const a = e.auxT > 0 ? -0.9 + swing * 1.8 : 0.5;
      ctx.rotate(a);
      ctx.strokeStyle = '#6b4a2e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(e.r * 0.4, 0);
      ctx.lineTo(e.r * 2.6, 0);
      ctx.stroke();
      ctx.fillStyle = '#d8c9a8';
      roundRect(ctx, e.r * 2.6, -9, 16, 18, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,90,60,0.8)';
      ctx.lineWidth = 1.4;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(e.r * 2.6 + 4, i * 4);
        ctx.lineTo(e.r * 2.6 + 14, i * 5);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (e.kind === 'kane' && e.alive) {
      // The sword, sheathed at his back until he needs it.
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.aim);
      ctx.strokeStyle = '#cfd8e6';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-e.r * 0.4, -e.r * 0.9);
      ctx.lineTo(e.r * 1.7, -e.r * 1.35);
      ctx.stroke();
      ctx.strokeStyle = '#3a3f4d';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-e.r * 0.4, -e.r * 0.9);
      ctx.lineTo(-e.r * 1.1, -e.r * 0.72);
      ctx.stroke();
      ctx.restore();
    }

    if (e.kind === 'winston' && e.alive) {
      // The manager's gold pistols, glinting.
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.aim);
      ctx.fillStyle = '#e8b54a';
      roundRect(ctx, e.r * 0.7, -3.4, e.r * 1.2, 6.8, 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      roundRect(ctx, e.r * 0.8, -2.4, e.r * 0.5, 2, 1);
      ctx.fill();
      ctx.restore();
    }

    if (e.kind === 'shield' && e.alive) {
      // Frontal plate.
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.aim);
      ctx.fillStyle = '#5a6272';
      roundRect(ctx, e.r * 0.9, -e.r * 1.1, 7, e.r * 2.2, 3);
      ctx.fill();
      ctx.fillStyle = 'rgba(220,235,255,0.5)';
      roundRect(ctx, e.r * 0.95, -e.r * 1.0, 2.4, e.r * 2, 2);
      ctx.fill();
      ctx.restore();
    }

    if (e.kind === 'ronin' && e.alive) {
      // The blade: sheathed on his back at rest; drawn and levelled when the
      // windup starts; a white arc as the cut lands.
      const cut = e.state === 'telegraph' ? e.laser : 0;
      ctx.save();
      ctx.translate(e.x, e.y);
      if (e.dashT > 0 || cut > 0) {
        ctx.rotate(e.aim);
        const bladeA = cut > 0 ? -0.5 + cut * 1.1 : 0;
        ctx.rotate(bladeA);
        // steel
        ctx.strokeStyle = '#e8eef8';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(e.r * 0.5, 0);
        ctx.lineTo(e.r * 2.4, 0);
        ctx.stroke();
        // the glint
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(e.r * 0.7, -1.1);
        ctx.lineTo(e.r * 2.3, -1.1);
        ctx.stroke();
        // hilt
        ctx.strokeStyle = '#23252e';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(e.r * 0.5, 0);
        ctx.lineTo(e.r * 0.05, 0);
        ctx.stroke();
        ctx.fillStyle = '#c9a24a';
        ctx.beginPath();
        ctx.ellipse(e.r * 0.3, 0, 2.6, 4, 0, 0, TAU);
        ctx.fill();
        if (cut > 0.75) {
          // the arc of the cut, mid-swing
          ctx.globalAlpha = (cut - 0.75) * 4;
          ctx.strokeStyle = 'rgba(232,238,248,0.9)';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, e.r * 2.6, -0.6, 0.5);
          ctx.stroke();
        }
      } else {
        // sheathed: riding his back, handle over the shoulder
        ctx.rotate(e.face);
        ctx.strokeStyle = '#23252e';
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(-e.r * 0.5, e.r * 0.9);
        ctx.lineTo(-e.r * 1.5, e.r * 1.25);
        ctx.stroke();
        ctx.strokeStyle = '#3a3f4d';
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.moveTo(-e.r * 0.5, e.r * 0.9);
        ctx.lineTo(e.r * 0.7, e.r * 0.5);
        ctx.stroke();
        ctx.fillStyle = '#c9a24a';
        ctx.beginPath();
        ctx.ellipse(-e.r * 0.5, e.r * 0.9, 2.2, 3.6, 0, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      // A dash tell: the white ring that says he is about to be somewhere else.
      if (e.dashCd > 0 && e.dashCd < 0.5 && e.dashT <= 0 && this.state === 'playing') {
        ctx.save();
        ctx.globalAlpha = 0.4;
        ctx.strokeStyle = '#dfe8f6';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * 1.9, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (e.isBoss && e.alive) {
      // Boss name + hp is drawn in screen space by the HUD; add a crown glow.
      this.glows.push({ x: e.x, y: e.y - 20, r: 150, color: '#e8b54a', a: 0.3 });
    }

    // The wounded elites carry a thin bar over the head: the shield, the
    // brute, the shotgunner. The bosses get the HUD's bar; the small ones
    // bleed quietly.
    if (e.alive && !e.isBoss && e.maxHp >= 60 && e.hp < e.maxHp) {
      const w = e.r * 2.2;
      const x = e.x - w / 2;
      const y = e.y - e.r * 3.1;
      const frac = clamp(e.hp / e.maxHp, 0, 1);
      ctx.save();
      ctx.fillStyle = 'rgba(8,8,12,0.55)';
      ctx.fillRect(x - 1, y - 1, w + 2, 5);
      ctx.fillStyle = frac > 0.35 ? '#c94a4a' : '#e8b54a';
      ctx.fillRect(x, y, w * frac, 3);
      ctx.restore();
    }
  }

  private drawBullets(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const b of this.bullets) {
      const a = Math.atan2(b.vy, b.vx);
      if (b.kind === 'sword') {
        // Kane's sword: a blade with a glint, spinning on the way out.
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate((b.spin ?? 0) + a);
        ctx.strokeStyle = 'rgba(223,230,242,0.5)';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, 0);
        ctx.stroke();
        ctx.strokeStyle = '#dfe6f2';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-13, 0);
        ctx.lineTo(15, 0);
        ctx.stroke();
        ctx.strokeStyle = '#e8b54a';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(-13, -3);
        ctx.lineTo(-13, 3);
        ctx.stroke();
        ctx.restore();
        continue;
      }
      if (b.kind === 'coin') {
        // Winston's gold: a spinning disc with a bright edge.
        ctx.save();
        ctx.translate(b.x, b.y);
        const sq = Math.abs(Math.cos((b.life * 14) % TAU));
        ctx.scale(1, 0.4 + sq * 0.6);
        ctx.fillStyle = '#e8b54a';
        ctx.beginPath();
        ctx.arc(0, 0, b.r + 1.4, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = '#fff0c4';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, b.r * 0.55, 0, TAU);
        ctx.stroke();
        ctx.restore();
        continue;
      }
      const len = b.kind === 'rifle' ? 30 : b.from === 'enemy' ? 13 : 17;
      const col = b.from === 'player' ? '255,236,190' : '255,150,110';
      // Two-pass stroke reads as a glowing tracer without a per-bullet gradient.
      ctx.strokeStyle = `rgba(${col},0.22)`;
      ctx.lineWidth = b.r * 2.4;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - Math.cos(a) * len, b.y - Math.sin(a) * len);
      ctx.stroke();
      ctx.strokeStyle = `rgba(${col},0.9)`;
      ctx.lineWidth = b.r * 0.9;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - Math.cos(a) * len * 0.6, b.y - Math.sin(a) * len * 0.6);
      ctx.stroke();
      ctx.fillStyle = `rgba(${col},1)`;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 0.6, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    this.glows.push({ x: this.player.x, y: this.player.y, r: 90, color: '#ffe0a8', a: this.player.muzzle > 0 ? 0.45 : 0.1 });
  }

  private drawScreenFx(ctx: CanvasRenderingContext2D) {
    const r = this.room;
    if (r.gilded) {
      // Gold dust in the air: the room is dressed, and it pays for it.
      ctx.save();
      ctx.globalAlpha = 0.05;
      ctx.fillStyle = '#e8b54a';
      ctx.fillRect(0, 0, this.vw, this.vh);
      ctx.restore();
    }
    const w = r.biome.weather;
    if (w) {
      const snow = w === 'snow';
      const sand = w === 'sand';
      ctx.save();
      ctx.globalAlpha = snow ? 0.3 : sand ? 0.26 : 0.22;
      ctx.strokeStyle = snow ? '#e8eefc' : sand ? '#e6c88a' : '#9fd8ff';
      ctx.fillStyle = snow ? '#e8eefc' : sand ? '#e6c88a' : '#9fd8ff';
      ctx.lineWidth = snow ? 1.6 : 1.2;
      const t = performance.now() / 1000;
      for (let i = 0; i < 90; i++) {
        if (snow) {
          // Slow drift: each flake falls, and sways on its own sine.
          const x = ((i * 137.5 + Math.sin(t * 0.8 + i) * 26) % (this.vw + 60)) - 30;
          const y = ((i * 91.3 + t * (52 + (i % 7) * 9)) % (this.vh + 40)) - 20;
          const s = 1.2 + (i % 5) * 0.45;
          ctx.beginPath();
          ctx.arc(x, y, s, 0, TAU);
          ctx.fill();
        } else if (sand) {
          // Sand blows: fast, horizontal, and it never falls straight.
          const x = ((i * 137.5 + t * (300 + (i % 9) * 40)) % (this.vw + 240)) - 120;
          const y = ((i * 91.3 + Math.sin(t * 1.6 + i * 0.7) * 14 + t * 24) % (this.vh + 40)) - 20;
          const s = 0.8 + (i % 4) * 0.35;
          ctx.beginPath();
          ctx.arc(x, y, s, 0, TAU);
          ctx.fill();
        } else {
          const x = ((i * 137.5 + t * 260) % (this.vw + 200)) - 100;
          const y = ((i * 91.3 + t * 900) % (this.vh + 120)) - 60;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - 6, y + 22);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Vignette + blood vignette when low. The gradient is cached per size.
    const p = this.player;
    const hpFrac = clamp(p.hp / p.maxHp, 0, 1);
    ctx.drawImage(this.vignette(), 0, 0, this.vw, this.vh);

    if (hpFrac < 0.4 && p.alive) {
      const pulse = 0.16 + Math.sin(performance.now() / 260) * 0.05;
      const bg = ctx.createRadialGradient(
        this.vw / 2, this.vh / 2, Math.min(this.vw, this.vh) * 0.25,
        this.vw / 2, this.vh / 2, Math.max(this.vw, this.vh) * 0.7,
      );
      bg.addColorStop(0, 'rgba(140,20,30,0)');
      bg.addColorStop(1, `rgba(140,20,30,${pulse * (1 - hpFrac / 0.4)})`);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, this.vw, this.vh);
    }

    if (this.timeScale < 0.9) {
      // Bullet time: cool it and pull the saturation down so the slow moment
      // reads as a held breath, then warm the edges like the photo's gold light.
      const f = clamp((1 - this.timeScale) / 0.45, 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.16 * f;
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, this.vw, this.vh);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.3 * f;
      ctx.fillStyle = '#0a1420';
      ctx.fillRect(0, 0, this.vw, this.vh);
      const warm = ctx.createRadialGradient(
        this.vw / 2, this.vh / 2, Math.min(this.vw, this.vh) * 0.2,
        this.vw / 2, this.vh / 2, Math.max(this.vw, this.vh) * 0.75,
      );
      warm.addColorStop(0, 'rgba(255,214,150,0)');
      warm.addColorStop(1, `rgba(255,206,140,${0.14 * f})`);
      ctx.fillStyle = warm;
      ctx.fillRect(0, 0, this.vw, this.vh);
      ctx.restore();
    }
  }

  private vignetteCanvas: HTMLCanvasElement | null = null;
  private vignetteKey = '';
  private vignette(): HTMLCanvasElement {
    const key = `${Math.round(this.vw)}x${Math.round(this.vh)}`;
    if (this.vignetteCanvas && this.vignetteKey === key) return this.vignetteCanvas;
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.round(this.vw / 2));
    c.height = Math.max(2, Math.round(this.vh / 2));
    const g2 = c.getContext('2d')!;
    const g = g2.createRadialGradient(
      c.width / 2, c.height / 2, Math.min(c.width, c.height) * 0.34,
      c.width / 2, c.height / 2, Math.max(c.width, c.height) * 0.78,
    );
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.05)');
    g.addColorStop(1, 'rgba(0,0,0,0.22)');
    g2.fillStyle = g;
    g2.fillRect(0, 0, c.width, c.height);
    this.vignetteCanvas = c;
    this.vignetteKey = key;
    return c;
  }

  // --------------------------------------------------------------------------
  // HUD + overlays
  // --------------------------------------------------------------------------

  /** Width of a string as text() would draw it (same font + letter spacing). */
  private textW(ctx: CanvasRenderingContext2D, str: string, size: number, spacing = '0px') {
    ctx.save();
    ctx.font = `700 ${size}px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`;
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = spacing;
    const w = ctx.measureText(str).width;
    ctx.restore();
    return w;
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

  private drawHud(ctx: CanvasRenderingContext2D) {
    if (this.state === 'title') return;
    const p = this.player;
    const ws = p.weapons[p.slot];
    const cap = weaponStats(ws).mag;

    // --- readability scrims: marble floors are bright, HUD text is thin ---
    ctx.save();
    const sgB = ctx.createLinearGradient(0, this.vh - 190, 0, this.vh);
    sgB.addColorStop(0, 'rgba(10,10,14,0)');
    sgB.addColorStop(1, 'rgba(10,10,14,0.36)');
    ctx.fillStyle = sgB;
    ctx.fillRect(0, this.vh - 190, this.vw, 190);
    const sgT = ctx.createLinearGradient(0, 0, 0, 120);
    sgT.addColorStop(0, 'rgba(10,10,14,0.3)');
    sgT.addColorStop(1, 'rgba(10,10,14,0)');
    ctx.fillStyle = sgT;
    ctx.fillRect(0, 0, this.vw, 120);
    ctx.restore();

    // --- top left: room info ---
    this.text(ctx, `FLOOR ${this.room.floor} · ROOM ${this.roomIndex + 1} · ${this.room.biome.id.toUpperCase()}`, 26, 40, { size: 13, color: '#9aa0ad', spacing: '2px' });
    this.text(ctx, this.room.name, 26, 62, { size: 17, color: '#e8e6df', spacing: '1px' });
    const left = this.remainingEnemies();
    if (left > 0 && this.state === 'playing') {
      this.text(ctx, `${left} LEFT`, 26, 86, { size: 13, color: '#ff8f6a', spacing: '2px' });
      // The wave ledger: how far into the room's waves you are.
      if (this.room.waves.length > 1) {
        this.text(ctx, `WAVE ${Math.min(this.room.wavesSpawned, this.room.waves.length)}/${this.room.waves.length}`,
          26, 106, { size: 11, color: '#9aa0ad', spacing: '2px' });
      }
    } else if (this.room.cleared) {
      this.text(ctx, 'CLEARED', 26, 86, { size: 13, color: '#8fd694', spacing: '2px' });
    }
    // The gold rooms dress their banner in gold; the room line tells the same
    // story in the corner, in the same gold, for as long as it lasts.
    if (this.room.gilded) {
      this.text(ctx, 'GILDED  ·  EVERYTHING HERE IS WORTH MORE', 26, 108, { size: 11, color: '#e8b54a', spacing: '2px' });
    }
    // The clock on the room: how long the room has been his problem.
    if (this.state === 'playing' && !this.room.cleared) {
      const t = Math.floor(this.roomT);
      this.text(ctx, `${String(Math.floor(t / 60)).padStart(1, '0')}:${String(t % 60).padStart(2, '0')}`,
        26, this.room.gilded ? 130 : 108, { size: 11, color: '#6b6f7d', spacing: '2px' });
    }

    // --- top right: score / combo ---
    this.text(ctx, String(this.score).padStart(6, '0'), this.vw - 26, 46, { size: 26, color: '#f2d98a', align: 'right', spacing: '2px' });
    this.text(ctx, `BEST ${Math.max(this.best, this.score)}`, this.vw - 26, 68, { size: 12, color: this.score > this.best ? '#f2d98a' : '#9aa0ad', align: 'right', spacing: '1px' });

    if (this.combo > 1 && this.comboT > 0) {
      const k = clamp(this.comboT / (2.5 * this.mods.comboWindow), 0, 1);
      const w = 170;
      const x = this.vw - 26 - w;
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      roundRect(ctx, x, 80, w, 7, 3.5);
      ctx.fill();
      ctx.fillStyle = this.combo >= 6 ? '#ff7a5a' : '#e8b54a';
      roundRect(ctx, x, 80, w * k, 7, 3.5);
      ctx.fill();
      ctx.restore();
      this.text(ctx, `GUN KATA ×${this.mult.toFixed(2).replace(/\.00$/, '')}`, this.vw - 26, 106, {
        size: 15, color: this.combo >= 6 ? '#ff9a7a' : '#f2d98a', align: 'right', spacing: '1px',
      });
    }

    // --- boss bar ---
    const boss = this.enemies.find((e) => e.isBoss && e.alive);
    if (boss) {
      const w = Math.min(520, this.vw - 200);
      const x = this.vw / 2 - w / 2;
      ctx.save();
      ctx.fillStyle = 'rgba(10,10,14,0.7)';
      roundRect(ctx, x - 3, 26, w + 6, 20, 6);
      ctx.fill();
      ctx.fillStyle = '#8d1f24';
      roundRect(ctx, x, 29, w * clamp(boss.hp / boss.maxHp, 0, 1), 14, 5);
      ctx.fill();
      // The hurt line: a white tick at the last third, so you can see the
      // boss's last stand coming before it happens.
      if (boss.hp <= boss.maxHp * 0.34) {
        ctx.fillStyle = 'rgba(242,217,138,0.85)';
        ctx.fillRect(x + w * 0.33, 27, 2, 18);
      }
      ctx.restore();
      const bossName = ENEMIES[boss.kind].name;
      this.text(ctx, bossName, this.vw / 2, 22, { size: 12, color: '#e8b54a', align: 'center', spacing: '4px' });
      // The last-third warning, under the name: the boss's phase one over.
      if (boss.hp <= boss.maxHp * 0.34) {
        this.text(ctx, 'HURTING  ·  THE LAST THIRD', this.vw / 2, 58, {
          size: 10, color: '#ff8f6a', align: 'center', spacing: '3px',
        });
      }
    }

    // --- the kill feed: the last names that fell, on the right ---
    if (this.killFeed.length > 0 && this.state === 'playing') {
      this.killFeed.forEach((kf, i) => {
        this.text(ctx, kf.name, this.vw - 26, 128 + i * 18, {
          size: 11, color: i === 0 ? '#c9c6bd' : '#6b6f7d', align: 'right', spacing: '2px',
        });
      });
    }

    // --- bottom left: suit, markers, dash, focus ---
    const bx = 26;
    const by = this.vh - 96;
    // Narrow windows: a compact left block so the centre weapon HUD never touches it.
    const narrow = this.vw < 700;
    const hpw = narrow ? 130 : 220;
    const dashW = narrow ? 70 : 100;
    const focusDx = narrow ? 80 : 112;
    this.text(ctx, 'SUIT', bx, by - 8, { size: 11, color: '#9aa0ad', spacing: '3px' });
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    roundRect(ctx, bx, by, hpw, 12, 4);
    ctx.fill();
    const frac = clamp(p.hp / p.maxHp, 0, 1);
    const grad = ctx.createLinearGradient(bx, by, bx + hpw, by);
    grad.addColorStop(0, '#8d1f24');
    grad.addColorStop(1, '#c94a4a');
    ctx.fillStyle = grad;
    roundRect(ctx, bx, by, hpw * frac, 12, 4);
    ctx.fill();
    // blood stains on the bar as it drops
    if (frac < 0.999) {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#4d0a12';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.ellipse(bx + hpw * frac * (0.3 + i * 0.2), by + 6, 5, 4, 0, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();

    let ox = bx;
    for (let i = 0; i < Math.max(1, this.markers); i++) {
      ctx.save();
      ctx.fillStyle = i < this.markers ? '#e8b54a' : 'rgba(255,255,255,0.15)';
      ctx.beginPath();
      ctx.arc(ox + 7 + i * 20, by + 32, 7, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    this.text(ctx, 'MARKER', ox + 8 + Math.max(1, this.markers) * 20, by + 36, { size: 11, color: '#9aa0ad', spacing: '2px' });

    // The blade, if he is carrying one.
    if (p.katana) {
      const ky = narrow ? by + 80 : by + 62;
      ctx.save();
      ctx.translate(ox + 10, ky);
      ctx.strokeStyle = '#dfe8f6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 6);
      ctx.lineTo(14, -8);
      ctx.stroke();
      ctx.strokeStyle = '#23252e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-2, 8);
      ctx.lineTo(2, 4);
      ctx.stroke();
      ctx.restore();
      this.text(ctx, 'KATANA', ox + 32, narrow ? by + 86 : by + 66, { size: 11, color: '#dfe8f6', spacing: '2px' });
    }

    // dash + focus meters
    const dashK = clamp(1 - p.dashCd / (1.15 * this.mods.dashCd), 0, 1);
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    roundRect(ctx, bx, by + 50, dashW, 6, 3);
    ctx.fill();
    ctx.fillStyle = dashK >= 1 ? '#cfe4ff' : '#7f93b0';
    roundRect(ctx, bx, by + 50, dashW * dashK, 6, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    roundRect(ctx, bx + focusDx, by + 50, dashW, 6, 3);
    ctx.fill();
    ctx.fillStyle = '#e8b54a';
    roundRect(ctx, bx + focusDx, by + 50, dashW * clamp(p.focus / (3 * this.mods.focusMax), 0, 1), 6, 3);
    ctx.fill();
    ctx.restore();
    this.text(ctx, 'DASH', bx, by + 72, { size: 10, color: '#9aa0ad', spacing: '2px' });
    this.text(ctx, 'FOCUS', bx + focusDx, by + 72, { size: 10, color: '#9aa0ad', spacing: '2px' });

    // --- bottom centre: weapon ---
    const wx = this.vw / 2 + (narrow ? 60 : 0);
    const wy = this.vh - 52;
    if (this.tonicT > 0) {
      this.text(ctx, `THE TONIC  ×1.5  ${Math.ceil(this.tonicT)}s`, wx, wy - 46, {
        size: 11, color: '#f2d98a', align: 'center', spacing: '2px',
      });
    }
    if (this.espressoT > 0) {
      this.text(ctx, `THE ESPRESSO  fast  ${Math.ceil(this.espressoT)}s`, wx, wy - (this.tonicT > 0 ? 60 : 46), {
        size: 11, color: '#8fd6e6', align: 'center', spacing: '2px',
      });
    }
    this.text(ctx, ws.def.name, wx, wy - 30, { size: 14, color: '#e8e6df', align: 'center', spacing: '3px' });
    // What has been fitted to it.
    if (ws.mods.length) {
      this.text(
        ctx, ws.mods.map(attachmentTag).join('  ·  '), wx, wy - 14,
        { size: 10, color: '#8fd6e6', align: 'center', spacing: '2px' },
      );
    }
    if (ws.def.blade) {
      // The blade carries no magazine: it carries instructions.
      this.text(ctx, 'L  SWEEP      R  SLICE', wx, wy + 10, {
        size: 12, color: '#dfe8f6', align: 'center', spacing: '2px',
      });
    } else {
      // magazine pips
      const pipW = Math.min(11, (narrow ? 120 : 240) / Math.max(1, cap));
      const totalW = cap * pipW;
      let sx = wx - totalW / 2;
      for (let i = 0; i < cap; i++) {
        ctx.save();
        ctx.fillStyle = i < ws.mag ? '#f2d98a' : 'rgba(255,255,255,0.14)';
        ctx.fillRect(sx, wy, pipW - 2.5, 12);
        ctx.restore();
        sx += pipW;
      }
      this.text(ctx, `${ws.mag} / ${ws.reserve}`, wx + totalW / 2 + 16, wy + 11, { size: 14, color: '#c9c6bd', spacing: '1px' });

      if (p.reloadT > 0) {
        const k = 1 - p.reloadT / p.reloadTotal;
        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        roundRect(ctx, wx - 90, wy + 20, 180, 6, 3);
        ctx.fill();
        ctx.fillStyle = '#8fd694';
        roundRect(ctx, wx - 90, wy + 20, 180 * k, 6, 3);
        ctx.fill();
        ctx.restore();
        this.text(ctx, 'RELOADING', wx, wy + 42, { size: 11, color: '#8fd694', align: 'center', spacing: '3px' });
      } else if (ws.mag === 0 && ws.reserve === 0) {
        this.text(ctx, 'EMPTY — WHIP HIM', wx, wy + 34, { size: 12, color: '#ff8f6a', align: 'center', spacing: '2px' });
      }
    }

    // weapon slots
    if (p.weapons.length > 1) {
      p.weapons.forEach((w, i) => {
        const label = `${i + 1} ${w.def.name}${w.mods.length ? `  [${w.mods.map(attachmentTag).join(' ')}]` : ''}`;
        this.text(ctx, label, 26, this.vh - 176 + i * 18, {
          size: 11, color: i === p.slot ? '#f2d98a' : '#6b6f7d', spacing: '1px',
        });
      });
    }

    // --- crosshair ---
    if (this.state === 'playing' && !this.input.usingTouch) {
      const cx = this.input.px;
      const cy = this.input.py;
      ctx.save();
      ctx.strokeStyle = 'rgba(242,217,138,0.9)';
      ctx.lineWidth = 1.6;
      const gap = 6 + this.player.recoil * 14;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * gap, cy + dy * gap);
        ctx.lineTo(cx + dx * (gap + 7), cy + dy * (gap + 7));
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(242,217,138,0.9)';
      ctx.beginPath();
      ctx.arc(cx, cy, 1.6, 0, TAU);
      ctx.fill();
      // The combo window rides the crosshair: a ring that unwinds while the
      // kata is live. Gold while it is ordinary, orange once it is hot.
      this.comboRing(ctx, cx, cy, gap + 12);
      ctx.restore();
    }

    // --- banner ---
    if (this.banner) {
      const b = this.banner;
      const k = clamp(b.t / b.max, 0, 1);
      const a = k > 0.8 ? (1 - k) / 0.2 : Math.min(1, k / 0.25);
      ctx.save();
      ctx.globalAlpha = a;
      this.text(ctx, b.title, this.vw / 2, this.vh * 0.34, { size: 46, color: '#f2f0e8', align: 'center', spacing: '8px' });
      this.text(ctx, b.sub, this.vw / 2, this.vh * 0.34 + 30, { size: 15, color: '#b9b4a6', align: 'center', spacing: '4px' });
      ctx.restore();
    }

    // --- multi-kill callout ---
    if (this.streak) {
      const s = this.streak;
      const age = s.max - s.t;
      // Fades in fast, fades out slow; slams down from 1.5x as it arrives.
      const a = age < 0.1 ? age / 0.1 : Math.min(1, s.t / 0.3);
      const pop = age < 0.18 ? 1 + (1 - age / 0.18) * 0.5 : 1;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(this.vw / 2, this.vh * 0.26);
      ctx.scale(pop, pop);
      this.text(ctx, s.title, 0, 0, { size: 34, color: '#ff9a5a', align: 'center', spacing: '6px' });
      ctx.restore();
    }

    // --- trophies ---
    if (this.achToasts.length) {
      const t = this.achToasts[0];
      const age = t.max - t.t;
      const a = age < 0.15 ? age / 0.15 : Math.min(1, t.t / 0.35);
      ctx.save();
      ctx.globalAlpha = a;
      const ty = this.vh * 0.15;
      this.text(ctx, '★  TROPHY  ★', this.vw / 2, ty, { size: 11, color: '#e8b54a', align: 'center', spacing: '4px' });
      this.text(ctx, t.name, this.vw / 2, ty + 21, { size: 21, color: '#f2d98a', align: 'center', spacing: '5px' });
      this.text(ctx, t.sub, this.vw / 2, ty + 41, { size: 12, color: '#b9b4a6', align: 'center', spacing: '2px' });
      ctx.restore();
    }

    // --- grade ---
    if (this.grade) {
      const g = this.grade;
      const a = clamp(g.t / 3, 0, 1);
      // Pop in: the letter slams down from 2.4x over the first fifth of a
      // second, then settles. An S-rank should feel earned, not printed.
      const age = 3 - g.t;
      const pop = age < 0.2 ? 1 + (1 - age / 0.2) * 1.4 : 1;
      ctx.save();
      ctx.globalAlpha = Math.min(1, a * 2);
      // Far enough in from the edge that the slam-down scale never clips.
      const gx = Math.max(120, this.vw - 110);
      ctx.translate(gx, this.vh * 0.4);
      ctx.scale(pop, pop);
      const col = g.letter === 'S' ? '#f2d98a' : g.letter === 'A' ? '#8fd694' : g.letter === 'B' ? '#9ab6d6' : '#b9b4a6';
      this.text(ctx, g.letter, 0, 0, { size: 96, color: col, align: 'center' });
      this.text(ctx, 'RANK', 0, 24, { size: 12, color: '#9aa0ad', align: 'center', spacing: '4px' });
      ctx.restore();
    }

    // --- seed ---
    this.text(ctx, `SEED ${this.seedText}`, this.vw - 26, this.vh - 18, { size: 10, color: '#4e525c', align: 'right', spacing: '2px' });
    this.text(
      ctx, this.muted ? 'MUTED (M)' : '', 26, this.vh - 18, { size: 10, color: '#4e525c', spacing: '2px' },
    );
  }

  private drawOverlays(ctx: CanvasRenderingContext2D) {
    if (this.state === 'title') this.drawTitle(ctx);
    else if (this.state === 'paused') this.drawPaused(ctx);
    else if (this.state === 'gameover') this.drawGameOver(ctx);
    else if (this.state === 'trophies') this.drawTrophies(ctx);
    // Touch controls sit above every overlay so the pause button stays tappable.
    this.drawTouchControls(ctx);
  }

  /** Virtual stick, action buttons and aim crosshair — touch devices only. */
  private drawTouchControls(ctx: CanvasRenderingContext2D) {
    if (!this.input.usingTouch) return;
    if (this.state !== 'playing' && this.state !== 'paused') return;
    // The move stick: a ring where the thumb landed, plus its knob.
    if (this.input.stickActive) {
      const o = this.input.stickOrigin;
      ctx.save();
      ctx.globalAlpha = 0.26;
      ctx.strokeStyle = '#f4f2ea';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(o.x, o.y, 44, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 0.38;
      ctx.fillStyle = '#f4f2ea';
      ctx.beginPath();
      ctx.arc(o.x + this.input.stickX * 56, o.y + this.input.stickY * 56, 18, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    // Action buttons along the bottom right.
    for (const b of this.input.touchButtons()) {
      const held = this.input.isTouchBtn(b.id);
      ctx.save();
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, TAU);
      ctx.fillStyle = held ? 'rgba(232,181,74,0.3)' : 'rgba(244,242,234,0.07)';
      ctx.fill();
      ctx.strokeStyle = held ? '#e8b54a' : 'rgba(244,242,234,0.4)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      this.text(ctx, b.label, b.x, b.y + 4, {
        size: 10, color: held ? '#f2d98a' : '#b9bcc6', align: 'center', spacing: '1px',
      });
    }
    // Aim crosshair follows the right-thumb touch.
    if (this.input.aimActive) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#e8b54a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(this.input.aimPX, this.input.aimPY, 10, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(this.input.aimPX - 4, this.input.aimPY);
      ctx.lineTo(this.input.aimPX + 4, this.input.aimPY);
      ctx.moveTo(this.input.aimPX, this.input.aimPY - 4);
      ctx.lineTo(this.input.aimPX, this.input.aimPY + 4);
      ctx.stroke();
      this.comboRing(ctx, this.input.aimPX, this.input.aimPY, 16);
      ctx.restore();
    }
  }

  /** The combo window as a ring: it unwinds around the crosshair while the
   * kata is live, and turns orange once the chain is hot. */
  private comboRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
    if (this.combo < 2 || this.comboT <= 0) return;
    const frac = clamp(this.comboT / (2.5 * this.mods.comboWindow), 0, 1);
    ctx.save();
    ctx.strokeStyle = this.combo >= 6 ? 'rgba(255,122,90,0.9)' : 'rgba(232,181,74,0.9)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
    ctx.stroke();
    ctx.restore();
  }

  private veil(ctx: CanvasRenderingContext2D, a: number) {
    ctx.save();
    ctx.fillStyle = `rgba(6,7,11,${a})`;
    ctx.fillRect(0, 0, this.vw, this.vh);
    ctx.restore();
  }

  /** The black curtain that eases away after every state change. */
  private drawFade(ctx: CanvasRenderingContext2D) {
    if (this.fadeT <= 0) return;
    const k = clamp(this.fadeT / 0.4, 0, 1);
    ctx.save();
    ctx.fillStyle = `rgba(6,7,11,${k * 0.95})`;
    ctx.fillRect(0, 0, this.vw, this.vh);
    ctx.restore();
  }

  private landFromLaunch() {
    const p = this.player;
    if (p.launchedHit) {
      this.camera.addShake(12);
      this.audio.thud();
      this.fx.sparks(p.x, p.y, 0, 12, '#e8b54a');
      this.fx.ring(p.x, p.y, 84, '#e8b54a', 0.32);
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (dist2(e.x, e.y, p.x, p.y) < 132 * 132) this.damageEnemy(e, 30, Math.random() * TAU, true);
      }
    }
    p.launchedT = 0;
    p.iFrames = Math.max(p.iFrames, 0.5);
    this.fx.smoke(p.x, p.y + p.r, 4, 'rgba(190,190,200,1)', -20);
  }

  /** Would a body this size, flying in this direction, reach a wall? */
  private wallAhead(dx: number, dy: number): boolean {
    const p = this.player;
    const r = this.room;
    const x = p.x + dx * (p.r + 26);
    const y = p.y + dy * (p.r + 26);
    if (x < 14 || x > r.w - 14 || y < 14 || y > r.h - 14) return true;
    return r.props.some((pr) => !pr.dead && pr.solid && circleRect(x, y, p.r, pr.x, pr.y, pr.w, pr.h));
  }

  /**
   * The title screen's responsive layout, shared by drawing and hit-testing so
   * the buttons, slider and guides never collide on a short or narrow window.
   * Everything is stacked from the top with gaps and type scaled by `s`.
   */
  private titleLayout() {
    const vw = this.vw;
    const vh = this.vh;
    const cx = vw / 2;
    // Layout scale: shrinks fixed sizes on small windows, but never past legibility.
    const s = clamp(Math.min(vw / 1500, vh / 950), 0.55, 1);
    const btnW = Math.min(360, Math.max(230, vw - 56));
    const btnH = Math.round(48 * Math.max(s, 0.72));
    const btnGap = Math.round(14 * s) + 6;

    let y = Math.round(vh * 0.15);
    const eyebrowY = y;
    const titleSize = Math.min(96, vw / 9, vh / 5.2);
    const titleY = y + Math.round(titleSize * 0.75) + Math.round(26 * s);
    const underlineY = titleY + Math.round(titleSize * 0.2) + Math.round(12 * s);
    const diffY = underlineY + Math.round(30 * s) + 12;
    const btn0Y = diffY + Math.round(34 * s) + 10;
    const btn1Y = btn0Y + btnH + btnGap;
    const volW = Math.min(300, vw - 72);
    const vol = { x: cx - volW / 2, y: btn1Y + btnH + Math.round(24 * s) + 8, w: volW, h: 26 };
    const promptY = vol.y + Math.round(46 * s) + 10;
    // The keyboard map only when there is genuinely room for it.
    const showControls = vh - promptY > 170 && vw >= 400;
    const ctrlY = promptY + Math.round(20 * s) + 8;
    const bestY = vh - 18;
    return { s, cx, eyebrowY, titleSize, titleY, underlineY, diffY, btnW, btnH, btn0Y, btn1Y, vol, promptY, showControls, ctrlY, bestY };
  }

  /** The two title buttons in screen space (CSS px) — draw and hit-test share these. */
  private titleButtons() {
    const L = this.titleLayout();
    const x = L.cx - L.btnW / 2;
    return [{ x, y: L.btn0Y, w: L.btnW, h: L.btnH }, { x, y: L.btn1Y, w: L.btnW, h: L.btnH }];
  }

  /** The volume slider sits between the buttons and the control guide. */
  private volumeSlider() {
    return this.titleLayout().vol;
  }

  private setVolume(v: number) {
    this.volume = clamp(Math.round(v * 100) / 100, 0, 1);
    this.audio.volume = this.volume;
    if (!this.audio.muted) this.audio.setMuted(false);
    localStorage.setItem('baba-yaga-vol', String(this.volume));
  }

  private saveDiff() {
    localStorage.setItem('baba-yaga-diff', String(this.diffIndex));
    // Each difficulty keeps its own book; the title shows that book.
    this.best = this.loadBest(this.diffIndex);
  }

  /** The record for one difficulty, or the old shared one until it writes its own. */
  private loadBest(i: number) {
    const v = Number(localStorage.getItem(`baba-yaga-best-${i}`) ?? NaN);
    if (Number.isFinite(v)) return v;
    const old = Number(localStorage.getItem('baba-yaga-best') ?? NaN);
    return Number.isFinite(old) ? old : 0;
  }

  /** Is the pointer over the volume slider? Returns 0..1 when dragging. */
  private volumeGrab(): number | null {
    const s = this.volumeSlider();
    if (
      this.input.px >= s.x - 8 && this.input.px <= s.x + s.w + 8 &&
      this.input.py >= s.y - 8 && this.input.py <= s.y + s.h + 8
    ) {
      return clamp((this.input.px - s.x) / s.w, 0, 1);
    }
    return null;
  }

  private drawTitle(ctx: CanvasRenderingContext2D) {
    this.veil(ctx, 0.62);
    const t = this.titleT;
    const L = this.titleLayout();
    const cx = L.cx;

    this.text(ctx, 'A GUN-FU ARENA', cx, L.eyebrowY, { size: 13 * Math.max(L.s, 0.85), color: '#e8b54a', align: 'center', spacing: `${10 * L.s}px` });
    this.text(ctx, 'BABA YAGA', cx, L.titleY, { size: L.titleSize, color: '#f4f2ea', align: 'center', spacing: '6px' });

    // underline
    ctx.save();
    ctx.strokeStyle = '#8d1f24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 150 * L.s, L.underlineY);
    ctx.lineTo(cx + 150 * L.s, L.underlineY);
    ctx.stroke();
    ctx.restore();
    // --- menu: the run, or the job — click a button ---
    const labels = ['THE RUN  (2D)', 'THE JOB  (3D)'];
    this.titleButtons().forEach((b, i) => {
      const on = this.menuIndex === i;
      const hot = on || this.menuHover === i;
      ctx.save();
      roundRect(ctx, b.x, b.y, b.w, b.h, 12);
      ctx.fillStyle = hot ? 'rgba(232,181,74,0.15)' : 'rgba(244,242,234,0.045)';
      ctx.fill();
      ctx.strokeStyle = hot ? '#e8b54a' : '#4a4f5e';
      ctx.lineWidth = hot ? 2 : 1.5;
      ctx.stroke();
      ctx.restore();
      const size = (hot ? 20 : 15) * Math.max(L.s, 0.8);
      this.text(ctx, labels[i], b.x + b.w / 2, b.y + b.h / 2 + size * 0.35, {
        size,
        color: hot ? '#f2d98a' : '#8b8f9c',
        align: 'center',
        spacing: '5px',
      });
    });

    const diff = DIFFS[this.diffIndex];
    // Show what the difficulty is worth: a harder run pays more per kill.
    const pay = diff.score === 1 ? '' : `  ·  KILLS PAY ×${diff.score}`;
    this.text(ctx, `DIFFICULTY: ${diff.name}  (1 / 2 / 3)${pay}`, cx, L.diffY, { size: 13 * Math.max(L.s, 0.85), color: '#f2d98a', align: 'center', spacing: '3px' });

    // --- volume slider: drag it, or use , and . ---
    const s = L.vol;
    const volGrab = this.volumeGrab();
    const volHover = volGrab !== null || (this.input.px >= s.x && this.input.px <= s.x + s.w && this.input.py >= s.y && this.input.py <= s.y + s.h);
    ctx.save();
    // track
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(ctx, s.x, s.y + 8, s.w, 6, 3);
    ctx.fill();
    // fill
    ctx.fillStyle = volHover ? '#f2d98a' : '#8b8f9c';
    roundRect(ctx, s.x, s.y + 8, s.w * this.volume, 6, 3);
    ctx.fill();
    // knob
    const kx = s.x + s.w * this.volume;
    ctx.fillStyle = volHover ? '#f4f2ea' : '#9aa0ad';
    ctx.beginPath();
    ctx.arc(kx, s.y + 11, volHover ? 9 : 7, 0, TAU);
    ctx.fill();
    ctx.restore();
    this.text(ctx, `VOLUME ${Math.round(this.volume * 100)}%  ( , . )${this.muted ? '  ·  MUTED' : ''}`, cx, s.y - 6, { size: 11, color: volHover ? '#e8e6df' : '#6b6f7d', align: 'center', spacing: '2px' });

    const pulse = 0.55 + Math.sin(t * 3) * 0.35;
    const promptText = this.vw < 700 ? 'TAP A BUTTON TO BEGIN' : 'CLICK A BUTTON  ·  ENTER STARTS THE SELECTED ONE';
    this.text(ctx, promptText, cx, L.promptY, { size: 13 * Math.max(L.s, 0.85), color: '#f4f2ea', align: 'center', spacing: '3px', alpha: pulse });

    // The shop dog walks the title edge: a small corgi crossing the floor,
    // wagging, purely for the eye. She never blocks a button.
    drawCorgi(ctx, this.titleDogX, this.vh - 16, this.titleDogFace > 0 ? 0 : Math.PI, t, true);

    const lines: [string, string][] = [
      ['MOVE', 'W A S D'],
      ['AIM', 'MOUSE'],
      ['FIRE', 'LEFT CLICK'],
      ['PISTOL WHIP', 'RIGHT CLICK / F'],
      ['THE BLADE', 'L SWEEP · R SLICE'],
      ['KNEE SLIDE (I-FRAMES)', 'SHIFT / SPACE'],
      ['CROUCH (QUIET FEET)', 'C / CTRL'],
      ['RELOAD', 'R'],
      ['SWAP GUN', 'Q'],
      ['PICK UP GUN', 'G'],
      ['FOCUS (BULLET TIME)', 'HOLD E'],
      ['THE JOB (3D)', 'J'],
      ['TROPHY SHELF', 'T'],
      ['PAUSE', 'ESC'],
      ['VOLUME', ',  .'],
      ['SEED LINK', 'S'],
    ];
    if (L.showControls) {
      const cols = this.vw >= 860 ? 3 : 2;
      const short = cols === 2;
      // Compact labels so a narrow window never collides columns.
      const shortLabels = ['MOVE', 'AIM', 'FIRE', 'WHIP', 'BLADE', 'KNEE', 'CROUCH', 'RELOAD', 'SWAP', 'PICK', 'FOCUS', 'JOB 3D', 'SHELF', 'PAUSE', 'VOL', 'SEED'];
      const gridW = Math.min(this.vw - 24, cols * 330);
      const gx = cx - gridW / 2;
      const colW = gridW / cols;
      const fs = cols === 3 ? 10 : 9;
      lines.forEach(([k, v], i) => {
        const c = i % cols;
        const r = Math.floor(i / cols);
        const x = gx + c * colW;
        const yy = L.ctrlY + r * (cols === 3 ? 20 : 17);
        const label = short ? (shortLabels[i] ?? k) : k;
        this.text(ctx, label, x + (c > 0 ? 6 : 0), yy, { size: fs, color: '#9aa0ad', spacing: '1px' });
        if (short) {
          // Right-align the value inside its column, leaving a clear gutter
          // before the next column's labels so nothing touches at any width.
          const vwv = this.textW(ctx, v, fs, '1px');
          this.text(ctx, v, x + colW - 16 - vwv, yy, { size: fs, color: '#e8e6df', spacing: '1px' });
        } else {
          this.text(ctx, v, x + 150, yy, { size: fs, color: '#e8e6df', spacing: '1px' });
        }
      });
    }

    const trophy = this.ach.size > 0 ? `   ·   TROPHIES ${this.ach.size}/${ACHIEVEMENTS.length}` : '';
    this.text(ctx, `BEST ${this.best}${this.careerBestKata > 0 ? `   ·   KATA ×${this.careerBestKata}` : ''}${this.vw >= 560 ? trophy : ''}   ·   SEED ${this.seedText}`, cx, L.bestY, { size: 11, color: '#6b6f7d', align: 'center', spacing: '2px' });
    if (trophy && this.vw < 560) {
      // Narrow windows: the trophy count gets its own line below.
      this.text(ctx, trophy.replace(/^\s*·\s*/, ''), cx, L.bestY + 16, { size: 11, color: '#6b6f7d', align: 'center', spacing: '2px' });
    }
    // The whole footer line opens the shelf, won trophies or none at all.
    this.trophyHit = { x: cx - 170, y: L.bestY - 13, w: 340, h: trophy && this.vw < 560 ? 42 : 26 };
    if (this.seedCopiedT > 0) {
      this.text(ctx, 'SEED LINK COPIED  ·  ANYONE CAN RUN THIS ROOM', cx, L.bestY + (this.vw < 560 ? 34 : 22), {
        size: 11, color: '#e8b54a', align: 'center', spacing: '2px',
        alpha: clamp(this.seedCopiedT / 0.4, 0, 1),
      });
    }
  }

  private drawPaused(ctx: CanvasRenderingContext2D) {
    this.veil(ctx, 0.66);
    const cx = this.vw / 2;
    const narrow = this.vw < 760;
    this.text(ctx, 'PAUSED', cx, this.vh / 2 - 40, { size: Math.min(54, this.vw / 8), color: '#f4f2ea', align: 'center', spacing: '8px' });
    // On narrow windows the hint wraps instead of running off both edges.
    const hintY = this.vh / 2 + 6;
    if (narrow) {
      this.text(ctx, 'ESC TO RESUME  ·  R FOR A NEW RUN', cx, hintY, { size: 13, color: '#9aa0ad', align: 'center', spacing: '2px' });
      this.text(ctx, 'M MUTE  ·  , . VOLUME', cx, hintY + 20, { size: 13, color: '#9aa0ad', align: 'center', spacing: '2px' });
    } else {
      this.text(ctx, 'ESC TO RESUME  ·  R FOR A NEW RUN  ·  M MUTE  ·  , . VOLUME', cx, hintY, {
        size: 13, color: '#9aa0ad', align: 'center', spacing: '2px',
      });
    }
    const statsY = narrow ? hintY + 48 : hintY + 28;
    const mm = Math.floor(this.runTime / 60);
    const ss = String(Math.floor(this.runTime % 60)).padStart(2, '0');
    if (narrow) {
      // Two short lines beat one long one that runs off the edges.
      this.text(ctx, `SCORE ${this.score}  ·  KILLS ${this.kills}  ·  ${mm}:${ss}`, cx, statsY, {
        size: 13, color: '#e8e6df', align: 'center', spacing: '1px',
      });
      this.text(ctx, `FLOOR ${this.room.floor} ROOM ${this.roomIndex + 1}  ·  KATA ×${this.bestCombo}  ·  ${this.room.biome.id.toUpperCase()}`, cx, statsY + 18, {
        size: 13, color: '#e8e6df', align: 'center', spacing: '1px',
      });
    } else {
      this.text(ctx, `SCORE ${this.score}   ·   FLOOR ${this.room.floor} ROOM ${this.roomIndex + 1}   ·   KILLS ${this.kills}   ·   ${mm}:${ss}   ·   KATA ×${this.bestCombo}   ·   ${this.room.biome.id.toUpperCase()}`, cx, statsY, {
        size: 13, color: '#e8e6df', align: 'center', spacing: '1px',
      });
    }
    if (this.kit.guns.length || this.kit.mods.length || this.kit.gear.length) {
      const kit = [
        ...this.kit.guns.map((id) => WEAPONS[id]?.name ?? id),
        ...this.kit.mods.map((id) => attachmentTag(id)),
        ...this.kit.gear.map((id) => gearById(id)?.name ?? id),
      ].join('  ·  ');
      this.text(ctx, `FOUND: ${kit.slice(0, 150)}`, cx, statsY + (narrow ? 46 : 28), {
        size: 11, color: '#6b6f7d', align: 'center', spacing: '1px',
      });
    }
    // The shelf count rides the pause screen too: the arena remembers.
    this.text(ctx, `TROPHIES  ${this.ach.size} / ${ACHIEVEMENTS.length}`, cx, statsY + (narrow ? 66 : 48), {
      size: 11, color: '#f2d98a', align: 'center', spacing: '2px',
    });
  }

  private drawGameOver(ctx: CanvasRenderingContext2D) {
    this.veil(ctx, 0.78);
    const cx = this.vw / 2;
    const k = clamp(this.gameOverT / 0.8, 0, 1);
    ctx.save();
    ctx.globalAlpha = k;
    // Scale the banner and the stat columns so narrow windows never clip.
    const titleSize = Math.min(46, this.vw / 13);
    this.text(ctx, 'EXCOMMUNICATED', cx, this.vh / 2 - 90, { size: titleSize, color: '#f4f2ea', align: 'center', spacing: `${Math.min(8, this.vw / 60)}px` });
    // The death sentence, earned: who ended the run, and in whose name.
    if (this.causeText) {
      this.text(ctx, `ENDED BY ${this.causeText}`, cx, this.vh / 2 - 58, { size: 13, color: '#8d1f24', align: 'center', spacing: '4px' });
      this.text(ctx, this.causeSub, cx, this.vh / 2 - 40, { size: 11, color: '#6b6f7d', align: 'center', spacing: '2px' });
    } else {
      this.text(ctx, 'he got you', cx, this.vh / 2 - 58, { size: 13, color: '#8d1f24', align: 'center', spacing: '4px' });
    }

    const rows: [string, string][] = [
      ['SCORE', String(this.score)],
      ['BEST', String(this.best)],
      ['ROOMS CLEARED', String(this.roomsCleared)],
      ['KILLS', String(this.kills)],
      ['BEST GUN KATA', `×${this.bestCombo}`],
      ['PARRIES', String(this.parries)],
      ['BARKS', String(this.barks)],
      ['SAVES LEFT', String(this.saves)],
      ['TIME', `${Math.floor(this.runTime / 60)}:${String(Math.floor(this.runTime % 60)).padStart(2, '0')}`],
    ];
    const dx = Math.min(170, this.vw / 2 - 30);
    rows.forEach(([label, val], i) => {
      const y = this.vh / 2 - 10 + i * 24;
      this.text(ctx, label, cx - dx, y, { size: 13, color: '#9aa0ad', spacing: '2px' });
      this.text(ctx, val, cx + dx, y, { size: 15, color: '#e8e6df', align: 'right', spacing: '1px' });
    });

    // A new record deserves a moment of gold, under the ledger.
    if (this.newBest) {
      const pulse = 0.7 + Math.sin(this.gameOverT * 4) * 0.3;
      this.text(ctx, '★ NEW BEST ★', cx, this.vh / 2 + 10 + rows.length * 24 + 14, {
        size: 22, color: '#f2d98a', align: 'center', spacing: '6px', alpha: pulse,
      });
    }

    // The arena remembers: lifetime totals across every run.
    let promptY = this.vh / 2 + 10 + rows.length * 24 + 58;
    if (this.careerRuns > 0) {
      const kata = this.careerBestKata > 0 ? `  ·  TOP KATA ×${this.careerBestKata}` : '';
      if (this.vw < 560) {
        // Narrow windows: split the career footer so it never touches the edges.
        this.text(ctx, `CAREER  ·  ${this.careerRuns} RUNS  ·  ${this.careerKills} KILLS`, cx, this.vh / 2 + 172, {
          size: 11, color: '#6b6f7d', align: 'center', spacing: '2px',
        });
        this.text(ctx, `DEEPEST FLOOR ${this.careerDeepest}  ·  GHOST ROOMS ${this.careerGhost}${kata}`, cx, this.vh / 2 + 190, {
          size: 11, color: '#6b6f7d', align: 'center', spacing: '2px',
        });
        promptY = this.vh / 2 + 212;
      } else {
        this.text(ctx, `CAREER  ·  ${this.careerRuns} RUNS  ·  ${this.careerKills} KILLS  ·  DEEPEST FLOOR ${this.careerDeepest}  ·  GHOST ROOMS ${this.careerGhost}${kata}`, cx, this.vh / 2 + 178, {
          size: 11, color: '#6b6f7d', align: 'center', spacing: '2px',
        });
      }
    }

    if (this.gameOverT > 0.8) {
      const pulse = 0.5 + Math.sin(this.gameOverT * 3) * 0.35;
      this.text(ctx, 'ANY KEY — RUN IT AGAIN', cx, promptY, {
        size: 15, color: '#f2d98a', align: 'center', spacing: '5px', alpha: pulse,
      });
      // The way home, for the tired or the curious.
      this.text(ctx, 'ESC  ·  BACK TO THE CONTINENTAL', cx, promptY + 24, {
        size: 11, color: '#8a8474', align: 'center', spacing: '2px',
      });
      this.goTitleHit = { x: cx - 140, y: promptY + 12, w: 280, h: 24 };
    } else {
      this.goTitleHit = null;
    }
    ctx.restore();
  }
}

/** Hook for the screenshot/smoke-test tooling. */
declare global {
  interface Window {
    __game?: Game;
  }
}