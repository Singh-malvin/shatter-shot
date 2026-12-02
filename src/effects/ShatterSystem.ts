/**
 * Shatter physics, liquid splash decals, fizzy bubble tracers, leak drips,
 * and wooden spawn-crate drop-in animations.
 *
 * Uses the Blender-modeled `soda_bottle_shattered.glb` pre-fractured shards
 * launched as real Havok dynamic rigid bodies so eliminations feel super juicy
 * while staying locked at 60 FPS via automatic cleanup timers.
 */

import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PhysicsAggregate,
  PhysicsShapeType,
  Ray,
  Scene,
  SceneLoader,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

interface ActiveShard {
  mesh: Mesh;
  aggregate: PhysicsAggregate;
  age: number;
  lifetime: number;
}

interface ActiveTransient {
  mesh: Mesh;
  velocity: Vector3;
  gravity: number;
  age: number;
  lifetime: number;
  shrink?: boolean;
}

interface ActiveSplashDecal {
  mesh: Mesh;
  age: number;
  lifetime: number;
}

interface ActiveSpawnCrate {
  root: TransformNode;
  age: number;
  duration: number;
  startY: number;
  endY: number;
}

export class ShatterSystem {
  private readonly scene: Scene;
  private shardTemplates: Mesh[] = [];
  private readonly activeShards: ActiveShard[] = [];
  private readonly activeTransients: ActiveTransient[] = [];
  private readonly activeDecals: ActiveSplashDecal[] = [];
  private readonly activeCrates: ActiveSpawnCrate[] = [];
  private readonly splashMaterials = new Map<string, StandardMaterial>();
  private readonly crateWoodMat: PBRMaterial;

  constructor(scene: Scene) {
    this.scene = scene;
    this.crateWoodMat = new PBRMaterial('SpawnCrateWoodMat', scene);
    this.crateWoodMat.albedoColor = new Color3(0.76, 0.50, 0.24);
    this.crateWoodMat.roughness = 0.78;
  }

  /** Pre-load the Blender pre-fractured shattered bottle GLB once at startup. */
  public async preloadTemplates(): Promise<void> {
    const fullUrl = `${import.meta.env.BASE_URL}assets/models/characters/soda_bottle_shattered.glb`;
    const lastSlash = fullUrl.lastIndexOf('/');
    const rootUrl = fullUrl.slice(0, lastSlash + 1);
    const fileName = fullUrl.slice(lastSlash + 1);

    const res = await SceneLoader.ImportMeshAsync('', rootUrl, fileName, this.scene);
    const templateHolder = new TransformNode('ShatteredTemplateHolder', this.scene);
    templateHolder.setEnabled(false);

    for (const m of res.meshes) {
      if (m.name === '__root__' || m.getTotalVertices() === 0 || !(m instanceof Mesh)) continue;
      m.computeWorldMatrix(true);
      m.setParent(null);
      // Store local position offset relative to bottle base so shards spawn in bottle shape
      const localOffset = m.position.clone();
      m.metadata = { ...(m.metadata ?? {}), shardOffset: localOffset };
      m.position.set(0, 0, 0);
      m.isVisible = false;
      m.isPickable = false;
      m.setEnabled(false);
      m.parent = templateHolder;
      this.shardTemplates.push(m);
    }
  }

