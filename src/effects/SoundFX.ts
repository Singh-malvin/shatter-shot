/**
 * Procedural Web Audio API sound effects for Shatter Shot (Phase 7 Audio Polish).
 *
 * Features:
 *  - Master GainNode with persisted volume (0–100%) and mute toggle
 *  - Distinct audio signatures for all 6 weapons + all 6 special abilities
 *  - Glass crack, Cap Shot chime, shatter burst, reload fizz, crate drop, heal mend
 *  - Cobblestone footsteps & subtle cartoon glass-clink landing SFX
 */

import { WeaponStyle } from '../config/characters';

const STORAGE_VOL_KEY = 'shatter_shot_volume';
const STORAGE_MUTE_KEY = 'shatter_shot_muted';

export class SoundFX {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volume = 0.8;
  private muted = false;

  constructor() {
    try {
      const savedVol = window.localStorage.getItem(STORAGE_VOL_KEY);
      if (savedVol !== null) {
        const parsed = Number(savedVol);
        if (Number.isFinite(parsed)) this.volume = Math.max(0, Math.min(1, parsed));
      }
      const savedMute = window.localStorage.getItem(STORAGE_MUTE_KEY);
      if (savedMute === '1') this.muted = true;
    } catch {
      // Ignore storage access restrictions
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    this.syncMasterGain();
    try {
      window.localStorage.setItem(STORAGE_VOL_KEY, String(this.volume));
      window.localStorage.setItem(STORAGE_MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncMasterGain();
    try {
      window.localStorage.setItem(STORAGE_MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }

  private syncMasterGain(): void {
    if (!this.masterGain || !this.ctx) return;
    const target = this.muted ? 0 : this.volume;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
  }

  private ensureContext(): { ctx: AudioContext; out: AudioNode } | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.noiseBuffer && this.ctx) {
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.7);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
    return this.masterGain ? { ctx: this.ctx, out: this.masterGain } : null;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public playFootstep(sprinting: boolean): void {
    const audio = this.ensureContext();
    if (!audio || this.muted || this.volume <= 0.01) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    // Soft cobblestone tap + subtle hollow glass resonance
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = sprinting ? 145 + Math.random() * 35 : 115 + Math.random() * 25;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.045);
    gain.gain.setValueAtTime(sprinting ? 0.075 : 0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.055);

    this.playFilteredNoise(1400 + Math.random() * 500, 1.8, sprinting ? 0.032 : 0.018, 0.035, 'bandpass');
  }

  public playGlassLand(impactSpeed: number): void {
    const audio = this.ensureContext();
    if (!audio || this.muted || this.volume <= 0.01) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const intensity = Math.max(0.35, Math.min(1.0, (impactSpeed - 4.5) / 10));

    // Soft boot thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(125, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    thudGain.gain.setValueAtTime(0.12 * intensity, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    thud.connect(thudGain);
    thudGain.connect(out);
    thud.start(now);
    thud.stop(now + 0.11);

    // Subtle cartoonish glass-bottle clink!
    const clink = ctx.createOscillator();
    const clinkGain = ctx.createGain();
    clink.type = 'sine';
    clink.frequency.setValueAtTime(2150 + Math.random() * 280, now + 0.01);
    clink.frequency.exponentialRampToValueAtTime(1820, now + 0.09);
    clinkGain.gain.setValueAtTime(0.045 * intensity, now + 0.01);
    clinkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    clink.connect(clinkGain);
    clinkGain.connect(out);
    clink.start(now + 0.01);
    clink.stop(now + 0.1);
  }

  public playWeaponShot(style: WeaponStyle): void {
    switch (style) {
      case 'auto_bubble':
        this.playFizzShot();
        break;
      case 'cork_sniper':
        this.playCorkSniperShot();
        break;
      case 'flame_shotgun':
        this.playFlameSprayShot();
        break;
      case 'splash_cannon':
        this.playSplashCannonShot();
        break;
      case 'mist_smg':
        this.playMistShot();
        break;
      case 'scroll_pistol':
        this.playScrollPistolShot();
        break;
    }
  }

  public playFizzShot(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220 + Math.random() * 45, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.055);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.11);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.115);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playCorkSniperShot(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.16);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.21);

