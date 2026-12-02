/**
 * Core Babylon.js + Havok Game Engine bootstrap for Shatter Shot (Phase 2).
 *
 * Orchestrates:
 *  - Warm daytime Village Square greybox (Draco-compressed GLB)
 *  - First-Person Soda Bottle controller + WeaponSystem
 *  - 6 lively practice target bottles across Village Square (fountain, stalls, well, bell tower)
 *  - Crack damage, 5s-delay / 2s-interval crack healing, Havok shatter shards, liquid decals,
 *    wooden spawn-crate drop-in respawns, and procedural glass Web Audio FX
 */

import {
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HavokPlugin,
  HemisphericLight,
  Ray,
  Scene,
  ShadowGenerator,
  Vector3,
} from '@babylonjs/core';
import HavokPhysics from '@babylonjs/havok';
import { CHARACTERS, DAMAGE_RULES, DEFAULT_CHARACTER_ID } from '../config/characters';
import { getNetworkConfig } from '../config/network';
import { InputManager } from './InputManager';
import { FirstPersonController } from './FirstPersonController';
import { WeaponSystem } from './WeaponSystem';
import { loadArenaMap, LoadedMap } from '../maps/MapLoader';
import { loadBottleModel } from '../characters/BottleViewModel';
import { BottleEntity, TargetPatrolConfig } from '../characters/BottleEntity';
import { CrackTextureFactory } from '../effects/CrackTextureFactory';
import { ShatterSystem } from '../effects/ShatterSystem';
import { SoundFX } from '../effects/SoundFX';
import { HudOverlay } from '../ui/HudOverlay';

export class GameEngine {
  private readonly uiRoot: HTMLElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly input: InputManager;
  private readonly sound: SoundFX;
  private readonly crackTextures: CrackTextureFactory;
  private readonly shatterSystem: ShatterSystem;
  private readonly hud: HudOverlay;

  private loadedMap: LoadedMap | null = null;
  private controller: FirstPersonController | null = null;
  private weapon: WeaponSystem | null = null;
  private readonly targets = new Map<string, BottleEntity>();

  // Local player crack/respawn state (exact same rules as BottleEntity)
  private playerCracks = 0;
  private playerAlive = true;
  private playerTimeSinceHit = 0;
  private playerHealTimer = 0;
  private playerRespawnTimer = 0;
  private elapsedSeconds = 0;

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.uiRoot = uiRoot;

    this.engine = new Engine(canvas, true, {
      preserveDrawingBuffer: false,
      stencil: true,
      antialias: true,
      powerPreference: 'high-performance',
    });

    this.scene = new Scene(this.engine);
    // Warm daytime storybook village sky
    this.scene.clearColor = new Color4(0.54, 0.80, 0.98, 1.0);
    this.scene.ambientColor = new Color3(0.28, 0.27, 0.25);

    this.input = new InputManager(canvas);
    this.sound = new SoundFX();
    this.crackTextures = new CrackTextureFactory(this.scene);
    this.shatterSystem = new ShatterSystem(this.scene);

    const character = CHARACTERS[DEFAULT_CHARACTER_ID];
    const netConfig = getNetworkConfig();
    this.hud = new HudOverlay(this.uiRoot, character, netConfig.offlineOnly);

    this.hud.onPlayClick = () => {
      this.sound.unlock();
      this.input.requestPointerLock();
    };
    this.input.onPointerLockChange = (locked) => {
      this.hud.setPointerLocked(locked);
    };
    this.input.onAbilityKey = () => {
      this.hud.showToast(`${character.ability.name} ability arrives in Phase 3!`);
    };
    this.input.onReloadKey = () => {
      this.weapon?.startReload();
    };
    this.input.onTestDamageKey = () => {
      if (this.playerAlive) {
        this.applyPlayerCrack(1, 'Self-Test');
      }
    };

