/**
 * Rock-Solid Havok-backed First-Person Bottle Controller (Phase 7 Physics Overhaul).
 *
 * Fixes all jump & stair glitches:
 *  - Jump lockout (0.16s) prevents double-ground flicker and guarantees consistent crisp jump arcs
 *  - Walkable slope-normal detection (normal.y >= 0.58) distinguishes stairs/ramps from walls
 *  - Slope-projected movement drives smoothly UP and DOWN stairs, bridges, and hills with zero bounce
 *  - Zero backward sliding when standing idle on stairs or hillsides
 *  - 0.45m auto step-up assist glides effortlessly over building doorsteps and stone curbs
 *  - Footstep & glass-clink landing callbacks for crisp movement audio
 */

import {
  Mesh,
  MeshBuilder,
  PhysicsAggregate,
  PhysicsShapeType,
  Ray,
  Scene,
  UniversalCamera,
  Vector3,
} from '@babylonjs/core';
import { CharacterConfig } from '../config/characters';
import { InputManager } from './InputManager';
import { BottleModelInstance, BottleViewModel } from '../characters/BottleViewModel';

export interface PlayerTelemetry {
  position: Vector3;
  yaw: number;
  speed: number;
  grounded: boolean;
  sprinting: boolean;
  thirdPerson: boolean;
}

interface GroundProbeResult {
  grounded: boolean;
  normal: Vector3;
  highestY: number;
}

export class FirstPersonController {
  private readonly scene: Scene;
  private readonly input: InputManager;
  private config: CharacterConfig;

  public readonly camera: UniversalCamera;
  public readonly viewModel: BottleViewModel;
  private readonly colliderMesh: Mesh;
  private readonly physicsAggregate: PhysicsAggregate;
  private playerBodyModel: BottleModelInstance | null = null;

  private readonly capsuleRadius = 0.42;
  private readonly capsuleHeight = 1.7;
  private readonly eyeHeightOffset = 0.52;
  private readonly baseFov = 1.15;

  private readonly jumpSpeed = 9.8;
  private readonly groundAccel = 20.0;
  private readonly airAccel = 7.0;
  private mouseSensitivity = 0.0022;

  private yaw = 0;
  private pitch = 0;
  private isGrounded = false;
  private wasGrounded = true;
  private lastVerticalVel = 0;
  private jumpLockTimer = 0;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private bobTimer = 0;
  private stepDistAccum = 0;
  private thirdPerson = false;
  private shakeIntensity = 0;
  private frozen = false;

  public onFootstep?: (sprinting: boolean) => void;
  public onLanded?: (impactSpeed: number) => void;

  constructor(
    scene: Scene,
    input: InputManager,
    config: CharacterConfig,
    spawnPos: Vector3,
    spawnYaw: number
  ) {
    this.scene = scene;
    this.input = input;
    this.config = config;
    this.yaw = spawnYaw;

    this.colliderMesh = MeshBuilder.CreateCapsule(
      'PlayerCapsuleCollider',
      { radius: this.capsuleRadius, height: this.capsuleHeight, tessellation: 12 },
      scene
    );
    this.colliderMesh.isVisible = false;
    this.colliderMesh.isPickable = false;
    this.colliderMesh.position.copyFrom(spawnPos);
    this.colliderMesh.position.y = Math.max(spawnPos.y, this.capsuleHeight * 0.5 + 0.1);

    this.physicsAggregate = new PhysicsAggregate(
      this.colliderMesh,
      PhysicsShapeType.CAPSULE,
      { mass: 1, friction: 0, restitution: 0 },
      scene
    );
    this.physicsAggregate.body.setMassProperties({ inertia: Vector3.Zero() });
    this.physicsAggregate.body.setLinearDamping(0);
    this.physicsAggregate.body.setAngularDamping(0);

    this.camera = new UniversalCamera('PlayerCamera', this.colliderMesh.position.clone(), scene);
    this.camera.minZ = 0.08;
    this.camera.maxZ = 750;
    this.camera.fov = this.baseFov;
    this.camera.inputs.clear();
    scene.activeCamera = this.camera;

    this.viewModel = new BottleViewModel(scene, this.camera, config);

    this.input.onToggleCameraView = () => {
      this.thirdPerson = !this.thirdPerson;
      this.syncVisibility();
    };
  }

