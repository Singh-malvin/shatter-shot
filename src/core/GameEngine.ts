/**
 * Core Babylon.js + Havok Game Engine bootstrap for Shatter Shot.
 *
 * Orchestrates engine/scene creation, lighting, Havok WASM initialization,
 * GLB map loading, Soda Bottle standees, FPS controller, and HUD loop.
 */

import {
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HavokPlugin,
  HemisphericLight,
  Scene,
  ShadowGenerator,
  Vector3,
} from '@babylonjs/core';
import HavokPhysics from '@babylonjs/havok';
import { CHARACTERS, DEFAULT_CHARACTER_ID } from '../config/characters';
import { getNetworkConfig } from '../config/network';
import { InputManager } from './InputManager';
import { FirstPersonController } from './FirstPersonController';
import { loadArenaMap, LoadedMap } from '../maps/MapLoader';
import { BottleModelInstance, loadBottleModel } from '../characters/BottleViewModel';
import { Phase1Overlay } from '../ui/Phase1Overlay';

export class GameEngine {
  private readonly uiRoot: HTMLElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly input: InputManager;
  private readonly overlay: Phase1Overlay;

  private loadedMap: LoadedMap | null = null;
  private controller: FirstPersonController | null = null;
  private showcaseBottles: { model: BottleModelInstance; baseY: number; phase: number }[] = [];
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
    this.scene.clearColor = new Color4(0.54, 0.80, 0.98, 1.0); // Bright cartoonish sky blue
    this.scene.ambientColor = new Color3(0.25, 0.28, 0.34);

    this.input = new InputManager(canvas);

    const character = CHARACTERS[DEFAULT_CHARACTER_ID];
    const netConfig = getNetworkConfig();
    this.overlay = new Phase1Overlay(this.uiRoot, character, netConfig.offlineOnly);

    this.overlay.onPlayClick = () => {
      this.input.requestPointerLock();
    };
    this.input.onPointerLockChange = (locked) => {
      this.overlay.setPointerLocked(locked);
    };
    this.input.onAbilityKey = () => {
      this.overlay.showToast(`${character.ability.name} ability arrives in Phase 3!`);
    };
    this.input.onReloadKey = () => {
      this.overlay.showToast('Shooting & Reloading arrive in Phase 2!');
    };

    window.addEventListener('resize', this.handleResize);
  }

  public async start(): Promise<void> {
    // 1. Bright cartoon lighting + crisp sun shadows
    const hemi = new HemisphericLight('SkyLight', new Vector3(0.2, 1, 0.1), this.scene);
    hemi.intensity = 0.85;
    hemi.groundColor = new Color3(0.32, 0.36, 0.42);

    const sun = new DirectionalLight('SunLight', new Vector3(-0.45, -0.85, 0.35), this.scene);
    sun.position = new Vector3(24, 38, -20);
    sun.intensity = 1.15;

    const shadowGenerator = new ShadowGenerator(1024, sun);
    shadowGenerator.usePercentageCloserFiltering = true;

    // 2. Initialize Havok Physics WASM using Vite BASE_URL so GitHub Pages resolves it reliably
    const havokInstance = await HavokPhysics({
      locateFile: (file: string) => `${import.meta.env.BASE_URL}wasm/${file}`,
    });
    const havokPlugin = new HavokPlugin(true, havokInstance);
    // Snappy arcade gravity (-24 m/s^2)
    this.scene.enablePhysics(new Vector3(0, -24, 0), havokPlugin);

    // 3. Load Blender-exported Greybox Arena GLB
    this.loadedMap = await loadArenaMap(this.scene, 'assets/models/maps/greybox_arena.glb', shadowGenerator);

    // 4. Spawn First-Person Soda Bottle controller at SPAWN_CRATE_01
    const character = CHARACTERS[DEFAULT_CHARACTER_ID];
    const primarySpawn = this.loadedMap.spawns[0];
    this.controller = new FirstPersonController(
      this.scene,
      this.input,
      character,
      primarySpawn.position,
      primarySpawn.yaw
    );

    // Load the Soda Bottle 3D body for 3rd-person inspection (`V` key)
    const playerBody = await loadBottleModel(this.scene, character, 'Player_SodaBottle', shadowGenerator);
    this.controller.attachBodyModel(playerBody);

    // 5. Place 3 friendly Soda Bottle target standees in the arena so the player can
    //    walk up and inspect the Blender-modeled bottle character right away!
    //    (Note: Blender +Y maps to Babylon -Z, so primary spawn SPAWN_CRATE_01 is at z=+16.5 looking toward z=0)
    const standeeLocations = [
      { pos: new Vector3(0, 2.6, 0), yaw: 0 },             // On top of central bridge
      { pos: new Vector3(-4.2, 0, 6.5), yaw: 0.3 },        // Mid-left near blue cover
      { pos: new Vector3(4.2, 0, 6.5), yaw: -0.3 },        // Mid-right near blue cover
    ];
    for (let i = 0; i < standeeLocations.length; i++) {
      const loc = standeeLocations[i];
      const standee = await loadBottleModel(this.scene, character, `TestStandee_${i + 1}`, shadowGenerator);
      standee.root.position.copyFrom(loc.pos);
      standee.root.rotation.y = loc.yaw;
      this.showcaseBottles.push({ model: standee, baseY: loc.pos.y, phase: i * 1.9 });
    }

    // 6. Main 60+ FPS render & update loop
    this.scene.onBeforeRenderObservable.add(() => {
      const dt = this.engine.getDeltaTime() / 1000;
      this.elapsedSeconds += dt;

      if (this.controller) {
        const telemetry = this.controller.update(dt);
        this.overlay.updateTelemetry(this.engine.getFps(), telemetry);

        // Give the test standee bottles a cheerful idle bob & gently track the player
        for (const item of this.showcaseBottles) {
          item.model.root.position.y = item.baseY + Math.sin(this.elapsedSeconds * 3.2 + item.phase) * 0.06;
          const dx = telemetry.position.x - item.model.root.position.x;
          const dz = telemetry.position.z - item.model.root.position.z;
          item.model.root.rotation.y = Math.atan2(dx, dz);
        }
      }
    });

    this.engine.runRenderLoop(() => {
      this.scene.render();
    });
  }

  private readonly handleResize = (): void => {
    this.engine.resize();
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.controller?.dispose();
    this.loadedMap?.dispose();
    for (const s of this.showcaseBottles) s.model.dispose();
    this.input.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
