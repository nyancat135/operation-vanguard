/* WebAudio gun synth: layered shots (crack + body + thump + tail + action).
   No audio files are loaded, so the game stays small and fast on phones.
   Every gun has fixed parameters and uses the same noise buffer, so the same
   gun always sounds the same. A compressor on the master bus keeps loud shots
   from clipping and keeps them balanced with footsteps and other effects. */
let ctx = null;
let master = null;
let noiseBuf = null;
let muted = false;
let volume = 0.7;
let lastShotKind = null;
let lastShotCount = 0;
let lastReloadKind = null;
let lastReloadCount = 0;
let explosionCount = 0;

function applyGain() {
  if (master) master.gain.value = muted ? 0 : volume * 0.72;
}

export function initAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    ctx = new AC();
    master = ctx.createGain();
    applyGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -9;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.002;
    comp.release.value = 0.22;
    master.connect(comp);
    comp.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 1.5);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  } catch {
    ctx = null;
  }
}

export function toggleMute() {
  muted = !muted;
  applyGain();
  return muted;
}

export function isMuted() {
  return muted;
}

export function setMuted(m) {
  muted = !!m;
  applyGain();
  return muted;
}

export function setVolume(v) {
  volume = Math.max(0, Math.min(1, Number(v) / 100));
  applyGain();
}

export function getVolume() {
  return Math.round(volume * 100);
}

/* Last requested gun sounds (used by tests and debugging). */
export function getGunSoundState() {
  return { lastShotKind, shotCount: lastShotCount, lastReloadKind, reloadCount: lastReloadCount, hasContext: !!ctx, muted };
}

function noise({ dur = 0.2, freq = 2000, q = 0.8, type = 'lowpass', gain = 0.5, when = 0, sweepTo = null, attack = 0.002, hold = 0 }) {
  if (!ctx || muted) return;
  try {
    const t0 = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t0);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t0 + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    if (hold > 0) g.gain.setValueAtTime(Math.max(0.0002, gain), t0 + Math.min(dur * 0.9, attack + hold));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  } catch {
    /* ignore audio errors */
  }
}

function tone({ f0 = 120, f1 = 45, dur = 0.15, gain = 0.5, when = 0, type = 'sine', attack = 0.004 }) {
  if (!ctx || muted) return;
  try {
    const t0 = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(master);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  } catch {
    /* ignore audio errors */
  }
}

/* One gunshot = sharp crack + filtered noise body + low thump + short tail + action clack. */
function shot({ crack = 0, crackF = 4200, body = 0.6, bodyF = 2200, bodyTo = 600, bodyDur = 0.16, thump = 0.55, thumpF = 150, thumpTo = 50, thumpDur = 0.12, tail = 0.1, tailF = 700, tailDur = 0.25, clack = 0, clackF = 1700, clackWhen = 0.03 }, vol) {
  const v = (g) => g * vol;
  if (crack > 0) noise({ dur: 0.03, freq: crackF, q: 0.6, gain: v(crack), type: 'highpass', attack: 0.0008 });
  noise({ dur: bodyDur, freq: bodyF, q: 0.7, gain: v(body), sweepTo: bodyTo, attack: 0.0015, hold: bodyDur * 0.12 });
  tone({ f0: thumpF, f1: thumpTo, dur: thumpDur, gain: v(thump), attack: 0.002 });
  if (tail > 0) noise({ dur: tailDur, freq: tailF, q: 0.5, gain: v(tail), when: 0.035, attack: 0.02, sweepTo: tailF * 0.45 });
  if (clack > 0) {
    noise({ dur: 0.035, freq: clackF, q: 3.2, gain: v(clack), when: clackWhen, type: 'bandpass' });
    noise({ dur: 0.03, freq: clackF * 1.5, q: 4, gain: v(clack * 0.6), when: clackWhen + 0.035, type: 'bandpass' });
  }
}

