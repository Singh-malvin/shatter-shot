/**
 * Autonomous AI Bot Controller for Village Square v2 (Bot Practice, FFA, & TDM).
 *
 * Uses a connected village street & landmark waypoint graph (Main Cobble Ave,
 * Market Square Fountain, St. Cork's Church Hill, East Riverfront & Arched Stone
 * Bridge, plus flank cross-alleys) so up to 7 AI bottles roam smoothly at 60 FPS,
 * duel both the player and rival bots, strafe at character-preferred ranges,
 * respect Perfume's Cloud smoke & cover occlusion, and retreat to heal cracks!
 */

import { Ray, Scene, Vector3 } from '@babylonjs/core';
import { BottleEntity, HitResult } from '../characters/BottleEntity';
import { TeamId } from '../config/gameModes';
import { SpawnPoint } from '../maps/MapLoader';
import { ShatterSystem } from '../effects/ShatterSystem';

interface WaypointNode {
  x: number;
  z: number;
  neighbors: number[];
}

/**
 * Connected street waypoint graph matching Village Square v2 Babylon world coords
 * (Blender (bx, by) -> Babylon (-bx, -by)). Every node sits cleanly on a walkable
 * cobblestone street, plaza lane, church step, or bridge deck!
 */
const VILLAGE_WAYPOINTS: WaypointNode[] = [
  // 0: South Gate Spawn Plaza
  { x: 0, z: 112, neighbors: [1, 4, 9] },
  // 1: South Cobble Avenue
  { x: 2, z: 62, neighbors: [0, 2, 5, 10] },
  // 2: Market Square South (Fountain S)
  { x: 0, z: 16, neighbors: [1, 3, 6, 11] },
  // 3: Market Square North (Fountain N)
  { x: 0, z: -16, neighbors: [2, 13, 7, 12] },
  // 4: West-South Alley (Blender X=-42, Y=-96)
  { x: 42, z: 96, neighbors: [0, 5] },
  // 5: West Lane South Cross (Blender X=-54, Y=-56)
  { x: 54, z: 56, neighbors: [4, 1, 6] },
  // 6: St. Cork's Church Approach (Blender X=-44, Y=2)
  { x: 44, z: -2, neighbors: [5, 2, 7] },
  // 7: West Lane North Cross (Blender X=-54, Y=56)
  { x: 54, z: -56, neighbors: [6, 3, 8, 13] },
  // 8: West-North Alley (Blender X=-42, Y=96)
  { x: 42, z: -96, neighbors: [7, 14] },
  // 9: East-South Promenade (Blender X=+42, Y=-96)
  { x: -42, z: 96, neighbors: [0, 10] },
  // 10: East Lane South Cross (Blender X=+52, Y=-54)
  { x: -52, z: 54, neighbors: [9, 1, 11] },
  // 11: East Promenade Bridge Approach (Blender X=+50, Y=0)
  { x: -50, z: 0, neighbors: [10, 2, 12, 15] },
  // 12: East Lane North Cross (Blender X=+52, Y=54)
  { x: -52, z: -54, neighbors: [11, 3, 13, 16] },
  // 13: North Cobble Avenue
  { x: -3, z: -62, neighbors: [3, 7, 12, 14] },
  // 14: North Fields Spawn Plaza
  { x: 0, z: -112, neighbors: [13, 8, 16] },
  // 15: Arched Stone Bridge East Bank (Blender X=+92, Y=0)
  { x: -92, z: 0, neighbors: [11, 16] },
  // 16: East-North Promenade (Blender X=+44, Y=96)
  { x: -44, z: -96, neighbors: [12, 14, 15] },
];

interface BotBrain {
  entity: BottleEntity;
  targetNodeIdx: number;
  strafeSign: number;
  strafeTimer: number;
  fireCooldown: number;
  groundY: number;
  groundSampleTick: number;
  pos: Vector3;
}

