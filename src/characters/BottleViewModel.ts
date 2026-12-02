/**
 * Character-specific 3D bottle loader + first-person weapon viewmodel for all 6 bottles.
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

/** Loads any of the 6 bottle character GLBs from public/assets/models/characters/. */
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
    const pivot = new TransformNode(`${instanceName}_Pivot`, scene);
    pivot.parent = root;
    const s = config.silhouetteScale;
    pivot.scaling.set(s, s, s);
    gltfRoot.parent = pivot;
  }

  // Stop auto-playing root animations so our physics/patrol controllers control exact transforms
  for (const ag of result.animationGroups) {
    ag.stop();
  }

  for (const mesh of result.meshes) {
    if (mesh.name === '__root__') continue;
    mesh.receiveShadows = true;
    if (mesh.name.toLowerCase().includes('cap')) {
      mesh.metadata = { ...(mesh.metadata ?? {}), hitbox: 'cap', characterId: config.id };
    } else {
      mesh.metadata = { ...(mesh.metadata ?? {}), hitbox: 'body', characterId: config.id };
    }

    // Upgrade Bottle_Glass material to realistic glossy glass (clearcoat reflections + refraction)
    // so stylized bottles stand out crisply against the realistic village!
    if (mesh.name.includes('Glass') && mesh.material instanceof PBRMaterial) {
      const mat = mesh.material;
      mat.roughness = 0.06;
      mat.metallic = 0.05;
      mat.alpha = 0.42;
      mat.indexOfRefraction = 1.52;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.04;
      mat.clearCoat.indexOfRefraction = 1.52;
      mat.subSurface.isRefractionEnabled = true;
      mat.subSurface.indexOfRefraction = 1.52;
      mat.subSurface.refractionIntensity = 0.72;
      mat.subSurface.tintColor = Color3.FromHexString(config.glassColor);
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
 * First-person character weapon viewmodel (dynamically rebuilds for all 6 bottle characters!).
 */
export class BottleViewModel {
  private readonly scene: Scene;
  public readonly root: TransformNode;
  private weaponGroup: TransformNode | null = null;
  private muzzleNode: TransformNode;
  private muzzleFlash: Mesh | null = null;

  private readonly basePos = new Vector3(0.34, -0.32, 0.56);
  private bobPhase = 0;
  private airOffset = 0;
  private recoilZ = 0;
  private recoilPitch = 0;
  private flashTimer = 0;
  private reloadProgress = 0;
  private visible = true;

  constructor(scene: Scene, camera: Camera, config: CharacterConfig) {
    this.scene = scene;
    this.root = new TransformNode('FP_ViewModelRoot', scene);
    this.root.parent = camera;
    this.root.position.copyFrom(this.basePos);

    this.muzzleNode = new TransformNode('VM_MuzzleTip', scene);
    this.muzzleNode.parent = this.root;
    this.muzzleNode.position.set(0, 0.01, 0.45);

    this.setCharacter(config);
  }

  public setCharacter(config: CharacterConfig): void {
    if (this.weaponGroup) {
      this.weaponGroup.dispose(false, true);
      this.weaponGroup = null;
    }

    const group = new TransformNode(`VM_Group_${config.id}`, this.scene);
    group.parent = this.root;
    this.weaponGroup = group;

    const glassMat = new PBRMaterial(`VM_Glass_${config.id}`, this.scene);
    glassMat.albedoColor = Color3.FromHexString(config.glassColor);
    glassMat.roughness = 0.22;
    glassMat.metallic = 0.08;

    const liquidMat = new PBRMaterial(`VM_Liq_${config.id}`, this.scene);
    liquidMat.albedoColor = Color3.FromHexString(config.liquidColor);
    liquidMat.emissiveColor = Color3.FromHexString(config.liquidColor).scale(0.45);
    liquidMat.roughness = 0.25;

    const gloveMat = new PBRMaterial(`VM_Glove_${config.id}`, this.scene);
    gloveMat.albedoColor = new Color3(0.96, 0.96, 0.99);
    gloveMat.roughness = 0.45;

    const brassMat = new PBRMaterial(`VM_Brass_${config.id}`, this.scene);
    brassMat.albedoColor = new Color3(0.92, 0.72, 0.22);
    brassMat.metallic = 0.72;
    brassMat.roughness = 0.26;

    const darkMat = new PBRMaterial(`VM_Dark_${config.id}`, this.scene);
    darkMat.albedoColor = new Color3(0.18, 0.20, 0.25);
    darkMat.metallic = 0.62;
    darkMat.roughness = 0.34;

    const corkMat = new PBRMaterial(`VM_Cork_${config.id}`, this.scene);
    corkMat.albedoColor = new Color3(0.78, 0.54, 0.30);
    corkMat.roughness = 0.8;

    // Shared cartoon forearm + white mitten
    const arm = MeshBuilder.CreateCylinder('VM_Arm', { diameter: 0.085, height: 0.34, tessellation: 12 }, this.scene);
    arm.material = glassMat;
    arm.position.set(0.05, -0.11, -0.14);
    arm.rotation.set(Math.PI / 2.3, -0.2, 0);
    arm.parent = group;

    const hand = MeshBuilder.CreateSphere('VM_Hand', { diameter: 0.125, segments: 10 }, this.scene);
    hand.material = gloveMat;
    hand.position.set(0.01, -0.04, 0.02);
    hand.parent = group;

    let muzzleZ = 0.45;

    if (config.id === 'wine') {
      // Long Cork Sniper Rifle + brass scope
      const barrel = MeshBuilder.CreateCylinder('VM_Barrel', { diameter: 0.055, height: 0.72, tessellation: 14 }, this.scene);
      barrel.material = darkMat;
      barrel.position.set(0, 0.01, 0.30);
      barrel.rotation.x = Math.PI / 2;
      barrel.parent = group;

      const scope = MeshBuilder.CreateCylinder('VM_Scope', { diameter: 0.052, height: 0.26, tessellation: 12 }, this.scene);
      scope.material = brassMat;
      scope.position.set(0, 0.085, 0.16);
      scope.rotation.x = Math.PI / 2;
      scope.parent = group;

      const corkTip = MeshBuilder.CreateCylinder('VM_CorkTip', { diameter: 0.075, height: 0.09, tessellation: 12 }, this.scene);
      corkTip.material = corkMat;
      corkTip.position.set(0, 0.01, 0.66);
      corkTip.rotation.x = Math.PI / 2;
      corkTip.parent = group;
      muzzleZ = 0.72;
    } else if (config.id === 'hot_sauce') {
      // Chunky Flame Spray Shotgun nozzle
      const body = MeshBuilder.CreateCylinder('VM_Body', { diameter: 0.115, height: 0.34, tessellation: 14 }, this.scene);
      body.material = darkMat;
      body.position.set(0, 0.01, 0.16);
      body.rotation.x = Math.PI / 2;
      body.parent = group;

      const cone = MeshBuilder.CreateCylinder('VM_Cone', { diameterTop: 0.17, diameterBottom: 0.11, height: 0.14, tessellation: 14 }, this.scene);
      cone.material = brassMat;
      cone.position.set(0, 0.01, 0.38);
      cone.rotation.x = Math.PI / 2;
      cone.parent = group;

      const fuel = MeshBuilder.CreateCapsule('VM_Fuel', { radius: 0.05, height: 0.2, tessellation: 10 }, this.scene);
      fuel.material = liquidMat;
      fuel.position.set(0, 0.10, 0.12);
      fuel.rotation.x = Math.PI / 2;
      fuel.parent = group;
      muzzleZ = 0.48;
    } else if (config.id === 'milk') {
      // Big chunky Heavy Splash Cannon!
      const blueMat = new PBRMaterial('VM_MilkBlue', this.scene);
      blueMat.albedoColor = new Color3(0.16, 0.46, 0.92);
      blueMat.roughness = 0.35;

      const tube = MeshBuilder.CreateCylinder('VM_Tube', { diameter: 0.18, height: 0.46, tessellation: 16 }, this.scene);
      tube.material = blueMat;
      tube.position.set(0.02, 0.01, 0.20);
      tube.rotation.x = Math.PI / 2;
      tube.parent = group;

      const rim = MeshBuilder.CreateCylinder('VM_Rim', { diameterTop: 0.22, diameterBottom: 0.18, height: 0.09, tessellation: 16 }, this.scene);
      rim.material = brassMat;
      rim.position.set(0.02, 0.01, 0.44);
      rim.rotation.x = Math.PI / 2;
      rim.parent = group;
      muzzleZ = 0.52;
    } else if (config.id === 'perfume') {
      // Sleek gold Mist SMG + pink squeeze puff bulb
      const body = MeshBuilder.CreateCylinder('VM_Body', { diameter: 0.072, height: 0.32, tessellation: 14 }, this.scene);
      body.material = brassMat;
      body.position.set(0, 0.01, 0.16);
      body.rotation.x = Math.PI / 2;
      body.parent = group;

      const bulb = MeshBuilder.CreateSphere('VM_Bulb', { diameter: 0.11, segments: 10 }, this.scene);
      bulb.material = liquidMat;
      bulb.position.set(-0.075, 0.06, 0.08);
      bulb.parent = group;
      muzzleZ = 0.38;
    } else if (config.id === 'message') {
      // Compact brass Scroll Launcher Pistol
      const body = MeshBuilder.CreateCylinder('VM_Body', { diameter: 0.075, height: 0.30, tessellation: 14 }, this.scene);
      body.material = brassMat;
      body.position.set(0, 0.01, 0.16);
      body.rotation.x = Math.PI / 2;
      body.parent = group;

      const tip = MeshBuilder.CreateCylinder('VM_Tip', { diameter: 0.09, height: 0.07, tessellation: 14 }, this.scene);
      tip.material = liquidMat;
      tip.position.set(0, 0.01, 0.33);
      tip.rotation.x = Math.PI / 2;
      tip.parent = group;
      muzzleZ = 0.40;
    } else {
      // Default: Soda Bottle brass Fizz Blaster + orange tank
      const tipMat = new PBRMaterial('VM_TipRed', this.scene);
      tipMat.albedoColor = new Color3(0.94, 0.16, 0.22);
      tipMat.roughness = 0.3;

      const barrel = MeshBuilder.CreateCylinder('VM_Barrel', { diameter: 0.082, height: 0.38, tessellation: 16 }, this.scene);
      barrel.material = brassMat;
      barrel.position.set(0, 0.01, 0.18);
      barrel.rotation.x = Math.PI / 2;
      barrel.parent = group;

      const muzzle = MeshBuilder.CreateCylinder('VM_Muzzle', { diameterTop: 0.125, diameterBottom: 0.095, height: 0.08, tessellation: 16 }, this.scene);
      muzzle.material = tipMat;
      muzzle.position.set(0, 0.01, 0.39);
      muzzle.rotation.x = Math.PI / 2;
      muzzle.parent = group;

      const tank = MeshBuilder.CreateCapsule('VM_Tank', { radius: 0.048, height: 0.19, tessellation: 12 }, this.scene);
      tank.material = liquidMat;
      tank.position.set(0, 0.085, 0.12);
      tank.rotation.x = Math.PI / 2;
      tank.parent = group;
      muzzleZ = 0.45;
    }

    this.muzzleNode.position.set(0, 0.01, muzzleZ);

    const flashMat = new StandardMaterial(`VM_Flash_${config.id}`, this.scene);
    flashMat.diffuseColor = Color3.FromHexString('#ffd166');
    flashMat.emissiveColor = Color3.FromHexString(config.liquidColor);
    flashMat.alpha = 0.9;

    this.muzzleFlash = MeshBuilder.CreateSphere('VM_MuzzleFlash', { diameter: 0.21, segments: 8 }, this.scene);
    this.muzzleFlash.material = flashMat;
    this.muzzleFlash.parent = this.muzzleNode;
    this.muzzleFlash.isVisible = false;

    for (const child of this.root.getChildMeshes()) {
      child.isPickable = false;
      child.renderingGroupId = 1;
    }
    this.setVisible(this.visible);
  }

  public kickRecoil(strength = 1.0): void {
    this.recoilZ = Math.min(0.15, this.recoilZ + 0.065 * strength);
    this.recoilPitch = Math.min(0.32, this.recoilPitch + 0.12 * strength);
    this.flashTimer = 0.06;
    if (this.visible && this.muzzleFlash) {
      this.muzzleFlash.isVisible = true;
      const s = (0.85 + Math.random() * 0.45) * Math.min(1.5, strength);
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
      if (this.flashTimer <= 0 && this.muzzleFlash) {
        this.muzzleFlash.isVisible = false;
      }
    }

    this.recoilZ = Math.max(0, this.recoilZ - dt * 0.55);
    this.recoilPitch = Math.max(0, this.recoilPitch - dt * 1.15);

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
