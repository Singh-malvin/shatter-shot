/**
 * Bottle 3D character loader + first-person Soda Bottle viewmodel with recoil & muzzle flash.
 */

import {
  AbstractMesh,
  Camera,
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  SceneLoader,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { CharacterConfig } from '../config/characters';

export interface BottleModelInstance {
  root: TransformNode;
  meshes: AbstractMesh[];
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

/** Loads a bottle character GLB from public/assets/models/characters/. */
export async function loadBottleModel(
  scene: Scene,
  config: CharacterConfig,
  instanceName: string,
  shadowGenerator?: ShadowGenerator
): Promise<BottleModelInstance> {
  const fullUrl = `${import.meta.env.BASE_URL}${config.modelPath}`;
  const lastSlash = fullUrl.lastIndexOf('/');
  const rootUrl = fullUrl.slice(0, lastSlash + 1);
  const fileName = fullUrl.slice(lastSlash + 1);

  const result = await SceneLoader.ImportMeshAsync('', rootUrl, fileName, scene);
  const root = new TransformNode(instanceName, scene);

  const gltfRoot = result.meshes[0];
  if (gltfRoot) {
    // Preserve glTF right-handed conversion on gltfRoot; scale cleanly via intermediate pivot
    const pivot = new TransformNode(`${instanceName}_Pivot`, scene);
    pivot.parent = root;
    const s = config.silhouetteScale;
    pivot.scaling.set(s, s, s);
    gltfRoot.parent = pivot;
  }

  for (const mesh of result.meshes) {
    if (mesh.name === '__root__') continue;
    mesh.receiveShadows = true;
    if (mesh.name.toLowerCase().includes('cap')) {
      mesh.metadata = { ...(mesh.metadata ?? {}), hitbox: 'cap', characterId: config.id };
    } else {
      mesh.metadata = { ...(mesh.metadata ?? {}), hitbox: 'body', characterId: config.id };
    }
    if (shadowGenerator && !mesh.name.includes('Glass')) {
      shadowGenerator.addShadowCaster(mesh, false);
    }
  }

  return {
    root,
    meshes: result.meshes,
    setVisible: (visible: boolean) => {
      for (const m of result.meshes) {
        if (m.name !== '__root__') {
          m.isVisible = visible;
        }
      }
    },
    dispose: () => {
      root.dispose(false, true);
    },
  };
}

/**
 * First-person stylized bottle hand + Fizz Blaster viewmodel attached to the camera.
 */
export class BottleViewModel {
  public readonly root: TransformNode;
  private readonly muzzleNode: TransformNode;
  private readonly muzzleFlash: Mesh;
  private readonly basePos = new Vector3(0.34, -0.32, 0.56);

  private bobPhase = 0;
  private airOffset = 0;
  private recoilZ = 0;
  private recoilPitch = 0;
  private flashTimer = 0;
  private reloadProgress = 0;
  private visible = true;

  constructor(scene: Scene, camera: Camera, config: CharacterConfig) {
    this.root = new TransformNode('FP_ViewModelRoot', scene);
    this.root.parent = camera;
    this.root.position.copyFrom(this.basePos);

    const glassMat = new PBRMaterial('VM_GlassMat', scene);
    glassMat.albedoColor = Color3.FromHexString(config.glassColor);
    glassMat.roughness = 0.22;
    glassMat.metallic = 0.08;

    const liquidMat = new PBRMaterial('VM_LiquidMat', scene);
    liquidMat.albedoColor = Color3.FromHexString(config.liquidColor);
    liquidMat.emissiveColor = Color3.FromHexString(config.liquidColor).scale(0.4);
    liquidMat.roughness = 0.25;

    const gloveMat = new PBRMaterial('VM_GloveMat', scene);
    gloveMat.albedoColor = new Color3(0.96, 0.96, 0.99);
    gloveMat.roughness = 0.45;

    const brassMat = new PBRMaterial('VM_BrassMat', scene);
    brassMat.albedoColor = new Color3(0.92, 0.72, 0.22);
    brassMat.metallic = 0.7;
    brassMat.roughness = 0.28;

    const tipMat = new PBRMaterial('VM_TipMat', scene);
    tipMat.albedoColor = new Color3(0.94, 0.16, 0.22);
    tipMat.roughness = 0.3;

    const flashMat = new StandardMaterial('VM_FlashMat', scene);
    flashMat.diffuseColor = Color3.FromHexString('#ffd166');
    flashMat.emissiveColor = Color3.FromHexString(config.liquidColor);
    flashMat.alpha = 0.9;

    const arm = MeshBuilder.CreateCylinder('VM_Arm', { diameter: 0.085, height: 0.34, tessellation: 14 }, scene);
    arm.material = glassMat;
    arm.position.set(0.05, -0.11, -0.14);
    arm.rotation.set(Math.PI / 2.3, -0.2, 0);
    arm.parent = this.root;

    const hand = MeshBuilder.CreateSphere('VM_Hand', { diameter: 0.125, segments: 12 }, scene);
    hand.material = gloveMat;
    hand.position.set(0.01, -0.04, 0.02);
    hand.parent = this.root;

    const barrel = MeshBuilder.CreateCylinder('VM_Barrel', { diameter: 0.082, height: 0.38, tessellation: 16 }, scene);
    barrel.material = brassMat;
    barrel.position.set(0.0, 0.01, 0.18);
    barrel.rotation.x = Math.PI / 2;
    barrel.parent = this.root;

    const muzzle = MeshBuilder.CreateCylinder('VM_Muzzle', { diameterTop: 0.125, diameterBottom: 0.095, height: 0.08, tessellation: 16 }, scene);
    muzzle.material = tipMat;
    muzzle.position.set(0.0, 0.01, 0.39);
    muzzle.rotation.x = Math.PI / 2;
    muzzle.parent = this.root;

    const tank = MeshBuilder.CreateCapsule('VM_FizzTank', { radius: 0.048, height: 0.19, tessellation: 12 }, scene);
    tank.material = liquidMat;
    tank.position.set(0.0, 0.085, 0.12);
    tank.rotation.x = Math.PI / 2;
    tank.parent = this.root;

    this.muzzleNode = new TransformNode('VM_MuzzleTip', scene);
    this.muzzleNode.parent = this.root;
    this.muzzleNode.position.set(0.0, 0.01, 0.45);

    this.muzzleFlash = MeshBuilder.CreateSphere('VM_MuzzleFlash', { diameter: 0.19, segments: 8 }, scene);
    this.muzzleFlash.material = flashMat;
    this.muzzleFlash.parent = this.muzzleNode;
    this.muzzleFlash.isVisible = false;

    for (const child of this.root.getChildMeshes()) {
      child.isPickable = false;
      child.renderingGroupId = 1;
    }
  }

  public kickRecoil(): void {
    this.recoilZ = Math.min(0.11, this.recoilZ + 0.065);
    this.recoilPitch = Math.min(0.24, this.recoilPitch + 0.12);
    this.flashTimer = 0.055;
    if (this.visible) {
      this.muzzleFlash.isVisible = true;
      const s = 0.85 + Math.random() * 0.45;
      this.muzzleFlash.scaling.set(s, s, s * 1.4);
    }
  }

  public setReloadProgress(progress: number): void {
    this.reloadProgress = progress;
  }

  public getMuzzleWorldPosition(): Vector3 {
    this.muzzleNode.computeWorldMatrix(true);
    return this.muzzleNode.getAbsolutePosition().clone();
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    for (const child of this.root.getChildMeshes()) {
      child.isVisible = visible && (child !== this.muzzleFlash || this.flashTimer > 0);
    }
  }

  public update(dt: number, horizontalSpeed: number, isGrounded: boolean, isSprinting: boolean, verticalVel: number): void {
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.muzzleFlash.isVisible = false;
      }
    }

    this.recoilZ = Math.max(0, this.recoilZ - dt * 0.55);
    this.recoilPitch = Math.max(0, this.recoilPitch - dt * 1.1);

    if (!this.visible) return;

    const speedRatio = Math.min(1, horizontalSpeed / 8.5);
    if (isGrounded && speedRatio > 0.08) {
      this.bobPhase += dt * (isSprinting ? 13.5 : 9.5);
    } else {
      this.bobPhase += dt * 1.8;
    }

    const bobAmp = isGrounded ? (0.008 + speedRatio * (isSprinting ? 0.026 : 0.016)) : 0.004;
    const bobX = Math.cos(this.bobPhase) * bobAmp;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * bobAmp * 1.15;

    const targetAirOffset = isGrounded ? 0 : Math.max(-0.06, Math.min(0.06, -verticalVel * 0.005));
    this.airOffset += (targetAirOffset - this.airOffset) * Math.min(1, dt * 12);

    // Fun cartoon bottle-shake animation during reload
    const reloadDip = this.reloadProgress > 0 ? Math.sin(this.reloadProgress * Math.PI) * 0.16 : 0;
    const reloadShake = this.reloadProgress > 0 ? Math.sin(this.reloadProgress * Math.PI * 10) * 0.04 : 0;

    this.root.position.set(
      this.basePos.x + bobX + reloadShake,
      this.basePos.y - bobY + this.airOffset - reloadDip,
      this.basePos.z - this.recoilZ
    );
    this.root.rotation.set(
      this.airOffset * 1.4 - this.recoilPitch + reloadDip * 2.2,
      bobX * 0.6,
      -bobX * 1.2 + reloadShake * 4.5
    );
  }

  public dispose(): void {
    this.root.dispose(false, true);
  }
}