    this.playFilteredNoise(1400, 1.2, 0.18, 0.16, 'bandpass');
  }

  public playFlameSprayShot(): void {
    this.playFilteredNoise(680, 0.9, 0.25, 0.22, 'bandpass');
    this.playFilteredNoise(1800, 1.0, 0.14, 0.16, 'highpass');
  }

  public playSplashCannonShot(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.22);
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.25);
    this.playFilteredNoise(540, 1.4, 0.18, 0.2, 'bandpass');
  }

  public playMistShot(): void {
    this.playFilteredNoise(3800 + Math.random() * 600, 2.2, 0.1, 0.06, 'bandpass');
  }

  public playScrollPistolShot(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(560, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.08);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playAbility(abilityId: string): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    if (abilityId === 'shake_up') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.3);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.35);
      this.playFilteredNoise(2200, 1.0, 0.22, 0.32, 'highpass');
    } else if (abilityId === 'uncork') {
      this.playCorkSniperShot();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.32);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.36);
    } else if (abilityId === 'spicy_trail') {
      this.playFilteredNoise(900, 1.1, 0.24, 0.35, 'bandpass');
    } else if (abilityId === 'pasteurize') {
      [440, 554, 659].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + i * 0.04);
        g.gain.setValueAtTime(0.14, now + i * 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        osc.connect(g);
        g.connect(out);
        osc.start(now + i * 0.04);
        osc.stop(now + 0.44);
      });
    } else if (abilityId === 'cloud') {
      this.playFilteredNoise(3200, 0.8, 0.22, 0.48, 'bandpass');
    } else if (abilityId === 'radar_note') {
      [880, 1320].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + i * 0.14);
        g.gain.setValueAtTime(0.18, now + i * 0.14);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.35);
        osc.connect(g);
        g.connect(out);
        osc.start(now + i * 0.14);
        osc.stop(now + i * 0.14 + 0.37);
      });
    }
  }

  public playShieldBlock(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(1080, now + 0.15);
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playBodyCrack(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    [1480, 2240].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f + Math.random() * 120, now + idx * 0.012);
      osc.frequency.exponentialRampToValueAtTime(f * 0.85, now + 0.11);
      gain.gain.setValueAtTime(0.14 / (idx + 1), now + idx * 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now + idx * 0.012);
      osc.stop(now + 0.13);
    });
  }

  public playCapShot(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    [
      { freq: 1760, delay: 0, dur: 0.14, vol: 0.18 },
      { freq: 2637, delay: 0.035, dur: 0.22, vol: 0.2 },
      { freq: 3520, delay: 0.055, dur: 0.18, vol: 0.11 },
    ].forEach((t) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(t.freq, now + t.delay);
      gain.gain.setValueAtTime(t.vol, now + t.delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + t.delay + t.dur);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now + t.delay);
      osc.stop(now + t.delay + t.dur + 0.01);
    });
  }

  public playShatter(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    this.playFilteredNoise(1800, 1.0, 0.28, 0.34, 'highpass');
    this.playFilteredNoise(640, 2.2, 0.2, 0.28, 'bandpass');

    for (let i = 0; i < 6; i++) {
      const delay = 0.02 + i * 0.042 + Math.random() * 0.02;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(2100 + Math.random() * 2400, now + delay);
      gain.gain.setValueAtTime(0.08, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.12);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now + delay);
      osc.stop(now + delay + 0.13);
    }
  }

  public playReload(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    this.playFilteredNoise(3400, 1.5, 0.09, 0.24, 'bandpass');
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.24);
    g.gain.setValueAtTime(0.11, now + 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(out);
    osc.start(now + 0.18);
    osc.stop(now + 0.27);
  }

  public playCrateDrop(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.14);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playHealTick(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    [660, 990].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.06);
      gain.gain.setValueAtTime(0.08, now + i * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.16);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.17);
    });
  }

  private playFilteredNoise(
    freq: number,
    q: number,
    vol: number,
    duration: number,
    type: BiquadFilterType
  ): void {
    const audio = this.ensureContext();
    if (!audio || !this.noiseBuffer) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(now);
    src.stop(now + duration + 0.02);
  }
}
