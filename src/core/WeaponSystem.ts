/**
 * Multi-archetype First-Person Weapon System for all 6 bottle characters:
 *  - Soda Bottle: Rapid-fire fizzy bubbles (1 crack)
 *  - Wine Bottle: Heavy Cork Sniper (2 cracks, 95m range, right-click zoom)
 *  - Hot Sauce:   6-pellet Flame Spray (Heavy 2 cracks <= 9m, 1 crack beyond)
 *  - Milk Bottle: Heavy Splash Cannon (2 cracks direct + 3.4m splash burst)
 *  - Perfume:     Rapid Mist SMG (11.5/s pink mist)
 *  - Message:     Accurate Scroll Launcher Pistol (4.5/s, 55m range)
 */

import { Camera, Matrix, Ray, Scene, Vector3 } from '@babylonjs/core';
import { CharacterConfig } from '../config/characters';
import { TeamId } from '../config/gameModes';
import { BottleEntity, HitResult } from '../characters/BottleEntity';
import { BottleViewModel } from '../characters/BottleViewModel';
import { ShatterSystem } from '../effects/ShatterSystem';
import { SoundFX } from '../effects/SoundFX';

export interface AmmoState {
  ammo: number;
  magazineSize: number;
  reloading: boolean;
  reloadProgress: number;
  weaponName: string;
}

export class WeaponSystem {
  private readonly scene: Scene;
  private readonly camera: Camera;
  private readonly viewModel: BottleViewModel;
  private readonly shatterSystem: ShatterSystem;
  private readonly sound: SoundFX;
  private config: CharacterConfig;

  private ammo: number;
  private fireCooldown = 0;
  private reloading = false;
  private reloadTimer = 0;

  public onHit?: (result: HitResult) => void;
  public onFired?: (recoilStrength: number) => void;
  /** Optional hook when connected to an authoritative multiplayer server. */
  public onOnlineFireRay?: (origin: Vector3, dir: Vector3, maxDistance: number) => void;

  constructor(
    scene: Scene,
    camera: Camera,
    viewModel: BottleViewModel,
    shatterSystem: ShatterSystem,
    sound: SoundFX,
    config: CharacterConfig
  ) {
    this.scene = scene;
    this.camera = camera;
    this.viewModel = viewModel;
    this.shatterSystem = shatterSystem;
    this.sound = sound;
    this.config = config;
    this.ammo = config.magazineSize;
  }

  public setCharacter(config: CharacterConfig): void {
    this.config = config;
    this.resetMagazine();
    this.viewModel.setReloadProgress(0);
  }

  public startReload(): void {
    if (this.reloading || this.ammo >= this.config.magazineSize) return;
    this.reloading = true;
    this.reloadTimer = 0;
    this.sound.playReload();
  }

  public resetMagazine(): void {
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.ammo = this.config.magazineSize;
  }

  public getAmmoState(): AmmoState {
    return {
      ammo: this.ammo,
      magazineSize: this.config.magazineSize,
      reloading: this.reloading,
      reloadProgress: this.reloading ? Math.min(1, this.reloadTimer / this.config.reloadTime) : 0,
      weaponName: this.config.weaponName,
    };
  }

  public update(
    dt: number,
    wantsToFire: boolean,
    canFire: boolean,
    targets: Map<string, BottleEntity>,
    playerTeam: TeamId
  ): AmmoState {
    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    }

    if (this.reloading) {
      this.reloadTimer += dt;
      this.viewModel.setReloadProgress(Math.min(1, this.reloadTimer / this.config.reloadTime));
      if (this.reloadTimer >= this.config.reloadTime) {
        this.reloading = false;
        this.reloadTimer = 0;
        this.ammo = this.config.magazineSize;
        this.viewModel.setReloadProgress(0);
      }
      return this.getAmmoState();
    }

    if (canFire && wantsToFire && this.fireCooldown <= 0) {
      if (this.ammo <= 0) {
        this.startReload();
      } else {
        this.fireShot(targets, playerTeam);
      }
    }

