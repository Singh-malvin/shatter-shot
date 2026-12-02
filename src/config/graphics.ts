/**
 * Graphics quality presets (Low / Medium / High) for 60 FPS browser performance
 * across mid-range and low-end laptops.
 */

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsPreset {
  id: GraphicsQuality;
  label: string;
  /** Engine hardware scaling level (>1 lowers internal resolution for higher FPS). */
  hardwareScaling: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  fogDensity: number;
  /** Distance (meters) beyond which small decorative props (grass, ivy, flowers, trim) are culled. */
  detailCullDistance: number;
  /** Enables full physically-based glass refraction on bottle characters. */
  glassRefraction: boolean;
}

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsPreset> = {
  low: {
    id: 'low',
    label: 'Low',
    hardwareScaling: 1.35,
    shadowsEnabled: false,
    shadowMapSize: 512,
    fogDensity: 0.0038,
    detailCullDistance: 58,
    glassRefraction: false,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    hardwareScaling: 1.0,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    fogDensity: 0.0022,
    detailCullDistance: 115,
    glassRefraction: false,
  },
  high: {
    id: 'high',
    label: 'High',
    hardwareScaling: 0.85,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    fogDensity: 0.0015,
    detailCullDistance: 220,
    glassRefraction: true,
  },
};

const STORAGE_KEY = 'shatter_shot_graphics_quality';

export function loadSavedGraphicsQuality(): GraphicsQuality {
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    if (val === 'low' || val === 'medium' || val === 'high') return val;
  } catch {
    // Ignore storage errors in private browsing
  }
  return 'medium';
}

export function saveGraphicsQuality(quality: GraphicsQuality): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, quality);
  } catch {
    // Ignore
  }
}