    window.addEventListener('resize', this.handleResize);
  }

  public async start(): Promise<void> {
    // 1. Warm daytime village sunlight + soft sky fill
    const hemi = new HemisphericLight('VillageSkyLight', new Vector3(0.15, 1, 0.1), this.scene);
    hemi.intensity = 0.85;
    hemi.diffuse = new Color3(1.0, 0.98, 0.93);
    hemi.groundColor = new Color3(0.42, 0.38, 0.32);

    const sun = new DirectionalLight('VillageSun', new Vector3(-0.45, -0.82, 0.35), this.scene);
    sun.position = new Vector3(28, 42, -22);
    sun.diffuse = new Color3(1.0, 0.94, 0.82);
    sun.intensity = 1.2;

    const shadowGenerator = new ShadowGenerator(1024, sun);
    shadowGenerator.usePercentageCloserFiltering = true;

    // 2. Initialize Havok WASM Physics using BASE_URL
    const havokInstance = await HavokPhysics({
      locateFile: (file: string) => `${import.meta.env.BASE_URL}wasm/${file}`,
    });
    const havokPlugin = new HavokPlugin(true, havokInstance);
    this.scene.enablePhysics(new Vector3(0, -24, 0), havokPlugin);

    // 3. Load Village Square Greybox (Draco GLB) & preload Shattered Soda Bottle template
    const [map] = await Promise.all([
      loadArenaMap(this.scene, 'assets/models/maps/village_square_greybox.glb', shadowGenerator),
      this.shatterSystem.preloadTemplates(),
    ]);
    this.loadedMap = map;

    // 4. Spawn Player Controller at SPAWN_CRATE_01 (South Village Plaza facing Fountain)
    const character = CHARACTERS[DEFAULT_CHARACTER_ID];
    const primarySpawn = map.spawns[0];
    this.controller = new FirstPersonController(
      this.scene,
      this.input,
      character,
      primarySpawn.position,
      primarySpawn.yaw
    );
    this.shatterSystem.spawnCrateDropEffect(primarySpawn.position);

    const playerBody = await loadBottleModel(this.scene, character, 'Player_SodaBottle', shadowGenerator);
    this.controller.attachBodyModel(playerBody);

    // 5. Wire First-Person Weapon System
    this.weapon = new WeaponSystem(
      this.scene,
      this.controller.camera,
      this.controller.viewModel,
      this.shatterSystem,
      this.sound,
      character
    );
    this.weapon.onFired = () => {
      this.controller?.addScreenShake(0.012);
    };
    this.weapon.onHit = (result) => {
      this.hud.showHitFeedback(result);
      if (result.shattered) {
        this.controller?.addScreenShake(0.045);
      }
    };

    // 6. Spawn 6 lively Practice Target Bottles across Village Square
    //    (Note: Blender +Y maps to Babylon -Z, Blender +X maps to Babylon -X via glTF __root__)
    const targetSpecs: { id: string; name: string; patrol: TargetPatrolConfig }[] = [
      {
        id: 'target_fountain_s',
        name: 'Fountain Fizz',
        patrol: { homePos: new Vector3(0, 0, 5.4), patrolAxis: new Vector3(1, 0, 0), patrolAmplitude: 2.6, patrolSpeed: 1.1 },
      },
      {
        id: 'target_fountain_n',
        name: 'Plazapop',
        patrol: { homePos: new Vector3(0, 0, -5.6), patrolAxis: new Vector3(1, 0, 0), patrolAmplitude: 3.0, patrolSpeed: 1.35, firesBack: true },
      },
      {
        id: 'target_stall_w',
        name: 'Market Pop',
        patrol: { homePos: new Vector3(7.5, 0, 1.5), patrolAxis: new Vector3(0, 0, 1), patrolAmplitude: 2.2, patrolSpeed: 1.2 },
      },
      {
        id: 'target_stall_e',
        name: 'Well Bubbler',
        patrol: { homePos: new Vector3(-16.5, 0, -4.0), patrolAxis: new Vector3(0, 0, 1), patrolAmplitude: 2.4, patrolSpeed: 1.0, firesBack: true },
      },
      {
        id: 'target_bell_tower',
        name: 'Bell Sniper',
        patrol: { homePos: new Vector3(21.6, 4.2, 0.0), patrolAxis: new Vector3(0, 0, 1), patrolAmplitude: 1.4, patrolSpeed: 0.9 },
      },
      {
        id: 'target_balcony',
        name: 'Balcony Scout',
        patrol: { homePos: new Vector3(-21.8, 2.6, 0.0), patrolAxis: new Vector3(0, 0, 1), patrolAmplitude: 3.4, patrolSpeed: 1.15 },
      },
    ];

    for (const spec of targetSpecs) {
      const entity = await BottleEntity.create(
        spec.id,
        spec.name,
        this.scene,
        character,
        this.crackTextures,
        this.shatterSystem,
        spec.patrol,
        shadowGenerator
      );
      this.targets.set(spec.id, entity);
    }

    // 7. Main 60 FPS Simulation & Render Loop
    this.scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(this.engine.getDeltaTime() / 1000, 0.05);
      this.elapsedSeconds += dt;

      this.shatterSystem.update(dt);
      this.updatePlayerHealthAndRespawn(dt);

      if (this.controller && this.weapon) {
        const telemetry = this.controller.update(dt);
        const ammoState = this.weapon.update(
          dt,
          this.input.isFiring(),
          this.playerAlive && this.input.isPointerLocked(),
          this.targets
        );

        this.hud.updateTelemetry(this.engine.getFps(), telemetry);
        this.hud.updateAmmo(ammoState);

        for (const target of this.targets.values()) {
          target.update(dt, this.elapsedSeconds, telemetry.position, (from, to, attackerName) => {
            this.handleIncomingPracticeShot(from, to, attackerName);
          });
        }
      }
    });

    this.engine.runRenderLoop(() => {
      this.scene.render();
    });
  }

  /** Line-of-sight check when a feisty practice bottle pops a slow warning bubble back at the player. */
  private handleIncomingPracticeShot(from: Vector3, playerEyePos: Vector3, attackerName: string): void {
    if (!this.playerAlive) return;
    const toPlayer = playerEyePos.subtract(from);
    const dist = toPlayer.length();
    if (dist < 0.5) return;

    const dir = toPlayer.scale(1 / dist);
    const ray = new Ray(from, dir, dist - 0.5);
    const blocked = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
    if (blocked?.hit) return; // Cover works!

    // Visual tracer toward player (45% accuracy so strafing/cover feels fair & playful)
    const hitPlayer = Math.random() < 0.45;
    const endPoint = hitPlayer
      ? playerEyePos.clone()
      : playerEyePos.add(new Vector3((Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 2.2));
    this.shatterSystem.spawnBubbleTracer(from, endPoint, '#ff6b35');

    if (hitPlayer) {
      this.applyPlayerCrack(1, attackerName);
    }
  }

  private applyPlayerCrack(amount: number, sourceName: string): void {
    if (!this.playerAlive) return;
    const char = CHARACTERS[DEFAULT_CHARACTER_ID];
    this.playerCracks = Math.min(char.crackLimit, this.playerCracks + amount);
    this.playerTimeSinceHit = 0;
    this.playerHealTimer = 0;
    this.controller?.addScreenShake(0.06);

    if (this.playerCracks >= char.crackLimit) {
      this.playerAlive = false;
      this.playerRespawnTimer = DAMAGE_RULES.respawnDelaySeconds;
      this.sound.playShatter();
      this.hud.updatePlayerCracks(this.playerCracks, false);
      this.hud.setRespawnCountdown(this.playerRespawnTimer);
      this.hud.pushKillFeed(`${sourceName} shattered you!`);

      if (this.controller) {
        this.shatterSystem.triggerShatter(this.controller.getBasePosition(), char.liquidColor);
        this.controller.setFrozen(true);
      }
    } else {
      this.sound.playBodyCrack();
      this.hud.updatePlayerCracks(this.playerCracks, false);
    }
  }

  private updatePlayerHealthAndRespawn(dt: number): void {
    if (!this.playerAlive) {
      this.playerRespawnTimer -= dt;
      this.hud.setRespawnCountdown(this.playerRespawnTimer);
      if (this.playerRespawnTimer <= 0) {
        this.respawnPlayer();
      }
      return;
    }

    // Exact healing rule: avoid damage for 5s -> heal 1 crack every 2s
    if (this.playerCracks > 0) {
      this.playerTimeSinceHit += dt;
      const isHealing = this.playerTimeSinceHit >= DAMAGE_RULES.healDelaySeconds;
      if (isHealing) {
        this.playerHealTimer += dt;
        if (this.playerHealTimer >= DAMAGE_RULES.healIntervalSeconds) {
          this.playerHealTimer -= DAMAGE_RULES.healIntervalSeconds;
          this.playerCracks = Math.max(0, this.playerCracks - 1);
          this.sound.playHealTick();
        }
      }
      this.hud.updatePlayerCracks(this.playerCracks, isHealing);
    }
  }

  private respawnPlayer(): void {
    this.playerAlive = true;
    this.playerCracks = 0;
    this.playerTimeSinceHit = 0;
    this.playerHealTimer = 0;
    this.hud.setRespawnCountdown(null);
    this.hud.updatePlayerCracks(0, false);
    this.weapon?.resetMagazine();

    if (this.controller && this.loadedMap && this.loadedMap.spawns.length > 0) {
      const spawn = this.loadedMap.spawns[Math.floor(Math.random() * this.loadedMap.spawns.length)];
      this.controller.teleport(spawn.position, spawn.yaw);
      this.controller.setFrozen(false);
      this.shatterSystem.spawnCrateDropEffect(spawn.position);
      this.sound.playCrateDrop();
    }
  }

  private readonly handleResize = (): void => {
    this.engine.resize();
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.controller?.dispose();
    this.loadedMap?.dispose();
    for (const t of this.targets.values()) t.dispose();
    this.shatterSystem.dispose();
    this.crackTextures.dispose();
    this.input.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
