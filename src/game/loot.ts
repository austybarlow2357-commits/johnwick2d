import type { Attachment, AttachmentSlot, EnemyKind, GearItem, WeaponState } from './types.js';
import { ENEMIES } from '../data/palette.js';

/**
 * Everything you find rather than everything you are granted.
 *
 * Guns come off the men who were carrying them; modifiers come either loose in a
 * parts box or already fitted to a gun you strip; the rest is gear you pick up
 * off a table. No abstract stat cards anywhere.
 */

export const ATTACHMENTS: Attachment[] = [
  {
    id: 'loader', name: 'SPEED LOADER', tag: 'LOADER', slot: 'holster', rarity: 'common',
    desc: 'Twelve rounds in four seconds.', reload: 0.7,
  },
  {
    id: 'extmag', name: 'EXTENDED MAG', tag: 'EXT MAG', slot: 'mag', rarity: 'common',
    desc: 'More gun between stops.', mag: 1.4,
  },
  {
    id: 'drum', name: 'DRUM MAG', tag: 'DRUM', slot: 'mag', rarity: 'rare',
    desc: 'Absurd capacity. Slower to swap.', mag: 2.3, reload: 1.3,
  },
  {
    id: 'comp', name: 'COMPENSATOR', tag: 'COMP', slot: 'muzzle', rarity: 'common',
    desc: 'Gasses it upward. The muzzle stays put.', spread: 0.55, recoil: 0.6,
  },
  {
    id: 'brake', name: 'MUZZLE BRAKE', tag: 'BRAKE', slot: 'muzzle', rarity: 'common',
    desc: 'Pushes the man behind you harder.', knock: 1.7, spread: 0.75,
  },
  {
    id: 'supp', name: 'SUPPRESSOR', tag: 'SUPPR', slot: 'muzzle', rarity: 'rare',
    desc: 'Quieter. They take longer to turn.', noise: 0.45, dmg: 0.92,
  },
  {
    id: 'reddot', name: 'RED DOT', tag: 'RDS', slot: 'optic', rarity: 'common',
    desc: 'Faster acquisition, flatter arc.', spread: 0.8, speed: 1.12,
  },
  {
    id: 'apds', name: 'APIRCE PIERCER', tag: 'APIRCE', slot: 'optic', rarity: 'rare',
    desc: 'Goes through the plate and the wall.', pierce: 1, dmg: 1.05,
  },
  {
    id: 'hollow', name: 'HOLLOW POINTS', tag: 'HOLLOW', slot: 'ammo', rarity: 'common',
    desc: 'Opens up. Messy.', dmg: 1.28, knock: 1.2,
  },
  {
    id: 'grip', name: 'WEIGHTED GRIP', tag: 'GRIP', slot: 'grip', rarity: 'common',
    desc: 'Dead in the hand. Faster follow-ups.', rpm: 1.12, recoil: 0.55, shake: 0.5,
  },
];

const BY_ID = new Map(ATTACHMENTS.map((a) => [a.id, a]));

export function attachmentById(id: string): Attachment | undefined {
  return BY_ID.get(id);
}

/** Short HUD label for a fitted modifier. */
export function attachmentTag(id: string): string {
  return BY_ID.get(id)?.tag ?? id.toUpperCase();
}

export const GEAR: GearItem[] = [
  {
    id: 'suit', name: 'A BETTER SUIT', rarity: 'common',
    desc: 'The same tailor. +25 suit, and it mends the tears.',
  },
  {
    id: 'armor', name: 'BALLISTIC LINING', rarity: 'common',
    desc: 'Panels sewn into the jacket. Longer grace after a hit.',
  },
  {
    id: 'boots', name: 'FLAT SOLES', rarity: 'common',
    desc: 'For the table. +12% move speed.',
  },
  {
    id: 'espresso', name: 'DOUBLE ESPRESSO', rarity: 'common',
    desc: 'Legs like springs. Knee-slide cooldown −35%.',
  },
  {
    id: 'watch', name: 'HIS WATCH', rarity: 'rare',
    desc: 'Time is the only thing he has. Focus capacity +60%.',
  },
  {
    id: 'glove', name: 'SHOOTING GLOVE', rarity: 'rare',
    desc: 'Gun kata: a longer combo window and a higher cap.',
  },
  {
    id: 'marker', name: 'THE MARKER', rarity: 'rare',
    desc: 'A favour, called in. One more death, unearned.',
  },
  {
    id: 'thimble', name: 'THE THIMBLE', rarity: 'rare',
    desc: 'A seamstress\'s steel. Parries count double in the kata.',
  },
  {
    id: 'daisy', name: 'DAISY', rarity: 'rare',
    desc: 'A corgi. She barks. They turn around.',
  },
];

const GEAR_BY_ID = new Map(GEAR.map((g) => [g.id, g]));

export function gearById(id: string): GearItem | undefined {
  return GEAR_BY_ID.get(id);
}

