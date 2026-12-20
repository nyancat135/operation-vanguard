import type { AudioEngine } from './AudioEngine';

export type GunCategory = 'rifle' | 'br' | 'smg' | 'shotgun' | 'sniper' | 'pistol';

export interface GunshotOptions {
  category: GunCategory;
  suppressed?: boolean;
  upgraded?: boolean;
  indoor?: boolean;
  volume?: number;
  enhanced?: boolean;
}

let shaperCurve: Float32Array<ArrayBuffer> | null = null;
function getShaperCurve(): Float32Array<ArrayBuffer> {
  if (!shaperCurve) {
    shaperCurve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      shaperCurve[i] = Math.tanh(x * 2.8);
    }
  }
  return shaperCurve;
}

/**
 * Multi-stage procedural gunshot:
 *  1. Supersonic crack: 12ms bandpass white noise transient at 2.8kHz, Q=1.8.
 *  2. Chamber explosion: pitch-swept sine/triangle punch (155Hz -> 36Hz / 85ms)
 *     through a soft-clipping WaveShaperNode.
 *  3. Bolt & action clack: high-passed metallic impulse delayed 28ms.
 *  4. Environment tail: convolver routed through an outdoor canyon slapback IR
 *     or a tight indoor metallic room IR chosen by the caller's raycast.
 */
export function synthesizeGunshot(engine: AudioEngine, dest: AudioNode, opts: GunshotOptions): void {
  const ctx = engine.ctx;
  if (!ctx || !engine.noiseBuffer) return;
  const t0 = ctx.currentTime + 0.001;
  const suppressed = opts.suppressed === true;
  const upgraded = opts.upgraded === true;
  const vol = (opts.volume ?? 1) * (suppressed ? 0.42 : 1);
  const cat = opts.category;

  const weight = cat === 'sniper' ? 1.35 : cat === 'shotgun' ? 1.3 : cat === 'br' ? 1.12 : cat === 'rifle' ? 1.0 : cat === 'pistol' ? 0.86 : 0.8;
  const tailLen = cat === 'sniper' ? 1.15 : cat === 'shotgun' ? 0.95 : 0.7;

  // ---- 1. Supersonic crack.
  {
    const src = ctx.createBufferSource();
    src.buffer = engine.noiseBuffer;
    src.playbackRate.value = 0.9 + Math.random() * 0.25;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = suppressed ? 1500 : 2800 + (Math.random() - 0.5) * 500;
    bp.Q.value = 1.8;
    const g = ctx.createGain();
    const peak = (suppressed ? 0.32 : 1.05) * weight * vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + (suppressed ? 0.035 : 0.06 + weight * 0.02));
    src.connect(bp).connect(g).connect(dest);
    src.start(t0, Math.random() * 0.5, 0.09);
  }

  // ---- 2. Chamber explosion (pitch-swept punch through soft clipper).
  {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const fHigh = (cat === 'smg' || cat === 'pistol' ? 185 : 155) * (0.95 + Math.random() * 0.1);
    const fLow = cat === 'smg' || cat === 'pistol' ? 46 : 36;
    const sweep = 0.07 + weight * 0.03;
    osc.frequency.setValueAtTime(fHigh, t0);
    osc.frequency.exponentialRampToValueAtTime(fLow, t0 + sweep);
    osc.frequency.exponentialRampToValueAtTime(fLow * 0.7, t0 + 0.18);
    const shaper = ctx.createWaveShaper();
    shaper.curve = getShaperCurve();
    shaper.oversample = '2x';
    const g = ctx.createGain();
    const peak = (suppressed ? 0.36 : 0.82) * weight * vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1 + weight * 0.06);
    osc.connect(shaper).connect(g).connect(dest);
    osc.start(t0);
    osc.stop(t0 + 0.3);
  }

  // Low thump body.
  {
    const src = ctx.createBufferSource();
    src.buffer = engine.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    lp.Q.value = 0.6;
    const g = ctx.createGain();
    const peak = (suppressed ? 0.2 : 0.55) * weight * vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16 + weight * 0.04);
    src.connect(lp).connect(g).connect(dest);
    src.start(t0, Math.random() * 0.4, 0.3);
  }

  // ---- 3. Bolt / action clack delayed by 28ms.
  {
    const tc = t0 + 0.028;
    const src = ctx.createBufferSource();
    src.buffer = engine.noiseBuffer;
    src.playbackRate.value = 1.25;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2200;
    const g = ctx.createGain();
    const peak = (suppressed ? 0.16 : 0.3) * vol;
    g.gain.setValueAtTime(0.0001, tc);
    g.gain.linearRampToValueAtTime(peak, tc + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, tc + 0.028);
    src.connect(hp).connect(g).connect(dest);
    src.start(tc, 0.55 + Math.random() * 0.2, 0.05);
    if (cat === 'sniper' || cat === 'shotgun') {
      const tc2 = t0 + 0.17;
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, tc2);
      g2.gain.linearRampToValueAtTime(peak * 0.8, tc2 + 0.002);
      g2.gain.exponentialRampToValueAtTime(0.0001, tc2 + 0.04);
      const src2 = ctx.createBufferSource();
      src2.buffer = engine.noiseBuffer;
      src2.connect(hp).connect(g2);
      g2.connect(dest);
      src2.start(tc2, 0.2, 0.06);
    }
  }

  // ---- 4. Dynamic environment tail via convolver.
  const ir = engine.getIR(opts.indoor ? 'indoor' : 'outdoor');
  if (ir) {
    const wetSrc = ctx.createBufferSource();
    wetSrc.buffer = engine.noiseBuffer;
    wetSrc.loop = true;
    const wl = ctx.createBiquadFilter();
    wl.type = 'lowpass';
    wl.frequency.value = opts.indoor ? 1900 : 1300;
    const pre = ctx.createGain();
    pre.gain.setValueAtTime(0.0001, t0);
    pre.gain.linearRampToValueAtTime(suppressed ? 0.1 : 0.5 * weight * vol, t0 + 0.004);
    pre.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.11);
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = (opts.indoor ? 0.3 : 0.38) * (suppressed ? 0.45 : 1) * vol;
    wetSrc.connect(wl).connect(pre).connect(conv).connect(wet).connect(dest);
    wetSrc.start(t0, Math.random() * 0.3, opts.indoor ? 0.75 : tailLen + 0.2);
  }

  // Upgraded Pack-a-Punch energy crackle.
  if (upgraded) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1650, t0);
    osc.frequency.exponentialRampToValueAtTime(280, t0 + 0.13);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.16 * vol, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15);
    osc.connect(g).connect(dest);
    osc.start(t0);
    osc.stop(t0 + 0.18);
  }
}