export function playShot(kind, vol = 1) {
  lastShotKind = kind;
  lastShotCount += 1;
  if (!ctx || muted) return;
  switch (kind) {
    case 'pistol':
      // Short bright pop.
      shot({ crack: 0.5, crackF: 3600, body: 0.5, bodyF: 2400, bodyTo: 800, bodyDur: 0.1, thump: 0.46, thumpF: 250, thumpTo: 90, thumpDur: 0.07, tail: 0.08, tailF: 900, tailDur: 0.18, clack: 0.16, clackF: 2400, clackWhen: 0.025 }, vol);
      break;
    case 'revolver':
      // Heavier pop with a longer low end and a cylinder click.
      shot({ crack: 0.42, crackF: 3800, body: 0.66, bodyF: 1900, bodyTo: 520, bodyDur: 0.2, thump: 0.68, thumpF: 150, thumpTo: 48, thumpDur: 0.15, tail: 0.11, tailF: 750, tailDur: 0.3, clack: 0.14, clackF: 1900, clackWhen: 0.3 }, vol);
      break;
    case 'mp5':
      // Tight, dry rattle.
      shot({ crack: 0.42, crackF: 4400, body: 0.42, bodyF: 2900, bodyTo: 1100, bodyDur: 0.075, thump: 0.34, thumpF: 210, thumpTo: 85, thumpDur: 0.055, tail: 0.05, tailF: 1000, tailDur: 0.12, clack: 0.2, clackF: 1800, clackWhen: 0.02 }, vol);
      break;
    case 'm4':
      // Sharp rifle crack with a tight body.
      shot({ crack: 0.52, crackF: 4600, body: 0.6, bodyF: 2500, bodyTo: 650, bodyDur: 0.14, thump: 0.54, thumpF: 165, thumpTo: 55, thumpDur: 0.11, tail: 0.1, tailF: 800, tailDur: 0.24, clack: 0.16, clackF: 2000, clackWhen: 0.03 }, vol);
      break;
    case 'ak':
      // Deeper, rounder bang.
      shot({ crack: 0.44, crackF: 3600, body: 0.68, bodyF: 1750, bodyTo: 430, bodyDur: 0.2, thump: 0.68, thumpF: 122, thumpTo: 42, thumpDur: 0.16, tail: 0.12, tailF: 650, tailDur: 0.32, clack: 0.18, clackF: 1500, clackWhen: 0.035 }, vol);
      break;
    case 'ak_miku':
      // Hatsune Miku AK-47: a brighter, tighter AK bang with a quick electronic synth chirp.
      shot({ crack: 0.6, crackF: 5400, body: 0.5, bodyF: 3200, bodyTo: 1200, bodyDur: 0.13, thump: 0.42, thumpF: 190, thumpTo: 85, thumpDur: 0.1, tail: 0.12, tailF: 1250, tailDur: 0.24, clack: 0.15, clackF: 3000, clackWhen: 0.03 }, vol);
      tone({ f0: 1480, f1: 740, dur: 0.11, gain: 0.16 * vol, type: 'square', when: 0.012, attack: 0.002 });
      tone({ f0: 2220, f1: 1110, dur: 0.09, gain: 0.1 * vol, type: 'triangle', when: 0.03, attack: 0.002 });
      noise({ dur: 0.08, freq: 4200, q: 4.5, gain: 0.18 * vol, when: 0.02, type: 'bandpass', sweepTo: 2200 });
      break;
    case 'pistol_miku':
      // Miku pistol: a light, high pop with a two-tone chip blip.
      shot({ crack: 0.62, crackF: 6800, body: 0.42, bodyF: 3600, bodyTo: 1600, bodyDur: 0.08, thump: 0.36, thumpF: 240, thumpTo: 110, thumpDur: 0.06, tail: 0.07, tailF: 1500, tailDur: 0.16, clack: 0.15, clackF: 3800, clackWhen: 0.02 }, vol);
      tone({ f0: 1760, f1: 1320, dur: 0.07, gain: 0.17 * vol, type: 'square', when: 0.008, attack: 0.002 });
      tone({ f0: 2640, f1: 1980, dur: 0.05, gain: 0.1 * vol, type: 'triangle', when: 0.02, attack: 0.002 });
      noise({ dur: 0.05, freq: 5200, q: 4.5, gain: 0.14 * vol, when: 0.012, type: 'bandpass', sweepTo: 3000 });
      break;
    case 'revolver_miku':
      // Miku revolver: a rounder pop with a low saw growl and a hard square snap.
      shot({ crack: 0.55, crackF: 5600, body: 0.62, bodyF: 2600, bodyTo: 900, bodyDur: 0.16, thump: 0.6, thumpF: 180, thumpTo: 70, thumpDur: 0.12, tail: 0.11, tailF: 1100, tailDur: 0.28, clack: 0.15, clackF: 3400, clackWhen: 0.26 }, vol);
      tone({ f0: 880, f1: 440, dur: 0.14, gain: 0.12 * vol, type: 'sawtooth', when: 0.01, attack: 0.003 });
      tone({ f0: 1320, f1: 660, dur: 0.1, gain: 0.14 * vol, type: 'square', when: 0.02, attack: 0.002 });
      tone({ f0: 1980, f1: 990, dur: 0.08, gain: 0.08 * vol, type: 'triangle', when: 0.03, attack: 0.002 });
      noise({ dur: 0.11, freq: 3400, q: 4, gain: 0.16 * vol, when: 0.02, type: 'bandpass', sweepTo: 1500 });
      break;
    case 'mp5_miku':
      // Miku SMG: a fast, tight electronic tick.
      shot({ crack: 0.55, crackF: 6400, body: 0.36, bodyF: 3800, bodyTo: 1900, bodyDur: 0.055, thump: 0.3, thumpF: 260, thumpTo: 120, thumpDur: 0.045, tail: 0.04, tailF: 1700, tailDur: 0.09, clack: 0.14, clackF: 4200, clackWhen: 0.015 }, vol);
      tone({ f0: 2100, f1: 1700, dur: 0.045, gain: 0.15 * vol, type: 'square', when: 0.006, attack: 0.0015 });
      tone({ f0: 3150, f1: 2400, dur: 0.035, gain: 0.08 * vol, type: 'triangle', when: 0.014, attack: 0.0015 });
      noise({ dur: 0.035, freq: 6200, q: 4.5, gain: 0.11 * vol, when: 0.01, type: 'bandpass', sweepTo: 4200 });
      break;
    case 'm4_miku':
      // Miku carbine: a crisp rifle crack with a rising three-step chip arpeggio.
      shot({ crack: 0.6, crackF: 5800, body: 0.48, bodyF: 3400, bodyTo: 1300, bodyDur: 0.12, thump: 0.4, thumpF: 205, thumpTo: 95, thumpDur: 0.09, tail: 0.11, tailF: 1400, tailDur: 0.22, clack: 0.14, clackF: 3300, clackWhen: 0.028 }, vol);
      tone({ f0: 1760, f1: 1175, dur: 0.075, gain: 0.15 * vol, type: 'square', when: 0.01, attack: 0.002 });
      tone({ f0: 2637, f1: 1760, dur: 0.07, gain: 0.09 * vol, type: 'triangle', when: 0.022, attack: 0.002 });
      tone({ f0: 2217, f1: 1480, dur: 0.055, gain: 0.08 * vol, type: 'square', when: 0.04, attack: 0.002 });
      noise({ dur: 0.055, freq: 5600, q: 4.5, gain: 0.14 * vol, when: 0.018, type: 'bandpass', sweepTo: 3200 });
      break;
    case 'spas_miku':
      // Miku shotgun: a huge synth boom, then two electronic pump chirps.
      shot({ crack: 0.5, crackF: 4600, body: 0.78, bodyF: 1700, bodyTo: 380, bodyDur: 0.34, thump: 0.78, thumpF: 120, thumpTo: 42, thumpDur: 0.26, tail: 0.14, tailF: 900, tailDur: 0.42 }, vol);
      tone({ f0: 440, f1: 180, dur: 0.22, gain: 0.14 * vol, type: 'sawtooth', when: 0.015, attack: 0.004 });
      tone({ f0: 880, f1: 440, dur: 0.16, gain: 0.12 * vol, type: 'square', when: 0.03, attack: 0.003 });
      noise({ dur: 0.2, freq: 2800, q: 3.5, gain: 0.18 * vol, when: 0.02, type: 'bandpass', sweepTo: 900 });
      noise({ dur: 0.055, freq: 2600, q: 3, gain: 0.17 * vol, when: 0.42, type: 'bandpass' });
      tone({ f0: 660, f1: 990, dur: 0.06, gain: 0.1 * vol, type: 'square', when: 0.42, attack: 0.002 });
      noise({ dur: 0.06, freq: 3200, q: 3, gain: 0.17 * vol, when: 0.56, type: 'bandpass' });
      tone({ f0: 880, f1: 1320, dur: 0.06, gain: 0.1 * vol, type: 'triangle', when: 0.56, attack: 0.002 });
      break;
    case 'sniper_miku':
      // Miku sniper: a heavy crack with a long falling synth beam and three bolt blips.
      shot({ crack: 0.72, crackF: 6200, body: 0.8, bodyF: 1900, bodyTo: 420, bodyDur: 0.46, thump: 0.8, thumpF: 100, thumpTo: 32, thumpDur: 0.4, tail: 0.16, tailF: 1100, tailDur: 0.68 }, vol);
      tone({ f0: 1320, f1: 220, dur: 0.32, gain: 0.14 * vol, type: 'sawtooth', when: 0.012, attack: 0.003 });
      tone({ f0: 2640, f1: 440, dur: 0.24, gain: 0.08 * vol, type: 'triangle', when: 0.018, attack: 0.003 });
      tone({ f0: 1980, f1: 330, dur: 0.18, gain: 0.07 * vol, type: 'square', when: 0.03, attack: 0.003 });
      noise({ dur: 0.28, freq: 3600, q: 4, gain: 0.15 * vol, when: 0.02, type: 'bandpass', sweepTo: 1200 });
      noise({ dur: 0.055, freq: 3000, q: 4, gain: 0.18 * vol, when: 0.7, type: 'bandpass' });
      tone({ f0: 990, f1: 660, dur: 0.06, gain: 0.09 * vol, type: 'square', when: 0.7, attack: 0.002 });
      noise({ dur: 0.055, freq: 2400, q: 4, gain: 0.18 * vol, when: 0.88, type: 'bandpass' });
      tone({ f0: 660, f1: 990, dur: 0.06, gain: 0.09 * vol, type: 'triangle', when: 0.88, attack: 0.002 });
      break;
    case 'spas':
      // Big boom, then the pump action.
      shot({ crack: 0.4, crackF: 3000, body: 0.84, bodyF: 1150, bodyTo: 220, bodyDur: 0.4, thump: 0.84, thumpF: 96, thumpTo: 30, thumpDur: 0.3, tail: 0.14, tailF: 520, tailDur: 0.45 }, vol);
      noise({ dur: 0.06, freq: 1700, q: 2.4, gain: 0.22 * vol, when: 0.42, type: 'bandpass' });
      noise({ dur: 0.07, freq: 1200, q: 2.2, gain: 0.24 * vol, when: 0.56, type: 'bandpass' });
      break;
    case 'sniper':
      // Heavy crack with a long boom and bolt cycle.
      shot({ crack: 0.66, crackF: 5200, body: 0.84, bodyF: 1450, bodyTo: 300, bodyDur: 0.5, thump: 0.84, thumpF: 82, thumpTo: 24, thumpDur: 0.45, tail: 0.16, tailF: 560, tailDur: 0.7 }, vol);
      noise({ dur: 0.06, freq: 2100, q: 2.6, gain: 0.18 * vol, when: 0.72, type: 'bandpass' });
      noise({ dur: 0.06, freq: 1500, q: 2.6, gain: 0.18 * vol, when: 0.9, type: 'bandpass' });
      break;
    default:
      shot({ crack: 0.45, crackF: 4200, body: 0.58, bodyF: 2300, bodyTo: 650, bodyDur: 0.15, thump: 0.5, thumpF: 150, thumpTo: 50, thumpDur: 0.12, tail: 0.09, tailF: 750, tailDur: 0.22 }, vol);
  }
}