  public setMouseSensitivity(multiplier: number): void {
    this.mouseSensitivity = 0.0022 * Math.max(0.3, Math.min(2.5, multiplier));
  }

  public attachBodyModel(model: BottleModelInstance): void {
    this.playerBodyModel?.dispose();
    this.playerBodyModel = model;
    this.syncVisibility();
  }

  public setCharacter(config: CharacterConfig): void {
    this.config = config;
    this.viewModel.setCharacter(config);
  }

  public applyVerticalBoost(verticalSpeed: number): void {
    const vel = this.physicsAggregate.body.getLinearVelocity();
    this.physicsAggregate.body.setLinearVelocity(new Vector3(vel.x, verticalSpeed, vel.z));
    this.isGrounded = false;
    this.coyoteTimer = 0;
    this.jumpLockTimer = 0.22;
  }

  public addScreenShake(amount: number): void {
    this.shakeIntensity = Math.min(0.18, this.shakeIntensity + amount);
  }

  public setFrozen(frozen: boolean): void {
    this.frozen = frozen;
    if (frozen) {
      this.physicsAggregate.body.setLinearVelocity(Vector3.Zero());
      this.viewModel.setVisible(false);
      this.playerBodyModel?.setVisible(false);
    } else {
      this.syncVisibility();
    }
  }

  public getBasePosition(): Vector3 {
    const p = this.colliderMesh.position;
    return new Vector3(p.x, p.y - this.capsuleHeight * 0.5, p.z);
  }

  public getYaw(): number {
    return this.yaw;
  }

  public teleport(pos: Vector3, yaw: number): void {
    const safePos = pos.clone();
    safePos.y = Math.max(safePos.y, this.capsuleHeight * 0.5 + 0.12);
    this.physicsAggregate.body.disablePreStep = false;
    this.colliderMesh.position.copyFrom(safePos);
    this.physicsAggregate.body.setLinearVelocity(Vector3.Zero());
    this.scene.onAfterPhysicsObservable.addOnce(() => {
      this.physicsAggregate.body.disablePreStep = true;
    });
    this.yaw = yaw;
    this.pitch = 0;
    this.jumpLockTimer = 0;
  }

  private syncVisibility(): void {
    this.viewModel.setVisible(!this.thirdPerson);
    this.playerBodyModel?.setVisible(this.thirdPerson);
  }

  /**
   * 5-point walkable ground & stair probe.
   * Rejects steep walls (normal.y < 0.58) so wall-clipping never triggers fake jumps.
   */
  private probeGround(): GroundProbeResult {
    const c = this.colliderMesh.position;
    const feetY = c.y - this.capsuleHeight * 0.5;
    const rayStartY = feetY + 0.45;
    const rayLength = 0.68; // Detects ground up to 0.23m beneath feet for smooth downhill stair hugging
    const down = new Vector3(0, -1, 0);
    const r = this.capsuleRadius * 0.62;

    const offsets: [number, number][] = [
      [0, 0],
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
    ];

    let grounded = false;
    let highestY = -Infinity;
    let bestNormal = new Vector3(0, 1, 0);

    for (const [ox, oz] of offsets) {
      const ray = new Ray(new Vector3(c.x + ox, rayStartY, c.z + oz), down, rayLength);
      const hit = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
      if (hit?.hit && hit.pickedPoint) {
        const normal = (hit.getNormal(true, true) ?? new Vector3(0, 1, 0)).clone();
        // Guard against any double-sided or winding-flipped floor/ramp triangles
        if (normal.y < 0) normal.scaleInPlace(-1);
        // Accept walkable floors, ramps & stairs (up to ~54 deg), reject vertical walls!
        if (normal.y >= 0.58 && hit.pickedPoint.y > highestY) {
          grounded = true;
          highestY = hit.pickedPoint.y;
          bestNormal = normal;
        }
      }
    }

    return { grounded, normal: bestNormal, highestY };
  }

