/**
 * Havok-backed First-Person Bottle Controller.
 *
 * Uses a dynamic physics capsule with locked angular inertia so the bottle
 * smoothly slides along walls, climbs ramps, jumps onto crates with coyote
 * time + jump buffering, and switches between crisp FPS view and optional
 * 3rd-person inspection view (`V`) to admire the Soda Bottle character.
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
  speed: number;
  grounded: boolean;
  sprinting: boolean;
  thirdPerson: boolean;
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

  // Player physical dimensions (1.7m tall bottle capsule)
  private readonly capsuleRadius = 0.42;
  private readonly capsuleHeight = 1.7;
  private readonly eyeHeightOffset = 0.52;
  private readonly baseFov = 1.15;

  // Movement tuning (snappy arcade FPS feel)
  private readonly jumpSpeed = 9.8;
  private readonly groundAccel = 18.0;
  private readonly airAccel = 6.5;
  private readonly mouseSensitivity = 0.0022;

  private yaw = 0;
  private pitch = 0;
  private isGrounded = false;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private bobTimer = 0;
  private thirdPerson = false;
  private shakeIntensity = 0;
  private frozen = false;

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

    // 1. Invisible Havok capsule collider
    this.colliderMesh = MeshBuilder.CreateCapsule(
      'PlayerCapsuleCollider',
      { radius: this.capsuleRadius, height: this.capsuleHeight, tessellation: 12 },
      scene
    );
    this.colliderMesh.isVisible = false;
    this.colliderMesh.isPickable = false;
    this.colliderMesh.position.copyFrom(spawnPos);
    this.colliderMesh.position.y = Math.max(spawnPos.y, this.capsuleHeight * 0.5 + 0.05);

    this.physicsAggregate = new PhysicsAggregate(
      this.colliderMesh,
      PhysicsShapeType.CAPSULE,
      { mass: 1, friction: 0, restitution: 0 },
      scene
    );
    // Lock all rotational inertia so the bottle stays upright
    this.physicsAggregate.body.setMassProperties({ inertia: Vector3.Zero() });
    this.physicsAggregate.body.setLinearDamping(0);
    this.physicsAggregate.body.setAngularDamping(0);

    // 2. FPS camera (driven cleanly by InputManager pointer lock; maxZ=700 covers 280m village + sky dome)
    this.camera = new UniversalCamera('PlayerCamera', this.colliderMesh.position.clone(), scene);
    this.camera.minZ = 0.08;
    this.camera.maxZ = 750;
    this.camera.fov = this.baseFov; // ~66 deg vertical FOV (~98 deg horizontal on 16:9)
    this.camera.inputs.clear(); // Custom pointer-lock mouse handling in InputManager
    scene.activeCamera = this.camera;

    // 3. First-person bottle arm + fizz nozzle viewmodel
    this.viewModel = new BottleViewModel(scene, this.camera, config);

    this.input.onToggleCameraView = () => {
      this.thirdPerson = !this.thirdPerson;
      this.syncVisibility();
    };
  }

  /** Attach the Blender-exported 3D bottle mesh for 3rd-person inspection (`V`). */
  public attachBodyModel(model: BottleModelInstance): void {
    this.playerBodyModel?.dispose();
    this.playerBodyModel = model;
    this.syncVisibility();
  }

  public setCharacter(config: CharacterConfig): void {
    this.config = config;
    this.viewModel.setCharacter(config);
  }

  /** Used by Soda Bottle's "Shake Up" carbonation rocket ability! */
  public applyVerticalBoost(verticalSpeed: number): void {
    const vel = this.physicsAggregate.body.getLinearVelocity();
    this.physicsAggregate.body.setLinearVelocity(new Vector3(vel.x, verticalSpeed, vel.z));
    this.isGrounded = false;
    this.coyoteTimer = 0;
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
    safePos.y = Math.max(safePos.y, this.capsuleHeight * 0.5 + 0.1);
    this.physicsAggregate.body.disablePreStep = false;
    this.colliderMesh.position.copyFrom(safePos);
    this.physicsAggregate.body.setLinearVelocity(Vector3.Zero());
    this.yaw = yaw;
    this.pitch = 0;
  }

  private syncVisibility(): void {
    this.viewModel.setVisible(!this.thirdPerson);
    this.playerBodyModel?.setVisible(this.thirdPerson);
  }

  private checkGrounded(): boolean {
    const originCenter = this.colliderMesh.position;
    const rayStartY = originCenter.y - (this.capsuleHeight * 0.5 - this.capsuleRadius);
    const rayLength = this.capsuleRadius + 0.18;
    const down = new Vector3(0, -1, 0);
    const probeOffset = this.capsuleRadius * 0.65;

    const offsets: [number, number][] = [
      [0, 0],
      [probeOffset, 0],
      [-probeOffset, 0],
      [0, probeOffset],
      [0, -probeOffset],
    ];

    for (const [ox, oz] of offsets) {
      const ray = new Ray(new Vector3(originCenter.x + ox, rayStartY, originCenter.z + oz), down, rayLength);
      const hit = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
      if (hit?.hit) {
        return true;
      }
    }
    return false;
  }

  public update(dt: number): PlayerTelemetry {
    const clampedDt = Math.min(dt, 0.05);

    if (this.frozen) {
      this.input.consumeLookDelta();
      this.input.consumeJumpPress();
      return {
        position: this.colliderMesh.position.clone(),
        speed: 0,
        grounded: this.isGrounded,
        sprinting: false,
        thirdPerson: this.thirdPerson,
      };
    }

    // 1. Mouse look (pointer lock) + Wine Sniper smooth right-click zoom
    const isZoomed = Boolean(this.config.zoomFov && this.input.isAiming() && !this.thirdPerson);
    const targetFov = isZoomed ? this.config.zoomFov! : this.baseFov;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, clampedDt * 14);
    const sensScale = isZoomed ? 0.48 : 1.0;

    const { dx, dy } = this.input.consumeLookDelta();
    this.yaw += dx * this.mouseSensitivity * sensScale;
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch + dy * this.mouseSensitivity * sensScale));

    // Decay screen shake smoothly
    this.shakeIntensity = Math.max(0, this.shakeIntensity - clampedDt * 0.65);
    const shakeX = this.shakeIntensity > 0 ? (Math.random() - 0.5) * this.shakeIntensity : 0;
    const shakeY = this.shakeIntensity > 0 ? (Math.random() - 0.5) * this.shakeIntensity : 0;

    // 2. Ground probe + coyote / jump-buffer timers
    this.isGrounded = this.checkGrounded();
    if (this.isGrounded) {
      this.coyoteTimer = 0.1;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - clampedDt);
    }

    if (this.input.consumeJumpPress()) {
      this.jumpBufferTimer = 0.12;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - clampedDt);
    }

    // 3. Desired horizontal velocity in world space from camera yaw
    const axes = this.input.getMoveAxes();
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

    // Tiny deadzone so bottle stops crisply without micro-drifting
    if (this.isGrounded && Math.abs(axes.x) < 0.01 && Math.abs(axes.z) < 0.01) {
      if (Math.hypot(nextVx, nextVz) < 0.05) {
        nextVx = 0;
        nextVz = 0;
      }
    }

    // 4. Jump execution (with coyote time + jump buffering)
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      nextVy = this.jumpSpeed;
      this.jumpBufferTimer = 0;
      this.coyoteTimer = 0;
      this.isGrounded = false;
    }

    this.physicsAggregate.body.setLinearVelocity(new Vector3(nextVx, nextVy, nextVz));

    // Respawn safety net if somehow pushed below river/terrain
    if (this.colliderMesh.position.y < -18) {
      this.teleport(new Vector3(0, 3.5, 118), Math.PI);
    }

    // 5. Camera & bottle body positioning
    const horizontalSpeed = Math.hypot(nextVx, nextVz);
    let headBobY = 0;
    if (this.isGrounded && horizontalSpeed > 0.6) {
      this.bobTimer += clampedDt * (sprinting ? 13.5 : 9.5);
      headBobY = Math.sin(this.bobTimer * 2) * (sprinting ? 0.055 : 0.032);
    }

    const basePos = this.colliderMesh.position;
    const eyePos = new Vector3(basePos.x, basePos.y + this.eyeHeightOffset + headBobY, basePos.z);

    if (this.thirdPerson) {
      // Over-the-shoulder inspection camera so you can watch your bottle move & waddle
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

    // Sync 3rd-person bottle body mesh with cute cartoon waddle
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
