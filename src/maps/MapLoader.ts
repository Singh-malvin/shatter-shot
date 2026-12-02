/**
 * High-Performance GLB Map Loader for Shatter Shot (Village Square v2+).
 *
 * Parses Blender-exported Draco `.glb` maps following our naming contract:
 *  - `COL_*`          -> Hidden static Havok collision meshes (world-baked for exact physics)
 *  - `SPAWN_CRATE_*`  -> Spawn point empties (sorted so SOUTH_01 is primary default spawn)
 *  - `COVER_*`        -> Cover anchor empties (for Phase 5 Bot AI)
 *  - `OBJ_*`          -> Objective zone empties
 *  - `PROP_*`         -> Decorative detail props managed by distance-based LOD culling for 60 FPS
 *  - Static meshes    -> World matrices frozen (`freezeWorldMatrix`) for minimal CPU overhead
 */

import {
  AbstractMesh,
  Mesh,
  PhysicsAggregate,
  PhysicsShapeType,
  Scene,
  SceneLoader,
  ShadowGenerator,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

export interface SpawnPoint {
  name: string;
  position: Vector3;
  yaw: number;
}

interface CullableProp {
  mesh: AbstractMesh;
  worldPos: Vector3;
}

export interface LoadedMap {
  root: TransformNode;
  visualMeshes: AbstractMesh[];
  colliderMeshes: Mesh[];
  physicsAggregates: PhysicsAggregate[];
  spawns: SpawnPoint[];
  coverPoints: Vector3[];
  objectivePoints: Vector3[];
  updateLodCulling: (cameraPos: Vector3, maxDetailDist: number) => void;
  setShadowsEnabled: (enabled: boolean) => void;
  dispose: () => void;
}

export async function loadArenaMap(
  scene: Scene,
  relativeModelPath: string,
  shadowGenerator?: ShadowGenerator,
  onProgress?: (fraction: number) => void
): Promise<LoadedMap> {
  const fullUrl = `${import.meta.env.BASE_URL}${relativeModelPath}`;
  const lastSlash = fullUrl.lastIndexOf('/');
  const rootUrl = fullUrl.slice(0, lastSlash + 1);
  const fileName = fullUrl.slice(lastSlash + 1);

  const result = await SceneLoader.ImportMeshAsync(
    '',
    rootUrl,
    fileName,
    scene,
    (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress?.(Math.min(1, evt.loaded / evt.total));
      }
    }
  );
  onProgress?.(1);

  const containerRoot = new TransformNode(`Map_${fileName}`, scene);
  const gltfRoot = result.meshes[0];
  if (gltfRoot) {
    gltfRoot.parent = containerRoot;
  }

  containerRoot.computeWorldMatrix(true);
  for (const node of result.transformNodes) {
    node.computeWorldMatrix(true);
  }
  for (const mesh of result.meshes) {
    mesh.computeWorldMatrix(true);
  }

  const visualMeshes: AbstractMesh[] = [];
  const colliderMeshes: Mesh[] = [];
  const physicsAggregates: PhysicsAggregate[] = [];
  const cullableProps: CullableProp[] = [];
  const shadowCasters: AbstractMesh[] = [];
  const spawns: SpawnPoint[] = [];
  const coverPoints: Vector3[] = [];
  const objectivePoints: Vector3[] = [];

  // 1. Parse named Empties
  for (const node of result.transformNodes) {
    const worldPos = node.getAbsolutePosition().clone();
    if (node.name.startsWith('SPAWN_CRATE_') || node.name.startsWith('SPAWN_')) {
      const yaw = Math.atan2(-worldPos.x, -worldPos.z);
      spawns.push({ name: node.name, position: worldPos, yaw });
    } else if (node.name.startsWith('COVER_')) {
      coverPoints.push(worldPos);
    } else if (node.name.startsWith('OBJ_')) {
      objectivePoints.push(worldPos);
    }
  }

  // Ensure South primary spawn is index 0 so players start facing straight down Main Avenue toward Market Square
  spawns.sort((a, b) => {
    const aSouth = a.name.includes('SOUTH_01') ? 0 : a.name.includes('SOUTH') ? 1 : 2;
    const bSouth = b.name.includes('SOUTH_01') ? 0 : b.name.includes('SOUTH') ? 1 : 2;
    if (aSouth !== bSouth) return aSouth - bSouth;
    return a.name.localeCompare(b.name);
  });

  // 2. Separate COL_* static physics colliders from visual geometry + register LOD props
  for (const abstractMesh of result.meshes) {
    if (abstractMesh.name === '__root__' || abstractMesh.getTotalVertices() === 0) {
      continue;
    }

    const isCol =
      abstractMesh.name.startsWith('COL_') ||
      Boolean(abstractMesh.parent?.name.startsWith('COL_'));

    if (isCol && abstractMesh instanceof Mesh) {
      abstractMesh.setParent(null);
      abstractMesh.computeWorldMatrix(true);
      abstractMesh.bakeCurrentTransformIntoVertices(true);
      abstractMesh.isVisible = false;
      abstractMesh.isPickable = true;
      abstractMesh.checkCollisions = true;
      abstractMesh.metadata = { ...(abstractMesh.metadata ?? {}), isCollider: true };

      const aggregate = new PhysicsAggregate(
        abstractMesh,
        PhysicsShapeType.MESH,
        { mass: 0, friction: 0.15, restitution: 0 },
        scene
      );

      colliderMeshes.push(abstractMesh);
      physicsAggregates.push(aggregate);
    } else {
      abstractMesh.isPickable = false;
      abstractMesh.receiveShadows = true;
      // Freeze static world matrices so Babylon skips per-frame transform recalculation!
      abstractMesh.freezeWorldMatrix();
      abstractMesh.doNotSyncBoundingInfo = true;

      const n = abstractMesh.name;
      const isSmallDetailProp =
        n.startsWith('PROP_GRASS_') ||
        n.startsWith('PROP_IVY_') ||
        n.startsWith('PROP_FLW_') ||
        n.startsWith('PROP_FLB_') ||
        n.startsWith('PROP_Wash') ||
        n.startsWith('PROP_SHT') ||
        n.startsWith('PROP_WIN') ||
        n.startsWith('PROP_WFR') ||
        n.startsWith('PROP_Rock_');

      if (isSmallDetailProp) {
        cullableProps.push({
          mesh: abstractMesh,
          worldPos: abstractMesh.getBoundingInfo().boundingBox.centerWorld.clone(),
        });
      }

      // Only major landmarks, buildings, stalls, carts & trees cast shadows (keeps shadow pass fast!)
      const shouldCastShadow =
        !isSmallDetailProp &&
        !n.startsWith('Terrain_') &&
        !n.startsWith('Street_') &&
        !n.startsWith('Alley_') &&
        !n.startsWith('Path_') &&
        !n.startsWith('Cross_') &&
        !n.startsWith('Market_Square') &&
        !n.startsWith('Field_Patch') &&
        !n.startsWith('River_');

      if (shouldCastShadow && shadowGenerator) {
        shadowGenerator.addShadowCaster(abstractMesh, false);
        shadowCasters.push(abstractMesh);
      }

      visualMeshes.push(abstractMesh);
    }
  }

  if (spawns.length === 0) {
    spawns.push({
      name: 'SPAWN_DEFAULT',
      position: new Vector3(0, 2.5, 118),
      yaw: Math.PI,
    });
  }

  let lodTick = 0;

  return {
    root: containerRoot,
    visualMeshes,
    colliderMeshes,
    physicsAggregates,
    spawns,
    coverPoints,
    objectivePoints,
    updateLodCulling: (cameraPos: Vector3, maxDetailDist: number) => {
      // Spread LOD culling updates across every 6 frames (~10 Hz) so CPU cost is near-zero!
      lodTick = (lodTick + 1) % 6;
      if (lodTick !== 0) return;
      const maxDistSq = maxDetailDist * maxDetailDist;
      for (let i = 0; i < cullableProps.length; i++) {
        const item = cullableProps[i];
        const dSq = Vector3.DistanceSquared(cameraPos, item.worldPos);
        const visible = dSq <= maxDistSq;
        if (item.mesh.isVisible !== visible) {
          item.mesh.isVisible = visible;
        }
      }
    },
    setShadowsEnabled: (enabled: boolean) => {
      for (const m of visualMeshes) {
        m.receiveShadows = enabled;
      }
      if (!shadowGenerator) return;
      for (const caster of shadowCasters) {
        if (enabled) shadowGenerator.addShadowCaster(caster, false);
        else shadowGenerator.removeShadowCaster(caster, false);
      }
    },
    dispose: () => {
      for (const agg of physicsAggregates) agg.dispose();
      for (const col of colliderMeshes) col.dispose();
      containerRoot.dispose(false, true);
    },
  };
}