  /** Checks if a small step or doorway lip (<= 0.45m) sits right ahead of feet while knee height is open. */
  private needsStepUpAssist(moveDirX: number, moveDirZ: number): boolean {
    const c = this.colliderMesh.position;
    const feetY = c.y - this.capsuleHeight * 0.5;
    const dir = new Vector3(moveDirX, 0, moveDirZ);
    const len = dir.length();
    if (len < 0.1) return false;
    dir.scaleInPlace(1 / len);

    const lowRay = new Ray(new Vector3(c.x, feetY + 0.12, c.z), dir, this.capsuleRadius + 0.34);
    const lowHit = this.scene.pickWithRay(lowRay, (m) => Boolean(m.metadata?.isCollider));
    if (!lowHit?.hit) return false;

    const lowNormal = lowHit.getNormal(true, true);
    // Only assist on steps/lips/ramps (not flat floor)
    if (lowNormal && Math.abs(lowNormal.y) > 0.85) return false;

    const highRay = new Ray(new Vector3(c.x, feetY + 0.54, c.z), dir, this.capsuleRadius + 0.42);
    const highHit = this.scene.pickWithRay(highRay, (m) => Boolean(m.metadata?.isCollider));
    return !highHit?.hit;
  }

  public update(dt: number): PlayerTelemetry {
    const clampedDt = Math.min(dt, 0.05);

    if (this.frozen) {
      this.input.consumeLookDelta();
      this.input.consumeJumpPress();
      return {
        position: this.colliderMesh.position.clone(),
        yaw: this.yaw,
        speed: 0,
        grounded: this.isGrounded,
        sprinting: false,
        thirdPerson: this.thirdPerson,
      };
    }

    // 1. Mouse look + Wine Sniper smooth right-click zoom
    const isZoomed = Boolean(this.config.zoomFov && this.input.isAiming() && !this.thirdPerson);
    const targetFov = isZoomed ? this.config.zoomFov! : this.baseFov;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, clampedDt * 14);
    const sensScale = isZoomed ? 0.48 : 1.0;

