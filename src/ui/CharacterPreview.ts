/**
 * Rotating 3D Bottle Preview Canvas for Character Select (Phase 7 UI Polish).
 *
 * Uses a tiny dedicated Babylon.js canvas with warm key/rim lighting and clearcoat
 * glass highlights to showcase whichever bottle character the player selects.
 * Automatically pauses rendering while the menu is hidden so gameplay gets 100% GPU!
 */

import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  MeshBuilder,
  PBRMaterial,
  Scene,
  Vector3,
} from '@babylonjs/core';
import { CharacterConfig } from '../config/characters';
import { BottleModelInstance, loadBottleModel } from '../characters/BottleViewModel';

export class CharacterPreview {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private currentModel: BottleModelInstance | null = null;
  private activeCharId: string | null = null;
  private isActive = true;
  private loadToken = 0;

  constructor(canvas: HTMLCanvasElement, initialCharacter: CharacterConfig) {
    this.engine = new Engine(canvas, true, {
      antialias: true,
      alpha: true,
      powerPreference: 'low-power',
    });
    this.engine.setHardwareScalingLevel(1);

    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.05, 0.08, 0.14, 0.0);

    this.camera = new ArcRotateCamera(
      'PreviewCam',
      Math.PI * 0.5,
      Math.PI * 0.43,
      2.65,
      new Vector3(0, 0.78, 0),
      this.scene
    );
    this.camera.minZ = 0.05;

    const hemi = new HemisphericLight('PrevHemi', new Vector3(0.2, 1, 0.2), this.scene);
    hemi.intensity = 1.15;
    hemi.diffuse = new Color3(1.0, 0.98, 0.94);
    hemi.groundColor = new Color3(0.25, 0.34, 0.44);

    const key = new DirectionalLight('PrevKey', new Vector3(-0.5, -0.7, -0.6), this.scene);
    key.intensity = 1.65;
    key.diffuse = new Color3(1.0, 0.95, 0.86);

    const rim = new DirectionalLight('PrevRim', new Vector3(0.6, -0.2, 0.7), this.scene);
    rim.intensity = 0.95;
    rim.diffuse = new Color3(0.42, 0.94, 0.92);

    // Subtle glowing turntable plinth beneath the bottle
    const plinth = MeshBuilder.CreateCylinder(
      'PreviewPlinth',
      { diameter: 1.25, height: 0.08, tessellation: 28 },
      this.scene
    );
    plinth.position.y = -0.04;
    const plinthMat = new PBRMaterial('PreviewPlinthMat', this.scene);
    plinthMat.albedoColor = new Color3(0.10, 0.16, 0.26);
    plinthMat.emissiveColor = new Color3(0.05, 0.20, 0.22);
    plinthMat.roughness = 0.28;
    plinthMat.metallic = 0.55;
    plinth.material = plinthMat;

    let spinAngle = 0;
    this.engine.runRenderLoop(() => {
      if (!this.isActive) return;
      const dt = Math.min(this.engine.getDeltaTime() / 1000, 0.05);
      spinAngle += dt * 1.15;
      if (this.currentModel) {
        this.currentModel.root.rotation.y = spinAngle;
        this.currentModel.root.position.y = Math.sin(spinAngle * 2.0) * 0.035;
      }
      this.scene.render();
    });

    void this.setCharacter(initialCharacter);
  }

  public setActive(active: boolean): void {
    this.isActive = active;
    if (active) {
      this.engine.resize();
    }
  }

  public async setCharacter(character: CharacterConfig): Promise<void> {
    if (this.activeCharId === character.id) return;
    this.activeCharId = character.id;
    const myToken = ++this.loadToken;
    try {
      const model = await loadBottleModel(this.scene, character, `Preview_${character.id}`);
      if (myToken !== this.loadToken) {
        model.dispose();
        return;
      }
      this.currentModel?.dispose();
      this.currentModel = model;
      this.currentModel.root.position.set(0, 0, 0);
      this.currentModel.root.scaling.setAll(1.0);
    } catch {
      // Ignore transient preview cancellation errors
    }
  }

  public dispose(): void {
    this.isActive = false;
    this.currentModel?.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