export interface BotCombatCallbacks {
  isLineObscuredByCloud: (a: Vector3, b: Vector3) => boolean;
  onBotHitPlayer: (cracks: number, isCap: boolean, attackerId: string, attackerName: string) => void;
  onBotShatteredBot: (result: HitResult, attackerName: string) => void;
  getPlayerState: () => { alive: boolean; pos: Vector3; eyePos: Vector3; team: TeamId };
}

export class BotController {
  private readonly scene: Scene;
  private readonly shatterSystem: ShatterSystem;
  private readonly spawns: SpawnPoint[];
  private readonly brains = new Map<string, BotBrain>();

  constructor(scene: Scene, shatterSystem: ShatterSystem, spawns: SpawnPoint[]) {
    this.scene = scene;
    this.shatterSystem = shatterSystem;
    this.spawns = spawns;
  }

  public addBot(entity: BottleEntity): void {
    const startPos = entity.getPosition().clone();
    const nearest = this.findNearestWaypoint(startPos);
    this.brains.set(entity.id, {
      entity,
      targetNodeIdx: nearest,
      strafeSign: Math.random() > 0.5 ? 1 : -1,
      strafeTimer: 1.5 + Math.random() * 2.0,
      fireCooldown: 1.2 + Math.random() * 1.4,
      groundY: startPos.y,
      groundSampleTick: Math.floor(Math.random() * 4),
      pos: startPos,
    });
  }

  public clear(): void {
    this.brains.clear();
  }

