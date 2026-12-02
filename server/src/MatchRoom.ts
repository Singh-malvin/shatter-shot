/**
 * Server-Authoritative Multiplayer Match Room for Shatter Shot.
 *
 * Responsibilities:
 *  - Manages player joins, team balancing (Glass vs Plastic in TDM), character swaps
 *  - Performs server-authoritative ray-vs-bottle (body cylinder + cap sphere) hit detection
 *  - Enforces fire-rate limits, crack limits, Cap Shot bonuses, Milk splash & Pasteurize shields
 *  - Runs a 20 Hz simulation tick for 5s/2s crack healing, 3s crate respawns & state sync
 */

import type { Server } from 'socket.io';
import {
  CharacterId,
  GameModeId,
  SERVER_CHARACTERS,
  SERVER_DAMAGE_RULES,
  SpawnPointData,
  TeamId,
  VILLAGE_SPAWNS,
} from './characters.js';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PlayerState {
  id: string;
  name: string;
  characterId: CharacterId;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  cracks: number;
  alive: boolean;
  shieldCharges: number;
  shieldExpiresAt: number;
  lastHitAt: number;
  lastHealAt: number;
  respawnAt: number;
  lastFireAt: number;
  shatters: number;
  deaths: number;
  capShots: number;
}

export interface FirePayload {
  origin: Vec3;
  direction: Vec3;
  maxDistance?: number;
  isUncork?: boolean;
}

export class MatchRoom {
  public readonly roomId: string;
  public readonly mode: GameModeId;
  private readonly io: Server;
  private readonly players = new Map<string, PlayerState>();

  private glassScore = 0;
  private plasticScore = 0;
  private startedAt = Date.now();
  private finished = false;
  private winnerHeadline = '';
  private winnerSubtitle = '';
  private tickInterval: NodeJS.Timeout | null = null;

  constructor(io: Server, roomId: string, mode: GameModeId) {
    this.io = io;
    this.roomId = roomId;
    this.mode = mode;
    this.tickInterval = setInterval(() => this.tick(), 50); // 20 Hz authoritative loop
  }

  public getPlayerCount(): number {
    return this.players.size;
  }

  public addPlayer(socketId: string, rawName: string, characterId: CharacterId): PlayerState {
    const safeChar: CharacterId = SERVER_CHARACTERS[characterId] ? characterId : 'soda';
    const name = (rawName || `Bottle-${socketId.slice(0, 4)}`).trim().slice(0, 18);
    const team = this.assignTeam();
    const spawn = this.pickSpawn(team);

    const player: PlayerState = {
      id: socketId,
      name,
      characterId: safeChar,
      team,
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: spawn.yaw,
      cracks: 0,
      alive: true,
      shieldCharges: 0,
      shieldExpiresAt: 0,
      lastHitAt: 0,
      lastHealAt: 0,
      respawnAt: 0,
      lastFireAt: 0,
      shatters: 0,
      deaths: 0,
      capShots: 0,
    };

    this.players.set(socketId, player);
    this.broadcastSnapshot();
    return player;
  }

  public removePlayer(socketId: string): void {
    this.players.delete(socketId);
    this.broadcastSnapshot();
  }

  public updatePose(socketId: string, pos: Vec3, yaw: number): void {
    const p = this.players.get(socketId);
    if (!p || !p.alive) return;
    // Basic sanity clamp to playable village bounds
    p.x = Math.max(-125, Math.min(125, Number(pos.x) || 0));
    p.y = Math.max(-10, Math.min(45, Number(pos.y) || 0));
    p.z = Math.max(-145, Math.min(145, Number(pos.z) || 0));
    p.yaw = Number(yaw) || 0;
  }

  public setCharacter(socketId: string, characterId: CharacterId): void {
    const p = this.players.get(socketId);
    if (!p || !SERVER_CHARACTERS[characterId]) return;
    p.characterId = characterId;
    p.cracks = 0;
    p.shieldCharges = 0;
    this.broadcastSnapshot();
  }

  public triggerAbility(socketId: string, abilityId: string): void {
    const p = this.players.get(socketId);
    if (!p || !p.alive) return;
    if (abilityId === 'pasteurize' && p.characterId === 'milk') {
      p.shieldCharges = 2;
      p.shieldExpiresAt = Date.now() + 10_000;
    }
    this.io.to(this.roomId).emit('player:ability', {
      playerId: socketId,
      abilityId,
      pos: { x: p.x, y: p.y, z: p.z },
    });
  }