    return this.getAmmoState();
  }

  private fireShot(targets: Map<string, BottleEntity>, playerTeam: TeamId): void {
    this.ammo--;
    this.fireCooldown = 1 / this.config.fireRate;
    this.sound.playWeaponShot(this.config.weaponStyle);

    const recoilStrength = this.config.isHeavyWeapon ? 1.7 : 0.9;
    this.viewModel.kickRecoil(recoilStrength);
    this.onFired?.(recoilStrength);

    const rayOrigin = this.camera.globalPosition.clone();
    const baseDir = this.camera.getForwardRay(this.config.range).direction.normalize();
    const muzzlePos = this.viewModel.getMuzzleWorldPosition();

    // If connected to an authoritative multiplayer server, compute world wall clip distance
    // and let the server perform authoritative ray-vs-bottle hit validation!
    if (this.onOnlineFireRay) {
      const worldRay = new Ray(rayOrigin, baseDir, this.config.range);
      const wallPick = this.scene.pickWithRay(worldRay, (m) => Boolean(m.isPickable && m.metadata?.isCollider));
      const clipDist = wallPick?.hit ? wallPick.distance : this.config.range;
      const endPt = wallPick?.hit && wallPick.pickedPoint
        ? wallPick.pickedPoint.clone()
        : rayOrigin.add(baseDir.scale(this.config.range));
      this.shatterSystem.spawnBubbleTracer(muzzlePos, endPt, this.config.liquidColor, this.config.isHeavyWeapon);
      this.onOnlineFireRay(rayOrigin, baseDir, clipDist);
      if (this.ammo <= 0) this.startReload();
      return;
    }

    // Track per-bottle best hit across shotgun pellets so a single shotgun blast applies
    // clean deterministic damage (2 cracks close-range, 1 crack mid-range, +1 cap bonus)
    const hitTargets = new Map<string, { dist: number; isCap: boolean; dir: Vector3 }>();
    let splashImpactPoint: Vector3 | null = null;

    const pellets = Math.max(1, this.config.pelletCount);
    for (let p = 0; p < pellets; p++) {
      let dir = baseDir.clone();
      if (this.config.spreadRadians > 0 && (p > 0 || pellets === 1)) {
        const rx = (Math.random() - 0.5) * 2 * this.config.spreadRadians;
        const ry = (Math.random() - 0.5) * 2 * this.config.spreadRadians;
        const rot = Matrix.RotationYawPitchRoll(rx, ry, 0);
        dir = Vector3.TransformNormal(dir, rot).normalize();
      }

      const ray = new Ray(rayOrigin, dir, this.config.range);
      const pick = this.scene.pickWithRay(ray, (mesh) => {
        if (!mesh.isPickable) return false;
        return Boolean(mesh.metadata?.isCollider || mesh.metadata?.bottleId);
      });

      const hitPoint = pick?.hit && pick.pickedPoint
        ? pick.pickedPoint.clone()
        : rayOrigin.add(dir.scale(this.config.range));

      this.shatterSystem.spawnBubbleTracer(muzzlePos, hitPoint, this.config.liquidColor, this.config.isHeavyWeapon);

      if (p === 0 && this.config.splashRadius) {
        splashImpactPoint = hitPoint;
      }

      if (pick?.hit && pick.pickedMesh?.metadata?.bottleId) {
        const bottleId = pick.pickedMesh.metadata.bottleId as string;
        const isCap = pick.pickedMesh.metadata.hitbox === 'cap';
        const prev = hitTargets.get(bottleId);
        if (!prev || isCap) {
          hitTargets.set(bottleId, { dist: pick.distance, isCap: isCap || Boolean(prev?.isCap), dir });
        }
      }
    }

    // Apply direct hit damage (friendly fire disabled in TDM!)
    for (const [bottleId, info] of hitTargets) {
      const target = targets.get(bottleId);
      if (!target || !target.isHostileTo(playerTeam)) continue;

      let baseCracks = this.config.damagePerHit;
      if (this.config.heavyCloseRangeMeters !== undefined && info.dist > this.config.heavyCloseRangeMeters) {
        baseCracks = 1;
      }

      const result = target.applyHit(baseCracks, info.isCap, 'player', info.dir);
      if (result) {
        this.emitHitFeedback(result);
      }
    }

    // Milk Bottle Heavy Splash Cannon area splash (1 crack to nearby hostile bottles)
    if (this.config.splashRadius && splashImpactPoint) {
      for (const [bottleId, target] of targets) {
        if (hitTargets.has(bottleId) || !target.alive || !target.isHostileTo(playerTeam)) continue;
        const center = target.getPosition().add(new Vector3(0, 0.85, 0));
        if (Vector3.Distance(center, splashImpactPoint) <= this.config.splashRadius) {
          const result = target.applyHit(1, false, 'player', center.subtract(splashImpactPoint).normalize());
          if (result) {
            this.emitHitFeedback(result);
          }
        }
      }
    }

    if (this.ammo <= 0) {
      this.startReload();
    }
  }

  private emitHitFeedback(result: HitResult): void {
    if (result.shattered) {
      this.sound.playShatter();
      if (result.isCapShot) this.sound.playCapShot();
    } else if (result.isCapShot) {
      this.sound.playCapShot();
    } else {
      this.sound.playBodyCrack();
    }
    this.onHit?.(result);
  }
}
