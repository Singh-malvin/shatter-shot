/**
 * Procedural crack-stage textures for damaged glass bottles.
 *
 * Generates transparent PNG-like DynamicTextures for crack stages 1, 2, and 3
 * with crisp white glass fracture lines & subtle dark refraction edges so any
 * bottle character immediately reads as cracked from across the village square.
 */

import { DynamicTexture, Scene, StandardMaterial, Color3 } from '@babylonjs/core';

export class CrackTextureFactory {
  private readonly scene: Scene;
  private readonly materials = new Map<number, StandardMaterial>();

  constructor(scene: Scene) {
    this.scene = scene;
  }

  /** Returns a cached transparent crack overlay material for stage 1..3. */
  public getCrackMaterial(stage: number): StandardMaterial {
    const clamped = Math.max(1, Math.min(3, Math.floor(stage)));
    const existing = this.materials.get(clamped);
    if (existing) return existing;

    const tex = new DynamicTexture(`CrackTex_Stage${clamped}`, { width: 512, height: 512 }, this.scene, true);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 512, 512);

    // Draw deterministic fracture webs growing denser per crack stage
    const centers: [number, number, number][] = [
      [256, 230, 1],
      [130, 310, 2],
      [390, 200, 2],
      [256, 370, 3],
      [165, 165, 3],
    ];

    for (const [cx, cy, minStage] of centers) {
      if (clamped < minStage) continue;
      this.drawFractureStar(ctx, cx, cy, clamped === 1 ? 6 : clamped === 2 ? 9 : 12, clamped === 1 ? 85 : 135);
    }

    tex.update();

    const mat = new StandardMaterial(`CrackMat_Stage${clamped}`, this.scene);
    mat.diffuseTexture = tex;
    mat.opacityTexture = tex;
    mat.emissiveColor = new Color3(0.92, 0.98, 1.0);
    mat.specularColor = new Color3(1, 1, 1);
    mat.backFaceCulling = false;
    mat.disableLighting = true;

    this.materials.set(clamped, mat);
    return mat;
  }

  private drawFractureStar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rays: number,
    maxLen: number
  ): void {
    // Dark outline first for contrast against bright glass
    const drawPass = (stroke: string, width: number) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      let seed = cx * 31 + cy * 17 + rays * 7;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      for (let i = 0; i < rays; i++) {
        const baseAngle = (Math.PI * 2 * i) / rays + (rand() - 0.5) * 0.35;
        let x = cx;
        let y = cy;
        let ang = baseAngle;
        const segments = 4;
        const step = (maxLen * (0.65 + rand() * 0.45)) / segments;

        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let s = 0; s < segments; s++) {
          ang += (rand() - 0.5) * 0.55;
          x += Math.cos(ang) * step;
          y += Math.sin(ang) * step;
          ctx.lineTo(x, y);

          // Occasional fork branch
          if (s === 1 || s === 2) {
            const branchAng = ang + (rand() > 0.5 ? 0.65 : -0.65);
            ctx.moveTo(x, y);
            ctx.lineTo(x + Math.cos(branchAng) * step * 0.7, y + Math.sin(branchAng) * step * 0.7);
            ctx.moveTo(x, y);
          }
        }
        ctx.stroke();
      }

      // Small concentric impact ring
      ctx.beginPath();
      ctx.arc(cx, cy, 12, 0, Math.PI * 2);
      ctx.stroke();
    };

    drawPass('rgba(15, 25, 40, 0.75)', 5.5);
    drawPass('rgba(255, 255, 255, 0.96)', 2.4);
  }

  public dispose(): void {
    for (const mat of this.materials.values()) {
      mat.diffuseTexture?.dispose();
      mat.dispose();
    }
    this.materials.clear();
  }
}
