/**
 * Shared authoritative character & damage stats mirrored on the server
 * so clients cannot spoof crack limits, heavy damage, or fire rates.
 */

export type CharacterId = 'soda' | 'wine' | 'hot_sauce' | 'milk' | 'perfume' | 'message';
export type TeamId = 'glass' | 'plastic' | 'none';
export type GameModeId = 'ffa' | 'tdm';

export interface ServerCharacterStats {
  id: CharacterId;
  crackLimit: number;
  damagePerHit: number;
  heavyCloseRangeMeters?: number;
  fireRate: number;
  range: number;
  splashRadius?: number;
  silhouetteScale: number;
  liquidColor: string;
}

export const SERVER_CHARACTERS: Record<CharacterId, ServerCharacterStats> = {
  soda: {
    id: 'soda',
    crackLimit: 3,
    damagePerHit: 1,
    fireRate: 7.5,
    range: 45,
    silhouetteScale: 1.0,
    liquidColor: '#ff6b35',
  },
  wine: {
    id: 'wine',
    crackLimit: 2,
    damagePerHit: 2,
    fireRate: 0.85,
    range: 95,
    silhouetteScale: 0.96,
    liquidColor: '#8b1e3f',
  },
  hot_sauce: {
    id: 'hot_sauce',
    crackLimit: 3,
    damagePerHit: 2,
    heavyCloseRangeMeters: 9,
    fireRate: 1.6,
    range: 16,
    silhouetteScale: 1.0,
    liquidColor: '#e61919',
  },
  milk: {
    id: 'milk',
    crackLimit: 4,
    damagePerHit: 2,
    fireRate: 1.1,
    range: 34,
    splashRadius: 3.4,
    silhouetteScale: 1.12,
    liquidColor: '#ffffff',
  },
  perfume: {
    id: 'perfume',
    crackLimit: 2,
    damagePerHit: 1,
    fireRate: 11.5,
    range: 24,
    silhouetteScale: 0.88,
    liquidColor: '#ff70b8',
  },
  message: {
    id: 'message',
    crackLimit: 3,
    damagePerHit: 1,
    fireRate: 4.5,
    range: 55,
    silhouetteScale: 0.98,
    liquidColor: '#f4d35e',
  },
};

export const SERVER_DAMAGE_RULES = {
  capShotBonusCracks: 1,
  healDelayMs: 5000,
  healIntervalMs: 2000,
  respawnDelayMs: 3000,
  scoreLimit: 25,
} as const;

export interface SpawnPointData {
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Village Square v2 spawn coordinates matching village_square.glb. */
export const VILLAGE_SPAWNS: SpawnPointData[] = [
  { name: 'SPAWN_CRATE_SOUTH_01', x: 0, y: 2.4, z: 120, yaw: Math.PI },
  { name: 'SPAWN_CRATE_SOUTH_02', x: 14, y: 2.4, z: 118, yaw: Math.PI },
  { name: 'SPAWN_CRATE_SOUTH_03', x: -14, y: 2.4, z: 118, yaw: Math.PI },
  { name: 'SPAWN_CRATE_NORTH_01', x: 0, y: 3.0, z: -120, yaw: 0 },
  { name: 'SPAWN_CRATE_NORTH_02', x: 14, y: 3.0, z: -118, yaw: 0 },
  { name: 'SPAWN_CRATE_NORTH_03', x: -14, y: 3.0, z: -118, yaw: 0 },
  { name: 'SPAWN_CRATE_WEST_FLANK', x: 86, y: 2.2, z: 6, yaw: -Math.PI * 0.5 },
  { name: 'SPAWN_CRATE_EAST_FLANK', x: -94, y: 1.5, z: 0, yaw: Math.PI * 0.5 },
];