  /**
   * Server-Authoritative Hit Detection:
   * Validates fire-rate cooldown, checks exact ray intersection against every hostile
   * player's cap sphere and body cylinder, applies crack rules & splash, and broadcasts results.
   */
  public handleFire(socketId: string, payload: FirePayload): void {
    if (this.finished) return;
    const shooter = this.players.get(socketId);
    if (!shooter || !shooter.alive) return;

    const stats = SERVER_CHARACTERS[shooter.characterId];
    const now = Date.now();
    const minIntervalMs = (1000 / stats.fireRate) * 0.78; // small jitter tolerance
    if (!payload.isUncork && now - shooter.lastFireAt < minIntervalMs) {
      return;
    }
    shooter.lastFireAt = now;

    const dir = normalize(payload.direction);
    if (!dir) return;

    const maxRange = payload.isUncork ? 100 : Math.min(stats.range, payload.maxDistance ?? stats.range);
    const origin = payload.origin;

    // Broadcast visual bubble tracer to other clients
    const endPoint: Vec3 = {
      x: origin.x + dir.x * maxRange,
      y: origin.y + dir.y * maxRange,
      z: origin.z + dir.z * maxRange,
    };

    interface RayMatch {
      victim: PlayerState;
      dist: number;
      isCapShot: boolean;
      hitPoint: Vec3;
    }

    const matches: RayMatch[] = [];

    for (const candidate of this.players.values()) {
      if (candidate.id === shooter.id || !candidate.alive) continue;
      if (!this.isHostile(shooter.team, candidate.team)) continue;

      const cStats = SERVER_CHARACTERS[candidate.characterId];
      const s = cStats.silhouetteScale;

      // 1. Check Cap Shot sphere first (y = base + 1.56 * s, radius = 0.34 * s)
      const capCenter: Vec3 = { x: candidate.x, y: candidate.y + 1.56 * s, z: candidate.z };
      const capDist = intersectRaySphere(origin, dir, capCenter, 0.36 * s, maxRange);

      // 2. Check Body cylinder (y = base .. base + 1.32 * s, radius = 0.50 * s)
      const bodyDist = intersectRayCylinder(
        origin,
        dir,
        { x: candidate.x, y: candidate.y, z: candidate.z },
        0.52 * s,
        1.32 * s,
        maxRange
      );

      if (capDist !== null && (bodyDist === null || capDist <= bodyDist + 0.15)) {
        matches.push({
          victim: candidate,
          dist: capDist,
          isCapShot: true,
          hitPoint: { x: origin.x + dir.x * capDist, y: origin.y + dir.y * capDist, z: origin.z + dir.z * capDist },
        });
      } else if (bodyDist !== null) {
        matches.push({
          victim: candidate,
          dist: bodyDist,
          isCapShot: false,
          hitPoint: { x: origin.x + dir.x * bodyDist, y: origin.y + dir.y * bodyDist, z: origin.z + dir.z * bodyDist },
        });
      }
    }

    matches.sort((a, b) => a.dist - b.dist);
    const chosenHits = payload.isUncork ? matches : matches.slice(0, 1);

    const tracerEnd = chosenHits[0]?.hitPoint ?? endPoint;
    this.io.to(this.roomId).emit('combat:tracer', {
      shooterId: shooter.id,
      start: origin,
      end: tracerEnd,
      color: stats.liquidColor,
      isUncork: Boolean(payload.isUncork),
    });

    const damagedIds = new Set<string>();
    for (const m of chosenHits) {
      let baseCracks = payload.isUncork ? 2 : stats.damagePerHit;
      if (stats.heavyCloseRangeMeters !== undefined && m.dist > stats.heavyCloseRangeMeters) {
        baseCracks = 1;
      }
      this.applyAuthoritativeDamage(shooter, m.victim, baseCracks, m.isCapShot, dir);
      damagedIds.add(m.victim.id);
    }

    // Milk Bottle Heavy Splash Cannon area splash (1 crack within splashRadius)
    if (stats.splashRadius && !payload.isUncork) {
      for (const candidate of this.players.values()) {
        if (candidate.id === shooter.id || !candidate.alive || damagedIds.has(candidate.id)) continue;
        if (!this.isHostile(shooter.team, candidate.team)) continue;
        const d = Math.hypot(
          candidate.x - tracerEnd.x,
          candidate.y + 0.85 - tracerEnd.y,
          candidate.z - tracerEnd.z
        );
        if (d <= stats.splashRadius) {
          this.applyAuthoritativeDamage(shooter, candidate, 1, false, dir);
        }
      }
    }
  }

