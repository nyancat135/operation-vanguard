import * as THREE from 'three';

export type SurfaceTextureKind = 'concrete' | 'asphalt' | 'steel' | 'corrugated' | 'wood';

interface TextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const SIZE = 512;

function hash2(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 100000) / 100000;
}

function wrap(n: number, period: number): number {
  return ((n % period) + period) % period;
}

function valueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const xa = wrap(x0, period), xb = wrap(x0 + 1, period);
  const ya = wrap(y0, period), yb = wrap(y0 + 1, period);
  const a = hash2(xa, ya, seed);
  const b = hash2(xb, ya, seed);
  const c = hash2(xa, yb, seed);
  const d = hash2(xb, yb, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(u: number, v: number, period: number, octaves: number, seed: number): number {
  let amp = 0.5;
  let freq = period;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(u, v, freq, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

interface RawMaps {
  albedo: Uint8ClampedArray;
  height: Float32Array;
  rough: Uint8ClampedArray;
}

function generateRawMaps(kind: SurfaceTextureKind): RawMaps {
  const albedo = new Uint8ClampedArray(SIZE * SIZE * 4);
  const rough = new Uint8ClampedArray(SIZE * SIZE * 4);
  const height = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE;
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const i = y * SIZE + x;
      const p = i * 4;
      let r = 128, g = 128, b = 128, h = 0.5, ro = 0.8;
      switch (kind) {
        case 'concrete': {
          const n1 = fbm(u, v, 4, 5, 11);
          const n2 = fbm(u, v, 16, 3, 57);
          const grain = valueNoise(u, v, 128, 5) - 0.5;
          const crackField = Math.abs(fbm(u, v, 5, 4, 203) - 0.5);
          const crack = Math.max(0, 1 - crackField / 0.022);
          const hairline = Math.max(0, 1 - Math.abs(fbm(u + 0.31, v + 0.17, 7, 3, 311) - 0.5) / 0.012) * 0.5;
          const stain = Math.max(0, fbm(u, v, 3, 4, 97) - 0.58) * 2.2;
          const base = 104 + n1 * 46 + grain * 15 - stain * 24;
          r = base - crack * 56 - hairline * 30 + stain * 6;
          g = base - crack * 55 - hairline * 28 - stain * 2;
          b = base - crack * 50 - hairline * 24 - stain * 6;
          h = 0.55 + n1 * 0.22 + n2 * 0.1 + grain * 0.09 - crack * 0.36 - hairline * 0.18;
          ro = 0.82 + n2 * 0.1 + crack * 0.08 - stain * 0.04;
          break;
        }
        case 'asphalt': {
          const agg = valueNoise(u, v, 190, 13);
          const agg2 = valueNoise(u, v, 97, 29);
          const n = fbm(u, v, 6, 4, 401);
          const speck = agg > 0.8 ? 34 : agg < 0.14 ? -18 : 0;
          const base = 40 + n * 20 + agg2 * 14 + speck;
          r = base; g = base + 1; b = base + 3;
          h = 0.45 + agg * 0.3 + agg2 * 0.2 + n * 0.12;
          ro = 0.86 + agg2 * 0.1;
          break;
        }
        case 'steel': {
          // Diamond-plate pattern in a seamless 8x8 cell grid.
          const cells = 8;
          const cx = (u * cells) % 1 - 0.5;
          const cy = (v * cells) % 1 - 0.5;
          const cellX = Math.floor(u * cells);
          const cellY = Math.floor(v * cells);
          const flip = (cellX + cellY) % 2 === 0 ? 1 : -1;
          const dx = cx * flip + cy;
          const dy = cy * flip - cx;
          const diamond = Math.max(0, 1 - (Math.abs(dx) * 5.2 + Math.abs(dy) * 2.6));
          const n = fbm(u, v, 5, 4, 509);
          const scratch = Math.max(0, 1 - Math.abs(fbm(u, v, 9, 3, 601) - 0.5) / 0.03) * 0.25;
          const base = 108 + n * 28 + diamond * 34 - scratch * 35;
          r = base - 2; g = base + 2; b = base + 7;
          h = 0.34 + n * 0.14 + diamond * 0.48 - scratch * 0.1;
          ro = 0.42 + n * 0.22 - diamond * 0.14 + scratch * 0.12;
          break;
        }
        case 'corrugated': {
          const ribs = Math.sin(u * Math.PI * 2 * 16);
          const ribProfile = ribs * 0.5 + 0.5;
          const n = fbm(u, v, 5, 4, 701);
          const dent = Math.max(0, fbm(u, v, 4, 3, 811) - 0.6) * 0.8;
          const rust = Math.max(0, fbm(u + 0.2, v, 6, 4, 907) - 0.56) * 2.4;
          const drip = Math.max(0, valueNoise(u, v * 0.25, 64, 73) - 0.76) * 0.8;
          const base = 176 + ribProfile * 38 + n * 22 - dent * 42;
          const rustMix = Math.min(1, rust * 0.85 + drip * 0.4);
          r = base * (1 - rustMix * 0.42) + rustMix * 112;
          g = base * (1 - rustMix * 0.56) + rustMix * 66;
          b = base * (1 - rustMix * 0.68) + rustMix * 40;
          h = 0.25 + ribProfile * 0.55 + n * 0.1 - dent * 0.2 + rustMix * 0.05;
          ro = 0.48 + rustMix * 0.34 + n * 0.12;
          break;
        }
        case 'wood': {
          const plankCount = 5;
          const plank = Math.floor(u * plankCount);
          const seam = Math.min(1, Math.min((u * plankCount) % 1, 1 - ((u * plankCount) % 1)) * 14);
          const warp = fbm(u, v, 3, 4, 1009) * 0.45;
          const ring = Math.sin((u * 9 + v * 2.2 + warp * 3 + plank * 1.37) * Math.PI * 2) * 0.5 + 0.5;
          const fine = fbm(u, v * 4, 12, 3, 1103);
          const knotField = Math.abs(fbm(u, v, 4, 2, 1201) - 0.5);
          const knot = Math.max(0, 1 - knotField / 0.035);
          const tone = 0.8 + hash2(plank, 3, 77) * 0.28;
          const base = (138 + ring * 28 + fine * 26) * tone;
          r = (base * 1.08) * (0.72 + seam * 0.28) - knot * 40;
          g = (base * 0.86) * (0.72 + seam * 0.28) - knot * 36;
          b = (base * 0.58) * (0.72 + seam * 0.28) - knot * 28;
          h = 0.5 + ring * 0.12 + fine * 12 * 0.01 + (seam < 0.45 ? -0.26 : 0) - knot * 0.14;
          ro = 0.68 + ring * 0.1 + fine * 0.12;
          break;
        }
      }
      albedo[p] = clampByte(r);
      albedo[p + 1] = clampByte(g);
      albedo[p + 2] = clampByte(b);
      albedo[p + 3] = 255;
      height[i] = h;
      const rv = clampByte(ro * 255);
      rough[p] = rv; rough[p + 1] = rv; rough[p + 2] = rv; rough[p + 3] = 255;
    }
  }
  return { albedo, height, rough };
}

function canvasFrom(data: Uint8ClampedArray, size = SIZE): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  img.data.set(data);
  ctx.putImageData(img, 0, 0);
  return c;
}

