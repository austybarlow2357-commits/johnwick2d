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
  hat?: 'fedora' | 'cap' | 'hood' | 'none';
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
  | 'stool'
  | 'bed'
  | 'tub'
  | 'wardrobe'
  | 'toilet'
  | 'fridge'
  | 'sink';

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
  /** Architecture baked into the floor canvas instead of drawn live. */
  baked?: boolean;
}

export type EnemyKind = 'rusher' | 'flanker' | 'gunner' | 'shotgunner' | 'shield' | 'sniper' | 'brute' | 'sentinel' | 'wraith' | 'boss' | 'kane' | 'winston' | 'ronin';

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
  state: 'spawn' | 'enter' | 'seek' | 'telegraph' | 'fire' | 'stun' | 'dead' | 'search' | 'patrol';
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
  /** Half-angle of his vision cone. Behind him, you are not there. */
  fov: number;
  /** Where he is walking in from, while he is still coming through the door. */
  entryX: number;
  entryY: number;
  /** Boss set-piece timer: the mop swing, the sword toss, the coin shower. */
  auxT: number;
  auxCd: number;
  /** The mop's windup flag, so the swing only launches you once. */
  launchedCd: number;
  /** Cooldown between "what was that?" investigations, so they do not ping-pong. */
  hearCd: number;
  lastSeenX: number;
  lastSeenY: number;
  loseT: number;
  searchT: number;
  wpX: number;
  wpY: number;
  wpT: number;
  scanT: number;
  spotT: number;
  /** Already alerted by the current noise — one alert per gunshot, not per frame. */
  noiseAlerted: boolean;
  /** Where the shot he is chasing was fired. */
  noiseX: number;
  noiseY: number;
  /** Which way he spins on the spot while looking around. */
  scanDir: number;
  /** The ronin's iai dash: windup is the telegraph, this is the lunge itself. */
  dashT: number;
  dashDirX: number;
  dashDirY: number;
  dashCd: number;
  /** Anti-stuck: where he stood last frame, and how long he has been
   * pressed against the furniture. */
  stuckT: number;
  stuckX: number;
  stuckY: number;
  /** Footprint cadence in the snow, same as the player's. */
  footD: number;
  footSide: number;
  /** The weather tax on his legs: 0.88 in the snow, 0.92 in the sand, 1 everywhere else. */
  slowMul: number;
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
  kind: 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'enemy' | 'boss' | 'sword' | 'coin';
  hitIds: number[];
  trail: number;
  /** Kane's sword: flies out, then comes home to the hand that threw it. */
  ret?: boolean;
  homeId?: number;
  spin?: number;
}

export type PickupKind = 'ammo' | 'health' | 'weapon' | 'mod' | 'gear' | 'katana' | 'tonic' | 'marker' | 'espresso';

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
  kind: 'spark' | 'smoke' | 'blood' | 'glass' | 'debris' | 'ring' | 'flash' | 'shell' | 'ghost';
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
  /** Spawns come in through a door: (dx, dy) is the door, (x, y) is where they surface. */
  spawns: { kind: EnemyKind; x: number; y: number; dx: number; dy: number }[];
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
  /** The weather: what falls across the screen while the room plays. */
  weather?: 'rain' | 'snow' | 'sand';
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
  pendingSpawns: { kind: EnemyKind; x: number; y: number; dx: number; dy: number; t: number }[];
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
  /** The plan's usable zones — the floor bake dresses them by kind. */
  zones: { x0: number; y0: number; x1: number; y1: number; kind?: 'great' | 'runner' | 'bath' | 'bed' }[];
  /** Interior wall gaps (doorways), for baked jambs and thresholds. */
  gaps: { x: number; y: number; vertical: boolean; width: number }[];
  /** Rooftops: open sky, no perimeter wall. */
  outdoor: boolean;
  /** Gilded rooms: rare, and everything they drop is worth more. */
  gilded: boolean;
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
  /** A melee weapon held like a gun: left click sweeps, right click slices. */
  blade?: boolean;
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
  /** Which swing is in flight: the knife's whip, the blade's sweep, or its slice. */
  meleeKind: 'knife' | 'sweep' | 'slice';
  /** The blade's sweep runs on its own clock, never the slice's. */
  sweepCd: number;
  recoil: number;
  firing: number;
  kills: number;
  alive: boolean;
  focus: number;
  focusActive: boolean;
  invulnTell: number;
  walkPhase: number;
  muzzle: number;
  /** Crouched: slower, and quiet enough that nobody hears the footsteps. */
  crouch: boolean;
  crouchT: number;
  /** Owns THE BLADE: it rides his back sheathed, and rides the belt like any gun. */
  katana: boolean;
  /** How loud he is being, for the ears of the room. */
  moveNoise: number;
  /** The Cleaner's mop put you in the air, heading for a wall. */
  launchedT: number;
  launchedDirX: number;
  launchedDirY: number;
  launchedHit: boolean;
}

export interface Upgrade {
  id: string;
  name: string;
  desc: string;
  rarity: 'common' | 'rare' | 'legend';
}
