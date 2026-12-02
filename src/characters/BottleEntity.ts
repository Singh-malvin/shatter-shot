/**
 * Damageable Bottle Entity (AI Bot / Combatant) for Shatter Shot (Phase 5).
 *
 * Implements:
 *  - Exact crack damage & Cap Shot (+1 bonus) rules
 *  - Visible crack-stage glass overlays (1-3) + leaking liquid drips
 *  - 5s delay -> 1 crack every 2s auto-healing
 *  - Havok glass-shard shatter death + liquid splash decal + 3s crate respawn
 *  - Team colour-coded foot halo ring (Glass = cyan, Plastic = coral) + crisp
 *    overhead name & crack-pip billboard for instant friend/foe readability
 */

import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import { CharacterConfig, DAMAGE_RULES } from '../config/characters';
import { TeamId, TEAM_STYLES } from '../config/gameModes';
import { BottleModelInstance, loadBottleModel } from './BottleViewModel';
import { CrackTextureFactory } from '../effects/CrackTextureFactory';
import { ShatterSystem } from '../effects/ShatterSystem';

export interface HitResult {
  appliedCracks: number;
  totalCracks: number;
  crackLimit: number;
  isCapShot: boolean;
  shattered: boolean;
  targetId: string;
  targetName: string;
  attackerId: string | null;
}

export class BottleEntity {
  public readonly id: string;
  public readonly displayName: string;
  public readonly config: CharacterConfig;
  public readonly team: TeamId;

  private readonly model: BottleModelInstance;
  private readonly crackOverlay: Mesh;
  private readonly bodyHitbox: Mesh;
  private readonly capHitbox: Mesh;
  private readonly teamRing: Mesh;
  private readonly nameplateMesh: Mesh;
  private readonly nameplateTex: DynamicTexture;
  private readonly crackTextures: CrackTextureFactory;
  private readonly shatterSystem: ShatterSystem;

  public cracks = 0;
  public alive = true;
  public yaw = 0;
  public hitWobble = 0;
  public walkPhase = Math.random() * Math.PI * 2;
  private timeSinceLastHit = 0;
  private healTickTimer = 0;
  private respawnTimer = 0;
  private leakTimer = 0;

  private constructor(
    id: string,
    displayName: string,
    team: TeamId,
    scene: Scene,
    config: CharacterConfig,
    model: BottleModelInstance,
    crackTextures: CrackTextureFactory,
    shatterSystem: ShatterSystem,
    initialPos: Vector3
  ) {
    this.id = id;
    this.displayName = displayName;
    this.team = team;
    this.config = config;
    this.model = model;
    this.crackTextures = crackTextures;
    this.shatterSystem = shatterSystem;

    this.model.root.position.copyFrom(initialPos);

    for (const m of this.model.meshes) {
      m.isPickable = false;
    }

    const s = config.silhouetteScale;

    // 1. Progressive glass crack overlay wrap
    this.crackOverlay = MeshBuilder.CreateCylinder(
      `CrackOverlay_${id}`,
      { diameterTop: 0.72 * s, diameterBottom: 0.77 * s, height: 1.05 * s, tessellation: 16, hasRings: false },
      scene
    );
    this.crackOverlay.parent = this.model.root;
    this.crackOverlay.position.y = 0.62 * s;
    this.crackOverlay.isVisible = false;
    this.crackOverlay.isPickable = false;

    // 2. Raycast hitboxes (Body + generous Cap Shot sphere)
    this.bodyHitbox = MeshBuilder.CreateCylinder(
      `Hitbox_Body_${id}`,
      { diameter: 0.90 * s, height: 1.26 * s, tessellation: 10 },
      scene
    );
    this.bodyHitbox.parent = this.model.root;
    this.bodyHitbox.position.y = 0.63 * s;
    this.bodyHitbox.isVisible = false;
    this.bodyHitbox.isPickable = true;
    this.bodyHitbox.metadata = { bottleId: id, hitbox: 'body', team };

    this.capHitbox = MeshBuilder.CreateSphere(
      `Hitbox_Cap_${id}`,
      { diameter: 0.58 * s, segments: 8 },
      scene
    );
    this.capHitbox.parent = this.model.root;
    this.capHitbox.position.y = 1.56 * s;
    this.capHitbox.isVisible = false;
    this.capHitbox.isPickable = true;
    this.capHitbox.metadata = { bottleId: id, hitbox: 'cap', team };

    // 3. Colour-coded team ground halo ring (instant friend/foe readability in TDM!)
    this.teamRing = MeshBuilder.CreateTorus(
      `TeamRing_${id}`,
      { diameter: 1.05 * s, thickness: 0.085, tessellation: 20 },
      scene
    );
    this.teamRing.parent = this.model.root;
    this.teamRing.position.y = 0.08;
    this.teamRing.isPickable = false;
    const ringMat = new StandardMaterial(`TeamRingMat_${id}`, scene);
    const ringHex =
      team === 'glass'
        ? TEAM_STYLES.glass.color
        : team === 'plastic'
        ? TEAM_STYLES.plastic.color
        : '#ffd166';
    const ringCol = Color3.FromHexString(ringHex);
    ringMat.diffuseColor = ringCol;
    ringMat.emissiveColor = ringCol;
    ringMat.disableLighting = true;
    ringMat.alpha = team === 'none' ? 0.45 : 0.9;
    this.teamRing.material = ringMat;

    // 4. Crisp overhead billboard nameplate + crack-segment pips
    this.nameplateTex = new DynamicTexture(`NameTex_${id}`, { width: 256, height: 76 }, scene, true);
    this.nameplateTex.hasAlpha = true;
    const plateMat = new StandardMaterial(`NameMat_${id}`, scene);
    plateMat.diffuseTexture = this.nameplateTex;
    plateMat.opacityTexture = this.nameplateTex;
    plateMat.emissiveColor = new Color3(1, 1, 1);
    plateMat.disableLighting = true;
    plateMat.backFaceCulling = false;

    this.nameplateMesh = MeshBuilder.CreatePlane(`Nameplate_${id}`, { width: 1.75, height: 0.52 }, scene);
    this.nameplateMesh.parent = this.model.root;
    this.nameplateMesh.position.y = 2.15 * s;
    this.nameplateMesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.nameplateMesh.isPickable = false;
    this.nameplateMesh.material = plateMat;

    this.redrawNameplate();
  }

