/**
 * Core Babylon.js + Havok Game Engine bootstrap for Shatter Shot (Village Square v2 PBR Edition).
 *
 * Orchestrates:
 *  - Fullscreen loading screen with live download progress
 *  - Realistic 280m x 240m Village Square (Poly Haven CC0 PBR textures, Draco GLB)
 *  - Poly Haven `sunflowers_puresky` sky dome, warm directional sun shadows & distance fog
 *  - Low / Medium / High graphics quality presets + 10Hz distance LOD prop culling for 60 FPS
 *  - All 6 stylized glass-refraction bottle characters, distinct weapons & E special abilities
 */

import {
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HavokPlugin,
  HemisphericLight,
  PBRMaterial,
  PhotoDome,
  Ray,
  Scene,
  ShadowGenerator,
  Vector3,
} from '@babylonjs/core';
import HavokPhysics from '@babylonjs/havok';
import { CHARACTERS, CharacterId, DAMAGE_RULES, DEFAULT_CHARACTER_ID } from '../config/characters';
import {
  GRAPHICS_PRESETS,
  GraphicsQuality,
  loadSavedGraphicsQuality,
  saveGraphicsQuality,
} from '../config/graphics';
import { getNetworkConfig } from '../config/network';
import { InputManager } from './InputManager';
import { FirstPersonController } from './FirstPersonController';
import { WeaponSystem } from './WeaponSystem';
import { loadArenaMap, LoadedMap } from '../maps/MapLoader';
import { loadBottleModel } from '../characters/BottleViewModel';
import { BottleEntity, TargetPatrolConfig } from '../characters/BottleEntity';
import { AbilitySystem } from '../characters/AbilitySystem';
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

  private sunLight: DirectionalLight | null = null;
  private shadowGenerator: ShadowGenerator | null = null;
  private skyDome: PhotoDome | null = null;
  private loadedMap: LoadedMap | null = null;
  private controller: FirstPersonController | null = null;
  private weapon: WeaponSystem | null = null;
  private abilities: AbilitySystem | null = null;
  private readonly targets = new Map<string, BottleEntity>();

  private activeCharId: CharacterId = DEFAULT_CHARACTER_ID;
  private graphicsQuality: GraphicsQuality = loadSavedGraphicsQuality();
  private switchingChar = false;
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
    this.scene.clearColor = new Color4(0.64, 0.80, 0.94, 1.0);
    this.scene.ambientColor = new Color3(0.28, 0.27, 0.25);

    // Subtle warm sunlit atmospheric fog in the distance for depth & realism
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.78, 0.85, 0.90);
    this.scene.fogDensity = GRAPHICS_PRESETS[this.graphicsQuality].fogDensity;

    this.input = new InputManager(canvas);
    this.sound = new SoundFX();
    this.crackTextures = new CrackTextureFactory(this.scene);
    this.shatterSystem = new ShatterSystem(this.scene);

    const character = CHARACTERS[this.activeCharId];
    const netConfig = getNetworkConfig();
    this.hud = new HudOverlay(this.uiRoot, character, netConfig.offlineOnly, this.graphicsQuality);

    this.hud.onPlayClick = () => {
      this.sound.unlock();
      this.input.requestPointerLock();
    };
    this.hud.onSelectCharacter = (id) => {
      void this.switchCharacter(id);
    };
    this.hud.onSelectGraphics = (quality) => {
      this.applyGraphicsQuality(quality);
    };
    this.input.onPointerLockChange = (locked) => {
      this.hud.setPointerLocked(locked);
    };
    this.input.onAbilityKey = () => {
      if (this.playerAlive && this.controller && this.abilities) {
        this.abilities.trigger(this.controller.getBasePosition(), this.targets);
      }
    };
    this.input.onReloadKey = () => {
      this.weapon?.startReload();
    };
    this.input.onTestDamageKey = () => {
      if (this.playerAlive) {
        this.applyPlayerCrack(1, 'Self-Test');
      }
    };
    this.input.onSelectCharacter = (id) => {
      void this.switchCharacter(id);
    };

    window.addEventListener('resize', this.handleResize);
  }

  public async start(): Promise<void> {
    this.hud.setLoadingProgress(0.08, 'Setting up sunlit village sky & lighting...');

    // 1. Realistic Poly Haven Sky Dome (`sunflowers_puresky.jpg`, CC0) + warm daylight sun
    this.skyDome = new PhotoDome(
      'VillageSkyDome',
      `${import.meta.env.BASE_URL}assets/sky/sunflowers_puresky.jpg`,
      { resolution: 24, size: 650 },
      this.scene
    );
    this.skyDome.mesh.isPickable = false;
    this.skyDome.mesh.applyFog = false;

    const hemi = new HemisphericLight('VillageSkyLight', new Vector3(0.18, 1, 0.14), this.scene);
    hemi.intensity = 0.92;
    hemi.diffuse = new Color3(1.0, 0.97, 0.90);
    hemi.groundColor = new Color3(0.40, 0.36, 0.30);

    this.sunLight = new DirectionalLight('VillageSun', new Vector3(-0.42, -0.78, 0.38), this.scene);
    this.sunLight.position = new Vector3(70, 120, -65);
    this.sunLight.diffuse = new Color3(1.0, 0.93, 0.78);
    this.sunLight.intensity = 1.45;
    this.sunLight.shadowMinZ = 10;
    this.sunLight.shadowMaxZ = 340;

    const preset = GRAPHICS_PRESETS[this.graphicsQuality];
    this.shadowGenerator = new ShadowGenerator(preset.shadowMapSize, this.sunLight);
    this.shadowGenerator.usePercentageCloserFiltering = true;

    // 2. Initialize Havok WASM Physics
    this.hud.setLoadingProgress(0.18, 'Initializing Havok 3D Physics WASM...');
    const havokInstance = await HavokPhysics({
      locateFile: (file: string) => `${import.meta.env.BASE_URL}wasm/${file}`,
    });
    const havokPlugin = new HavokPlugin(true, havokInstance);
    this.scene.enablePhysics(new Vector3(0, -24, 0), havokPlugin);

    // 3. Load Detailed Realistic Village Square v2 (Draco GLB) with live progress bar!
    this.hud.setLoadingProgress(0.24, 'Downloading Village Square (PBR + Draco)...');
    const [map] = await Promise.all([
      loadArenaMap(
        this.scene,
        'assets/models/maps/village_square.glb',
        this.shadowGenerator,
        (frac) => {
          this.hud.setLoadingProgress(0.24 + frac * 0.56, `Loading Village Square... ${Math.round(frac * 100)}%`);
        }
      ),
      this.shatterSystem.preloadTemplates(),
    ]);
    this.loadedMap = map;

    // 4. Spawn Player Controller at South Hamlet Gate Spawn facing straight down Main Cobble Avenue
    this.hud.setLoadingProgress(0.84, 'Spawning bottle characters...');
    const character = CHARACTERS[this.activeCharId];
    const primarySpawn = map.spawns[0];
    this.controller = new FirstPersonController(
      this.scene,
      this.input,
      character,
      primarySpawn.position,
      primarySpawn.yaw
    );
    this.shatterSystem.spawnCrateDropEffect(primarySpawn.position);

    const playerBody = await loadBottleModel(this.scene, character, 'Player_Bottle', this.shadowGenerator);
    this.controller.attachBodyModel(playerBody);

    // 5. Wire Weapon & Ability Systems
    this.weapon = new WeaponSystem(
      this.scene,
      this.controller.camera,
      this.controller.viewModel,
      this.shatterSystem,
      this.sound,
      character
    );
    this.weapon.onFired = (strength) => this.controller?.addScreenShake(0.012 * strength);
    this.weapon.onHit = (result) => {
      this.hud.showHitFeedback(result);
      if (result.shattered) this.controller?.addScreenShake(0.045);
    };

    this.abilities = new AbilitySystem(
      this.scene,
      this.controller.camera,
      this.shatterSystem,
      this.sound,
      character
    );
    this.abilities.onBoostUpward = (vy) => this.controller?.applyVerticalBoost(vy);
    this.abilities.onScreenShake = (amt) => this.controller?.addScreenShake(amt);
    this.abilities.onStatusToast = (msg) => this.hud.showToast(msg);
    this.abilities.onAbilityHit = (res) => this.hud.showHitFeedback(res);

    // 6. Spawn all 6 stylized glass-refraction Bottle Characters across Village Square v2!
    //    (Note: Blender (x, y) -> Babylon (-x, -z) via glTF __root__; spawn raycast snaps each onto exact terrain height!)
    const targetSpecs: { id: string; charId: CharacterId; name: string; x: number; z: number; yOverride?: number; axis: Vector3; amp: number; spd: number; fires?: boolean }[] = [
      {
        id: 'target_soda_southave',
        charId: 'soda',
        name: 'Soda Gatekeeper (3)',
        x: 2.0, z: 86.0, axis: new Vector3(1, 0, 0), amp: 4.5, spd: 1.2,
      },
      {
        id: 'target_milk_fountain',
        charId: 'milk',
        name: 'Milk Tank (4)',
        x: 0.0, z: 12.0, axis: new Vector3(1, 0, 0), amp: 5.0, spd: 0.85, fires: true,
      },
      {
        id: 'target_hotsauce_bakery',
        charId: 'hot_sauce',
        name: 'Hot Sauce Brawler (3)',
        x: 20.0, z: 36.0, axis: new Vector3(0, 0, 1), amp: 4.2, spd: 1.25,
      },
      {
        id: 'target_wine_belltower',
        charId: 'wine',
        name: 'Bell Tower Sniper (2)',
        x: 54.5, z: -14.5, yOverride: 13.8, axis: new Vector3(0, 0, 1), amp: 2.0, spd: 0.8,
      },
      {
        id: 'target_perfume_bridge',
        charId: 'perfume',
        name: 'River Bridge Dash (2)',
        x: -72.0, z: 0.0, yOverride: 0.7, axis: new Vector3(1, 0, 0), amp: 5.5, spd: 1.7,
      },
      {
        id: 'target_message_north',
        charId: 'message',
        name: 'North Market Scout (3)',
        x: -4.0, z: -38.0, axis: new Vector3(1, 0, 0), amp: 5.0, spd: 1.35, fires: true,
      },
    ];

    for (const spec of targetSpecs) {
      const groundY = spec.yOverride !== undefined ? spec.yOverride : this.sampleTerrainY(spec.x, spec.z);
      const patrol: TargetPatrolConfig = {
        homePos: new Vector3(spec.x, groundY, spec.z),
        patrolAxis: spec.axis,
        patrolAmplitude: spec.amp,
        patrolSpeed: spec.spd,
        firesBack: spec.fires,
      };
      const entity = await BottleEntity.create(
        spec.id,
        spec.name,
        this.scene,
        CHARACTERS[spec.charId],
        this.crackTextures,
        this.shatterSystem,
        patrol,
        this.shadowGenerator
      );
      this.targets.set(spec.id, entity);
    }

    // Apply initial graphics preset (Low / Medium / High)
    this.applyGraphicsQuality(this.graphicsQuality);
    this.hud.setLoadingProgress(1, 'Village Square ready!');
    window.setTimeout(() => this.hud.hideLoadingScreen(), 220);

    // 7. Main 60 FPS Loop with 10Hz LOD prop culling
    this.scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(this.engine.getDeltaTime() / 1000, 0.05);
      this.elapsedSeconds += dt;

      this.shatterSystem.update(dt);
      this.updatePlayerHealthAndRespawn(dt);

      if (this.controller && this.weapon && this.abilities) {
        const telemetry = this.controller.update(dt);
        const ammoState = this.weapon.update(
          dt,
          this.input.isFiring(),
          this.playerAlive && this.input.isPointerLocked(),
          this.targets
        );
        const abilityState = this.abilities.update(dt, this.targets);

        // Distance-cull tiny decorative props (grass tufts, ivy, flower boxes, distant window trim)
        const cullDist = GRAPHICS_PRESETS[this.graphicsQuality].detailCullDistance;
        this.loadedMap?.updateLodCulling(telemetry.position, cullDist);

        this.hud.updateTelemetry(this.engine.getFps(), telemetry);
        this.hud.updateAmmo(ammoState);
        this.hud.updateAbility(abilityState);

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

  private sampleTerrainY(x: number, z: number): number {
    const ray = new Ray(new Vector3(x, 35, z), new Vector3(0, -1, 0), 60);
    const hit = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
    return hit?.hit && hit.pickedPoint ? hit.pickedPoint.y : 0.2;
  }

  /** Dynamically applies Low / Medium / High performance & visual fidelity preset. */
  public applyGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;
    saveGraphicsQuality(quality);
    const preset = GRAPHICS_PRESETS[quality];

    this.engine.setHardwareScalingLevel(preset.hardwareScaling);
    this.scene.fogDensity = preset.fogDensity;
    this.loadedMap?.setShadowsEnabled(preset.shadowsEnabled);
    if (this.sunLight) {
      this.sunLight.shadowEnabled = preset.shadowsEnabled;
    }

    // Toggle expensive glass refraction on High vs sleek glossy clearcoat glass on Low/Med
    for (const mat of this.scene.materials) {
      if (mat instanceof PBRMaterial && mat.name.includes('Glass')) {
        mat.subSurface.isRefractionEnabled = preset.glassRefraction;
      }
    }
    this.hud.showToast(`Graphics Quality: ${preset.label}`);
  }

  public async switchCharacter(id: CharacterId): Promise<void> {
    if (id === this.activeCharId || this.switchingChar) return;
    this.switchingChar = true;
    try {
      this.activeCharId = id;
      const char = CHARACTERS[id];

      this.playerCracks = 0;
      this.playerTimeSinceHit = 0;
      this.playerHealTimer = 0;

      this.controller?.setCharacter(char);
      this.weapon?.setCharacter(char);
      this.abilities?.setCharacter(char);
      this.hud.setCharacter(char);
      this.hud.showToast(`Switched to ${char.name} — [E] ${char.ability.name}`);

      if (this.controller) {
        const body = await loadBottleModel(
          this.scene,
          char,
          `Player_Bottle_${char.id}`,
          this.shadowGenerator ?? undefined
        );
        this.controller.attachBodyModel(body);
      }
    } finally {
      this.switchingChar = false;
    }
  }

  private handleIncomingPracticeShot(from: Vector3, playerEyePos: Vector3, attackerName: string): void {
    if (!this.playerAlive) return;
    if (this.abilities?.isLineObscuredByCloud(from, playerEyePos)) return;

    const toPlayer = playerEyePos.subtract(from);
    const dist = toPlayer.length();
    if (dist < 0.5) return;

    const dir = toPlayer.scale(1 / dist);
    const ray = new Ray(from, dir, dist - 0.5);
    const blocked = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
    if (blocked?.hit) return;

    const hitPlayer = Math.random() < 0.42;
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
    if (this.abilities?.tryBlockIncomingHit()) {
      this.controller?.addScreenShake(0.025);
      return;
    }

    const char = CHARACTERS[this.activeCharId];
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
    this.abilities?.dispose();
    this.loadedMap?.dispose();
    this.skyDome?.dispose();
    for (const t of this.targets.values()) t.dispose();
    this.shatterSystem.dispose();
    this.crackTextures.dispose();
    this.input.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