export function playFanfare() {
  const notes = [[523, 0], [659, 0.12], [784, 0.24], [1046, 0.38]];
  for (const [f, when] of notes) {
    tone({ f0: f, f1: f * 1.01, dur: 0.26, gain: 0.2, type: 'triangle', when });
    tone({ f0: f * 2, f1: f * 2, dur: 0.2, gain: 0.07, type: 'sine', when });
  }
  noise({ dur: 0.5, freq: 5200, q: 0.6, gain: 0.08, when: 0.38, type: 'highpass' });
}

export function playHurt() {
  tone({ f0: 190, f1: 70, dur: 0.16, gain: 0.32, type: 'sawtooth' });
  noise({ dur: 0.09, freq: 700, q: 1.2, gain: 0.22, type: 'lowpass' });
}

export function playKnife() {
  noise({ dur: 0.16, freq: 900, q: 1.4, gain: 0.28, type: 'bandpass', sweepTo: 3400, attack: 0.03 });
  noise({ dur: 0.07, freq: 2600, q: 1.0, gain: 0.12, type: 'highpass', when: 0.05 });
}

export function playHit() {
  tone({ f0: 1500, f1: 900, dur: 0.07, gain: 0.22, type: 'triangle' });
  noise({ dur: 0.05, freq: 3200, q: 1.5, gain: 0.16, type: 'bandpass' });
}