  public static async create(
    id: string,
    displayName: string,
    team: TeamId,
    scene: Scene,
    config: CharacterConfig,
    crackTextures: CrackTextureFactory,
    shatterSystem: ShatterSystem,
    initialPos: Vector3,
    shadowGenerator?: ShadowGenerator
  ): Promise<BottleEntity> {
    const model = await loadBottleModel(scene, config, `Entity_${id}`, shadowGenerator);
    return new BottleEntity(id, displayName, team, scene, config, model, crackTextures, shatterSystem, initialPos);
  }

  public isHostileTo(otherTeam: TeamId): boolean {
    if (this.team === 'none' || otherTeam === 'none') return true;
    return this.team !== otherTeam;
  }

  public getPosition(): Vector3 {
    return this.model.root.position;
  }

  public getEyePosition(): Vector3 {
    const p = this.model.root.position;
    return new Vector3(p.x, p.y + 1.25 * this.config.silhouetteScale, p.z);
  }

  public setWorldPose(pos: Vector3, yaw: number, moveSpeed: number, dt: number): void {
    this.yaw = yaw;
    if (moveSpeed > 0.3) {
      this.walkPhase += dt * (4.2 + moveSpeed * 0.65);
    }
    const bobY = moveSpeed > 0.3 ? Math.abs(Math.sin(this.walkPhase)) * 0.08 : 0;
    this.model.root.position.set(pos.x, pos.y + bobY, pos.z);

    this.hitWobble = Math.max(0, this.hitWobble - dt * 1.9);
    const waddleRoll =
      this.hitWobble > 0
        ? Math.sin(this.walkPhase * 8) * this.hitWobble
        : moveSpeed > 0.3
        ? Math.sin(this.walkPhase) * 0.075
        : 0;
    this.model.root.rotation.set(0, yaw, waddleRoll);
  }

  public setNameplateVisible(visible: boolean): void {
    this.nameplateMesh.isVisible = this.alive && visible;
  }

  /** Syncs crack visual overlay & alive visibility from server-authoritative snapshots. */
  public syncAuthoritativeState(cracks: number, alive: boolean): void {
    const changed = this.cracks !== cracks || this.alive !== alive;
    this.cracks = cracks;
    this.alive = alive;
    if (changed) {
      this.setRenderAndHitboxEnabled(alive);
      this.syncCrackVisuals();
      this.redrawNameplate();
    }
  }

