import type { Biome, EnemyKind, Suit } from '../game/types.js';

/** John: black suit, white shirt, no visible armour. Blood is the health bar. */
export const JOHN: Suit = {
  jacket: '#14161d',
  shirt: '#f2f3f7',
  tie: '#8d1f24',
  hair: '#1b1a1c',
  skin: '#d9a878',
  accent: '#e8b54a',
  hat: 'none',
};

const enemySuit = (jacket: string, tie: string, hair: string, accent: string, hat?: Suit['hat']): Suit => ({
  jacket,
  shirt: '#e9eaef',
  tie,
  hair,
  skin: '#c99a6c',
  accent,
  hat,
});

export const BIOMES: Biome[] = [
  {
    id: 'continental',
    name: 'THE NEW YORK CONTINENTAL',
    subtitle: 'marble, brass, and a very quiet lobby',
    floorA: '#cec7b6',
    floorB: '#bcb29e',
    grout: '#a89c85',
    wall: '#7d735c',
    wood: '#5a4130',
    metal: '#8a8272',
    stone: '#bcb29a',
    accent: '#e8b54a',
    lightColor: '#ffd9a0',
    ambient: 0.2,
    rain: false,
    neon: false,
    propKinds: ['pillar', 'table', 'counter', 'chandelier', 'plant', 'piano', 'crate', 'railing'],
    weather: 'rain',
    suits: [
      enemySuit('#4a5573', '#c94a4a', '#241f1c', '#9fb4dd'),
      enemySuit('#6e3636', '#e8b54a', '#2a211c', '#d99a6a'),
      enemySuit('#3f5a45', '#b85a4a', '#1e1a17', '#8fc9a0', 'cap'),
    ],
  },
  {
    id: 'osaka',
    name: 'THE OSAKA CONTINENTAL',
    subtitle: 'neon rain on black wood',
    floorA: '#39313f',
    floorB: '#2c2632',
    grout: '#171320',
    wall: '#3b2f44',
    wood: '#3a2536',
    metal: '#4a3f5a',
    stone: '#3f3348',
    accent: '#ff4d8d',
    lightColor: '#ff6fa8',
    ambient: 0.3,
    rain: false,
    neon: true,
    weather: 'rain',
    propKinds: ['pillar', 'table', 'counter', 'plant', 'sign', 'crate', 'mirror', 'railing'],
    suits: [
      enemySuit('#5e3a7a', '#ff4d8d', '#16121c', '#b98ae6'),
      enemySuit('#7d2f52', '#4dd8ff', '#1a1420', '#ff7ab0', 'cap'),
      enemySuit('#2f5a68', '#ffd24d', '#141018', '#6bd6e6'),
    ],
  },
  {
    id: 'berlin',
    name: 'BERLIN — THE WALL',
    subtitle: 'concrete dust and cold light',
    floorA: '#8f8d88',
    floorB: '#7c7a75',
    grout: '#615f5b',
    wall: '#56544f',
    wood: '#4f4a42',
    metal: '#6e6a63',
    stone: '#9d9990',
    accent: '#ff8c3a',
    lightColor: '#cfd8e8',
    ambient: 0.24,
    rain: false,
    neon: false,
    weather: 'rain',
    propKinds: ['crate', 'barrel', 'car', 'railing', 'pillar', 'counter', 'table'],
    suits: [
      enemySuit('#7a6a4a', '#ff8c3a', '#221d18', '#e8c07a'),
      enemySuit('#5c5c5c', '#e8e8e8', '#1c1c1c', '#b4b4b4', 'cap'),
      enemySuit('#8a4a2a', '#e8b54a', '#241c14', '#e8a06a'),
    ],
  },
  {
    id: 'paris',
    name: 'PARIS — LE DÔME',
    subtitle: 'mirrors, glass, and nowhere to hide',
    floorA: '#cdd6de',
    floorB: '#b9c4cf',
    grout: '#9dabb8',
    wall: '#6f7c8a',
    wood: '#4a5560',
    metal: '#93a2b0',
    stone: '#c6d2dc',
    accent: '#7ad7ff',
    lightColor: '#bfe9ff',
    ambient: 0.26,
    rain: false,
    neon: false,
    weather: 'rain',
    propKinds: ['mirror', 'pillar', 'chandelier', 'table', 'railing', 'statue', 'plant', 'counter'],
    suits: [
      enemySuit('#41647e', '#7ad7ff', '#1a1f26', '#7ad7ff'),
      enemySuit('#5a3f6e', '#c9a2ff', '#1e1826', '#b48aff'),
      enemySuit('#35505a', '#ffd27a', '#171b20', '#8fd6e6', 'cap'),
    ],
  },
  {
    id: 'venice',
    name: 'VENICE — THE DOWRY',
    subtitle: 'snow on the canals, marble that remembers',
    floorA: '#d3ccd4',
    floorB: '#c0b7c3',
    grout: '#a89cae',
    wall: '#7a6478',
    wood: '#5c4458',
    metal: '#8f7f92',
    stone: '#cdc3d2',
    accent: '#bfe9ff',
    lightColor: '#dfe8ff',
    ambient: 0.22,
    rain: false,
    neon: false,
    weather: 'snow',
    propKinds: ['pillar', 'chandelier', 'mirror', 'statue', 'railing', 'table', 'plant'],
    suits: [
      enemySuit('#4a4a6e', '#bfe9ff', '#1a1a26', '#a9a9e6'),
      enemySuit('#6e3f5a', '#ffd27a', '#241a20', '#e6a9c9'),
      enemySuit('#35505a', '#c9a2ff', '#171b20', '#8fd6e6', 'cap'),
    ],
  },
  {
    id: 'sands',
    name: 'THE CARAVANSERAI',
    subtitle: 'sand in the colonnade, a door with no lock',
    floorA: '#c9b184',
    floorB: '#b89e72',
    grout: '#9d855e',
    wall: '#8a6f4c',
    wood: '#6e4f33',
    metal: '#9a8a6a',
    stone: '#cbb98e',
    accent: '#ff9a3a',
    lightColor: '#ffc98a',
    ambient: 0.26,
    rain: false,
    neon: false,
    weather: 'sand',
    propKinds: ['pillar', 'crate', 'table', 'counter', 'railing', 'plant', 'statue'],
    suits: [
      enemySuit('#7a5a34', '#ff9a3a', '#241c12', '#e8c07a'),
      enemySuit('#5c4a3a', '#e8e0c8', '#1e1812', '#c9b896', 'cap'),
      enemySuit('#6e3a2a', '#ffd24d', '#201410', '#e89a6a'),
    ],
  },
];

