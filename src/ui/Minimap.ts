/**
 * Live 2D Tactical Minimap for Village Square (Phase 7 UI Polish).
 *
 * Pre-bakes the static European village layout (streets, Market Square & Fountain,
 * St. Cork's Church & Bell Tower, Eastern River & 3 Bridges, and all 20 enterable houses)
 * onto an offscreen canvas once, then composites live player heading cone, teammates,
 * nearby foes, and golden Radar Note full-map reveals at ~15 Hz with near-zero CPU cost.
 */

export interface MinimapBlip {
  x: number;
  z: number;
  friendly: boolean;
  alive: boolean;
}

const WORLD_HALF_X = 122;
const WORLD_HALF_Z = 142;

// All 20 enterable village houses + Church in Blender (bx, by, w, l) coordinates
// Mapping to Babylon world: bx = -babylonX, by = -babylonZ
const VILLAGE_HOUSES: [number, number, number, number][] = [
  [-34, -40, 15, 18], [34, -38, 16, 20], [-34, 40, 15, 19], [36, 40, 17, 18],
  [-36, -12, 12, 13], [-36, 16, 13, 14], [35, -14, 13, 12], [35, 14, 13, 13],
  [-26, -84, 14, 16], [-58, -76, 13, 14], [26, -84, 15, 16], [-22, -114, 14, 12], [22, -114, 14, 12],
  [-26, 84, 15, 16], [-62, 74, 14, 13], [26, 84, 14, 16], [18, 114, 18, 13], [-22, 114, 14, 13],
  [96, -34, 12, 14], [98, 34, 13, 15],
];

const ROAD_POLYLINES: [number, number][][] = [
  [[0, -126], [-3, -84], [0, -28]],
  [[0, 28], [4, 82], [0, 126]],
  [[0, -118], [-42, -98], [-56, -54], [-44, 6], [-56, 56], [-42, 98], [0, 118]],
  [[0, -118], [42, -96], [52, -52], [50, 0], [54, 52], [44, 96], [0, 118]],
  [[-52, 2], [-26, 0]],
  [[26, 0], [96, 0]],
  [[-56, -56], [0, -60], [52, -56]],
  [[-56, 56], [0, 60], [52, 56]],
];

