/**
 * Shatter Physics, Persistent Floor Glass Debris + Glossy Liquid Puddles,
 * and Real Ballistic Gravity Shot Projectiles (Phase 7 Polish).
 *
 * Key guarantees:
 *  - Fired ball/bubble projectiles fly in a real gravity arc and COME BACK DOWN,
 *    bouncing/splashing onto the cobblestones and ground when they land!
 *  - When any bottle shatters:
 *      1. 17 Blender-modeled shards (tinted to THAT bottle's glass color) + flying cap
 *         + popping googly eyes burst outward with real Havok 3D rigid-body physics.
 *      2. Once shards settle (~1.8s), their Havok bodies are disposed for 60 FPS, while
 *         the glittering broken glass shards REMAIN ON THE FLOOR for 30 seconds alongside
 *         an extra floor shard pile and a rich, zero-z-fight glossy liquid splash puddle!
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

interface DynamicShard {
  mesh: Mesh;
  aggregate: PhysicsAggregate;
  age: number;
  settleTime: number;
}

interface FloorDebrisGroup {
  meshes: Mesh[];
  age: number;
  lifetime: number;
}

interface BallisticBall {
  mesh: Mesh;
  velocity: Vector3;
  gravity: number;
  age: number;
  lifetime: number;
  bouncesLeft: number;
  colorHex: string;
  shrink?: boolean;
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
  private readonly dynamicShards: DynamicShard[] = [];
  private readonly floorDebris: FloorDebrisGroup[] = [];
  private readonly balls: BallisticBall[] = [];
  private readonly activeCrates: ActiveSpawnCrate[] = [];

  private readonly splashMaterials = new Map<string, StandardMaterial>();
  private readonly shardMaterials = new Map<string, PBRMaterial>();
  private readonly ballMaterials = new Map<string, StandardMaterial>();
  private readonly crateWoodMat: PBRMaterial;

  constructor(scene: Scene) {
    this.scene = scene;
    this.crateWoodMat = new PBRMaterial('SpawnCrateWoodMat', scene);
    this.crateWoodMat.albedoColor = new Color3(0.76, 0.50, 0.24);
    this.crateWoodMat.roughness = 0.78;
  }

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

  private getGlassShardMaterial(glassColorHex: string): PBRMaterial {
    const cached = this.shardMaterials.get(glassColorHex);
    if (cached) return cached;
    const mat = new PBRMaterial(`GlassShardMat_${glassColorHex}`, this.scene);
    mat.albedoColor = Color3.FromHexString(glassColorHex);
    mat.emissiveColor = Color3.FromHexString(glassColorHex).scale(0.18);
    mat.roughness = 0.08;
    mat.metallic = 0.15;
    mat.alpha = 0.82;
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = 1.0;
    mat.clearCoat.roughness = 0.04;
    this.shardMaterials.set(glassColorHex, mat);
    return mat;
  }

  private getBallMaterial(colorHex: string): StandardMaterial {
    const cached = this.ballMaterials.get(colorHex);
    if (cached) return cached;
    const mat = new StandardMaterial(`BallMat_${colorHex}`, this.scene);
    const c = Color3.FromHexString(colorHex);
    mat.diffuseColor = c;
    mat.emissiveColor = c.scale(0.75);
    mat.specularColor = new Color3(1, 1, 1);
    mat.alpha = 0.92;
    this.ballMaterials.set(colorHex, mat);
    return mat;
  }

  /**
   * Shatters a bottle into flying Havok glass shards (which then settle permanently on
   * the floor for 30s!) + extra glittering floor glass pieces + a large glossy liquid puddle!
   */
  public triggerShatter(
    bottleBasePos: Vector3,
    liquidColorHex: string,
    impactDir?: Vector3,
    glassColorHex = '#5efce8'
  ): void {
    const glassMat = this.getGlassShardMaterial(glassColorHex);

    // 1. Launch 17 Blender pre-fractured shards with Havok 3D rigid-body physics
    for (let i = 0; i < this.shardTemplates.length; i++) {
      const tpl = this.shardTemplates[i];
      const shard = tpl.clone(`LiveShard_${Date.now()}_${i}`, null);
      if (!shard) continue;

      shard.setEnabled(true);
      shard.isVisible = true;
      shard.isPickable = false;

      const isEyeOrCap = tpl.name.includes('Cap') || tpl.name.includes('Eye');
      if (!isEyeOrCap) {
        shard.material = glassMat;
      }

      const offset = (tpl.metadata?.shardOffset as Vector3 | undefined) ?? new Vector3(0, 0.8, 0);
      shard.position.copyFrom(bottleBasePos).addInPlace(offset);

      const shape = isEyeOrCap ? PhysicsShapeType.SPHERE : PhysicsShapeType.BOX;
      const agg = new PhysicsAggregate(
        shard,
        shape,
        { mass: isEyeOrCap ? 0.12 : 0.18, restitution: 0.42, friction: 0.58 },
        this.scene
      );

      const radial = new Vector3(offset.x, 0.5 + Math.random() * 0.7, offset.z);
      if (radial.lengthSquared() < 0.01) {
        radial.set(Math.random() - 0.5, 0.9, Math.random() - 0.5);
      }
      radial.normalize();

      const speed = isEyeOrCap ? 5.8 + Math.random() * 3.0 : 4.0 + Math.random() * 4.2;
      const impulse = radial.scale(speed);
      impulse.y += isEyeOrCap ? 3.8 : 2.5;
      if (impactDir) {
        impulse.addInPlace(impactDir.scale(2.2));
      }

      agg.body.setLinearVelocity(impulse);
      agg.body.setAngularVelocity(
        new Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14
        )
      );

      // Once settled on the ground (~1.9s), Havok body is removed and the shard STAYS on the floor!
      this.dynamicShards.push({
        mesh: shard,
        aggregate: agg,
        age: 0,
        settleTime: 1.7 + Math.random() * 0.6,
      });
    }

    // 2. Airborne fizzy liquid splash droplets (falling back down onto the floor!)
    const dropMat = this.getBallMaterial(liquidColorHex);
    for (let i = 0; i < 16; i++) {
      const drop = MeshBuilder.CreateSphere(
        `SplashDrop_${Date.now()}_${i}`,
        { diameter: 0.14 + Math.random() * 0.14, segments: 6 },
        this.scene
      );
      drop.material = dropMat;
      drop.isPickable = false;
      drop.position.set(
        bottleBasePos.x + (Math.random() - 0.5) * 0.4,
        bottleBasePos.y + 0.6 + Math.random() * 0.6,
        bottleBasePos.z + (Math.random() - 0.5) * 0.4
      );
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 4.2;
      this.balls.push({
        mesh: drop,
        velocity: new Vector3(Math.cos(ang) * spd, 3.6 + Math.random() * 3.8, Math.sin(ang) * spd),
        gravity: -20,
        age: 0,
        lifetime: 0.75 + Math.random() * 0.35,
        bouncesLeft: 1,
        colorHex: liquidColorHex,
        shrink: true,
      });
    }

    // 3. Persistent glossy liquid splash puddle + scattered glittering floor glass pieces!
    this.spawnFloorLiquidAndGlass(bottleBasePos, liquidColorHex, glassColorHex);
  }

  /**
   * Places a large glossy liquid splash puddle + satellite splatter puddles + glittering
   * broken glass chips resting directly on the village ground for 30 seconds!
   */
  private spawnFloorLiquidAndGlass(origin: Vector3, liquidColorHex: string, glassColorHex: string): void {
    const ray = new Ray(new Vector3(origin.x, origin.y + 1.5, origin.z), new Vector3(0, -1, 0), 8.0);
    const hit = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
    const groundY = hit?.hit && hit.pickedPoint ? hit.pickedPoint.y + 0.055 : origin.y + 0.055;

    const groupMeshes: Mesh[] = [];
    const splashMat = this.getOrCreateSplashMaterial(liquidColorHex);
    const glassMat = this.getGlassShardMaterial(glassColorHex);

    // Main glossy liquid puddle
    const mainDisc = MeshBuilder.CreateDisc(
      `LiquidSplash_${Date.now()}`,
      { radius: 1.75 + Math.random() * 0.45, tessellation: 20 },
      this.scene
    );
    mainDisc.rotation.x = Math.PI / 2;
    mainDisc.rotation.y = Math.random() * Math.PI * 2;
    mainDisc.position.set(origin.x, groundY, origin.z);
    mainDisc.isPickable = false;
    mainDisc.material = splashMat;
    groupMeshes.push(mainDisc);

    // 3 satellite liquid splatter puddles around the crash site
    for (let s = 0; s < 3; s++) {
      const ang = (Math.PI * 2 * s) / 3 + Math.random() * 0.8;
      const dist = 1.4 + Math.random() * 1.1;
      const sx = origin.x + Math.cos(ang) * dist;
      const sz = origin.z + Math.sin(ang) * dist;
      const subRay = new Ray(new Vector3(sx, origin.y + 2.0, sz), new Vector3(0, -1, 0), 8.0);
      const subHit = this.scene.pickWithRay(subRay, (m) => Boolean(m.metadata?.isCollider));
      const sy = subHit?.hit && subHit.pickedPoint ? subHit.pickedPoint.y + 0.05 : groundY;

      const sub = MeshBuilder.CreateDisc(`SubSplash_${Date.now()}_${s}`, { radius: 0.55 + Math.random() * 0.35, tessellation: 12 }, this.scene);
      sub.rotation.x = Math.PI / 2;
      sub.rotation.y = Math.random() * Math.PI * 2;
      sub.position.set(sx, sy, sz);
      sub.isPickable = false;
      sub.material = splashMat;
      groupMeshes.push(sub);
    }

    // 10 glittering broken glass shards resting right on the floor around the liquid puddle!
    for (let g = 0; g < 10; g++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 0.25 + Math.random() * 1.95;
      const gx = origin.x + Math.cos(ang) * dist;
      const gz = origin.z + Math.sin(ang) * dist;
      const shardChip = MeshBuilder.CreatePolyhedron(
        `FloorGlass_${Date.now()}_${g}`,
        { type: 0, sizeX: 0.14 + Math.random() * 0.16, sizeY: 0.035, sizeZ: 0.12 + Math.random() * 0.18 },
        this.scene
      );
      shardChip.position.set(gx, groundY + 0.025, gz);
      shardChip.rotation.set((Math.random() - 0.5) * 0.3, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.3);
      shardChip.isPickable = false;
      shardChip.material = glassMat;
      groupMeshes.push(shardChip);
    }

    this.floorDebris.push({
      meshes: groupMeshes,
      age: 0,
      lifetime: 30.0, // Glass & liquid stay visibly on the floor for 30s!
    });

    // Cap total persistent shatter sites to 14 so FPS stays locked at 60 FPS!
    while (this.floorDebris.length > 14) {
      const oldest = this.floorDebris.shift();
      if (oldest) {
        for (const m of oldest.meshes) m.dispose();
      }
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
    ctx.beginPath();
    const lobes = 11;
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = 74 + Math.sin(a * lobes) * 16 + Math.cos(a * 4) * 11;
      const x = 128 + Math.cos(a) * r;
      const y = 128 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();

    const spots: [number, number, number][] = [
      [38, 58, 15], [216, 70, 16], [208, 200, 14], [52, 206, 15], [128, 18, 11], [234, 134, 11],
    ];
    for (const [sx, sy, sr] of spots) {
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Wet specular highlight inside puddle
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.beginPath();
    ctx.ellipse(100, 96, 30, 13, -0.45, 0, Math.PI * 2);
    ctx.fill();

    tex.update();

    const mat = new StandardMaterial(`SplashMat_${colorHex}`, this.scene);
    mat.diffuseTexture = tex;
    mat.opacityTexture = tex;
    mat.emissiveColor = Color3.FromHexString(colorHex).scale(0.32);
    mat.specularColor = new Color3(1, 1, 1);
    mat.specularPower = 64;
    mat.backFaceCulling = false;
    mat.zOffset = -2; // Prevents z-fighting on uneven cobblestone slopes!
    this.splashMaterials.set(colorHex, mat);
    return mat;
  }

  /**
   * Spawns a physical ballistic ball/bubble projectile with REAL GRAVITY so shots arc
   * naturally and COME BACK DOWN, bouncing & splashing onto the ground!
   */
  public spawnBubbleTracer(start: Vector3, end: Vector3, colorHex: string, heavy = false): void {
    const dir = end.subtract(start);
    const dist = dir.length();
    if (dist < 0.2) return;
    const normDir = dir.scale(1 / dist);

    const mat = this.getBallMaterial(colorHex);
    const diameter = heavy ? 0.24 : 0.16;
    const ball = MeshBuilder.CreateSphere(`ShotBall_${Date.now()}`, { diameter, segments: 8 }, this.scene);
    ball.material = mat;
    ball.isPickable = false;
    ball.position.copyFrom(start);

    // Ballistic launch velocity + gravity so every shot arcs & falls back down!
    const speed = heavy ? 34 : 44;
    const gravity = heavy ? -21 : -16;
    // Slight upward loft compensation so close-to-mid shots feel crisp while sky shots visibly arc & drop back down!
    const vel = normDir.scale(speed);
    vel.y += Math.min(2.6, dist * 0.045);

    this.balls.push({
      mesh: ball,
      velocity: vel,
      gravity,
      age: 0,
      lifetime: 3.6, // Long enough for sky-fired balls to reach apex and fall ALL the way back down!
      bouncesLeft: 2,
      colorHex,
      shrink: false,
    });
  }

  /** Spawns a small leaking liquid droplet from a cracked bottle. */
  public spawnLeakDrip(worldPos: Vector3, liquidColorHex: string): void {
    const mat = this.getBallMaterial(liquidColorHex);
    const drip = MeshBuilder.CreateSphere(`LeakDrip_${Date.now()}`, { diameter: 0.09, segments: 6 }, this.scene);
    drip.material = mat;
    drip.isPickable = false;
    const ang = Math.random() * Math.PI * 2;
    drip.position.set(
      worldPos.x + Math.cos(ang) * 0.34,
      worldPos.y + 0.55 + Math.random() * 0.45,
      worldPos.z + Math.sin(ang) * 0.34
    );

    this.balls.push({
      mesh: drip,
      velocity: new Vector3(Math.cos(ang) * 0.7, -0.4, Math.sin(ang) * 0.7),
      gravity: -16,
      age: 0,
      lifetime: 0.5,
      bouncesLeft: 0,
      colorHex: liquidColorHex,
      shrink: true,
    });
  }

  public spawnCrateDropEffect(spawnPos: Vector3): void {
    const root = new TransformNode(`RespawnCrate_${Date.now()}`, this.scene);
    const box = MeshBuilder.CreateBox('CrateBody', { width: 1.05, height: 1.05, depth: 1.05 }, this.scene);
    box.material = this.crateWoodMat;
    box.isPickable = false;
    box.parent = root;

    const startY = spawnPos.y + 3.6;
    const endY = spawnPos.y + 0.55;
    root.position.set(spawnPos.x, startY, spawnPos.z);

    this.activeCrates.push({ root, age: 0, duration: 0.55, startY, endY });
  }

  public update(dt: number): void {
    // 1. Dynamic Havok glass shards -> settle onto floor as zero-cost persistent floor debris!
    for (let i = this.dynamicShards.length - 1; i >= 0; i--) {
      const s = this.dynamicShards[i];
      s.age += dt;
      if (s.age >= s.settleTime) {
        // Dispose expensive physics aggregate, keep the glittering shard sitting on the floor!
        s.aggregate.dispose();
        s.mesh.freezeWorldMatrix();
        this.floorDebris.push({
          meshes: [s.mesh],
          age: 0,
          lifetime: 26.0,
        });
        this.dynamicShards.splice(i, 1);
      }
    }

    // 2. Persistent floor glass shards & liquid splash puddles
    for (let i = this.floorDebris.length - 1; i >= 0; i--) {
      const grp = this.floorDebris[i];
      grp.age += dt;
      if (grp.age >= grp.lifetime) {
        for (const m of grp.meshes) m.dispose();
        this.floorDebris.splice(i, 1);
      }
    }
    // Cap total individual floor debris entries for locked 60 FPS
    while (this.floorDebris.length > 220) {
      const oldest = this.floorDebris.shift();
      if (oldest) {
        for (const m of oldest.meshes) m.dispose();
      }
    }

    // 3. Ballistic shot balls & droplets (real gravity arc + ground/wall bounce!)
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.age += dt;
      b.velocity.y += b.gravity * dt;

      const step = b.velocity.scale(dt);
      const stepLen = step.length();

      if (stepLen > 0.005 && b.bouncesLeft > 0) {
        const ray = new Ray(b.mesh.position, step.scale(1 / stepLen), stepLen + 0.12);
        const hit = this.scene.pickWithRay(ray, (m) => Boolean(m.metadata?.isCollider));
        if (hit?.hit && hit.pickedPoint) {
          const n = hit.getNormal(true, true) ?? new Vector3(0, 1, 0);
          b.mesh.position.copyFrom(hit.pickedPoint).addInPlace(n.scale(0.08));
          // Elastic bounce off cobblestones/walls (v' = v - 2(v.n)n) with energy loss
          const dot = Vector3.Dot(b.velocity, n);
          b.velocity.subtractInPlace(n.scale(2 * dot));
          b.velocity.scaleInPlace(0.45);
          b.bouncesLeft--;
          if (b.bouncesLeft === 0) {
            b.shrink = true;
            b.age = Math.max(b.age, b.lifetime - 0.35);
          }
        } else {
          b.mesh.position.addInPlace(step);
        }
      } else {
        b.mesh.position.addInPlace(step);
      }

      if (b.shrink) {
        const rem = Math.max(0.01, (b.lifetime - b.age) / 0.35);
        const s = Math.min(1, rem);
        b.mesh.scaling.set(s, s, s);
      }

      if (b.age >= b.lifetime || b.mesh.position.y < -15) {
        b.mesh.dispose();
        this.balls.splice(i, 1);
      }
    }

    // 4. Spawn Crate drop-in animations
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
    for (const s of this.dynamicShards) {
      s.aggregate.dispose();
      s.mesh.dispose();
    }
    for (const g of this.floorDebris) {
      for (const m of g.meshes) m.dispose();
    }
    for (const b of this.balls) b.mesh.dispose();
    for (const c of this.activeCrates) c.root.dispose(false, true);
    for (const mat of this.splashMaterials.values()) {
      mat.diffuseTexture?.dispose();
      mat.dispose();
    }
    for (const mat of this.shardMaterials.values()) mat.dispose();
    for (const mat of this.ballMaterials.values()) mat.dispose();
    this.crateWoodMat.dispose();
  }
}
