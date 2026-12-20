import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* Procedural PBR detail textures                                      */
/* Small tileable canvas textures: bright albedo detail (multiplied by  */
/* the material colour), normal map and roughness map. Nothing is       */
/* downloaded, so the game stays small and works offline.               */
/* ------------------------------------------------------------------ */

const S = 256;
const SETS = new Map();

function h2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul((seed | 0) + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function pn(x, y, px, py, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px;
  const y0 = ((yi % py) + py) % py, y1 = (y0 + 1) % py;
  const a = h2(x0, y0, seed), b = h2(x1, y0, seed), c = h2(x0, y1, seed), d = h2(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(u, v, fx, fy, oct, seed, gain = 0.5) {
  let amp = 1, sum = 0, norm = 0, x = fx, y = fy;
  for (let o = 0; o < oct; o++) {
    sum += pn(u * x, v * y, x, y, seed + o * 31) * amp;
    norm += amp;
    amp *= gain;
    x *= 2;
    y *= 2;
  }
  return sum / norm;
}
const cl01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a, b, t) => a + (b - a) * t;

/* Each generator returns { lum: 0.8..1 albedo detail, h: height, r: roughness, tint: [r,g,b] } */
const GEN = {
  concrete(u, v) {
    const big = fbm(u, v, 3, 3, 4, 11);
    const fine = fbm(u, v, 26, 26, 3, 5);
    const pore = h2(Math.floor(u * S), Math.floor(v * S), 9);
    const crack = Math.abs(fbm(u, v, 5, 5, 3, 71) - 0.5);
    const crackK = crack < 0.014 ? 0.55 : 1;
    const lum = (0.81 + big * 0.12 + fine * 0.08 - (pore > 0.985 ? 0.14 : 0)) * crackK;
    const h = fine * 0.5 + big * 0.25 - (pore > 0.985 ? 0.3 : 0) - (crack < 0.014 ? 0.55 : 0);
    return { lum, h, r: 0.8 + fine * 0.16, tint: [1 + (big - 0.5) * 0.07, 1, 1 - (big - 0.5) * 0.06] };
  },
  plaster(u, v) {
    const big = fbm(u, v, 4, 4, 4, 19);
    const fine = fbm(u, v, 30, 30, 3, 23);
    const peel = Math.abs(fbm(u, v, 7, 7, 3, 83) - 0.5);
    const peelK = peel < 0.02 ? 0.82 : 1;
    const lum = (0.84 + big * 0.1 + fine * 0.07) * peelK;
    const h = fine * 0.45 + big * 0.3 - (peel < 0.02 ? 0.4 : 0);
    return { lum, h, r: 0.78 + fine * 0.14 };
  },
  asphalt(u, v) {
    const coarse = fbm(u, v, 44, 44, 3, 17);
    const mid = fbm(u, v, 9, 9, 2, 3);
    const peb = h2(Math.floor(u * 150), Math.floor(v * 150), 5) > 0.93 ? 0.12 : 0;
    const lum = 0.8 + coarse * 0.14 + mid * 0.05 + peb;
    const h = coarse * 0.65 + peb * 1.2;
    return { lum, h, r: 0.84 + coarse * 0.12 };
  },
  metal(u, v) {
    const br = pn(u * 2, v * 200, 2, 200, 3);
    const br2 = pn(u * 2, v * 90, 2, 90, 13);
    const scratch = Math.abs(pn(u * 7, v * 7, 7, 7, 9) - 0.5) < 0.008 ? 0.16 : 0;
    const lum = 0.87 + br * 0.1 + br2 * 0.05 - scratch;
    const h = br * 0.55 + br2 * 0.3 - scratch;
    return { lum, h, r: 0.28 + br * 0.22 + scratch * 0.8 };
  },
  wood(u, v) {
    const grain = fbm(u, v, 44, 3, 3, 7);
    const wav = Math.sin((u * 7 + fbm(u, v, 3, 3, 3, 23) * 1.6) * Math.PI * 2);
    const knot = Math.abs(fbm(u, v, 4, 4, 2, 91) - 0.5) < 0.02 ? 0.82 : 1;
    const lum = (0.82 + grain * 0.1 + wav * 0.05) * knot;
    const h = grain * 0.6 + Math.abs(wav) * 0.3 - (knot < 1 ? 0.25 : 0);
    return { lum, h, r: 0.48 + grain * 0.24 };
  },
  fabric(u, v) {
    const w1 = Math.sin(u * Math.PI * 2 * 64);
    const w2 = Math.sin(v * Math.PI * 2 * 64);
    const weave = w1 * w2 * 0.5 + 0.5;
    const coarse = fbm(u, v, 8, 8, 2, 3);
    const lum = 0.84 + weave * 0.1 + coarse * 0.06;
    const h = weave * 0.7 + coarse * 0.3;
    return { lum, h, r: 0.84 + weave * 0.1 };
  },
  polymer(u, v) {
    const st = fbm(u, v, 70, 70, 2, 13);
    const fine = fbm(u, v, 14, 14, 2, 29);
    const lum = 0.87 + st * 0.09 + fine * 0.04;
    return { lum, h: st * 0.75 + fine * 0.25, r: 0.6 + st * 0.2 };
  },
  rubber(u, v) {
    const st = fbm(u, v, 56, 56, 3, 43);
    const rib = Math.sin(v * Math.PI * 2 * 18) * 0.5 + 0.5;
    const lum = 0.86 + st * 0.1 + rib * 0.04;
    return { lum, h: st * 0.5 + rib * 0.5, r: 0.84 + st * 0.1 };
  },
  sand(u, v) {
    const ripple = Math.sin((v * 11 + fbm(u, v, 3, 3, 3, 29) * 0.9) * Math.PI * 2) * 0.5 + 0.5;
    const grain = fbm(u, v, 52, 52, 2, 31);
    const lum = 0.87 + ripple * 0.05 + grain * 0.08;
    return { lum, h: ripple * 0.35 + grain * 0.65, r: 0.92 + grain * 0.06 };
  },
  snow(u, v) {
    const lump = fbm(u, v, 5, 5, 4, 37);
    const fine = fbm(u, v, 36, 36, 2, 41);
    const lum = 0.9 + lump * 0.06 + fine * 0.04;
    return { lum, h: lump * 0.7 + fine * 0.3, r: 0.78 + fine * 0.12 };
  },
  rock(u, v) {
    const ridge = 1 - Math.abs(fbm(u, v, 5, 5, 4, 43) * 2 - 1);
    const fine = fbm(u, v, 24, 24, 3, 47);
    const lum = 0.8 + ridge * 0.14 + fine * 0.06;
    return { lum, h: ridge * 0.7 + fine * 0.3, r: 0.84 + fine * 0.12 };
  },
  dirt(u, v) {
    const big = fbm(u, v, 6, 6, 3, 53);
    const fine = fbm(u, v, 32, 32, 2, 59);
    const spec = h2(Math.floor(u * 200), Math.floor(v * 200), 3) > 0.95 ? 0.09 : 0;
    const lum = 0.81 + big * 0.12 + fine * 0.07 + spec;
    const h = big * 0.4 + fine * 0.6 + spec;
    return { lum, h, r: 0.9 + fine * 0.08 };
  },
  leaf(u, v) {
    const fine = fbm(u, v, 18, 18, 3, 61);
    const vein = Math.abs(Math.sin((u * 5 + v * 2) * Math.PI * 2)) * 0.3 + 0.7;
    const lum = 0.84 + fine * 0.1 + vein * 0.05;
    return { lum, h: fine * 0.6 + vein * 0.4, r: 0.8 + fine * 0.1 };
  },
  camo(u, v) {
    const blot = fbm(u, v, 5, 5, 3, 67);
    const fine = fbm(u, v, 30, 30, 2, 73);
    const lum = 0.84 + blot * 0.1 + fine * 0.06;
    return { lum, h: blot * 0.55 + fine * 0.45, r: 0.84 + fine * 0.1 };
  },
};

function buildSet(kind) {
  const gen = GEN[kind];
  const n = S * S;
  const lum = new Float32Array(n), hgt = new Float32Array(n), rgh = new Float32Array(n);
  const tr = new Float32Array(n), tg = new Float32Array(n), tb = new Float32Array(n);
  let i = 0;
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++, i++) {
      const u = x / S;
      const r = gen(u, v);
      lum[i] = cl01(r.lum);
      hgt[i] = r.h;
      rgh[i] = cl01(r.r);
      const t = r.tint || [1, 1, 1];
      tr[i] = t[0]; tg[i] = t[1]; tb[i] = t[2];
    }
  }
  const mk = (draw) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const img = g.createImageData(S, S);
    draw(img.data);
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    return tex;
  };
  const map = mk((d) => {
    for (let p = 0, o = 0; p < n; p++, o += 4) {
      d[o] = Math.round(cl01(lum[p] * tr[p]) * 255);
      d[o + 1] = Math.round(cl01(lum[p] * tg[p]) * 255);
      d[o + 2] = Math.round(cl01(lum[p] * tb[p]) * 255);
      d[o + 3] = 255;
    }
  });
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = mk((d) => {
    const k = 3.2;
    for (let y = 0; y < S; y++) {
      const y0 = (y - 1 + S) % S, y1 = (y + 1) % S;
      for (let x = 0; x < S; x++) {
        const x0 = (x - 1 + S) % S, x1 = (x + 1) % S;
        const dx = (hgt[y * S + x1] - hgt[y * S + x0]) * k;
        const dy = (hgt[y1 * S + x] - hgt[y0 * S + x]) * k;
        const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
        const o = (y * S + x) * 4;
        d[o] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
        d[o + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
        d[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        d[o + 3] = 255;
      }
    }
  });
  const roughnessMap = mk((d) => {
    for (let p = 0, o = 0; p < n; p++, o += 4) {
      const v = Math.round(rgh[p] * 255);
      d[o] = v; d[o + 1] = v; d[o + 2] = v; d[o + 3] = 255;
    }
  });
  return { map, normalMap, roughnessMap };
}

export function getPbrSet(kind) {
  if (!GEN[kind]) return null;
  if (!SETS.has(kind)) SETS.set(kind, buildSet(kind));
  return SETS.get(kind);
}

/* Add maps to a standard material. Keeps the material colour: the albedo
   texture is a bright detail layer that multiplies the colour. */
export function applyPbr(mat, kind, { normalScale = 0.75, envMapIntensity = null, keepMap = false } = {}) {
  if (!mat || !mat.isMeshStandardMaterial || mat.userData.__pbr || !GEN[kind]) return mat;
  const set = getPbrSet(kind);
  if (!set) return mat;
  if (!mat.map && !keepMap && !mat.transparent) mat.map = set.map;
  if (!mat.normalMap && !mat.transparent) {
    mat.normalMap = set.normalMap;
    if (mat.normalScale) mat.normalScale.set(normalScale, normalScale);
  }
  if (!mat.roughnessMap && !mat.transparent) {
    mat.roughnessMap = set.roughnessMap;
    mat.roughness = 1.0;
  }
  if (envMapIntensity !== null) mat.envMapIntensity = envMapIntensity;
  mat.userData.__pbr = kind;
  mat.needsUpdate = true;
  return mat;
}

export function kindForName(name) {
  if (!name) return null;
  const n = String(name).toLowerCase();
  if (/glass|lens|glow|lamp|light|emiss|neon|sign|screen|beacon|headlight|tail|puddle|water|ice|sky|reticle|flash|sprite|poster|paint_white|paint_yellow|paint_dark|paint\b|yellow|gold|paper/.test(n)) return null;
  if (/snow|frost/.test(n)) return 'snow';
  if (/camo/.test(n)) return 'camo';
  if (/asphalt|road/.test(n)) return 'asphalt';
  if (/sand|dune|desert/.test(n)) return 'sand';
  if (/dirt|soil|mud|rust|ground|moss(?![a-z]*stone)|debris|rubble/.test(n)) return 'dirt';
  if (/fabric|canvas|sandbag|pouch|vest|uniform|cloth|leather|balaclava|glove|patch|towel|curtain/.test(n)) return 'fabric';
  if (/wood|timber|trunk|bark|plank|crate/.test(n)) return 'wood';
  if (/tire|rubber/.test(n)) return 'rubber';
  if (/polymer|plastic|olive|tan/.test(n)) return 'polymer';
  if (/metal|steel|iron|copper|brass|gunmetal|armor|charred|tank|container|wire|aluminum|chrome|radio/.test(n)) return 'metal';
  if (/leaf|foliage|grass|pine|bush|plant|produce/.test(n)) return 'leaf';
  if (/adobe|plaster|terracotta|stucco|brick/.test(n)) return 'plaster';
  if (/concrete|cement|plaza|sidewalk|stone|rock|wall|trim|path|pavement/.test(n)) return 'concrete';
  return null;
}

/* Apply the best detail set to a material found by name (map.glb, kit keys). */
export function applyNamedPbr(mat, name, opts = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return false;
  if (mat.userData && mat.userData.__pbr) return true;
  if (mat.transparent) return false;
  if (mat.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b) > 0.08 && (mat.emissiveIntensity || 0) > 0.15) return false;
  const kind = kindForName(name);
  if (!kind) return false;
  applyPbr(mat, kind, opts);
  return true;
}