export function playEmpty() {
  // Dry fire: firing pin click, then the spring ping.
  noise({ dur: 0.022, freq: 2800, q: 5, gain: 0.3, type: 'bandpass', attack: 0.0008 });
  noise({ dur: 0.03, freq: 1700, q: 4, gain: 0.16, when: 0.02, type: 'bandpass' });
  tone({ f0: 320, f1: 170, dur: 0.03, gain: 0.1, attack: 0.001 });
}

// Miku reload variants: one per gun type, all brighter and synth-tinted but shaped to the gun.
function playMikuReload(gun, dur) {
  const inT = Math.max(0.32, dur * 0.55);
  const rackT = Math.max(0.48, dur - 0.3);
  if (gun === 'pistol') {
    // Short, snappy slide: two high ticks, a sharp magazine snap and a fast slide release blip.
    noise({ dur: 0.025, freq: 3600, q: 5, gain: 0.2, when: 0.07, type: 'bandpass' });
    tone({ f0: 1320, f1: 1040, dur: 0.05, gain: 0.09, when: 0.09, type: 'square', attack: 0.002 });
    noise({ dur: 0.07, freq: 3000, q: 2.4, gain: 0.15, when: 0.12, type: 'bandpass', sweepTo: 1800 });
    noise({ dur: 0.035, freq: 3200, q: 4.5, gain: 0.22, when: inT, type: 'bandpass' });
    tone({ f0: 1560, f1: 2100, dur: 0.06, gain: 0.11, when: inT, type: 'triangle' });
    tone({ f0: 200, f1: 110, dur: 0.04, gain: 0.12, when: inT });
    noise({ dur: 0.035, freq: 4400, q: 5, gain: 0.2, when: rackT, type: 'bandpass' });
    tone({ f0: 1760, f1: 1320, dur: 0.05, gain: 0.09, when: rackT + 0.05, type: 'square', attack: 0.002 });
  } else if (gun === 'revolver') {
    // Cylinder spin: four rising ticks, a heavy snap and a rising triangle ring.
    for (let i = 0; i < 4; i++) {
      noise({ dur: 0.03, freq: 3000 + i * 450, q: 5, gain: 0.18, when: 0.08 + i * 0.05, type: 'bandpass' });
      tone({ f0: 880 + i * 140, f1: 990 + i * 140, dur: 0.04, gain: 0.06, when: 0.09 + i * 0.05, type: 'triangle' });
    }
    noise({ dur: 0.05, freq: 1800, q: 3, gain: 0.22, when: inT, type: 'bandpass' });
    tone({ f0: 990, f1: 660, dur: 0.08, gain: 0.12, when: inT, type: 'square', attack: 0.002 });
    tone({ f0: 160, f1: 80, dur: 0.06, gain: 0.16, when: inT });
    noise({ dur: 0.04, freq: 3600, q: 5, gain: 0.22, when: rackT, type: 'bandpass' });
    tone({ f0: 660, f1: 1480, dur: 0.09, gain: 0.11, when: rackT + 0.04, type: 'triangle' });
  } else if (gun === 'mp5') {
    // Fast double tick, quick magazine snap and two high charging-handle ticks.
    noise({ dur: 0.025, freq: 4200, q: 5, gain: 0.18, when: 0.07, type: 'bandpass' });
    noise({ dur: 0.025, freq: 4800, q: 5, gain: 0.16, when: 0.11, type: 'bandpass' });
    tone({ f0: 1980, f1: 1760, dur: 0.04, gain: 0.08, when: 0.085, type: 'square', attack: 0.002 });
    noise({ dur: 0.035, freq: 3000, q: 4, gain: 0.22, when: inT, type: 'bandpass' });
    tone({ f0: 1320, f1: 1760, dur: 0.05, gain: 0.1, when: inT, type: 'square', attack: 0.002 });
    tone({ f0: 170, f1: 90, dur: 0.04, gain: 0.12, when: inT });
    noise({ dur: 0.03, freq: 4200, q: 4.5, gain: 0.2, when: rackT, type: 'bandpass' });
    noise({ dur: 0.03, freq: 5000, q: 4.5, gain: 0.18, when: rackT + 0.08, type: 'bandpass' });
    tone({ f0: 2200, f1: 1760, dur: 0.05, gain: 0.1, when: rackT + 0.08, type: 'triangle' });
  } else if (gun === 'm4') {
    // Crisp carbine reload: click and mag slide, then a rising arpeggio on the bolt release.
    noise({ dur: 0.025, freq: 3600, q: 5, gain: 0.2, when: 0.09, type: 'bandpass' });
    tone({ f0: 1175, f1: 1175, dur: 0.05, gain: 0.08, when: 0.1, type: 'square', attack: 0.002 });
    noise({ dur: 0.09, freq: 2800, q: 2.2, gain: 0.15, when: 0.14, type: 'bandpass', sweepTo: 1500 });
    noise({ dur: 0.04, freq: 3000, q: 4, gain: 0.24, when: inT, type: 'bandpass' });
    tone({ f0: 1175, f1: 1568, dur: 0.07, gain: 0.12, when: inT, type: 'triangle' });
    tone({ f0: 190, f1: 100, dur: 0.05, gain: 0.14, when: inT });
    noise({ dur: 0.04, freq: 4000, q: 4.5, gain: 0.22, when: rackT, type: 'bandpass' });
    noise({ dur: 0.05, freq: 3000, q: 3, gain: 0.22, when: rackT + 0.1, type: 'bandpass' });
    tone({ f0: 1760, f1: 2349, dur: 0.08, gain: 0.11, when: rackT + 0.1, type: 'square', attack: 0.002 });
    tone({ f0: 2349, f1: 1760, dur: 0.07, gain: 0.08, when: rackT + 0.19, type: 'triangle' });
  } else if (gun === 'spas') {
    // Shell-by-shell slides with rising chirps, then a big synth pump.
    const gap = Math.max(0.14, dur * 0.09);
    for (let i = 0; i < 3; i++) {
      noise({ dur: 0.05, freq: 1400 + i * 200, q: 2.6, gain: 0.2, when: 0.1 + i * gap, type: 'bandpass' });
      tone({ f0: 660 + i * 110, f1: 990 + i * 110, dur: 0.06, gain: 0.08, when: 0.11 + i * gap, type: 'triangle' });
    }
    noise({ dur: 0.05, freq: 1200, q: 2.2, gain: 0.26, when: inT, type: 'bandpass' });
    tone({ f0: 130, f1: 60, dur: 0.08, gain: 0.24, when: inT });
    tone({ f0: 440, f1: 330, dur: 0.09, gain: 0.1, when: inT, type: 'square', attack: 0.003 });
    noise({ dur: 0.1, freq: 1800, q: 2, gain: 0.26, when: rackT, type: 'bandpass', sweepTo: 700 });
    tone({ f0: 520, f1: 260, dur: 0.1, gain: 0.12, when: rackT + 0.02, type: 'square', attack: 0.003 });
    noise({ dur: 0.09, freq: 2400, q: 2, gain: 0.24, when: rackT + 0.14, type: 'bandpass', sweepTo: 1100 });
    tone({ f0: 780, f1: 1170, dur: 0.08, gain: 0.1, when: rackT + 0.14, type: 'triangle' });
  } else if (gun === 'sniper') {
    // Long bolt-action reload: slow mag slide, deep lock thunk and a three-part bolt cycle.
    noise({ dur: 0.03, freq: 3200, q: 5, gain: 0.2, when: 0.1, type: 'bandpass' });
    tone({ f0: 1100, f1: 1320, dur: 0.06, gain: 0.08, when: 0.12, type: 'triangle' });
    noise({ dur: 0.1, freq: 2000, q: 2, gain: 0.14, when: 0.2, type: 'bandpass', sweepTo: 900 });
    noise({ dur: 0.05, freq: 1800, q: 3, gain: 0.26, when: inT, type: 'bandpass' });
    tone({ f0: 140, f1: 65, dur: 0.08, gain: 0.22, when: inT });
    tone({ f0: 660, f1: 440, dur: 0.1, gain: 0.11, when: inT, type: 'square', attack: 0.003 });
    noise({ dur: 0.05, freq: 3400, q: 4.5, gain: 0.24, when: rackT, type: 'bandpass' });
    tone({ f0: 1320, f1: 880, dur: 0.08, gain: 0.1, when: rackT, type: 'triangle' });
    noise({ dur: 0.06, freq: 2800, q: 4, gain: 0.24, when: rackT + 0.12, type: 'bandpass' });
    tone({ f0: 880, f1: 1320, dur: 0.08, gain: 0.1, when: rackT + 0.12, type: 'triangle' });
    noise({ dur: 0.05, freq: 3600, q: 4.5, gain: 0.24, when: rackT + 0.24, type: 'bandpass' });
    tone({ f0: 880, f1: 1320, dur: 0.08, gain: 0.11, when: rackT + 0.24, type: 'square', attack: 0.002 });
    tone({ f0: 1760, f1: 2640, dur: 0.09, gain: 0.07, when: rackT + 0.24, type: 'triangle' });
  } else {
    // AK-47 and any other Miku gun: lighter, synth-tinted clicks and rising electronic chirps.
    noise({ dur: 0.03, freq: 3200, q: 5, gain: 0.2, when: 0.1, type: 'bandpass' });
    tone({ f0: 980, f1: 1320, dur: 0.06, gain: 0.08, when: 0.12, type: 'triangle' });
    noise({ dur: 0.1, freq: 2300, q: 2.2, gain: 0.14, when: 0.16, type: 'bandpass', sweepTo: 1200 });
    noise({ dur: 0.045, freq: 2100, q: 3, gain: 0.24, when: inT, type: 'bandpass' });
    tone({ f0: 1480, f1: 1960, dur: 0.07, gain: 0.12, when: inT, type: 'triangle' });
    tone({ f0: 185, f1: 95, dur: 0.05, gain: 0.16, when: inT });
    noise({ dur: 0.045, freq: 3600, q: 4, gain: 0.22, when: rackT, type: 'bandpass' });
    noise({ dur: 0.06, freq: 2600, q: 3, gain: 0.24, when: rackT + 0.11, type: 'bandpass' });
    tone({ f0: 1320, f1: 990, dur: 0.09, gain: 0.11, when: rackT + 0.11, type: 'triangle' });
  }
}