  /**
   * Shatters a bottle at `bottleBasePos` into Havok physics glass shards + cap + googly eyes
   * and splatters a bright liquid splash decal on the ground below.
   */
  public triggerShatter(bottleBasePos: Vector3, liquidColorHex: string, impactDir?: Vector3): void {
    // 1. Launch pre-fractured Blender shards as Havok rigid bodies
    for (let i = 0; i < this.shardTemplates.length; i++) {
      const tpl = this.shardTemplates[i];
      const shard = tpl.clone(`LiveShard_${Date.now()}_${i}`, null);
      if (!shard) continue;

      shard.setEnabled(true);
      shard.isVisible = true;
      shard.isPickable = false;

      const offset = (tpl.metadata?.shardOffset as Vector3 | undefined) ?? new Vector3(0, 0.8, 0);
      shard.position.copyFrom(bottleBasePos).addInPlace(offset);

      const isEyeOrCap = tpl.name.includes('Cap') || tpl.name.includes('Eye');
      const shape = isEyeOrCap ? PhysicsShapeType.SPHERE : PhysicsShapeType.BOX;
      const agg = new PhysicsAggregate(
        shard,
        shape,
        { mass: isEyeOrCap ? 0.12 : 0.18, restitution: 0.48, friction: 0.45 },
        this.scene
      );

      // Radial cartoon burst outward + upward pop + slight push in shot direction
      const radial = new Vector3(offset.x, 0.45 + Math.random() * 0.8, offset.z);
      if (radial.lengthSquared() < 0.01) {
        radial.set(Math.random() - 0.5, 0.9, Math.random() - 0.5);
      }
      radial.normalize();

      const speed = isEyeOrCap ? 6.5 + Math.random() * 3.5 : 4.5 + Math.random() * 4.5;
      const impulse = radial.scale(speed);
      impulse.y += isEyeOrCap ? 4.2 : 2.6;
      if (impactDir) {
        impulse.addInPlace(impactDir.scale(2.5));
      }

      agg.body.setLinearVelocity(impulse);
      agg.body.setAngularVelocity(
        new Vector3(
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16
        )
      );

      this.activeShards.push({
        mesh: shard,
        aggregate: agg,
        age: 0,
        lifetime: 2.8 + Math.random() * 0.9,
      });
    }

    // 2. Airborne fizzy liquid splash droplets
    const liquidColor = Color3.FromHexString(liquidColorHex);
    const dropMat = new StandardMaterial(`SplashDropMat_${liquidColorHex}`, this.scene);
    dropMat.diffuseColor = liquidColor;
    dropMat.emissiveColor = liquidColor.scale(0.45);
    dropMat.specularColor = new Color3(1, 1, 1);

    for (let i = 0; i < 14; i++) {
      const drop = MeshBuilder.CreateSphere(
        `SplashDrop_${Date.now()}_${i}`,
        { diameter: 0.12 + Math.random() * 0.14, segments: 6 },
        this.scene
      );
      drop.material = dropMat;
      drop.isPickable = false;
      drop.position.set(
        bottleBasePos.x + (Math.random() - 0.5) * 0.4,
        bottleBasePos.y + 0.55 + Math.random() * 0.6,
        bottleBasePos.z + (Math.random() - 0.5) * 0.4
      );
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.8 + Math.random() * 4.2;
      this.activeTransients.push({
        mesh: drop,
        velocity: new Vector3(Math.cos(ang) * spd, 3.2 + Math.random() * 3.6, Math.sin(ang) * spd),
        gravity: -19,
        age: 0,
        lifetime: 0.55 + Math.random() * 0.3,
        shrink: true,
      });
    }

    // 3. Liquid splash puddle decal on the ground beneath the bottle
    this.spawnSplashDecal(bottleBasePos, liquidColorHex);
  }

  /** Raycasts downward to place an organic cartoon liquid splash puddle on the floor. */
  private spawnSplashDecal(origin: Vector3, liquidColorHex: string): void {
    const ray = new Ray(new Vector3(origin.x, origin.y + 1.0, origin.z), new Vector3(0, -1, 0), 6.0);
    const hit = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
    const groundY = hit?.hit && hit.pickedPoint ? hit.pickedPoint.y + 0.035 : origin.y + 0.035;

    const disc = MeshBuilder.CreateDisc(
      `LiquidSplash_${Date.now()}`,
      { radius: 1.25 + Math.random() * 0.35, tessellation: 18 },
      this.scene
    );
    disc.rotation.x = Math.PI / 2;
    disc.rotation.y = Math.random() * Math.PI * 2;
    disc.position.set(origin.x, groundY, origin.z);
    disc.isPickable = false;
    disc.material = this.getOrCreateSplashMaterial(liquidColorHex);

    this.activeDecals.push({
      mesh: disc,
      age: 0,
      lifetime: 14.0,
    });

    // Cap total decals for guaranteed 60 FPS performance
    while (this.activeDecals.length > 18) {
      const oldest = this.activeDecals.shift();
      oldest?.mesh.dispose();
    }
  }

