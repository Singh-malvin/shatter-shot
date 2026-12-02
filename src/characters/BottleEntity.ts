/**
 * Damageable Bottle Entity (used for Phase 2 arena targets, and base for Phase 5 bots).
 *
 * Implements the exact Shatter Shot crack & healing rules:
 *  - Normal body hit: +damagePerHit cracks (1 for standard, 2 for heavy)
 *  - Cap shot (neck/cap): +1 extra crack
 *  - Visible crack overlay progresses at 1, 2, 3 cracks + liquid starts leaking
 *  - Avoiding damage for 5s heals 1 crack every 2s
 *  - Reaching crackLimit shatters into Havok physics shards + liquid splash decal
 *  - Respawns from a wooden spawn crate after 3 seconds
 */

import {
  Mesh,
  MeshBuilder,
  Scene,
  ShadowGenerator,
  Vector3,
} from '@babylonjs/core';
import { CharacterConfig, DAMAGE_RULES } from '../config/characters';
import { BottleModelInstance, loadBottleModel } from './BottleViewModel';
import { CrackTextureFactory } from '../effects/CrackTextureFactory';
import { ShatterSystem } from '../effects/ShatterSystem';

export interface HitResult {
  appliedCracks: number;
  totalCracks: number;
  crackLimit: number;
  isCapShot: boolean;
  shattered: boolean;
  targetName: string;
}

export interface TargetPatrolConfig {
  homePos: Vector3;
  patrolAxis?: Vector3;
  patrolAmplitude?: number;
  patrolSpeed?: number;
  firesBack?: boolean;
}

export class BottleEntity {
  public readonly id: string;
  public readonly displayName: string;
  public readonly config: CharacterConfig;

  private readonly model: BottleModelInstance;
  private readonly crackOverlay: Mesh;
  private readonly bodyHitbox: Mesh;
  private readonly capHitbox: Mesh;
  private readonly crackTextures: CrackTextureFactory;
  private readonly shatterSystem: ShatterSystem;
  private readonly patrol: TargetPatrolConfig;

  public cracks = 0;
  public alive = true;
  private timeSinceLastHit = 0;
  private healTickTimer = 0;
  private respawnTimer = 0;
  private leakTimer = 0;
  private hitWobble = 0;
  private phaseOffset: number;
  private fireCooldown: number;

  private constructor(
    id: string,
    displayName: string,
    scene: Scene,
    config: CharacterConfig,
    model: BottleModelInstance,
    crackTextures: CrackTextureFactory,
    shatterSystem: ShatterSystem,
    patrol: TargetPatrolConfig
  ) {
    this.id = id;
    this.displayName = displayName;
    this.config = config;
    this.model = model;
    this.crackTextures = crackTextures;
    this.shatterSystem = shatterSystem;
    this.patrol = patrol;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.fireCooldown = 2.4 + Math.random() * 2.0;

    this.model.root.position.copyFrom(patrol.homePos);

    // Tag all visual meshes non-pickable so raycasts cleanly hit our tuned body/cap hitboxes
    for (const m of this.model.meshes) {
      m.isPickable = false;
    }

    const s = config.silhouetteScale;

    // Visible crack overlay wrap cylinder hugging the bottle glass
    this.crackOverlay = MeshBuilder.CreateCylinder(
      `CrackOverlay_${id}`,
      { diameterTop: 0.72 * s, diameterBottom: 0.77 * s, height: 1.05 * s, tessellation: 18, hasRings: false },
      scene
    );
    this.crackOverlay.parent = this.model.root;
    this.crackOverlay.position.y = 0.62 * s;
    this.crackOverlay.isVisible = false;
    this.crackOverlay.isPickable = false;

    // Dedicated raycast hitboxes: Body cylinder + generous Cap/Neck sphere for fair Cap Shots!
    this.bodyHitbox = MeshBuilder.CreateCylinder(
      `Hitbox_Body_${id}`,
      { diameter: 0.86 * s, height: 1.24 * s, tessellation: 10 },
      scene
    );
    this.bodyHitbox.parent = this.model.root;
    this.bodyHitbox.position.y = 0.62 * s;
    this.bodyHitbox.isVisible = false;
    this.bodyHitbox.isPickable = true;
    this.bodyHitbox.metadata = { bottleId: id, hitbox: 'body' };

    this.capHitbox = MeshBuilder.CreateSphere(
      `Hitbox_Cap_${id}`,
      { diameter: 0.56 * s, segments: 8 },
      scene
    );
    this.capHitbox.parent = this.model.root;
    this.capHitbox.position.y = 1.54 * s;
    this.capHitbox.isVisible = false;
    this.capHitbox.isPickable = true;
    this.capHitbox.metadata = { bottleId: id, hitbox: 'cap' };
  }

  public static async create(
    id: string,
    displayName: string,
    scene: Scene,
    config: CharacterConfig,
    crackTextures: CrackTextureFactory,
    shatterSystem: ShatterSystem,
    patrol: TargetPatrolConfig,
    shadowGenerator?: ShadowGenerator
  ): Promise<BottleEntity> {
    const model = await loadBottleModel(scene, config, `Entity_${id}`, shadowGenerator);
    return new BottleEntity(id, displayName, scene, config, model, crackTextures, shatterSystem, patrol);
  }

  public getPosition(): Vector3 {
    return this.model.root.position;
  }

