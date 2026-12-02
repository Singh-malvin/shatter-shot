/**
 * Central character balance configuration for Shatter Shot.
 *
 * All six bottle characters are defined here so crack limits, speeds, weapons,
 * and ability cooldowns can be tuned from a single file.
 */

export type CharacterId =
  | 'soda'
  | 'wine'
  | 'hot_sauce'
  | 'milk'
  | 'perfume'
  | 'message';

export interface CharacterAbilityConfig {
  id: string;
  name: string;
  description: string;
  cooldownSeconds: number;
}

export interface CharacterConfig {
  id: CharacterId;
  name: string;
  role: string;
  /** Number of cracks before this bottle shatters (1-4). */
  crackLimit: number;
  /** Base walk speed in meters/second. */
  moveSpeed: number;
  /** Multiplier applied while holding Shift to sprint. */
  sprintMultiplier: number;
  /** Base cracks dealt on a normal body hit (2 for heavy weapons, 1 otherwise). */
  damagePerHit: number;
  /** True if this weapon counts as a heavy weapon (2 cracks per hit). */
  isHeavyWeapon: boolean;
  /** True if heavy-weapon 2-crack damage only applies at close range (Hot Sauce). */
  heavyCloseRangeMeters?: number;
  /** Shots fired per second. */
  fireRate: number;
  /** Rounds per magazine before reload. */
  magazineSize: number;
  /** Reload duration in seconds. */
  reloadTime: number;
  /** Effective range in meters. */
  range: number;
  /** Primary glass tint hex color. */
  glassColor: string;
  /** Inner liquid / splash decal hex color. */
  liquidColor: string;
  /** Relative silhouette scale multiplier (bigger/chunkier for higher crack limits). */
  silhouetteScale: number;
  /** Path to the character GLB relative to public/. */
  modelPath: string;
  ability: CharacterAbilityConfig;
}

export const CHARACTERS: Record<CharacterId, CharacterConfig> = {
  soda: {
    id: 'soda',
    name: 'Soda Bottle',
    role: 'Assault',
    crackLimit: 3,
    moveSpeed: 7.5,
    sprintMultiplier: 1.4,
    damagePerHit: 1,
    isHeavyWeapon: false,
    fireRate: 7.5,
    magazineSize: 28,
    reloadTime: 1.6,
    range: 45,
    glassColor: '#2ec4b6',
    liquidColor: '#ff6b35',
    silhouetteScale: 1.0,
    modelPath: 'assets/models/characters/soda_bottle.glb',
    ability: {
      id: 'shake_up',
      name: 'Shake Up',
      description: 'Carbonation burst that rockets the bottle upward.',
      cooldownSeconds: 8,
    },
  },
  wine: {
    id: 'wine',
    name: 'Wine Bottle',
    role: 'Sniper',
    crackLimit: 2,
    moveSpeed: 6.4,
    sprintMultiplier: 1.35,
    damagePerHit: 2,
    isHeavyWeapon: true,
    fireRate: 0.85,
    magazineSize: 5,
    reloadTime: 2.2,
    range: 95,
    glassColor: '#2d6a4f',
    liquidColor: '#7b1e3b',
    silhouetteScale: 0.92,
    modelPath: 'assets/models/characters/wine_bottle.glb',
    ability: {
      id: 'uncork',
      name: 'Uncork',
      description: 'Charged cork shot that pierces through cover.',
      cooldownSeconds: 12,
    },
  },
  hot_sauce: {
    id: 'hot_sauce',
    name: 'Hot Sauce Bottle',
    role: 'Close Quarters',
    crackLimit: 3,
    moveSpeed: 7.6,
    sprintMultiplier: 1.4,
    damagePerHit: 2,
    isHeavyWeapon: true,
    heavyCloseRangeMeters: 9,
    fireRate: 1.6,
    magazineSize: 6,
    reloadTime: 1.9,
    range: 16,
    glassColor: '#ff4d4d',
    liquidColor: '#d90429',
    silhouetteScale: 1.0,
    modelPath: 'assets/models/characters/hot_sauce_bottle.glb',
    ability: {
      id: 'spicy_trail',
      name: 'Spicy Trail',
      description: 'Leaves a burning puddle that adds 1 crack to enemies standing in it.',
      cooldownSeconds: 11,
    },
  },
  milk: {
    id: 'milk',
    name: 'Milk Bottle',
    role: 'Tank',
    crackLimit: 4,
    moveSpeed: 6.1,
    sprintMultiplier: 1.3,
    damagePerHit: 2,
    isHeavyWeapon: true,
    fireRate: 1.1,
    magazineSize: 4,
    reloadTime: 2.4,
    range: 34,
    glassColor: '#e9f5ff',
    liquidColor: '#ffffff',
    silhouetteScale: 1.22,
    modelPath: 'assets/models/characters/milk_bottle.glb',
    ability: {
      id: 'pasteurize',
      name: 'Pasteurize',
      description: 'Protective glossy shield that blocks the next 2 hits.',
      cooldownSeconds: 14,
    },
  },
  perfume: {
    id: 'perfume',
    name: 'Perfume Bottle',
    role: 'Skirmisher',
    crackLimit: 2,
    moveSpeed: 9.2,
    sprintMultiplier: 1.42,
    damagePerHit: 1,
    isHeavyWeapon: false,
    fireRate: 11.5,
    magazineSize: 32,
    reloadTime: 1.3,
    range: 24,
    glassColor: '#f72585',
    liquidColor: '#ff99c8',
    silhouetteScale: 0.85,
    modelPath: 'assets/models/characters/perfume_bottle.glb',
    ability: {
      id: 'cloud',
      name: 'Cloud',
      description: 'Deploys a sparkling mist smoke screen that blinds enemies.',
      cooldownSeconds: 10,
    },
  },
  message: {
    id: 'message',
    name: 'Message in a Bottle',
    role: 'Scout / Support',
    crackLimit: 3,
    moveSpeed: 8.4,
    sprintMultiplier: 1.4,
    damagePerHit: 1,
    isHeavyWeapon: false,
    fireRate: 4.5,
    magazineSize: 12,
    reloadTime: 1.4,
    range: 55,
    glassColor: '#4cc9f0',
    liquidColor: '#f4d35e',
    silhouetteScale: 0.98,
    modelPath: 'assets/models/characters/message_bottle.glb',
    ability: {
      id: 'radar_note',
      name: 'Radar Note',
      description: 'Reveals enemy bottles through walls for 4 seconds.',
      cooldownSeconds: 13,
    },
  },
};

export const DEFAULT_CHARACTER_ID: CharacterId = 'soda';

/** Global crack damage & healing rules shared across client and server. */
export const DAMAGE_RULES = {
  bodyHitCracks: 1,
  capShotBonusCracks: 1,
  heavyWeaponCracks: 2,
  healDelaySeconds: 5,
  healIntervalSeconds: 2,
  respawnDelaySeconds: 3,
} as const;