  private applyAuthoritativeDamage(
    attacker: PlayerState,
    victim: PlayerState,
    baseCracks: number,
    isCapShot: boolean,
    shotDir: Vec3
  ): void {
    if (!victim.alive) return;
    const now = Date.now();

    // Check Milk Bottle Pasteurize shield
    if (victim.shieldCharges > 0 && now < victim.shieldExpiresAt) {
      victim.shieldCharges--;
      this.io.to(this.roomId).emit('combat:shield_block', {
        victimId: victim.id,
        remainingCharges: victim.shieldCharges,
      });
      return;
    }

    const vStats = SERVER_CHARACTERS[victim.characterId];
    const appliedCracks = baseCracks + (isCapShot ? SERVER_DAMAGE_RULES.capShotBonusCracks : 0);
    victim.cracks = Math.min(vStats.crackLimit, victim.cracks + appliedCracks);
    victim.lastHitAt = now;
    victim.lastHealAt = now;

    const shattered = victim.cracks >= vStats.crackLimit;

    this.io.to(this.roomId).emit('combat:hit', {
      attackerId: attacker.id,
      attackerName: attacker.name,
      victimId: victim.id,
      victimName: victim.name,
      appliedCracks,
      totalCracks: victim.cracks,
      crackLimit: vStats.crackLimit,
      isCapShot,
      shattered,
    });

    if (shattered) {
      victim.alive = false;
      victim.deaths++;
      victim.respawnAt = now + SERVER_DAMAGE_RULES.respawnDelayMs;
      attacker.shatters++;
      if (isCapShot) attacker.capShots++;

      if (this.mode === 'tdm') {
        if (attacker.team === 'glass') this.glassScore++;
        else if (attacker.team === 'plastic') this.plasticScore++;
      }

      this.io.to(this.roomId).emit('combat:shatter', {
        attackerId: attacker.id,
        attackerName: attacker.name,
        victimId: victim.id,
        victimName: victim.name,
        isCapShot,
        pos: { x: victim.x, y: victim.y, z: victim.z },
        liquidColor: vStats.liquidColor,
        shotDir,
      });

      this.checkVictory(attacker, isCapShot);
      this.broadcastSnapshot();
    }
  }

  private checkVictory(lastAttacker: PlayerState, isCapShot: boolean): void {
    const limit = SERVER_DAMAGE_RULES.scoreLimit;
    if (this.mode === 'tdm') {
      if (this.glassScore >= limit || this.plasticScore >= limit) {
        this.finished = true;
        const winTeam = this.glassScore >= limit ? 'TEAM GLASS' : 'TEAM PLASTIC';
        this.winnerHeadline = `${winTeam} WINS!`;
        this.winnerSubtitle = `Glass ${this.glassScore} — ${this.plasticScore} Plastic · Final shatter by ${lastAttacker.name}`;
      }
    } else if (lastAttacker.shatters >= limit) {
      this.finished = true;
      this.winnerHeadline = `${lastAttacker.name.toUpperCase()} WINS!`;
      this.winnerSubtitle = `Reached ${lastAttacker.shatters} shatters${isCapShot ? ' with a Cap Shot!' : '!'}`;
    }

    if (this.finished) {
      this.io.to(this.roomId).emit('match:over', {
        winnerHeadline: this.winnerHeadline,
        winnerSubtitle: this.winnerSubtitle,
      });
      // Auto-reset match after 8 seconds for continuous multiplayer lobbies
      setTimeout(() => this.resetMatch(), 8000);
    }
  }

  private resetMatch(): void {
    this.finished = false;
    this.glassScore = 0;
    this.plasticScore = 0;
    this.startedAt = Date.now();
    this.winnerHeadline = '';
    this.winnerSubtitle = '';
    for (const p of this.players.values()) {
      const sp = this.pickSpawn(p.team);
      p.x = sp.x;
      p.y = sp.y;
      p.z = sp.z;
      p.yaw = sp.yaw;
      p.cracks = 0;
      p.alive = true;
      p.shatters = 0;
      p.deaths = 0;
      p.capShots = 0;
      p.shieldCharges = 0;
      this.io.to(p.id).emit('player:respawn', sp);
    }
    this.broadcastSnapshot();
  }

