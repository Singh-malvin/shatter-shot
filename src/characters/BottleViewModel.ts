/**
 * Bottle 3D character loader + first-person Soda Bottle viewmodel.
 *
 * - Loads our Blender-exported `soda_bottle.glb` for the player's world body
 *   (visible in 3rd-person inspection mode `V`) and for arena target standees.
 * - Builds a snappy, animated first-person viewmodel (right cartoon hand +
 *   fizzy bubble blaster nozzle) attached to the FPS camera with walk/sprint
 *   bobbing and jump inertia.
 */

import {
  AbstractMesh,
  Camera,
  Color3,
  MeshBuilder,
  PBRMaterial,
  Scene,
  SceneLoader,
  ShadowGenerator,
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
    // Keep gltfRoot's built-in handedness conversion intact; apply uniform scale via a clean pivot
    const pivot = new TransformNode(`${instanceName}_Pivot`, scene);
    pivot.parent = root;
    const s = config.silhouetteScale;
    pivot.scaling.set(s, s, s);
    gltfRoot.parent = pivot;
  }

  for (const mesh of result.meshes) {
    if (mesh.name === '__root__') continue;
    mesh.receiveShadows = true;
    // Tag cap vs body meshes so Phase 2 raycasts immediately know Cap Shots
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
  private readonly basePos = new Vector3(0.34, -0.32, 0.56);
  private bobPhase = 0;
  private airOffset = 0;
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
    liquidMat.emissiveColor = Color3.FromHexString(config.liquidColor).scale(0.35);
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

    // Cartoon teal forearm entering from bottom-right
    const arm = MeshBuilder.CreateCylinder('VM_Arm', { diameter: 0.085, height: 0.34, tessellation: 14 }, scene);
    arm.material = glassMat;
    arm.position.set(0.05, -0.11, -0.14);
    arm.rotation.set(Math.PI / 2.3, -0.2, 0);
    arm.parent = this.root;

    // White cartoon mitten gripping the fizz blaster
    const hand = MeshBuilder.CreateSphere('VM_Hand', { diameter: 0.125, segments: 12 }, scene);
    hand.material = gloveMat;
    hand.position.set(0.01, -0.04, 0.02);
    hand.parent = this.root;

    // Brass fizz blaster barrel
    const barrel = MeshBuilder.CreateCylinder('VM_Barrel', { diameter: 0.082, height: 0.38, tessellation: 16 }, scene);
    barrel.material = brassMat;
    barrel.position.set(0.0, 0.01, 0.18);
    barrel.rotation.x = Math.PI / 2;
    barrel.parent = this.root;

    // Red flared muzzle ring
    const muzzle = MeshBuilder.CreateCylinder('VM_Muzzle', { diameterTop: 0.125, diameterBottom: 0.095, height: 0.08, tessellation: 16 }, scene);
    muzzle.material = tipMat;
    muzzle.position.set(0.0, 0.01, 0.39);
    muzzle.rotation.x = Math.PI / 2;
    muzzle.parent = this.root;

    // Glowing orange fizz canister mounted on top
    const tank = MeshBuilder.CreateCapsule('VM_FizzTank', { radius: 0.048, height: 0.19, tessellation: 12 }, scene);
    tank.material = liquidMat;
    tank.position.set(0.0, 0.085, 0.12);
    tank.rotation.x = Math.PI / 2;
    tank.parent = this.root;

    // Ensure viewmodel never interferes with raycasts
    for (const child of this.root.getChildMeshes()) {
      child.isPickable = false;
      child.renderingGroupId = 1; // Draw cleanly in front of close walls
    }
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    for (const child of this.root.getChildMeshes()) {
      child.isVisible = visible;
    }
  }

  public update(dt: number, horizontalSpeed: number, isGrounded: boolean, isSprinting: boolean, verticalVel: number): void {
    if (!this.visible) return;

    const speedRatio = Math.min(1, horizontalSpeed / 8.5);
    if (isGrounded && speedRatio > 0.08) {
      this.bobPhase += dt * (isSprinting ? 13.5 : 9.5);
    } else {
      // Gently settle bob phase when idle
      this.bobPhase += dt * 1.8;
    }

    const bobAmp = isGrounded ? (0.008 + speedRatio * (isSprinting ? 0.026 : 0.016)) : 0.004;
    const bobX = Math.cos(this.bobPhase) * bobAmp;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * bobAmp * 1.15;

    // Subtle dip/lift when jumping or falling
    const targetAirOffset = isGrounded ? 0 : Math.max(-0.06, Math.min(0.06, -verticalVel * 0.005));
    this.airOffset += (targetAirOffset - this.airOffset) * Math.min(1, dt * 12);

    this.root.position.set(
      this.basePos.x + bobX,
      this.basePos.y - bobY + this.airOffset,
      this.basePos.z
    );
    this.root.rotation.set(
      this.airOffset * 1.4,
      bobX * 0.6,
      -bobX * 1.2
    );
  }

  public dispose(): void {
    this.root.dispose(false, true);
  }
}