export function playReload(dur = 2, kind = null) {
  lastReloadKind = kind || 'default';
  lastReloadCount += 1;
  if (kind && kind.endsWith('_miku')) {
    playMikuReload(kind.slice(0, -5), dur);
    return;
  }
  // Magazine release, magazine out, magazine in, bolt / slide rack.
  noise({ dur: 0.03, freq: 2400, q: 4, gain: 0.24, when: 0.1, type: 'bandpass' });
  noise({ dur: 0.12, freq: 1500, q: 1.6, gain: 0.16, when: 0.16, type: 'bandpass', sweepTo: 700 });
  const inT = Math.max(0.32, dur * 0.55);
  noise({ dur: 0.05, freq: 1300, q: 2.4, gain: 0.28, when: inT, type: 'bandpass' });
  tone({ f0: 150, f1: 70, dur: 0.06, gain: 0.22, when: inT });
  const rackT = Math.max(0.48, dur - 0.3);
  noise({ dur: 0.05, freq: 2300, q: 3, gain: 0.26, when: rackT, type: 'bandpass' });
  noise({ dur: 0.07, freq: 1600, q: 2.4, gain: 0.28, when: rackT + 0.11, type: 'bandpass' });
  tone({ f0: 190, f1: 90, dur: 0.05, gain: 0.16, when: rackT + 0.11 });
}

