/**
 * Core Babylon.js + Havok Game Engine bootstrap for Shatter Shot (Phase 6: Multiplayer + Offline Bots).
 *
 * Seamlessly supports BOTH:
 *  - Offline Mode (default on GitHub Pages with no server): full AI Bot Practice, FFA (25) & TDM (25)
 *  - Online Authoritative Multiplayer Mode (connects to `/server` via VITE_SERVER_URL, ?server=, or menu):
 *    20 Hz pose streaming, smooth remote bottle interpolation, and server-authoritative hit & shatter sync!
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
import { MatchManager, MatchSnapshot } from './MatchManager';
import { loadArenaMap, LoadedMap } from '../maps/MapLoader';
import { loadBottleModel } from '../characters/BottleViewModel';
import { BottleEntity, HitResult } from '../characters/BottleEntity';
import { AbilitySystem } from '../characters/AbilitySystem';
import { BotController } from '../ai/BotController';
import { CrackTextureFactory } from '../effects/CrackTextureFactory';
import { ShatterSystem } from '../effects/ShatterSystem';
import { SoundFX } from '../effects/SoundFX';
import { MultiplayerClient, NetPlayerState, WorldSnapshot } from '../networking/MultiplayerClient';
import { HudOverlay } from '../ui/HudOverlay';
import { MinimapBlip } from '../ui/Minimap';

const STORAGE_SENS_KEY = 'shatter_shot_sens';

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

interface RemoteBottleEntry {
  entity: BottleEntity;
  characterId: CharacterId;
  targetPos: Vector3;
  currentPos: Vector3;
  targetYaw: number;
  currentYaw: number;
}

export class GameEngine {
  private readonly uiRoot: HTMLElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly input: InputManager;
  private readonly sound: SoundFX;
  private readonly crackTextures: CrackTextureFactory;
  private readonly shatterSystem: ShatterSystem;
  private readonly match: MatchManager;
  private readonly net: MultiplayerClient;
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

  // Online multiplayer state
  private onlineMode = false;
  private latestServerSnapshot: WorldSnapshot | null = null;
  private readonly remotePlayers = new Map<string, RemoteBottleEntry>();
  private readonly pendingRemoteSpawns = new Set<string>();
  private poseSendAccum = 0;

  private activeCharId: CharacterId = DEFAULT_CHARACTER_ID;
  private activeModeId: GameModeId = 'tdm';
  private playerTeam: TeamId = 'glass';
  private graphicsQuality: GraphicsQuality = loadSavedGraphicsQuality();
  private mouseSensitivity = 1.0;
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
    this.net = new MultiplayerClient();

    try {
      const savedSens = window.localStorage.getItem(STORAGE_SENS_KEY);
      if (savedSens !== null) {
        const parsed = Number(savedSens);
        if (Number.isFinite(parsed)) this.mouseSensitivity = Math.max(0.4, Math.min(2.2, parsed));
      }
    } catch {
      // Ignore storage access errors
    }

    const character = CHARACTERS[this.activeCharId];
    const netConfig = getNetworkConfig();
    this.hud = new HudOverlay(
      this.uiRoot,
      character,
      netConfig.serverUrl,
      this.activeModeId,
      this.graphicsQuality,
      {
        volume: this.sound.getVolume(),
        muted: this.sound.isMuted(),
        sensitivity: this.mouseSensitivity,
      }
    );

    this.bindUiCallbacks();
    this.bindNetworkCallbacks();
    window.addEventListener('resize', this.handleResize);
  }

  private bindUiCallbacks(): void {
    this.hud.onPlayClick = () => {
      this.sound.unlock();
      this.input.requestPointerLock();
    };
    this.hud.onSelectCharacter = (id) => {
      void this.switchCharacter(id);
    };
    this.hud.onSelectMode = (modeId) => {
      if (this.onlineMode) {
        this.disconnectOnline();
      }
      void this.startOfflineMatch(modeId);
    };
    this.hud.onSelectGraphics = (quality) => {
      this.applyGraphicsQuality(quality);
    };
    this.hud.onVolumeChange = (vol) => {
      this.sound.setVolume(vol);
    };
    this.hud.onMuteToggle = (muted) => {
      this.sound.setMuted(muted);
    };
    this.hud.onSensitivityChange = (mult) => {
      this.mouseSensitivity = Math.max(0.4, Math.min(2.2, mult));
      this.controller?.setMouseSensitivity(this.mouseSensitivity);
      try {
        window.localStorage.setItem(STORAGE_SENS_KEY, String(this.mouseSensitivity));
      } catch {
        // Ignore storage errors
      }
    };
    this.hud.onPlayAgain = () => {
      if (this.onlineMode) {
        this.hud.hideMatchOver();
        this.input.requestPointerLock();
      } else {
        void this.startOfflineMatch(this.activeModeId).then(() => {
          this.input.requestPointerLock();
        });
      }
    };
    this.hud.onConnectOnline = (serverUrl, playerName) => {
      void this.connectOnline(serverUrl, playerName);
    };
    this.hud.onDisconnectOnline = () => {
      this.disconnectOnline();
    };

    this.input.onPointerLockChange = (locked) => {
      this.hud.setPointerLocked(locked);
    };
    this.input.onAbilityKey = () => {
      if (!this.playerAlive || !this.controller || !this.abilities) return;
      if (!this.onlineMode && this.match.isFinished()) return;

      const char = CHARACTERS[this.activeCharId];
      const castTargets = this.onlineMode ? this.getRemoteBottleMap() : this.bots;
      const didTrigger = this.abilities.trigger(this.controller.getBasePosition(), castTargets, this.playerTeam);
      if (didTrigger && this.onlineMode) {
        this.net.sendAbility(char.ability.id);
        if (char.ability.id === 'uncork') {
          const origin = this.controller.camera.globalPosition;
          const dir = this.controller.camera.getForwardRay(100).direction.normalize();
          this.net.sendFire(
            { x: origin.x, y: origin.y, z: origin.z },
            { x: dir.x, y: dir.y, z: dir.z },
            100,
            true
          );
        }
      }
    };
    this.input.onReloadKey = () => {
      this.weapon?.startReload();
    };
    this.input.onTestDamageKey = () => {
      if (this.playerAlive && !this.onlineMode) {
        this.applyPlayerCrack(1, false, null, 'Self-Test');
      }
    };
    this.input.onSelectCharacter = (id) => {
      void this.switchCharacter(id);
    };
  }

  private bindNetworkCallbacks(): void {
    this.net.onConnectionChange = (connected, msg) => {
      if (!connected && this.onlineMode) {
        this.onlineMode = false;
        this.clearRemotePlayers();
        if (this.weapon) this.weapon.onOnlineFireRay = undefined;
        this.hud.setOnlineStatus(false, msg);
        this.hud.showToast('Disconnected — switched back to Offline Bots');
        void this.startOfflineMatch(this.activeModeId);
      }
    };

    this.net.onWorldSnapshot = (snap) => {
      this.latestServerSnapshot = snap;
      this.syncRemotePlayersFromSnapshot(snap);
      this.hud.setOnlineStatus(true, `Online · ${snap.players.length} in room`, this.net.pingMs);

      const me = snap.players.find((p) => p.id === this.net.localPlayerId);
      if (me) {
        this.playerTeam = me.team;
        this.playerCracks = me.cracks;
        this.playerAlive = me.alive;
        this.hud.updatePlayerCracks(me.cracks, false);
      }
    };

    this.net.onTracer = (evt) => {
      if (evt.shooterId === this.net.localPlayerId) return;
      this.shatterSystem.spawnBubbleTracer(
        new Vector3(evt.start.x, evt.start.y, evt.start.z),
        new Vector3(evt.end.x, evt.end.y, evt.end.z),
        evt.color
      );
    };

    this.net.onHit = (evt) => {
      if (evt.attackerId === this.net.localPlayerId) {
        if (evt.shattered) this.sound.playShatter();
        else if (evt.isCapShot) this.sound.playCapShot();
        else this.sound.playBodyCrack();

        this.hud.showHitFeedback({
          appliedCracks: evt.appliedCracks,
          totalCracks: evt.totalCracks,
          crackLimit: evt.crackLimit,
          isCapShot: evt.isCapShot,
          shattered: evt.shattered,
          targetId: evt.victimId,
          targetName: evt.victimName,
          attackerId: evt.attackerId,
        });
      } else if (evt.victimId === this.net.localPlayerId && !evt.shattered) {
        this.sound.playBodyCrack();
        this.controller?.addScreenShake(0.06);
      }
    };

    this.net.onShatter = (evt) => {
      const victimGlass =
        evt.victimId === this.net.localPlayerId
          ? CHARACTERS[this.activeCharId].glassColor
          : this.remotePlayers.get(evt.victimId)?.entity.config.glassColor ?? '#5efce8';
      this.shatterSystem.triggerShatter(
        new Vector3(evt.pos.x, evt.pos.y, evt.pos.z),
        evt.liquidColor,
        new Vector3(evt.shotDir.x, evt.shotDir.y, evt.shotDir.z),
        victimGlass
      );
      if (evt.victimId === this.net.localPlayerId) {
        this.playerAlive = false;
        this.playerRespawnTimer = DAMAGE_RULES.respawnDelaySeconds;
        this.sound.playShatter();
        this.hud.setRespawnCountdown(this.playerRespawnTimer);
        this.controller?.setFrozen(true);
      }
      if (evt.attackerId !== this.net.localPlayerId) {
        this.hud.pushKillFeed(
          `${evt.attackerName} shattered ${evt.victimName}${evt.isCapShot ? ' (CAP!)' : ''}`,
          evt.isCapShot
        );
      }
    };

    this.net.onShieldBlock = (evt) => {
      if (evt.victimId === this.net.localPlayerId) {
        this.sound.playShieldBlock();
        this.hud.showToast(`Pasteurize blocked hit! (${evt.remainingCharges} left)`);
      }
    };

    this.net.onRespawn = (sp) => {
      this.playerAlive = true;
      this.playerCracks = 0;
      this.hud.setRespawnCountdown(null);
      this.hud.updatePlayerCracks(0, false);
      this.weapon?.resetMagazine();
      const pos = new Vector3(sp.x, this.sampleTerrainY(sp.x, sp.z) + 1.0, sp.z);
      this.controller?.teleport(pos, sp.yaw);
      this.controller?.setFrozen(false);
      this.shatterSystem.spawnCrateDropEffect(pos);
      this.sound.playCrateDrop();
    };
  }

  public async connectOnline(serverUrl: string, playerName: string): Promise<void> {
    try {
      const ack = await this.net.connect(serverUrl, playerName, this.activeCharId, this.activeModeId);
      this.onlineMode = true;
      this.playerTeam = ack.team;
      this.latestServerSnapshot = null;

      // Clear local AI bots when joining an online authoritative room
      for (const bot of this.bots.values()) bot.dispose();
      this.bots.clear();
      this.botController?.clear();

      if (this.weapon) {
        this.weapon.onOnlineFireRay = (origin, dir, maxDist) => {
          this.net.sendFire(
            { x: origin.x, y: origin.y, z: origin.z },
            { x: dir.x, y: dir.y, z: dir.z },
            maxDist,
            false
          );
        };
      }

      const spawnPos = new Vector3(ack.spawn.x, this.sampleTerrainY(ack.spawn.x, ack.spawn.z) + 1.0, ack.spawn.z);
      this.controller?.teleport(spawnPos, ack.spawn.yaw);
      this.controller?.setFrozen(false);
      this.shatterSystem.spawnCrateDropEffect(spawnPos);
      this.sound.playCrateDrop();

      this.hud.setOnlineStatus(true, `Joined ${ack.roomId} (${ack.team.toUpperCase()})`, this.net.pingMs);
      this.hud.showToast(`Connected Online! Room: ${ack.roomId}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection failed';
      this.hud.setOnlineStatus(false, msg);
      this.hud.showToast(msg);
    }
  }

  public disconnectOnline(): void {
    this.onlineMode = false;
    this.latestServerSnapshot = null;
    this.net.disconnect();
    this.clearRemotePlayers();
    if (this.weapon) this.weapon.onOnlineFireRay = undefined;
    this.hud.setOnlineStatus(false, 'Offline Bots Ready');
    void this.startOfflineMatch(this.activeModeId);
  }

  private clearRemotePlayers(): void {
    for (const entry of this.remotePlayers.values()) {
      entry.entity.dispose();
    }
    this.remotePlayers.clear();
    this.pendingRemoteSpawns.clear();
  }

  private getRemoteBottleMap(): Map<string, BottleEntity> {
    const map = new Map<string, BottleEntity>();
    for (const [id, entry] of this.remotePlayers) {
      map.set(id, entry.entity);
    }
    return map;
  }

  private syncRemotePlayersFromSnapshot(snap: WorldSnapshot): void {
    const seen = new Set<string>();
    for (const p of snap.players) {
      if (p.id === this.net.localPlayerId) continue;
      seen.add(p.id);
      const existing = this.remotePlayers.get(p.id);
      if (existing) {
        if (existing.characterId !== p.characterId) {
          existing.entity.dispose();
          this.remotePlayers.delete(p.id);
          void this.spawnRemoteBottle(p);
        } else {
          existing.targetPos.set(p.x, p.y, p.z);
          existing.targetYaw = p.yaw;
          existing.entity.syncAuthoritativeState(p.cracks, p.alive);
        }
      } else if (!this.pendingRemoteSpawns.has(p.id)) {
        void this.spawnRemoteBottle(p);
      }
    }

    for (const [id, entry] of this.remotePlayers) {
      if (!seen.has(id)) {
        entry.entity.dispose();
        this.remotePlayers.delete(id);
      }
    }
  }

  private async spawnRemoteBottle(p: NetPlayerState): Promise<void> {
    this.pendingRemoteSpawns.add(p.id);
    try {
      const startPos = new Vector3(p.x, p.y, p.z);
      const entity = await BottleEntity.create(
        p.id,
        p.name,
        p.team,
        this.scene,
        CHARACTERS[p.characterId],
        this.crackTextures,
        this.shatterSystem,
        startPos,
        this.shadowGenerator ?? undefined
      );
      entity.syncAuthoritativeState(p.cracks, p.alive);
      if (!this.onlineMode) {
        entity.dispose();
        return;
      }
      this.remotePlayers.set(p.id, {
        entity,
        characterId: p.characterId,
        targetPos: startPos.clone(),
        currentPos: startPos.clone(),
        targetYaw: p.yaw,
        currentYaw: p.yaw,
      });
    } finally {
      this.pendingRemoteSpawns.delete(p.id);
    }
  }

  public async start(): Promise<void> {
    this.hud.setLoadingProgress(0.08, 'Setting up sunlit village sky & lighting...');

    this.skyDome = new PhotoDome(
      'VillageSkyDome',
      `${import.meta.env.BASE_URL}assets/sky/sunflowers_puresky.jpg`,
      { resolution: 24, size: 650 },
      this.scene
    );
    this.skyDome.mesh.isPickable = false;
    this.skyDome.mesh.applyFog = false;

    const hemi = new HemisphericLight('VillageSkyLight', new Vector3(0.18, 1, 0.14), this.scene);
    hemi.intensity = 1.04;
    hemi.diffuse = new Color3(1.0, 0.97, 0.90);
    hemi.groundColor = new Color3(0.48, 0.45, 0.40);

    this.sunLight = new DirectionalLight('VillageSun', new Vector3(-0.42, -0.78, 0.38), this.scene);
    this.sunLight.position = new Vector3(70, 120, -65);
    this.sunLight.diffuse = new Color3(1.0, 0.93, 0.78);
    this.sunLight.intensity = 1.45;
    this.sunLight.shadowMinZ = 10;
    this.sunLight.shadowMaxZ = 340;

    const preset = GRAPHICS_PRESETS[this.graphicsQuality];
    this.shadowGenerator = new ShadowGenerator(preset.shadowMapSize, this.sunLight);
    this.shadowGenerator.usePercentageCloserFiltering = true;
    this.shadowGenerator.bias = 0.0008;
    this.shadowGenerator.normalBias = 0.02;

    this.hud.setLoadingProgress(0.18, 'Initializing Havok 3D Physics WASM...');
    const havokInstance = await HavokPhysics({
      locateFile: (file: string) => `${import.meta.env.BASE_URL}wasm/${file}`,
    });
    const havokPlugin = new HavokPlugin(true, havokInstance);
    this.scene.enablePhysics(new Vector3(0, -24, 0), havokPlugin);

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
    this.controller.setMouseSensitivity(this.mouseSensitivity);
    this.controller.onFootstep = (sprinting) => this.sound.playFootstep(sprinting);
    this.controller.onLanded = (impactSpeed) => this.sound.playGlassLand(impactSpeed);
    const playerBody = await loadBottleModel(this.scene, character, 'Player_Bottle', this.shadowGenerator);
    this.controller.attachBodyModel(playerBody);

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

    await this.startOfflineMatch(this.activeModeId);

    this.applyGraphicsQuality(this.graphicsQuality);
    this.hud.setLoadingProgress(1, 'Ready!');
    window.setTimeout(() => this.hud.hideLoadingScreen(), 200);

    // Main 60 FPS Loop
    this.scene.onBeforeRenderObservable.add(() => {
      const realDt = Math.min(this.engine.getDeltaTime() / 1000, 0.05);
      const timeScale = this.onlineMode ? 1.0 : this.match.update(realDt);
      const dt = realDt * timeScale;

      this.hud.setSlowMoVisible(!this.onlineMode && this.match.isSlowMotion());

      if (!this.onlineMode && this.match.isFinished() && !this.match.isSlowMotion() && !this.matchOverShown) {
        this.matchOverShown = true;
        document.exitPointerLock?.();
        this.hud.showMatchOver(this.match.getSnapshot());
      }

      this.shatterSystem.update(dt);
      if (this.onlineMode) {
        if (!this.playerAlive) {
          this.playerRespawnTimer = Math.max(0, this.playerRespawnTimer - dt);
          this.hud.setRespawnCountdown(this.playerRespawnTimer);
        }
      } else {
        this.updatePlayerHealthAndRespawn(dt);
      }

      if (this.controller && this.weapon && this.abilities) {
        const telemetry = this.controller.update(dt);
        const canFight = this.playerAlive && this.input.isPointerLocked() && (this.onlineMode || !this.match.isFinished());
        const activeTargets = this.onlineMode ? this.getRemoteBottleMap() : this.bots;

        const ammoState = this.weapon.update(dt, this.input.isFiring(), canFight, activeTargets, this.playerTeam);
        const abilityState = this.abilities.update(dt, activeTargets, this.playerTeam);

        if (this.onlineMode) {
          // Stream local pose at 20 Hz (every 50ms)
          this.poseSendAccum += realDt;
          if (this.poseSendAccum >= 0.05) {
            this.poseSendAccum = 0;
            const basePos = this.controller.getBasePosition();
            this.net.sendPose({ x: basePos.x, y: basePos.y, z: basePos.z }, this.controller.getYaw());
          }
          // Smoothly interpolate all remote human bottle models
          for (const entry of this.remotePlayers.values()) {
            const prevX = entry.currentPos.x;
            const prevZ = entry.currentPos.z;
            Vector3.LerpToRef(entry.currentPos, entry.targetPos, Math.min(1, dt * 14), entry.currentPos);
            entry.currentYaw += (entry.targetYaw - entry.currentYaw) * Math.min(1, dt * 14);
            const speed = Math.hypot(entry.currentPos.x - prevX, entry.currentPos.z - prevZ) / Math.max(0.001, dt);
            entry.entity.setWorldPose(entry.currentPos, entry.currentYaw, speed, dt);
            const dSq = Vector3.DistanceSquared(entry.currentPos, telemetry.position);
            entry.entity.setNameplateVisible(dSq < 60 * 60);
          }
          if (this.latestServerSnapshot) {
            this.hud.updateMatchHud(this.buildOnlineMatchSnapshot(this.latestServerSnapshot), this.input.isScoreboardHeld());
          }
        } else {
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
          this.hud.updateMatchHud(this.match.getSnapshot(), this.input.isScoreboardHeld());
        }

        const cullDist = GRAPHICS_PRESETS[this.graphicsQuality].detailCullDistance;
        this.loadedMap?.updateLodCulling(telemetry.position, cullDist);

        // Update live tactical minimap
        const blips: MinimapBlip[] = [];
        for (const entity of activeTargets.values()) {
          const p = entity.getPosition();
          blips.push({
            x: p.x,
            z: p.z,
            friendly: this.playerTeam !== 'none' && entity.team === this.playerTeam,
            alive: entity.alive,
          });
        }
        this.hud.updateMinimap(
          telemetry.position.x,
          telemetry.position.z,
          telemetry.yaw,
          blips,
          abilityState.radarRemaining > 0
        );

        this.hud.updateTelemetry(this.engine.getFps(), telemetry);
        this.hud.updateAmmo(ammoState);
        this.hud.updateAbility(abilityState);
      }
    });

    this.engine.runRenderLoop(() => {
      this.scene.render();
    });
  }

  private buildOnlineMatchSnapshot(snap: WorldSnapshot): MatchSnapshot {
    const mode = GAME_MODES[snap.mode];
    const rows = snap.players
      .map((p) => ({
        id: p.id,
        name: p.name,
        characterId: p.characterId,
        team: p.team,
        isPlayer: p.id === this.net.localPlayerId,
        shatters: p.shatters,
        deaths: p.deaths,
        capShots: p.capShots,
      }))
      .sort((a, b) => b.shatters - a.shatters || a.deaths - b.deaths);
    const leader = rows[0];
    const me = rows.find((r) => r.isPlayer);

    return {
      mode,
      elapsedSeconds: snap.elapsedSeconds,
      glassScore: snap.glassScore,
      plasticScore: snap.plasticScore,
      leaderName: leader?.name ?? '—',
      leaderScore: leader?.shatters ?? 0,
      playerScore: me?.shatters ?? 0,
      isFinished: snap.finished,
      winnerHeadline: snap.winnerHeadline,
      winnerSubtitle: snap.winnerSubtitle,
      rows,
    };
  }

  public async startOfflineMatch(modeId: GameModeId): Promise<void> {
    this.activeModeId = modeId;
    const mode = GAME_MODES[modeId];
    this.playerTeam = mode.teamBased ? 'glass' : 'none';
    this.matchOverShown = false;
    this.hud.hideMatchOver();
    this.match.reset(modeId);

    for (const bot of this.bots.values()) bot.dispose();
    this.bots.clear();
    this.botController?.clear();

    this.match.registerCombatant('player', 'You', this.activeCharId, this.playerTeam, true);
    this.respawnPlayer();

    const initialSpots: [number, number][] = [
      [0, 16], [0, -16], [44, -2], [-50, 0], [2, 58], [-3, -58], [-86, 0],
    ];

    for (let i = 0; i < mode.botCount; i++) {
      const charId = CHARACTER_ORDER[i % CHARACTER_ORDER.length];
      const botId = `bot_${i + 1}`;
      const botName = BOT_NAMES[i % BOT_NAMES.length];
      const team: TeamId = mode.teamBased ? (i < 3 ? 'glass' : 'plastic') : 'none';
      const [sx, sz] = initialSpots[i % initialSpots.length];
      const startPos = new Vector3(sx, this.sampleTerrainY(sx, sz), sz);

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
      mode.teamBased ? 'TDM Started: You are on TEAM GLASS (Cyan)!' : `${mode.name} Started!`
    );
  }

  private handlePlayerHitEnemy(result: HitResult): void {
    this.hud.showHitFeedback(result);
    if (result.shattered) {
      this.controller?.addScreenShake(0.045);
      const ended = this.match.recordShatter('player', result.targetId, result.isCapShot);
      if (ended) this.sound.playCapShot();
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
    if (this.sunLight) this.sunLight.shadowEnabled = preset.shadowsEnabled;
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
      if (this.onlineMode) this.net.sendCharacter(id);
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
        this.shatterSystem.triggerShatter(
          this.controller.getBasePosition(),
          char.liquidColor,
          undefined,
          char.glassColor
        );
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
    this.hud.dispose();
    this.net.disconnect();
    this.clearRemotePlayers();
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
