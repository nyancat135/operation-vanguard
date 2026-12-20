/* Procedural Vanguard audio layer.
   Every sound is made with oscillators and filtered noise at runtime. No audio files are loaded. */

const KINDS = {
  m4: { crack: 3200, body: 1300, thump: 150, thumpTo: 48, dur: 0.16, tail: 0.30, crackGain: 0.48, bodyGain: 0.40, thumpGain: 0.52 },
  ak: { crack: 2500, body: 980, thump: 118, thumpTo: 38, dur: 0.20, tail: 0.38, crackGain: 0.40, bodyGain: 0.48, thumpGain: 0.62 },
  mp5: { crack: 3900, body: 1900, thump: 190, thumpTo: 70, dur: 0.10, tail: 0.18, crackGain: 0.42, bodyGain: 0.32, thumpGain: 0.32 },
  spas: { crack: 1900, body: 720, thump: 96, thumpTo: 30, dur: 0.30, tail: 0.48, crackGain: 0.40, bodyGain: 0.60, thumpGain: 0.74 },
  sniper: { crack: 4200, body: 1120, thump: 108, thumpTo: 34, dur: 0.34, tail: 0.62, crackGain: 0.62, bodyGain: 0.56, thumpGain: 0.70 },
  pistol: { crack: 4500, body: 2100, thump: 240, thumpTo: 95, dur: 0.08, tail: 0.14, crackGain: 0.44, bodyGain: 0.34, thumpGain: 0.34 },
  default: { crack: 3000, body: 1400, thump: 150, thumpTo: 55, dur: 0.15, tail: 0.28, crackGain: 0.42, bodyGain: 0.4, thumpGain: 0.45 },
};