export interface WeaponStats {
  mag: number;
  reloadTime: number;
  dmg: number;
  spread: number;
  rpm: number;
  knock: number;
  recoil: number;
  shake: number;
  speed: number;
  life: number;
  pierce: number;
  /** How far the noise carries. Below 1 and enemies take longer to react. */
  noise: number;
  pellets: number;
  auto: boolean;
  sound: string;
}

/** The gun as it is right now: its def, plus whatever has been fitted to it. */
export function weaponStats(ws: WeaponState): WeaponStats {
  const d = ws.def;
  let mag = 1;
  let reload = 1;
  let dmg = 1;
  let spread = 1;
  let rpm = 1;
  let knock = 1;
  let recoil = 1;
  let shake = 1;
  let speed = 1;
  let noise = 1;
  let pierceAdd = 0;

  for (const id of ws.mods) {
    const a = BY_ID.get(id);
    if (!a) continue;
    mag *= a.mag ?? 1;
    reload *= a.reload ?? 1;
    dmg *= a.dmg ?? 1;
    spread *= a.spread ?? 1;
    rpm *= a.rpm ?? 1;
    knock *= a.knock ?? 1;
    recoil *= a.recoil ?? 1;
    shake *= a.shake ?? 1;
    speed *= a.speed ?? 1;
    noise *= a.noise ?? 1;
    pierceAdd += a.pierce ?? 0;
  }

  return {
    mag: Math.max(1, Math.round(d.mag * mag)),
    reloadTime: d.reloadTime * reload,
    dmg: d.dmg * dmg,
    spread: d.spread * spread,
    rpm: d.rpm * rpm,
    knock: d.knock * knock,
    recoil: d.recoil * recoil,
    shake: d.shake * shake,
    speed: d.speed * speed,
    life: d.life,
    pierce: d.pierce + pierceAdd,
    noise,
    pellets: d.pellets,
    auto: d.auto,
    sound: d.sound,
  };
}

// ---------------------------------------------------------------------------
// what to find, and where
// ---------------------------------------------------------------------------

const GUN_BY_WEAPON: Record<string, string[]> = {
  pistol: ['tica'],
  shotgun: ['coach'],
  rifle: ['rpg9'],
  none: [],
};

const HEAVY: EnemyKind[] = ['brute', 'shield', 'sniper', 'boss'];

/** The gun a man was carrying, and whatever was fitted to it. */
export function dropGunFor(
  kind: EnemyKind, roomIndex: number, rand: () => number,
): { id: string; mods: string[] } | null {
  const def = ENEMIES[kind];
  const pool = GUN_BY_WEAPON[def.weapon] ?? [];
  if (!pool.length) return null;
  const id = pool[Math.floor(rand() * pool.length)] ?? pool[0];
  const count = kind === 'boss' ? 2 : HEAVY.includes(kind) ? 1 : rand() < 0.4 ? 1 : 0;
  return { id, mods: pickMods(count, roomIndex, rand) };
}

/** A loose parts box: one modifier, weighted toward what a room this deep holds. */
export function pickMods(count: number, roomIndex: number, rand: () => number): string[] {
  const out: string[] = [];
  const deep = roomIndex >= 5;
  for (let i = 0; i < count; i++) {
    // Rare parts show up more often the deeper you get.
    const rareChance = Math.min(0.55, 0.1 + roomIndex * 0.05 + (deep ? 0.15 : 0));
    const pool = ATTACHMENTS.filter((a) => (a.rarity === 'rare') === (rand() < rareChance));
    const usable = pool.length ? pool : ATTACHMENTS;
    const pick = usable[Math.floor(rand() * usable.length)] ?? ATTACHMENTS[0];
    if (!out.includes(pick.id)) out.push(pick.id);
  }
  return out;
}

const TIER: Record<string, number> = {
  pipergun: 1, superShorty: 1,
  tica: 2, coach: 2, rpg9: 3, maxium: 3, ksg: 3, tac44: 2, danWetworks: 3,
};

/** A gun worth finding in this room, given what the player already carries. */
export function randomGun(roomIndex: number, carried: string[], rand: () => number): string {
  const tier = roomIndex >= 8 ? 3 : roomIndex >= 3 ? 2 : 1;
  const all = Object.keys(TIER);
  const inBand = all.filter((id) => {
    const t = TIER[id];
    return t <= tier && t >= tier - 1 && !carried.includes(id);
  });
  const pool = inBand.length ? inBand : all.filter((id) => !carried.includes(id));
  return pool.length ? pool[Math.floor(rand() * pool.length)] : 'rpg9';
}

export function gearFor(roomIndex: number, rand: () => number, owned: string[]): string | null {
  const rareChance = Math.min(0.5, 0.12 + roomIndex * 0.04);
  const pool = GEAR.filter((g) => {
    if (g.id === 'daisy' && owned.includes('daisy')) return false;
    return (g.rarity === 'rare') === (rand() < rareChance);
  });
  const usable = pool.length ? pool : GEAR;
  const pick = usable[Math.floor(rand() * usable.length)];
  return pick ? pick.id : null;
}

export const MOD_SLOTS: AttachmentSlot[] = ['mag', 'muzzle', 'optic', 'grip', 'ammo', 'holster'];