import * as THREE from 'three';
import type { CollisionWorld } from '../physics/CollisionWorld';

/**
 * Owns the single AudioContext, master gain, safety limiter (12:1 compressor),
 * shared noise/impulse buffers and a subtle procedural ambient bed.
 * The context is created lazily inside a user gesture via unlock().
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  sfx: GainNode | null = null;
  compressor: DynamicsCompressorNode | null = null;
  noiseBuffer: AudioBuffer | null = null;
  private irBuffers: { indoor: AudioBuffer; outdoor: AudioBuffer } | null = null;
  private ambientNodes: AudioNode[] = [];
  private ambientGain: GainNode | null = null;
  private volume = 0.75;
  private muted = false;
  private unlocked = false;

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  get isRunning(): boolean {
    return this.unlocked && this.ctx !== null && this.ctx.state === 'running';
  }

  /** Must be called from a user gesture (click / keydown). */
  unlock(): boolean {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return false;
        this.ctx = new Ctor({ latencyHint: 'interactive' });
        const ctx = this.ctx;
        this.compressor = ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -10;
        this.compressor.knee.value = 12;
        this.compressor.ratio.value = 12;
        this.compressor.attack.value = 0.002;
        this.compressor.release.value = 0.22;
        this.master = ctx.createGain();
        this.master.gain.value = this.targetGain();
        this.sfx = ctx.createGain();
        this.sfx.gain.value = 1;
        this.sfx.connect(this.compressor);
        this.compressor.connect(this.master);
        this.master.connect(ctx.destination);
        this.buildNoiseBuffer();
        this.buildIRBuffers();
        this.startAmbient();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      this.unlocked = true;
      return true;
    } catch {
      return false;
    }
  }

  private targetGain(): number {
    return this.muted ? 0 : Math.pow(Math.max(0, Math.min(1, this.volume)), 1.4) * 0.95;
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.targetGain(), this.ctx.currentTime, 0.03);
    }
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.setTargetAtTime(this.muted ? 0 : 0.045, this.ctx.currentTime, 0.1);
    }
  }

  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Fan out a new voice count so the compressor can react as firefights grow. */
  getVoiceBus(): AudioNode | null {
    return this.sfx;
  }

  private buildNoiseBuffer(): void {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.24 + white * 0.76; // very light shaping for natural air
      data[i] = last;
    }
    this.noiseBuffer = buf;
  }

  private buildIRBuffers(): void {
    const ctx = this.ctx!;
    const make = (seconds: number, decay: number, early: boolean): AudioBuffer => {
      const len = Math.floor(ctx.sampleRate * seconds);
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const t = i / len;
          const env = Math.pow(1 - t, decay);
          const n = Math.random() * 2 - 1;
          lp = lp * (early ? 0.55 : 0.78) + n * (early ? 0.45 : 0.22);
          let v = lp * env;
          if (early && i > 0) {
            // Slapback reflections for the canyon tail.
            const delay = Math.floor(ctx.sampleRate * (0.09 + ch * 0.017));
            if (i > delay) v += d[i - delay]! * 0.35 * (1 - t * 0.5);
          }
          d[i] = v * 0.55;
        }
      }
      return buf;
    };
    this.irBuffers = {
      indoor: make(0.55, 3.4, true),
      outdoor: make(1.05, 2.2, true),
    };
  }

  getIR(kind: 'indoor' | 'outdoor'): AudioBuffer | null {
    if (!this.irBuffers) return null;
    return this.irBuffers[kind];
  }

  private startAmbient(): void {
    const ctx = this.ctx;
    const sfx = this.sfx;
    if (!ctx || !sfx || !this.noiseBuffer) return;
    const amb = ctx.createGain();
    amb.gain.value = this.muted ? 0 : 0.045;
    amb.connect(this.master!);
    this.ambientGain = amb;
    // Wind / ventilation bed.
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;
    lp.Q.value = 0.3;
    const wind = ctx.createGain();
    wind.gain.value = 0.65;
    noise.connect(lp).connect(wind).connect(amb);
    noise.start();
    // Slow LFO movement on the wind filter.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.08;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 90;
    lfo.connect(lfoGain).connect(lp.frequency);
    lfo.start();
    // Sub-bass facility hum.
    for (const [freq, gain] of [[54, 0.22], [81, 0.1], [108.2, 0.05]] as Array<[number, number]>) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = gain;
      osc.connect(g).connect(amb);
      osc.start();
      this.ambientNodes.push(osc);
    }
    this.ambientNodes.push(noise, lfo);
  }

  /** Update the Web Audio listener to match the active camera. */
  updateListener(camera: THREE.PerspectiveCamera): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    const p = camera.getWorldPosition(new THREE.Vector3());
    const q = camera.getWorldQuaternion(new THREE.Quaternion());
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const anyL = l as AudioListener & {
      positionX?: AudioParam; forwardX?: AudioParam; upX?: AudioParam;
    };
    if (anyL.positionX && anyL.forwardX && anyL.upX) {
      const t = ctx.currentTime;
      anyL.positionX.setValueAtTime(p.x, t);
      (anyL.positionY as AudioParam).setValueAtTime(p.y, t);
      (anyL.positionZ as AudioParam).setValueAtTime(p.z, t);
      anyL.forwardX.setValueAtTime(fwd.x, t);
      (anyL.forwardY as AudioParam).setValueAtTime(fwd.y, t);
      (anyL.forwardZ as AudioParam).setValueAtTime(fwd.z, t);
      anyL.upX.setValueAtTime(up.x, t);
      (anyL.upY as AudioParam).setValueAtTime(up.y, t);
      (anyL.upZ as AudioParam).setValueAtTime(up.z, t);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
  }

  /** Upward raycast decides whether the listener is under a roof. */
  static isIndoor(world: CollisionWorld, pos: THREE.Vector3): boolean {
    const origin = new THREE.Vector3(pos.x, pos.y + 1.5, pos.z);
    const hit = world.raycast(origin, new THREE.Vector3(0, 1, 0), 12);
    return hit !== null && hit.distance < 9.5;
  }

  dispose(): void {
    for (const n of this.ambientNodes) {
      const src = n as OscillatorNode | AudioBufferSourceNode;
      try { src.stop(); } catch { /* already stopped */ }
      try { src.disconnect(); } catch { /* noop */ }
    }
    this.ambientNodes.length = 0;
    if (this.ctx) void this.ctx.close().catch(() => undefined);
    this.ctx = null;
  }
}