export function playDraw() {
  noise({ dur: 0.14, freq: 700, q: 1.2, gain: 0.18, type: 'bandpass', sweepTo: 2200, attack: 0.04 });
  noise({ dur: 0.04, freq: 2000, q: 2.5, gain: 0.16, when: 0.16, type: 'bandpass' });
}

export function playHolster() {
  noise({ dur: 0.12, freq: 1800, q: 1.2, gain: 0.14, type: 'bandpass', sweepTo: 600, attack: 0.03 });
}

export function playMedkitOpen() {
  noise({ dur: 0.06, freq: 1900, q: 3, gain: 0.22, type: 'bandpass' });
  noise({ dur: 0.09, freq: 900, q: 1.5, gain: 0.16, type: 'bandpass', when: 0.09 });
  tone({ f0: 520, f1: 760, dur: 0.09, gain: 0.1, type: 'triangle', when: 0.1 });
}

export function playPillRattle() {
  noise({ dur: 0.05, freq: 3600, q: 4, gain: 0.15, type: 'bandpass' });
  noise({ dur: 0.04, freq: 4200, q: 4, gain: 0.11, type: 'bandpass', when: 0.07 });
}

export function playGulp() {
  tone({ f0: 210, f1: 90, dur: 0.11, gain: 0.2, type: 'sine', when: 0 });
  tone({ f0: 190, f1: 85, dur: 0.11, gain: 0.17, type: 'sine', when: 0.2 });
  tone({ f0: 180, f1: 80, dur: 0.12, gain: 0.15, type: 'sine', when: 0.4 });
}

