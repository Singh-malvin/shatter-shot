/**
 * Core Babylon.js + Havok Game Engine bootstrap for Shatter Shot (Phase 5: Bots & Game Modes).
 *
 * Orchestrates:
 *  - Realistic 280m x 240m Village Square v2 (Poly Haven CC0 PBR, Draco GLB)
 *  - 3 playable offline-ready modes: Bot Practice, Free-for-All (25), Team Deathmatch (Glass vs Plastic 25)
 *  - Autonomous street-navigating AI bottle bots (roam, flank, strafe, duel, retreat-to-heal)
 *  - Slow-motion final shatter climax, live Tab Scoreboard, and Low/Medium/High graphics presets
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
import {
  CHARACTER_ORDER,
  CHARACTERS,
  CharacterId,
  DAMAGE_RULES,
  DEFAULT_CHARACTER_ID,
} from '../config/characters';
import { GAME_MODES, GameModeId, TeamId } from '../config/gameModes';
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
import { MatchManager } from './MatchManager';
import { loadArenaMap, LoadedMap } from '../maps/MapLoader';
import { loadBottleModel } from '../characters/BottleViewModel';
import { BottleEntity, HitResult } from '../characters/BottleEntity';
import { AbilitySystem } from '../characters/AbilitySystem';
import { BotController } from '../ai/BotController';
import { CrackTextureFactory } from '../effects/CrackTextureFactory';
import { ShatterSystem } from '../effects/ShatterSystem';
import { SoundFX } from '../effects/SoundFX';
import { HudOverlay } from '../ui/HudOverlay';

const BOT_NAMES = [
  'FizzKid',
  'CorkShot',
  'ChiliPop',
  'DairyTank',
  'MistDash',
  'SeaScroll',
  'Glassjaw',
  'CapCracker',
];

export class GameEngine {
  private readonly uiRoot: HTMLElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly input: InputManager;
  private readonly sound: SoundFX;
  private readonly crackTextures: CrackTextureFactory;
  private readonly shatterSystem: ShatterSystem;
  private readonly match: MatchManager;
  private readonly hud: HudOverlay;

  private sunLight: DirectionalLight | null = null;
  private shadowGenerator: ShadowGenerator | null = null;
  private skyDome: PhotoDome | null = null;
  private loadedMap: LoadedMap | null = null;
  private controller: FirstPersonController | null = null;
  private weapon: WeaponSystem | null = null;
  private abilities: AbilitySystem | null = null;
  private botController: BotController | null = null;
  private readonly bots = new Map<string, BottleEntity>();

  private activeCharId: CharacterId = DEFAULT_CHARACTER_ID;
  private activeModeId: GameModeId = 'tdm';
  private playerTeam: TeamId = 'glass';
  private graphicsQuality: GraphicsQuality = loadSavedGraphicsQuality();
  private switchingChar = false;
  private matchOverShown = false;

  private playerCracks = 0;
  private playerAlive = true;
  private playerTimeSinceHit = 0;
  private playerHealTimer = 0;
  private playerRespawnTimer = 0;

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

    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.78, 0.85, 0.90);
    this.scene.fogDensity = GRAPHICS_PRESETS[this.graphicsQuality].fogDensity;

    this.input = new InputManager(canvas);
    this.sound = new SoundFX();
    this.crackTextures = new CrackTextureFactory(this.scene);
    this.shatterSystem = new ShatterSystem(this.scene);
    this.match = new MatchManager(this.activeModeId);

    const character = CHARACTERS[this.activeCharId];
    const netConfig = getNetworkConfig();
    this.hud = new HudOverlay(
      this.uiRoot,
      character,
      netConfig.offlineOnly,
      this.activeModeId,
      this.graphicsQuality
    );

    this.hud.onPlayClick = () => {
      this.sound.unlock();
      this.input.requestPointerLock();
    };
    this.hud.onSelectCharacter = (id) => {
      void this.switchCharacter(id);
    };
    this.hud.onSelectMode = (modeId) => {
      void this.startMatch(modeId);
    };
    this.hud.onSelectGraphics = (quality) => {
      this.applyGraphicsQuality(quality);
    };
    this.hud.onPlayAgain = () => {
      void this.startMatch(this.activeModeId).then(() => {
        this.input.requestPointerLock();
      });
    };

    this.input.onPointerLockChange = (locked) => {
      this.hud.setPointerLocked(locked);
    };
    this.input.onAbilityKey = () => {
      if (this.playerAlive && !this.match.isFinished() && this.controller && this.abilities) {
        this.abilities.trigger(this.controller.getBasePosition(), this.bots, this.playerTeam);
      }
    };
    this.input.onReloadKey = () => {
      this.weapon?.startReload();
    };
    this.input.onTestDamageKey = () => {
      if (this.playerAlive) {
        this.applyPlayerCrack(1, false, null, 'Self-Test');
      }
    };
    this.input.onSelectCharacter = (id) => {
      void this.switchCharacter(id);
    };

    window.addEventListener('resize', this.handleResize);
  }

  public async start(): Promise<void> {
    this.hud.setLoadingProgress(0.08, 'Setting up sunlit village sky & lighting...');

    // 1. Poly Haven Sky Dome + Daylight Sun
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

    // 2. Havok WASM Physics
    this.hud.setLoadingProgress(0.18, 'Initializing Havok 3D Physics WASM...');
    const havokInstance = await HavokPhysics({
      locateFile: (file: string) => `${import.meta.env.BASE_URL}wasm/${file}`,
    });
    const havokPlugin = new HavokPlugin(true, havokInstance);
    this.scene.enablePhysics(new Vector3(0, -24, 0), havokPlugin);

    // 3. Load Village Square v2 PBR Draco GLB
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
    this.botController = new BotController(this.scene, this.shatterSystem, map.spawns);

    // 4. Spawn Player Controller
    this.hud.setLoadingProgress(0.84, 'Spawning AI bottle roster...');
    const character = CHARACTERS[this.activeCharId];
    const primarySpawn = map.spawns[0];
    this.controller = new FirstPersonController(
      this.scene,
      this.input,
      character,
      primarySpawn.position,
      primarySpawn.yaw
    );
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
    this.weapon.onHit = (result) => this.handlePlayerHitEnemy(result);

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
    this.abilities.onAbilityHit = (res) => this.handlePlayerHitEnemy(res);

    // 6. Start default match (Team Deathmatch 4v4 Glass vs Plastic!)
    await this.startMatch(this.activeModeId);

    this.applyGraphicsQuality(this.graphicsQuality);
    this.hud.setLoadingProgress(1, 'Ready!');
    window.setTimeout(() => this.hud.hideLoadingScreen(), 200);

    // 7. Main 60 FPS Loop (with dramatic slow-motion final shatter!)
    this.scene.onBeforeRenderObservable.add(() => {
      const realDt = Math.min(this.engine.getDeltaTime() / 1000, 0.05);
      const timeScale = this.match.update(realDt);
      const dt = realDt * timeScale;

      this.hud.setSlowMoVisible(this.match.isSlowMotion());

      // Reveal Match Over screen once slow-motion climax completes
      if (this.match.isFinished() && !this.match.isSlowMotion() && !this.matchOverShown) {
        this.matchOverShown = true;
        document.exitPointerLock?.();
        this.hud.showMatchOver(this.match.getSnapshot());
      }

      this.shatterSystem.update(dt);
      this.updatePlayerHealthAndRespawn(dt);

      if (this.controller && this.weapon && this.abilities) {
        const telemetry = this.controller.update(dt);
        const canFight = this.playerAlive && this.input.isPointerLocked() && !this.match.isFinished();

        const ammoState = this.weapon.update(
          dt,
          this.input.isFiring(),
          canFight,
          this.bots,
          this.playerTeam
        );
        const abilityState = this.abilities.update(dt, this.bots, this.playerTeam);

        // Update autonomous AI bottle bots (roaming, dueling, strafing, bot-vs-bot shatters!)
        if (!this.match.isFinished() || this.match.isSlowMotion()) {
          this.botController?.update(dt, this.bots, {
            isLineObscuredByCloud: (a, b) => this.abilities?.isLineObscuredByCloud(a, b) ?? false,
            getPlayerState: () => ({
              alive: this.playerAlive,
              pos: this.controller!.getBasePosition(),
              eyePos: this.controller!.camera.globalPosition,
              team: this.playerTeam,
            }),
            onBotHitPlayer: (cracks, isCap, attackerId, attackerName) => {
              this.applyPlayerCrack(cracks, isCap, attackerId, attackerName);
            },
            onBotShatteredBot: (res, attackerName) => {
              this.handleBotShatteredBot(res, attackerName);
            },
          });
        }

        const cullDist = GRAPHICS_PRESETS[this.graphicsQuality].detailCullDistance;
        this.loadedMap?.updateLodCulling(telemetry.position, cullDist);

        this.hud.updateTelemetry(this.engine.getFps(), telemetry);
        this.hud.updateAmmo(ammoState);
        this.hud.updateAbility(abilityState);
        this.hud.updateMatchHud(this.match.getSnapshot(), this.input.isScoreboardHeld());
      }
    });

    this.engine.runRenderLoop(() => {
      this.scene.render();
    });
  }

  /** Cleanly initializes or restarts Bot Practice, FFA (25), or TDM (Glass vs Plastic 25). */
  public async startMatch(modeId: GameModeId): Promise<void> {
    this.activeModeId = modeId;
    const mode = GAME_MODES[modeId];
    this.playerTeam = mode.teamBased ? 'glass' : 'none';
    this.matchOverShown = false;
    this.hud.hideMatchOver();
    this.match.reset(modeId);

    // Clear existing bots
    for (const bot of this.bots.values()) {
      bot.dispose();
    }
    this.bots.clear();
    this.botController?.clear();

    // Register local player
    this.match.registerCombatant('player', 'You', this.activeCharId, this.playerTeam, true);
    this.respawnPlayer();

    // Spawn AI bots across Village Square's lanes (balanced 3 Glass + 4 Plastic in TDM for 4v4!)
    const initialSpots: [number, number][] = [
      [0, 16],       // Market Square South
      [0, -16],      // Market Square North
      [44, -2],      // St. Cork's Church Steps
      [-50, 0],      // East Promenade Bridge
      [2, 58],       // South Cobble Ave
      [-3, -58],     // North Cobble Ave
      [-86, 0],      // Across Arched Stone Bridge
    ];

    for (let i = 0; i < mode.botCount; i++) {
      const charId = CHARACTER_ORDER[i % CHARACTER_ORDER.length];
      const botId = `bot_${i + 1}`;
      const botName = BOT_NAMES[i % BOT_NAMES.length];
      const team: TeamId = mode.teamBased ? (i < 3 ? 'glass' : 'plastic') : 'none';

      const [sx, sz] = initialSpots[i % initialSpots.length];
      const sy = this.sampleTerrainY(sx, sz);
      const startPos = new Vector3(sx, sy, sz);

      const entity = await BottleEntity.create(
        botId,
        botName,
        team,
        this.scene,
        CHARACTERS[charId],
        this.crackTextures,
        this.shatterSystem,
        startPos,
        this.shadowGenerator ?? undefined
      );

      this.bots.set(botId, entity);
      this.botController?.addBot(entity);
      this.match.registerCombatant(botId, botName, charId, team, false);
    }

    this.hud.showToast(
      mode.teamBased
        ? 'TDM Started: You are on TEAM GLASS (Cyan)!'
        : `${mode.name} Started!`
    );
  }

  private handlePlayerHitEnemy(result: HitResult): void {
    this.hud.showHitFeedback(result);
    if (result.shattered) {
      this.controller?.addScreenShake(0.045);
      const ended = this.match.recordShatter('player', result.targetId, result.isCapShot);
      if (ended) {
        this.sound.playCapShot();
      }
    }
  }

  private handleBotShatteredBot(result: HitResult, attackerName: string): void {
    this.hud.pushKillFeed(
      `${attackerName} shattered ${result.targetName}${result.isCapShot ? ' (CAP!)' : ''}`,
      result.isCapShot
    );
    this.match.recordShatter(result.attackerId, result.targetId, result.isCapShot);
  }

  private sampleTerrainY(x: number, z: number): number {
    const ray = new Ray(new Vector3(x, 35, z), new Vector3(0, -1, 0), 60);
    const hit = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
    return hit?.hit && hit.pickedPoint ? hit.pickedPoint.y : 0.2;
  }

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

      this.match.updateCharacter('player', id);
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

  private applyPlayerCrack(
    amount: number,
    isCapShot: boolean,
    attackerId: string | null,
    sourceName: string
  ): void {
    if (!this.playerAlive || this.match.isFinished()) return;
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
      this.hud.pushKillFeed(`${sourceName} shattered you${isCapShot ? ' (CAP!)' : ''}!`, isCapShot);
      this.match.recordShatter(attackerId, 'player', isCapShot);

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
      if (this.playerRespawnTimer <= 0 && !this.match.isFinished()) {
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
      const pool =
        this.playerTeam === 'glass'
          ? this.loadedMap.spawns.filter((s) => s.name.includes('SOUTH'))
          : this.loadedMap.spawns;
      const list = pool.length > 0 ? pool : this.loadedMap.spawns;
      const spawn = list[Math.floor(Math.random() * list.length)];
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
    for (const b of this.bots.values()) b.dispose();
    this.shatterSystem.dispose();
    this.crackTextures.dispose();
    this.input.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
