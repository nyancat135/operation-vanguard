import * as THREE from 'three';
import type { SurfaceKind } from '../core/GameTypes';
import type { AudioEngine } from './AudioEngine';
import { createSpatialInput } from './SpatialPanner';

export interface WorldSound {
  pos: THREE.Vector3;
  occluded: boolean;
  volume?: number;
}

/**
 * Procedural foley: surface-aware footsteps, brass shell clinks, mag slaps,
 * bolt racks, dry fire, grenade/explosion booms, glass shatter, zombie groans
 * and UI/mode stings. World sounds route through an HRTF panner with occlusion.
 */
export class FoleySynthesizer {
  constructor(private readonly engine: AudioEngine) {}

  private get ctx(): AudioContext | null {
    return this.engine.isRunning ? this.engine.ctx : null;
  }

  private destFor(world?: WorldSound): AudioNode | null {
    const ctx = this.ctx;
    if (!ctx || !this.engine.sfx) return null;
    if (!world) return this.engine.sfx;
    return createSpatialInput(this.engine, world.pos, world.occluded, 60) ?? this.engine.sfx;
  }

  private noise(dest: AudioNode, t: number, offset: number, dur: number, type: BiquadFilterType, freq: number, q: number, gain: number, attack = 0.002, endFreq?: number): void {
    const ctx = this.ctx!;
    if (!this.engine.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noiseBuffer;
    src.loop = dur > 1.0;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (endFreq !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, offset, dur + 0.03);
  }

  private tone(dest: AudioNode, t: number, type: OscillatorType, f0: number, f1: number, dur: number, gain: number, attack = 0.002): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.04);
  }

  private worldVolume(world?: WorldSound): number {
    return world?.volume ?? 1;
  }

  // ------------------------------------------------------------- movement

  footstep(surface: SurfaceKind, volume = 1, world?: WorldSound): void {
    const ctx = this.ctx;
    const dest = this.destFor(world);
    if (!ctx || !dest) return;
    const v = volume * 0.55 * this.worldVolume(world);
    const t = ctx.currentTime + 0.001;
    const jitter = 0.9 + Math.random() * 0.2;
    if (surface === 'metal') {
      this.noise(dest, t, Math.random() * 0.3, 0.09, 'bandpass', 1900 * jitter, 1.1, v * 0.85, 0.001);
      this.tone(dest, t, 'triangle', 1400 * jitter, 850, 0.075, v * 0.16);
    } else if (surface === 'wood') {
      this.noise(dest, t, Math.random() * 0.3, 0.1, 'lowpass', 520 * jitter, 0.8, v, 0.004);
      this.tone(dest, t, 'sine', 170 * jitter, 95, 0.07, v * 0.5, 0.003);
    } else if (surface === 'glass') {
      this.noise(dest, t, Math.random() * 0.3, 0.08, 'highpass', 2800 * jitter, 0.9, v * 0.6, 0.001);
      this.tone(dest, t, 'sine', 2200 * jitter, 1800, 0.05, v * 0.1);
    } else {
      this.noise(dest, t, Math.random() * 0.3, 0.085, 'bandpass', 760 * jitter, 0.85, v, 0.003);
      this.tone(dest, t, 'sine', 120 * jitter, 62, 0.07, v * 0.55, 0.003);
    }
  }

  land(volume = 1): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    this.noise(dest, t, Math.random() * 0.3, 0.16, 'lowpass', 300, 0.7, 0.5 * volume, 0.004);
    this.tone(dest, t, 'sine', 95, 42, 0.16, 0.42 * volume, 0.004);
  }

  jump(volume = 1): void {
    this.footstep('concrete', volume * 0.7);
  }

  slide(volume = 1): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    this.noise(dest, t, Math.random() * 0.3, 0.42, 'bandpass', 1100, 0.6, 0.22 * volume, 0.02, 480);
  }

  // ------------------------------------------------------------- weapon foley

  shell(volume = 1): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001 + Math.random() * 0.03;
    this.tone(dest, t, 'sine', 3800 + Math.random() * 1500, 2600, 0.11, 0.07 * volume, 0.001);
    this.tone(dest, t + 0.065, 'sine', 4400 + Math.random() * 900, 3100, 0.08, 0.045 * volume, 0.001);
    this.noise(dest, t, 0.2, 0.04, 'highpass', 4200, 1.2, 0.08 * volume, 0.001);
  }

  magOut(volume = 1, fast = false): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    this.noise(dest, t, 0.1, 0.07, 'bandpass', 1500, 1.2, 0.24 * volume, 0.002);
    this.tone(dest, t + 0.02, 'square', 260, 140, 0.05, 0.08 * volume, 0.002);
    if (fast) this.noise(dest, t + 0.08, 0.4, 0.05, 'bandpass', 2300, 1.4, 0.18 * volume, 0.001);
  }

  magIn(volume = 1): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    this.noise(dest, t, 0.3, 0.06, 'bandpass', 1900, 1.0, 0.28 * volume, 0.001);
    this.tone(dest, t, 'square', 190, 105, 0.06, 0.12 * volume, 0.001);
  }

  bolt(volume = 1): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    this.noise(dest, t, 0.55, 0.06, 'highpass', 2400, 1.4, 0.26 * volume, 0.001);
    this.noise(dest, t + 0.09, 0.2, 0.055, 'bandpass', 3200, 1.8, 0.3 * volume, 0.001);
    this.tone(dest, t + 0.09, 'triangle', 980, 520, 0.035, 0.07 * volume);
  }

  dryFire(volume = 1): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    this.noise(dest, t, 0.2, 0.035, 'highpass', 3000, 1.2, 0.22 * volume, 0.001);
    this.tone(dest, t, 'square', 640, 420, 0.025, 0.06 * volume);
  }

  swap(volume = 1): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    this.noise(dest, t, 0.15, 0.11, 'bandpass', 900, 0.9, 0.16 * volume, 0.01);
    this.noise(dest, t + 0.14, 0.4, 0.05, 'highpass', 2600, 1.2, 0.15 * volume, 0.001);
  }

  meleeSwing(volume = 1): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    this.noise(dest, ctx.currentTime + 0.001, Math.random() * 0.3, 0.17, 'bandpass', 800, 1.5, 0.26 * volume, 0.03, 2400);
  }

  knifeHit(world?: WorldSound): void {
    const ctx = this.ctx;
    const dest = this.destFor(world);
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    const v = this.worldVolume(world);
    this.noise(dest, t, 0.25, 0.12, 'bandpass', 950, 1.2, 0.42 * v, 0.002);
    this.tone(dest, t, 'sine', 160, 70, 0.12, 0.3 * v, 0.002);
  }

  // ------------------------------------------------------------- impacts

  explosion(world?: WorldSound, volume = 1): void {
    const ctx = this.ctx;
    const dest = this.destFor(world);
    if (!ctx || !dest) return;
    const v = volume * this.worldVolume(world);
    const t = ctx.currentTime + 0.001;
    this.noise(dest, t, Math.random() * 0.3, 0.75, 'lowpass', 1500, 0.5, 0.95 * v, 0.004, 140);
    this.tone(dest, t, 'sine', 82, 26, 0.6, 0.95 * v, 0.004);
    this.noise(dest, t, 0.4, 0.16, 'highpass', 2400, 0.8, 0.32 * v, 0.001);
    const ir = this.engine.getIR('outdoor');
    if (ir) {
      const src = ctx.createBufferSource();
      src.buffer = this.engine.noiseBuffer;
      const pre = ctx.createGain();
      pre.gain.setValueAtTime(0.5 * v, t);
      pre.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      const conv = ctx.createConvolver();
      conv.buffer = ir;
      const wet = ctx.createGain();
      wet.gain.value = 0.42 * v;
      src.connect(pre).connect(conv).connect(wet).connect(dest);
      src.start(t, 0.1, 1.1);
    }
  }

  glassShatter(world?: WorldSound): void {
    const ctx = this.ctx;
    const dest = this.destFor(world);
    if (!ctx || !dest) return;
    const v = this.worldVolume(world) * 0.8;
    const t = ctx.currentTime + 0.001;
    this.noise(dest, t, 0.25, 0.08, 'highpass', 3200, 0.9, 0.5 * v, 0.001);
    for (let i = 0; i < 7; i++) {
      const tt = t + 0.02 + Math.random() * 0.42;
      this.tone(dest, tt, 'triangle', 2200 + Math.random() * 3200, 1800 + Math.random() * 1200, 0.12 + Math.random() * 0.12, 0.055 * v, 0.001);
    }
    this.noise(dest, t + 0.02, 0.5, 0.5, 'highpass', 2600, 0.7, 0.14 * v, 0.01);
  }

  doorBreak(world?: WorldSound): void {
    const ctx = this.ctx;
    const dest = this.destFor(world);
    if (!ctx || !dest) return;
    const v = this.worldVolume(world);
    const t = ctx.currentTime + 0.001;
    this.noise(dest, t, 0.3, 0.24, 'bandpass', 620, 0.8, 0.55 * v, 0.002);
    this.tone(dest, t, 'triangle', 150, 64, 0.22, 0.42 * v, 0.002);
    this.noise(dest, t + 0.06, 0.6, 0.2, 'bandpass', 1400, 1.1, 0.25 * v, 0.004);
  }

  zombieGroan(world?: WorldSound): void {
    const ctx = this.ctx;
    const dest = this.destFor(world);
    if (!ctx || !dest) return;
    const v = (world?.volume ?? 1) * 0.7;
    const t = ctx.currentTime + 0.001;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const base = 64 + Math.random() * 26;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.linearRampToValueAtTime(base * 0.72, t + 0.6);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7 + Math.random() * 5;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 9;
    lfo.connect(lfoGain).connect(osc.frequency);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 320;
    bp.Q.value = 2.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.34 * v, t + 0.11);
    g.gain.linearRampToValueAtTime(0.23 * v, t + 0.38);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
    osc.connect(bp).connect(g).connect(dest);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + 0.76);
    lfo.stop(t + 0.76);
    this.noise(dest, t + 0.05, 0.4, 0.55, 'bandpass', 500, 1.6, 0.1 * v, 0.08);
  }

  // ------------------------------------------------------------- HUD / feedback

  hit(kind: 'hit' | 'headshot' | 'kill' | 'headshotKill' | 'armor' = 'hit'): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    if (kind === 'armor') {
      this.noise(dest, t, 0.2, 0.04, 'highpass', 3600, 1.2, 0.2, 0.001);
      this.tone(dest, t, 'triangle', 1800, 1200, 0.05, 0.1);
      return;
    }
    const pitch = kind === 'headshot' ? 1.25 : 1;
    const gain = kind === 'kill' || kind === 'headshotKill' ? 0.2 : 0.15;
    this.tone(dest, t, 'square', 1250 * pitch, 980 * pitch, 0.035, gain * 0.6, 0.001);
    this.noise(dest, t, 0.3, 0.028, 'highpass', 3800, 1.0, gain, 0.001);
    if (kind === 'kill' || kind === 'headshotKill') {
      this.tone(dest, t + 0.055, 'triangle', kind === 'headshotKill' ? 1900 : 1400, 1900, 0.05, 0.11);
      this.tone(dest, t + 0.11, 'triangle', 2300, 2700, 0.07, 0.11);
    }
  }

  flashRing(): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 4300 + Math.random() * 300;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.075, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + 2.7);
  }

  uavBeep(): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    this.tone(dest, t, 'sine', 880, 880, 0.11, 0.12, 0.005);
    this.tone(dest, t + 0.14, 'sine', 1174, 1174, 0.12, 0.1, 0.005);
  }

  streakReady(): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    this.tone(dest, t, 'triangle', 523, 523, 0.12, 0.14);
    this.tone(dest, t + 0.1, 'triangle', 659, 659, 0.12, 0.14);
    this.tone(dest, t + 0.2, 'triangle', 784, 870, 0.2, 0.15);
  }

  streakAlarm(): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    for (let i = 0; i < 3; i++) {
      this.tone(dest, t + i * 0.22, 'sawtooth', 620, 480, 0.16, 0.07);
    }
  }

  click(): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    this.tone(dest, ctx.currentTime + 0.001, 'triangle', 760, 520, 0.035, 0.08, 0.001);
  }

  buy(): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    this.tone(dest, t, 'triangle', 660, 660, 0.08, 0.12);
    this.tone(dest, t + 0.07, 'triangle', 990, 990, 0.12, 0.12);
    this.noise(dest, t, 0.2, 0.04, 'highpass', 3000, 1.0, 0.08, 0.001);
  }

  deny(): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    this.tone(dest, t, 'square', 210, 150, 0.12, 0.09);
  }

  mysteryBox(): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    for (let i = 0; i < 6; i++) {
      this.tone(dest, t + i * 0.09, 'triangle', 420 + i * 95, 420 + i * 95, 0.16, 0.085);
    }
  }

  packAPunch(): void {
    const ctx = this.ctx;
    const dest = this.destFor();
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.001;
    for (let i = 0; i < 5; i++) {
      this.tone(dest, t + i * 0.1, 'sawtooth', 180 + i * 60, 420 + i * 110, 0.24, 0.06);
    }
    this.noise(dest, t, 0.3, 0.6, 'bandpass', 1400, 0.7, 0.16, 0.05, 3400);
  }

  andAll(): void {
    void THREE;
  }
}
