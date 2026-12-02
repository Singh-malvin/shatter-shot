/**
 * Minimal Phase 1 HUD & Pointer-Lock Welcome Overlay.
 *
 * Shows:
 * - Click-to-Play overlay when pointer lock is inactive
 * - Clean center crosshair + bottle crack-segment health icon preview (3 segments for Soda)
 * - Controls hint & live FPS / speed / camera mode badge
 */

import { CharacterConfig } from '../config/characters';
import { PlayerTelemetry } from '../core/FirstPersonController';

export class Phase1Overlay {
  private readonly root: HTMLElement;
  private readonly startOverlay: HTMLDivElement;
  private readonly hudLayer: HTMLDivElement;
  private readonly fpsValueEl: HTMLSpanElement;
  private readonly speedValueEl: HTMLSpanElement;
  private readonly viewModeEl: HTMLSpanElement;
  private readonly toastEl: HTMLDivElement;
  private toastTimeout: number | null = null;

  public onPlayClick?: () => void;

  constructor(container: HTMLElement, character: CharacterConfig, offlineOnly: boolean) {
    this.root = container;
    this.root.innerHTML = '';

    // Inject scoped styles cleanly
    const style = document.createElement('style');
    style.textContent = `
      .ss-overlay {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: radial-gradient(circle at center, rgba(15, 23, 42, 0.55), rgba(10, 15, 28, 0.86));
        backdrop-filter: blur(6px);
        pointer-events: auto;
        transition: opacity 0.2s ease;
      }
      .ss-overlay.hidden {
        opacity: 0;
        pointer-events: none;
      }
      .ss-card {
        width: min(460px, 92vw);
        background: rgba(20, 29, 46, 0.94);
        border: 2px solid rgba(46, 196, 182, 0.65);
        border-radius: 18px;
        padding: 28px 30px;
        text-align: center;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
      }
      .ss-badge {
        display: inline-block;
        padding: 4px 12px;
        border-radius: 999px;
        background: rgba(255, 107, 53, 0.18);
        border: 1px solid rgba(255, 107, 53, 0.6);
        color: #ff9f68;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        margin-bottom: 10px;
      }
      .ss-title {
        font-size: 38px;
        font-weight: 900;
        letter-spacing: -0.02em;
        background: linear-gradient(135deg, #5efce8 0%, #ffd166 55%, #ff6b35 100%);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        margin-bottom: 6px;
      }
      .ss-subtitle {
        color: #cbd5e1;
        font-size: 14px;
        margin-bottom: 20px;
      }
      .ss-play-btn {
        width: 100%;
        padding: 14px 20px;
        border: none;
        border-radius: 12px;
        background: linear-gradient(135deg, #2ec4b6, #0ea5e9);
        color: #07131f;
        font-size: 17px;
        font-weight: 800;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(46, 196, 182, 0.35);
        transition: transform 0.12s ease, filter 0.12s ease;
        margin-bottom: 18px;
      }
      .ss-play-btn:hover {
        transform: translateY(-1px);
        filter: brightness(1.08);
      }
      .ss-controls {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 8px 14px;
        text-align: left;
        font-size: 13px;
        color: #cbd5e1;
        background: rgba(15, 23, 42, 0.65);
        border-radius: 12px;
        padding: 12px 14px;
      }
      .ss-controls kbd {
        display: inline-block;
        min-width: 24px;
        padding: 2px 6px;
        margin-right: 6px;
        border-radius: 5px;
        background: rgba(255, 255, 255, 0.12);
        border: 1px solid rgba(255, 255, 255, 0.22);
        color: #fff;
        font-family: inherit;
        font-weight: 700;
        font-size: 11px;
        text-align: center;
      }
      .ss-hud {
        position: fixed;
        inset: 0;
        pointer-events: none;
      }
      .ss-crosshair {
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 20px;
        height: 20px;
      }
      .ss-crosshair::before,
      .ss-crosshair::after {
        content: '';
        position: absolute;
        background: rgba(255, 255, 255, 0.92);
        box-shadow: 0 0 4px rgba(0, 0, 0, 0.7);
      }
      .ss-crosshair::before {
        width: 2px;
        height: 16px;
        left: 9px;
        top: 2px;
      }
      .ss-crosshair::after {
        height: 2px;
        width: 16px;
        top: 9px;
        left: 2px;
      }
      .ss-topbar {
        position: fixed;
        top: 14px;
        left: 16px;
        right: 16px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
      }
      .ss-pill {
        background: rgba(15, 23, 42, 0.72);
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 10px;
        padding: 7px 12px;
        font-size: 12px;
        font-weight: 600;
        color: #e2e8f0;
        backdrop-filter: blur(4px);
      }
      .ss-bottom-left {
        position: fixed;
        bottom: 18px;
        left: 18px;
        display: flex;
        align-items: center;
        gap: 12px;
        background: rgba(15, 23, 42, 0.78);
        border: 1px solid rgba(46, 196, 182, 0.45);
        border-radius: 14px;
        padding: 10px 14px;
        backdrop-filter: blur(4px);
      }
      .ss-crack-segs {
        display: flex;
        gap: 5px;
        margin-top: 4px;
      }
      .ss-crack-seg {
        width: 22px;
        height: 9px;
        border-radius: 4px;
        background: #2ec4b6;
        box-shadow: 0 0 8px rgba(46, 196, 182, 0.5);
      }
      .ss-toast {
        position: fixed;
        bottom: 84px;
        left: 50%;
        transform: translateX(-50%);
        background: rgba(15, 23, 42, 0.88);
        border: 1px solid rgba(255, 209, 102, 0.65);
        color: #ffd166;
        padding: 8px 16px;
        border-radius: 999px;
        font-size: 13px;
        font-weight: 700;
        opacity: 0;
        transition: opacity 0.2s ease;
      }
      .ss-toast.visible {
        opacity: 1;
      }
    `;
    this.root.appendChild(style);

    // HUD Layer
    this.hudLayer = document.createElement('div');
    this.hudLayer.className = 'ss-hud';
    this.hudLayer.innerHTML = `
      <div class="ss-crosshair"></div>
      <div class="ss-topbar">
        <div class="ss-pill">
          <strong>SHATTER SHOT</strong> · Phase 1 Greybox · ${offlineOnly ? 'Offline Solo Mode' : 'Multiplayer Configured'}
        </div>
        <div class="ss-pill">
          <span id="ss-fps">60</span> FPS · <span id="ss-speed">0.0</span> m/s · <span id="ss-view">1st Person (V)</span>
        </div>
      </div>
      <div class="ss-bottom-left">
        <svg width="26" height="42" viewBox="0 0 26 42" fill="none" aria-label="Bottle health icon">
          <rect x="9" y="1" width="8" height="4" rx="1.5" fill="#ef233c"/>
          <path d="M10 5H16V12L21 18V37C21 39.2 19.2 41 17 41H9C6.8 41 5 39.2 5 37V18L10 12V5Z" fill="#2ec4b6" fill-opacity="0.35" stroke="#5efce8" stroke-width="2"/>
          <path d="M7 22H19V37C19 38.1 18.1 39 17 39H9C7.9 39 7 38.1 7 37V22Z" fill="#ff6b35"/>
        </svg>
        <div>
          <div style="font-size: 13px; font-weight: 800; color: #f8fafc;">${character.name}</div>
          <div style="font-size: 11px; color: #94a3b8;">Crack Limit: ${character.crackLimit} hits</div>
          <div class="ss-crack-segs">
            ${Array.from({ length: character.crackLimit })
              .map(() => '<div class="ss-crack-seg"></div>')
              .join('')}
          </div>
        </div>
      </div>
      <div class="ss-toast" id="ss-toast"></div>
    `;
    this.root.appendChild(this.hudLayer);

    this.fpsValueEl = this.hudLayer.querySelector('#ss-fps')!;
    this.speedValueEl = this.hudLayer.querySelector('#ss-speed')!;
    this.viewModeEl = this.hudLayer.querySelector('#ss-view')!;
    this.toastEl = this.hudLayer.querySelector('#ss-toast')!;

    // Click-to-Play Overlay
    this.startOverlay = document.createElement('div');
    this.startOverlay.className = 'ss-overlay';
    this.startOverlay.innerHTML = `
      <div class="ss-card">
        <div class="ss-badge">Phase 1 · Movement & Greybox Test</div>
        <div class="ss-title">SHATTER SHOT</div>
        <div class="ss-subtitle">
          Play as <strong>${character.name}</strong> in the Blender-built Greybox Arena.<br/>
          Click below to lock mouse cursor and explore!
        </div>
        <button class="ss-play-btn" id="ss-play-btn">Click to Enter Arena</button>
        <div class="ss-controls">
          <div><kbd>WASD</kbd>Move</div>
          <div><kbd>Mouse</kbd>Look around</div>
          <div><kbd>Space</kbd>Jump</div>
          <div><kbd>Shift</kbd>Sprint</div>
          <div><kbd>V</kbd>1st / 3rd Person</div>
          <div><kbd>Esc</kbd>Unlock cursor</div>
        </div>
      </div>
    `;
    this.root.appendChild(this.startOverlay);

    const btn = this.startOverlay.querySelector<HTMLButtonElement>('#ss-play-btn')!;
    btn.addEventListener('click', () => {
      this.onPlayClick?.();
    });
  }

  public setPointerLocked(locked: boolean): void {
    this.startOverlay.classList.toggle('hidden', locked);
  }

  public showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');
    if (this.toastTimeout !== null) {
      window.clearTimeout(this.toastTimeout);
    }
    this.toastTimeout = window.setTimeout(() => {
      this.toastEl.classList.remove('visible');
    }, 2000);
  }

  public updateTelemetry(fps: number, telemetry: PlayerTelemetry): void {
    this.fpsValueEl.textContent = Math.round(fps).toString();
    this.speedValueEl.textContent = telemetry.speed.toFixed(1);
    this.viewModeEl.textContent = telemetry.thirdPerson ? '3rd Person (V)' : '1st Person (V)';
  }
}