    const { dx, dy } = this.input.consumeLookDelta();
    this.yaw += dx * this.mouseSensitivity * sensScale;
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch + dy * this.mouseSensitivity * sensScale));

    this.shakeIntensity = Math.max(0, this.shakeIntensity - clampedDt * 0.65);
    const shakeX = this.shakeIntensity > 0 ? (Math.random() - 0.5) * this.shakeIntensity : 0;
    const shakeY = this.shakeIntensity > 0 ? (Math.random() - 0.5) * this.shakeIntensity : 0;

    // 2. Ground & slope probe (respecting post-jump lockout so jumps NEVER glitch or flicker!)
    if (this.jumpLockTimer > 0) {
      this.jumpLockTimer = Math.max(0, this.jumpLockTimer - clampedDt);
    }

    const ground = this.jumpLockTimer > 0
      ? { grounded: false, normal: new Vector3(0, 1, 0), highestY: -Infinity }
      : this.probeGround();

    this.isGrounded = ground.grounded;

    // Trigger subtle glass-clink landing feedback on real drops
    if (this.isGrounded && !this.wasGrounded && this.lastVerticalVel < -5.5) {
      this.onLanded?.(Math.abs(this.lastVerticalVel));
    }
    this.wasGrounded = this.isGrounded;

    if (this.isGrounded) {
      this.coyoteTimer = 0.11;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - clampedDt);
    }

    if (this.input.consumeJumpPress()) {
      this.jumpBufferTimer = 0.13;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - clampedDt);
    }

    // 3. Horizontal movement intent
    const axes = this.input.getMoveAxes();
    const hasMoveInput = Math.abs(axes.x) > 0.01 || Math.abs(axes.z) > 0.01;
    const sprinting = this.input.isSprinting() && axes.z > 0.1;
    const maxSpeed = this.config.moveSpeed * (sprinting ? this.config.sprintMultiplier : 1.0);

    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const wishX = (forwardX * axes.z + rightX * axes.x) * maxSpeed;
    const wishZ = (forwardZ * axes.z + rightZ * axes.x) * maxSpeed;

    const currentVel = this.physicsAggregate.body.getLinearVelocity();
    const accel = this.isGrounded ? this.groundAccel : this.airAccel;
    const blend = Math.min(1, accel * clampedDt);

    let nextVx = currentVel.x + (wishX - currentVel.x) * blend;
    let nextVz = currentVel.z + (wishZ - currentVel.z) * blend;
    let nextVy = currentVel.y;

    // 4. Jump execution (crisp single launch with 0.16s ground-probe lockout!)
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      nextVy = this.jumpSpeed;
      this.jumpBufferTimer = 0;
      this.coyoteTimer = 0;
      this.isGrounded = false;
      this.jumpLockTimer = 0.16;
    } else if (this.isGrounded) {
      if (!hasMoveInput) {
        // ZERO backward slope-sliding when standing still on stairs, ramps, or hills!
        if (Math.hypot(nextVx, nextVz) < 0.65) {
          nextVx = 0;
          nextVz = 0;
        }
        nextVy = 0;
      } else {
        // Project horizontal movement smoothly along the stair/ramp/hill plane!
        const n = ground.normal;
        const slopeVy = -(nextVx * n.x + nextVz * n.z) / Math.max(0.58, n.y);
        // Clamp upward ramp boost & apply gentle downhill glue so climbing stairs never pops!
        nextVy = Math.max(-9.0, Math.min(9.5, slopeVy));
        if (slopeVy <= 0.05) {
          nextVy = Math.min(nextVy, -1.2); // Hug downhill slopes & stairs cleanly
        }
        // Step-up assist for doorway thresholds & low stone curbs (<= 0.45m)
        if (this.needsStepUpAssist(nextVx, nextVz)) {
          nextVy = Math.max(nextVy, 5.2);
        }
      }
    }

    this.lastVerticalVel = nextVy;
    this.physicsAggregate.body.setLinearVelocity(new Vector3(nextVx, nextVy, nextVz));

    // Respawn safety net
    if (this.colliderMesh.position.y < -18) {
      this.teleport(new Vector3(0, 3.5, 118), Math.PI);
    }

    // 5. Camera, footsteps & bottle body bob/waddle
    const horizontalSpeed = Math.hypot(nextVx, nextVz);
    let headBobY = 0;
    if (this.isGrounded && horizontalSpeed > 0.6) {
      this.bobTimer += clampedDt * (sprinting ? 13.5 : 9.5);
      headBobY = Math.sin(this.bobTimer * 2) * (sprinting ? 0.05 : 0.028);

      this.stepDistAccum += horizontalSpeed * clampedDt;
      const stepStride = sprinting ? 3.2 : 2.6;
      if (this.stepDistAccum >= stepStride) {
        this.stepDistAccum = 0;
        this.onFootstep?.(sprinting);
      }
    }

    const basePos = this.colliderMesh.position;
    const eyePos = new Vector3(basePos.x, basePos.y + this.eyeHeightOffset + headBobY, basePos.z);

    if (this.thirdPerson) {
      const camBack = new Vector3(
        -Math.sin(this.yaw) * Math.cos(this.pitch),
        Math.sin(this.pitch),
        -Math.cos(this.yaw) * Math.cos(this.pitch)
      );
      this.camera.position.copyFrom(eyePos).addInPlace(camBack.scale(3.6)).addInPlace(new Vector3(0, 0.55, 0));
      this.camera.rotation.set(this.pitch + 0.08 + shakeY, this.yaw + shakeX, 0);
    } else {
      this.camera.position.copyFrom(eyePos);
      this.camera.rotation.set(this.pitch + shakeY, this.yaw + shakeX, 0);
    }

    if (this.playerBodyModel) {
      this.playerBodyModel.root.position.set(
        basePos.x,
        basePos.y - this.capsuleHeight * 0.5,
        basePos.z
      );
      const waddleRoll = this.isGrounded && horizontalSpeed > 0.5 ? Math.sin(this.bobTimer) * 0.09 : 0;
      this.playerBodyModel.root.rotation.set(0, this.yaw, waddleRoll);
    }

    this.viewModel.update(clampedDt, horizontalSpeed, this.isGrounded, sprinting, nextVy);

    return {
      position: basePos.clone(),
      yaw: this.yaw,
      speed: horizontalSpeed,
      grounded: this.isGrounded,
      sprinting,
      thirdPerson: this.thirdPerson,
    };
  }

  public dispose(): void {
    this.viewModel.dispose();
    this.playerBodyModel?.dispose();
    this.physicsAggregate.dispose();
    this.colliderMesh.dispose();
    this.camera.dispose();
  }
}
