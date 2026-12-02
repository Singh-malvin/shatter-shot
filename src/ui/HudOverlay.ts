/**
 * Phase 2 Combat HUD & Pointer-Lock Overlay for Shatter Shot.
 *
 * Displays:
 *  - Bottle crack-segment health icon (1-4 visual segments, no numeric HP bar!)
 *  - Subtle screen-edge glass crack vignette when damaged & green pulse when healing
 *  - Crisp dynamic crosshair + body hit marker (`X`) + gold-red `CAP SHOT!` double-X
 *  - Ammo counter, reload bar, and ability badge
 *  - Live shatter kill feed + 3-second crate respawn banner
 */

import { CharacterConfig } from '../config/characters';
import { PlayerTelemetry } from '../core/FirstPersonController';
import { AmmoState } from '../core/WeaponSystem';
import { HitResult } from '../characters/BottleEntity';

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly startOverlay: HTMLDivElement;
  private readonly respawnOverlay: HTMLDivElement;
  private readonly respawnSecondsEl: HTMLSpanElement;
  private readonly fpsValueEl: HTMLSpanElement;
  private readonly speedValueEl: HTMLSpanElement;
  private readonly viewModeEl: HTMLSpanElement;
  private readonly crackSegsEl: HTMLDivElement;
  private readonly healthStatusEl: HTMLDivElement;
  private readonly bottleSvgCrackEl: SVGElement;
  private readonly ammoValueEl: HTMLSpanElement;
  private readonly magValueEl: HTMLSpanElement;
  private readonly reloadFillEl: HTMLDivElement;
  private readonly reloadWrapEl: HTMLDivElement;
  private readonly hitMarkerEl: HTMLDivElement;
  private readonly capLabelEl: HTMLDivElement;
  private readonly damageVignetteEl: HTMLDivElement;
  private readonly killFeedEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly shatterScoreEl: HTMLSpanElement;

  private readonly character: CharacterConfig;
  private hitMarkerTimeout: number | null = null;
  private toastTimeout: number | null = null;
  private shattersCount = 0;

  public onPlayClick?: () => void;

  constructor(container: HTMLElement, character: CharacterConfig, offlineOnly: boolean) {
    this.root = container;
    this.character = character;
    this.root.innerHTML = '';

    const style = document.createElement('style');
    style.textContent = `
      .ss-overlay {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: radial-gradient(circle at center, rgba(15, 23, 42, 0.52), rgba(10, 15, 28, 0.86));
        backdrop-filter: blur(6px);
        pointer-events: auto;
        transition: opacity 0.2s ease;
        z-index: 30;
      }
      .ss-overlay.hidden {
        opacity: 0;
        pointer-events: none;
      }
      .ss-card {
        width: min(490px, 92vw);
        background: rgba(20, 29, 46, 0.95);
        border: 2px solid rgba(46, 196, 182, 0.7);
        border-radius: 18px;
        padding: 26px 28px;
        text-align: center;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
      }
      .ss-badge {
        display: inline-block;
        padding: 4px 12px;
        border-radius: 999px;
        background: rgba(255, 107, 53, 0.18);
        border: 1px solid rgba(255, 107, 53, 0.65);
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
        line-height: 1.45;
        margin-bottom: 18px;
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
        margin-bottom: 16px;
      }
      .ss-play-btn:hover {
        transform: translateY(-1px);
        filter: brightness(1.08);
      }
      .ss-controls {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 7px 12px;
        text-align: left;
        font-size: 12.5px;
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
      .ss-crosshair span {
        position: absolute;
        background: rgba(255, 255, 255, 0.94);
        box-shadow: 0 0 4px rgba(0, 0, 0, 0.85);
      }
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
      .ss-hitmarker.active {
        opacity: 1;
        transform: translate(-50%, -50%) scale(1.08);
      }
      .ss-hitmarker::before,
      .ss-hitmarker::after {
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
      .ss-hitmarker.cap::before,
      .ss-hitmarker.cap::after {
        background: #ffd166;
        box-shadow: 0 0 12px rgba(255, 107, 53, 0.95);
        width: 3.5px;
      }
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
      .ss-cap-label.active {
        opacity: 1;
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
        background: rgba(15, 23, 42, 0.74);
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 10px;
        padding: 7px 12px;
        font-size: 12px;
        font-weight: 600;
        color: #e2e8f0;
        backdrop-filter: blur(4px);
      }
      .ss-killfeed {
        position: fixed;
        top: 56px;
        right: 16px;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 6px;
        max-width: 320px;
      }
      .ss-kf-item {
        background: rgba(15, 23, 42, 0.82);
        border-left: 3px solid #ff6b35;
        border-radius: 8px;
        padding: 6px 11px;
        font-size: 12px;
        font-weight: 700;
        color: #f8fafc;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
      }
      .ss-kf-item.cap {
        border-left-color: #ffd166;
      }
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
      .ss-crack-segs {
        display: flex;
        gap: 6px;
        margin-top: 5px;
      }
      .ss-crack-seg {
        width: 24px;
        height: 10px;
        border-radius: 4px;
        background: #2ec4b6;
        box-shadow: 0 0 8px rgba(46, 196, 182, 0.55);
        transition: background 0.2s ease, transform 0.15s ease, opacity 0.2s ease;
      }
      .ss-crack-seg.cracked {
        background: rgba(239, 35, 60, 0.24);
        border: 1px dashed rgba(239, 35, 60, 0.85);
        box-shadow: none;
        transform: scale(0.92);
      }
      .ss-crack-seg.warning {
        background: #ff6b35;
        box-shadow: 0 0 10px rgba(255, 107, 53, 0.75);
      }
      .ss-bottom-right {
        position: fixed;
        bottom: 18px;
        right: 18px;
        min-width: 175px;
        background: rgba(15, 23, 42, 0.82);
        border: 1px solid rgba(255, 209, 102, 0.45);
        border-radius: 14px;
        padding: 10px 16px;
        text-align: right;
        backdrop-filter: blur(4px);
      }
      .ss-ammo-row {
        font-size: 28px;
        font-weight: 900;
        line-height: 1;
        color: #f8fafc;
      }
      .ss-ammo-mag {
        font-size: 14px;
        font-weight: 700;
        color: #94a3b8;
      }
      .ss-reload-bar {
        margin-top: 6px;
        height: 5px;
        width: 100%;
        border-radius: 99px;
        background: rgba(255, 255, 255, 0.14);
        overflow: hidden;
        opacity: 0;
        transition: opacity 0.12s ease;
      }
      .ss-reload-bar.active {
        opacity: 1;
      }
      .ss-reload-fill {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, #ffd166, #ff6b35);
      }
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
      .ss-respawn-banner.active {
        opacity: 1;
      }
      .ss-toast {
        position: fixed;
        bottom: 88px;
        left: 50%;
        transform: translateX(-50%);
        background: rgba(15, 23, 42, 0.9);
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

    const hud = document.createElement('div');
    hud.className = 'ss-hud';
    hud.innerHTML = `
      <div class="ss-vignette" id="ss-vignette"></div>
      <div class="ss-crosshair">
        <span class="ss-ch-t"></span>
        <span class="ss-ch-b"></span>
        <span class="ss-ch-l"></span>
        <span class="ss-ch-r"></span>
      </div>
      <div class="ss-hitmarker" id="ss-hitmarker"></div>
      <div class="ss-cap-label" id="ss-cap-label">CAP SHOT!</div>

      <div class="ss-topbar">
        <div class="ss-pill">
          <strong>SHATTER SHOT</strong> · Village Square (Greybox) · Shatters: <span id="ss-shatters" style="color:#ffd166">0</span> · ${offlineOnly ? 'Offline Solo' : 'Multiplayer'}
        </div>
        <div class="ss-pill">
          <span id="ss-fps">60</span> FPS · <span id="ss-speed">0.0</span> m/s · <span id="ss-view">1st Person (V)</span>
        </div>
      </div>

      <div class="ss-killfeed" id="ss-killfeed"></div>

      <div class="ss-bottom-left">
        <svg width="28" height="44" viewBox="0 0 26 42" fill="none" aria-label="Bottle crack status">
          <rect x="9" y="1" width="8" height="4" rx="1.5" fill="#ef233c"/>
          <path d="M10 5H16V12L21 18V37C21 39.2 19.2 41 17 41H9C6.8 41 5 39.2 5 37V18L10 12V5Z" fill="${character.glassColor}" fill-opacity="0.32" stroke="#5efce8" stroke-width="2"/>
          <path d="M7 22H19V37C19 38.1 18.1 39 17 39H9C7.9 39 7 38.1 7 37V22Z" fill="${character.liquidColor}"/>
          <path id="ss-bottle-crack-svg" d="M14 14L11 21L16 25L12 33" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0"/>
        </svg>
        <div>
          <div style="font-size: 13px; font-weight: 800; color: #f8fafc;">${character.name}</div>
          <div id="ss-health-status" style="font-size: 11px; color: #94a3b8;">Glass Intact</div>
          <div class="ss-crack-segs" id="ss-crack-segs"></div>
        </div>
      </div>

      <div class="ss-bottom-right">
        <div style="font-size: 11px; font-weight: 700; color: #94a3b8; margin-bottom: 3px;">FIZZ BLASTER · [R] Reload</div>
        <div class="ss-ammo-row">
          <span id="ss-ammo">${character.magazineSize}</span>
          <span class="ss-ammo-mag">/ <span id="ss-mag">${character.magazineSize}</span></span>
        </div>
        <div class="ss-reload-bar" id="ss-reload-bar">
          <div class="ss-reload-fill" id="ss-reload-fill"></div>
        </div>
      </div>

      <div class="ss-toast" id="ss-toast"></div>
    `;
    this.root.appendChild(hud);

    this.fpsValueEl = hud.querySelector('#ss-fps')!;
    this.speedValueEl = hud.querySelector('#ss-speed')!;
    this.viewModeEl = hud.querySelector('#ss-view')!;
    this.crackSegsEl = hud.querySelector('#ss-crack-segs')!;
    this.healthStatusEl = hud.querySelector('#ss-health-status')!;
    this.bottleSvgCrackEl = hud.querySelector('#ss-bottle-crack-svg')!;
    this.ammoValueEl = hud.querySelector('#ss-ammo')!;
    this.magValueEl = hud.querySelector('#ss-mag')!;
    this.reloadWrapEl = hud.querySelector('#ss-reload-bar')!;
    this.reloadFillEl = hud.querySelector('#ss-reload-fill')!;
    this.hitMarkerEl = hud.querySelector('#ss-hitmarker')!;
    this.capLabelEl = hud.querySelector('#ss-cap-label')!;
    this.damageVignetteEl = hud.querySelector('#ss-vignette')!;
    this.killFeedEl = hud.querySelector('#ss-killfeed')!;
    this.toastEl = hud.querySelector('#ss-toast')!;
    this.shatterScoreEl = hud.querySelector('#ss-shatters')!;

    this.updatePlayerCracks(0, false);

    // Respawn crate overlay
    this.respawnOverlay = document.createElement('div');
    this.respawnOverlay.className = 'ss-respawn-banner';
    this.respawnOverlay.innerHTML = `
      <div style="font-size: 36px; font-weight: 900; color: #ff6b35; text-shadow: 0 4px 18px rgba(0,0,0,0.8);">SHATTERED!</div>
      <div style="font-size: 16px; color: #e2e8f0; margin-top: 8px;">Dropping fresh bottle from crate in <strong id="ss-respawn-sec" style="color:#ffd166">3.0</strong>s...</div>
    `;
    this.root.appendChild(this.respawnOverlay);
    this.respawnSecondsEl = this.respawnOverlay.querySelector('#ss-respawn-sec')!;

    // Click-to-Play Overlay
    this.startOverlay = document.createElement('div');
    this.startOverlay.className = 'ss-overlay';
    this.startOverlay.innerHTML = `
      <div class="ss-card">
        <div class="ss-badge">Phase 2 · Village Square & Shatter Combat</div>
        <div class="ss-title">SHATTER SHOT</div>
        <div class="ss-subtitle">
          Explore the new <strong>Village Square</strong> greybox (fountain, bell tower, shops & stalls).<br/>
          Shoot target bottles to crack & shatter them — aim for the red <strong>Cap</strong> for +1 bonus crack!
        </div>
        <button class="ss-play-btn" id="ss-play-btn">Click to Enter Village Square</button>
        <div class="ss-controls">
          <div><kbd>LMB</kbd>Fire Fizz Bubbles</div>
          <div><kbd>R</kbd>Reload Magazine</div>
          <div><kbd>WASD</kbd>Move / <kbd>Shift</kbd>Sprint</div>
          <div><kbd>Space</kbd>Jump</div>
          <div><kbd>V</kbd>1st / 3rd Person</div>
          <div><kbd>H</kbd>Test Self-Crack / Heal</div>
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

  public updatePlayerCracks(cracks: number, isHealing: boolean): void {
    const limit = this.character.crackLimit;
    const intact = Math.max(0, limit - cracks);

    this.crackSegsEl.innerHTML = '';
    for (let i = 0; i < limit; i++) {
      const seg = document.createElement('div');
      seg.className = 'ss-crack-seg';
      if (i >= intact) {
        seg.classList.add('cracked');
      } else if (intact === 1) {
        seg.classList.add('warning');
      }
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
    // Force reflow for crisp repeated hit pulse
    void this.hitMarkerEl.offsetWidth;

    this.hitMarkerEl.classList.add('active');
    if (result.isCapShot) {
      this.hitMarkerEl.classList.add('cap');
      this.capLabelEl.textContent = result.shattered ? 'CAP SHATTER!' : `CAP SHOT! (+${result.appliedCracks})`;
      this.capLabelEl.classList.add('active');
    }

    if (this.hitMarkerTimeout !== null) {
      window.clearTimeout(this.hitMarkerTimeout);
    }
    this.hitMarkerTimeout = window.setTimeout(() => {
      this.hitMarkerEl.classList.remove('active', 'cap');
      this.capLabelEl.classList.remove('active');
    }, result.isCapShot ? 420 : 180);

    if (result.shattered) {
      this.shattersCount++;
      this.shatterScoreEl.textContent = String(this.shattersCount);
      this.pushKillFeed(`You shattered ${result.targetName}${result.isCapShot ? ' (CAP SHOT!)' : ''}`, result.isCapShot);
    }
  }

  public pushKillFeed(text: string, highlight = false): void {
    const item = document.createElement('div');
    item.className = `ss-kf-item${highlight ? ' cap' : ''}`;
    item.textContent = text;
    this.killFeedEl.prepend(item);

    while (this.killFeedEl.children.length > 4) {
      this.killFeedEl.lastElementChild?.remove();
    }
    window.setTimeout(() => item.remove(), 4500);
  }

  public showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');
    if (this.toastTimeout !== null) {
      window.clearTimeout(this.toastTimeout);
    }
    this.toastTimeout = window.setTimeout(() => {
      this.toastEl.classList.remove('visible');
    }, 2200);
  }

  public updateAmmo(state: AmmoState): void {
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
}