  /** Apply crack damage according to Shatter Shot damage rules. */
  public applyHit(
    baseCracks: number,
    isCapShot: boolean,
    attackerId: string | null,
    shotDir?: Vector3
  ): HitResult | null {
    if (!this.alive) return null;

    const totalAdded = baseCracks + (isCapShot ? DAMAGE_RULES.capShotBonusCracks : 0);
    this.cracks = Math.min(this.config.crackLimit, this.cracks + totalAdded);
    this.timeSinceLastHit = 0;
    this.healTickTimer = 0;
    this.hitWobble = isCapShot ? 0.38 : 0.24;

    if (this.cracks >= this.config.crackLimit) {
      this.shatter(shotDir);
      return {
        appliedCracks: totalAdded,
        totalCracks: this.cracks,
        crackLimit: this.config.crackLimit,
        isCapShot,
        shattered: true,
        targetId: this.id,
        targetName: this.displayName,
        attackerId,
      };
    }

    this.syncCrackVisuals();
    this.redrawNameplate();
    return {
      appliedCracks: totalAdded,
      totalCracks: this.cracks,
      crackLimit: this.config.crackLimit,
      isCapShot,
      shattered: false,
      targetId: this.id,
      targetName: this.displayName,
      attackerId,
    };
  }

  private shatter(shotDir?: Vector3): void {
    this.alive = false;
    this.respawnTimer = DAMAGE_RULES.respawnDelaySeconds;
    this.setRenderAndHitboxEnabled(false);
    this.shatterSystem.triggerShatter(
      this.model.root.position.clone(),
      this.config.liquidColor,
      shotDir,
      this.config.glassColor
    );
  }

  public respawnAt(spawnPos: Vector3, yaw: number): void {
    this.alive = true;
    this.cracks = 0;
    this.timeSinceLastHit = 0;
    this.healTickTimer = 0;
    this.hitWobble = 0;
    this.yaw = yaw;
    this.model.root.position.copyFrom(spawnPos);
    this.model.root.rotation.set(0, yaw, 0);
    this.setRenderAndHitboxEnabled(true);
    this.syncCrackVisuals();
    this.redrawNameplate();
    this.shatterSystem.spawnCrateDropEffect(spawnPos);
  }

  private setRenderAndHitboxEnabled(enabled: boolean): void {
    this.model.setVisible(enabled);
    this.crackOverlay.isVisible = enabled && this.cracks > 0;
    this.teamRing.isVisible = enabled;
    this.nameplateMesh.isVisible = enabled;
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

  private redrawNameplate(): void {
    const ctx = this.nameplateTex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 76);

    const accent =
      this.team === 'glass'
        ? TEAM_STYLES.glass.color
        : this.team === 'plastic'
        ? TEAM_STYLES.plastic.color
        : '#ffd166';

    // Rounded dark pill background
    ctx.fillStyle = 'rgba(12, 18, 32, 0.80)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(12, 6, 232, 62, 12);
    ctx.fill();
    ctx.stroke();

    // Name text
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tag = this.team === 'glass' ? '[G] ' : this.team === 'plastic' ? '[P] ' : '';
    ctx.fillText(`${tag}${this.displayName}`, 128, 26);

    // Visual crack-segment pips (no HP numbers!)
    const limit = this.config.crackLimit;
    const intact = Math.max(0, limit - this.cracks);
    const segW = 28;
    const gap = 8;
    const totalW = limit * segW + (limit - 1) * gap;
    const startX = 128 - totalW * 0.5;
    for (let i = 0; i < limit; i++) {
      ctx.fillStyle = i < intact ? accent : 'rgba(239, 35, 60, 0.30)';
      ctx.fillRect(startX + i * (segW + gap), 46, segW, 11);
    }

    this.nameplateTex.update();
  }

  /** Updates crack healing, leaking drips, and respawn countdown. Returns true if ready to respawn. */
  public tickStatus(dt: number): boolean {
    if (!this.alive) {
      this.respawnTimer -= dt;
      return this.respawnTimer <= 0;
    }

    if (this.cracks > 0) {
      this.timeSinceLastHit += dt;
      if (this.timeSinceLastHit >= DAMAGE_RULES.healDelaySeconds) {
        this.healTickTimer += dt;
        if (this.healTickTimer >= DAMAGE_RULES.healIntervalSeconds) {
          this.healTickTimer -= DAMAGE_RULES.healIntervalSeconds;
          this.cracks = Math.max(0, this.cracks - 1);
          this.syncCrackVisuals();
          this.redrawNameplate();
        }
      }

      this.leakTimer += dt;
      const leakInterval = Math.max(0.14, 0.48 - this.cracks * 0.12);
      if (this.leakTimer >= leakInterval) {
        this.leakTimer = 0;
        this.shatterSystem.spawnLeakDrip(this.model.root.position, this.config.liquidColor);
      }
    }

    return false;
  }

  public dispose(): void {
    this.crackOverlay.dispose();
    this.bodyHitbox.dispose();
    this.capHitbox.dispose();
    this.teamRing.dispose();
    this.nameplateMesh.dispose();
    this.nameplateTex.dispose();
    this.model.dispose();
  }
}
