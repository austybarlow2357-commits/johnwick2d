/** Shared game types. */

export interface Vec {
  x: number;
  y: number;
}

export interface Suit {
  jacket: string;
  shirt: string;
  tie: string;
  hair: string;
  skin: string;
  accent: string;
  hat?: 'fedora' | 'cap' | 'none';
}

export type PropKind =
  | 'pillar'
  | 'table'
  | 'counter'
  | 'crate'
  | 'mirror'
  | 'chandelier'
  | 'plant'
  | 'barrel'
  | 'piano'
  | 'car'
  | 'statue'
  | 'railing'
  | 'sign'
  | 'wall'
  | 'desk'
  | 'sofa'
  | 'stool';

export interface Prop {
  id: number;
  kind: PropKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Visual extrusion in world units — fake height. */
  height: number;
  solid: boolean;
  blocksBullets: boolean;
  hp: number;
  maxHp: number;
  destructible: boolean;
  dead: boolean;
  flash: number;
  /** Chandeliers sway; signs flicker. */
  phase: number;
  tint: string;
}

export type EnemyKind = 'rusher' | 'flanker' | 'gunner' | 'shotgunner' | 'shield' | 'sniper' | 'brute' | 'boss';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hp: number;
  maxHp: number;
  aim: number;
  face: number;
  state: 'spawn' | 'seek' | 'telegraph' | 'fire' | 'stun' | 'dead' | 'search' | 'patrol';
  t: number;
  cd: number;
  stun: number;
  hitFlash: number;
  suit: Suit;
  weapon: 'pistol' | 'shotgun' | 'rifle' | 'none';
  speed: number;
  damage: number;
  scoreVal: number;
  preferred: number;
  strafe: number;
  alive: boolean;
  deathT: number;
  laser: number;
  knockX: number;
  knockY: number;
  contactCd: number;
  barkCd: number;
  isBoss?: boolean;
  bossPhase?: number;
  /** The angle the killing shot travelled — the body falls along it. */
  fallDir: number;
  seeRange: number;
  lastSeenX: number;
  lastSeenY: number;
  loseT: number;
  searchT: number;
  wpX: number;
  wpY: number;
  wpT: number;
  scanT: number;
  spotT: number;
}

export interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  dmg: number;
  life: number;
  from: 'player' | 'enemy';
  pierce: number;
  kind: 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'enemy' | 'boss';
  hitIds: number[];
  trail: number;
}

export type PickupKind = 'ammo' | 'health' | 'weapon' | 'mod' | 'gear';

export interface Pickup {
  kind: PickupKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  weaponId?: string;
  /** Mods already fitted to a dropped gun. */
  mods?: string[];
  modId?: string;
  gearId?: string;
  value: number;
}

export type AttachmentSlot = 'mag' | 'muzzle' | 'optic' | 'grip' | 'ammo' | 'holster';

/**
 * A modifier found on, or stripped from, a gun. Every field is a multiplier on
 * the weapon's own number, except `pierce`, which is additive.
 */
export interface Attachment {
  id: string;
  name: string;
  /** Short label for the HUD. */
  tag: string;
  desc: string;
  slot: AttachmentSlot;
  rarity: 'common' | 'rare';
  mag?: number;
  reload?: number;
  dmg?: number;
  spread?: number;
  rpm?: number;
  knock?: number;
  recoil?: number;
  shake?: number;
  speed?: number;
  pierce?: number;
  noise?: number;
}

export interface GearItem {
  id: string;
  name: string;
  desc: string;
  rarity: 'common' | 'rare';
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'spark' | 'smoke' | 'blood' | 'glass' | 'debris' | 'ring' | 'flash' | 'shell';
  rot: number;
  vrot: number;
  drag: number;
  settle?: boolean;
  alpha?: number;
}

export interface FloatText {
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  text: string;
  color: string;
  size: number;
}

export interface Wave {
  delay: number;
  spawns: { kind: EnemyKind; x: number; y: number }[];
}

export interface Biome {
  id: string;
  name: string;
  subtitle: string;
  floorA: string;
  floorB: string;
  grout: string;
  wall: string;
  /** Material palette so props are not all one beige. */
  wood: string;
  metal: string;
  stone: string;
  accent: string;
  lightColor: string;
  /** 0..1 darkness applied over the room. */
  ambient: number;
  rain: boolean;
  neon: boolean;
  propKinds: PropKind[];
  suits: Suit[];
}

export interface Room {
  index: number;
  floor: number;
  biome: Biome;
  w: number;
  h: number;
  props: Prop[];
  doors: { x: number; y: number; side: 'n' | 's' | 'e' | 'w' }[];
  waves: Wave[];
  waveIndex: number;
  /** How many waves have actually been released — the clear test needs this. */
  wavesSpawned: number;
  waveTimer: number;
  pendingSpawns: { kind: EnemyKind; x: number; y: number; t: number }[];
  isBoss: boolean;
  cleared: boolean;
  clearT: number;
  time: number;
  kills: number;
  damageTaken: number;
  floorCanvas: HTMLCanvasElement | null;
  name: string;
  /** Where the next door leads — the exit door is themed for it. */
  nextName: string;
  nextBiome: Biome;
}

export interface WeaponDef {
  id: string;
  name: string;
  sound: 'pistol' | 'smg' | 'shotgun' | 'rifle';
  rpm: number;
  mag: number;
  reserveMax: number;
  reloadTime: number;
  dmg: number;
  pellets: number;
  spread: number;
  speed: number;
  life: number;
  pierce: number;
  knock: number;
  recoil: number;
  shake: number;
  auto: boolean;
  desc: string;
  tier: number;
}

export interface WeaponState {
  def: WeaponDef;
  mag: number;
  reserve: number;
  /** Fitted modifier ids, one per slot. */
  mods: string[];
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  aim: number;
  face: number;
  hp: number;
  maxHp: number;
  speed: number;
  weapons: WeaponState[];
  slot: number;
  fireCd: number;
  reloadT: number;
  reloadTotal: number;
  dashT: number;
  dashCd: number;
  dashDirX: number;
  dashDirY: number;
  iFrames: number;
  hitFlash: number;
  meleeT: number;
  meleeCd: number;
  meleeAngle: number;
  meleeHit: boolean;
  recoil: number;
  firing: number;
  kills: number;
  alive: boolean;
  focus: number;
  focusActive: boolean;
  invulnTell: number;
  walkPhase: number;
  muzzle: number;
}

export interface Upgrade {
  id: string;
  name: string;
  desc: string;
  rarity: 'common' | 'rare' | 'legend';
}
