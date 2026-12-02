/**
 * Core Babylon.js + Havok Game Engine bootstrap for Shatter Shot (Phase 3).
 *
 * Orchestrates:
 *  - Village Square Draco greybox map
 *  - All 6 distinct playable bottle characters (live switching via menu or keys 1-6)
 *  - All 6 signature weapons & E special abilities
 *  - Full 6-bottle practice cast patrolling Village Square so every silhouette is readable at a glance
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
import { CHARACTERS, CharacterId, DAMAGE_RULES, DEFAULT_CHARACTER_ID } from '../config/characters';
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

  private shadowGenerator: ShadowGenerator | null = null;
  private loadedMap: LoadedMap | null = null;
  private controller: FirstPersonController | null = null;
  private weapon: WeaponSystem | null = null;
  private abilities: AbilitySystem | null = null;
  private readonly targets = new Map<string, BottleEntity>();

  private activeCharId: CharacterId = DEFAULT_CHARACTER_ID;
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
    this.scene.clearColor = new Color4(0.54, 0.80, 0.98, 1.0);
    this.scene.ambientColor = new Color3(0.28, 0.27, 0.25);

    this.input = new InputManager(canvas);
    this.sound = new SoundFX();
    this.crackTextures = new CrackTextureFactory(this.scene);
    this.shatterSystem = new ShatterSystem(this.scene);

    const character = CHARACTERS[this.activeCharId];
    const netConfig = getNetworkConfig();
    this.hud = new HudOverlay(this.uiRoot, character, netConfig.offlineOnly);

    this.hud.onPlayClick = () => {
      this.sound.unlock();
      this.input.requestPointerLock();
    };
    this.hud.onSelectCharacter = (id) => {
      void this.switchCharacter(id);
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
    // 1. Warm daytime village sunlight
    const hemi = new HemisphericLight('VillageSkyLight', new Vector3(0.15, 1, 0.1), this.scene);
    hemi.intensity = 0.85;
    hemi.diffuse = new Color3(1.0, 0.98, 0.93);
    hemi.groundColor = new Color3(0.42, 0.38, 0.32);

    const sun = new DirectionalLight('VillageSun', new Vector3(-0.45, -0.82, 0.35), this.scene);
    sun.position = new Vector3(28, 42, -22);
    sun.diffuse = new Color3(1.0, 0.94, 0.82);
    sun.intensity = 1.2;

    this.shadowGenerator = new ShadowGenerator(1024, sun);
    this.shadowGenerator.usePercentageCloserFiltering = true;

    // 2. Initialize Havok WASM Physics
    const havokInstance = await HavokPhysics({
      locateFile: (file: string) => `${import.meta.env.BASE_URL}wasm/${file}`,
    });
    const havokPlugin = new HavokPlugin(true, havokInstance);
    this.scene.enablePhysics(new Vector3(0, -24, 0), havokPlugin);

    // 3. Load Village Square Greybox (Draco GLB) & Shattered template
    const [map] = await Promise.all([
      loadArenaMap(this.scene, 'assets/models/maps/village_square_greybox.glb', this.shadowGenerator),
      this.shatterSystem.preloadTemplates(),
    ]);
    this.loadedMap = map;

    // 4. Spawn Player Controller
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
    this.weapon.onFired = (strength) => {
      this.controller?.addScreenShake(0.012 * strength);
    };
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

    // 6. Spawn all 6 distinct Bottle Characters across Village Square so players can
    //    test fighting every silhouette, crack limit (2/3/4), and height!
    const targetSpecs: { id: string; charId: CharacterId; name: string; patrol: TargetPatrolConfig }[] = [
      {
        id: 'target_milk_fountain',
        charId: 'milk',
        name: 'Milk Tank (4 Cracks)',
        patrol: { homePos: new Vector3(0, 0, 5.4), patrolAxis: new Vector3(1, 0, 0), patrolAmplitude: 2.5, patrolSpeed: 0.85 },
      },
      {
        id: 'target_soda_plaza',
        charId: 'soda',
        name: 'Soda Pop (3 Cracks)',
        patrol: { homePos: new Vector3(0, 0, -5.8), patrolAxis: new Vector3(1, 0, 0), patrolAmplitude: 3.0, patrolSpeed: 1.3, firesBack: true },
      },
      {
        id: 'target_hotsauce_stall',
        charId: 'hot_sauce',
        name: 'Hot Sauce (3 Cracks)',
        patrol: { homePos: new Vector3(7.6, 0, 1.5), patrolAxis: new Vector3(0, 0, 1), patrolAmplitude: 2.3, patrolSpeed: 1.25 },
      },
      {
        id: 'target_message_well',
        charId: 'message',
        name: 'Message Scout (3 Cracks)',
        patrol: { homePos: new Vector3(-16.5, 0, -4.0), patrolAxis: new Vector3(0, 0, 1), patrolAmplitude: 2.5, patrolSpeed: 1.35, firesBack: true },
      },
      {
        id: 'target_wine_tower',
        charId: 'wine',
        name: 'Wine Sniper (2 Cracks)',
        patrol: { homePos: new Vector3(21.6, 4.2, 0.0), patrolAxis: new Vector3(0, 0, 1), patrolAmplitude: 1.4, patrolSpeed: 0.85 },
      },
      {
        id: 'target_perfume_balcony',
        charId: 'perfume',
        name: 'Perfume Dash (2 Cracks)',
        patrol: { homePos: new Vector3(-21.8, 2.6, 0.0), patrolAxis: new Vector3(0, 0, 1), patrolAmplitude: 3.6, patrolSpeed: 1.75 },
      },
    ];

    for (const spec of targetSpecs) {
      const entity = await BottleEntity.create(
        spec.id,
        spec.name,
        this.scene,
        CHARACTERS[spec.charId],
        this.crackTextures,
        this.shatterSystem,
        spec.patrol,
        this.shadowGenerator
      );
      this.targets.set(spec.id, entity);
    }

    // 7. Main 60 FPS Loop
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

  /** Hot-swap the player's active bottle character cleanly (from menu or keys 1-6). */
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
    // Perfume's Cloud smoke screen blinds enemy line-of-sight!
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
    // Milk Bottle's Pasteurize shield blocks up to 2 hits!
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
    for (const t of this.targets.values()) t.dispose();
    this.shatterSystem.dispose();
    this.crackTextures.dispose();
    this.input.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