export class Minimap {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly staticLayer: HTMLCanvasElement;
  private readonly size = 160;
  private lastDrawMs = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    this.canvas.className = 'ss-minimap-canvas';
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D minimap context');
    }
    this.ctx = ctx;

    this.staticLayer = document.createElement('canvas');
    this.staticLayer.width = this.size;
    this.staticLayer.height = this.size;
    this.bakeStaticVillageMap();
  }

  /** Converts Blender (bx, by) to canvas pixel (px, py) with North (+by) UP and East (+bx) RIGHT. */
  private blenderToPx(bx: number, by: number): [number, number] {
    const px = ((bx + WORLD_HALF_X) / (WORLD_HALF_X * 2)) * this.size;
    const py = ((WORLD_HALF_Z - by) / (WORLD_HALF_Z * 2)) * this.size;
    return [px, py];
  }

  /** Converts Babylon world (x, z) to canvas pixel (px, py). */
  private babylonToPx(x: number, z: number): [number, number] {
    return this.blenderToPx(-x, -z);
  }

  private bakeStaticVillageMap(): void {
    const c = this.staticLayer.getContext('2d');
    if (!c) return;
    const s = this.size;

    // Meadow backdrop
    c.fillStyle = '#142622';
    c.fillRect(0, 0, s, s);

    // Subtle forest edge vignette
    const grad = c.createRadialGradient(s * 0.5, s * 0.5, s * 0.25, s * 0.5, s * 0.5, s * 0.65);
    grad.addColorStop(0, 'rgba(34, 66, 52, 0.38)');
    grad.addColorStop(1, 'rgba(7, 15, 22, 0.72)');
    c.fillStyle = grad;
    c.fillRect(0, 0, s, s);

    // Winding Eastern River
    c.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    c.lineWidth = 10;
    c.lineCap = 'round';
    c.beginPath();
    for (let by = -140; by <= 140; by += 14) {
      const bx = 72 + Math.sin(by * 0.025) * 6.5;
      const [px, py] = this.blenderToPx(bx, by);
      if (by === -140) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.stroke();

    // Cobblestone streets
    c.strokeStyle = 'rgba(186, 178, 162, 0.48)';
    c.lineWidth = 4.5;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    for (const poly of ROAD_POLYLINES) {
      c.beginPath();
      poly.forEach(([bx, by], idx) => {
        const [px, py] = this.blenderToPx(bx, by);
        if (idx === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      });
      c.stroke();
    }

    // Central Market Square Plaza
    const [plazaL, plazaT] = this.blenderToPx(-26, 28);
    const [plazaR, plazaB] = this.blenderToPx(26, -28);
    c.fillStyle = 'rgba(203, 193, 174, 0.42)';
    c.fillRect(plazaL, plazaT, plazaR - plazaL, plazaB - plazaT);

    // 3 Bridges across Eastern River
    c.strokeStyle = '#d6c7a9';
    c.lineWidth = 4;
    for (const bridgeY of [-64, 0, 64]) {
      const cx = 72 + Math.sin(bridgeY * 0.025) * 6.5;
      const [x1, y1] = this.blenderToPx(cx - 12, bridgeY);
      const [x2, y2] = this.blenderToPx(cx + 12, bridgeY);
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
    }

    // All 20 enterable village houses
    c.fillStyle = 'rgba(226, 149, 102, 0.72)';
    c.strokeStyle = 'rgba(255, 240, 214, 0.45)';
    c.lineWidth = 0.8;
    for (const [bx, by, w, l] of VILLAGE_HOUSES) {
      const [x1, y1] = this.blenderToPx(bx - w * 0.5, by + l * 0.5);
      const [x2, y2] = this.blenderToPx(bx + w * 0.5, by - l * 0.5);
      c.fillRect(x1, y1, x2 - x1, y2 - y1);
      c.strokeRect(x1, y1, x2 - x1, y2 - y1);
    }

    // St. Cork's Church & Bell Tower (West landmark)
    const [chL, chT] = this.blenderToPx(-78, 16);
    const [chR, chB] = this.blenderToPx(-54, -4);
    c.fillStyle = 'rgba(148, 163, 184, 0.85)';
    c.fillRect(chL, chT, chR - chL, chB - chT);
    const [btX, btY] = this.blenderToPx(-58, 6);
    c.fillStyle = '#ffd166';
    c.fillRect(btX - 2.5, btY - 2.5, 5, 5);

    // Central Market Fountain
    const [fx, fy] = this.blenderToPx(0, 0);
    c.fillStyle = '#38bdf8';
    c.beginPath();
    c.arc(fx, fy, 4.2, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#f8fafc';
    c.lineWidth = 1.1;
    c.stroke();

    // Compass labels
    c.fillStyle = 'rgba(248, 250, 252, 0.72)';
    c.font = 'bold 9px system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText('N', s * 0.5, 10);
    c.fillText('S', s * 0.5, s - 4);
    c.fillText('W', 8, s * 0.5 + 3);
    c.fillText('E', s - 8, s * 0.5 + 3);
  }

  public update(
    playerX: number,
    playerZ: number,
    playerYaw: number,
    blips: MinimapBlip[],
    radarActive: boolean
  ): void {
    const now = performance.now();
    if (now - this.lastDrawMs < 62) return; // ~16 Hz update keeps CPU load tiny
    this.lastDrawMs = now;

    const c = this.ctx;
    c.clearRect(0, 0, this.size, this.size);
    c.drawImage(this.staticLayer, 0, 0);

    // Radar Note golden pulse ring when active
    if (radarActive) {
      const pulse = (now % 1100) / 1100;
      const [px, py] = this.babylonToPx(playerX, playerZ);
      c.strokeStyle = `rgba(255, 209, 102, ${(1 - pulse) * 0.75})`;
      c.lineWidth = 1.8;
      c.beginPath();
      c.arc(px, py, 8 + pulse * 68, 0, Math.PI * 2);
      c.stroke();
    }

    // Draw allies & detected foes
    const detectRangeSq = 46 * 46;
    for (const b of blips) {
      if (!b.alive) continue;
      const dx = b.x - playerX;
      const dz = b.z - playerZ;
      const inRange = dx * dx + dz * dz <= detectRangeSq;
      if (!b.friendly && !inRange && !radarActive) continue;

      const [bx, by] = this.babylonToPx(b.x, b.z);
      const clampedX = Math.max(5, Math.min(this.size - 5, bx));
      const clampedY = Math.max(5, Math.min(this.size - 5, by));

      c.fillStyle = b.friendly ? '#2ec4b6' : radarActive ? '#ffd166' : '#ff595e';
      c.beginPath();
      c.arc(clampedX, clampedY, b.friendly ? 3.2 : radarActive ? 3.8 : 3.3, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#0b1120';
      c.lineWidth = 1;
      c.stroke();
    }

    // Draw player vision cone + crisp directional arrow
    const [px, py] = this.babylonToPx(playerX, playerZ);
    const cx = Math.max(7, Math.min(this.size - 7, px));
    const cy = Math.max(7, Math.min(this.size - 7, py));
    // Babylon forward = (sin(yaw), cos(yaw)) -> screen dx = -sin(yaw), dy = +cos(yaw)
    const dirAngle = Math.atan2(Math.cos(playerYaw), -Math.sin(playerYaw));

    c.save();
    c.translate(cx, cy);
    c.rotate(dirAngle);

    // Subtle vision cone
    c.fillStyle = 'rgba(94, 252, 232, 0.22)';
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, 20, -0.52, 0.52);
    c.closePath();
    c.fill();

    // Directional white/cyan triangle
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(6.2, 0);
    c.lineTo(-4.2, -3.8);
    c.lineTo(-2.2, 0);
    c.lineTo(-4.2, 3.8);
    c.closePath();
    c.fill();
    c.strokeStyle = '#0b1120';
    c.lineWidth = 1;
    c.stroke();
    c.restore();
  }
}