  private findNearestWaypoint(pos: Vector3): number {
    let bestIdx = 0;
    let bestDistSq = Infinity;
    for (let i = 0; i < VILLAGE_WAYPOINTS.length; i++) {
      const wp = VILLAGE_WAYPOINTS[i];
      const dSq = (wp.x - pos.x) ** 2 + (wp.z - pos.z) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private sampleGroundY(x: number, z: number, fallbackY: number): number {
    const ray = new Ray(new Vector3(x, fallbackY + 4.5, z), new Vector3(0, -1, 0), 12);
    const hit = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
    if (hit?.hit && hit.pickedPoint) {
      return hit.pickedPoint.y;
    }
    return fallbackY;
  }

  private hasLineOfSight(from: Vector3, to: Vector3, callbacks: BotCombatCallbacks): boolean {
    if (callbacks.isLineObscuredByCloud(from, to)) return false;
    const diff = to.subtract(from);
    const dist = diff.length();
    if (dist < 0.6) return true;
    const ray = new Ray(from, diff.scale(1 / dist), dist - 0.65);
    const blocked = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
    return !blocked?.hit;
  }

  private pickSpawnForTeam(team: TeamId): SpawnPoint {
    if (team === 'glass') {
      const south = this.spawns.filter((s) => s.name.includes('SOUTH'));
      if (south.length > 0) return south[Math.floor(Math.random() * south.length)];
    } else if (team === 'plastic') {
      const north = this.spawns.filter((s) => s.name.includes('NORTH'));
      if (north.length > 0) return north[Math.floor(Math.random() * north.length)];
    }
    return this.spawns[Math.floor(Math.random() * this.spawns.length)];
  }

  public update(dt: number, allBots: Map<string, BottleEntity>, callbacks: BotCombatCallbacks): void {
    const player = callbacks.getPlayerState();

    for (const brain of this.brains.values()) {
      const bot = brain.entity;
      const shouldRespawn = bot.tickStatus(dt);

      if (!bot.alive) {
        if (shouldRespawn) {
          const sp = this.pickSpawnForTeam(bot.team);
          const spawnGround = this.sampleGroundY(sp.position.x, sp.position.z, sp.position.y);
          const pos = new Vector3(sp.position.x + (Math.random() - 0.5) * 3.0, spawnGround, sp.position.z + (Math.random() - 0.5) * 3.0);
          brain.pos.copyFrom(pos);
          brain.groundY = spawnGround;
          brain.targetNodeIdx = this.findNearestWaypoint(pos);
          bot.respawnAt(pos, sp.yaw);
        }
        continue;
      }

      // Show overhead nameplate cleanly within 52m of player
      const distToPlayerSq = Vector3.DistanceSquared(brain.pos, player.pos);
      bot.setNameplateVisible(distToPlayerSq < 54 * 54);

      // 1. Scan for closest visible hostile target (Player or rival AI bot!)
      const detectRange = Math.min(72, Math.max(42, bot.config.range * 1.15));
      const botEye = bot.getEyePosition();

      let targetId: string | null = null;
      let targetIsPlayer = false;
      let targetPos: Vector3 | null = null;
      let targetEye: Vector3 | null = null;
      let bestDistSq = detectRange * detectRange;

      if (player.alive && bot.isHostileTo(player.team)) {
        if (distToPlayerSq < bestDistSq && this.hasLineOfSight(botEye, player.eyePos, callbacks)) {
          bestDistSq = distToPlayerSq;
          targetId = 'player';
          targetIsPlayer = true;
          targetPos = player.pos;
          targetEye = player.eyePos;
        }
      }

      for (const other of allBots.values()) {
        if (other.id === bot.id || !other.alive) continue;
        if (!bot.isHostileTo(other.team)) continue;
        const dSq = Vector3.DistanceSquared(brain.pos, other.getPosition());
        if (dSq < bestDistSq) {
          const oEye = other.getEyePosition();
          if (this.hasLineOfSight(botEye, oEye, callbacks)) {
            bestDistSq = dSq;
            targetId = other.id;
            targetIsPlayer = false;
            targetPos = other.getPosition();
            targetEye = oEye;
          }
        }
      }

      // 2. Compute movement vector (ROAM vs ENGAGE vs RETREAT-TO-HEAL)
      const moveSpeed = bot.config.moveSpeed * 0.78;
      let moveX = 0;
      let moveZ = 0;
      let desiredYaw = bot.yaw;

      const lowHealth = bot.cracks >= bot.config.crackLimit - 1 && bot.cracks > 0;

      if (targetPos && targetEye && targetId) {
        const toTargetX = targetPos.x - brain.pos.x;
        const toTargetZ = targetPos.z - brain.pos.z;
        const dist = Math.max(0.01, Math.hypot(toTargetX, toTargetZ));
        const nx = toTargetX / dist;
        const nz = toTargetZ / dist;
        desiredYaw = Math.atan2(nx, nz);

        brain.strafeTimer -= dt;
        if (brain.strafeTimer <= 0) {
          brain.strafeTimer = 1.1 + Math.random() * 1.6;
          brain.strafeSign = -brain.strafeSign;
        }

        // Character-preferred engagement distance!
        const preferredDist =
          bot.config.id === 'hot_sauce'
            ? 8.5
            : bot.config.id === 'wine'
            ? 32.0
            : bot.config.id === 'perfume'
            ? 12.0
            : 18.0;

        const strafeX = -nz * brain.strafeSign;
        const strafeZ = nx * brain.strafeSign;

        if (lowHealth) {
          // Backpedal & strafe toward cover to let 5-second crack healing kick in!
          moveX = (-nx * 0.75 + strafeX * 0.65) * moveSpeed;
          moveZ = (-nz * 0.75 + strafeZ * 0.65) * moveSpeed;
        } else if (dist > preferredDist + 4) {
          moveX = (nx * 0.78 + strafeX * 0.45) * moveSpeed;
          moveZ = (nz * 0.78 + strafeZ * 0.45) * moveSpeed;
        } else if (dist < preferredDist - 4) {
          moveX = (-nx * 0.55 + strafeX * 0.75) * moveSpeed;
          moveZ = (-nz * 0.55 + strafeZ * 0.75) * moveSpeed;
        } else {
          moveX = strafeX * moveSpeed * 0.85;
          moveZ = strafeZ * moveSpeed * 0.85;
        }

        // 3. Fire weapon at hostile target!
        brain.fireCooldown -= dt;
        if (brain.fireCooldown <= 0 && dist <= bot.config.range + 4) {
          const baseCadence = Math.max(0.55, 1.45 / Math.sqrt(bot.config.fireRate));
          brain.fireCooldown = baseCadence + Math.random() * 0.65;

          const accuracy = Math.max(0.22, 0.52 - dist * 0.0055);
          const didHit = Math.random() < accuracy;
          const isCapShot = didHit && Math.random() < 0.14;

          const aimPoint = didHit
            ? targetEye.clone()
            : targetEye.add(
                new Vector3(
                  (Math.random() - 0.5) * 2.4,
                  (Math.random() - 0.5) * 1.2,
                  (Math.random() - 0.5) * 2.4
                )
              );

          this.shatterSystem.spawnBubbleTracer(botEye, aimPoint, bot.config.liquidColor);

          if (didHit) {
            let dmg = bot.config.damagePerHit;
            if (bot.config.heavyCloseRangeMeters && dist > bot.config.heavyCloseRangeMeters) {
              dmg = 1;
            }

            if (targetIsPlayer) {
              callbacks.onBotHitPlayer(dmg + (isCapShot ? 1 : 0), isCapShot, bot.id, bot.displayName);
            } else {
              const victim = allBots.get(targetId);
              if (victim && victim.alive) {
                const shotDir = aimPoint.subtract(botEye).normalize();
                const res = victim.applyHit(dmg, isCapShot, bot.id, shotDir);
                if (res && res.shattered) {
                  callbacks.onBotShatteredBot(res, bot.displayName);
                }
              }
            }
          }
        }
      } else {
        // ROAM along Village Square's connected cobblestone street graph!
        const wp = VILLAGE_WAYPOINTS[brain.targetNodeIdx];
        const dx = wp.x - brain.pos.x;
        const dz = wp.z - brain.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 3.4) {
          // Pick a connected neighbor, gently favoring central Market Square & Bridge (nodes 2, 3, 6, 11)
          const neighbors = wp.neighbors;
          brain.targetNodeIdx = neighbors[Math.floor(Math.random() * neighbors.length)];
        } else {
          const nx = dx / dist;
          const nz = dz / dist;
          moveX = nx * moveSpeed;
          moveZ = nz * moveSpeed;
          desiredYaw = Math.atan2(nx, nz);
        }
      }

      // 4. Short forward collision check so bots glide cleanly around carts, stalls & walls
      const stepX = moveX * dt;
      const stepZ = moveZ * dt;
      const stepLen = Math.hypot(stepX, stepZ);
      if (stepLen > 0.001) {
        const probeDir = new Vector3(stepX / stepLen, 0, stepZ / stepLen);
        const probeRay = new Ray(new Vector3(brain.pos.x, brain.groundY + 0.9, brain.pos.z), probeDir, 1.45);
        const wallHit = this.scene.pickWithRay(probeRay, (m) => Boolean(m.metadata?.isCollider));
        if (!wallHit?.hit) {
          brain.pos.x += stepX;
          brain.pos.z += stepZ;
        } else {
          // Bounce strafe direction cleanly off stalls/walls
          brain.strafeSign = -brain.strafeSign;
        }
      }

      // Keep inside playable village perimeter naturally
      brain.pos.x = Math.max(-98, Math.min(98, brain.pos.x));
      brain.pos.z = Math.max(-122, Math.min(122, brain.pos.z));

      // 5. Terrain hug (sampled every 4 frames for super low CPU cost at 60 FPS!)
      brain.groundSampleTick = (brain.groundSampleTick + 1) % 4;
      if (brain.groundSampleTick === 0) {
        brain.groundY = this.sampleGroundY(brain.pos.x, brain.pos.z, brain.groundY);
      }
      brain.pos.y += (brain.groundY - brain.pos.y) * Math.min(1, dt * 14);

      bot.setWorldPose(brain.pos, desiredYaw, Math.hypot(moveX, moveZ), dt);
    }
  }
}