export const biomeForFloor = (floor: number): Biome => BIOMES[(floor - 1) % BIOMES.length];

export interface EnemyDef {
  kind: EnemyKind;
  hp: number;
  speed: number;
  r: number;
  damage: number;
  weapon: 'pistol' | 'shotgun' | 'rifle' | 'none';
  preferred: number;
  scoreVal: number;
  fireCd: number;
  tell: number;
  /** How far he can spot the player, before walls get a say. */
  seeRange: number;
  /** Half-angle of the cone he actually looks down. */
  fov: number;
  name: string;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  rusher: {
    kind: 'rusher', hp: 34, speed: 205, r: 15, damage: 12, weapon: 'none',
    preferred: 26, scoreVal: 60, fireCd: 0, tell: 0, seeRange: 420, fov: 1.05, name: 'RUSHER',
  },
  flanker: {
    kind: 'flanker', hp: 40, speed: 185, r: 15, damage: 11, weapon: 'pistol',
    preferred: 190, scoreVal: 80, fireCd: 1.5, tell: 0.34, seeRange: 560, fov: 0.85, name: 'FLANKER',
  },
  gunner: {
    kind: 'gunner', hp: 46, speed: 130, r: 15, damage: 13, weapon: 'pistol',
    preferred: 260, scoreVal: 90, fireCd: 1.7, tell: 0.45, seeRange: 560, fov: 0.85, name: 'GUNNER',
  },
  shotgunner: {
    kind: 'shotgunner', hp: 74, speed: 155, r: 16, damage: 16, weapon: 'shotgun',
    preferred: 200, scoreVal: 130, fireCd: 2.1, tell: 0.55, seeRange: 470, fov: 0.95, name: 'SHOTGUNNER',
  },
  shield: {
    kind: 'shield', hp: 96, speed: 105, r: 18, damage: 15, weapon: 'pistol',
    preferred: 150, scoreVal: 160, fireCd: 2.2, tell: 0.5, seeRange: 490, fov: 0.9, name: 'SHIELD',
  },
  sniper: {
    kind: 'sniper', hp: 34, speed: 120, r: 15, damage: 22, weapon: 'rifle',
    preferred: 460, scoreVal: 150, fireCd: 2.6, tell: 0.85, seeRange: 1000, fov: 0.5, name: 'SNIPER',
  },
  brute: {
    kind: 'brute', hp: 240, speed: 96, r: 22, damage: 26, weapon: 'none',
    preferred: 40, scoreVal: 300, fireCd: 0, tell: 0, seeRange: 450, fov: 1.1, name: 'BRUTE',
  },
  sentinel: {
    kind: 'sentinel', hp: 150, speed: 80, r: 19, damage: 15, weapon: 'shotgun',
    preferred: 300, scoreVal: 260, fireCd: 2.6, tell: 0.7, seeRange: 560, fov: 1.0, name: 'SENTINEL',
  },
  wraith: {
    kind: 'wraith', hp: 26, speed: 250, r: 12, damage: 12, weapon: 'none',
    preferred: 60, scoreVal: 170, fireCd: 1.1, tell: 0.25, seeRange: 900, fov: 1.2, name: 'WRAITH',
  },
  boss: {
    kind: 'boss', hp: 900, speed: 150, r: 24, damage: 22, weapon: 'shotgun',
    preferred: 240, scoreVal: 1500, fireCd: 1.5, tell: 0.5, seeRange: 1600, fov: 1.1, name: 'THE CLEANER',
  },
  kane: {
    kind: 'kane', hp: 560, speed: 185, r: 17, damage: 26, weapon: 'none',
    preferred: 150, scoreVal: 1700, fireCd: 1.4, tell: 0.42, seeRange: 1050, fov: 0.02, name: 'KANE',
  },
  winston: {
    kind: 'winston', hp: 760, speed: 145, r: 18, damage: 20, weapon: 'pistol',
    preferred: 280, scoreVal: 1900, fireCd: 1.6, tell: 0.5, seeRange: 1500, fov: 1.05, name: 'WINSTON',
  },
  ronin: {
    kind: 'ronin', hp: 330, speed: 195, r: 18, damage: 24, weapon: 'none',
    preferred: 70, scoreVal: 950, fireCd: 1.7, tell: 0.38, seeRange: 950, fov: 1.0, name: 'THE RONIN',
  },
};