  /** 20 Hz server simulation loop for crack healing, crate respawns & snapshot sync. */
  private tick(): void {
    if (this.players.size === 0) return;
    const now = Date.now();

    for (const p of this.players.values()) {
      if (!p.alive && now >= p.respawnAt && !this.finished) {
        const sp = this.pickSpawn(p.team);
        p.alive = true;
        p.cracks = 0;
        p.x = sp.x;
        p.y = sp.y;
        p.z = sp.z;
        p.yaw = sp.yaw;
        p.shieldCharges = 0;
        this.io.to(p.id).emit('player:respawn', sp);
      } else if (p.alive && p.cracks > 0) {
        if (
          now - p.lastHitAt >= SERVER_DAMAGE_RULES.healDelayMs &&
          now - p.lastHealAt >= SERVER_DAMAGE_RULES.healIntervalMs
        ) {
          p.cracks = Math.max(0, p.cracks - 1);
          p.lastHealAt = now;
        }
      }
      if (p.shieldCharges > 0 && now >= p.shieldExpiresAt) {
        p.shieldCharges = 0;
      }
    }

    this.broadcastSnapshot();
  }

  private broadcastSnapshot(): void {
    const playersList = Array.from(this.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      characterId: p.characterId,
      team: p.team,
      x: Number(p.x.toFixed(2)),
      y: Number(p.y.toFixed(2)),
      z: Number(p.z.toFixed(2)),
      yaw: Number(p.yaw.toFixed(3)),
      cracks: p.cracks,
      alive: p.alive,
      shieldCharges: p.shieldCharges,
      shatters: p.shatters,
      deaths: p.deaths,
      capShots: p.capShots,
    }));

    this.io.to(this.roomId).emit('world:snapshot', {
      roomId: this.roomId,
      mode: this.mode,
      elapsedSeconds: (Date.now() - this.startedAt) / 1000,
      glassScore: this.glassScore,
      plasticScore: this.plasticScore,
      finished: this.finished,
      winnerHeadline: this.winnerHeadline,
      winnerSubtitle: this.winnerSubtitle,
      players: playersList,
    });
  }

  private isHostile(a: TeamId, b: TeamId): boolean {
    if (this.mode === 'ffa') return true;
    return a !== b;
  }

  private assignTeam(): TeamId {
    if (this.mode === 'ffa') return 'none';
    let glass = 0;
    let plastic = 0;
    for (const p of this.players.values()) {
      if (p.team === 'glass') glass++;
      else if (p.team === 'plastic') plastic++;
    }
    return glass <= plastic ? 'glass' : 'plastic';
  }

  private pickSpawn(team: TeamId): SpawnPointData {
    let pool = VILLAGE_SPAWNS;
    if (team === 'glass') pool = VILLAGE_SPAWNS.filter((s) => s.name.includes('SOUTH'));
    else if (team === 'plastic') pool = VILLAGE_SPAWNS.filter((s) => s.name.includes('NORTH'));
    return pool[Math.floor(Math.random() * pool.length)] ?? VILLAGE_SPAWNS[0];
  }

  public dispose(): void {
    if (this.tickInterval) clearInterval(this.tickInterval);
  }
}

// ---------------------------------------------------------------------------
// Fast 3D Ray-Sphere & Ray-Cylinder math for server-authoritative hit validation
// ---------------------------------------------------------------------------
function normalize(v: Vec3): Vec3 | null {
  const len = Math.hypot(v.x, v.y, v.z);
  if (!Number.isFinite(len) || len < 1e-6) return null;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function intersectRaySphere(origin: Vec3, dir: Vec3, center: Vec3, radius: number, maxDist: number): number | null {
  const ocx = origin.x - center.x;
  const ocy = origin.y - center.y;
  const ocz = origin.z - center.z;
  const b = ocx * dir.x + ocy * dir.y + ocz * dir.z;
  const c = ocx * ocx + ocy * ocy + ocz * ocz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t >= 0 && t <= maxDist) return t;
  const t2 = -b + Math.sqrt(disc);
  if (t2 >= 0 && t2 <= maxDist) return t2;
  return null;
}

function intersectRayCylinder(
  origin: Vec3,
  dir: Vec3,
  base: Vec3,
  radius: number,
  height: number,
  maxDist: number
): number | null {
  const ox = origin.x - base.x;
  const oz = origin.z - base.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  if (a < 1e-6) return null;
  const b = 2 * (ox * dir.x + oz * dir.z);
  const c = ox * ox + oz * oz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  for (const t of [(-b - sqrtD) / (2 * a), (-b + sqrtD) / (2 * a)]) {
    if (t >= 0 && t <= maxDist) {
      const hitY = origin.y + dir.y * t;
      if (hitY >= base.y && hitY <= base.y + height) {
        return t;
      }
    }
  }
  return null;
}
