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

export type WeaponStyle =
  | 'auto_bubble'
  | 'cork_sniper'
  | 'flame_shotgun'
  | 'splash_cannon'
  | 'mist_smg'
  | 'scroll_pistol';

export interface CharacterAbilityConfig {
  id: 'shake_up' | 'uncork' | 'spicy_trail' | 'pasteurize' | 'cloud' | 'radar_note';
  name: string;
  description: string;
  cooldownSeconds: number;
}

export interface CharacterConfig {
  id: CharacterId;
  name: string;
  role: string;
  weaponName: string;
  weaponStyle: WeaponStyle;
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
  /** Pellet count per trigger pull (1 for standard, >1 for shotgun spray). */
  pelletCount: number;
  /** Cone spread in radians. */
  spreadRadians: number;
  /** Optional area splash radius in meters (Milk Splash Cannon). */
  splashRadius?: number;
  /** Optional right-click zoom FOV in radians (Wine Cork Sniper). */
  zoomFov?: number;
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

export const CHARACTER_ORDER: CharacterId[] = [
  'soda',
  'wine',
  'hot_sauce',
  'milk',
  'perfume',
  'message',
];

export const CHARACTERS: Record<CharacterId, CharacterConfig> = {
  soda: {
    id: 'soda',
    name: 'Soda Bottle',
    role: 'Assault',
    weaponName: 'Fizzy Bubble Rifle',
    weaponStyle: 'auto_bubble',
    crackLimit: 3,
    moveSpeed: 7.5,
    sprintMultiplier: 1.4,
    damagePerHit: 1,
    isHeavyWeapon: false,
    fireRate: 7.5,
    magazineSize: 28,
    reloadTime: 1.6,
    range: 45,
    pelletCount: 1,
    spreadRadians: 0.015,
    glassColor: '#2ec4b6',
    liquidColor: '#ff6b35',
    silhouetteScale: 1.0,
    modelPath: 'assets/models/characters/soda_bottle.glb',
    ability: {
      id: 'shake_up',
      name: 'Shake Up',
      description: 'Carbonation burst that rockets your bottle high into the air.',
      cooldownSeconds: 8,
    },
  },
  wine: {
    id: 'wine',
    name: 'Wine Bottle',
    role: 'Sniper',
    weaponName: 'Cork Sniper',
    weaponStyle: 'cork_sniper',
    crackLimit: 2,
    moveSpeed: 6.4,
    sprintMultiplier: 1.35,
    damagePerHit: 2,
    isHeavyWeapon: true,
    fireRate: 0.85,
    magazineSize: 5,
    reloadTime: 2.2,
    range: 95,
    pelletCount: 1,
    spreadRadians: 0.002,
    zoomFov: 0.52,
    glassColor: '#2d6a4f',
    liquidColor: '#8b1e3f',
    silhouetteScale: 0.96,
    modelPath: 'assets/models/characters/wine_bottle.glb',
    ability: {
      id: 'uncork',
      name: 'Uncork',
      description: 'Charged cork rail shot that pierces straight through walls and cover.',
      cooldownSeconds: 12,
    },
  },
  hot_sauce: {
    id: 'hot_sauce',
    name: 'Hot Sauce Bottle',
    role: 'Close Quarters',
    weaponName: 'Flame Spray',
    weaponStyle: 'flame_shotgun',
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
    pelletCount: 6,
    spreadRadians: 0.085,
    glassColor: '#ff4d4d',
    liquidColor: '#e61919',
    silhouetteScale: 1.0,
    modelPath: 'assets/models/characters/hot_sauce_bottle.glb',
    ability: {
      id: 'spicy_trail',
      name: 'Spicy Trail',
      description: 'Splashes a burning hot-sauce puddle that adds 1 crack to enemies in it.',
      cooldownSeconds: 11,
    },
  },
  milk: {
    id: 'milk',
    name: 'Milk Bottle',
    role: 'Tank',
    weaponName: 'Heavy Splash Cannon',
    weaponStyle: 'splash_cannon',
    crackLimit: 4,
    moveSpeed: 6.1,
    sprintMultiplier: 1.3,
    damagePerHit: 2,
    isHeavyWeapon: true,
    fireRate: 1.1,
    magazineSize: 4,
    reloadTime: 2.4,
    range: 34,
    pelletCount: 1,
    spreadRadians: 0.012,
    splashRadius: 3.4,
    glassColor: '#dbeeff',
    liquidColor: '#ffffff',
    silhouetteScale: 1.12,
    modelPath: 'assets/models/characters/milk_bottle.glb',
    ability: {
      id: 'pasteurize',
      name: 'Pasteurize',
      description: 'Protective dairy shield that blocks the next 2 incoming hits.',
      cooldownSeconds: 14,
    },
  },
  perfume: {
    id: 'perfume',
    name: 'Perfume Bottle',
    role: 'Skirmisher',
    weaponName: 'Mist SMG',
    weaponStyle: 'mist_smg',
    crackLimit: 2,
    moveSpeed: 9.2,
    sprintMultiplier: 1.42,
    damagePerHit: 1,
    isHeavyWeapon: false,
    fireRate: 11.5,
    magazineSize: 32,
    reloadTime: 1.3,
    range: 24,
    pelletCount: 1,
    spreadRadians: 0.036,
    glassColor: '#f72585',
    liquidColor: '#ff70b8',
    silhouetteScale: 0.88,
    modelPath: 'assets/models/characters/perfume_bottle.glb',
    ability: {
      id: 'cloud',
      name: 'Cloud',
      description: 'Deploys a sparkling pink mist smoke screen that blinds enemies.',
      cooldownSeconds: 10,
    },
  },
  message: {
    id: 'message',
    name: 'Message in a Bottle',
    role: 'Scout / Support',
    weaponName: 'Message Launcher',
    weaponStyle: 'scroll_pistol',
    crackLimit: 3,
    moveSpeed: 8.4,
    sprintMultiplier: 1.4,
    damagePerHit: 1,
    isHeavyWeapon: false,
    fireRate: 4.5,
    magazineSize: 12,
    reloadTime: 1.4,
    range: 55,
    pelletCount: 1,
    spreadRadians: 0.008,
    glassColor: '#4cc9f0',
    liquidColor: '#f4d35e',
    silhouetteScale: 0.98,
    modelPath: 'assets/models/characters/message_bottle.glb',
    ability: {
      id: 'radar_note',
      name: 'Radar Note',
      description: 'Sonar note that reveals all enemy bottles through walls for 4 seconds.',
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