export class VanguardAudio {
  constructor(getSettings = () => ({ muted: false, volume: 0.7 })) {
    this.getSettings = getSettings;
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.state = { shots: 0, suppressedShots: 0, explosions: 0, streakCues: 0, lastKind: null, available: false };
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    if (typeof window === 'undefined') return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 12;
      limiter.ratio.value = 9;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.16;
      this.master.connect(limiter);
      limiter.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 1.2);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      this.applyGain();
      this.state.available = true;
    } catch {
      this.ctx = null;
      this.master = null;
    }
    return this.ctx;
  }

  applyGain() {
    if (!this.master) return;
    const { muted, volume } = this.getSettings();
    this.master.gain.value = muted ? 0 : Math.max(0, Math.min(1, Number(volume) || 0)) * 0.62;
  }

  tone({ f0, f1, dur, gain = 0.2, type = 'sine', when = 0, attack = 0.004 }) {
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  noise({ dur, freq, q = 0.8, gain = 0.3, type = 'bandpass', when = 0, sweepTo = null, attack = 0.002 }) {
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    filter.Q.value = q;
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t, Math.random() * 0.6);
    src.stop(t + dur + 0.03);
  }

  /** Multi-stage gunshot: supersonic crack, chamber body, low thump, action clack and room tail. */
  shot(kind = 'm4', { suppressed = false, indoor = false, gain = 1 } = {}) {
    this.ensure();
    this.state.shots += 1;
    this.state.lastKind = kind;
    if (suppressed) this.state.suppressedShots += 1;
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    this.applyGain();
    const k = KINDS[kind] || KINDS.default;
    const g = Math.max(0.05, Math.min(1.4, gain));
    if (suppressed) {
      // A soft pressure pop and a short mechanical tick. No sharp supersonic crack.
      this.noise({ dur: 0.07, freq: 820, q: 1.8, gain: 0.18 * g, type: 'bandpass', when: 0.0, sweepTo: 420 });
      this.tone({ f0: k.thump * 0.8, f1: k.thumpTo * 0.9, dur: 0.085, gain: 0.2 * g, type: 'triangle' });
      this.noise({ dur: 0.035, freq: 2500, q: 3.2, gain: 0.085 * g, when: 0.045 });
      return;
    }
    this.noise({ dur: 0.014, freq: k.crack, q: 1.9, gain: k.crackGain * g, type: 'bandpass', attack: 0.0006 });
    this.noise({ dur: k.dur, freq: k.body, q: 0.7, gain: k.bodyGain * g, type: 'lowpass', sweepTo: k.body * 0.3 });
    this.tone({ f0: k.thump, f1: k.thumpTo, dur: Math.min(0.18, k.dur), gain: k.thumpGain * g, type: 'triangle' });
    this.tone({ f0: k.thump * 0.5, f1: k.thumpTo * 0.55, dur: k.dur * 0.8, gain: k.thumpGain * 0.35 * g, type: 'sine' });
    this.noise({ dur: 0.03, freq: 2200, q: 3.4, gain: 0.09 * g, when: 0.028, type: 'bandpass' });
    const tailMul = indoor ? 0.4 : 1;
    const tailF = indoor ? 520 : 780;
    this.noise({ dur: k.tail * 0.55, freq: tailF, q: 0.55, gain: 0.1 * tailMul * g, when: 0.04, type: 'lowpass', sweepTo: tailF * 0.4, attack: 0.018 });
  }

  explosion(gain = 1, size = 1) {
    this.ensure();
    this.state.explosions += 1;
    if (!this.ctx) return;
    this.applyGain();
    const g = Math.max(0.05, gain);
    this.tone({ f0: 95, f1: 26, dur: 0.5, gain: 0.62 * g, type: 'sine' });
    this.noise({ dur: 0.8 * size, freq: 520, q: 0.5, gain: 0.58 * g, type: 'lowpass', sweepTo: 70 });
    this.noise({ dur: 0.08, freq: 2600, q: 0.9, gain: 0.22 * g, type: 'bandpass' });
    this.noise({ dur: 1.3 * size, freq: 170, q: 0.4, gain: 0.16 * g, type: 'lowpass', when: 0.08, attack: 0.05 });
  }

  streak(kind = 'uav') {
    this.ensure();
    this.state.streakCues += 1;
    if (!this.ctx) return;
    this.applyGain();
    if (kind === 'uav') {
      this.tone({ f0: 740, f1: 740, dur: 0.09, gain: 0.12, type: 'square' });
      this.tone({ f0: 988, f1: 988, dur: 0.12, gain: 0.12, type: 'square', when: 0.11 });
      this.tone({ f0: 1480, f1: 1480, dur: 0.16, gain: 0.08, type: 'sine', when: 0.24 });
    } else if (kind === 'missile') {
      this.tone({ f0: 1900, f1: 260, dur: 0.7, gain: 0.18, type: 'sawtooth' });
      this.noise({ dur: 0.75, freq: 1800, q: 0.8, gain: 0.2, sweepTo: 300, type: 'bandpass' });
    } else if (kind === 'sentry') {
      this.tone({ f0: 420, f1: 620, dur: 0.08, gain: 0.14, type: 'square' });
      this.tone({ f0: 620, f1: 420, dur: 0.08, gain: 0.14, type: 'square', when: 0.09 });
      this.noise({ dur: 0.05, freq: 3100, q: 4, gain: 0.12, when: 0.02 });
    } else {
      this.tone({ f0: 110, f1: 150, dur: 0.25, gain: 0.16, type: 'sawtooth' });
      this.noise({ dur: 0.45, freq: 640, q: 0.7, gain: 0.18, sweepTo: 180 });
      this.tone({ f0: 880, f1: 660, dur: 0.18, gain: 0.08, type: 'sine', when: 0.2 });
    }
  }

  cue(kind = 'ready') {
    this.ensure();
    this.state.streakCues += 1;
    if (!this.ctx) return;
    this.applyGain();
    if (kind === 'ready') {
      this.tone({ f0: 660, f1: 880, dur: 0.08, gain: 0.1, type: 'triangle' });
      this.tone({ f0: 990, f1: 1320, dur: 0.12, gain: 0.1, type: 'triangle', when: 0.09 });
    } else if (kind === 'field') {
      this.tone({ f0: 330, f1: 660, dur: 0.16, gain: 0.12, type: 'sine' });
      this.tone({ f0: 660, f1: 990, dur: 0.18, gain: 0.08, type: 'sine', when: 0.12 });
    } else if (kind === 'empty') {
      this.noise({ dur: 0.03, freq: 2600, q: 4, gain: 0.12 });
    } else {
      this.tone({ f0: 440, f1: 220, dur: 0.14, gain: 0.1, type: 'triangle' });
    }
  }

  getState() {
    return { ...this.state };
  }
}