function buildTextureSet(kind: SurfaceTextureKind): TextureSet {
  const raw = generateRawMaps(kind);
  const albedoCanvas = canvasFrom(raw.albedo);
  const roughCanvas = canvasFrom(raw.rough);

  // Sobel-derived tangent-space normal map (seamless wrap).
  const normal = new Uint8ClampedArray(SIZE * SIZE * 4);
  const H = raw.height;
  const strength = kind === 'steel' ? 5.2 : kind === 'corrugated' ? 7.5 : kind === 'wood' ? 4.2 : kind === 'asphalt' ? 3.0 : 3.6;
  for (let y = 0; y < SIZE; y++) {
    const ym = ((y - 1 + SIZE) % SIZE) * SIZE;
    const yp = ((y + 1) % SIZE) * SIZE;
    const yc = y * SIZE;
    for (let x = 0; x < SIZE; x++) {
      const xm = (x - 1 + SIZE) % SIZE;
      const xp = (x + 1) % SIZE;
      const tl = H[ym + xm]!, t = H[ym + x]!, tr = H[ym + xp]!;
      const l = H[yc + xm]!, r = H[yc + xp]!;
      const bl = H[yp + xm]!, b = H[yp + x]!, br = H[yp + xp]!;
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const p = (yc + x) * 4;
      normal[p] = clampByte((nx * 0.5 + 0.5) * 255);
      normal[p + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      normal[p + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      normal[p + 3] = 255;
    }
  }
  const normalCanvas = canvasFrom(normal);

  const makeTex = (canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };
  return {
    map: makeTex(albedoCanvas, true),
    normalMap: makeTex(normalCanvas, false),
    roughnessMap: makeTex(roughCanvas, false),
  };
}

/**
 * Procedural PBR material library. Every albedo, normal and roughness map is
 * generated at runtime into Offscreen-style canvases — zero external images.
 */
export class MaterialLibrary {
  private readonly textureSets = new Map<SurfaceTextureKind, TextureSet>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  readonly glass: THREE.MeshPhysicalMaterial;
  readonly darkMetal: THREE.MeshStandardMaterial;
  readonly darkMatte: THREE.MeshStandardMaterial;
  private readonly extraMaterials: THREE.Material[] = [];

  constructor() {
    this.glass = new THREE.MeshPhysicalMaterial({
      color: 0xa7dcec,
      metalness: 0.1,
      roughness: 0.06,
      transparent: true,
      opacity: 0.26,
      envMapIntensity: 1.8,
      side: THREE.DoubleSide,
      depthWrite: false,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });
    this.darkMetal = new THREE.MeshStandardMaterial({ color: 0x1b1f24, metalness: 0.8, roughness: 0.42 });
    this.darkMatte = new THREE.MeshStandardMaterial({ color: 0x0d1012, metalness: 0.1, roughness: 0.9 });
  }

  private textures(kind: SurfaceTextureKind): TextureSet {
    let set = this.textureSets.get(kind);
    if (!set) {
      set = buildTextureSet(kind);
      this.textureSets.set(kind, set);
    }
    return set;
  }

  /** Get (or create) a tiled PBR material for a surface family, optionally tinted. */
  get(kind: SurfaceTextureKind, tint = 0xffffff): THREE.MeshStandardMaterial {
    const key = `${kind}:${tint}`;
    const cached = this.materials.get(key);
    if (cached) return cached;
    const tex = this.textures(kind);
    let metalness = 0.05;
    let normalScale = 0.75;
    let roughness = 1.0;
    if (kind === 'steel') { metalness = 0.86; normalScale = 1.1; }
    else if (kind === 'corrugated') { metalness = 0.48; normalScale = 0.95; }
    else if (kind === 'wood') { metalness = 0.02; normalScale = 0.7; }
    else if (kind === 'asphalt') { metalness = 0.02; normalScale = 0.55; }
    else { metalness = 0.03; normalScale = 0.8; }
    const mat = new THREE.MeshStandardMaterial({
      color: tint,
      map: tex.map,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(normalScale, normalScale),
      roughnessMap: tex.roughnessMap,
      roughness,
      metalness,
      envMapIntensity: kind === 'steel' ? 0.95 : 0.55,
    });
    this.materials.set(key, mat);
    return mat;
  }

  /** Un-tinted PBR material with a custom color multiplier, cached. */
  cached(key: string, factory: () => THREE.Material): THREE.Material {
    const existing = this.materials.get(key) as unknown as THREE.Material | undefined;
    if (existing) return existing;
    const mat = factory();
    this.materials.set(key, mat as THREE.MeshStandardMaterial);
    this.extraMaterials.push(mat);
    return mat;
  }

  emissive(color: number, intensity = 2.4, key?: string): THREE.MeshStandardMaterial {
    const k = key ?? `emissive:${color}:${intensity}`;
    const existing = this.materials.get(k);
    if (existing) return existing;
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color).multiplyScalar(0.3),
      emissive: new THREE.Color(color),
      emissiveIntensity: intensity,
      roughness: 0.45,
      metalness: 0.1,
    });
    this.materials.set(k, mat);
    return mat;
  }

  /** Colored glossy paint material for lane stripes and flags. */
  paint(color: number, roughness = 0.62): THREE.MeshStandardMaterial {
    const key = `paint:${color}:${roughness}`;
    const existing = this.materials.get(key);
    if (existing) return existing;
    const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05 });
    this.materials.set(key, mat);
    return mat;
  }

  dispose(): void {
    for (const set of this.textureSets.values()) {
      set.map.dispose();
      set.normalMap.dispose();
      set.roughnessMap.dispose();
    }
    for (const m of this.materials.values()) m.dispose();
    this.glass.dispose();
    this.darkMetal.dispose();
    this.darkMatte.dispose();
    for (const m of this.extraMaterials) m.dispose();
  }
}
