/**
 * First-person Weapon System for Shatter Shot.
 *
 * Drives firing cadence, magazine & reload timing, center-screen raycast hit
 * detection (properly occluded by village walls/cover), Cap Shot detection,
 * heavy-weapon close-range checks, muzzle bubble tracers, and audio/HUD callbacks.
 */

import { Camera, Ray, Scene } from '@babylonjs/core';
import { CharacterConfig } from '../config/characters';
import { BottleEntity, HitResult } from '../characters/BottleEntity';
import { BottleViewModel } from '../characters/BottleViewModel';
import { ShatterSystem } from '../effects/ShatterSystem';
import { SoundFX } from '../effects/SoundFX';

export interface AmmoState {
  ammo: number;
  magazineSize: number;
  reloading: boolean;
  reloadProgress: number;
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
  public onFired?: () => void;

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
    };
  }

  public update(dt: number, wantsToFire: boolean, canFire: boolean, targets: Map<string, BottleEntity>): AmmoState {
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
        this.fireShot(targets);
      }
    }

    return this.getAmmoState();
  }

  private fireShot(targets: Map<string, BottleEntity>): void {
    this.ammo--;
    this.fireCooldown = 1 / this.config.fireRate;
    this.sound.playFizzShot();
    this.viewModel.kickRecoil();
    this.onFired?.();

    // Build exact center-screen ray from camera
    const rayOrigin = this.camera.globalPosition.clone();
    const rayDir = this.camera.getForwardRay(this.config.range).direction.normalize();
    const ray = new Ray(rayOrigin, rayDir, this.config.range);

    // Pick closest hit across BOTH world colliders (walls/fountain/stalls) AND bottle hitboxes
    const pick = this.scene.pickWithRay(ray, (mesh) => {
      if (!mesh.isPickable) return false;
      return Boolean(mesh.metadata?.isCollider || mesh.metadata?.bottleId);
    });

    const muzzlePos = this.viewModel.getMuzzleWorldPosition();
    const hitPoint = pick?.hit && pick.pickedPoint
      ? pick.pickedPoint.clone()
      : rayOrigin.add(rayDir.scale(this.config.range));

    this.shatterSystem.spawnBubbleTracer(muzzlePos, hitPoint, this.config.liquidColor);

    if (pick?.hit && pick.pickedMesh?.metadata?.bottleId) {
      const bottleId = pick.pickedMesh.metadata.bottleId as string;
      const isCapShot = pick.pickedMesh.metadata.hitbox === 'cap';
      const target = targets.get(bottleId);
      if (target) {
        let baseCracks = this.config.damagePerHit;
        if (this.config.heavyCloseRangeMeters !== undefined && pick.distance > this.config.heavyCloseRangeMeters) {
          baseCracks = 1;
        }

        const result = target.applyHit(baseCracks, isCapShot, rayDir);
        if (result) {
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
    }

    // Auto-reload seamlessly when the last fizzy round is spent
    if (this.ammo <= 0) {
      this.startReload();
    }
  }
}
