/**
 * Character Special Ability System (`E` key) for all 6 bottles:
 *  1. Soda Bottle      -> "Shake Up": carbonation rocket jump upward
 *  2. Wine Bottle      -> "Uncork": charged cork beam that pierces through walls & cover
 *  3. Hot Sauce Bottle -> "Spicy Trail": burning hot-sauce puddle adding 1 crack to enemies inside
 *  4. Milk Bottle      -> "Pasteurize": glossy dairy shield blocking the next 2 hits
 *  5. Perfume Bottle   -> "Cloud": sparkling pink mist smoke screen blinding enemy sightlines
 *  6. Message Bottle   -> "Radar Note": reveals all enemy bottles through walls for 4 seconds
 */

import {
  Camera,
  Color3,
  Mesh,
  MeshBuilder,
  Ray,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { CharacterConfig } from '../config/characters';
import { TeamId } from '../config/gameModes';
import { BottleEntity, HitResult } from './BottleEntity';
import { ShatterSystem } from '../effects/ShatterSystem';
import { SoundFX } from '../effects/SoundFX';

export interface AbilityState {
  name: string;
  cooldownRemaining: number;
  cooldownTotal: number;
  shieldCharges: number;
  radarRemaining: number;
}

interface ActiveSpicyPuddle {
  mesh: Mesh;
  center: Vector3;
  radius: number;
  age: number;
  duration: number;
  tickTimer: number;
}

interface ActiveMistCloud {
  root: TransformNode;
  center: Vector3;
  radius: number;
  age: number;
  duration: number;
}

interface ActiveBeam {
  mesh: Mesh;
  age: number;
  duration: number;
}

export class AbilitySystem {
  private readonly scene: Scene;
  private readonly camera: Camera;
  private readonly shatterSystem: ShatterSystem;
  private readonly sound: SoundFX;
  private config: CharacterConfig;

  private cooldownRemaining = 0;
  private shieldCharges = 0;
  private shieldDuration = 0;
  private radarRemaining = 0;

  private readonly puddles: ActiveSpicyPuddle[] = [];
  private readonly clouds: ActiveMistCloud[] = [];
  private readonly beams: ActiveBeam[] = [];
  private readonly radarMarkers = new Map<string, Mesh>();
  private readonly radarMat: StandardMaterial;

  public onBoostUpward?: (verticalSpeed: number) => void;
  public onAbilityHit?: (result: HitResult) => void;
  public onStatusToast?: (msg: string) => void;
  public onScreenShake?: (amount: number) => void;

  constructor(
    scene: Scene,
    camera: Camera,
    shatterSystem: ShatterSystem,
    sound: SoundFX,
    config: CharacterConfig
  ) {
    this.scene = scene;
    this.camera = camera;
    this.shatterSystem = shatterSystem;
    this.sound = sound;
    this.config = config;

    this.radarMat = new StandardMaterial('RadarBeaconMat', scene);
    this.radarMat.diffuseColor = Color3.FromHexString('#ffd166');
    this.radarMat.emissiveColor = Color3.FromHexString('#ff9f1c');
    this.radarMat.disableLighting = true;
    this.radarMat.alpha = 0.92;
  }

  public setCharacter(config: CharacterConfig): void {
    this.config = config;
    this.cooldownRemaining = 0;
    this.shieldCharges = 0;
    this.shieldDuration = 0;
    this.radarRemaining = 0;
    this.clearRadarMarkers();
  }

  public getState(): AbilityState {
    return {
      name: this.config.ability.name,
      cooldownRemaining: this.cooldownRemaining,
      cooldownTotal: this.config.ability.cooldownSeconds,
      shieldCharges: this.shieldCharges,
      radarRemaining: this.radarRemaining,
    };
  }

  /** Consumes 1 Pasteurize shield charge if active, returning true if the hit was blocked! */
  public tryBlockIncomingHit(): boolean {
    if (this.shieldCharges > 0) {
      this.shieldCharges--;
      this.sound.playShieldBlock();
      this.onStatusToast?.(
        this.shieldCharges > 0
          ? `Pasteurize blocked hit! (${this.shieldCharges} left)`
          : 'Pasteurize shield depleted!'
      );
      return true;
    }
    return false;
  }

  /** Returns true if a line-of-sight segment passes through an active Perfume smoke cloud. */
  public isLineObscuredByCloud(a: Vector3, b: Vector3): boolean {
    if (this.clouds.length === 0) return false;
    const ab = b.subtract(a);
    const lenSq = ab.lengthSquared();
    if (lenSq < 0.001) return false;

    for (const cloud of this.clouds) {
      const t = Math.max(0, Math.min(1, Vector3.Dot(cloud.center.subtract(a), ab) / lenSq));
      const closest = a.add(ab.scale(t));
      if (Vector3.DistanceSquared(closest, cloud.center) <= cloud.radius * cloud.radius) {
        return true;
      }
    }
    return false;
  }

  /** Trigger the current bottle character's signature `E` ability! */
  public trigger(playerBasePos: Vector3, targets: Map<string, BottleEntity>, playerTeam: TeamId): boolean {
    if (this.cooldownRemaining > 0) {
      this.onStatusToast?.(`${this.config.ability.name} ready in ${this.cooldownRemaining.toFixed(1)}s`);
      return false;
    }

    const ab = this.config.ability;
    this.cooldownRemaining = ab.cooldownSeconds;
    this.sound.playAbility(ab.id);

    switch (ab.id) {
      case 'shake_up':
        this.castShakeUp(playerBasePos);
        break;
      case 'uncork':
        this.castUncork(targets, playerTeam);
        break;
      case 'spicy_trail':
        this.castSpicyTrail(playerBasePos);
        break;
      case 'pasteurize':
        this.castPasteurize();
        break;
      case 'cloud':
        this.castCloud(playerBasePos);
        break;
      case 'radar_note':
        this.castRadarNote(targets, playerTeam);
        break;
    }
    return true;
  }

  private castShakeUp(playerBasePos: Vector3): void {
    this.onBoostUpward?.(16.2);
    this.onScreenShake?.(0.055);
    // Burst of fizzy orange bubbles underneath the bottle!
    for (let i = 0; i < 10; i++) {
      const ang = (Math.PI * 2 * i) / 10;
      const start = playerBasePos.add(new Vector3(0, 0.35, 0));
      const end = playerBasePos.add(new Vector3(Math.cos(ang) * 2.2, -0.2, Math.sin(ang) * 2.2));
      this.shatterSystem.spawnBubbleTracer(start, end, this.config.liquidColor);
    }
    this.onStatusToast?.('SHAKE UP! Carbonation boost!');
  }

  private castUncork(targets: Map<string, BottleEntity>, playerTeam: TeamId): void {
    const origin = this.camera.globalPosition.clone();
    const dir = this.camera.getForwardRay(100).direction.normalize();
    const ray = new Ray(origin, dir, 100);
    this.onScreenShake?.(0.08);

    // Pierce right through ALL walls/cover (`COL_*` completely ignored!) and hit every hostile bottle in line!
    const hits = this.scene.multiPickWithRay(ray, (m) => Boolean(m.isPickable && m.metadata?.bottleId)) ?? [];
    const hitBottleIds = new Set<string>();
    hits.sort((a, b) => a.distance - b.distance);

    for (const pick of hits) {
      const bottleId = pick.pickedMesh?.metadata?.bottleId as string | undefined;
      if (!bottleId || hitBottleIds.has(bottleId)) continue;
      hitBottleIds.add(bottleId);
      const isCap = pick.pickedMesh?.metadata?.hitbox === 'cap';
      const target = targets.get(bottleId);
      if (target && target.isHostileTo(playerTeam)) {
        const res = target.applyHit(2, isCap, 'player', dir);
        if (res) {
          if (res.shattered) this.sound.playShatter();
          else if (res.isCapShot) this.sound.playCapShot();
          else this.sound.playBodyCrack();
          this.onAbilityHit?.(res);
        }
      }
    }

    // Glowing golden piercing cork rail beam
    const end = origin.add(dir.scale(85));
    const beam = MeshBuilder.CreateTube(
      `UncorkBeam_${Date.now()}`,
      { path: [origin.add(dir.scale(0.8)), end], radius: 0.08, tessellation: 8 },
      this.scene
    );
    const mat = new StandardMaterial(`UncorkMat_${Date.now()}`, this.scene);
    mat.diffuseColor = Color3.FromHexString('#ffd166');
    mat.emissiveColor = Color3.FromHexString('#ff9f1c');
    mat.alpha = 0.92;
    beam.material = mat;
    beam.isPickable = false;
    this.beams.push({ mesh: beam, age: 0, duration: 0.55 });
    this.onStatusToast?.('UNCORK! Pierced through cover!');
  }

  private castSpicyTrail(playerBasePos: Vector3): void {
    const forward = this.camera.getForwardRay(6).direction;
    const flatFwd = new Vector3(forward.x, 0, forward.z).normalize();
    const dropOrigin = playerBasePos.add(flatFwd.scale(2.8));

    const ray = new Ray(new Vector3(dropOrigin.x, dropOrigin.y + 1.5, dropOrigin.z), new Vector3(0, -1, 0), 8);
    const floorHit = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
    const groundPos = floorHit?.hit && floorHit.pickedPoint
      ? floorHit.pickedPoint.clone()
      : new Vector3(dropOrigin.x, playerBasePos.y, dropOrigin.z);

    const disc = MeshBuilder.CreateDisc(`SpicyPuddle_${Date.now()}`, { radius: 2.8, tessellation: 24 }, this.scene);
    disc.rotation.x = Math.PI / 2;
    disc.position.set(groundPos.x, groundPos.y + 0.05, groundPos.z);
    disc.isPickable = false;

    const mat = new StandardMaterial(`SpicyMat_${Date.now()}`, this.scene);
    mat.diffuseColor = Color3.FromHexString('#e61919');
    mat.emissiveColor = Color3.FromHexString('#ff5400');
    mat.alpha = 0.82;
    disc.material = mat;

    this.puddles.push({
      mesh: disc,
      center: groundPos,
      radius: 2.8,
      age: 0,
      duration: 6.5,
      tickTimer: 0.15, // Tick quickly if an enemy is already standing on it!
    });
    this.onStatusToast?.('SPICY TRAIL! Burning puddle deployed!');
  }

  private castPasteurize(): void {
    this.shieldCharges = 2;
    this.shieldDuration = 10.0;
    this.onStatusToast?.('PASTEURIZE! Shield blocks next 2 hits!');
  }

  private castCloud(playerBasePos: Vector3): void {
    const forward = this.camera.getForwardRay(6).direction;
    const flatFwd = new Vector3(forward.x, 0, forward.z).normalize();
    const center = playerBasePos.add(flatFwd.scale(4.5)).add(new Vector3(0, 1.4, 0));

    const root = new TransformNode(`MistCloud_${Date.now()}`, this.scene);
    root.position.copyFrom(center);

    const mat = new StandardMaterial(`MistCloudMat_${Date.now()}`, this.scene);
    mat.diffuseColor = Color3.FromHexString('#ff99c8');
    mat.emissiveColor = Color3.FromHexString('#f72585').scale(0.5);
    mat.alpha = 0.62;
    mat.backFaceCulling = false;

    // Fluffy cluster of 7 overlapping cartoon pink mist puffs
    const offsets: [number, number, number, number][] = [
      [0, 0, 0, 3.2],
      [1.8, 0.3, 0.8, 2.4],
      [-1.8, 0.2, -0.7, 2.5],
      [0.6, 0.8, -1.7, 2.3],
      [-0.7, 0.7, 1.7, 2.3],
      [0, 1.5, 0, 2.2],
      [1.2, -0.4, -1.2, 2.1],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oy, oz, d] = offsets[i];
      const puff = MeshBuilder.CreateSphere(`MistPuff_${i}`, { diameter: d, segments: 10 }, this.scene);
      puff.material = mat;
      puff.position.set(ox, oy, oz);
      puff.isPickable = false;
      puff.parent = root;
    }

    this.clouds.push({
      root,
      center,
      radius: 4.2,
      age: 0,
      duration: 6.5,
    });
    this.onStatusToast?.('CLOUD! Smoke screen deployed!');
  }

  private castRadarNote(targets: Map<string, BottleEntity>, playerTeam: TeamId): void {
    this.radarRemaining = 4.0;
    this.clearRadarMarkers();

    for (const [id, target] of targets) {
      if (!target.alive || !target.isHostileTo(playerTeam)) continue;
      const diamond = MeshBuilder.CreatePolyhedron(`RadarMarker_${id}`, { type: 1, size: 0.48 }, this.scene);
      diamond.material = this.radarMat;
      diamond.isPickable = false;
      diamond.renderingGroupId = 2;
      this.radarMarkers.set(id, diamond);
    }
    this.onStatusToast?.('RADAR NOTE! Enemies revealed for 4s!');
  }

  private clearRadarMarkers(): void {
    for (const m of this.radarMarkers.values()) {
      m.dispose();
    }
    this.radarMarkers.clear();
  }

  public update(dt: number, targets: Map<string, BottleEntity>, playerTeam: TeamId): AbilityState {
    if (this.cooldownRemaining > 0) {
      this.cooldownRemaining = Math.max(0, this.cooldownRemaining - dt);
    }

    if (this.shieldCharges > 0) {
      this.shieldDuration -= dt;
      if (this.shieldDuration <= 0) {
        this.shieldCharges = 0;
      }
    }

    // Update Radar Note wallhack beacons
    if (this.radarRemaining > 0) {
      this.radarRemaining = Math.max(0, this.radarRemaining - dt);
      if (this.radarRemaining <= 0) {
        this.clearRadarMarkers();
      } else {
        for (const [id, marker] of this.radarMarkers) {
          const target = targets.get(id);
          if (!target || !target.alive) {
            marker.isVisible = false;
          } else {
            marker.isVisible = true;
            const p = target.getPosition();
            marker.position.set(p.x, p.y + 1.05, p.z);
            marker.rotation.y += dt * 3.5;
          }
        }
      }
    }

    // Update Spicy Trail puddles (damage enemies standing in them)
    for (let i = this.puddles.length - 1; i >= 0; i--) {
      const p = this.puddles[i];
      p.age += dt;
      p.tickTimer -= dt;
      const pulse = 1 + Math.sin(p.age * 8) * 0.04;
      p.mesh.scaling.set(pulse, 1, pulse);

      if (p.tickTimer <= 0) {
        p.tickTimer = 1.2;
        for (const target of targets.values()) {
          if (!target.alive || !target.isHostileTo(playerTeam)) continue;
          const tp = target.getPosition();
          const distXZ = Math.hypot(tp.x - p.center.x, tp.z - p.center.z);
          if (distXZ <= p.radius && Math.abs(tp.y - p.center.y) < 1.8) {
            const res = target.applyHit(1, false, 'player');
            if (res) {
              if (res.shattered) this.sound.playShatter();
              else this.sound.playBodyCrack();
              this.onAbilityHit?.(res);
            }
          }
        }
      }

      if (p.age >= p.duration) {
        p.mesh.dispose();
        this.puddles.splice(i, 1);
      }
    }

    // Update Perfume Cloud smoke screens
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      const c = this.clouds[i];
      c.age += dt;
      c.root.rotation.y += dt * 0.35;
      if (c.age > c.duration - 1.0) {
        const s = Math.max(0.01, c.duration - c.age);
        c.root.scaling.set(s, s, s);
      }
      if (c.age >= c.duration) {
        c.root.dispose(false, true);
        this.clouds.splice(i, 1);
      }
    }

    // Update Uncork piercing beams
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.age += dt;
      const s = Math.max(0.01, 1 - b.age / b.duration);
      b.mesh.scaling.set(s, s, 1);
      if (b.age >= b.duration) {
        b.mesh.dispose();
        this.beams.splice(i, 1);
      }
    }

    return this.getState();
  }

  public dispose(): void {
    this.clearRadarMarkers();
    for (const p of this.puddles) p.mesh.dispose();
    for (const c of this.clouds) c.root.dispose(false, true);
    for (const b of this.beams) b.mesh.dispose();
    this.radarMat.dispose();
  }
}