/**
 * The bosses, in the order they take the floor. Every one of them fights
 * differently: the Cleaner owns the room with a shotgun and a mop, Kane owns
 * it with his ears and a sword, Winston owns it with gold pistols and a
 * shower of coins.
 */
export const BOSS_CYCLE: { kind: EnemyKind; name: string; sub: string }[] = [
  { kind: 'boss', name: 'THE CLEANER', sub: 'he does not miss twice' },
  { kind: 'kane', name: 'KANE', sub: 'blind — but he hears everything' },
  { kind: 'winston', name: 'WINSTON', sub: 'the manager signs your exit' },
];

/** Which enemies are allowed on a given room index (0 = first room). */
export function enemyPoolFor(roomIndex: number): EnemyKind[] {
  const pool: EnemyKind[] = ['rusher', 'flanker'];
  if (roomIndex >= 1) pool.push('gunner');
  if (roomIndex >= 2) pool.push('shotgunner');
  if (roomIndex >= 4) pool.push('flanker', 'gunner');
  if (roomIndex >= 5) pool.push('shield');
  if (roomIndex >= 6) pool.push('sentinel');
  if (roomIndex >= 7) pool.push('sniper', 'wraith');
  if (roomIndex >= 9) pool.push('brute');
  return pool;
}

export function budgetFor(roomIndex: number, isBoss: boolean): number {
  if (isBoss) return 0;
  return 5 + roomIndex * 2.4;
}

export function costOf(kind: EnemyKind): number {
  switch (kind) {
    case 'rusher': return 1;
    case 'flanker': return 1.4;
    case 'gunner': return 1.6;
    case 'shotgunner': return 2.4;
    case 'shield': return 3;
    case 'sentinel': return 3.6;
    case 'sniper': return 2.6;
    case 'wraith': return 2;
    case 'brute': return 5;
    case 'ronin': return 8;
    case 'boss': return 20;
    case 'kane': return 18;
    case 'winston': return 18;
  }
}

export const BOSS_EVERY = 5;

/**
 * The Ronin's contract. His first appearance is always one room before the
 * Cleaner — he wants a word with the man who does the cleaning — and after
 * that he is in and out of the room like the weather: fifty percent.
 */
export function wantsRonin(index: number, roll = Math.random): boolean {
  return (index + 1) % BOSS_EVERY === BOSS_EVERY - 1 || roll() < 0.5;
}