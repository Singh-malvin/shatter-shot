/**
 * Phase 7 Polished Combat HUD, 3D Bottle Preview, Live Tactical Minimap,
 * Mode Selector, Character Select, Audio/Sensitivity Controls & Tab Scoreboard.
 */

import { CHARACTER_ORDER, CHARACTERS, CharacterConfig, CharacterId } from '../config/characters';
import { GAME_MODE_ORDER, GAME_MODES, GameModeId, TEAM_STYLES } from '../config/gameModes';
import { GRAPHICS_PRESETS, GraphicsQuality } from '../config/graphics';
import { PlayerTelemetry } from '../core/FirstPersonController';
import { AmmoState } from '../core/WeaponSystem';
import { HitResult } from '../characters/BottleEntity';
import { AbilityState } from '../characters/AbilitySystem';
import { CombatantStats, MatchSnapshot } from '../core/MatchManager';
import { Minimap, MinimapBlip } from './Minimap';
import { CharacterPreview } from './CharacterPreview';

export interface HudInitialSettings {
  volume: number;
  muted: boolean;
  sensitivity: number;
}

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly minimap: Minimap;
  private readonly charPreview: CharacterPreview;
  private readonly previewNameEl: HTMLDivElement;
  private readonly previewSubEl: HTMLDivElement;

  private readonly loadingOverlay: HTMLDivElement;
  private readonly loadingLabelEl: HTMLDivElement;
  private readonly loadingFillEl: HTMLDivElement;
  private readonly startOverlay: HTMLDivElement;
  private readonly modeBarEl: HTMLDivElement;
  private readonly modeDescEl: HTMLDivElement;
  private readonly charGridEl: HTMLDivElement;
  private readonly gfxBtnsEl: HTMLDivElement;
  private readonly muteBtnEl: HTMLButtonElement;
  private readonly volSliderEl: HTMLInputElement;
  private readonly sensSliderEl: HTMLInputElement;
  private readonly sensValEl: HTMLSpanElement;
  private readonly netNameInput: HTMLInputElement;
  private readonly netUrlInput: HTMLInputElement;
  private readonly netConnectBtn: HTMLButtonElement;
  private readonly netStatusEl: HTMLSpanElement;
  private readonly netHudPillEl: HTMLSpanElement;
  private readonly playBtnEl: HTMLButtonElement;

  private readonly respawnOverlay: HTMLDivElement;
  private readonly respawnSecondsEl: HTMLSpanElement;
  private readonly scoreboardOverlay: HTMLDivElement;
  private readonly scoreboardBodyEl: HTMLDivElement;
  private readonly matchOverOverlay: HTMLDivElement;
  private readonly matchOverHeadlineEl: HTMLDivElement;
  private readonly matchOverSubEl: HTMLDivElement;
  private readonly matchOverTableEl: HTMLDivElement;
  private readonly slowMoBannerEl: HTMLDivElement;

  private readonly matchBannerEl: HTMLDivElement;
  private readonly fpsValueEl: HTMLSpanElement;
  private readonly speedValueEl: HTMLSpanElement;
  private readonly viewModeEl: HTMLSpanElement;
  private readonly charNameEl: HTMLDivElement;
  private readonly bottleGlassPathEl: SVGPathElement;
  private readonly bottleLiquidPathEl: SVGPathElement;
  private readonly bottleSvgCrackEl: SVGElement;
  private readonly crackSegsEl: HTMLDivElement;
  private readonly healthStatusEl: HTMLDivElement;

  private readonly weaponNameEl: HTMLDivElement;
  private readonly ammoValueEl: HTMLSpanElement;
  private readonly magValueEl: HTMLSpanElement;
  private readonly reloadFillEl: HTMLDivElement;
  private readonly reloadWrapEl: HTMLDivElement;

  private readonly abilityNameEl: HTMLDivElement;
  private readonly abilityStateEl: HTMLDivElement;
  private readonly abilityBarEl: HTMLDivElement;
  private readonly abilityBoxEl: HTMLDivElement;
  private readonly shieldBadgeEl: HTMLDivElement;

  private readonly hitMarkerEl: HTMLDivElement;
  private readonly capLabelEl: HTMLDivElement;
  private readonly damageVignetteEl: HTMLDivElement;
  private readonly killFeedEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;

  private character: CharacterConfig;
  private modeId: GameModeId;
  private graphicsQuality: GraphicsQuality;
  private hitMarkerTimeout: number | null = null;
  private toastTimeout: number | null = null;

  public onPlayClick?: () => void;
  public onSelectCharacter?: (id: CharacterId) => void;
  public onSelectMode?: (modeId: GameModeId) => void;
  public onSelectGraphics?: (quality: GraphicsQuality) => void;
  public onVolumeChange?: (volume: number) => void;
  public onMuteToggle?: (muted: boolean) => void;
  public onSensitivityChange?: (mult: number) => void;
  public onPlayAgain?: () => void;
  public onConnectOnline?: (serverUrl: string, playerName: string) => void;
  public onDisconnectOnline?: () => void;

  private onlineConnected = false;
  private muted: boolean;

  constructor(
    container: HTMLElement,
    character: CharacterConfig,
    initialServerUrl: string | null,
    initialMode: GameModeId,
    initialGraphics: GraphicsQuality,
    initialSettings: HudInitialSettings
  ) {
    this.root = container;
    this.character = character;
    this.modeId = initialMode;
    this.graphicsQuality = initialGraphics;
    this.muted = initialSettings.muted;
    this.root.innerHTML = '';

    const style = document.createElement('style');
    style.textContent = `
      .ss-overlay {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: radial-gradient(circle at center, rgba(15, 23, 42, 0.56), rgba(10, 15, 28, 0.92));
        backdrop-filter: blur(7px);
        pointer-events: auto;
        transition: opacity 0.2s ease;
        z-index: 30;
        overflow-y: auto;
        padding: 14px;
      }
      .ss-overlay.hidden { opacity: 0; pointer-events: none; }
      .ss-card {
        width: min(1040px, 96vw);
        background: rgba(18, 26, 43, 0.96);
        border: 2px solid rgba(46, 196, 182, 0.65);
        border-radius: 20px;
        padding: 18px 22px;
        text-align: center;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.62);
      }
      .ss-badge {
        display: inline-block;
        padding: 4px 12px;
        border-radius: 999px;
        background: rgba(255, 107, 53, 0.18);
        border: 1px solid rgba(255, 107, 53, 0.65);
        color: #ff9f68;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        margin-bottom: 5px;
      }
      .ss-title {
        font-size: 30px;
        font-weight: 900;
        letter-spacing: -0.02em;
        background: linear-gradient(135deg, #5efce8 0%, #ffd166 55%, #ff6b35 100%);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        margin-bottom: 4px;
      }
      .ss-mode-bar {
        display: flex;
        justify-content: center;
        gap: 8px;
        flex-wrap: wrap;
        margin: 10px 0 6px;
      }
      .ss-mode-btn {
        padding: 8px 16px;
        border-radius: 10px;
        border: 1.5px solid rgba(255, 255, 255, 0.18);
        background: rgba(15, 23, 42, 0.78);
        color: #cbd5e1;
        font-size: 12.5px;
        font-weight: 800;
        cursor: pointer;
        transition: all 0.12s ease;
      }
      .ss-mode-btn:hover { border-color: rgba(255, 209, 102, 0.7); }
      .ss-mode-btn.active {
        background: linear-gradient(135deg, #ffd166, #ff6b35);
        color: #0b1120;
        border-color: #ffd166;
      }
      .ss-mode-desc {
        font-size: 12px;
        color: #94a3b8;
        margin-bottom: 12px;
      }
      .ss-char-stage {
        display: flex;
        align-items: stretch;
        gap: 12px;
        margin-bottom: 11px;
      }
      .ss-preview-box {
        width: 196px;
        flex-shrink: 0;
        background: radial-gradient(circle at 50% 42%, rgba(46, 196, 182, 0.22), rgba(11, 17, 32, 0.92));
        border: 1.5px solid rgba(94, 252, 232, 0.35);
        border-radius: 14px;
        padding: 8px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: space-between;
      }
      .ss-preview-canvas {
        width: 178px;
        height: 198px;
        display: block;
      }
      .ss-char-grid {
        flex: 1;
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 9px;
        text-align: left;
      }
      @media (max-width: 820px) {
        .ss-char-stage { flex-direction: column; }
        .ss-preview-box { width: 100%; flex-direction: row; justify-content: center; gap: 16px; }
        .ss-preview-canvas { width: 130px; height: 140px; }
        .ss-char-grid { grid-template-columns: repeat(2, 1fr); }
      }
      .ss-char-card {
        background: rgba(15, 23, 42, 0.78);
        border: 2px solid rgba(255, 255, 255, 0.12);
        border-radius: 12px;
        padding: 9px 11px;
        cursor: pointer;
        transition: transform 0.12s ease, border-color 0.15s ease;
      }
      .ss-char-card:hover { transform: translateY(-2px); border-color: rgba(94, 252, 232, 0.55); }
      .ss-char-card.selected {
        border-color: #ffd166;
        background: rgba(30, 41, 66, 0.95);
        box-shadow: 0 0 18px rgba(255, 209, 102, 0.25);
      }
      .ss-char-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 5px; }
      .ss-char-swatch {
        width: 13px;
        height: 13px;
        border-radius: 50%;
        display: inline-block;
        margin-right: 6px;
        border: 2px solid rgba(255, 255, 255, 0.65);
        vertical-align: middle;
      }
      .ss-char-role {
        font-size: 10px;
        font-weight: 800;
        text-transform: uppercase;
        padding: 2px 6px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.1);
        color: #cbd5e1;
      }
      .ss-stat-row { display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: #94a3b8; margin-top: 2px; }
      .ss-mini-bar { width: 70px; height: 5px; border-radius: 99px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
      .ss-mini-fill { height: 100%; border-radius: 99px; }
      .ss-char-ab {
        margin-top: 6px;
        padding-top: 5px;
        border-top: 1px solid rgba(255, 255, 255, 0.08);
        font-size: 10.5px;
        color: #e2e8f0;
        line-height: 1.28;
      }
      .ss-gfx-row {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-wrap: wrap;
        gap: 10px 16px;
        margin-bottom: 11px;
        font-size: 12px;
        color: #cbd5e1;
      }
      .ss-setting-group {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .ss-slider {
        width: 84px;
        accent-color: #2ec4b6;
        cursor: pointer;
      }
      .ss-minimap-wrap {
        position: fixed;
        top: 56px;
        left: 14px;
        background: rgba(11, 17, 32, 0.84);
        border: 1.5px solid rgba(94, 252, 232, 0.42);
        border-radius: 12px;
        padding: 5px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
        backdrop-filter: blur(4px);
      }
      .ss-minimap-canvas {
        display: block;
        width: 152px;
        height: 152px;
        border-radius: 8px;
      }
      .ss-minimap-label {
        font-size: 9.5px;
        font-weight: 800;
        letter-spacing: 0.08em;
        color: #94a3b8;
        text-align: center;
        margin-top: 3px;
      }
      .ss-gfx-btn {
        padding: 5px 13px;
        border-radius: 8px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        background: rgba(15, 23, 42, 0.75);
        color: #cbd5e1;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }
      .ss-gfx-btn.active { background: #2ec4b6; color: #07131f; border-color: #5efce8; }
      .ss-net-bar {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-wrap: wrap;
        gap: 8px;
        background: rgba(12, 18, 32, 0.72);
        border: 1px solid rgba(94, 252, 232, 0.25);
        border-radius: 12px;
        padding: 8px 12px;
        margin-bottom: 12px;
        font-size: 12px;
      }
      .ss-net-input {
        background: rgba(15, 23, 42, 0.92);
        border: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 7px;
        padding: 5px 9px;
        color: #f8fafc;
        font-size: 12px;
        outline: none;
      }
      .ss-net-input:focus { border-color: #5efce8; }
      .ss-net-btn {
        padding: 6px 13px;
        border-radius: 8px;
        border: none;
        background: #38bdf8;
        color: #07131f;
        font-size: 12px;
        font-weight: 800;
        cursor: pointer;
      }
      .ss-net-btn.disconnect { background: #ef4444; color: #fff; }
      .ss-play-btn {
        width: min(380px, 100%);
        padding: 12px 22px;
        border: none;
        border-radius: 12px;
        background: linear-gradient(135deg, #2ec4b6, #0ea5e9);
        color: #07131f;
        font-size: 16px;
        font-weight: 900;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(46, 196, 182, 0.35);
        margin-bottom: 10px;
      }
      .ss-play-btn:hover { filter: brightness(1.08); }
      .ss-controls-inline {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 6px 12px;
        font-size: 11px;
        color: #94a3b8;
      }
      .ss-controls-inline kbd {
        padding: 2px 5px;
        border-radius: 4px;
        background: rgba(255, 255, 255, 0.12);
        border: 1px solid rgba(255, 255, 255, 0.22);
        color: #fff;
        font-family: inherit;
        font-weight: 700;
        margin-right: 4px;
      }
      .ss-hud { position: fixed; inset: 0; pointer-events: none; }
      .ss-vignette {
        position: fixed;
        inset: 0;
        pointer-events: none;
        opacity: 0;
        transition: opacity 0.25s ease;
        box-shadow: inset 0 0 90px rgba(239, 35, 60, 0.72);
      }
      .ss-crosshair {
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 22px;
        height: 22px;
      }
      .ss-crosshair span { position: absolute; background: rgba(255, 255, 255, 0.94); box-shadow: 0 0 4px rgba(0, 0, 0, 0.85); }
      .ss-ch-t { width: 2px; height: 6px; left: 10px; top: 1px; }
      .ss-ch-b { width: 2px; height: 6px; left: 10px; bottom: 1px; }
      .ss-ch-l { height: 2px; width: 6px; top: 10px; left: 1px; }
      .ss-ch-r { height: 2px; width: 6px; top: 10px; right: 1px; }

      .ss-hitmarker {
        position: fixed;
        top: 50%;
        left: 50%;
        width: 28px;
        height: 28px;
        transform: translate(-50%, -50%) scale(0.75);
        opacity: 0;
        transition: opacity 0.08s ease, transform 0.08s ease;
      }
      .ss-hitmarker.active { opacity: 1; transform: translate(-50%, -50%) scale(1.08); }
      .ss-hitmarker::before, .ss-hitmarker::after {
        content: '';
        position: absolute;
        left: 13px;
        top: 0;
        width: 2.5px;
        height: 28px;
        border-radius: 2px;
        background: #ffffff;
        box-shadow: 0 0 6px rgba(0, 0, 0, 0.8);
      }
      .ss-hitmarker::before { transform: rotate(45deg); }
      .ss-hitmarker::after { transform: rotate(-45deg); }
      .ss-hitmarker.cap::before, .ss-hitmarker.cap::after { background: #ffd166; width: 3.5px; }
      .ss-cap-label {
        position: fixed;
        top: calc(50% - 36px);
        left: 50%;
        transform: translateX(-50%);
        color: #ffd166;
        font-size: 13px;
        font-weight: 900;
        letter-spacing: 0.08em;
        text-shadow: 0 2px 8px rgba(0, 0, 0, 0.9);
        opacity: 0;
        transition: opacity 0.14s ease;
      }
      .ss-cap-label.active { opacity: 1; }
      .ss-topbar {
        position: fixed;
        top: 12px;
        left: 14px;
        right: 14px;
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 10px;
      }
      .ss-pill {
        background: rgba(15, 23, 42, 0.76);
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 10px;
        padding: 7px 12px;
        font-size: 12px;
        font-weight: 600;
        color: #e2e8f0;
        backdrop-filter: blur(4px);
      }
      .ss-match-banner {
        background: rgba(12, 18, 32, 0.86);
        border: 1.5px solid rgba(255, 209, 102, 0.55);
        border-radius: 12px;
        padding: 7px 18px;
        font-size: 13px;
        font-weight: 900;
        letter-spacing: 0.03em;
        color: #f8fafc;
        text-align: center;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
      }
      .ss-killfeed {
        position: fixed;
        top: 56px;
        right: 14px;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 5px;
        max-width: 340px;
      }
      .ss-kf-item {
        background: rgba(15, 23, 42, 0.84);
        border-left: 3px solid #ff6b35;
        border-radius: 8px;
        padding: 5px 11px;
        font-size: 12px;
        font-weight: 700;
        color: #f8fafc;
      }
      .ss-kf-item.cap { border-left-color: #ffd166; }
      .ss-bottom-left {
        position: fixed;
        bottom: 18px;
        left: 18px;
        display: flex;
        align-items: center;
        gap: 12px;
        background: rgba(15, 23, 42, 0.82);
        border: 1px solid rgba(46, 196, 182, 0.5);
        border-radius: 14px;
        padding: 10px 15px;
        backdrop-filter: blur(4px);
      }
      .ss-crack-segs { display: flex; gap: 6px; margin-top: 5px; }
      .ss-crack-seg { width: 22px; height: 10px; border-radius: 4px; background: #2ec4b6; box-shadow: 0 0 8px rgba(46, 196, 182, 0.55); }
      .ss-crack-seg.cracked { background: rgba(239, 35, 60, 0.24); border: 1px dashed rgba(239, 35, 60, 0.85); box-shadow: none; }
      .ss-crack-seg.warning { background: #ff6b35; box-shadow: 0 0 10px rgba(255, 107, 53, 0.75); }
      .ss-bottom-center {
        position: fixed;
        bottom: 18px;
        left: 50%;
        transform: translateX(-50%);
        min-width: 195px;
        background: rgba(15, 23, 42, 0.84);
        border: 1.5px solid rgba(94, 252, 232, 0.65);
        border-radius: 14px;
        padding: 9px 16px;
        text-align: center;
      }
      .ss-bottom-center.cooling { border-color: rgba(148, 163, 184, 0.35); }
      .ss-ab-bar-wrap { margin-top: 5px; height: 5px; width: 100%; border-radius: 99px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
      .ss-ab-bar { height: 100%; width: 100%; background: linear-gradient(90deg, #5efce8, #ffd166); }
      .ss-shield-badge { margin-top: 4px; font-size: 11px; font-weight: 800; display: none; }
      .ss-bottom-right {
        position: fixed;
        bottom: 18px;
        right: 18px;
        min-width: 185px;
        background: rgba(15, 23, 42, 0.82);
        border: 1px solid rgba(255, 209, 102, 0.45);
        border-radius: 14px;
        padding: 10px 16px;
        text-align: right;
      }
      .ss-ammo-row { font-size: 28px; font-weight: 900; line-height: 1; color: #f8fafc; }
      .ss-ammo-mag { font-size: 14px; font-weight: 700; color: #94a3b8; }
      .ss-reload-bar { margin-top: 6px; height: 5px; width: 100%; border-radius: 99px; background: rgba(255, 255, 255, 0.14); overflow: hidden; opacity: 0; }
      .ss-reload-bar.active { opacity: 1; }
      .ss-reload-fill { height: 100%; width: 0%; background: linear-gradient(90deg, #ffd166, #ff6b35); }
      .ss-respawn-banner {
        position: fixed;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        background: rgba(15, 23, 42, 0.56);
        backdrop-filter: blur(4px);
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.2s ease;
        z-index: 25;
      }
      .ss-respawn-banner.active { opacity: 1; }
      .ss-slowmo-banner {
        position: fixed;
        top: 86px;
        left: 50%;
        transform: translateX(-50%);
        padding: 8px 22px;
        border-radius: 999px;
        background: rgba(255, 107, 53, 0.92);
        color: #0b1120;
        font-size: 15px;
        font-weight: 900;
        letter-spacing: 0.12em;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.2s ease;
        z-index: 28;
      }
      .ss-slowmo-banner.active { opacity: 1; }
      .ss-scoreboard {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(10, 15, 28, 0.62);
        backdrop-filter: blur(5px);
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.12s ease;
        z-index: 26;
      }
      .ss-scoreboard.active { opacity: 1; }
      .ss-sb-card {
        width: min(640px, 92vw);
        background: rgba(16, 24, 40, 0.95);
        border: 1.5px solid rgba(94, 252, 232, 0.5);
        border-radius: 16px;
        padding: 18px 22px;
      }
      .ss-sb-table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
      .ss-sb-table th { text-align: left; color: #94a3b8; font-size: 11px; text-transform: uppercase; padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,0.12); }
      .ss-sb-table td { padding: 7px 8px; border-bottom: 1px solid rgba(255,255,255,0.06); color: #f8fafc; }
      .ss-sb-table tr.me td { background: rgba(94, 252, 232, 0.12); font-weight: 800; }
      .ss-toast {
        position: fixed;
        bottom: 94px;
        left: 50%;
        transform: translateX(-50%);
        background: rgba(15, 23, 42, 0.92);
        border: 1px solid rgba(255, 209, 102, 0.65);
        color: #ffd166;
        padding: 8px 16px;
        border-radius: 999px;
        font-size: 13px;
        font-weight: 800;
        opacity: 0;
        transition: opacity 0.2s ease;
      }
      .ss-toast.visible { opacity: 1; }
      .ss-loading {
        position: fixed;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        background: radial-gradient(circle at center, #1b2842 0%, #0b1120 100%);
        z-index: 60;
        pointer-events: auto;
        transition: opacity 0.35s ease;
      }
      .ss-loading.hidden { opacity: 0; pointer-events: none; }
      .ss-load-bar { width: min(420px, 84vw); height: 10px; border-radius: 99px; background: rgba(255, 255, 255, 0.12); overflow: hidden; margin-top: 16px; border: 1px solid rgba(94, 252, 232, 0.35); }
      .ss-load-fill { height: 100%; width: 5%; background: linear-gradient(90deg, #2ec4b6, #ffd166, #ff6b35); transition: width 0.15s ease; }
    `;
    this.root.appendChild(style);

    const hud = document.createElement('div');
    hud.className = 'ss-hud';
    hud.innerHTML = `
      <div class="ss-vignette" id="ss-vignette"></div>
      <div class="ss-crosshair">
        <span class="ss-ch-t"></span><span class="ss-ch-b"></span>
        <span class="ss-ch-l"></span><span class="ss-ch-r"></span>
      </div>
      <div class="ss-hitmarker" id="ss-hitmarker"></div>
      <div class="ss-cap-label" id="ss-cap-label">CAP SHOT!</div>

      <div class="ss-topbar">
        <div class="ss-pill">
          <strong>SHATTER SHOT</strong> · Village Square · Hold <strong>Tab</strong> · <span id="ss-net-hud" style="color:#5efce8;">Offline Bots</span>
        </div>
        <div class="ss-match-banner" id="ss-match-banner">Bot Practice</div>
        <div class="ss-pill">
          <span id="ss-fps">60</span> FPS · <span id="ss-speed">0.0</span> m/s · <span id="ss-view">1st Person (V)</span>
        </div>
      </div>

      <div class="ss-minimap-wrap" id="ss-minimap-wrap">
        <div class="ss-minimap-label">VILLAGE SQUARE</div>
      </div>

      <div class="ss-slowmo-banner" id="ss-slowmo">FINAL SHATTER!</div>
      <div class="ss-killfeed" id="ss-killfeed"></div>

      <div class="ss-bottom-left">
        <svg width="28" height="44" viewBox="0 0 26 42" fill="none" aria-label="Bottle crack status">
          <rect x="9" y="1" width="8" height="4" rx="1.5" fill="#ef233c"/>
          <path id="ss-bottle-glass-svg" d="M10 5H16V12L21 18V37C21 39.2 19.2 41 17 41H9C6.8 41 5 39.2 5 37V18L10 12V5Z" fill="${character.glassColor}" fill-opacity="0.35" stroke="#5efce8" stroke-width="2"/>
          <path id="ss-bottle-liquid-svg" d="M7 22H19V37C19 38.1 18.1 39 17 39H9C7.9 39 7 38.1 7 37V22Z" fill="${character.liquidColor}"/>
          <path id="ss-bottle-crack-svg" d="M14 14L11 21L16 25L12 33" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0"/>
        </svg>
        <div>
          <div id="ss-char-name" style="font-size: 13px; font-weight: 800; color: #f8fafc;">${character.name}</div>
          <div id="ss-health-status" style="font-size: 11px; color: #94a3b8;">Glass Intact</div>
          <div class="ss-crack-segs" id="ss-crack-segs"></div>
        </div>
      </div>

      <div class="ss-bottom-center" id="ss-ab-box">
        <div style="font-size: 10.5px; font-weight: 800; color: #94a3b8; letter-spacing: 0.06em;">ABILITY [E]</div>
        <div id="ss-ab-name" style="font-size: 14px; font-weight: 900; color: #f8fafc;">${character.ability.name}</div>
        <div id="ss-ab-state" style="font-size: 11px; font-weight: 700; color: #5efce8;">READY</div>
        <div class="ss-ab-bar-wrap"><div class="ss-ab-bar" id="ss-ab-bar"></div></div>
        <div class="ss-shield-badge" id="ss-shield-badge"></div>
      </div>

      <div class="ss-bottom-right">
        <div id="ss-weapon-name" style="font-size: 11px; font-weight: 700; color: #94a3b8; margin-bottom: 3px;">${character.weaponName} · [R]</div>
        <div class="ss-ammo-row">
          <span id="ss-ammo">${character.magazineSize}</span>
          <span class="ss-ammo-mag">/ <span id="ss-mag">${character.magazineSize}</span></span>
        </div>
        <div class="ss-reload-bar" id="ss-reload-bar"><div class="ss-reload-fill" id="ss-reload-fill"></div></div>
      </div>

      <div class="ss-toast" id="ss-toast"></div>
    `;
    this.root.appendChild(hud);

    this.minimap = new Minimap();
    const minimapWrap = hud.querySelector('#ss-minimap-wrap')!;
    minimapWrap.prepend(this.minimap.canvas);

    this.matchBannerEl = hud.querySelector('#ss-match-banner')!;
    this.netHudPillEl = hud.querySelector('#ss-net-hud')!;
    this.slowMoBannerEl = hud.querySelector('#ss-slowmo')!;
    this.fpsValueEl = hud.querySelector('#ss-fps')!;
    this.speedValueEl = hud.querySelector('#ss-speed')!;
    this.viewModeEl = hud.querySelector('#ss-view')!;
    this.charNameEl = hud.querySelector('#ss-char-name')!;
    this.bottleGlassPathEl = hud.querySelector('#ss-bottle-glass-svg')!;
    this.bottleLiquidPathEl = hud.querySelector('#ss-bottle-liquid-svg')!;
    this.bottleSvgCrackEl = hud.querySelector('#ss-bottle-crack-svg')!;
    this.crackSegsEl = hud.querySelector('#ss-crack-segs')!;
    this.healthStatusEl = hud.querySelector('#ss-health-status')!;
    this.weaponNameEl = hud.querySelector('#ss-weapon-name')!;
    this.ammoValueEl = hud.querySelector('#ss-ammo')!;
    this.magValueEl = hud.querySelector('#ss-mag')!;
    this.reloadWrapEl = hud.querySelector('#ss-reload-bar')!;
    this.reloadFillEl = hud.querySelector('#ss-reload-fill')!;
    this.abilityBoxEl = hud.querySelector('#ss-ab-box')!;
    this.abilityNameEl = hud.querySelector('#ss-ab-name')!;
    this.abilityStateEl = hud.querySelector('#ss-ab-state')!;
    this.abilityBarEl = hud.querySelector('#ss-ab-bar')!;
    this.shieldBadgeEl = hud.querySelector('#ss-shield-badge')!;
    this.hitMarkerEl = hud.querySelector('#ss-hitmarker')!;
    this.capLabelEl = hud.querySelector('#ss-cap-label')!;
    this.damageVignetteEl = hud.querySelector('#ss-vignette')!;
    this.killFeedEl = hud.querySelector('#ss-killfeed')!;
    this.toastEl = hud.querySelector('#ss-toast')!;

    // Respawn Overlay
    this.respawnOverlay = document.createElement('div');
    this.respawnOverlay.className = 'ss-respawn-banner';
    this.respawnOverlay.innerHTML = `
      <div style="font-size: 36px; font-weight: 900; color: #ff6b35; text-shadow: 0 4px 18px rgba(0,0,0,0.8);">SHATTERED!</div>
      <div style="font-size: 16px; color: #e2e8f0; margin-top: 8px;">Dropping fresh bottle from crate in <strong id="ss-respawn-sec" style="color:#ffd166">3.0</strong>s...</div>
    `;
    this.root.appendChild(this.respawnOverlay);
    this.respawnSecondsEl = this.respawnOverlay.querySelector('#ss-respawn-sec')!;

    // Hold-Tab Scoreboard Overlay
    this.scoreboardOverlay = document.createElement('div');
    this.scoreboardOverlay.className = 'ss-scoreboard';
    this.scoreboardOverlay.innerHTML = `<div class="ss-sb-card" id="ss-sb-body"></div>`;
    this.root.appendChild(this.scoreboardOverlay);
    this.scoreboardBodyEl = this.scoreboardOverlay.querySelector('#ss-sb-body')!;

    // Match Over Podium Overlay
    this.matchOverOverlay = document.createElement('div');
    this.matchOverOverlay.className = 'ss-overlay hidden';
    this.matchOverOverlay.innerHTML = `
      <div class="ss-card" style="width:min(680px,94vw);">
        <div class="ss-badge">Match Complete</div>
        <div class="ss-title" id="ss-mo-headline">VICTORY!</div>
        <div id="ss-mo-sub" style="color:#cbd5e1;font-size:14px;margin-bottom:14px;"></div>
        <div id="ss-mo-table" style="text-align:left;margin-bottom:18px;"></div>
        <div style="display:flex;justify-content:center;gap:12px;flex-wrap:wrap;">
          <button class="ss-play-btn" id="ss-mo-again" style="width:210px;margin:0;">Play Again</button>
          <button class="ss-mode-btn" id="ss-mo-menu" style="padding:12px 22px;font-size:14px;">Change Mode / Bottle</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.matchOverOverlay);
    this.matchOverHeadlineEl = this.matchOverOverlay.querySelector('#ss-mo-headline')!;
    this.matchOverSubEl = this.matchOverOverlay.querySelector('#ss-mo-sub')!;
    this.matchOverTableEl = this.matchOverOverlay.querySelector('#ss-mo-table')!;
    this.matchOverOverlay.querySelector('#ss-mo-again')!.addEventListener('click', () => {
      this.matchOverOverlay.classList.add('hidden');
      this.onPlayAgain?.();
    });
    this.matchOverOverlay.querySelector('#ss-mo-menu')!.addEventListener('click', () => {
      this.matchOverOverlay.classList.add('hidden');
      this.startOverlay.classList.remove('hidden');
      this.charPreview.setActive(true);
    });

    // Start / Mode & Character Select Overlay
    this.startOverlay = document.createElement('div');
    this.startOverlay.className = 'ss-overlay';
    this.startOverlay.innerHTML = `
      <div class="ss-card">
        <div class="ss-badge">Shatter Shot · Offline Bots & Authoritative Online Multiplayer</div>
        <div class="ss-title">SHATTER SHOT</div>
        <div class="ss-mode-bar" id="ss-mode-bar"></div>
        <div class="ss-mode-desc" id="ss-mode-desc"></div>
        <div class="ss-char-stage">
          <div class="ss-preview-box">
            <canvas id="ss-preview-canvas" class="ss-preview-canvas" width="178" height="198"></canvas>
            <div>
              <div id="ss-preview-name" style="font-size:14px;font-weight:900;color:#ffd166;">${character.name}</div>
              <div id="ss-preview-sub" style="font-size:11px;color:#94a3b8;margin-top:2px;">${character.role} · ${character.crackLimit} Cracks</div>
            </div>
          </div>
          <div class="ss-char-grid" id="ss-char-grid"></div>
        </div>
        <div class="ss-net-bar">
          <strong style="color:#5efce8;">Online Server:</strong>
          <input id="ss-net-name" class="ss-net-input" style="width:120px;" type="text" placeholder="Your Name" value="BottleAce" maxlength="16" />
          <input id="ss-net-url" class="ss-net-input" style="width:230px;" type="text" placeholder="http://localhost:2567 or Render URL" value="${initialServerUrl ?? ''}" />
          <button id="ss-net-btn" type="button" class="ss-net-btn">Connect Online</button>
          <span id="ss-net-status" style="color:#94a3b8;font-size:11px;">Offline Bots Ready</span>
        </div>
        <div class="ss-gfx-row">
          <div class="ss-setting-group">
            <span style="font-weight:700;color:#94a3b8;">Graphics:</span>
            <div id="ss-gfx-btns" style="display:flex;gap:5px;"></div>
          </div>
          <div class="ss-setting-group">
            <button id="ss-mute-btn" type="button" class="ss-gfx-btn${this.muted ? '' : ' active'}">${this.muted ? 'Muted' : 'Sound On'}</button>
            <input id="ss-vol-slider" class="ss-slider" type="range" min="0" max="100" value="${Math.round(initialSettings.volume * 100)}" title="Master Volume" />
          </div>
          <div class="ss-setting-group">
            <span style="font-weight:700;color:#94a3b8;">Aim:</span>
            <input id="ss-sens-slider" class="ss-slider" type="range" min="40" max="220" value="${Math.round(initialSettings.sensitivity * 100)}" title="Mouse Sensitivity" />
            <span id="ss-sens-val" style="min-width:30px;color:#5efce8;font-weight:700;">${initialSettings.sensitivity.toFixed(1)}×</span>
          </div>
        </div>
        <button class="ss-play-btn" id="ss-play-btn">Play as ${character.name}</button>
        <div class="ss-controls-inline">
          <span><kbd>WASD</kbd>Move</span>
          <span><kbd>Shift</kbd>Sprint</span>
          <span><kbd>Space</kbd>Jump</span>
          <span><kbd>LMB</kbd>Shoot</span>
          <span><kbd>RMB</kbd>Zoom</span>
          <span><kbd>E</kbd>Ability</span>
          <span><kbd>R</kbd>Reload</span>
          <span><kbd>1–6</kbd>Swap Bottle</span>
          <span><kbd>Tab</kbd>Scoreboard</span>
          <span><kbd>V</kbd>3rd Person</span>
        </div>
      </div>
    `;
    this.root.appendChild(this.startOverlay);

    // Loading Screen
    this.loadingOverlay = document.createElement('div');
    this.loadingOverlay.className = 'ss-loading';
    this.loadingOverlay.innerHTML = `
      <div class="ss-badge">Loading Realistic Village Square</div>
      <div class="ss-title" style="font-size:42px;">SHATTER SHOT</div>
      <div id="ss-load-label" style="color:#cbd5e1;font-size:14px;margin-top:6px;">Initializing Havok Physics...</div>
      <div class="ss-load-bar"><div class="ss-load-fill" id="ss-load-fill"></div></div>
    `;
    this.root.appendChild(this.loadingOverlay);
    this.loadingLabelEl = this.loadingOverlay.querySelector('#ss-load-label')!;
    this.loadingFillEl = this.loadingOverlay.querySelector('#ss-load-fill')!;

    this.modeBarEl = this.startOverlay.querySelector('#ss-mode-bar')!;
    this.modeDescEl = this.startOverlay.querySelector('#ss-mode-desc')!;
    this.charGridEl = this.startOverlay.querySelector('#ss-char-grid')!;
    this.gfxBtnsEl = this.startOverlay.querySelector('#ss-gfx-btns')!;
    this.muteBtnEl = this.startOverlay.querySelector('#ss-mute-btn')!;
    this.volSliderEl = this.startOverlay.querySelector('#ss-vol-slider')!;
    this.sensSliderEl = this.startOverlay.querySelector('#ss-sens-slider')!;
    this.sensValEl = this.startOverlay.querySelector('#ss-sens-val')!;
    this.previewNameEl = this.startOverlay.querySelector('#ss-preview-name')!;
    this.previewSubEl = this.startOverlay.querySelector('#ss-preview-sub')!;
    this.netNameInput = this.startOverlay.querySelector('#ss-net-name')!;
    this.netUrlInput = this.startOverlay.querySelector('#ss-net-url')!;
    this.netConnectBtn = this.startOverlay.querySelector('#ss-net-btn')!;
    this.netStatusEl = this.startOverlay.querySelector('#ss-net-status')!;
    this.playBtnEl = this.startOverlay.querySelector('#ss-play-btn')!;
    this.playBtnEl.addEventListener('click', () => this.onPlayClick?.());

    const previewCanvas = this.startOverlay.querySelector<HTMLCanvasElement>('#ss-preview-canvas')!;
    this.charPreview = new CharacterPreview(previewCanvas, character);

    this.muteBtnEl.addEventListener('click', () => {
      this.muted = !this.muted;
      this.muteBtnEl.textContent = this.muted ? 'Muted' : 'Sound On';
      this.muteBtnEl.classList.toggle('active', !this.muted);
      this.onMuteToggle?.(this.muted);
    });
    this.volSliderEl.addEventListener('input', () => {
      const vol = Number(this.volSliderEl.value) / 100;
      if (vol > 0 && this.muted) {
        this.muted = false;
        this.muteBtnEl.textContent = 'Sound On';
        this.muteBtnEl.classList.add('active');
      }
      this.onVolumeChange?.(vol);
    });
    this.sensSliderEl.addEventListener('input', () => {
      const mult = Number(this.sensSliderEl.value) / 100;
      this.sensValEl.textContent = `${mult.toFixed(1)}×`;
      this.onSensitivityChange?.(mult);
    });

    this.netConnectBtn.addEventListener('click', () => {
      if (this.onlineConnected) {
        this.onDisconnectOnline?.();
      } else {
        const url = this.netUrlInput.value.trim();
        const name = this.netNameInput.value.trim() || 'BottleAce';
        if (!url) {
          this.setOnlineStatus(false, 'Enter server URL first (e.g. http://localhost:2567)');
          return;
        }
        this.setOnlineStatus(false, 'Connecting...');
        this.onConnectOnline?.(url, name);
      }
    });

    this.renderModeBar();
    this.renderCharacterGrid();
    this.renderGraphicsButtons();
    this.updatePlayerCracks(0, false);
  }

  public setOnlineStatus(connected: boolean, statusText: string, pingMs?: number): void {
    this.onlineConnected = connected;
    this.netStatusEl.textContent = statusText;
    this.netStatusEl.style.color = connected ? '#4ade80' : '#ffd166';
    this.netConnectBtn.textContent = connected ? 'Disconnect' : 'Connect Online';
    this.netConnectBtn.classList.toggle('disconnect', connected);
    this.netHudPillEl.textContent = connected
      ? `Online${pingMs ? ` · ${pingMs} ms` : ''}`
      : 'Offline Bots';
    this.netHudPillEl.style.color = connected ? '#4ade80' : '#5efce8';
  }

  private renderModeBar(): void {
    this.modeBarEl.innerHTML = '';
    for (const id of GAME_MODE_ORDER) {
      const m = GAME_MODES[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ss-mode-btn${id === this.modeId ? ' active' : ''}`;
      btn.textContent = m.name + (m.scoreLimit ? ` (${m.scoreLimit})` : '');
      btn.addEventListener('click', () => {
        if (this.modeId === id) return;
        this.modeId = id;
        this.renderModeBar();
        this.updatePlayBtnLabel();
        this.onSelectMode?.(id);
      });
      this.modeBarEl.appendChild(btn);
    }
    this.modeDescEl.textContent = GAME_MODES[this.modeId].description;
  }

  private updatePlayBtnLabel(): void {
    const mode = GAME_MODES[this.modeId];
    this.playBtnEl.textContent = `Enter ${mode.shortLabel} as ${this.character.name}`;
  }

  private renderGraphicsButtons(): void {
    this.gfxBtnsEl.innerHTML = '';
    (['low', 'medium', 'high'] as GraphicsQuality[]).forEach((q) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ss-gfx-btn${q === this.graphicsQuality ? ' active' : ''}`;
      btn.textContent = GRAPHICS_PRESETS[q].label;
      btn.addEventListener('click', () => {
        this.graphicsQuality = q;
        this.renderGraphicsButtons();
        this.onSelectGraphics?.(q);
      });
      this.gfxBtnsEl.appendChild(btn);
    });
  }

  private renderCharacterGrid(): void {
    this.charGridEl.innerHTML = '';
    CHARACTER_ORDER.forEach((id, idx) => {
      const c = CHARACTERS[id];
      const card = document.createElement('div');
      card.className = `ss-char-card${c.id === this.character.id ? ' selected' : ''}`;
      const speedPct = Math.round(((c.moveSpeed - 5.2) / 4.5) * 100);
      const crackPct = Math.round((c.crackLimit / 4) * 100);
      card.innerHTML = `
        <div class="ss-char-head">
          <div style="font-size:12.5px;font-weight:900;color:#f8fafc;">
            <span class="ss-char-swatch" style="background:${c.liquidColor};border-color:${c.glassColor}"></span>[${idx + 1}] ${c.name}
          </div>
          <span class="ss-char-role">${c.role}</span>
        </div>
        <div style="font-size:11px;color:#ffd166;font-weight:700;margin-bottom:3px;">
          ${c.weaponName}${c.isHeavyWeapon ? ' · HEAVY' : ''}
        </div>
        <div class="ss-stat-row">
          <span>Cracks: ${c.crackLimit}</span>
          <div class="ss-mini-bar"><div class="ss-mini-fill" style="width:${crackPct}%;background:#5efce8"></div></div>
        </div>
        <div class="ss-stat-row">
          <span>Speed</span>
          <div class="ss-mini-bar"><div class="ss-mini-fill" style="width:${speedPct}%;background:#ffd166"></div></div>
        </div>
        <div class="ss-char-ab">
          <strong style="color:#5efce8">[E] ${c.ability.name}</strong> (${c.ability.cooldownSeconds}s): ${c.ability.description}
        </div>
      `;
      card.addEventListener('click', () => this.onSelectCharacter?.(c.id));
      this.charGridEl.appendChild(card);
    });
  }

  public setLoadingProgress(fraction: number, label: string): void {
    this.loadingFillEl.style.width = `${Math.max(4, Math.min(100, Math.round(fraction * 100)))}%`;
    this.loadingLabelEl.textContent = label;
  }

  public hideLoadingScreen(): void {
    this.loadingOverlay.classList.add('hidden');
  }

  public setCharacter(character: CharacterConfig): void {
    this.character = character;
    this.charNameEl.textContent = character.name;
    this.previewNameEl.textContent = character.name;
    this.previewSubEl.textContent = `${character.role} · ${character.crackLimit} Cracks`;
    void this.charPreview.setCharacter(character);
    this.bottleGlassPathEl.setAttribute('fill', character.glassColor);
    this.bottleLiquidPathEl.setAttribute('fill', character.liquidColor);
    this.abilityNameEl.textContent = character.ability.name;
    this.weaponNameEl.textContent = `${character.weaponName} · [R]`;
    this.updatePlayBtnLabel();
    this.renderCharacterGrid();
    this.updatePlayerCracks(0, false);
  }

  public setPointerLocked(locked: boolean): void {
    if (locked) {
      this.startOverlay.classList.add('hidden');
      this.charPreview.setActive(false);
    } else if (this.matchOverOverlay.classList.contains('hidden')) {
      this.startOverlay.classList.remove('hidden');
      this.charPreview.setActive(true);
    }
  }

  public setSlowMoVisible(active: boolean): void {
    this.slowMoBannerEl.classList.toggle('active', active);
  }

  public showMatchOver(snapshot: MatchSnapshot): void {
    this.matchOverHeadlineEl.textContent = snapshot.winnerHeadline;
    this.matchOverSubEl.textContent = snapshot.winnerSubtitle;
    this.matchOverTableEl.innerHTML = this.buildScoreboardTableHtml(snapshot);
    this.startOverlay.classList.add('hidden');
    this.charPreview.setActive(false);
    this.matchOverOverlay.classList.remove('hidden');
  }

  public hideMatchOver(): void {
    this.matchOverOverlay.classList.add('hidden');
  }

  public updateMatchHud(snapshot: MatchSnapshot, showTabScoreboard: boolean): void {
    const m = snapshot.mode;
    const mins = Math.floor(snapshot.elapsedSeconds / 60);
    const secs = String(Math.floor(snapshot.elapsedSeconds % 60)).padStart(2, '0');

    if (m.teamBased) {
      this.matchBannerEl.innerHTML =
        `<span style="color:${TEAM_STYLES.glass.color}">GLASS ${snapshot.glassScore}</span>` +
        ` <span style="color:#94a3b8;font-weight:700;">/ ${m.scoreLimit} /</span> ` +
        `<span style="color:${TEAM_STYLES.plastic.color}">${snapshot.plasticScore} PLASTIC</span>` +
        ` <span style="color:#64748b;margin-left:8px;font-size:11px;">${mins}:${secs}</span>`;
    } else if (m.scoreLimit !== null) {
      this.matchBannerEl.innerHTML =
        `<span style="color:#5efce8">YOU: ${snapshot.playerScore}</span>` +
        ` <span style="color:#94a3b8;">· Leader:</span> ` +
        `<span style="color:#ffd166">${snapshot.leaderName} (${snapshot.leaderScore}/${m.scoreLimit})</span>` +
        ` <span style="color:#64748b;margin-left:8px;font-size:11px;">${mins}:${secs}</span>`;
    } else {
      this.matchBannerEl.innerHTML =
        `Bot Practice · <span style="color:#ffd166">Shatters: ${snapshot.playerScore}</span>` +
        ` <span style="color:#64748b;margin-left:8px;font-size:11px;">${mins}:${secs}</span>`;
    }

    this.scoreboardOverlay.classList.toggle('active', showTabScoreboard);
    if (showTabScoreboard) {
      this.scoreboardBodyEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;color:#ffd166;">${m.name} — Village Square</strong>
          <span style="font-size:12px;color:#94a3b8;">${mins}:${secs}</span>
        </div>
        ${this.buildScoreboardTableHtml(snapshot)}
      `;
    }
  }

  private buildScoreboardTableHtml(snapshot: MatchSnapshot): string {
    const renderRows = (rows: CombatantStats[]) =>
      rows
        .map((r) => {
          const teamTag =
            r.team === 'glass'
              ? `<span style="color:${TEAM_STYLES.glass.color};font-weight:800;">GLASS</span>`
              : r.team === 'plastic'
              ? `<span style="color:${TEAM_STYLES.plastic.color};font-weight:800;">PLASTIC</span>`
              : '—';
          return `
            <tr class="${r.isPlayer ? 'me' : ''}">
              <td>${r.name}${r.isPlayer ? ' (You)' : ''}</td>
              <td>${CHARACTERS[r.characterId].name}</td>
              ${snapshot.mode.teamBased ? `<td>${teamTag}</td>` : ''}
              <td style="color:#ffd166;font-weight:800;">${r.shatters}</td>
              <td>${r.capShots}</td>
              <td style="color:#94a3b8;">${r.deaths}</td>
            </tr>
          `;
        })
        .join('');

    return `
      <table class="ss-sb-table">
        <thead>
          <tr>
            <th>Bottle</th>
            <th>Character</th>
            ${snapshot.mode.teamBased ? '<th>Team</th>' : ''}
            <th>Shatters</th>
            <th>Cap Shots</th>
            <th>Deaths</th>
          </tr>
        </thead>
        <tbody>${renderRows(snapshot.rows)}</tbody>
      </table>
    `;
  }

  public updatePlayerCracks(cracks: number, isHealing: boolean): void {
    const limit = this.character.crackLimit;
    const intact = Math.max(0, limit - cracks);

    this.crackSegsEl.innerHTML = '';
    for (let i = 0; i < limit; i++) {
      const seg = document.createElement('div');
      seg.className = 'ss-crack-seg';
      if (i >= intact) seg.classList.add('cracked');
      else if (intact === 1) seg.classList.add('warning');
      this.crackSegsEl.appendChild(seg);
    }

    this.bottleSvgCrackEl.setAttribute('opacity', cracks > 0 ? String(Math.min(1, 0.45 + cracks * 0.25)) : '0');
    this.damageVignetteEl.style.opacity = cracks > 0 ? String(Math.min(0.85, (cracks / limit) * 0.78)) : '0';

    if (cracks === 0) {
      this.healthStatusEl.textContent = 'Glass Intact';
      this.healthStatusEl.style.color = '#5efce8';
    } else if (isHealing) {
      this.healthStatusEl.textContent = 'Mending cracks...';
      this.healthStatusEl.style.color = '#4ade80';
    } else if (intact === 1) {
      this.healthStatusEl.textContent = '1 hit from shatter! Hide 5s';
      this.healthStatusEl.style.color = '#ff6b35';
    } else {
      this.healthStatusEl.textContent = 'Cracked & Leaking';
      this.healthStatusEl.style.color = '#ffd166';
    }
  }

  public updateAbility(state: AbilityState): void {
    this.abilityNameEl.textContent = state.name;
    const ready = state.cooldownRemaining <= 0.05;
    this.abilityBoxEl.classList.toggle('cooling', !ready);
    if (ready) {
      this.abilityStateEl.textContent = 'READY';
      this.abilityStateEl.style.color = '#5efce8';
      this.abilityBarEl.style.width = '100%';
    } else {
      this.abilityStateEl.textContent = `${state.cooldownRemaining.toFixed(1)}s`;
      this.abilityStateEl.style.color = '#94a3b8';
      this.abilityBarEl.style.width = `${Math.max(0, Math.min(100, (1 - state.cooldownRemaining / state.cooldownTotal) * 100))}%`;
    }

    if (state.shieldCharges > 0) {
      this.shieldBadgeEl.style.display = 'block';
      this.shieldBadgeEl.style.color = '#7dd3fc';
      this.shieldBadgeEl.textContent = `SHIELD ACTIVE: ${state.shieldCharges} hits left`;
    } else if (state.radarRemaining > 0) {
      this.shieldBadgeEl.style.display = 'block';
      this.shieldBadgeEl.style.color = '#ffd166';
      this.shieldBadgeEl.textContent = `RADAR REVEAL: ${state.radarRemaining.toFixed(1)}s`;
    } else {
      this.shieldBadgeEl.style.display = 'none';
    }
  }

  public setRespawnCountdown(remainingSeconds: number | null): void {
    if (remainingSeconds === null) {
      this.respawnOverlay.classList.remove('active');
    } else {
      this.respawnOverlay.classList.add('active');
      this.respawnSecondsEl.textContent = Math.max(0, remainingSeconds).toFixed(1);
    }
  }

  public showHitFeedback(result: HitResult): void {
    this.hitMarkerEl.classList.remove('active', 'cap');
    this.capLabelEl.classList.remove('active');
    void this.hitMarkerEl.offsetWidth;

    this.hitMarkerEl.classList.add('active');
    if (result.isCapShot) {
      this.hitMarkerEl.classList.add('cap');
      this.capLabelEl.textContent = result.shattered ? 'CAP SHATTER!' : `CAP SHOT! (+${result.appliedCracks})`;
      this.capLabelEl.classList.add('active');
    }

    if (this.hitMarkerTimeout !== null) window.clearTimeout(this.hitMarkerTimeout);
    this.hitMarkerTimeout = window.setTimeout(() => {
      this.hitMarkerEl.classList.remove('active', 'cap');
      this.capLabelEl.classList.remove('active');
    }, result.isCapShot ? 420 : 180);

    if (result.shattered) {
      this.pushKillFeed(`You shattered ${result.targetName}${result.isCapShot ? ' (CAP SHOT!)' : ''}`, result.isCapShot);
    }
  }

  public pushKillFeed(text: string, highlight = false): void {
    const item = document.createElement('div');
    item.className = `ss-kf-item${highlight ? ' cap' : ''}`;
    item.textContent = text;
    this.killFeedEl.prepend(item);
    while (this.killFeedEl.children.length > 5) this.killFeedEl.lastElementChild?.remove();
    window.setTimeout(() => item.remove(), 4500);
  }

  public showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => this.toastEl.classList.remove('visible'), 2200);
  }

  public updateAmmo(state: AmmoState): void {
    this.weaponNameEl.textContent = `${state.weaponName} · [R]`;
    this.ammoValueEl.textContent = state.reloading ? '...' : String(state.ammo);
    this.magValueEl.textContent = String(state.magazineSize);
    this.reloadWrapEl.classList.toggle('active', state.reloading);
    this.reloadFillEl.style.width = `${Math.round(state.reloadProgress * 100)}%`;
  }

  public updateTelemetry(fps: number, telemetry: PlayerTelemetry): void {
    this.fpsValueEl.textContent = Math.round(fps).toString();
    this.speedValueEl.textContent = telemetry.speed.toFixed(1);
    this.viewModeEl.textContent = telemetry.thirdPerson ? '3rd Person (V)' : '1st Person (V)';
  }

  public updateMinimap(
    playerX: number,
    playerZ: number,
    playerYaw: number,
    blips: MinimapBlip[],
    radarActive: boolean
  ): void {
    this.minimap.update(playerX, playerZ, playerYaw, blips, radarActive);
  }

  public dispose(): void {
    this.charPreview.dispose();
  }
}
