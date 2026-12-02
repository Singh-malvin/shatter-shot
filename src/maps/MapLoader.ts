/**
 * GLB Map Loader for Shatter Shot.
 *
 * Parses Blender-exported arena GLBs following the project's naming contract:
 *  - `COL_*`          -> Hidden static Havok collision meshes (world-baked for exact physics)
 *  - `SPAWN_CRATE_*`  -> Spawn point empties (position + facing yaw)
 *  - `COVER_*`        -> Cover anchor empties (for Bot AI in Phase 5)
 *  - `OBJ_*`          -> Objective zone empties
 *  - Everything else  -> Visible stylized world geometry receiving lighting & shadows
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

export interface LoadedMap {
  root: TransformNode;
  visualMeshes: AbstractMesh[];
  colliderMeshes: Mesh[];
  physicsAggregates: PhysicsAggregate[];
  spawns: SpawnPoint[];
  coverPoints: Vector3[];
  objectivePoints: Vector3[];
  dispose: () => void;
}

export async function loadArenaMap(
  scene: Scene,
  relativeModelPath: string,
  shadowGenerator?: ShadowGenerator
): Promise<LoadedMap> {
  const fullUrl = `${import.meta.env.BASE_URL}${relativeModelPath}`;
  const lastSlash = fullUrl.lastIndexOf('/');
  const rootUrl = fullUrl.slice(0, lastSlash + 1);
  const fileName = fullUrl.slice(lastSlash + 1);

  const result = await SceneLoader.ImportMeshAsync('', rootUrl, fileName, scene);

  const containerRoot = new TransformNode(`Map_${fileName}`, scene);
  const gltfRoot = result.meshes[0];
  if (gltfRoot) {
    gltfRoot.parent = containerRoot;
  }

  // Ensure all world matrices are up-to-date before reading empties or baking colliders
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
  const spawns: SpawnPoint[] = [];
  const coverPoints: Vector3[] = [];
  const objectivePoints: Vector3[] = [];

  // 1. Parse named Empties (exported as TransformNodes by Blender's glTF exporter)
  for (const node of result.transformNodes) {
    const worldPos = node.getAbsolutePosition().clone();
    if (node.name.startsWith('SPAWN_CRATE_') || node.name.startsWith('SPAWN_')) {
      // Orient each spawn point inward toward arena center (0, 0, 0)
      const yaw = Math.atan2(-worldPos.x, -worldPos.z);
      spawns.push({ name: node.name, position: worldPos, yaw });
    } else if (node.name.startsWith('COVER_')) {
      coverPoints.push(worldPos);
    } else if (node.name.startsWith('OBJ_')) {
      objectivePoints.push(worldPos);
    }
  }

  // 2. Separate COL_* collision meshes from visible arena meshes
  for (const abstractMesh of result.meshes) {
    if (abstractMesh.name === '__root__' || abstractMesh.getTotalVertices() === 0) {
      continue;
    }

    const isCol =
      abstractMesh.name.startsWith('COL_') ||
      Boolean(abstractMesh.parent?.name.startsWith('COL_'));

    if (isCol && abstractMesh instanceof Mesh) {
      // Detach to world space and bake transform cleanly so Havok MESH colliders
      // are immune to glTF's left-handed negative-Z root scaling.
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
      if (shadowGenerator && !abstractMesh.name.startsWith('Floor_') && !abstractMesh.name.startsWith('LaneStrip_')) {
        shadowGenerator.addShadowCaster(abstractMesh, false);
      }
      visualMeshes.push(abstractMesh);
    }
  }

  // Fallback spawn if a greybox map doesn't define any SPAWN_CRATE_* empties yet
  if (spawns.length === 0) {
    spawns.push({
      name: 'SPAWN_DEFAULT',
      position: new Vector3(0, 1.5, -14),
      yaw: 0,
    });
  }

  return {
    root: containerRoot,
    visualMeshes,
    colliderMeshes,
    physicsAggregates,
    spawns,
    coverPoints,
    objectivePoints,
    dispose: () => {
      for (const agg of physicsAggregates) agg.dispose();
      for (const col of colliderMeshes) col.dispose();
      containerRoot.dispose(false, true);
    },
  };
}
