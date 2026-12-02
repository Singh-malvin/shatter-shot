/**
 * Centralized keyboard + pointer-lock mouse input manager.
 *
 * Handles WASD movement, Space jump, Shift sprint, Left-Click shooting,
 * Right-Click sniper zoom, E ability, R reload, V camera toggle, H self-crack test,
 * and 1-6 instant bottle character switching.
 */

import { CHARACTER_ORDER, CharacterId } from '../config/characters';

export class InputManager {
  private readonly canvas: HTMLCanvasElement;
  private readonly keysDown = new Set<string>();
  private jumpQueued = false;
  private firing = false;
  private aiming = false;
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private pointerLocked = false;

  public onPointerLockChange?: (locked: boolean) => void;
  public onToggleCameraView?: () => void;
  public onAbilityKey?: () => void;
  public onReloadKey?: () => void;
  public onTestDamageKey?: () => void;
  public onSelectCharacter?: (id: CharacterId) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.bindEvents();
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public requestPointerLock(): void {
    if (document.pointerLockElement !== this.canvas) {
      this.canvas.requestPointerLock?.();
    }
  }

  public isKeyDown(code: string): boolean {
    return this.keysDown.has(code);
  }

  public isFiring(): boolean {
    return this.pointerLocked && this.firing;
  }

  public isAiming(): boolean {
    return this.pointerLocked && this.aiming;
  }

  public isScoreboardHeld(): boolean {
    return this.keysDown.has('Tab');
  }

  public getMoveAxes(): { x: number; z: number } {
    const forward = (this.keysDown.has('KeyW') ? 1 : 0) - (this.keysDown.has('KeyS') ? 1 : 0);
    const strafe = (this.keysDown.has('KeyD') ? 1 : 0) - (this.keysDown.has('KeyA') ? 1 : 0);
    const len = Math.hypot(strafe, forward);
    if (len > 1) {
      return { x: strafe / len, z: forward / len };
    }
    return { x: strafe, z: forward };
  }

  public isSprinting(): boolean {
    return this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight');
  }

  public consumeJumpPress(): boolean {
    const pressed = this.jumpQueued;
    this.jumpQueued = false;
    return pressed;
  }

  public consumeLookDelta(): { dx: number; dy: number } {
    const dx = this.lookDeltaX;
    const dy = this.lookDeltaY;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    return { dx, dy };
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) {
      e.preventDefault();
    }
    const wasDown = this.keysDown.has(e.code);
    this.keysDown.add(e.code);

    if (!wasDown) {
      if (e.code === 'Space') this.jumpQueued = true;
      if (e.code === 'KeyV') this.onToggleCameraView?.();
      if (e.code === 'KeyE') this.onAbilityKey?.();
      if (e.code === 'KeyR') this.onReloadKey?.();
      if (e.code === 'KeyH') this.onTestDamageKey?.();

      // Quick character hot-swap with keys 1-6
      if (e.code.startsWith('Digit')) {
        const idx = Number(e.code.slice(5)) - 1;
        if (idx >= 0 && idx < CHARACTER_ORDER.length) {
          this.onSelectCharacter?.(CHARACTER_ORDER[idx]);
        }
      }
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private readonly handleMouseDown = (e: MouseEvent): void => {
    if (!this.pointerLocked) return;
    if (e.button === 0) this.firing = true;
    if (e.button === 2) this.aiming = true;
  };

  private readonly handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.firing = false;
    if (e.button === 2) this.aiming = false;
  };

  private readonly handleContextMenu = (e: MouseEvent): void => {
    if (this.pointerLocked) e.preventDefault();
  };

  private readonly handleBlur = (): void => {
    this.keysDown.clear();
    this.jumpQueued = false;
    this.firing = false;
    this.aiming = false;
  };

  private readonly handleMouseMove = (e: MouseEvent): void => {
    if (!this.pointerLocked) return;
    const dx = Math.max(-180, Math.min(180, e.movementX));
    const dy = Math.max(-180, Math.min(180, e.movementY));
    this.lookDeltaX += dx;
    this.lookDeltaY += dy;
  };

  private readonly handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    if (!this.pointerLocked) {
      this.keysDown.clear();
      this.jumpQueued = false;
      this.firing = false;
      this.aiming = false;
      this.lookDeltaX = 0;
      this.lookDeltaY = 0;
    }
    this.onPointerLockChange?.(this.pointerLocked);
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('mousemove', this.handleMouseMove);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('mousemove', this.handleMouseMove);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
  }
}