export function playMedkitClose() {
  noise({ dur: 0.05, freq: 1500, q: 3, gain: 0.18, type: 'bandpass' });
  noise({ dur: 0.04, freq: 2300, q: 3, gain: 0.14, type: 'bandpass', when: 0.07 });
}

export function playDropFall() {
  noise({ dur: 0.9, freq: 420, q: 0.8, gain: 0.11, type: 'lowpass', attack: 0.25, sweepTo: 160 });
}

export function playDropLand() {
  tone({ f0: 95, f1: 38, dur: 0.32, gain: 0.5, type: 'sine' });
  noise({ dur: 0.3, freq: 600, q: 0.7, gain: 0.34, type: 'lowpass', sweepTo: 180 });
  noise({ dur: 0.08, freq: 2600, q: 1.2, gain: 0.18, type: 'bandpass', when: 0.05 });
}

/* Big, loud explosion: sub boom + heavy body blast + sharp crack + rumble tail + debris. */
export function playExplosion(vol = 1) {
  explosionCount += 1;
  if (!ctx || muted) return;
  const v = Math.max(0.05, vol);
  // Deep sub boom and a long low rumble tail.
  tone({ f0: 118, f1: 24, dur: 0.95, gain: 0.95 * v, type: 'sine', attack: 0.0015 });
  tone({ f0: 74, f1: 21, dur: 1.25, gain: 0.72 * v, type: 'triangle', attack: 0.004 });
  tone({ f0: 150, f1: 32, dur: 1.4, gain: 0.5 * v, type: 'sine', when: 0.03, attack: 0.01 });
  // Main blast body sweeping down fast.
  noise({ dur: 0.78, freq: 2000, q: 0.55, gain: 0.95 * v, type: 'lowpass', sweepTo: 95, attack: 0.001, hold: 0.05 });
  noise({ dur: 0.24, freq: 950, q: 0.8, gain: 0.68 * v, type: 'bandpass', sweepTo: 240, attack: 0.001 });
  // Sharp crack on top so it cuts through the mix.
  noise({ dur: 0.055, freq: 5600, q: 0.5, gain: 0.62 * v, type: 'highpass', attack: 0.0006 });
  noise({ dur: 0.11, freq: 3200, q: 1.1, gain: 0.42 * v, type: 'bandpass', when: 0.012, sweepTo: 900 });
  // Rolling echo tail and flying debris crackle.
  noise({ dur: 1.55, freq: 430, q: 1.2, gain: 0.36 * v, type: 'lowpass', when: 0.08, sweepTo: 90, attack: 0.03 });
  noise({ dur: 0.08, freq: 2700, q: 3.4, gain: 0.24 * v, type: 'bandpass', when: 0.14 });
  noise({ dur: 0.09, freq: 1900, q: 3.2, gain: 0.2 * v, type: 'bandpass', when: 0.25 });
  noise({ dur: 0.07, freq: 3400, q: 3.5, gain: 0.14 * v, type: 'bandpass', when: 0.36 });
}

export function getExplosionState() {
  return { count: explosionCount, hasContext: !!ctx, muted };
}

export function playSupplyOpen() {
  noise({ dur: 0.05, freq: 1700, q: 3, gain: 0.24, type: 'bandpass' });
  tone({ f0: 440, f1: 660, dur: 0.12, gain: 0.13, type: 'triangle', when: 0.14 });
  tone({ f0: 660, f1: 990, dur: 0.16, gain: 0.13, type: 'triangle', when: 0.26 });
}

export function playPickup() {
  tone({ f0: 700, f1: 1050, dur: 0.1, gain: 0.1, type: 'triangle' });
  tone({ f0: 1050, f1: 1400, dur: 0.12, gain: 0.09, type: 'triangle', when: 0.09 });
}