  /** Apply crack damage according to Shatter Shot damage rules. */
  public applyHit(baseCracks: number, isCapShot: boolean, shotDir?: Vector3): HitResult | null {
    if (!this.alive) return null;

    const totalAdded = baseCracks + (isCapShot ? DAMAGE_RULES.capShotBonusCracks : 0);
    this.cracks = Math.min(this.config.crackLimit, this.cracks + totalAdded);
    this.timeSinceLastHit = 0;
    this.healTickTimer = 0;
    this.hitWobble = isCapShot ? 0.36 : 0.22;

    if (this.cracks >= this.config.crackLimit) {
      this.shatter(shotDir);
      return {
        appliedCracks: totalAdded,
        totalCracks: this.cracks,
        crackLimit: this.config.crackLimit,
        isCapShot,
        shattered: true,
        targetName: this.displayName,
      };
    }

    this.syncCrackVisuals();
    return {
      appliedCracks: totalAdded,
      totalCracks: this.cracks,
      crackLimit: this.config.crackLimit,
      isCapShot,
      shattered: false,
      targetName: this.displayName,
    };
  }

  private shatter(shotDir?: Vector3): void {
    this.alive = false;
    this.respawnTimer = DAMAGE_RULES.respawnDelaySeconds;
    this.setRenderAndHitboxEnabled(false);
    this.shatterSystem.triggerShatter(this.model.root.position.clone(), this.config.liquidColor, shotDir);
  }

  private respawn(): void {
    this.alive = true;
    this.cracks = 0;
    this.timeSinceLastHit = 0;
    this.healTickTimer = 0;
    this.hitWobble = 0;
    this.model.root.position.copyFrom(this.patrol.homePos);
    this.setRenderAndHitboxEnabled(true);
    this.syncCrackVisuals();
    this.shatterSystem.spawnCrateDropEffect(this.patrol.homePos);
  }

  private setRenderAndHitboxEnabled(enabled: boolean): void {
    this.model.setVisible(enabled);
    this.crackOverlay.isVisible = enabled && this.cracks > 0;
    this.bodyHitbox.isPickable = enabled;
    this.capHitbox.isPickable = enabled;
  }

  private syncCrackVisuals(): void {
    if (!this.alive || this.cracks <= 0) {
      this.crackOverlay.isVisible = false;
      return;
    }
    this.crackOverlay.isVisible = true;
    this.crackOverlay.material = this.crackTextures.getCrackMaterial(this.cracks);
  }

  /**
   * Per-frame update: handles 3-second respawn, 5s/2s crack healing, leaking liquid
   * droplets, lively cartoon patrol movement, and optional practice fire-back.
   */
  public update(
    dt: number,
    elapsed: number,
    playerPos: Vector3,
    onFireAtPlayer?: (from: Vector3, to: Vector3, attackerName: string) => void
  ): void {
    if (!this.alive) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.respawn();
      }
      return;
    }

    // 1. Auto-heal cracks after avoiding damage for 5 seconds (1 crack every 2 seconds)
    if (this.cracks > 0) {
      this.timeSinceLastHit += dt;
      if (this.timeSinceLastHit >= DAMAGE_RULES.healDelaySeconds) {
        this.healTickTimer += dt;
        if (this.healTickTimer >= DAMAGE_RULES.healIntervalSeconds) {
          this.healTickTimer -= DAMAGE_RULES.healIntervalSeconds;
          this.cracks = Math.max(0, this.cracks - 1);
          this.syncCrackVisuals();
        }
      }

      // Leak liquid droplets more frequently when closer to shattering
      this.leakTimer += dt;
      const leakInterval = Math.max(0.14, 0.48 - this.cracks * 0.12);
      if (this.leakTimer >= leakInterval) {
        this.leakTimer = 0;
        this.shatterSystem.spawnLeakDrip(this.model.root.position, this.config.liquidColor);
      }
    }

    // 2. Cheerful bottle patrol & idle bob
    const base = this.patrol.homePos;
    let x = base.x;
    let z = base.z;
    if (this.patrol.patrolAxis && this.patrol.patrolAmplitude) {
      const offset = Math.sin(elapsed * (this.patrol.patrolSpeed ?? 1.2) + this.phaseOffset) * this.patrol.patrolAmplitude;
      x += this.patrol.patrolAxis.x * offset;
      z += this.patrol.patrolAxis.z * offset;
    }
    const bobY = Math.abs(Math.sin(elapsed * 3.4 + this.phaseOffset)) * 0.08;
    this.model.root.position.set(x, base.y + bobY, z);

    // Face the player + juicy hit-wobble decay
    const dx = playerPos.x - x;
    const dz = playerPos.z - z;
    this.hitWobble = Math.max(0, this.hitWobble - dt * 1.8);
    const wobbleRoll = this.hitWobble > 0 ? Math.sin(elapsed * 42) * this.hitWobble : Math.sin(elapsed * 3.4 + this.phaseOffset) * 0.04;
    this.model.root.rotation.set(0, Math.atan2(dx, dz), wobbleRoll);

    // 3. Optional feisty target practice fire-back so player can experience cracks & healing
    if (this.patrol.firesBack && onFireAtPlayer) {
      this.fireCooldown -= dt;
      const distSq = dx * dx + dz * dz;
      if (this.fireCooldown <= 0 && distSq < 24 * 24) {
        this.fireCooldown = 2.6 + Math.random() * 1.6;
        const from = new Vector3(x, base.y + 1.0, z);
        onFireAtPlayer(from, playerPos.clone(), this.displayName);
      }
    }
  }

  public dispose(): void {
    this.crackOverlay.dispose();
    this.bodyHitbox.dispose();
    this.capHitbox.dispose();
    this.model.dispose();
  }
}