  private getOrCreateSplashMaterial(colorHex: string): StandardMaterial {
    const cached = this.splashMaterials.get(colorHex);
    if (cached) return cached;

    const tex = new DynamicTexture(`SplashTex_${colorHex}`, { width: 256, height: 256 }, this.scene, true);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 256);

    ctx.fillStyle = colorHex;
    // Organic cartoon splash blob + satellite droplets
    ctx.beginPath();
    const lobes = 10;
    for (let i = 0; i <= 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const r = 68 + Math.sin(a * lobes) * 14 + Math.cos(a * 4) * 10;
      const x = 128 + Math.cos(a) * r;
      const y = 128 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();

    // Satellite cartoon splat drops
    const spots: [number, number, number][] = [
      [42, 62, 13],
      [212, 74, 15],
      [204, 198, 12],
      [56, 202, 14],
      [128, 22, 9],
      [230, 135, 10],
    ];
    for (const [sx, sy, sr] of spots) {
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Glossy cartoon highlight crescent inside the puddle
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.beginPath();
    ctx.ellipse(104, 100, 26, 12, -0.45, 0, Math.PI * 2);
    ctx.fill();

    tex.update();

    const mat = new StandardMaterial(`SplashMat_${colorHex}`, this.scene);
    mat.diffuseTexture = tex;
    mat.opacityTexture = tex;
    mat.emissiveColor = Color3.FromHexString(colorHex).scale(0.3);
    mat.specularColor = new Color3(0.9, 0.9, 0.9);
    mat.backFaceCulling = false;
    this.splashMaterials.set(colorHex, mat);
    return mat;
  }

  /** Spawns a fast fizzy bubble projectile tracer from gun muzzle to impact point. */
  public spawnBubbleTracer(start: Vector3, end: Vector3, colorHex: string): void {
    const dir = end.subtract(start);
    const dist = dir.length();
    if (dist < 0.2) return;

    const mat = new StandardMaterial(`BubbleTracerMat_${colorHex}`, this.scene);
    const c = Color3.FromHexString(colorHex);
    mat.diffuseColor = c;
    mat.emissiveColor = c.scale(0.85);
    mat.alpha = 0.88;

    // Leading glowing fizzy bubble
    const bubble = MeshBuilder.CreateSphere(`FizzBubble_${Date.now()}`, { diameter: 0.16, segments: 8 }, this.scene);
    bubble.material = mat;
    bubble.isPickable = false;
    bubble.position.copyFrom(start);

    const travelTime = Math.max(0.05, Math.min(0.18, dist / 95));
    this.activeTransients.push({
      mesh: bubble,
      velocity: dir.scale(1 / travelTime),
      gravity: 0,
      age: 0,
      lifetime: travelTime,
      shrink: false,
    });

    // Small fizz pop at impact point
    const pop = MeshBuilder.CreateSphere(`FizzPop_${Date.now()}`, { diameter: 0.24, segments: 8 }, this.scene);
    pop.material = mat;
    pop.isPickable = false;
    pop.position.copyFrom(end);
    this.activeTransients.push({
      mesh: pop,
      velocity: new Vector3(0, 0.6, 0),
      gravity: 0,
      age: 0,
      lifetime: 0.16,
      shrink: true,
    });
  }

  /** Spawns a small leaking liquid droplet from a cracked bottle. */
  public spawnLeakDrip(worldPos: Vector3, liquidColorHex: string): void {
    const mat = new StandardMaterial(`LeakMat_${liquidColorHex}`, this.scene);
    const c = Color3.FromHexString(liquidColorHex);
    mat.diffuseColor = c;
    mat.emissiveColor = c.scale(0.4);

    const drip = MeshBuilder.CreateSphere(`LeakDrip_${Date.now()}`, { diameter: 0.085, segments: 6 }, this.scene);
    drip.material = mat;
    drip.isPickable = false;
    const ang = Math.random() * Math.PI * 2;
    drip.position.set(
      worldPos.x + Math.cos(ang) * 0.34,
      worldPos.y + 0.55 + Math.random() * 0.45,
      worldPos.z + Math.sin(ang) * 0.34
    );

    this.activeTransients.push({
      mesh: drip,
      velocity: new Vector3(Math.cos(ang) * 0.7, -0.4, Math.sin(ang) * 0.7),
      gravity: -14,
      age: 0,
      lifetime: 0.45,
      shrink: true,
    });
  }

  /** Plays a brief wooden Spawn Crate drop-in visual when a bottle respawns! */
  public spawnCrateDropEffect(spawnPos: Vector3): void {
    const root = new TransformNode(`RespawnCrate_${Date.now()}`, this.scene);
    const box = MeshBuilder.CreateBox('CrateBody', { width: 1.05, height: 1.05, depth: 1.05 }, this.scene);
    box.material = this.crateWoodMat;
    box.isPickable = false;
    box.parent = root;

    const startY = spawnPos.y + 3.6;
    const endY = spawnPos.y + 0.55;
    root.position.set(spawnPos.x, startY, spawnPos.z);

    this.activeCrates.push({
      root,
      age: 0,
      duration: 0.55,
      startY,
      endY,
    });
  }

  /** Step all active shards, droplets, splash decals, and respawn crates. */
  public update(dt: number): void {
    // Update Havok shards
    for (let i = this.activeShards.length - 1; i >= 0; i--) {
      const s = this.activeShards[i];
      s.age += dt;
      if (s.age > s.lifetime - 0.5) {
        const t = Math.max(0.01, (s.lifetime - s.age) / 0.5);
        s.mesh.scaling.set(t, t, t);
      }
      if (s.age >= s.lifetime) {
        s.aggregate.dispose();
        s.mesh.dispose();
        this.activeShards.splice(i, 1);
      }
    }

    // Update lightweight particles / tracers / drips
    for (let i = this.activeTransients.length - 1; i >= 0; i--) {
      const p = this.activeTransients[i];
      p.age += dt;
      p.velocity.y += p.gravity * dt;
      p.mesh.position.addInPlace(p.velocity.scale(dt));
      if (p.shrink) {
        const s = Math.max(0.01, 1 - p.age / p.lifetime);
        p.mesh.scaling.set(s, s, s);
      }
      if (p.age >= p.lifetime) {
        p.mesh.dispose();
        this.activeTransients.splice(i, 1);
      }
    }

    // Fade old liquid puddles gently
    for (let i = this.activeDecals.length - 1; i >= 0; i--) {
      const d = this.activeDecals[i];
      d.age += dt;
      if (d.age >= d.lifetime) {
        d.mesh.dispose();
        this.activeDecals.splice(i, 1);
      }
    }

    // Animate respawn crates dropping & popping open
    for (let i = this.activeCrates.length - 1; i >= 0; i--) {
      const c = this.activeCrates[i];
      c.age += dt;
      const t = Math.min(1, c.age / c.duration);
      const easeOut = 1 - Math.pow(1 - t, 3);
      c.root.position.y = c.startY + (c.endY - c.startY) * easeOut;
      c.root.rotation.y += dt * 4.0;
      if (t > 0.72) {
        const fade = Math.max(0.01, 1 - (t - 0.72) / 0.28);
        c.root.scaling.set(1.25 - fade * 0.25, fade, 1.25 - fade * 0.25);
      }
      if (c.age >= c.duration) {
        c.root.dispose(false, true);
        this.activeCrates.splice(i, 1);
      }
    }
  }

  public dispose(): void {
    for (const s of this.activeShards) {
      s.aggregate.dispose();
      s.mesh.dispose();
    }
    for (const p of this.activeTransients) p.mesh.dispose();
    for (const d of this.activeDecals) d.mesh.dispose();
    for (const c of this.activeCrates) c.root.dispose(false, true);
    for (const mat of this.splashMaterials.values()) {
      mat.diffuseTexture?.dispose();
      mat.dispose();
    }
    this.crateWoodMat.dispose();
  }
}
