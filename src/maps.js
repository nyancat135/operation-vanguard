import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyNamedPbr } from './textures.js';

/* ------------------------------------------------------------------ */
/* Extra maps: Frost Ridge, Harbor Docks, Neon District, Jungle Ruins   */
/* Each one is built procedurally, merged per material, and exposes     */
/* the same shape as the Dune Outpost (group, collision, grid, lights). */
/* ------------------------------------------------------------------ */

export const EXTRA_MAP_IDS = ['frost', 'harbor', 'neon', 'ruins', 'gungame', 'sandbox', 'battlefield', 'mikulandia', 'resoforge', 'industrial', 'tdm', 'killhouse'];

const CELL = 0.25;
const X0 = -28;
const Y0 = -28;
const NX = 224;
const NY = 224;

function textTexture(text, { w = 512, h = 128, bg = '#12141a', fg = '#ffe6bf', border = '#ffb257', font = '800 64px Inter, Arial, sans-serif' } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = border; g.lineWidth = Math.max(4, h * 0.05);
  g.strokeRect(g.lineWidth, g.lineWidth, w - g.lineWidth * 2, h - g.lineWidth * 2);
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + h * 0.03);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* World-space box UVs so detail textures tile evenly on every merged part. */
function worldUV(geo, scale = 0.42) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
  if (!pos || !nor || !uv) return;
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, pos.getX(i) * scale, pos.getZ(i) * scale);
    else if (ax >= az) uv.setXY(i, pos.getZ(i) * scale, pos.getY(i) * scale);
    else uv.setXY(i, pos.getX(i) * scale, pos.getY(i) * scale);
  }
  uv.needsUpdate = true;
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function grassTuftGeo() {
  const pos = [], nor = [], uv = [], idx = [];
  for (let b = 0; b < 7; b++) {
    const a = b * 0.9 + 0.3, r = 0.08 + (b % 3) * 0.09;
    const x0 = Math.cos(a) * r * 0.3, z0 = Math.sin(a) * r * 0.3;
    const w = 0.03 + (b % 2) * 0.016, h = 0.2 + (b % 4) * 0.065, lean = (b % 2 ? 1 : -1) * 0.12;
    const dx = Math.cos(a + 1.57) * w, dz = Math.sin(a + 1.57) * w;
    const base = pos.length / 3;
    pos.push(x0 - dx, 0, z0 - dz, x0 + dx, 0, z0 + dz, x0 + Math.cos(a) * lean, h, z0 + Math.sin(a) * lean);
    for (let k = 0; k < 3; k++) nor.push(0, 1, 0);
    uv.push(0, 0, 1, 0, 0.5, 1);
    idx.push(base, base + 1, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const SCATTERS = {
  frost: { grass: 0, rocks: 90, snow: 160, grassColor: 0x6d7a55, rockColor: 0x4d5560, seed: 11 },
  harbor: { grass: 120, rocks: 70, snow: 0, grassColor: 0x5c6648, rockColor: 0x4a4f56, seed: 23 },
  neon: { grass: 60, rocks: 40, snow: 0, grassColor: 0x4c5a40, rockColor: 0x3e434a, seed: 37 },
  ruins: { grass: 520, rocks: 90, snow: 0, grassColor: 0x3f7034, rockColor: 0x5c5a50, seed: 41 },
};

/* Instanced ground cover: one draw call each for grass tufts, rocks and snow lumps. */
function addGroundScatter(group, meta, solids) {
  const cfg = SCATTERS[meta.id];
  if (!cfg) return;
  const rnd = mulberry(cfg.seed);
  const inSolid = (x, z, pad) => {
    if (Math.abs(x) > 29 || Math.abs(z) > 29) return true;
    for (const s of solids) {
      if (Math.abs(x - s.x) < s.w / 2 + pad && Math.abs(z - s.z) < s.d / 2 + pad) return true;
    }
    return false;
  };
  const dummy = new THREE.Object3D();
  const place = (mesh, count, pad, minS, maxS, flat) => {
    let n = 0, guard = 0;
    while (n < count && guard < count * 6) {
      guard++;
      const x = (rnd() * 2 - 1) * 29, z = (rnd() * 2 - 1) * 29;
      if (inSolid(x, z, pad)) continue;
      if (Math.hypot(x - meta.spawn.x, z - meta.spawn.z) < 2.2) continue;
      const s = minS + rnd() * (maxS - minS);
      dummy.position.set(x, flat ? 0.035 * s : 0.0, z);
      dummy.rotation.set(0, rnd() * Math.PI * 2, 0);
      if (flat) { dummy.rotation.x = (rnd() - 0.5) * 0.4; dummy.rotation.z = (rnd() - 0.5) * 0.4; }
      dummy.scale.set(s * (flat ? 1 + rnd() * 0.6 : 1), flat ? s * (0.55 + rnd() * 0.35) : s, s * (flat ? 1 + rnd() * 0.6 : 1));
      dummy.updateMatrix();
      mesh.setMatrixAt(n++, dummy.matrix);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    if (n > 0) group.add(mesh);
  };
  const mat = (color, rough, side) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, side: side || THREE.FrontSide });
  if (cfg.grass) {
    const mesh = new THREE.InstancedMesh(grassTuftGeo(), mat(cfg.grassColor, 0.9, THREE.DoubleSide), cfg.grass);
    place(mesh, cfg.grass, 0.25, 0.75, 1.45, false);
  }
  if (cfg.rocks) {
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.12, 0), mat(cfg.rockColor, 0.92), cfg.rocks);
    place(mesh, cfg.rocks, 0.3, 0.35, 1.5, true);
  }
  if (cfg.snow) {
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.22, 1), mat(0xe6eef6, 0.9), cfg.snow);
    place(mesh, cfg.snow, 0.3, 0.5, 1.3, true);
  }
}

function makeKit(mats, opts = {}) {
  // Default maps are 64 x 64 m (half 28 m, 0.25 m cells). The Battlefield map
  // passes a bigger half size, a coarser cell and a ground height function.
  const HALF = opts.half || 28;
  const CELL = opts.cell || 0.25;
  const X0 = -HALF;
  const Y0 = -HALF;
  const NX = Math.round((HALF * 2) / CELL);
  const NY = NX;
  const groundFn = opts.groundFn || null;
  const group = new THREE.Group();
  const skyGroup = new THREE.Group();
  skyGroup.name = 'Skyline';
  group.add(skyGroup);
  const buckets = new Map();
  const skyBuckets = new Map();
  const solids = [];
  const lights = [];

  function pushGeo(key, geo, x, y, z, ry = 0, rx = 0, rz = 0, sky = false) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
      new THREE.Vector3(1, 1, 1)
    );
    geo.applyMatrix4(m);
    worldUV(geo, 0.42);
    const map = sky ? skyBuckets : buckets;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(geo);
  }
  const box = (key, x, y, z, w, h, d, ry = 0, sky = false) => pushGeo(key, new THREE.BoxGeometry(w, h, d), x, y, z, ry, 0, 0, sky);
  const boxR = (key, x, y, z, w, h, d, ry = 0, rx = 0, rz = 0, sky = false) => pushGeo(key, new THREE.BoxGeometry(w, h, d), x, y, z, ry, rx, rz, sky);
  const cyl = (key, x, y, z, r, h, seg = 12, rx = 0, rz = 0, sky = false) => pushGeo(key, new THREE.CylinderGeometry(r, r, h, seg), x, y, z, 0, rx, rz, sky);
  const cone = (key, x, y, z, r, h, seg = 8, sky = false) => pushGeo(key, new THREE.ConeGeometry(r, h, seg), x, y, z, 0, 0, 0, sky);
  const plane = (key, x, y, z, w, d, ry = 0, sky = false) => pushGeo(key, new THREE.PlaneGeometry(w, d), x, y, z, ry, -Math.PI / 2, 0, sky);
  const sphere = (key, x, y, z, r, seg = 10, sky = false) => pushGeo(key, new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7))), x, y, z, 0, 0, 0, sky);
  const disc = (key, x, y, z, r, seg = 16) => pushGeo(key, new THREE.CircleGeometry(r, seg), x, y, z, 0, -Math.PI / 2, 0);

  // Solid box: visual + collision + grid height.
  function solid(key, x, z, w, d, h, y0 = 0, ry = 0) {
    box(key, x, y0 + h / 2, z, w, h, d, ry);
    solids.push({ x, z, w, d, top: y0 + h, base: y0 });
  }

  function addSign(text, x, y, z, w, h, ry = 0, opts = {}) {
    const tex = textTexture(text, opts);
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    mesh.name = `sign_${text}`;
    group.add(mesh);
    return mesh;
  }

  function crate(key, trim, x, z, size = 1.0, y0 = 0, ry = 0) {
    box(key, x, y0 + size / 2, z, size, size, size, ry);
    const t = 0.07;
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      box(trim, x + dx * (size / 2 - t / 2), y0 + size / 2, z + dz * (size / 2 - t / 2), t, size + 0.02, t, ry);
    }
    box(trim, x, y0 + size - t / 2, z, size + 0.02, t, size + 0.02, ry);
    box(trim, x, y0 + t / 2, z, size + 0.02, t, size + 0.02, ry);
    solids.push({ x, z, w: size, d: size, top: y0 + size, base: y0 });
  }

  function barrel(key, band, x, z) {
    cyl(key, x, 0.46, z, 0.3, 0.92, 12);
    cyl(band, x, 0.3, z, 0.315, 0.05, 12);
    cyl(band, x, 0.62, z, 0.315, 0.05, 12);
    solids.push({ x, z, w: 0.62, d: 0.62, top: 0.92, base: 0 });
  }

  function barrier(key, stripe, x, z, ry = 0) {
    const alongX = Math.abs(Math.sin(ry)) < 0.5;
    const w = alongX ? 2.2 : 0.5, d = alongX ? 0.5 : 2.2;
    box(key, x, 0.42, z, w, 0.84, d, ry);
    box(stripe, x, 0.9, z, w * 0.82, 0.14, d * 0.82, ry);
    for (let i = -1; i <= 1; i++) {
      if (alongX) box(i % 2 ? stripe : key, x + i * 0.62, 0.62, z + d / 2 + 0.012, 0.5, 0.22, 0.02, ry);
      else box(i % 2 ? stripe : key, x + w / 2 + 0.012, 0.62, z + i * 0.62, 0.02, 0.22, 0.5, ry);
    }
    solids.push({ x, z, w, d, top: 0.98, base: 0 });
  }

  function container(key, trim, x, z, w, d, h = 2.6, y0 = 0) {
    solid(key, x, z, w, d, h, y0);
    box(trim, x, y0 + h + 0.02, z, w + 0.06, 0.08, d + 0.06);
    box(trim, x, y0 + 0.04, z, w + 0.06, 0.08, d + 0.06);
    const alongX = w > d;
    const len = alongX ? w : d;
    for (let i = -Math.floor(len / 2) + 0.4; i < len / 2; i += 0.45) {
      if (alongX) {
        box(trim, x + i, y0 + 1.3, z + d / 2 + 0.01, 0.08, 2.4, 0.03);
        box(trim, x + i, y0 + 1.3, z - d / 2 - 0.01, 0.08, 2.4, 0.03);
      } else {
        box(trim, x + w / 2 + 0.01, y0 + 1.3, z + i, 0.03, 2.4, 0.08);
        box(trim, x - w / 2 - 0.01, y0 + 1.3, z + i, 0.03, 2.4, 0.08);
      }
    }
  }

  function tireStack(x, z) {
    for (let i = 0; i < 3; i++) cyl('tire', x, 0.14 + i * 0.26, z, 0.42, 0.24, 14);
    solids.push({ x, z, w: 0.84, d: 0.84, top: 0.82, base: 0 });
  }

  function lampPost(x, z, lampKey = 'lamp', withLight = true, light = { color: 0xffb066, intensity: 11, distance: 15 }) {
    cyl('metalDark', x, 2.1, z, 0.08, 4.2, 8);
    box('metalDark', x, 4.15, z, 0.9, 0.08, 0.08);
    box(lampKey, x + 0.38, 4.05, z, 0.3, 0.14, 0.22);
    solids.push({ x, z, w: 0.24, d: 0.24, top: 3.0, base: 0 });
    if (withLight) lights.push({ x: x + 0.38, y: 3.9, z, ...light });
  }

  function windowGrid(key, axis, faceCoord, a0, count, step, ys, w, h) {
    for (let r = 0; r < ys.length; r++) {
      for (let i = 0; i < count; i++) {
        if (axis === 'z') box(key, a0 + i * step, ys[r], faceCoord, w, h, 0.08);
        else box(key, faceCoord, ys[r], a0 + i * step, 0.08, h, w);
      }
    }
  }

  function finish(meta) {
    for (const key of Object.keys(mats)) applyNamedPbr(mats[key], key, { normalScale: 0.85 });
    for (const [key, list] of buckets) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      const mat = mats[key] || mats.concrete || Object.values(mats)[0];
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = !mat.transparent;
      if (mat.transparent) mesh.renderOrder = 2;
      mesh.name = `${meta.id}_${key}`;
      group.add(mesh);
    }
    for (const [key, list] of skyBuckets) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mats[key] || mats.sky);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.name = `${meta.id}_sky_${key}`;
      skyGroup.add(mesh);
    }
    if (opts.scatter !== false) addGroundScatter(group, meta, solids);

    const colGeos = [];
    for (const s of solids) {
      const g = new THREE.BoxGeometry(s.w, s.top - s.base, s.d).toNonIndexed();
      g.translate(s.x, (s.top + s.base) / 2, s.z);
      colGeos.push(g);
    }
    let groundGeo;
    if (groundFn) {
      groundGeo = new THREE.PlaneGeometry(HALF * 2, HALF * 2, 56, 56).toNonIndexed();
      groundGeo.rotateX(-Math.PI / 2);
      const gp = groundGeo.attributes.position;
      for (let i = 0; i < gp.count; i++) gp.setY(i, groundFn(gp.getX(i), gp.getZ(i)));
      groundGeo.computeVertexNormals();
    } else {
      groundGeo = new THREE.PlaneGeometry(HALF * 2, HALF * 2).toNonIndexed();
      groundGeo.rotateX(-Math.PI / 2);
    }
    colGeos.push(groundGeo);
    const collisionMesh = new THREE.Mesh(mergeGeometries(colGeos, false), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    collisionMesh.name = `${meta.id}_collision`;
    collisionMesh.frustumCulled = false;
    group.add(collisionMesh);

    const N = NX * NY;
    const top = new Float32Array(N);
    for (const s of solids) {
      if (s.base >= 1.95 || s.top <= 0.04) continue;
      // Keep real building heights so a jump from cover can never cross a tall wall.
      const h = Math.min(20.0, s.top);
      const ix0 = Math.max(0, Math.floor((s.x - s.w / 2 - X0) / CELL));
      const ix1 = Math.min(NX - 1, Math.floor((s.x + s.w / 2 - X0) / CELL));
      const iy0 = Math.max(0, Math.floor((-s.z - s.d / 2 - Y0) / CELL));
      const iy1 = Math.min(NY - 1, Math.floor((-s.z + s.d / 2 - Y0) / CELL));
      for (let iy = iy0; iy <= iy1; iy++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const idx = iy * NX + ix;
          if (h > top[idx]) top[idx] = h;
        }
      }
    }
    const topCm = new Array(N);
    let blocked = '';
    for (let i = 0; i < N; i++) {
      const cm = Math.min(2000, Math.round(top[i] * 100));
      topCm[i] = cm;
      blocked += cm > 30 ? '1' : '0';
    }
    const groundCm = new Array(N);
    if (groundFn) {
      for (let iy = 0; iy < NY; iy++) {
        const z = -(Y0 + (iy + 0.5) * CELL);
        for (let ix = 0; ix < NX; ix++) {
          const x = X0 + (ix + 0.5) * CELL;
          groundCm[iy * NX + ix] = Math.round(groundFn(x, z) * 100);
        }
      }
    } else {
      groundCm.fill(0);
    }
    const grid = {
      version: 2,
      cell: CELL, x0: X0, y0: Y0, nx: NX, ny: NY,
      ground: groundCm,
      spawn: [meta.spawn.x, groundFn ? groundFn(meta.spawn.x, meta.spawn.z) : 0, -meta.spawn.z],
      bounds: [-HALF, HALF, -HALF, HALF],
      top: topCm,
      blocked,
    };
    return { ...meta, group, collisionMesh, grid, lights };
  }

  return { group, skyBuckets, solids, lights, mats, box, boxR, cyl, cone, plane, sphere, disc, pushGeo, solid, addSign, crate, barrel, barrier, container, tireStack, lampPost, windowGrid, finish };
}

/* ------------------------------------------------------------------ */
/* Map 3: Frost Ridge — snowed-in mountain research base              */
/* ------------------------------------------------------------------ */
function buildFrost() {
  const k = makeKit({
    snow: new THREE.MeshStandardMaterial({ color: 0xe9eff6, roughness: 0.95 }),
    snowShade: new THREE.MeshStandardMaterial({ color: 0xc7d5e4, roughness: 0.95 }),
    ice: new THREE.MeshStandardMaterial({ color: 0x9fd0e8, roughness: 0.15, metalness: 0.15 }),
    path: new THREE.MeshStandardMaterial({ color: 0x8d9aa8, roughness: 0.9 }),
    rock: new THREE.MeshStandardMaterial({ color: 0x5c6672, roughness: 0.95 }),
    rockDark: new THREE.MeshStandardMaterial({ color: 0x3f4752, roughness: 0.95 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x9aa4b0, roughness: 0.88 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xaab4bf, roughness: 0.9 }),
    concreteDark: new THREE.MeshStandardMaterial({ color: 0x6f7a86, roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6e4a2e, roughness: 0.85 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x3f2a1a, roughness: 0.88 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x7b8794, roughness: 0.4, metalness: 0.75 }),
    metalDark: new THREE.MeshStandardMaterial({ color: 0x2e3640, roughness: 0.42, metalness: 0.8 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x2a3442, roughness: 0.25, metalness: 0.2, emissive: 0xffc47a, emissiveIntensity: 1.6 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff0d0, roughness: 0.4, emissive: 0xffd9a0, emissiveIntensity: 2.6 }),
    red: new THREE.MeshStandardMaterial({ color: 0xb8442f, roughness: 0.65 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x3f6fa8, roughness: 0.6, metalness: 0.2 }),
    olive: new THREE.MeshStandardMaterial({ color: 0x4f5f4a, roughness: 0.7 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.6 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0xd8c7a4, roughness: 0.9 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.92 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x5a4028, roughness: 0.9 }),
    pine: new THREE.MeshStandardMaterial({ color: 0x2c4a3a, roughness: 0.88 }),
    pineSnow: new THREE.MeshStandardMaterial({ color: 0xdbe6f0, roughness: 0.9 }),
    glowWarm: new THREE.MeshStandardMaterial({ color: 0xffd9a0, roughness: 0.85, emissive: 0xffb060, emissiveIntensity: 0.7 }),
    sky: new THREE.MeshStandardMaterial({ color: 0xc9d8e8, roughness: 1.0 }),
    skyDark: new THREE.MeshStandardMaterial({ color: 0x8fa3ba, roughness: 1.0 }),
  });
  const { box, boxR, cyl, cone, plane, solid, addSign } = k;

  function snowRoof(x, z, w, d, y) {
    // Gabled snow roof with the ridge along Z.
    boxR('snow', x - w * 0.27, y + w * 0.14, z, w * 0.62, 0.26, d + 0.8, 0, 0, 0.6);
    boxR('snow', x + w * 0.27, y + w * 0.14, z, w * 0.62, 0.26, d + 0.8, 0, 0, -0.6);
    box('woodDark', x, y + w * 0.31, z, 0.34, 0.24, d + 0.9);
    box('wood', x, y + 0.05, z, w + 0.5, 0.18, d + 0.5);
  }
  function rampart(x, z, len, alongX = true) {
    const w = alongX ? len : 0.95, d = alongX ? 0.95 : len;
    box('snowShade', x, 0.55, z, w, 1.1, d);
    box('snow', x, 1.13, z, w + 0.1, 0.14, d + 0.1);
    k.solids.push({ x, z, w, d, top: 1.2, base: 0 });
  }
  function pine(x, z, h = 6.4) {
    cyl('trunk', x, h * 0.3, z, 0.22, h * 0.6, 8);
    cone('pine', x, h * 0.55, z, h * 0.24, h * 0.42, 8);
    cone('pineSnow', x, h * 0.66, z, h * 0.2, h * 0.15, 8);
    cone('pine', x, h * 0.77, z, h * 0.18, h * 0.34, 8);
    cone('pineSnow', x, h * 0.85, z, h * 0.15, h * 0.12, 8);
    cone('pine', x, h * 0.96, z, h * 0.11, h * 0.26, 8);
    k.solids.push({ x, z, w: 0.5, d: 0.5, top: 2.6, base: 0 });
  }

  /* Ground */
  plane('snow', 0, 0, 0, 64, 64);
  plane('path', 0, 0.014, 5, 6, 40);
  plane('path', 0, 0.016, 9, 34, 5);
  plane('ice', -11, 0.02, 12, 9, 7);

  /* Perimeter: rock walls with snow caps and stone gate pillars */
  solid('rock', 0, -26, 53, 1.0, 4.2);
  solid('rock', 26, 0, 1.0, 53, 4.2);
  solid('rock', -26, 0, 1.0, 53, 4.2);
  solid('rock', 0, 26, 53, 1.0, 4.2);
  box('pineSnow', 0, 4.32, -26, 53, 0.22, 1.2);
  box('pineSnow', 26, 4.32, 0, 1.2, 0.22, 53);
  box('pineSnow', -26, 4.32, 0, 1.2, 0.22, 53);
  box('pineSnow', 0, 4.32, 26, 53, 0.22, 1.2);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    solid('rockDark', sx * 25.2, sz * 25.2, 3.4, 3.4, 6.2);
    box('pineSnow', sx * 25.2, 6.34, sz * 25.2, 3.8, 0.26, 3.8);
    box('lamp', sx * 25.2, 5.2, sz * 25.2 - sz * 1.75, 0.32, 0.32, 0.12);
  }
  for (const sx of [-1, 1]) {
    solid('stone', sx * 3.7, 25.2, 1.7, 1.2, 5.0);
    box('pineSnow', sx * 3.7, 5.12, 25.2, 2.0, 0.24, 1.5);
    box('lamp', sx * 3.7, 4.1, 24.55, 0.35, 0.35, 0.12);
  }
  box('woodDark', 0, 4.5, 24.9, 7.4, 0.32, 0.32);
  addSign('FROST RIDGE', 0, 5.35, 24.9, 6.2, 1.35, 0, { bg: '#14202e', fg: '#dff1ff', border: '#8fc4ef' });

  /* 1. North lodge */
  solid('wood', -9, -20, 13, 8, 4.8);
  box('stone', -9, 0.5, -20, 13.4, 1.0, 8.4);
  snowRoof(-9, -20, 13, 8, 4.8);
  box('rock', -12.2, 6.9, -21.8, 1.0, 2.6, 1.0);
  box('pineSnow', -12.2, 8.28, -21.8, 1.2, 0.18, 1.2);
  for (const wx of [-13.6, -11.2, -6.8, -4.4]) {
    box('glass', wx, 3.1, -15.96, 1.05, 1.2, 0.08);
    box('woodDark', wx, 2.45, -15.9, 1.25, 0.1, 0.16);
    box('glass', wx, 4.15, -15.96, 1.05, 0.55, 0.08);
  }
  box('woodDark', -9, 1.2, -15.94, 1.35, 2.4, 0.12);
  box('glass', -9, 1.9, -15.88, 0.7, 0.7, 0.06);
  box('concrete', -9, 0.08, -15.45, 2.6, 0.16, 1.1);
  addSign('LODGE 7', -9, 5.9, -15.7, 3.2, 0.8, 0, { bg: '#2a1c12', fg: '#ffe6bf', border: '#ffb257' });
  k.solids.push({ x: -13.4, z: -13.6, w: 0.7, d: 0.9, top: 0.85, base: 0 });
  box('woodDark', -13.4, 0.42, -13.6, 0.7, 0.84, 0.9);
  /* 2. East radar station */
  solid('stone', 15, -15, 11, 9, 4.6);
  box('concreteDark', 15, 4.74, -15, 11.6, 0.28, 9.6);
  box('pineSnow', 15, 4.95, -15, 11.2, 0.16, 9.2);
  cyl('metalDark', 15, 8.4, -15, 0.16, 7.0, 8);
  box('metal', 15, 9.6, -15, 2.0, 0.1, 0.1);
  box('metal', 15, 10.6, -15, 1.4, 0.1, 0.1);
  k.pushGeo('metal', new THREE.CylinderGeometry(0.12, 1.45, 0.85, 18, 1, true), 15, 12.0, -14.3, 0, Math.PI / 2 + 0.4, 0);
  box('lamp', 15, 13.15, -15, 0.22, 0.22, 0.22);
  for (const wx of [11.6, 13.2, 16.8, 18.4]) {
    box('glass', wx, 3.2, -10.46, 1.2, 1.1, 0.08);
    box('metalDark', wx, 2.55, -10.4, 1.4, 0.1, 0.14);
  }
  box('metalDark', 15.6, 1.2, -10.44, 1.4, 2.4, 0.12);
  box('glass', 15.6, 1.95, -10.38, 0.75, 0.7, 0.06);
  addSign('RESEARCH', 15, 5.7, -10.1, 4.0, 0.9, 0, { bg: '#12202c', fg: '#cfeeff', border: '#6fc0ff' });
  /* 3. West cabin */
  solid('wood', -17, 5, 9, 9, 4.2);
  box('stone', -17, 0.5, 5, 9.4, 1.0, 9.4);
  snowRoof(-17, 5, 9, 9, 4.2);
  box('rock', -19.2, 6.2, 2.6, 0.9, 2.4, 0.9);
  box('pineSnow', -19.2, 7.48, 2.6, 1.1, 0.16, 1.1);
  for (const wz of [2.6, 5.4, 8.0]) {
    box('glass', -12.44, 2.9, wz, 0.08, 1.1, 1.05);
    box('woodDark', -12.38, 2.25, wz, 0.16, 0.1, 1.25);
  }
  box('woodDark', -12.42, 1.15, 6.7, 0.12, 2.3, 1.2);
  /* 4. South-east shed */
  solid('wood', 15, 14, 6, 6, 3.2);
  box('stone', 15, 0.45, 14, 6.4, 0.9, 6.4);
  snowRoof(15, 14, 6, 6, 3.2);
  box('woodDark', 15, 1.1, 10.94, 1.1, 2.2, 0.12);
  box('glass', 17.1, 2.2, 10.94, 0.9, 0.8, 0.08);
  /* 5. South-west watch platform */
  solid('wood', -16, 16, 3.2, 3.2, 2.9);
  box('woodDark', -16, 3.0, 16, 4.2, 0.22, 4.2);
  box('pineSnow', -16, 3.18, 16, 4.3, 0.12, 4.3);
  for (const [dx, dz] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) {
    box('woodDark', -16 + dx, 4.2, 16 + dz, 0.18, 2.4, 0.18);
  }
  boxR('snow', -16 - 1.35, 5.6, 16, 3.3, 0.22, 4.4, 0, 0, 0.62);
  boxR('snow', -16 + 1.35, 5.6, 16, 3.3, 0.22, 4.4, 0, 0, -0.62);
  box('lamp', -16, 5.3, 13.9, 0.3, 0.3, 0.14);

  /* Cover */
  rampart(-4, 7, 3.2);
  rampart(5, 2, 3.0);
  rampart(9, 12, 2.6, false);
  rampart(-6, -6, 2.8);
  rampart(2, 17, 2.4);
  k.barrier('concrete', 'metalDark', 3, 14, 0);
  k.barrier('concrete', 'metalDark', -8, 11, 0);
  k.barrier('concrete', 'metalDark', 10, 5, Math.PI / 2);
  k.barrier('concrete', 'metalDark', -3, -3, Math.PI / 2);
  k.barrier('concrete', 'metalDark', 5, -9, 0);
  k.crate('wood', 'woodDark', -4.5, -13.5, 1.2);
  box('pineSnow', -4.5, 1.28, -13.5, 1.26, 0.1, 1.26);
  k.crate('wood', 'woodDark', -3.3, -13.7, 1.0);
  k.crate('wood', 'woodDark', 10.5, -8.5, 1.2);
  k.crate('wood', 'woodDark', 11.7, -8.7, 1.0);
  k.crate('wood', 'woodDark', -12.4, 9.4, 1.1);
  k.crate('wood', 'woodDark', 12.2, 11.4, 1.0);
  k.crate('blue', 'metalDark', 19.5, -8.0, 1.2);
  k.crate('olive', 'metalDark', -19.5, -3.5, 1.0);
  k.barrel('red', 'metalDark', 20.6, -9.2);
  k.barrel('blue', 'metalDark', 21.5, -8.8);
  k.barrel('blue', 'metalDark', -13.0, 0.5);
  k.barrel('red', 'metalDark', 14.2, 10.2);
  k.barrel('yellow', 'metalDark', -1.5, -10.5);
  k.container('blue', 'metalDark', 19.5, 9.0, 6.0, 2.5);
  k.container('olive', 'metalDark', -8.5, 21.0, 4.5, 2.5);
  k.tireStack(8.0, 7.0);
  k.tireStack(11.2, 8.4);

  pine(-22, -14, 7.0);
  pine(-22, -2, 6.2);
  pine(-21, 21, 6.8);
  pine(22, -22, 7.0);
  pine(22, -3, 6.0);
  pine(21, 21, 6.4);
  pine(7, 22, 6.0);
  pine(-12.5, 23.5, 5.6);
  pine(4.5, -22, 6.2);
  pine(-22.5, 12.5, 5.8);

  k.lampPost(-4, 12.5, 'lamp', true, { color: 0xffb066, intensity: 11, distance: 15 });
  k.lampPost(4, 9.5, 'lamp', true, { color: 0xffc080, intensity: 11, distance: 15 });
  k.lampPost(-10, -6, 'lamp', false);
  k.lampPost(10, -5, 'lamp', true, { color: 0xffb066, intensity: 10, distance: 14 });
  k.lampPost(3.4, 20.2, 'lamp', false);

  /* Detail pass: warm window light, icicles, snow mounds, rocks and ice patches */
  for (const [wx, wz, ww, wd] of [[-13.6, -15.05, 1.7, 0.95], [-11.2, -15.05, 1.7, 0.95], [-6.8, -15.05, 1.7, 0.95], [-4.4, -15.05, 1.7, 0.95], [-9, -14.95, 2.4, 1.15]]) {
    k.disc('glowWarm', wx, 0.03, wz, ww, 12);
  }
  k.disc('glowWarm', 15.6, 0.03, -9.9, 2.0, 12);
  k.disc('glowWarm', -11.9, 0.03, 6.7, 1.4, 12);
  k.disc('glowWarm', 15.6, 0.03, 10.4, 1.6, 12);
  for (let i = 0; i < 9; i++) {
    const ix = -14.4 + i * 1.35;
    k.pushGeo('ice', new THREE.ConeGeometry(0.07, 0.42 + (i % 3) * 0.14, 5), ix, 4.94, -15.94, 0, Math.PI, 0);
  }
  for (let i = 0; i < 8; i++) {
    k.pushGeo('ice', new THREE.ConeGeometry(0.065, 0.36 + (i % 2) * 0.16, 5), 10.3 + i * 1.35, 4.68, -10.48, 0, Math.PI, 0);
  }
  for (const [mx, mz, mr, mh] of [[-23.4, -18.5, 2.6, 0.6], [-23.6, 11.5, 2.0, 0.48], [23.4, 4.5, 2.8, 0.66], [23.2, 19.5, 2.0, 0.5], [-13.5, 23.8, 2.6, 0.58], [2.0, 23.8, 2.2, 0.5], [12.0, 23.8, 1.8, 0.44], [10.5, -23.8, 2.6, 0.6], [20.5, -23.6, 2.2, 0.5], [-4.0, -23.8, 2.2, 0.52]]) {
    cone('snowShade', mx, mh * 0.5, mz, mr, mh, 9);
    cone('snow', mx, mh * 0.62, mz, mr * 0.62, mh * 0.5, 9);
  }
  for (const [sx, sz, ss] of [[10.5, -8.5, 1.2], [11.7, -8.7, 1.0], [12.2, 11.4, 1.0], [-12.4, 9.4, 1.1], [19.5, -8.0, 1.2], [-19.5, -3.5, 1.0]]) {
    box('snow', sx, ss + 0.06, sz, ss * 0.94, 0.1, ss * 0.94);
  }
  box('snow', 3, 1.0, 14, 2.24, 0.08, 0.52);
  box('snow', -8, 1.0, 11, 2.24, 0.08, 0.52);
  box('snow', -3, 1.0, -3, 0.52, 0.08, 2.24);
  for (const [rx, rz, rw, rh, rd] of [[-23.2, -8, 1.8, 1.1, 1.5], [23.4, -14.6, 1.5, 0.9, 1.3], [-23.3, 15.6, 1.4, 0.8, 1.2], [23.3, 12.2, 1.6, 1.0, 1.3]]) {
    box('rock', rx, rh / 2, rz, rw, rh, rd, 0.3);
    box('snow', rx, rh + 0.07, rz, rw * 0.92, 0.16, rd * 0.92, 0.3);
  }
  for (const [ix, iz, ir] of [[1.7, 15.8, 1.5], [-1.8, 10.2, 1.2], [2.4, 3.6, 1.6], [-2.2, 19.4, 1.1]]) k.disc('ice', ix, 0.028, iz, ir, 14);
  for (const [fx, fz] of [[-3.2, 23.5], [2.4, 23.4], [-12.6, 14.2], [12.8, 15.0]]) {
    k.sphere('pineSnow', fx, 0.22, fz, 0.42, 8);
    k.sphere('pineSnow', fx + 0.5, 0.16, fz + 0.3, 0.3, 8);
  }

  /* Skyline: snowy mountains and pines outside the walls */
  const peaks = [
    [-50, -20, 30, 42], [-34, -58, 34, 50], [4, -66, 40, 58], [40, -54, 32, 46],
    [58, -14, 30, 40], [56, 26, 28, 36], [26, 58, 32, 42], [-18, 62, 34, 46], [-48, 38, 30, 38],
  ];
  for (const [x, z, r, h] of peaks) {
    cone('sky', x, h / 2 - 1, z, r, h, 6, true);
    cone('snowShade', x, h * 0.78 - 1, z, r * 0.42, h * 0.44, 6, true);
  }
  const farPines = [[-36, 8, 12], [-38, -10, 14], [-34, 48, 13], [36, 46, 12], [38, -18, 13], [20, 44, 11], [-14, 44, 12], [44, 12, 12], [0, -42, 12]];
  for (const [x, z, h] of farPines) {
    cone('skyDark', x, h * 0.55, z, h * 0.24, h * 0.9, 7, true);
    cone('snowShade', x, h * 0.78, z, h * 0.13, h * 0.3, 7, true);
  }
  cyl('skyDark', -30, 22, -44, 0.34, 44, 6, 0, 0, true);
  box('skyDark', -30, 30, -44, 5, 0.3, 0.3, 0, true);
  box('lamp', -30, 44.3, -44, 0.8, 0.8, 0.8, 0, true);

  const enemySpawns = [
    { x: 0, z: 3, patrol: [[0, 3], [-4, 3], [3, 5]] },
    { x: -7, z: 3, patrol: [[-7, 3], [-8, -2], [-3, 0]] },
    { x: 7, z: 4, patrol: [[7, 4], [9, 0], [4, 0]] },
    { x: -4, z: -9, patrol: [[-4, -9], [-8, -9], [-4, -12]] },
    { x: 6, z: -5, patrol: [[6, -5], [2, -5], [6, -10]] },
    { x: 0, z: -13, patrol: [[0, -13], [-3, -10], [3, -11]] },
    { x: 10, z: 9, patrol: [[10, 9], [7, 8], [12.5, 6.5]] },
    { x: -10, z: -9, patrol: [[-10, -9], [-13, -9], [-10, -12]] },
    { x: 8, z: -12, patrol: [[8, -12], [5, -13], [8.5, -11]] },
    { x: -12, z: 12, patrol: [[-12, 12], [-11, 8], [-8, 7]] },
  ];
  return k.finish({
    id: 'frost', name: 'Frost Ridge', spawn: { x: 0, z: 21.5 },
    enemySpawns, enemyCount: 6,
    fog: { color: 0xbdd0e2, density: 0.0062 },
    sunIntensity: 2.6, sunColor: 0xfff0dc, skyExposure: 1.0, sky: 'snow', ambient: 'snow', exposure: 1.04,
    hemi: { sky: 0xd6e4ff, ground: 0x93a7bc, intensity: 0.82 },
    fill: { color: 0x9fc0ff, intensity: 0.5 },
  });
}

/* ------------------------------------------------------------------ */
/* Map 4: Harbor Docks — night container port                          */
/* ------------------------------------------------------------------ */
function buildHarbor() {
  const k = makeKit({
    asphalt: new THREE.MeshStandardMaterial({ color: 0x333a44, roughness: 0.92 }),
    dock: new THREE.MeshStandardMaterial({ color: 0x4a525e, roughness: 0.9 }),
    water: new THREE.MeshStandardMaterial({ color: 0x142436, roughness: 0.15, metalness: 0.45 }),
    puddle: new THREE.MeshStandardMaterial({ color: 0x16273a, roughness: 0.06, metalness: 0.85 }),
    poolWarm: new THREE.MeshBasicMaterial({ color: 0xffa050, transparent: true, opacity: 0.15, depthWrite: false }),
    poolCool: new THREE.MeshBasicMaterial({ color: 0x6fd8ff, transparent: true, opacity: 0.13, depthWrite: false }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x8d949c, roughness: 0.9 }),
    concreteDark: new THREE.MeshStandardMaterial({ color: 0x565c66, roughness: 0.9 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x7c8794, roughness: 0.4, metalness: 0.8 }),
    metalDark: new THREE.MeshStandardMaterial({ color: 0x2b323c, roughness: 0.42, metalness: 0.82 }),
    redC: new THREE.MeshStandardMaterial({ color: 0xa8402f, roughness: 0.62, metalness: 0.3 }),
    tealC: new THREE.MeshStandardMaterial({ color: 0x2c8a86, roughness: 0.62, metalness: 0.3 }),
    oliveC: new THREE.MeshStandardMaterial({ color: 0x5f6b3f, roughness: 0.65, metalness: 0.3 }),
    blueC: new THREE.MeshStandardMaterial({ color: 0x2f5f9e, roughness: 0.62, metalness: 0.3 }),
    yellowC: new THREE.MeshStandardMaterial({ color: 0xd39a35, roughness: 0.55, metalness: 0.3 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.85 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x3c2918, roughness: 0.88 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x16202c, roughness: 0.22, metalness: 0.2, emissive: 0xffc478, emissiveIntensity: 1.5 }),
    glowCyan: new THREE.MeshStandardMaterial({ color: 0x1c3a44, roughness: 0.3, emissive: 0x4fdcff, emissiveIntensity: 2.0 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff2d0, roughness: 0.4, emissive: 0xffe0a8, emissiveIntensity: 2.8 }),
    lampOrange: new THREE.MeshStandardMaterial({ color: 0xffb070, roughness: 0.4, emissive: 0xff8a2a, emissiveIntensity: 2.4 }),
    lampRed: new THREE.MeshStandardMaterial({ color: 0xb03020, roughness: 0.4, emissive: 0xff3a20, emissiveIntensity: 2.4 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.92 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0xd8c7a4, roughness: 0.9 }),
    sky: new THREE.MeshStandardMaterial({ color: 0x2c3f5c, roughness: 1.0 }),
    skyDark: new THREE.MeshStandardMaterial({ color: 0x1a2638, roughness: 1.0 }),
  });
  const { box, boxR, cyl, cone, plane, solid, addSign } = k;

  /* Ground + water */
  plane('water', 0, -0.4, 0, 240, 240);
  plane('asphalt', 0, 0, 0, 64, 64);
  plane('dock', 0, 0.014, -21.5, 51, 8);
  plane('dock', 0, 0.014, 20.5, 51, 9);
  for (let i = 0; i < 7; i++) plane('yellowC', 0, 0.024, -8 + i * 4, 0.22, 1.6);

  /* Perimeter quay walls */
  const wallH = 2.8;
  solid('concrete', 0, -26, 53, 0.8, wallH);
  solid('concrete', 26, 0, 0.8, 53, wallH);
  solid('concrete', -26, 0, 0.8, 53, wallH);
  solid('concrete', 0, 26, 53, 0.8, wallH);
  box('metalDark', 0, wallH + 0.15, -26, 53, 0.1, 0.3);
  box('metalDark', 26, wallH + 0.15, 0, 0.3, 0.1, 53);
  box('metalDark', -26, wallH + 0.15, 0, 0.3, 0.1, 53);
  box('metalDark', 0, wallH + 0.15, 26, 53, 0.1, 0.3);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    solid('concreteDark', sx * 25.3, sz * 25.3, 3.2, 3.2, 4.6);
    box('metalDark', sx * 25.3, 4.75, sz * 25.3, 3.6, 0.24, 3.6);
    box('lampOrange', sx * 25.3, 4.2, sz * 25.3 - sz * 1.66, 0.34, 0.34, 0.14);
  }
  for (const sx of [-1, 1]) {
    solid('concreteDark', sx * 4.6, 25.3, 1.8, 1.3, 6.0);
    box('lampOrange', sx * 4.6, 5.0, 24.62, 0.4, 0.4, 0.14);
  }
  box('metalDark', 0, 5.2, 25.2, 7.6, 0.34, 0.34);
  addSign('HARBOR DOCKS', 0, 6.05, 25.2, 6.0, 1.3, 0, { bg: '#0e1a26', fg: '#cfefff', border: '#4fbfe8' });

  /* 1. North warehouse */
  solid('concrete', -7, -19, 17, 9, 7.2);
  box('metalDark', -7, 7.4, -19, 17.7, 0.3, 9.7);
  box('metalDark', -7, 3.3, -14.46, 5.0, 4.2, 0.1);
  box('yellowC', -7, 5.55, -14.4, 5.6, 0.3, 0.16);
  for (const sx of [-1, 1]) box('yellowC', -7 + sx * 2.7, 3.3, -14.4, 0.3, 4.4, 0.16);
  for (let i = 0; i < 7; i++) box('metal', -9.5 + i * 0.85, 3.3, -14.4, 0.09, 4.1, 0.08);
  k.windowGrid('glass', 'z', -14.46, -13.2, 5, 2.4, [5.9], 1.3, 0.9);
  box('woodDark', -13.0, 1.2, -14.44, 1.2, 2.4, 0.12);
  addSign('WAREHOUSE 4', -7, 6.85, -14.1, 4.6, 0.95, 0, { bg: '#141c26', fg: '#ffe6bf', border: '#ffb257' });
  cyl('metal', -12, 8.1, -21, 0.7, 1.5, 12);
  cyl('metal', -3, 8.1, -21, 0.7, 1.5, 12);

  /* 2. East warehouse */
  solid('concreteDark', 19, -4, 8, 16, 6.2);
  box('metalDark', 19, 6.4, -4, 8.7, 0.28, 16.7);
  for (const dz of [-4.0, 0]) {
    box('metalDark', 14.96, 1.95, -4 + dz, 0.1, 3.8, 3.6);
    box('yellowC', 14.9, 3.95, -4 + dz, 0.16, 0.26, 4.1);
    for (let i = 0; i < 5; i++) box('metal', 14.9, 1.95, -5.5 + dz + i * 0.75, 0.08, 3.7, 0.08);
  }
  k.windowGrid('glass', 'x', 14.96, -10.4, 5, 2.6, [5.0], 1.3, 0.85);
  addSign('DOCK B', 14.6, 5.95, -8.5, 3.4, 0.8, -Math.PI / 2, { bg: '#141c26', fg: '#cfefff', border: '#4fbfe8' });
  box('metal', 19, 7.1, -9, 1.6, 0.8, 1.2);
  box('metal', 19, 7.1, 1, 1.6, 0.8, 1.2);

  /* 3. Control tower (south-east) */
  solid('concrete', 15, 15, 6.5, 6.5, 7.5);
  box('glass', 15, 8.7, 15, 6.6, 2.3, 6.6);
  for (const y of [8.0, 9.5]) {
    box('metalDark', 15, y, 18.34, 6.7, 0.16, 0.1);
    box('metalDark', 11.66, y, 15, 0.1, 0.16, 6.7);
    box('metalDark', 18.34, y, 15, 0.1, 0.16, 6.7);
  }
  for (const [dx, dz] of [[-3.2, -3.2], [3.2, -3.2], [-3.2, 3.2], [3.2, 3.2]]) {
    box('metalDark', 15 + dx, 8.7, 15 + dz, 0.22, 2.4, 0.22);
  }
  box('metalDark', 15, 10.0, 15, 7.4, 0.28, 7.4);
  cyl('metalDark', 15, 11.6, 15, 0.1, 3.0, 8);
  box('lampRed', 15, 13.2, 15, 0.28, 0.28, 0.28);
  box('glass', 15, 3.4, 18.3, 1.1, 1.1, 0.08);
  box('metal', 15, 1.2, 18.3, 1.4, 2.4, 0.12);
  addSign('PORT CONTROL', 15, 6.9, 18.34, 4.2, 0.85, 0, { bg: '#101a24', fg: '#ffe6bf', border: '#ffb257' });

  /* 4. West gantry crane */
  for (const dx of [-3.4, 3.4]) {
    for (const dz of [-3.4, 3.4]) {
      solid('yellowC', -17 + dx, -8 + dz, 0.55, 0.55, 10.0);
      solid('metalDark', -17 + dx, -8 + dz, 0.95, 0.95, 0.5);
    }
    box('yellowC', -17 + dx, 5.2, -8, 0.32, 0.32, 6.8);
    box('yellowC', -17 + dx, 9.4, -8, 0.4, 0.4, 6.8);
  }
  for (const dz of [-3.4, 3.4]) {
    box('yellowC', -17, 5.2, -8 + dz, 6.8, 0.32, 0.32);
    box('yellowC', -17, 9.4, -8 + dz, 6.8, 0.4, 0.4);
  }
  box('yellowC', -17, 10.55, -8, 10.0, 0.62, 0.9);
  box('metalDark', -16.0, 10.1, -8, 1.6, 0.5, 1.3);
  box('lampRed', -17.3, 10.95, -8, 0.26, 0.26, 0.26);
  box('lampRed', -12.1, 10.95, -8, 0.26, 0.26, 0.26);
  for (const dx of [-0.5, 0.5]) box('metalDark', -16.0 + dx, 7.4, -8, 0.05, 5.0, 0.05);
  box('metalDark', -16.0, 4.95, -8, 0.5, 0.3, 0.3);
  k.barrel('yellowC', 'metalDark', -16.0, -8, 0.5);
  k.container('oliveC', 'metalDark', -16.0, -8, 3.6, 2.0, 2.1, 2.85);

  /* 5. South-west office */
  solid('concrete', -17, 16, 8, 6, 3.6);
  box('metalDark', -17, 3.74, 16, 8.6, 0.26, 6.6);
  box('metal', -17, 1.2, 12.94, 1.3, 2.4, 0.12);
  k.windowGrid('glass', 'z', 12.94, -19.8, 3, 2.6, [2.4], 1.2, 1.0);
  addSign('CUSTOMS', -17, 4.95, 13.2, 3.0, 0.75, 0, { bg: '#141c26', fg: '#ffe6bf', border: '#ffb257' });

  /* Container cover (including one double stack) */
  k.container('tealC', 'metalDark', -10, 3, 6.1, 2.5);
  k.container('redC', 'metalDark', -10, 3, 6.1, 2.5, 2.6, 2.6);
  k.container('blueC', 'metalDark', 8, 9, 2.5, 6.1);
  k.container('oliveC', 'metalDark', -10, -6, 6.1, 2.5);
  k.container('blueC', 'metalDark', 12, 4, 2.5, 5.5);
  k.container('yellowC', 'metalDark', 2, -8, 5.0, 2.5);
  k.container('redC', 'metalDark', -20, 1, 2.5, 6.0);

  /* Cover props */
  k.barrier('concrete', 'yellowC', -3, 11, 0);
  k.barrier('concrete', 'yellowC', 7, 14, 0);
  k.barrier('concrete', 'yellowC', -7, -11, 0);
  k.barrier('concrete', 'yellowC', 4, 2, Math.PI / 2);
  k.barrier('concrete', 'yellowC', 11, 14, Math.PI / 2);
  k.crate('wood', 'woodDark', -4.2, 7.6, 1.2);
  k.crate('wood', 'woodDark', -3.0, 7.8, 1.0);
  k.crate('tealC', 'metalDark', 10.5, -10.5, 1.1, 0, 0.3);
  k.crate('yellowC', 'metalDark', 11.6, -10.3, 1.0, 0, 0.2);
  k.crate('wood', 'woodDark', 16.2, 9.6, 1.2);
  k.crate('wood', 'woodDark', -12.5, 3.5, 1.1);
  k.crate('blueC', 'metalDark', 0.5, 16.5, 1.0);
  k.crate('oliveC', 'metalDark', 13.2, 19.6, 1.1);
  k.barrel('redC', 'metalDark', 1.8, -5.6);
  k.barrel('tealC', 'metalDark', 2.9, -5.4);
  k.barrel('blueC', 'metalDark', -8.6, 5.8);
  k.barrel('yellowC', 'metalDark', 12.4, -2.5);
  k.barrel('redC', 'metalDark', 18.5, 11.2);
  k.barrel('tealC', 'metalDark', -12.6, 12.4);
  k.tireStack(12.2, 13.2);
  k.tireStack(-6, -6.5);
  k.tireStack(17.5, 5.8);

  /* Bollards along the quay */
  for (let i = -5; i <= 5; i++) {
    cyl('metalDark', i * 4.2, 0.5, -17.2, 0.16, 1.0, 10);
    cyl('yellowC', i * 4.2, 0.86, -17.2, 0.17, 0.16, 10);
  }

  k.lampPost(-2, -9, 'lampOrange', true, { color: 0xffa860, intensity: 12, distance: 16 });
  k.lampPost(4, 9.5, 'lamp', true, { color: 0xbfe0ff, intensity: 11, distance: 15 });
  k.lampPost(-10, 9.5, 'lampOrange', true, { color: 0xffa860, intensity: 10, distance: 14 });
  k.lampPost(12.5, 17.0, 'lamp', false);
  k.lampPost(-6, -13.5, 'lamp', false);

  /* Detail pass: wet ground, puddles, light pools, bay markings and extra skyline */
  for (const [px, pz, pr, key] of [[-2, -9, 3.2, 'poolWarm'], [4, 9.5, 3.0, 'poolCool'], [-10, 9.5, 2.8, 'poolWarm'], [-6, -13.5, 2.4, 'poolWarm'], [12.5, 17, 2.4, 'poolCool'], [-7, -12.6, 2.8, 'poolWarm'], [13.9, -8, 2.2, 'poolWarm'], [13.9, -4, 2.2, 'poolWarm'], [15, 19.4, 2.4, 'poolCool']]) {
    k.disc(key, px, 0.03, pz, pr, 18);
  }
  for (const [qx, qz, qr, q2x, q2z, q2r] of [[-3.4, 5.6, 1.9, -2.2, 6.2, 1.1], [6.8, 1.4, 1.4, 7.5, 2.1, 0.8], [-8.8, 12.6, 1.6, -8.0, 13.4, 0.9], [10.8, 10.4, 2.1, 11.9, 11.0, 1.1], [1.8, -3.6, 1.5, 2.6, -4.0, 0.8], [-4.6, -8.8, 1.8, -5.6, -9.2, 1.0], [8.2, -12.2, 1.6, 9.1, -11.7, 0.9], [14.4, 11.2, 1.3, 15.1, 11.7, 0.7], [-12.4, 6.4, 1.5, -11.6, 6.9, 0.8], [4.2, 19.2, 1.8, 5.2, 19.7, 1.0], [16.2, -13.6, 1.7, 17.2, -13.1, 0.9], [-18.6, 9.4, 1.4, -17.8, 9.9, 0.8], [-3.6, 16.2, 1.5, -2.8, 16.8, 0.8], [19.0, 17.2, 1.4, 19.8, 16.6, 0.7]]) {
    k.disc('puddle', qx, 0.027, qz, qr, 16);
    k.disc('puddle', q2x, 0.027, q2z, q2r, 14);
  }
  plane('yellowC', -7, 0.03, -13.1, 5.8, 0.18);
  for (let i = 0; i < 4; i++) plane('yellowC', 3.8 + i * 1.5, 0.03, -13.5, 0.14, 2.2);
  plane('yellowC', 13.0, 0.03, 8.0, 0.16, 6.0);
  plane('yellowC', -12.0, 0.03, 6.0, 0.16, 5.0);
  for (let i = 0; i < 5; i++) plane('yellowC', -4 + i * 2, 0.03, 17.2, 1.0, 0.14);
  for (const sx of [-1, 1]) {
    box('metalDark', sx * 17.5, 1.6, -17.6, 0.08, 3.6, 0.08);
    box('metalDark', sx * 21.0, 1.6, -17.6, 0.08, 3.6, 0.08);
    box('metalDark', sx * 19.25, 3.3, -17.6, 3.7, 0.1, 0.1);
    box('lamp', sx * 19.25, 3.5, -17.6, 0.3, 0.2, 0.3);
  }
  box('sky', 42, 5.5, -36, 26, 8, 7, 0, true);
  box('skyDark', 42, 10.2, -36, 12, 6, 6, 0, true);
  for (let i = 0; i < 5; i++) box('glass', 33 + i * 4.2, 5.8, -32.45, 1.6, 0.7, 0.1, 0, true);
  box('lampRed', 42, 13.6, -36, 0.7, 0.7, 0.7, 0, true);
  for (let i = 0; i < 9; i++) {
    const lx = -36 + i * 9;
    box('lampOrange', lx, 2.2, 42, 0.7, 0.7, 0.7, 0, true);
  }

  /* Skyline: cargo ship, far cranes, sheds and water lights */
  box('skyDark', 0, 2.6, -44, 46, 6.0, 10, 0, true);
  box('skyDark', 0, 5.8, -44, 47, 0.6, 11, 0, true);
  box('sky', 9, 9.5, -44, 10, 8, 8, 0, true);
  box('glowCyan', 14.05, 10.6, -44, 0.1, 0.9, 6.2, 0, true);
  box('glowCyan', 9, 10.6, -39.95, 8.2, 0.9, 0.1, 0, true);
  cyl('skyDark', 9, 16, -44, 0.5, 6, 8, 0, 0, true);
  box('lampRed', 9, 19.2, -44, 0.7, 0.7, 0.7, 0, true);
  for (const [cx, cz] of [[-30, -45], [30, -46]]) {
    box('sky', cx - 3, 13, cz, 1, 26, 1, 0, true);
    box('sky', cx + 3, 13, cz, 1, 26, 1, 0, true);
    box('sky', cx, 26, cz, 10, 2, 2, 0, true);
    box('sky', cx - 6, 22.5, cz, 10, 0.9, 1.1, 0, true);
    box('lampRed', cx, 27.5, cz, 1.1, 1.1, 1.1, 0, true);
  }
  const skyBoxes = [[-44, -30, 14, 16, 12], [46, -26, 12, 20, 14], [44, 12, 14, 14, 12], [-46, 16, 12, 12, 12], [-30, 46, 16, 10, 10], [18, 48, 18, 12, 10], [48, 40, 10, 18, 10]];
  for (const [x, z, w, h, d] of skyBoxes) {
    box('skyDark', x, h / 2, z, w, h, d, 0, true);
    box('sky', x, h + 0.3, z, w + 0.6, 0.6, d + 0.6, 0, true);
  }
  for (let i = 0; i < 8; i++) box('lamp', -28 + i * 8, 3.2, -40, 0.5, 0.5, 0.3, 0, true);

  const enemySpawns = [
    { x: 0, z: 0, patrol: [[0, 0], [-4, 0], [4, -3]] },
    { x: -6, z: 1, patrol: [[-6, 1], [-6, 6], [-2, 4]] },
    { x: 6, z: -3, patrol: [[6, -3], [9, -2], [6, 3]] },
    { x: -6, z: -3, patrol: [[-6, -3], [-5, -10], [-2, -4]] },
    { x: 4, z: 5, patrol: [[4, 5], [3, 10], [6, 4]] },
    { x: 12, z: -8, patrol: [[12, -8], [13.6, -2.2], [10, -5]] },
    { x: 0, z: -12, patrol: [[0, -12], [-3, -12], [2, -11]] },
    { x: -11, z: 10, patrol: [[-11, 10], [-8, 12], [-12, 7]] },
    { x: 10, z: 13, patrol: [[10, 13], [8, 15], [5, 13]] },
    { x: 6, z: -17, patrol: [[6, -17], [8, -16], [4, -18]] },
  ];
  return k.finish({
    id: 'harbor', name: 'Harbor Docks', spawn: { x: 0, z: 21.5 },
    enemySpawns, enemyCount: 6,
    fog: { color: 0x1c2e44, density: 0.0082 },
    sunIntensity: 1.15, sunColor: 0xa9c4ff, skyExposure: 1.05, sky: 'harbor', ambient: 'rain', exposure: 1.2,
    hemi: { sky: 0x6f8fc0, ground: 0x1c2430, intensity: 0.6 },
    fill: { color: 0x4f7fff, intensity: 0.35 },
  });
}

/* ------------------------------------------------------------------ */
/* Map 5: Neon District — rain-slick city block at night               */
/* ------------------------------------------------------------------ */
function buildNeon() {
  const k = makeKit({
    asphalt: new THREE.MeshStandardMaterial({ color: 0x1b1e26, roughness: 0.78, metalness: 0.15 }),
    walk: new THREE.MeshStandardMaterial({ color: 0x363b47, roughness: 0.9 }),
    line: new THREE.MeshStandardMaterial({ color: 0xd9b04a, roughness: 0.8 }),
    bldgA: new THREE.MeshStandardMaterial({ color: 0x272c39, roughness: 0.85 }),
    bldgB: new THREE.MeshStandardMaterial({ color: 0x313748, roughness: 0.85 }),
    brick: new THREE.MeshStandardMaterial({ color: 0x4a3340, roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x1a1d26, roughness: 0.8 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x6f7a8a, roughness: 0.4, metalness: 0.75 }),
    metalDark: new THREE.MeshStandardMaterial({ color: 0x232833, roughness: 0.42, metalness: 0.8 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x5c4630, roughness: 0.85 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x33261a, roughness: 0.88 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x121826, roughness: 0.2, metalness: 0.2, emissive: 0xffbf6a, emissiveIntensity: 1.5 }),
    glassCool: new THREE.MeshStandardMaterial({ color: 0x0f1a26, roughness: 0.2, metalness: 0.2, emissive: 0x4fd8ff, emissiveIntensity: 1.4 }),
    neonPink: new THREE.MeshStandardMaterial({ color: 0x3a1030, roughness: 0.4, emissive: 0xff3fa4, emissiveIntensity: 3.2 }),
    neonCyan: new THREE.MeshStandardMaterial({ color: 0x10343a, roughness: 0.4, emissive: 0x2ff0ff, emissiveIntensity: 3.0 }),
    neonYellow: new THREE.MeshStandardMaterial({ color: 0x3a3010, roughness: 0.4, emissive: 0xffd23f, emissiveIntensity: 2.8 }),
    neonPurple: new THREE.MeshStandardMaterial({ color: 0x2a1640, roughness: 0.4, emissive: 0xb060ff, emissiveIntensity: 3.0 }),
    red: new THREE.MeshStandardMaterial({ color: 0x8a2f2a, roughness: 0.45, metalness: 0.5 }),
    teal: new THREE.MeshStandardMaterial({ color: 0x2a6a70, roughness: 0.5, metalness: 0.45 }),
    olive: new THREE.MeshStandardMaterial({ color: 0x4f5540, roughness: 0.5, metalness: 0.45 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xd39a35, roughness: 0.45, metalness: 0.5 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x2f4f9e, roughness: 0.45, metalness: 0.5 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.92 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff0d0, roughness: 0.4, emissive: 0xffe2b0, emissiveIntensity: 2.6 }),
    bylight: new THREE.MeshStandardMaterial({ color: 0xbfd8ff, roughness: 0.4, emissive: 0xcfe6ff, emissiveIntensity: 2.4 }),
    puddle: new THREE.MeshStandardMaterial({ color: 0x121826, roughness: 0.05, metalness: 0.85 }),
    poolPink: new THREE.MeshBasicMaterial({ color: 0xff3fa4, transparent: true, opacity: 0.17, depthWrite: false }),
    poolCyan: new THREE.MeshBasicMaterial({ color: 0x2ff0ff, transparent: true, opacity: 0.15, depthWrite: false }),
    poolYellow: new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.13, depthWrite: false }),
    poolViolet: new THREE.MeshBasicMaterial({ color: 0xb060ff, transparent: true, opacity: 0.15, depthWrite: false }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x2f5a3a, roughness: 0.9 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.92 }),
    sky: new THREE.MeshStandardMaterial({ color: 0x1a1a30, roughness: 1.0 }),
    skyDark: new THREE.MeshStandardMaterial({ color: 0x0f1020, roughness: 1.0 }),
  });
  const { box, cyl, plane, solid, addSign } = k;

  /* Ground */
  plane('asphalt', 0, 0, 0, 64, 64);
  plane('walk', 0, 0.012, 13.5, 50, 3);
  plane('walk', 0, 0.012, -11.5, 50, 3);
  plane('walk', -11.2, 0.012, 1, 3, 22);
  plane('walk', 11.2, 0.012, 1, 3, 22);
  for (let i = 0; i < 9; i++) plane('line', 0, 0.024, -8 + i * 3.4, 0.2, 1.5);
  for (let i = 0; i < 4; i++) plane('line', 0, 0.026, 15.2, 3.0, 0.28, 0);

  /* Outer city block walls: buildings all around the plaza */
  solid('bldgA', -17.3, -23, 16.4, 6.5, 12);
  solid('bldgB', 0, -23, 18, 6.5, 15);
  solid('bldgA', 17.3, -23, 16.4, 6.5, 10);
  solid('bldgB', -22.7, -4.8, 6.0, 22, 11);
  solid('bldgB', -22.7, -17.8, 6.0, 4.0, 9);
  solid('bldgA', -22.7, 15.8, 6.0, 19.2, 9);
  solid('bldgA', 22.7, -4.8, 6.0, 22, 13);
  solid('bldgB', 22.7, -17.8, 6.0, 4.0, 11);
  solid('bldgB', 22.7, 15.8, 6.0, 19.2, 8);
  solid('bldgB', -15.5, 23.2, 20, 5.6, 9);
  solid('bldgA', 15.5, 23.2, 19, 5.6, 11);
  solid('brick', -5.0, 24.4, 1.0, 3.2, 8.4);
  solid('brick', 5.5, 24.4, 1.0, 3.2, 8.4);
  solid('skyDark', 0.25, 26.3, 10.4, 0.8, 9);
  box('bldgA', 0.25, 7.4, 24.4, 11.4, 1.1, 0.9);
  box('neonPink', 0.25, 6.8, 23.94, 11.4, 0.12, 0.12);
  addSign('NEON DISTRICT', 0.25, 7.4, 23.9, 7.4, 1.0, Math.PI, { bg: '#160b1c', fg: '#ff9ad6', border: '#ff3fa4', font: '800 62px Inter, Arial, sans-serif' });

  /* Window rows and roof lines on the outer block */
  k.windowGrid('glass', 'z', -19.72, -23.5, 6, 2.3, [3.4, 6.2, 9.0], 1.2, 1.3);
  k.windowGrid('glassCool', 'z', -19.72, -7.0, 6, 2.3, [3.4, 6.4, 9.4, 12.4], 1.2, 1.3);
  k.windowGrid('glass', 'z', -19.72, 10.2, 6, 2.4, [3.2, 6.4], 1.2, 1.3);
  k.windowGrid('glassCool', 'x', -19.67, -13.8, 7, 2.5, [3.4, 6.4, 9.2], 1.2, 1.3);
  k.windowGrid('glass', 'x', -19.67, 8.6, 7, 2.4, [3.4, 6.2], 1.2, 1.3);
  k.windowGrid('glass', 'x', 19.67, -13.8, 7, 2.5, [3.4, 6.4, 9.4, 12.0], 1.2, 1.3);
  k.windowGrid('glassCool', 'x', 19.67, 8.6, 7, 2.4, [3.4, 6.2], 1.2, 1.3);
  k.windowGrid('glass', 'z', 20.37, -23.5, 7, 2.4, [3.2, 6.2], 1.3, 1.3);
  k.windowGrid('glassCool', 'z', 20.37, 8.0, 7, 2.4, [3.2, 6.2, 9.0], 1.3, 1.3);
  box('neonCyan', 0, 15.2, -19.7, 18.2, 0.16, 0.16);
  box('neonPink', -17.3, 12.2, -19.7, 16.6, 0.16, 0.16);
  box('neonYellow', 17.3, 10.2, -19.7, 16.6, 0.16, 0.16);
  box('neonPink', -19.67, 11.2, -4.8, 0.16, 0.16, 22.2);
  box('neonCyan', 19.67, 13.2, -4.8, 0.16, 0.16, 22.2);
  box('neonPurple', -19.67, 9.2, 15.8, 0.16, 0.16, 19.4);
  box('neonCyan', 19.67, 8.2, 15.8, 0.16, 0.16, 19.4);
  box('neonPink', 15.5, 11.2, 20.37, 19.2, 0.16, 0.16);
  box('neonYellow', -15.5, 9.2, 20.37, 20.2, 0.16, 0.16);

  /* Interior buildings */
  // B1: Hotel block (west)
  solid('brick', -15, -8, 8, 13, 9);
  box('roof', -15, 9.12, -8, 8.6, 0.24, 13.6);
  k.windowGrid('glass', 'x', -10.96, -12.6, 5, 2.2, [2.6, 5.4], 1.1, 1.3);
  k.windowGrid('glassCool', 'z', -1.46, -17.4, 4, 1.8, [2.6, 5.4], 1.1, 1.3);
  box('woodDark', -10.94, 1.15, -8, 0.12, 2.3, 1.4);
  box('glass', -10.9, 1.7, -8, 0.06, 1.0, 0.9);
  box('neonYellow', -10.94, 9.02, -8, 0.14, 0.14, 13.2);
  box('neonYellow', -10.94, 4.5, -1.46, 0.14, 9.0, 0.14);
  box('neonYellow', -10.94, 4.5, -14.54, 0.14, 9.0, 0.14);
  addSign('HOTEL', -10.88, 7.2, -8, 4.2, 1.05, Math.PI / 2, { bg: '#1a1408', fg: '#ffe27a', border: '#ffd23f', font: '800 78px Inter, Arial, sans-serif' });

  // B2: Arcade tower (east)
  solid('bldgB', 16, -9, 9, 12, 11);
  box('roof', 16, 11.14, -9, 9.6, 0.26, 12.6);
  k.windowGrid('glassCool', 'x', 11.47, -13.6, 5, 2.3, [2.8, 5.6, 8.4], 1.2, 1.4);
  k.windowGrid('glass', 'z', -2.96, 12.4, 4, 2.2, [2.8, 5.6, 8.4], 1.2, 1.4);
  box('woodDark', 11.46, 1.2, -9, 0.12, 2.4, 1.5);
  box('glassCool', 11.4, 1.8, -9, 0.06, 1.1, 1.0);
  box('neonCyan', 11.44, 11.04, -9, 0.14, 0.14, 12.2);
  box('neonCyan', 16, 11.04, -2.96, 9.2, 0.14, 0.14);
  box('neonCyan', 11.44, 5.5, -14.96, 0.14, 11.0, 0.14);
  box('neonCyan', 11.44, 5.5, -3.04, 0.14, 11.0, 0.14);
  addSign('ARCADE', 11.38, 8.7, -9, 4.6, 1.15, -Math.PI / 2, { bg: '#08171c', fg: '#8ff6ff', border: '#2ff0ff', font: '800 78px Inter, Arial, sans-serif' });

  // B3: Noodles shop (north-centre)
  solid('brick', 0, -15.5, 12, 7, 8);
  box('roof', 0, 8.14, -15.5, 12.6, 0.24, 7.6);
  k.windowGrid('glass', 'z', -11.96, -4.6, 4, 3.05, [2.6, 5.2], 1.5, 1.1);
  box('woodDark', 0, 1.2, -11.94, 1.6, 2.4, 0.12);
  box('glass', 0, 1.8, -11.88, 1.0, 1.1, 0.06);
  box('neonPink', 0, 8.04, -11.94, 12.2, 0.14, 0.14);
  box('neonPink', -5.94, 4.0, -11.94, 0.14, 8.0, 0.14);
  box('neonPink', 5.94, 4.0, -11.94, 0.14, 8.0, 0.14);
  addSign('NOODLES', 0, 6.6, -11.88, 5.2, 1.15, 0, { bg: '#1c0a16', fg: '#ff8ad0', border: '#ff3fa4', font: '800 76px Inter, Arial, sans-serif' });

  // B4: 24H kiosk (south-east)
  solid('bldgA', 14, 13, 6, 6, 4.2);
  box('roof', 14, 4.32, 13, 6.6, 0.22, 6.6);
  box('glass', 14, 2.6, 16.02, 4.4, 1.3, 0.08);
  box('woodDark', 12.6, 1.2, 15.96, 1.2, 2.4, 0.12);
  box('neonYellow', 14, 4.24, 10, 6.2, 0.14, 0.14);
  box('neonYellow', 14, 4.24, 16, 6.2, 0.14, 0.14);
  box('neonYellow', 11, 4.24, 13, 0.14, 0.14, 6.2);
  box('neonYellow', 17, 4.24, 13, 0.14, 0.14, 6.2);
  addSign('24H', 14, 5.15, 16.2, 2.6, 0.95, 0, { bg: '#06181c', fg: '#8ff6ff', border: '#2ff0ff', font: '800 80px Inter, Arial, sans-serif' });

  // B5: Garage (south-west)
  solid('brick', -15, 13, 9, 7, 5.5);
  box('roof', -15, 5.62, 13, 9.6, 0.24, 7.6);
  box('metalDark', -10.96, 1.65, 13, 0.1, 3.3, 4.0);
  for (let i = 0; i < 6; i++) box('metal', -10.9, 1.65, 11.3 + i * 0.68, 0.07, 3.2, 0.07);
  k.windowGrid('glassCool', 'z', 9.46, -18.0, 3, 2.6, [3.4], 1.3, 1.0);
  box('neonPurple', -15, 5.52, 9.44, 9.2, 0.14, 0.14);
  box('neonPurple', -10.42, 3.0, 13, 0.14, 5.4, 0.14);
  addSign('GARAGE', -10.4, 4.1, 15.2, 3.2, 0.85, Math.PI / 2, { bg: '#140a20', fg: '#d7a8ff', border: '#b060ff', font: '800 72px Inter, Arial, sans-serif' });

  /* Parked cars as cover */
  function car(x, z, ry, key) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const pt = (dx, dz) => [x + dx * c + dz * s, z - dx * s + dz * c];
    box(key, x, 0.64, z, 1.9, 0.62, 4.1, ry);
    box('glassCool', x, 1.12, z, 1.72, 0.5, 2.0, ry);
    box(key, x, 1.4, z, 1.76, 0.08, 2.1, ry);
    box('metalDark', x, 0.34, z, 1.94, 0.18, 4.16, ry);
    for (const [dx, dz] of [[-0.92, 1.25], [0.92, 1.25], [-0.92, -1.3], [0.92, -1.3]]) {
      const [wx, wz] = pt(dx, dz);
      box('tire', wx, 0.34, wz, 0.26, 0.62, 0.72, ry);
    }
    for (const dx of [-0.62, 0.62]) {
      const [hx, hz] = pt(dx, 2.06);
      box('lamp', hx, 0.72, hz, 0.34, 0.16, 0.06, ry);
      const [tx, tz] = pt(dx, -2.06);
      box('neonPink', tx, 0.74, tz, 0.36, 0.14, 0.06, ry);
    }
    const alongX = Math.abs(Math.sin(ry)) > 0.5;
    k.solids.push({ x, z, w: alongX ? 4.1 : 1.94, d: alongX ? 1.94 : 4.1, top: 1.45, base: 0 });
  }
  car(4, 6, 0, 'yellow');
  car(-6, 10.2, Math.PI / 2, 'blue');
  car(5.5, -5, 0, 'red');
  car(-3, -7.5, 0, 'teal');
  car(9, 17.8, 0, 'olive');

  /* Street props */
  k.barrier('metal', 'neonYellow', -10, 4, Math.PI / 2);
  k.barrier('metal', 'neonYellow', 9.5, 0.2, 0);
  k.barrier('metal', 'neonYellow', -10, 17.5, 0);
  k.barrier('metal', 'neonYellow', 8, 13.5, 0);
  k.container('teal', 'metalDark', -8.2, -8, 4.0, 2.0, 2.2);
  k.crate('wood', 'woodDark', 2, 15.5, 1.1);
  k.crate('wood', 'woodDark', 3.2, 15.7, 0.9);
  k.crate('wood', 'woodDark', -4, 3.5, 1.0);
  k.crate('wood', 'woodDark', 6, -9.5, 1.1);
  k.crate('wood', 'woodDark', 7.2, -9.7, 0.9);
  k.crate('blue', 'metalDark', -9.2, -4, 1.0);
  k.crate('wood', 'woodDark', -12, 10.6, 1.0);
  k.crate('red', 'metalDark', 18.2, 6.5, 1.1);
  k.barrel('red', 'metalDark', 1.4, 16.4);
  k.barrel('teal', 'metalDark', -8.4, 8.6);
  k.barrel('yellow', 'metalDark', 8.6, -10.6);
  k.barrel('blue', 'metalDark', 5.6, -2.2);
  k.barrel('red', 'metalDark', 12.4, 8.4);
  k.barrel('teal', 'metalDark', -12.5, 1.9);
  k.tireStack(11.8, 18.2);
  k.tireStack(-6, -4.5);
  k.tireStack(8.5, 15.8);
  k.lampPost(-4, 18.6, 'lamp', true, { color: 0xffb066, intensity: 11, distance: 15 });
  k.lampPost(4, 11, 'lamp', true, { color: 0xffc080, intensity: 11, distance: 15 });
  k.lampPost(9.6, 8.4, 'bylight', true, { color: 0x8fdcff, intensity: 11, distance: 15 });
  k.lampPost(-9.2, -1.2, 'lamp', false);
  k.lampPost(8.5, -11.2, 'bylight', false);

  /* Detail pass: neon reflections on wet asphalt, puddles, roof gear, planters and machines */
  k.disc('poolPink', 0, 0.03, -8.8, 3.6, 20);
  k.disc('poolPink', 0, 0.03, -10.4, 2.4, 16);
  k.disc('poolCyan', 8.8, 0.03, -9, 3.2, 20);
  k.disc('poolCyan', 10.2, 0.03, -6.6, 2.2, 16);
  k.disc('poolYellow', -8.8, 0.03, -8, 3.0, 20);
  k.disc('poolYellow', -9.6, 0.03, -5.4, 2.0, 16);
  k.disc('poolCyan', 14, 0.03, 17.4, 2.8, 18);
  k.disc('poolViolet', -9.2, 0.03, 13, 2.6, 18);
  k.disc('poolPink', 3.6, 0.03, -11.0, 2.4, 16);
  k.disc('poolPink', 0.25, 0.03, 22.6, 3.4, 18);
  k.disc('poolPink', 14, 0.03, 9.0, 2.0, 16);
  k.disc('poolYellow', -12.8, 0.03, -8.6, 2.0, 16);
  const neonPuddles = [[-2.4, 11.8, 1.9], [3.2, 2.4, 1.5], [-8.2, 1.4, 1.7], [7.4, 8.8, 2.0], [-1.6, 5.2, 1.4], [11.6, 4.4, 1.5], [2.2, -2.8, 1.8], [-5.8, -6.0, 1.4], [4.8, -11.4, 1.6], [-12.2, -3.4, 1.3], [10.4, 16.0, 1.4], [-3.6, 18.6, 1.5], [-6.2, 14.6, 1.2], [6.8, 12.8, 1.3], [1.2, 19.8, 1.6], [-11.8, 16.4, 1.2], [17.2, 9.0, 1.2]];
  for (const [px, pz, pr] of neonPuddles) {
    k.disc('puddle', px, 0.027, pz, pr, 16);
    k.disc('puddle', px + pr * 0.65, 0.027, pz - pr * 0.32, pr * 0.55, 14);
  }
  // Roof gear: AC units, water tank, antennas on the inner buildings.
  for (const [rx, rz] of [[-16.4, -11.6], [-13.4, -4.4]]) {
    box('metal', rx, 9.75, rz, 1.3, 0.7, 1.0);
    cyl('metalDark', rx, 10.14, rz, 0.42, 0.1, 10);
  }
  box('metalDark', -15, 10.4, -13.4, 1.6, 2.0, 1.6);
  cyl('metalDark', -15, 11.65, -13.4, 0.9, 0.5, 12);
  for (const [rx, rz] of [[14.2, -12.4], [18.2, -6.2]]) box('metal', rx, 11.7, rz, 1.4, 0.7, 1.0);
  cyl('metalDark', 19.2, 12.9, -13.6, 0.09, 3.2, 8);
  box('neonPink', 19.2, 14.6, -13.6, 0.22, 0.22, 0.22);
  box('metal', -1.4, 8.6, -16.4, 1.6, 0.7, 1.1);
  box('glassCool', 2.2, 8.45, -16.2, 1.0, 0.5, 0.7);
  cyl('metalDark', 3.2, 9.4, -17.2, 0.08, 2.4, 8);
  box('neonCyan', 3.2, 10.65, -17.2, 0.2, 0.2, 0.2);
  box('metal', 13.2, 4.72, 12.0, 1.0, 0.5, 0.8);
  // Planter boxes with bushes around the plaza.
  for (const [px, pz, len] of [[-4.8, 19.4, 2.0], [4.8, 19.4, 2.0], [-12.6, 6.2, 1.8], [12.6, 6.4, 1.8]]) {
    box('metalDark', px, 0.28, pz, len, 0.56, 0.9);
    box('woodDark', px, 0.58, pz, len * 0.94, 0.08, 0.84);
    k.sphere('leaf', px - len * 0.24, 0.86, pz, 0.4, 8);
    k.sphere('leaf', px + len * 0.22, 0.92, pz, 0.46, 8);
    k.sphere('leaf', px, 0.8, pz + 0.22, 0.34, 8);
  }
  // Vending machines on the noodle shop wall.
  box('bldgA', -5.0, 0.95, -11.6, 0.95, 1.9, 0.7);
  box('glassCool', -5.0, 1.12, -11.22, 0.7, 1.05, 0.06);
  box('bldgA', 5.1, 0.95, -11.6, 0.95, 1.9, 0.7);
  box('glass', 5.1, 1.12, -11.22, 0.7, 1.05, 0.06);
  // Extra signs and awnings on the inner shops.
  addSign('RAMEN', -10.82, 4.1, -11.6, 2.2, 0.62, Math.PI / 2, { bg: '#1c0a16', fg: '#ff8ad0', border: '#ff3fa4', font: '800 72px Inter, Arial, sans-serif' });
  for (let i = 0; i < 5; i++) box(i % 2 ? 'red' : 'canvas', 2.9, 2.95, -11.25, 0.52, 0.09, 1.3);
  for (let i = 0; i < 5; i++) box(i % 2 ? 'teal' : 'canvas', -2.9, 2.95, -11.25, 0.52, 0.09, 1.3);

  /* Skyline towers */
  const towers = [
    [-34, -34, 14, 34, 14, true], [-12, -40, 12, 46, 12, false], [12, -42, 13, 38, 12, true], [36, -34, 15, 50, 14, false],
    [44, -8, 12, 32, 16, true], [44, 22, 14, 40, 14, false], [30, 42, 15, 30, 13, true], [4, 44, 14, 42, 12, false],
    [-24, 42, 13, 34, 14, true], [-44, 22, 14, 44, 13, false], [-46, -6, 12, 36, 14, true],
  ];
  for (const [x, z, w, h, d, lit] of towers) {
    box(lit ? 'sky' : 'skyDark', x, h / 2, z, w, h, d, 0, true);
    box('skyDark', x, h + 0.5, z, w * 0.8, 1, d * 0.8, 0, true);
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 3; j++) {
        const key = (i + j) % 3 === 0 ? 'neonCyan' : (i + j) % 3 === 1 ? 'glass' : 'neonPink';
        box(key, x - w * 0.3 + j * w * 0.3, 4 + i * (h - 6) / 5, z + d / 2 + 0.05, w * 0.16, 1.0, 0.1, 0, true);
        box(key, x + w / 2 + 0.05, 4 + i * (h - 6) / 5, z - d * 0.3 + j * d * 0.3, 0.1, 1.0, d * 0.16, 0, true);
      }
    }
  }

  const enemySpawns = [
    { x: 0, z: 8, patrol: [[0, 8], [-3, 6], [3, 10]] },
    { x: -6, z: 1, patrol: [[-6, 1], [-4, 0], [-7, 4]] },
    { x: 6, z: 5, patrol: [[6, 5], [9, 5], [6, 9]] },
    { x: -3, z: -2, patrol: [[-3, -2], [-7, -3], [-5, -9]] },
    { x: 2, z: -9, patrol: [[2, -9], [-1, -8], [3, -6]] },
    { x: 9.5, z: -5.5, patrol: [[9.5, -5.5], [10, -9], [9.5, -1.5]] },
    { x: -11, z: 8, patrol: [[-11, 8], [-13, 5], [-12, 3]] },
    { x: 10, z: 3.2, patrol: [[10, 3.2], [8, 4], [10, 7]] },
    { x: -2, z: 17, patrol: [[0, 14], [-2, 17], [1, 13]] },
    { x: 8, z: -17, patrol: [[8, -17], [10, -14], [7, -13]] },
  ];
  return k.finish({
    id: 'neon', name: 'Neon District', spawn: { x: 0, z: 21.5 },
    enemySpawns, enemyCount: 6,
    fog: { color: 0x1a1430, density: 0.0072 },
    sunIntensity: 0.95, sunColor: 0x9aa8ff, skyExposure: 1.0, sky: 'neon', ambient: 'rainNeon', exposure: 1.14,
    hemi: { sky: 0x7a6fc0, ground: 0x2a2030, intensity: 0.55 },
    fill: { color: 0x8f6fff, intensity: 0.3 },
  });
}

/* ------------------------------------------------------------------ */
/* Map 6: Jungle Ruins — overgrown temple in the rainforest            */
/* ------------------------------------------------------------------ */
function buildRuins() {
  const k = makeKit({
    moss: new THREE.MeshStandardMaterial({ color: 0x3f5a34, roughness: 0.96 }),
    mossDark: new THREE.MeshStandardMaterial({ color: 0x304828, roughness: 0.96 }),
    dirt: new THREE.MeshStandardMaterial({ color: 0x6b5a3c, roughness: 0.95 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x8f8c7c, roughness: 0.88 }),
    stoneDark: new THREE.MeshStandardMaterial({ color: 0x5c5a50, roughness: 0.9 }),
    mossStone: new THREE.MeshStandardMaterial({ color: 0x5f7350, roughness: 0.9 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd4a63f, roughness: 0.35, metalness: 0.7 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x5f4327, roughness: 0.85 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x3a2918, roughness: 0.88 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x2f6b3a, roughness: 0.9 }),
    leafDark: new THREE.MeshStandardMaterial({ color: 0x1f4a2c, roughness: 0.92 }),
    leafBright: new THREE.MeshStandardMaterial({ color: 0x4a8a44, roughness: 0.88 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x5a4028, roughness: 0.92 }),
    water: new THREE.MeshStandardMaterial({ color: 0x2e6f6a, roughness: 0.12, metalness: 0.3 }),
    glow: new THREE.MeshStandardMaterial({ color: 0xffb050, roughness: 0.4, emissive: 0xff9a30, emissiveIntensity: 2.8 }),
    glowTeal: new THREE.MeshStandardMaterial({ color: 0x1f4a48, roughness: 0.35, emissive: 0x3fe8d8, emissiveIntensity: 2.4 }),
    red: new THREE.MeshStandardMaterial({ color: 0xa8402f, roughness: 0.7 }),
    teal: new THREE.MeshStandardMaterial({ color: 0x2c7a76, roughness: 0.65 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xd0a040, roughness: 0.6 }),
    olive: new THREE.MeshStandardMaterial({ color: 0x5f6b3f, roughness: 0.72 }),
    sky: new THREE.MeshStandardMaterial({ color: 0x7fa080, roughness: 1.0 }),
    skyDark: new THREE.MeshStandardMaterial({ color: 0x4d6b57, roughness: 1.0 }),
  });
  const { box, cyl, cone, plane, sphere, solid, addSign } = k;

  function tree(x, z, h = 7.0, r = 2.5) {
    cyl('trunk', x, h / 2, z, r * 0.17, h, 8);
    sphere('leafDark', x + r * 0.45, h + 0.1, z - r * 0.2, r * 0.78, 9);
    sphere('leaf', x, h + 0.8, z, r * 0.95, 10);
    sphere('leafBright', x - r * 0.45, h + 1.3, z + r * 0.3, r * 0.6, 8);
    cone('leafDark', x + r * 0.1, h + r * 1.25, z, r * 0.7, r * 0.95, 8);
    k.solids.push({ x, z, w: 0.75, d: 0.75, top: 2.8, base: 0 });
  }
  function bush(x, z, r = 0.9) {
    sphere('leaf', x, r * 0.5, z, r, 8);
    sphere('leafBright', x + r * 0.35, r * 0.68, z - r * 0.2, r * 0.62, 8);
    sphere('leafDark', x - r * 0.4, r * 0.4, z + r * 0.25, r * 0.55, 8);
  }
  function pillar(x, z, h = 4.2) {
    box('stoneDark', x, 0.16, z, 2.0, 0.32, 2.0);
    solid('stone', x, z, 1.5, 1.5, h);
    box('mossStone', x, h + 0.09, z, 1.64, 0.18, 1.64);
    box('stoneDark', x, h + 0.3, z, 1.15, 0.24, 1.15);
    box('leaf', x + 0.5, h * 0.62, z + 0.82, 0.5, h * 0.5, 0.08);
  }
  function fallenCol(x, z, alongX, len = 3.2) {
    if (alongX) k.pushGeo('stone', new THREE.CylinderGeometry(0.5, 0.5, len, 12), x, 0.52, z, 0, 0, Math.PI / 2);
    else k.pushGeo('stone', new THREE.CylinderGeometry(0.5, 0.5, len, 12), x, 0.52, z, 0, Math.PI / 2, 0);
    k.solids.push({ x, z, w: alongX ? len : 1.0, d: alongX ? 1.0 : len, top: 1.0, base: 0 });
  }

  /* Ground */
  plane('moss', 0, 0, 0, 64, 64);
  plane('stoneDark', 0, 0.012, -2, 27, 26);
  plane('dirt', 0, 0.02, 14, 5.5, 20);
  plane('dirt', 0, 0.022, -4, 30, 4);
  plane('water', -10, 0.026, 16, 6.4, 4.4);
  for (const [rx, rz, rw, rd] of [[-10, 13.75, 7.0, 0.35], [-10, 18.25, 7.0, 0.35], [-13.35, 16, 0.35, 4.4], [-6.65, 16, 0.35, 4.4]]) {
    box('stoneDark', rx, 0.12, rz, rw, 0.24, rd);
  }

  /* Perimeter: thick mossy stone walls */
  const wallH = 4.6;
  solid('stoneDark', 0, -26, 53, 1.2, wallH);
  solid('stoneDark', 26, 0, 1.2, 53, wallH);
  solid('stoneDark', -26, 0, 1.2, 53, wallH);
  solid('stoneDark', 0, 26, 53, 1.2, wallH);
  box('mossStone', 0, wallH + 0.12, -26, 53, 0.24, 1.4);
  box('mossStone', 26, wallH + 0.12, 0, 1.4, 0.24, 53);
  box('mossStone', -26, wallH + 0.12, 0, 1.4, 0.24, 53);
  box('mossStone', 0, wallH + 0.12, 26, 53, 0.24, 1.4);
  for (let i = -22; i <= 22; i += 5.5) {
    box('stone', 0 + i, wallH + 0.5, -26, 2.6, 0.6, 1.5);
    box('stone', 0 + i, wallH + 0.5, 26, 2.6, 0.6, 1.5);
    box('stone', -26, wallH + 0.5, i, 1.5, 0.6, 2.6);
    box('stone', 26, wallH + 0.5, i, 1.5, 0.6, 2.6);
  }
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    solid('stone', sx * 25.0, sz * 25.0, 3.8, 3.8, 7.4);
    box('mossStone', sx * 25.0, 7.56, sz * 25.0, 4.4, 0.26, 4.4);
    box('stoneDark', sx * 25.0, 8.0, sz * 25.0, 2.2, 0.7, 2.2);
    box('glow', sx * 25.0, 6.4, sz * 25.0 - sz * 1.94, 0.36, 0.5, 0.16);
  }

  /* Ruined stone arch at the south path (in front of the spawn) */
  for (const sx of [-1, 1]) {
    solid('stone', sx * 2.7, 18, 1.3, 1.3, 4.0);
    box('stoneDark', sx * 2.7, 0.2, 18, 1.8, 0.4, 1.8);
    box('mossStone', sx * 2.7, 4.06, 18, 1.46, 0.14, 1.46);
  }
  box('stoneDark', 0, 4.3, 18, 6.9, 0.75, 1.5);
  box('mossStone', 0, 4.75, 18, 7.1, 0.16, 1.62);
  for (const [vx, vh] of [[-2.0, 1.3], [-0.7, 1.9], [0.8, 1.1], [2.1, 1.6]]) {
    box('leaf', vx, 4.15 - vh / 2, 17.3, 0.14, vh, 0.14);
    box('leafBright', vx + 0.16, 4.05 - vh * 0.38, 17.32, 0.1, vh * 0.6, 0.12);
  }

  /* Stepped temple (north) */
  solid('stone', 0, -15, 16, 12, 2.2);
  solid('stoneDark', 0, -16, 11, 8, 4.6);
  solid('mossStone', 0, -17, 6.5, 5, 7.2);
  solid('stone', 0, -17.5, 4.2, 3.6, 8.8);
  box('mossStone', 0, 2.3, -15, 16.5, 0.14, 12.5);
  box('stoneDark', 0, 4.74, -16, 11.6, 0.2, 8.6);
  box('mossStone', 0, 7.34, -17, 7.0, 0.2, 5.5);
  box('gold', 0, 9.05, -17.5, 4.8, 0.35, 4.2);
  cone('gold', 0, 10.35, -17.5, 2.0, 2.3, 4);
  box('glow', 0, 3.4, -11.94, 1.9, 2.5, 0.1);
  box('stoneDark', 0, 4.8, -11.96, 2.6, 0.26, 0.16);
  for (const sx of [-1, 1]) {
    box('stoneDark', sx * 1.18, 3.4, -11.96, 0.3, 2.8, 0.16);
    box('glow', sx * 4.2, 3.3, -11.94, 0.3, 1.0, 0.14);
    box('stoneDark', sx * 4.2, 2.68, -11.9, 0.5, 0.2, 0.24);
    box('stoneDark', sx * 6.9, 1.45, -7.9, 0.9, 1.3, 0.9);
    box('glow', sx * 6.9, 2.25, -7.9, 0.5, 0.4, 0.5);
  }
  solid('stoneDark', 0, -8.45, 7.6, 1.0, 0.2);
  box('stoneDark', 0, 0.3, -7.6, 6.4, 0.6, 0.9);
  for (let i = 0; i < 5; i++) {
    box('mossStone', -6.4 + i * 3.2, 2.5, -8.9, 2.2, 0.3, 0.14);
    box('leaf', -5.2 + i * 2.6, 2.0, -8.86, 0.16, 1.2, 0.14, 0, false);
  }
  k.lights.push({ x: -4.2, y: 3.8, z: -11.2, color: 0xffa040, intensity: 11, distance: 15 });
  k.lights.push({ x: 4.2, y: 3.8, z: -11.2, color: 0xffa040, intensity: 11, distance: 15 });

  /* Courtyard pillars */
  pillar(-7, 0, 4.2);
  pillar(7, 0, 3.2);
  pillar(-7, 8, 4.6);
  pillar(7, 8, 4.0);
  pillar(-11, -4, 3.6);
  pillar(11, -4, 4.4);

  /* West shrine */
  solid('mossStone', -17, 6, 8, 8, 4.2);
  box('stoneDark', -17, 4.45, 6, 9.0, 0.3, 9.0);
  box('mossStone', -17, 4.64, 6, 8.6, 0.14, 8.6);
  box('glow', -12.94, 1.5, 6, 0.1, 2.2, 1.5);
  box('glowTeal', -12.94, 3.5, 3.6, 0.1, 0.8, 0.8);
  box('glowTeal', -12.94, 3.5, 8.4, 0.1, 0.8, 0.8);
  box('stoneDark', -12.96, 4.72, 6, 0.2, 0.3, 2.2);
  k.lights.push({ x: -12.0, y: 2.3, z: 6, color: 0xffa040, intensity: 9, distance: 13 });
  for (const vz of [3.2, 6.0, 8.8]) box('leaf', -12.7, 3.6, vz, 0.14, 1.4, 0.16);

  /* East ruin */
  solid('stone', 16, 8, 9, 7, 3.4);
  box('stoneDark', 17.6, 4.25, 6.6, 3.2, 1.7, 2.4);
  box('mossStone', 16, 3.5, 8, 9.3, 0.16, 7.3);
  box('glowTeal', 11.44, 2.1, 8, 0.1, 1.2, 1.2);
  box('stoneDark', 11.46, 2.9, 8, 0.16, 0.25, 1.8);
  box('stoneDark', 11.46, 1.85, 8, 0.16, 0.16, 1.2);
  for (const vz of [5.0, 7.2, 10.0]) box('leaf', 11.32, 2.6, vz, 0.14, 1.8, 0.16);

  /* South-east watch post */
  solid('stoneDark', 18, -7, 5, 5, 3.0);
  box('mossStone', 18, 3.1, -7, 5.4, 0.18, 5.4);
  box('glow', 18, 3.7, -7, 0.8, 0.7, 0.8);
  box('stone', 15.4, 0.5, -5.4, 1.6, 1.0, 1.6);

  /* Fallen columns and cover */
  fallenCol(4, -1.2, true, 3.0);
  fallenCol(-8, 12.5, true, 3.0);
  fallenCol(12.6, 14.5, false, 3.0);
  k.barrier('stoneDark', 'mossStone', -5, 5, 0);
  k.barrier('stoneDark', 'mossStone', 5, 4, 0);
  k.barrier('stoneDark', 'mossStone', -10, 10.5, Math.PI / 2);
  k.barrier('stoneDark', 'mossStone', 10, 9.5, Math.PI / 2);
  k.crate('wood', 'woodDark', -4, 12, 1.0);
  k.crate('wood', 'woodDark', -2.8, 12.2, 0.9);
  k.crate('wood', 'woodDark', 9, 12.5, 1.0);
  k.crate('wood', 'woodDark', 10.2, 12.3, 0.9);
  k.crate('wood', 'woodDark', -13, -8, 1.1);
  k.crate('olive', 'woodDark', 14.2, 16.6, 1.1);
  k.crate('wood', 'woodDark', 18.2, -12.2, 1.1);
  k.barrel('red', 'woodDark', 3.5, 12.8);
  k.barrel('teal', 'woodDark', -9.5, 14.5);
  k.barrel('yellow', 'woodDark', 12.8, 2.4);
  k.barrel('red', 'woodDark', -13.5, -1.6);
  k.barrel('teal', 'woodDark', 2.4, -6.2);
  k.tireStack(-14.6, -13.2);

  tree(-22, -14, 7.5, 2.8);
  tree(-22.5, 17.5, 7.0, 2.5);
  tree(22, -16, 7.2, 2.6);
  tree(22, 20, 6.8, 2.4);
  tree(-10, 22.5, 6.6, 2.3);
  tree(10, 22.5, 6.6, 2.3);
  tree(22, -2, 6.2, 2.2);
  tree(-13, -21.5, 7.0, 2.5);
  tree(13, -21.5, 7.0, 2.5);
  tree(-22.5, -5, 6.4, 2.3);
  tree(6, 20.6, 5.8, 2.0);
  bush(-9, -5.5, 0.95);
  bush(9.6, -6.2, 0.9);
  bush(-12.6, 11.4, 0.85);
  bush(13.2, 4.4, 0.9);
  bush(-15, 18.6, 0.85);
  bush(16, -1.8, 0.9);
  bush(-15.5, -3.5, 0.85);
  bush(5.6, 16.4, 0.8);
  bush(-17, -16.5, 1.0);

  /* Detail pass: grass tufts, flowers, moss, water lilies, glowing runes and braziers */
  for (const [gx, gz] of [[-22, -20], [-21.5, -10], [-22, 8.4], [-17, 22], [-2.2, 23.2], [15, 21.5], [22, 12], [23, -6], [21, -20], [15, -23.2], [-5, -23.2], [-15, -11], [8.4, -10.4], [-9, 9.2], [12.5, 3.4], [-10.6, 21.6], [20.4, 2.6]]) {
    cone('leafBright', gx, 0.26, gz, 0.34, 0.5, 5);
    cone('leaf', gx + 0.34, 0.2, gz + 0.16, 0.26, 0.42, 5);
    cone('leafBright', gx - 0.28, 0.18, gz - 0.18, 0.24, 0.38, 5);
  }
  for (const [fx, fz, key] of [[-8, -4.4, 'red'], [-9.8, -6.2, 'yellow'], [9.2, -5.2, 'red'], [10.6, -7.0, 'yellow'], [-12.0, 12.4, 'red'], [12.2, 5.2, 'yellow'], [-14.2, 19.4, 'red'], [16.8, -0.8, 'yellow'], [6.2, 17.4, 'red'], [-16, 12.4, 'yellow'], [19.4, 13.4, 'red'], [-19.8, -10.2, 'yellow']]) {
    k.sphere(key, fx, 0.62, fz, 0.16, 6);
    k.sphere(key === 'red' ? 'yellow' : 'red', fx + 0.4, 0.5, fz + 0.25, 0.13, 6);
  }
  for (const [mx, mz, mr, key] of [[-3.2, 1.6, 2.4, 'mossDark'], [5.4, 2.6, 2.0, 'mossDark'], [-7.4, 7.2, 1.8, 'mossStone'], [4.2, 9.0, 1.6, 'mossDark'], [-1.4, 11.2, 1.4, 'mossStone'], [8.8, -1.4, 1.5, 'mossDark'], [-4.6, -4.2, 1.7, 'mossStone'], [2.4, -5.0, 1.3, 'mossDark'], [-9.6, 12.6, 1.5, 'mossStone'], [7.6, 14.4, 1.5, 'mossDark'], [-17.6, -6.4, 1.8, 'mossDark'], [16.4, 17.6, 1.6, 'mossStone']]) {
    k.disc(key, mx, 0.03, mz, mr, 14);
  }
  // Water lilies and glowing lotus flowers in the pool.
  for (const [lx, lz, lr] of [[-11.8, 15.4, 0.46], [-9.2, 16.8, 0.4], [-8.0, 15.0, 0.36], [-12.2, 17.2, 0.34]]) {
    k.disc('leaf', lx, 0.036, lz, lr, 12);
    k.sphere('leafBright', lx + 0.1, 0.1, lz + 0.05, 0.1, 6);
  }
  for (const [lx, lz] of [[-10.4, 15.8], [-8.8, 16.2]]) {
    k.sphere('glowTeal', lx, 0.13, lz, 0.075, 6);
  }
  // Teal runes on the temple base, stairs and pillars.
  for (let i = 0; i < 5; i++) box('glowTeal', -5.2 + i * 2.6, 1.35, -8.97, 0.34, 0.9, 0.06);
  for (const [px, pz] of [[-7, 0], [7, 0], [-7, 8], [7, 8]]) box('glowTeal', px, 2.5, pz + 0.78, 0.24, 0.95, 0.05);
  // Fire braziers beside the south path.
  for (const sx of [-4.4, 4.4]) {
    box('stoneDark', sx, 0.5, 19.3, 0.62, 1.0, 0.62);
    box('mossStone', sx, 1.04, 19.3, 0.78, 0.12, 0.78);
    box('glow', sx, 1.24, 19.3, 0.42, 0.34, 0.42);
  }
  // More hanging vines on the temple and the east ruin.
  for (const [vx, vz, vh] of [[-3.4, -14.4, 1.6], [-1.9, -14.45, 2.2], [0.6, -14.4, 1.4], [2.4, -14.45, 1.9], [3.6, -14.4, 1.2], [-5.6, -11.9, 1.8], [5.7, -11.9, 1.5], [-11.0, -8.0, 1.4], [-7.2, 11.2, 1.3], [8.6, 4.2, 1.5], [15.4, 4.3, 1.2]]) {
    box('leaf', vx, vz < -9 ? 6.4 - vh / 2 : 3.2 - vh / 2, vz, 0.14, vh, 0.14);
  }
  // Rubble blocks around the ruins.
  for (const [bx, bz, bw, bh, bd, ry] of [[13.4, 11.6, 0.9, 0.5, 0.7, 0.4], [21.2, 11.8, 0.7, 0.4, 0.6, 1.1], [-11.6, 9.9, 0.8, 0.45, 0.6, 0.3], [-13.4, -11.6, 0.9, 0.55, 0.7, 0.8], [10.6, 15.4, 0.6, 0.35, 0.5, 0.5], [2.2, 5.0, 0.55, 0.3, 0.45, 0.9]]) {
    box('stone', bx, bh / 2, bz, bw, bh, bd, ry);
  }

  /* Skyline: giant canopy, far temple and misty ridges */
  const canopy = [
    [-44, -24, 22, 34], [-36, -50, 26, 40], [-6, -58, 30, 46], [26, -54, 26, 38], [46, -30, 22, 32],
    [48, 4, 24, 34], [42, 40, 24, 32], [14, 56, 28, 38], [-20, 56, 26, 36], [-46, 34, 24, 32], [-52, 4, 20, 30],
  ];
  for (const [x, z, r, h] of canopy) {
    cone('skyDark', x, h * 0.28, z, r, h * 0.56, 7, true);
    cone('sky', x, h * 0.72, z, r * 0.7, h * 0.56, 7, true);
  }
  box('sky', -34, 13, -48, 14, 26, 12, 0, true);
  box('skyDark', -34, 27, -48, 10, 3, 9, 0, true);
  cone('sky', -34, 31.5, -48, 6, 8, 4, true);
  box('skyDark', 30, 10, -50, 16, 20, 12, 0, true);
  for (const [x, z, r, h] of [[-56, -40, 30, 44], [8, -66, 40, 52], [52, -48, 34, 44]]) cone('sky', x, h / 2 - 2, z, r, h, 6, true);

  const enemySpawns = [
    { x: 0, z: 6, patrol: [[0, 6], [-3, 6], [3, 8]] },
    { x: -3, z: -3, patrol: [[-3, -3], [-5, -1], [-2, -5]] },
    { x: 4, z: -5, patrol: [[4, -5], [8, -3], [3.2, -7.5]] },
    { x: -10, z: 1, patrol: [[-10, 1], [-9, 4], [-12, 3]] },
    { x: 10, z: 1, patrol: [[10, 1], [9, 4], [11, -2]] },
    { x: 0, z: 13, patrol: [[0, 13], [-2, 10], [2, 14]] },
    { x: -8, z: 14, patrol: [[-8, 14], [-11, 13], [-6, 16]] },
    { x: 8, z: 15, patrol: [[8, 15], [11, 16], [6, 15]] },
    { x: 13, z: -9, patrol: [[13, -9], [11, -11], [14, -5]] },
    { x: 4, z: 16, patrol: [[4, 16], [2, 15], [6, 17]] },
  ];
  return k.finish({
    id: 'ruins', name: 'Jungle Ruins', spawn: { x: 0, z: 21.5 },
    enemySpawns, enemyCount: 6,
    fog: { color: 0x5f7a5a, density: 0.009 },
    sunIntensity: 3.0, sunColor: 0xffe6b0, skyExposure: 1.0, sky: 'jungle', ambient: 'fireflies', exposure: 1.08,
    hemi: { sky: 0xa8d0a0, ground: 0x3a4a2a, intensity: 0.72 },
    fill: { color: 0x6fa86f, intensity: 0.4 },
  });
}

/* ------------------------------------------------------------------ */
/* Map 7: Sandbox Yard — training range, arena, parkour and CQB shacks */
/* ------------------------------------------------------------------ */
function buildSandbox() {
  const k = makeKit({
    concrete: new THREE.MeshStandardMaterial({ color: 0x8d887e, roughness: 0.94 }),
    concreteLt: new THREE.MeshStandardMaterial({ color: 0xc7c0b2, roughness: 0.92 }),
    asphalt: new THREE.MeshStandardMaterial({ color: 0x33373e, roughness: 0.9 }),
    paint: new THREE.MeshStandardMaterial({ color: 0xeae4d6, roughness: 0.82 }),
    paintY: new THREE.MeshStandardMaterial({ color: 0xe3ad36, roughness: 0.78 }),
    paintR: new THREE.MeshStandardMaterial({ color: 0xc24a3a, roughness: 0.8 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xa8a091, roughness: 0.93 }),
    wallDark: new THREE.MeshStandardMaterial({ color: 0x363c45, roughness: 0.9 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8f99a4, roughness: 0.42, metalness: 0.75 }),
    metalDark: new THREE.MeshStandardMaterial({ color: 0x272d35, roughness: 0.48, metalness: 0.78 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x9c6d3d, roughness: 0.86 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x4e3420, roughness: 0.88 }),
    crate: new THREE.MeshStandardMaterial({ color: 0x5d6e3c, roughness: 0.85 }),
    crateDark: new THREE.MeshStandardMaterial({ color: 0x3a4626, roughness: 0.88 }),
    red: new THREE.MeshStandardMaterial({ color: 0xb8402f, roughness: 0.58, metalness: 0.2 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x3562a8, roughness: 0.55, metalness: 0.25 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.6 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x3c434d, roughness: 0.82, metalness: 0.15 }),
    roofLt: new THREE.MeshStandardMaterial({ color: 0x5a636e, roughness: 0.8 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.92 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1c2733, roughness: 0.22, metalness: 0.3, emissive: 0xffb25e, emissiveIntensity: 0.6 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff0d0, roughness: 0.4, emissive: 0xffe2b0, emissiveIntensity: 2.8 }),
    neonCyan: new THREE.MeshStandardMaterial({ color: 0x7fe6ff, roughness: 0.5, emissive: 0x52d6ff, emissiveIntensity: 2.2 }),
    neonPink: new THREE.MeshStandardMaterial({ color: 0xff8fc0, roughness: 0.5, emissive: 0xff5a9e, emissiveIntensity: 2.2 }),
    target: new THREE.MeshStandardMaterial({ color: 0xeee7d6, roughness: 0.88 }),
    targetRed: new THREE.MeshStandardMaterial({ color: 0xc8382c, roughness: 0.82 }),
    sky: new THREE.MeshStandardMaterial({ color: 0x778496, roughness: 1.0 }),
    skyDark: new THREE.MeshStandardMaterial({ color: 0x505b6c, roughness: 1.0 }),
  });
  const { box, cyl, plane, solid, addSign, crate, barrel, barrier, tireStack, lampPost } = k;

  // ---- Ground: clean concrete base, asphalt yard, light aprons and paint ----
  plane('concrete', 0, 0, 0, 60, 60);
  plane('asphalt', 0, 0.01, -0.5, 50.4, 48.2);
  plane('concreteLt', 0, 0.02, -17.2, 20.6, 14.2);    // range apron
  plane('concreteLt', 0, 0.02, 20.9, 12.4, 7.6);      // spawn apron
  plane('concreteLt', 0, 0.02, 4, 8.0, 8.0);          // arena base
  plane('concreteLt', -20.4, 0.02, 11.8, 8.4, 13.4);  // CQB apron
  plane('concreteLt', 19.6, 0.02, 11.8, 9.2, 15.2);   // parkour apron

  // Spawn box markings.
  box('paintY', 0, 0.035, 17.55, 7.0, 0.02, 0.16);
  box('paintY', 0, 0.035, 24.15, 7.0, 0.02, 0.16);
  box('paintY', -3.42, 0.035, 20.85, 0.16, 0.02, 6.6);
  box('paintY', 3.42, 0.035, 20.85, 0.16, 0.02, 6.6);
  box('paint', 0, 0.035, 20.85, 0.12, 0.02, 5.6);
  // Centre arena hazard frame.
  box('paintY', 0, 0.035, 0.35, 7.4, 0.02, 0.14);
  box('paintY', 0, 0.035, 7.65, 7.4, 0.02, 0.14);
  box('paintY', -3.63, 0.035, 4, 0.14, 0.02, 7.2);
  box('paintY', 3.63, 0.035, 4, 0.14, 0.02, 7.2);
  // Shooting range firing line, lane marks and distance lines.
  box('paintY', 0, 0.032, -8.4, 20.4, 0.02, 0.16);
  for (const x of [-9, -3, 3, 9]) box('paintY', x, 0.032, -8.95, 1.2, 0.02, 0.28);
  for (const z of [-11.5, -15.5, -19.5]) {
    for (const x of [-9, -3, 3, 9]) box('paint', x, 0.032, z, 5.2, 0.02, 0.1);
  }

  // ---- Perimeter: concrete wall, dark base, hazard band and tall steel fence ----
  const W = 26.2;
  solid('wall', 0, -W, 53.2, 0.8, 2.6);
  solid('wall', 0, W, 53.2, 0.8, 2.6);
  solid('wall', -W, 0, 0.8, 53.2, 2.6);
  solid('wall', W, 0, 0.8, 53.2, 2.6);
  function wallTrim(alongX, s) {
    const c = s * W;
    const inner = s * (W - 0.43);
    if (alongX) {
      box('wallDark', 0, 0.34, inner, 52.6, 0.68, 0.08);
      box('paintY', 0, 1.18, inner, 52.6, 0.14, 0.05);
      box('wallDark', 0, 2.68, c, 53.2, 0.16, 0.98);
      box('metalDark', 0, 3.52, c, 52.4, 0.07, 0.07);
      box('metalDark', 0, 3.08, c, 52.4, 0.06, 0.06);
      for (let t = -25.6; t <= 25.61; t += 1.6) box('metalDark', t, 3.28, c, 0.06, 1.16, 0.06);
      for (const t of [-17.6, -8.8, 0, 8.8, 17.6]) {
        box('concreteLt', t, 1.42, inner, 0.62, 2.84, 0.24);
        box('wallDark', t, 2.92, inner, 0.76, 0.14, 0.32);
        box('lamp', t, 3.02, inner - s * 0.02, 0.24, 0.05, 0.1);
      }
    } else {
      box('wallDark', inner, 0.34, 0, 0.08, 0.68, 52.6);
      box('paintY', inner, 1.18, 0, 0.05, 0.14, 52.6);
      box('wallDark', c, 2.68, 0, 0.98, 0.16, 53.2);
      box('metalDark', c, 3.52, 0, 0.07, 0.07, 52.4);
      box('metalDark', c, 3.08, 0, 0.06, 0.06, 52.4);
      for (let t = -25.6; t <= 25.61; t += 1.6) box('metalDark', c, 3.28, t, 0.06, 1.16, 0.06);
      for (const t of [-17.6, -8.8, 0, 8.8, 17.6]) {
        box('concreteLt', inner, 1.42, t, 0.24, 2.84, 0.62);
        box('wallDark', inner, 2.92, t, 0.32, 0.14, 0.76);
        box('lamp', inner - s * 0.02, 3.02, t, 0.1, 0.05, 0.24);
      }
    }
  }
  wallTrim(true, -1);
  wallTrim(true, 1);
  wallTrim(false, -1);
  wallTrim(false, 1);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box('concreteLt', sx * 25.8, 1.9, sz * 25.8, 1.0, 3.8, 1.0);
      box('wallDark', sx * 25.8, 3.9, sz * 25.8, 1.16, 0.18, 1.16);
      box('lamp', sx * 25.8, 4.05, sz * 25.8, 0.3, 0.12, 0.3);
    }
  }

  // ---- North: 4-lane shooting range (x -12.5..12.5, z -9..-24) ----
  for (const x of [-6, 0, 6]) {
    solid('wallDark', x, -16.5, 0.32, 15.0, 0.92);
    box('paintY', x, 0.95, -16.5, 0.36, 0.07, 15.0);
  }
  for (const s of [-1, 1]) {
    solid('wallDark', s * 12.75, -16.6, 0.34, 14.2, 0.86);
    box('paintY', s * 12.75, 0.89, -16.6, 0.38, 0.07, 14.2);
  }
  // Backstop wall with hazard stripes.
  solid('wall', 0, -24.35, 25.6, 0.6, 3.3);
  box('wallDark', 0, 0.5, -24.02, 25.6, 1.0, 0.05);
  box('paintR', 0, 2.38, -24.02, 25.2, 0.18, 0.05);
  box('paintY', 0, 2.64, -24.02, 25.2, 0.16, 0.05);
  box('wallDark', 0, 3.38, -24.35, 25.9, 0.16, 0.72);
  // Sign gantry: two steel posts on the ground carry the SANDBOX sign board.
  for (const s of [-1, 1]) {
    box('metalDark', s * 5.75, 2.7, -24.66, 0.2, 5.4, 0.2);
    box('metalDark', s * 5.75, 0.12, -24.66, 0.55, 0.24, 0.55);
    box('metalDark', s * 3.2, 3.62, -24.66, 0.14, 0.5, 0.14);
    box('lamp', s * 3.4, 5.62, -24.5, 0.5, 0.14, 0.26);
  }
  box('metalDark', 0, 5.42, -24.66, 11.9, 0.18, 0.2);
  box('wallDark', 0, 4.56, -24.67, 11.2, 1.95, 0.14);
  addSign('SANDBOX', 0, 4.56, -24.585, 10.6, 1.62, 0, { w: 1024, h: 160, bg: '#14171d', fg: '#ffe6bf', border: '#ffb257', font: '900 104px Inter, Arial, sans-serif' });
  // Static target faces on the backstop, behind the training dummies.
  for (const x of [-9, -3, 3, 9]) {
    box('wallDark', x, 2.05, -24.0, 1.18, 1.6, 0.1);
    cyl('target', x, 2.05, -23.92, 0.5, 0.05, 20, Math.PI / 2);
    cyl('targetRed', x, 2.05, -23.88, 0.34, 0.05, 20, Math.PI / 2);
    cyl('target', x, 2.05, -23.84, 0.16, 0.05, 16, Math.PI / 2);
  }
  // Range floodlight masts.
  for (const s of [-1, 1]) {
    const x = s * 11.9;
    cyl('metalDark', x, 3.1, -23.4, 0.12, 6.2, 8);
    box('metalDark', x, 6.15, -23.0, 0.12, 0.12, 1.1);
    box('metalDark', x, 6.2, -22.5, 1.1, 0.1, 0.3);
    box('lamp', x - 0.3, 6.08, -22.52, 0.42, 0.14, 0.3);
    box('lamp', x + 0.3, 6.08, -22.52, 0.42, 0.14, 0.3);
    k.solids.push({ x, z: -23.4, w: 0.3, d: 0.3, top: 3.0, base: 0 });
    k.lights.push({ x, y: 5.9, z: -22.2, color: 0xfff0d8, intensity: 24, distance: 28 });
  }
  // Shooting counters with ammo boxes and a canopy roof.
  for (const x of [-9, -3, 3, 9]) {
    solid('wood', x, -5.3, 3.0, 0.7, 1.02);
    box('woodDark', x, 1.05, -5.3, 3.1, 0.07, 0.82);
    box('metalDark', x - 0.9, 1.16, -5.3, 0.42, 0.22, 0.3);
    box('yellow', x - 0.9, 1.28, -5.3, 0.3, 0.03, 0.2);
    box('crateDark', x + 0.85, 1.14, -5.3, 0.5, 0.2, 0.28);
    box('lamp', x, 2.55, -5.3, 0.9, 0.05, 0.12);
  }
  for (const x of [-11.2, 0, 11.2]) {
    box('metalDark', x, 1.38, -4.3, 0.16, 2.76, 0.16);
    box('wallDark', x, 0.09, -4.3, 0.42, 0.18, 0.42);
    k.solids.push({ x, z: -4.3, w: 0.22, d: 0.22, top: 3.0, base: 0 });
  }
  box('roof', 0, 2.84, -5.3, 23.0, 0.12, 2.6);
  box('roofLt', 0, 2.76, -4.04, 23.1, 0.16, 0.12);
  box('roofLt', 0, 2.76, -6.56, 23.1, 0.16, 0.12);
  k.lights.push({ x: 0, y: 2.45, z: -5.3, color: 0xffe6c0, intensity: 14, distance: 16 });
  addSign('RANGE', 0, 2.52, -3.96, 3.2, 0.55, 0, { w: 512, h: 128, bg: '#20242a', fg: '#ffd27a', border: '#ffb257' });

  // ---- Centre arena: raised pad + cover lines, crates, barrels and tires ----
  solid('wallDark', 0, 4, 4.6, 4.6, 0.5);
  box('paintY', 0, 0.515, 4, 4.0, 0.02, 0.16);
  box('paintY', 0, 0.515, 4, 0.16, 0.02, 4.0);
  box('neonCyan', 0, 0.3, 1.69, 4.2, 0.08, 0.06);
  box('neonCyan', 0, 0.3, 6.31, 4.2, 0.08, 0.06);
  box('neonCyan', -2.31, 0.3, 4, 0.06, 0.08, 4.2);
  box('neonCyan', 2.31, 0.3, 4, 0.06, 0.08, 4.2);
  solid('wallDark', 0, 7.15, 2.4, 1.1, 0.25);
  box('paintY', 0, 0.27, 7.15, 2.2, 0.02, 0.14);
  crate('crate', 'crateDark', -7.4, 8.6, 1.1, 0, 0.2);
  crate('crate', 'crateDark', -7.28, 8.48, 0.62, 1.1, -0.35);
  crate('crate', 'crateDark', -6.1, 9.0, 0.9, 0, -0.3);
  crate('crate', 'crateDark', 7.6, 8.2, 1.0, 0, 0.1);
  crate('crate', 'crateDark', 7.72, 8.1, 0.58, 1.0, 0.45);
  crate('woodDark', 'crateDark', 8.9, 8.5, 0.85, 0, -0.2);
  crate('crate', 'crateDark', -8.2, 2.8, 1.05, 0, 0.35);
  crate('crate', 'crateDark', 8.0, 1.2, 1.05, 0, -0.25);
  crate('woodDark', 'crateDark', 9.2, 0.9, 0.8, 0, 0.4);
  barrier('red', 'paint', -3.8, 10.4, 0.3);
  barrier('blue', 'paint', 4.2, -0.6, -0.25);
  barrier('blue', 'paint', 11.8, 3.2, 1.2);
  barrier('concreteLt', 'paintY', -11.9, 6.3, 0.12);
  barrier('concreteLt', 'paintY', 12.1, 8.4, -0.12);
  barrel('red', 'metalDark', 3.6, 10.6);
  barrel('blue', 'metalDark', 4.24, 10.3);
  barrel('yellow', 'metalDark', -2.2, -2.6);
  barrel('red', 'metalDark', 12.6, -1.4);
  barrel('blue', 'metalDark', -12.1, 10.2);
  barrel('yellow', 'metalDark', 15.0, 4.6);
  tireStack(-12.4, 2.6);
  tireStack(12.6, 11.2);
  tireStack(10.9, 11.9);
  lampPost(-14.6, -3.6, 'lamp', true, { color: 0xffe6c4, intensity: 16, distance: 22 });
  lampPost(14.6, -3.6, 'lamp', true, { color: 0xffe6c4, intensity: 16, distance: 22 });

  // ---- East side: parkour gym (x 15..24, z 5..19) ----
  solid('wallDark', 17.6, 16.4, 3.0, 2.6, 0.45);
  box('neonCyan', 17.6, 0.48, 15.08, 3.0, 0.06, 0.08);
  solid('wall', 20.4, 15.0, 2.6, 2.4, 0.9);
  box('neonCyan', 20.4, 0.93, 13.78, 2.6, 0.06, 0.08);
  solid('wallDark', 18.8, 11.8, 2.4, 2.4, 1.35);
  box('neonPink', 18.8, 1.38, 10.58, 2.4, 0.06, 0.08);
  solid('roof', 16.2, 12.6, 2.2, 2.2, 0.9);
  solid('wall', 22.0, 9.2, 2.2, 2.7, 0.45);
  box('neonPink', 22.0, 0.48, 7.83, 2.2, 0.06, 0.08);
  const pads = [
    { x: 17.6, z: 16.4, w: 3.0, d: 2.6, h: 0.45 },
    { x: 20.4, z: 15.0, w: 2.6, d: 2.4, h: 0.9 },
    { x: 18.8, z: 11.8, w: 2.4, d: 2.4, h: 1.35 },
    { x: 16.2, z: 12.6, w: 2.2, d: 2.2, h: 0.9 },
    { x: 22.0, z: 9.2, w: 2.2, d: 2.7, h: 0.45 },
  ];
  for (const p of pads) {
    box('wallDark', p.x, 0.1, p.z + p.d / 2 + 0.012, p.w + 0.04, 0.2, 0.03);
    box('paintY', p.x, p.h - 0.09, p.z + p.d / 2 + 0.014, p.w * 0.9, 0.07, 0.03);
    box('paintY', p.x, p.h - 0.09, p.z - p.d / 2 - 0.014, p.w * 0.9, 0.07, 0.03);
    box('paintY', p.x - p.w / 2 - 0.014, p.h - 0.09, p.z, 0.03, 0.07, p.d * 0.9);
    box('paintY', p.x + p.w / 2 + 0.014, p.h - 0.09, p.z, 0.03, 0.07, p.d * 0.9);
  }
  lampPost(22.8, 18.6, 'lamp', true, { color: 0xffe6c4, intensity: 13, distance: 18 });

  // ---- West side: CQB shacks (x -23..-15, z 5..19) ----
  // Shack A.
  solid('wood', -20, 6.6, 4.2, 0.3, 2.3);
  solid('wood', -21.25, 11.5, 1.5, 0.3, 2.3);
  solid('wood', -18.85, 11.5, 1.9, 0.3, 2.3);
  solid('woodDark', -22, 9.05, 0.3, 5.2, 2.3);
  solid('woodDark', -18, 7.45, 0.3, 1.6, 2.3);
  solid('woodDark', -18, 10.5, 0.3, 1.7, 2.3);
  box('roof', -20, 2.36, 9.05, 4.6, 0.14, 5.6);
  box('roofLt', -20, 2.45, 6.26, 4.7, 0.12, 0.12);
  box('roofLt', -20, 2.45, 11.84, 4.7, 0.12, 0.12);
  for (const z of [7.2, 8.4, 9.6, 10.8]) box('metalDark', -20, 2.455, z, 4.5, 0.04, 0.08);
  box('woodDark', -20, 0.22, 6.43, 4.2, 0.44, 0.06);
  box('wallDark', -20.95, 1.48, 6.4, 1.1, 0.72, 0.05);
  box('glass', -20.95, 1.48, 6.37, 0.95, 0.62, 0.05);
  box('woodDark', -18.95, 1.06, 6.37, 1.0, 2.12, 0.06);
  box('metalDark', -18.55, 1.08, 6.33, 0.08, 0.16, 0.05);
  box('neonCyan', -20, 2.26, 6.34, 3.2, 0.07, 0.06);
  crate('crate', 'crateDark', -21.1, 8.2, 0.85);
  // Shack B.
  solid('woodDark', -20.2, 12.6, 4.0, 0.3, 2.3);
  solid('woodDark', -20.2, 17.4, 4.0, 0.3, 2.3);
  solid('wood', -22.2, 15, 0.3, 4.7, 2.3);
  solid('wood', -18.2, 13.6, 0.3, 1.7, 2.3);
  solid('wood', -18.2, 16.3, 0.3, 1.7, 2.3);
  box('roof', -20.2, 2.36, 15, 4.4, 0.14, 5.0);
  box('roofLt', -20.2, 2.45, 12.52, 4.5, 0.12, 0.12);
  box('roofLt', -20.2, 2.45, 17.48, 4.5, 0.12, 0.12);
  for (const z of [13.2, 14.2, 15.2, 16.2]) box('metalDark', -20.2, 2.455, z, 4.3, 0.04, 0.08);
  box('woodDark', -20.2, 0.22, 17.57, 4.0, 0.44, 0.06);
  box('wallDark', -19.05, 1.48, 17.6, 1.1, 0.72, 0.05);
  box('glass', -19.05, 1.48, 17.63, 0.95, 0.62, 0.05);
  box('woodDark', -21.15, 1.06, 17.63, 1.0, 2.12, 0.06);
  box('metalDark', -20.75, 1.08, 17.67, 0.08, 0.16, 0.05);
  box('neonPink', -20.2, 2.26, 17.66, 3.0, 0.07, 0.06);
  barrel('red', 'metalDark', -21.2, 16.4);
  crate('crate', 'crateDark', -16.6, 17.8, 0.9, 0, 0.25);
  barrel('blue', 'metalDark', -16.5, 12.4);
  lampPost(-14.6, 18.6, 'lamp', true, { color: 0xffe6c4, intensity: 13, distance: 18 });

  // ---- South: spawn staging gate and supply crates ----
  for (const s of [-1, 1]) {
    solid('metalDark', s * 6.1, 24.9, 0.24, 0.24, 4.5);
    box('wallDark', s * 6.1, 0.12, 24.9, 0.55, 0.24, 0.55);
    box('metal', s * 6.1, 1.1, 24.9, 0.3, 0.08, 0.3);
  }
  box('metalDark', 0, 4.55, 24.9, 12.6, 0.2, 0.24);
  box('metal', 0, 4.3, 24.9, 12.2, 0.08, 0.12);
  box('wallDark', 0, 4.1, 24.88, 6.0, 1.0, 0.12);
  addSign('DEPLOY', 0, 4.1, 24.81, 5.6, 0.8, Math.PI, { w: 512, h: 128, bg: '#20242a', fg: '#ffd27a', border: '#ffb257' });
  for (const s of [-1, 1]) box('lamp', s * 2.4, 4.42, 24.7, 0.7, 0.08, 0.18);
  k.lights.push({ x: 0, y: 4.3, z: 24.2, color: 0xffe2b8, intensity: 14, distance: 22 });
  crate('crate', 'crateDark', -8.1, 21.9, 1.05, 0, 0.25);
  crate('crate', 'crateDark', -7.0, 22.3, 0.8, 0, -0.3);
  crate('woodDark', 'crateDark', 8.2, 22.0, 1.0, 0, 0.15);
  crate('crate', 'crateDark', 9.3, 21.8, 0.8, 0, -0.25);
  barrel('yellow', 'metalDark', -9.4, 22.2);
  barrel('red', 'metalDark', 10.4, 22.4);

  // ---- Wall signs ----
  addSign('PARKOUR', 25.65, 2.5, 12, 4.2, 0.8, -Math.PI / 2, { w: 512, h: 128, bg: '#20242a', fg: '#7fe6ff', border: '#52d6ff' });
  addSign('CQB', -25.65, 2.5, 11, 2.6, 0.7, Math.PI / 2, { w: 512, h: 128, bg: '#20242a', fg: '#ff9fc8', border: '#ff5a9e' });
  // Framed window bands set into the perimeter walls.
  box('wallDark', 25.77, 1.9, 19, 0.08, 1.25, 5.4);
  for (let i = 0; i < 3; i++) box('glass', 25.72, 1.9, 17.4 + i * 1.6, 0.04, 0.85, 1.3);
  box('wallDark', -25.77, 1.9, 21, 0.08, 1.25, 4.2);
  for (let i = 0; i < 2; i++) box('glass', -25.72, 1.9, 20.1 + i * 1.8, 0.04, 0.85, 1.5);
  box('wallDark', 0, 1.9, 25.77, 8.6, 1.25, 0.08);
  for (let i = 0; i < 4; i++) box('glass', -3.0 + i * 2.0, 1.9, 25.72, 1.7, 0.85, 0.04);

  // ---- Skyline outside the walls: varied blocks with warm lit windows ----
  const skyBlocks = [
    ['skyDark', -40, -43, 16, 13, 13],
    ['sky', -22, -47, 13, 10, 10],
    ['sky', 12, -46, 18, 17, 12],
    ['skyDark', 37, -43, 16, 14, 12],
    ['skyDark', 45, -4, 13, 15, 22],
    ['sky', 43, 22, 12, 11, 16],
    ['sky', -46, 4, 15, 14, 20],
    ['skyDark', -43, 34, 14, 12, 13],
    ['skyDark', 12, 45, 24, 12, 12],
    ['sky', -15, 46, 18, 15, 12],
  ];
  for (const [key, x, z, w, h, d] of skyBlocks) {
    box(key, x, h / 2, z, w, h, d, 0, true);
    box('skyDark', x, h + 0.3, z, w + 0.6, 0.6, d + 0.6, 0, true);
    const towardZ = Math.abs(z) > Math.abs(x);
    const floors = Math.max(2, Math.floor((h - 2.6) / 2.8));
    for (let f = 0; f < floors; f++) {
      const y = 2.6 + f * 2.8;
      if (y > h - 1.2) break;
      if (towardZ) {
        const faceZ = z < 0 ? z + d / 2 + 0.03 : z - d / 2 - 0.03;
        const n = Math.max(1, Math.floor(w / 3.2));
        for (let i = 0; i < n; i++) {
          if ((i + f) % 3 === 1) continue;
          const wx = x - w / 2 + (i + 0.5) * (w / n);
          box('lamp', wx, y, faceZ, 1.2, 0.42, 0.06, 0, true);
        }
      } else {
        const faceX = x < 0 ? x + w / 2 + 0.03 : x - w / 2 - 0.03;
        const n = Math.max(1, Math.floor(d / 3.2));
        for (let i = 0; i < n; i++) {
          if ((i + f) % 3 === 1) continue;
          const wz = z - d / 2 + (i + 0.5) * (d / n);
          box('lamp', faceX, y, wz, 0.06, 0.42, 1.2, 0, true);
        }
      }
    }
  }
  cyl('skyDark', -40, 14.2, -43, 1.5, 2.2, 10, 0, 0, true);
  box('metalDark', 12, 18.3, -46, 0.14, 2.6, 0.14, 0, true);
  box('paintR', 12, 19.7, -46, 0.22, 0.22, 0.22, 0, true);
  box('metalDark', -46, 16.1, 4, 0.16, 4.2, 0.16, 0, true);
  box('metalDark', 43, 12.7, 22, 0.14, 3.4, 0.14, 0, true);

  const enemySpawns = [
    { x: -14, z: 2, patrol: [[-14, 2], [-12, -2], [-16, -1]] },
    { x: -8, z: 0.6, patrol: [[-8, 0.6], [-5, 2.2], [-9.6, 3.4]] },
    { x: 8, z: 0.2, patrol: [[8, 0.2], [5.6, 3.2], [10, 4.6]] },
    { x: 14, z: 1.6, patrol: [[14, 1.6], [12.2, -2.2], [15.6, 5.2]] },
    { x: -12.6, z: 13.8, patrol: [[-12.6, 13.8], [-15.4, 14.2], [-13.4, 17.4]] },
    { x: -9, z: 18.2, patrol: [[-9, 18.2], [-5.4, 19.6], [-11, 21.4]] },
    { x: 9, z: 18.4, patrol: [[9, 18.4], [5.4, 20.2], [11.6, 19.6]] },
    { x: 13.2, z: 7.4, patrol: [[13.2, 7.4], [14.6, 10.6], [13.8, 4.2]] },
    { x: 0, z: 13.4, patrol: [[0, 13.4], [2.6, 15.6], [-2.6, 15.8]] },
    { x: -4.6, z: 4.8, patrol: [[-4.6, 4.8], [-3.2, 6.8], [-5.4, 7.2]] },
    { x: 4.8, z: 4.4, patrol: [[4.8, 4.4], [3.2, 6.6], [5.2, 7.2]] },
    { x: 20.2, z: 20.8, patrol: [[20.2, 20.8], [17.4, 21.6], [22.4, 19.2]] },
    { x: -20.4, z: 21.2, patrol: [[-20.4, 21.2], [-17.4, 20.2], [-22.4, 19.4]] },
    { x: 10.4, z: -3.4, patrol: [[10.4, -3.4], [13.4, -4.4], [8.2, -2.6]] },
    { x: -10.6, z: -3.4, patrol: [[-10.6, -3.4], [-13.6, -4.4], [-8.2, -2.6]] },
    { x: 0, z: -2.8, patrol: [[0, -2.8], [2.2, -2.2], [-2.2, -2.2]] },
    { x: 15.6, z: 21.6, patrol: [[15.6, 21.6], [12.6, 22.4], [18.4, 22.4]] },
    { x: -13.4, z: 9.6, patrol: [[-13.4, 9.6], [-11.6, 11.4], [-14.6, 11.2]] },
    { x: 14.4, z: 15.6, patrol: [[14.4, 15.6], [13.4, 18.4], [15.2, 13.6]] },
    { x: 0, z: 24.2, patrol: [[0, 24.2], [-4.4, 24.4], [4.4, 24.4]] },
  ];

  return k.finish({
    id: 'sandbox', name: 'Sandbox Yard', spawn: { x: 0, z: 20.6 },
    enemySpawns, enemyCount: 6,
    fog: { color: 0xc2cedb, density: 0.0032 },
    sunIntensity: 3.3, sunColor: 0xffedc9, skyExposure: 1.0, sky: 'day', ambient: 'dust', exposure: 1.04,
    hemi: { sky: 0xbcd2f4, ground: 0x6b5c4a, intensity: 0.94 },
    fill: { color: 0x9fb8ff, intensity: 0.52 },
  });
}

/* ------------------------------------------------------------------ */
/* Battlefield: big open war map (108 x 108 m) with hills, buildings,  */
/* cover, two bases and three capture flags (A, B, C).                 */
/* ------------------------------------------------------------------ */
const BF_HALF = 54;
const BF_FLATS = [
  [0, 44, 12], [0, -44, 12],
  [-30, 0, 9], [0, 0, 10], [30, 0, 9],
  [-13, -13, 9], [13, -13, 9], [13, 13, 9], [-13, 13, 9],
];
const BF_HILLS = [
  [-40, -38, 5.2, 15], [40, -38, 5.6, 16], [-40, 38, 4.6, 14], [40, 38, 5.0, 15],
  [-47, -14, 3.2, 9], [47, -14, 3.4, 9], [-47, 16, 3.0, 9], [47, 16, 3.2, 9],
  [-22, -46, 2.6, 9], [22, -46, 2.8, 9], [-22, 46, 2.4, 9], [22, 46, 2.6, 9],
];
function bfGround(x, z) {
  let h = 0;
  for (const [hx, hz, hh, hr] of BF_HILLS) {
    const d2 = (x - hx) * (x - hx) + (z - hz) * (z - hz);
    h += hh * Math.exp(-d2 / (hr * hr) * 1.6);
  }
  let flat = 1;
  for (const [fx, fz, fr] of BF_FLATS) {
    const d = Math.hypot(x - fx, z - fz);
    flat = Math.min(flat, Math.max(0, Math.min(1, (d - fr) / 5)));
  }
  // Keep the central valley level so buildings and bots sit on flat ground.
  const valley = Math.max(Math.abs(x) / 34, Math.abs(z) / 30);
  flat = Math.min(flat, Math.max(0, Math.min(1, (valley - 0.82) / 0.3)));
  return h * flat;
}

function buildBattlefield() {
  const k = makeKit({
    grass: new THREE.MeshStandardMaterial({ color: 0x5f7a3e, roughness: 0.95 }),
    grassDark: new THREE.MeshStandardMaterial({ color: 0x4a6332, roughness: 0.95 }),
    dirt: new THREE.MeshStandardMaterial({ color: 0x8a6f4a, roughness: 0.94 }),
    road: new THREE.MeshStandardMaterial({ color: 0x9a8462, roughness: 0.92 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xc9bda6, roughness: 0.9 }),
    wallDark: new THREE.MeshStandardMaterial({ color: 0x6b5a48, roughness: 0.88 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.92 }),
    stoneDark: new THREE.MeshStandardMaterial({ color: 0x5f5d58, roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x8a3f2e, roughness: 0.86 }),
    roofDark: new THREE.MeshStandardMaterial({ color: 0x5a3a2c, roughness: 0.88 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x8a6238, roughness: 0.86 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x4e3420, roughness: 0.88 }),
    crate: new THREE.MeshStandardMaterial({ color: 0x7a6a3c, roughness: 0.86 }),
    crateDark: new THREE.MeshStandardMaterial({ color: 0x4a4024, roughness: 0.88 }),
    sandbag: new THREE.MeshStandardMaterial({ color: 0xb9a67c, roughness: 0.92 }),
    sandbagDark: new THREE.MeshStandardMaterial({ color: 0x8f7f5c, roughness: 0.92 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8a94a0, roughness: 0.4, metalness: 0.75 }),
    metalDark: new THREE.MeshStandardMaterial({ color: 0x2c333d, roughness: 0.45, metalness: 0.8 }),
    red: new THREE.MeshStandardMaterial({ color: 0xb8402f, roughness: 0.55, metalness: 0.25 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x3562a8, roughness: 0.5, metalness: 0.35 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.6 }),
    containerBlue: new THREE.MeshStandardMaterial({ color: 0x2f5f8a, roughness: 0.55, metalness: 0.35 }),
    containerRed: new THREE.MeshStandardMaterial({ color: 0x9a3a2c, roughness: 0.55, metalness: 0.35 }),
    containerGreen: new THREE.MeshStandardMaterial({ color: 0x3f6a45, roughness: 0.55, metalness: 0.35 }),
    tree: new THREE.MeshStandardMaterial({ color: 0x3f6a35, roughness: 0.92 }),
    treeDark: new THREE.MeshStandardMaterial({ color: 0x2f5228, roughness: 0.92 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x5a4028, roughness: 0.9 }),
    rock: new THREE.MeshStandardMaterial({ color: 0x7d7a74, roughness: 0.94 }),
    tent: new THREE.MeshStandardMaterial({ color: 0x6f7a52, roughness: 0.9 }),
    tentDark: new THREE.MeshStandardMaterial({ color: 0x4f5a3a, roughness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x2a3442, roughness: 0.25, metalness: 0.2, emissive: 0xffc47a, emissiveIntensity: 0.9 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff0d0, roughness: 0.4, emissive: 0xffe2b0, emissiveIntensity: 2.4 }),
    sky: new THREE.MeshStandardMaterial({ color: 0x9fb0c4, roughness: 1.0 }),
    skyDark: new THREE.MeshStandardMaterial({ color: 0x7a8ca0, roughness: 1.0 }),
  }, { half: BF_HALF, cell: 0.5, groundFn: bfGround, scatter: false });
  const { box, boxR, cyl, cone, plane, sphere, solid, addSign, crate, barrel, container } = k;
  const rnd = mulberry(90210);

  // Ground: displaced grass mesh that follows the hills.
  const gGeo = new THREE.PlaneGeometry(BF_HALF * 2, BF_HALF * 2, 72, 72);
  gGeo.rotateX(-Math.PI / 2);
  const gp = gGeo.attributes.position;
  for (let i = 0; i < gp.count; i++) gp.setY(i, bfGround(gp.getX(i), gp.getZ(i)));
  gGeo.computeVertexNormals();
  worldUV(gGeo, 0.25);
  const gMesh = new THREE.Mesh(gGeo, k.mats.grass);
  gMesh.receiveShadow = true;
  gMesh.name = 'battlefield_ground';
  k.group.add(gMesh);

  // Dirt roads: east-west through all three flags, north-south between the bases.
  plane('road', 0, 0.03, 0, 104, 5.5);
  plane('road', 0, 0.035, 0, 5.5, 104);
  for (let i = -48; i <= 48; i += 8) {
    plane('dirt', i, 0.028, 0, 1.2, 6.4);
    plane('dirt', 0, 0.032, i, 6.4, 1.2);
  }

  function tree(x, z, h = 6) {
    const gy = bfGround(x, z);
    cyl('trunk', x, gy + h * 0.28, z, 0.22, h * 0.56, 7);
    cone('tree', x, gy + h * 0.66, z, h * 0.3, h * 0.5, 8);
    cone('treeDark', x, gy + h * 0.9, z, h * 0.2, h * 0.36, 8);
    k.solids.push({ x, z, w: 0.6, d: 0.6, top: gy + h * 0.5, base: gy });
  }
  function rock(x, z, r = 1.2) {
    const gy = bfGround(x, z);
    sphere('rock', x, gy + r * 0.45, z, r, 7);
    k.solids.push({ x, z, w: r * 1.6, d: r * 1.6, top: gy + r * 1.1, base: gy });
  }
  function sandbags(x, z, len, alongX = true, h = 1.0) {
    const w = alongX ? len : 0.7, d = alongX ? 0.7 : len;
    solid('sandbag', x, z, w, d, h);
    const n = Math.max(1, Math.round(len / 0.9));
    for (let i = 0; i < n; i++) {
      const o = -len / 2 + (i + 0.5) * (len / n);
      if (alongX) box('sandbagDark', x + o, h + 0.14, z, len / n - 0.08, 0.28, 0.62);
      else box('sandbagDark', x, h + 0.14, z + o, 0.62, 0.28, len / n - 0.08);
    }
  }
  function house(x, z, w, d, h, opts = {}) {
    const wallKey = opts.wall || 'wall', roofKey = opts.roof || 'roof', door = opts.door || 'south';
    const t = 0.36, dw = 1.9, dh = 2.25;
    const seg = (cx, cz, sw, sd, sh = h) => solid(wallKey, cx, cz, sw, sd, sh);
    for (const [side, wz] of [['north', z - d / 2 + t / 2], ['south', z + d / 2 - t / 2]]) {
      if (opts.skip === side) continue;
      if (door === side) {
        const left = (w - dw) / 2;
        seg(x - w / 2 + left / 2, wz, left, t);
        seg(x + w / 2 - left / 2, wz, left, t);
        box(wallKey, x, h - (h - dh) / 2, wz, dw, h - dh, t);
      } else seg(x, wz, w, t);
    }
    for (const [side, wx] of [['west', x - w / 2 + t / 2], ['east', x + w / 2 - t / 2]]) {
      if (opts.skip === side) continue;
      if (door === side) {
        const left = (d - dw) / 2;
        seg(wx, z - d / 2 + left / 2, t, left);
        seg(wx, z + d / 2 - left / 2, t, left);
        box(wallKey, wx, h - (h - dh) / 2, z, t, h - dh, dw);
      } else seg(wx, z, t, d);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('woodDark', x + sx * (w / 2 - 0.1), h / 2, z + sz * (d / 2 - 0.1), 0.3, h + 0.1, 0.3);
    const rh = opts.roofH || 1.5;
    const slope = Math.atan2(rh, d / 2);
    const slab = Math.hypot(d / 2, rh) + 0.25;
    boxR(roofKey, x, h + rh / 2, z - d / 4, w + 0.7, 0.16, slab, 0, -slope, 0);
    boxR(roofKey, x, h + rh / 2, z + d / 4, w + 0.7, 0.16, slab, 0, slope, 0);
    box('roofDark', x, h + rh, z, w + 0.8, 0.14, 0.3);
    box(wallKey, x - w / 2 + t / 2, h + rh * 0.3, z, t, rh * 0.6, d * 0.5);
    box(wallKey, x + w / 2 - t / 2, h + rh * 0.3, z, t, rh * 0.6, d * 0.5);
    for (const sx of [-1, 1]) {
      box('glass', x + sx * w * 0.28, h * 0.62, z + d / 2 + 0.02, 1.0, 0.9, 0.06);
      box('glass', x + sx * w * 0.28, h * 0.62, z - d / 2 - 0.02, 1.0, 0.9, 0.06);
    }
  }
  function bunker(x, z, s) {
    const w = 4.6, d = 3.6, h = 1.9, t = 0.45;
    solid('stone', x, z + s * (d / 2 - t / 2), w, t, h);
    solid('stone', x - w / 2 + t / 2, z, t, d, h);
    solid('stone', x + w / 2 - t / 2, z, t, d, h);
    box('stoneDark', x, h + 0.1, z, w + 0.3, 0.22, d + 0.3);
    box('stoneDark', x, 0.1, z, w, 0.2, d);
    box('stoneDark', x, 1.25, z - s * (d / 2 - t / 2), w * 0.6, 0.3, 0.06);
  }
  function tent(x, z) {
    boxR('tent', x, 1.0, z - 1.0, 4.2, 0.12, 2.6, 0, -0.62, 0);
    boxR('tent', x, 1.0, z + 1.0, 4.2, 0.12, 2.6, 0, 0.62, 0);
    box('tentDark', x, 2.1, z, 4.3, 0.12, 0.2);
    for (const sx of [-1, 1]) cyl('woodDark', x + sx * 2.0, 1.05, z, 0.06, 2.1, 6);
    k.solids.push({ x, z, w: 4.2, d: 2.6, top: 1.6, base: 0 });
  }
  function watchtower(x, z) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) solid('woodDark', x + sx * 1.5, z + sz * 1.5, 0.3, 0.3, 3.4);
    box('wood', x, 3.5, z, 4.0, 0.22, 4.0);
    for (const [dx, dz, w, d] of [[0, -1.9, 3.8, 0.12], [0, 1.9, 3.8, 0.12], [-1.9, 0, 0.12, 3.8], [1.9, 0, 0.12, 3.8]]) box('woodDark', x + dx, 4.2, z + dz, w, 0.9, d);
    boxR('roofDark', x, 5.9, z - 1.1, 4.4, 0.14, 2.6, 0, -0.5, 0);
    boxR('roofDark', x, 5.9, z + 1.1, 4.4, 0.14, 2.6, 0, 0.5, 0);
    for (let i = 0; i < 6; i++) box('woodDark', x + 2.05, 0.4 + i * 0.55, z, 0.5, 0.08, 0.08);
    box('woodDark', x + 1.85, 1.8, z, 0.08, 3.6, 0.08);
    box('woodDark', x + 2.25, 1.8, z, 0.08, 3.6, 0.08);
  }

  // ---- Capture flags A, B, C ----
  function captureFlag(id, x, z) {
    const gy = bfGround(x, z);
    cyl('stone', x, gy + 0.18, z, 1.1, 0.36, 14);
    cyl('metal', x, gy + 3.3, z, 0.09, 6.6, 8);
    sphere('yellow', x, gy + 6.7, z, 0.17, 8);
    sandbags(x - 3.4, z - 2.6, 2.6, true);
    sandbags(x + 3.4, z + 2.6, 2.6, true);
    sandbags(x - 2.6, z + 3.4, 2.6, false);
    sandbags(x + 2.6, z - 3.4, 2.6, false);
    const clothMat = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, roughness: 0.85, side: THREE.DoubleSide });
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.4), clothMat);
    cloth.position.set(x + 1.25, gy + 5.7, z);
    cloth.name = `bf_flag_${id}`;
    k.group.add(cloth);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xcfd3d8, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(5.5, 6.0, 48), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, gy + 0.07, z);
    k.group.add(ring);
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xcfd3d8, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 16, 10, 1, true), beaconMat);
    beacon.position.set(x, gy + 8, z);
    k.group.add(beacon);
    return { id, x, z, y: gy, r: 6.0, cloth, clothMat, ring, ringMat, beacon, beaconMat };
  }
  const flags = [captureFlag('A', -30, 0), captureFlag('B', 0, 0), captureFlag('C', 30, 0)];

  // ---- Bases: blue in the south, red in the north ----
  function baseCamp(team, zc) {
    const s = team === 'blue' ? 1 : -1;
    const z = zc;
    cyl('metal', 6, 3.4, z + s * 2, 0.09, 6.8, 8);
    const flagMat = new THREE.MeshStandardMaterial({ color: team === 'blue' ? 0x2f6fe0 : 0xe03a2f, roughness: 0.8, side: THREE.DoubleSide });
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.3), flagMat);
    flag.position.set(7.15, 6.0, z + s * 2);
    k.group.add(flag);
    sandbags(-7.6, z - s * 6, 3.6, true);
    sandbags(0, z - s * 7, 4.2, true);
    sandbags(7.6, z - s * 6, 3.6, true);
    bunker(-9, z + s * 2, s);
    tent(9, z + s * 2);
    crate('crate', 'crateDark', 2.5, z + s * 1.5, 1.1, 0, 0.2);
    crate('crate', 'crateDark', 3.8, z + s * 2.2, 0.9, 0, -0.3);
    barrel('red', 'metalDark', -1.6, z + s * 4.2);
    barrel('blue', 'metalDark', -2.2, z + s * 3.6);
    addSign(team === 'blue' ? 'BLUE BASE' : 'RED BASE', 0, 3.2, z - s * 9.5, 5.0, 1.1, s > 0 ? Math.PI : 0, { w: 512, h: 128, bg: team === 'blue' ? '#12233f' : '#3a1410', fg: '#ffffff', border: team === 'blue' ? '#4f8cff' : '#ff5a4a' });
    cyl('woodDark', -2.2, 1.6, z - s * 9.6, 0.1, 3.2, 6);
    cyl('woodDark', 2.2, 1.6, z - s * 9.6, 0.1, 3.2, 6);
  }
  baseCamp('blue', 44);
  baseCamp('red', -44);

  // ---- Buildings ----
  house(-13, -13, 8, 6, 3.2, { door: 'south' });
  house(13, -13, 9, 6.5, 3.6, { door: 'south', roof: 'roofDark' });
  house(13, 13, 9, 7, 3.8, { door: 'north', wall: 'wallDark' });
  house(-13, 13, 7, 6, 2.6, { door: 'north', skip: 'east', roof: 'roofDark' });
  box('stone', -10.4, 0.5, 16.6, 1.4, 1.0, 1.2, 0.4);
  box('stoneDark', -15.6, 0.4, 15.4, 1.0, 0.8, 1.0, -0.3);
  watchtower(0, -18);
  bunker(-30, -8, -1);
  bunker(30, 8, 1);

  // ---- Cover: containers, sandbags, crates, barrels, rocks ----
  container('containerBlue', 'metalDark', -21, -6, 6, 2.6, 2.6);
  container('containerRed', 'metalDark', 21, 6, 6, 2.6, 2.6);
  container('containerGreen', 'metalDark', -21, 6, 2.6, 5, 2.6);
  container('containerGreen', 'metalDark', 21, -6, 2.6, 5, 2.6);
  sandbags(-8, 20, 4.2, true);
  sandbags(8, -20, 4.2, true);
  sandbags(-10, -4, 3.6, false);
  sandbags(10, 4, 3.6, false);
  sandbags(-24, 14, 4.2, true);
  sandbags(24, -14, 4.2, true);
  sandbags(-24, -14, 4.2, true);
  sandbags(24, 14, 4.2, true);
  sandbags(-6, -26, 4.2, true);
  sandbags(6, 26, 4.2, true);
  for (const [x, z, s, ry] of [[-8, -8, 1.1, 0.2], [-7, -9.2, 0.9, -0.3], [8, -8, 1.1, 0.1], [9.2, -9, 0.9, 0.4], [8, 8, 1.1, -0.2], [9.2, 9.2, 0.9, 0.3], [-8, 8, 1.1, 0.1], [-9.2, 9, 0.9, -0.4], [-17, 0, 1.0, 0.2], [17, 0, 1.0, -0.2]]) crate('crate', 'crateDark', x, z, s, 0, ry);
  for (const [x, z] of [[-6.2, -7.4], [6.2, 7.4], [-16, 2], [16, -2], [-22, -10], [22, 10], [-2, 28], [2, -28]]) barrel(rnd() < 0.5 ? 'red' : 'blue', 'metalDark', x, z);
  for (const [x, z, r] of [[-28, -18, 1.3], [28, 18, 1.4], [-28, 18, 1.2], [28, -18, 1.3], [-6, -30, 1.1], [6, 30, 1.2], [-36, 8, 1.5], [36, -8, 1.4], [-38, -8, 1.3], [38, 8, 1.5]]) rock(x, z, r);
  for (const [x, z, h] of [[-26, -26, 6.5], [26, -26, 7], [-26, 26, 6], [26, 26, 6.8], [-38, 12, 6.2], [38, -12, 6.4], [-10, 32, 6], [10, -32, 6.6], [-34, -24, 7], [34, 24, 6.5], [-44, 30, 7], [44, -30, 7]]) tree(x, z, h);
  // Tree and rock ring on the hills around the map edge.
  for (let i = 0; i < 54; i++) {
    const a = (i / 54) * Math.PI * 2 + rnd() * 0.08;
    const r = 49 + rnd() * 4;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x) < 7 || Math.abs(z) < 7) continue;
    if (rnd() < 0.72) tree(x, z, 5.5 + rnd() * 2.6);
    else rock(x, z, 1.0 + rnd() * 0.8);
  }
  // ---- Gun pickups: on crates and tables around the map ----
  const pickupSpots = [
    { x: 3, z: 37, def: 18, crate: true },
    { x: -3, z: -37, def: 30, crate: true },
    { x: -26, z: 4, def: 29, crate: false },
    { x: -34, z: -4, def: 23, crate: true },
    { x: 4, z: -5, def: 32, crate: true },
    { x: -4, z: 6, def: 41, crate: false },
    { x: 26, z: -4, def: 35, crate: false },
    { x: 34, z: 4, def: 20, crate: true },
    { x: -16, z: 22, def: 13, crate: true },
    { x: 16, z: -22, def: 38, crate: true },
    { x: -18, z: -22, def: 30, crate: false },
    { x: 18, z: 22, def: 23, crate: false },
  ];
  const pickups = pickupSpots.map((p) => {
    if (p.crate) crate('crate', 'crateDark', p.x, p.z, 1.1, 0, 0.15);
    else {
      solid('wood', p.x, p.z, 1.6, 0.8, 0.85);
      box('woodDark', p.x, 0.88, p.z, 1.7, 0.07, 0.9);
    }
    return { x: p.x, z: p.z, y: p.crate ? 1.32 : 1.06, def: p.def, crate: p.crate };
  });

  return k.finish({
    id: 'battlefield', name: 'Battlefield', spawn: { x: 0, z: 47 },
    enemySpawns: [], enemyCount: 0,
    flags, pickups,
    blueSpawns: [[0, 47], [-4, 48], [4, 48], [-14, 47], [14, 47]],
    redSpawns: [[0, -47], [-4, -48], [4, -48], [-14, -47], [14, -47], [-9, -49], [9, -49], [0, -50]],
    fog: { color: 0xbccbd9, density: 0.0026 },
    sunIntensity: 3.4, sunColor: 0xfff2dc, skyExposure: 1.0, sky: 'day', ambient: 'dust', exposure: 1.02,
    hemi: { sky: 0xbfd4ff, ground: 0x6a5a48, intensity: 0.86 },
    fill: { color: 0x9fb8ff, intensity: 0.5 },
  });
}

/* ------------------------------------------------------------------ */
/* Miku Landia: teal, pink and white castle world (secret Miku map)    */
/* Big castle with gate, towers, courtyard and palace hall. Giant      */
/* twin-tails, music notes, stars, hearts, speakers and two stages.    */
/* ------------------------------------------------------------------ */
function buildMikuLandia() {
  const k = makeKit({
    grass: new THREE.MeshStandardMaterial({ color: 0xa9eadf, roughness: 0.94 }),
    path: new THREE.MeshStandardMaterial({ color: 0xfbf4fa, roughness: 0.86 }),
    pinkPath: new THREE.MeshStandardMaterial({ color: 0xffc1dd, roughness: 0.84 }),
    tealPath: new THREE.MeshStandardMaterial({ color: 0x7fe0d6, roughness: 0.82 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xfbf6fb, roughness: 0.78 }),
    wallShade: new THREE.MeshStandardMaterial({ color: 0xe6d7e6, roughness: 0.84 }),
    teal: new THREE.MeshStandardMaterial({ color: 0x2fc4ba, metalness: 0.28, roughness: 0.42, emissive: 0x0b3431, emissiveIntensity: 0.32 }),
    tealDark: new THREE.MeshStandardMaterial({ color: 0x1a8284, metalness: 0.32, roughness: 0.45, emissive: 0x062220, emissiveIntensity: 0.28 }),
    tealLight: new THREE.MeshStandardMaterial({ color: 0x8ff0e5, metalness: 0.1, roughness: 0.35, emissive: 0x2fc4ba, emissiveIntensity: 0.7 }),
    pink: new THREE.MeshStandardMaterial({ color: 0xff8fc0, metalness: 0.12, roughness: 0.5, emissive: 0xc2356f, emissiveIntensity: 0.35 }),
    pinkDark: new THREE.MeshStandardMaterial({ color: 0xe0559b, metalness: 0.18, roughness: 0.48, emissive: 0x7a1c48, emissiveIntensity: 0.35 }),
    neonPink: new THREE.MeshStandardMaterial({ color: 0xffa6d2, roughness: 0.45, emissive: 0xff4f9e, emissiveIntensity: 1.9 }),
    neonTeal: new THREE.MeshStandardMaterial({ color: 0x9ff8ef, roughness: 0.45, emissive: 0x2fd6c8, emissiveIntensity: 1.9 }),
    white: new THREE.MeshStandardMaterial({ color: 0xfdfbf7, roughness: 0.62 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1b242c, roughness: 0.6, metalness: 0.35 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x33424c, roughness: 0.42, metalness: 0.72 }),
    stage: new THREE.MeshStandardMaterial({ color: 0x3b2f57, roughness: 0.62, metalness: 0.12 }),
    water: new THREE.MeshStandardMaterial({ color: 0x5fe0da, roughness: 0.18, metalness: 0.15, emissive: 0x1f8f89, emissiveIntensity: 0.35 }),
    bush: new THREE.MeshStandardMaterial({ color: 0x39b9a8, roughness: 0.8 }),
    skyMint: new THREE.MeshStandardMaterial({ color: 0xa8e6da, roughness: 1.0 }),
    skyPink: new THREE.MeshStandardMaterial({ color: 0xffc4dd, roughness: 1.0 }),
    cloud: new THREE.MeshStandardMaterial({ color: 0xfff8fd, roughness: 1.0 }),
  });
  const { box, boxR, cyl, cone, plane, sphere, disc, pushGeo, solid, crate, addSign } = k;

  // Decorative helpers: 5-point star, heart and eighth note, all facing +Z (or both sides in the sky).
  function star(mat, x, y, z, s = 1, sky = false) {
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + i * Math.PI * 2 / 5;
      boxR(mat, x + Math.cos(a) * 0.36 * s, y + Math.sin(a) * 0.36 * s, z, 0.3 * s, 0.86 * s, 0.22 * s, 0, 0, a + Math.PI / 2, sky);
    }
    boxR(mat, x, y, z, 0.52 * s, 0.52 * s, 0.24 * s, 0, 0, 0, sky);
    sphere(mat, x, y, z, 0.17 * s, 8, sky);
  }
  function heart(mat, x, y, z, s = 1, sky = false) {
    sphere(mat, x - 0.27 * s, y + 0.16 * s, z, 0.34 * s, 10, sky);
    sphere(mat, x + 0.27 * s, y + 0.16 * s, z, 0.34 * s, 10, sky);
    pushGeo(mat, new THREE.ConeGeometry(0.58 * s, 0.95 * s, 10), x, y - 0.16 * s, z, 0, 0, Math.PI, sky);
  }
  function note(mat, x, y, z, s = 1, sky = false) {
    sphere(mat, x - 0.32 * s, y - 0.34 * s, z, 0.42 * s, 10, sky);
    sphere(mat, x - 0.02 * s, y - 0.24 * s, z, 0.32 * s, 8, sky);
    box(mat, x + 0.12 * s, y + 0.62 * s, z, 0.16 * s, 2.0 * s, 0.18 * s, 0, sky);
    boxR(mat, x + 0.52 * s, y + 1.35 * s, z, 0.86 * s, 0.26 * s, 0.18 * s, 0, 0, -0.55, sky);
    boxR(mat, x + 0.62 * s, y + 1.05 * s, z, 0.72 * s, 0.22 * s, 0.18 * s, 0, 0, -0.55, sky);
  }

  // ---- Ground: mint lawn, wide white promenade, pink dance plaza and teal lanes ----
  plane('grass', 0, 0, 0, 60, 60);
  plane('path', 0, 0.012, 8.6, 9.0, 34.4);
  plane('tealPath', 0, 0.02, 8.6, 1.0, 33.0);
  disc('pinkPath', 0, 0.016, 12.5, 7.4, 28);
  disc('path', 0, 0.022, 12.5, 5.6, 28);
  disc('tealPath', 0, 0.028, 12.5, 2.2, 20);
  for (let ix = -3; ix <= 3; ix++) {
    for (let iz = 0; iz < 3; iz++) {
      box((ix + iz) % 2 ? 'tealLight' : 'neonPink', ix * 0.78, 0.038, 10.2 + iz * 0.78, 0.72, 0.02, 0.72);
    }
  }
  plane('pinkPath', -11.2, 0.014, 15.0, 7.0, 2.4);
  plane('pinkPath', 11.2, 0.014, 13.0, 7.0, 2.4);
  plane('tealPath', -8.0, 0.014, 6.2, 8.0, 1.6);
  plane('tealPath', 8.0, 0.014, 6.2, 8.0, 1.6);
  plane('pinkPath', 0, 0.018, -7, 4.4, 2.4);

  // ---- Perimeter: white wall, pink crenellations and teal base, with corner towers ----
  const W = 25.8;
  solid('wall', 0, -W, W * 2 + 1.0, 1.0, 3.1);
  solid('wall', 0, W, W * 2 + 1.0, 1.0, 3.1);
  solid('wall', -W, 0, 1.0, W * 2 + 1.0, 3.1);
  solid('wall', W, 0, 1.0, W * 2 + 1.0, 3.1);
  for (const s of [-1, 1]) {
    box('pink', 0, 2.92, s * (W - 0.5), W * 2 - 1.0, 0.22, 0.1);
    box('pink', s * (W - 0.5), 2.92, 0, 0.1, 0.22, W * 2 - 1.0);
    box('teal', 0, 0.32, s * (W - 0.5), W * 2 - 1.0, 0.5, 0.09);
    box('teal', s * (W - 0.5), 0.32, 0, 0.09, 0.5, W * 2 - 1.0);
    for (let t = -22.0; t <= 22.01; t += 2.2) {
      box('pink', t, 3.48, s * W, 0.95, 0.72, 0.95);
      box('pink', s * W, 3.48, t, 0.95, 0.72, 0.95);
    }
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * 24.3, z = sz * 24.3;
      cyl('white', x, 3.2, z, 1.9, 6.4, 10);
      cyl('teal', x, 1.1, z, 1.98, 0.3, 10);
      cyl('pink', x, 2.9, z, 1.98, 0.28, 10);
      cyl('pink', x, 6.44, z, 2.0, 0.2, 10);
      cone('tealDark', x, 7.9, z, 2.35, 3.0, 10);
      sphere('neonTeal', x, 9.5, z, 0.26, 8);
      k.solids.push({ x, z, w: 3.1, d: 3.1, top: 6.4, base: 0 });
    }
  }

  // ---- Castle: front gate wall, gate towers, side walls ----
  solid('wall', -9.0, -7, 8.0, 1.1, 5.2);
  solid('wall', 9.0, -7, 8.0, 1.1, 5.2);
  box('pink', 0, 5.65, -7, 4.8, 0.9, 1.25);
  box('neonTeal', 0, 6.14, -6.35, 4.2, 0.1, 0.08);
  box('pink', -1.95, 4.82, -6.9, 0.8, 0.9, 1.15);
  box('pink', 1.95, 4.82, -6.9, 0.8, 0.9, 1.15);
  for (const s of [-1, 1]) {
    box('pink', s * 9.0, 0.45, -6.44, 8.0, 0.9, 0.08);
    box('teal', s * 9.0, 1.25, -6.44, 8.0, 0.16, 0.08);
    box('pink', s * 9.0, 5.26, -7, 8.2, 0.26, 1.32);
    for (let i = 0; i < 5; i++) box('pink', s * (5.5 + i * 1.72), 5.76, -7, 0.9, 0.72, 0.95);
    // White wall panels with teal windows on the front wall.
    for (let i = 0; i < 2; i++) {
      const wx = s * (6.4 + i * 2.9);
      box('neonTeal', wx, 3.5, -6.44, 0.62, 1.3, 0.08);
      box('pink', wx, 4.22, -6.43, 0.86, 0.14, 0.1);
    }
    // Gate towers.
    solid('wall', s * 3.6, -6.8, 2.8, 2.8, 7.4);
    box('pink', s * 3.6, 0.5, -5.38, 2.84, 0.9, 0.1);
    box('teal', s * 3.6, 1.35, -5.38, 2.84, 0.16, 0.08);
    box('neonPink', s * 3.6, 3.9, -5.37, 0.7, 1.3, 0.08);
    box('pink', s * 3.6, 7.62, -6.8, 3.1, 0.3, 3.1);
    cyl('pink', s * 3.6, 7.95, -6.8, 2.05, 0.18, 8);
    cone('teal', s * 3.6, 9.4, -6.8, 2.3, 3.1, 8);
    star('neonPink', s * 3.6, 11.35, -6.8, 1.0);
  }
  addSign('MIKU LANDIA', 0, 6.55, -6.34, 4.1, 0.9, 0, { w: 1024, h: 224, bg: '#1a8284', fg: '#fff7fc', border: '#ff8fc0', font: '900 108px Inter, Arial, sans-serif' });
  heart('neonPink', 0, 7.72, -6.48, 1.05);

  // Courtyard side walls.
  for (const s of [-1, 1]) {
    solid('wall', s * 13, -15.6, 1.1, 17.4, 5.2);
    box('pink', s * 12.44, 0.45, -15.6, 0.08, 0.9, 17.4);
    box('teal', s * 12.44, 1.25, -15.6, 0.08, 0.16, 17.4);
    box('pink', s * 13, 5.26, -15.6, 1.32, 0.26, 17.6);
    for (let z = -9.0; z >= -23.0; z -= 2.0) box('pink', s * 13, 5.76, z, 0.95, 0.72, 0.9);
    for (const wz of [-10.5, -15.0, -19.5]) box('neonPink', s * 12.44, 3.1, wz, 0.08, 1.2, 0.6);
  }

  // ---- Castle keep (palace hall): walls, doorway, roof, windows, emblem and four tall towers ----
  solid('wall', -5.85, -17, 8.3, 1.2, 9.0);
  solid('wall', 5.85, -17, 8.3, 1.2, 9.0);
  box('wall', 0, 6.8, -17, 3.4, 4.4, 1.2);
  for (const s of [-1, 1]) {
    solid('wall', s * 10, -20.9, 1.2, 8.2, 9.0);
    box('pink', s * 10.62, 0.5, -20.9, 0.1, 1.0, 8.2);
    box('pink', s * 10, 8.82, -20.9, 1.35, 0.34, 8.3);
    box('neonTeal', s * 9.37, 5.0, -20.9, 0.08, 0.16, 5.6);
  }
  solid('wall', 0, -25.0, 21.2, 1.2, 9.0);
  box('teal', 0, 9.25, -20.9, 21.8, 0.5, 8.4);
  for (const [bx, bz, bw, bd] of [[0, -16.72, 21.9, 0.55], [0, -25.08, 21.9, 0.55], [-10.78, -20.9, 0.55, 8.4], [10.78, -20.9, 0.55, 8.4]]) {
    box('pink', bx, 9.62, bz, bw, 0.3, bd);
  }
  // Front facade: pink base, teal pilasters, glowing windows, door frame and heart emblem.
  box('pink', 0, 0.45, -16.36, 20.0, 0.9, 0.12);
  box('teal', 0, 1.25, -16.34, 20.0, 0.16, 0.1);
  for (const x of [-9.2, -6.4, -2.5, 2.5, 6.4, 9.2]) box('teal', x, 4.6, -16.36, 0.38, 8.0, 0.14);
  for (const x of [-8.0, -4.4, 4.4, 8.0]) {
    box('white', x, 5.7, -16.36, 1.5, 3.0, 0.12);
    box('neonTeal', x, 5.7, -16.29, 1.16, 2.66, 0.1);
    box('pink', x, 7.3, -16.28, 1.7, 0.2, 0.14);
  }
  box('pink', -2.05, 2.3, -16.36, 0.5, 4.6, 0.16);
  box('pink', 2.05, 2.3, -16.36, 0.5, 4.6, 0.16);
  box('pink', 0, 4.72, -16.36, 4.6, 0.5, 0.16);
  box('neonTeal', 0, 4.98, -16.28, 3.6, 0.1, 0.08);
  cyl('white', 0, 6.9, -16.34, 1.2, 0.12, 18, Math.PI / 2);
  cyl('teal', 0, 6.9, -16.26, 0.94, 0.12, 18, Math.PI / 2);
  heart('neonPink', 0, 6.95, -16.16, 0.56);
  // Palace hall interior: glowing strips, dais, giant heart and two star pedestals.
  disc('pinkPath', 0, 0.03, -23.0, 2.8, 22);
  disc('tealPath', 0, 0.036, -23.0, 1.9, 22);
  heart('neonPink', 0, 4.3, -24.32, 1.45);
  for (const s of [-1, 1]) {
    solid('pink', s * 8.0, -21.0, 0.9, 0.9, 1.0);
    box('white', s * 8.0, 1.06, -21.0, 1.02, 0.12, 1.02);
    cyl('teal', s * 8.0, 1.5, -21.0, 0.26, 0.8, 8);
    star('neonTeal', s * 8.0, 2.35, -21.0, 0.85);
  }
  // Keep towers (front pair and back pair).
  const keepTowers = [[-10.2, -16.6, 11.6], [10.2, -16.6, 11.6], [-10.2, -23.8, 12.2], [10.2, -23.8, 12.2]];
  for (let ti = 0; ti < keepTowers.length; ti++) {
    const [tx, tz, th] = keepTowers[ti];
    cyl('wall', tx, th / 2, tz, 1.8, th, 12);
    cyl('teal', tx, 1.0, tz, 1.87, 0.3, 12);
    cyl('pink', tx, 3.0, tz, 1.87, 0.24, 12);
    box('neonTeal', tx, 6.6, tz + 1.77, 0.55, 1.3, 0.08);
    box('neonPink', tx, 9.3, tz + 1.76, 0.42, 0.9, 0.08);
    cyl('pink', tx, th - 0.1, tz, 2.02, 0.26, 12);
    cone('tealDark', tx, th + 2.0, tz, 2.25, 4.2, 10);
    if (ti < 2) star('neonTeal', tx, th + 4.7, tz, 1.05);
    else sphere('neonPink', tx, th + 4.4, tz, 0.24, 8);
    k.solids.push({ x: tx, z: tz, w: 3.0, d: 3.0, top: th, base: 0 });
  }

  // ---- Courtyard cover: fountain, planters, gift crates and benches ----
  cyl('white', 0, 0.35, -11.4, 1.75, 0.7, 16);
  cyl('pink', 0, 0.76, -11.4, 1.8, 0.12, 16);
  cyl('water', 0, 0.82, -11.4, 1.55, 0.1, 16);
  cyl('white', 0, 1.3, -11.4, 0.4, 1.1, 10);
  sphere('neonTeal', 0, 2.05, -11.4, 0.5, 12);
  star('neonPink', 0, 3.0, -11.4, 1.0);
  k.solids.push({ x: 0, z: -11.4, w: 3.1, d: 3.1, top: 0.84, base: 0 });
  function planter(x, z) {
    solid('pink', x, z, 2.6, 1.1, 0.75);
    box('white', x, 0.8, z, 2.72, 0.12, 1.22);
    for (let i = -2; i <= 2; i++) sphere('bush', x + i * 0.45, 1.1, z + (i % 2 ? 0.12 : -0.1), 0.36, 8);
    for (let i = -1; i <= 1; i++) sphere(i === 0 ? 'neonPink' : 'neonTeal', x + i * 0.72, 1.42, z + 0.08, 0.14, 8);
  }
  planter(-9.4, -9.6); planter(9.4, -9.6);
  planter(-7.4, 5.4); planter(7.4, 5.4);
  crate('pink', 'white', -5.8, -13.4, 1.15, 0, 0.2);
  crate('pink', 'white', 5.8, -13.4, 1.15, 0, 0.2);
  crate('teal', 'white', -6.2, 1.6, 0.9, 0, 0.25);
  crate('teal', 'white', 6.2, 1.6, 0.9, 0, 0.25);
  crate('pink', 'white', 7.6, 20.6, 0.9, 0, 0.25);
  crate('teal', 'white', -7.8, 19.8, 0.8, 0, 0.25);
  for (const s of [-1, 1]) {
    solid('white', s * 9.0, -15.3, 1.8, 0.6, 0.5);
    box('pink', s * 9.0, 0.54, -15.3, 1.86, 0.1, 0.66);
  }
  k.barrel('pink', 'white', 9.0, 20.2);
  k.barrel('teal', 'white', -9.0, 20.2);

  // ---- Speaker stacks ----
  function speaker(x, z, face = 'z', sgn = 1) {
    const w = 1.5, d = 1.4, h = 2.7;
    box('dark', x, 0.8, z, w, 1.6, d);
    box('dark', x, 2.15, z, w, 1.1, d);
    box('pink', x, 1.62, z, w + 0.06, 0.1, d + 0.06);
    box('neonTeal', x, h + 0.05, z, w * 0.7, 0.1, d * 0.8);
    const px = x + (face === 'x' ? sgn * (w / 2 + 0.02) : 0);
    const pz = z + (face === 'z' ? sgn * (d / 2 + 0.02) : 0);
    const rx = face === 'z' ? Math.PI / 2 : 0;
    const rz = face === 'x' ? Math.PI / 2 : 0;
    cyl('metal', px, 0.82, pz, 0.46, 0.05, 14, rx, rz);
    cyl('pink', px + (face === 'x' ? sgn * 0.03 : 0), 0.82, pz + (face === 'z' ? sgn * 0.03 : 0), 0.3, 0.05, 14, rx, rz);
    cyl('neonTeal', px + (face === 'x' ? sgn * 0.06 : 0), 0.82, pz + (face === 'z' ? sgn * 0.06 : 0), 0.1, 0.05, 12, rx, rz);
    cyl('metal', px, 2.18, pz, 0.27, 0.05, 12, rx, rz);
    cyl('pink', px + (face === 'x' ? sgn * 0.03 : 0), 2.18, pz + (face === 'z' ? sgn * 0.03 : 0), 0.15, 0.05, 12, rx, rz);
    k.solids.push({ x, z, w: w + 0.05, d: d + 0.05, top: h, base: 0 });
  }
  speaker(10.0, 9.6, 'x', -1);
  speaker(10.0, 16.4, 'x', -1);
  speaker(-10.6, 13.0, 'x', 1);
  speaker(-10.6, 17.0, 'x', 1);
  speaker(-8.4, 9.6, 'z', 1);
  speaker(8.4, 9.6, 'z', 1);
  speaker(-7.0, -5.2, 'z', 1);
  speaker(7.0, -5.2, 'z', 1);

  // ---- Two stages: main east stage (star topper) and west stage (heart topper) ----
  function stage(cx, cz, w, d, h, face, topperMat, topperType) {
    solid('stage', cx, cz, w, d, h);
    box('neonTeal', cx, h - 0.06, cz + d / 2 + 0.02, w + 0.04, 0.1, 0.06);
    box('neonTeal', cx, h - 0.06, cz - d / 2 - 0.02, w + 0.04, 0.1, 0.06);
    box('neonPink', cx + face * (w / 2 + 0.02), h - 0.06, cz, 0.06, 0.1, d + 0.04);
    solid('pinkPath', cx + face * (w / 2 + 0.55), cz, 1.2, 2.2, h * 0.5);
    for (const px of [cx - w / 2 + 0.4, cx + w / 2 - 0.4]) {
      for (const pz of [cz - d / 2 + 0.4, cz + d / 2 - 0.4]) {
        cyl('metal', px, h + 3.2, pz, 0.11, 6.4, 8);
        k.solids.push({ x: px, z: pz, w: 0.24, d: 0.24, top: h + 6.4, base: 0 });
      }
    }
    box('white', cx, h + 6.55, cz, w + 0.7, 0.3, d + 0.7);
    box('pink', cx, h + 6.34, cz, w + 0.5, 0.14, d + 0.5);
    box('pink', cx, h + 6.76, cz + d / 2 + 0.28, w + 0.8, 0.22, 0.16);
    box('pink', cx, h + 6.76, cz - d / 2 - 0.28, w + 0.8, 0.22, 0.16);
    box('teal', cx + w / 2 + 0.28, h + 6.76, cz, 0.16, 0.22, d + 0.8);
    box('teal', cx - w / 2 - 0.28, h + 6.76, cz, 0.16, 0.22, d + 0.8);
    box('pinkDark', cx - face * (w / 2 - 0.22), h + 3.1, cz, 0.16, 4.4, d - 1.6);
    box('neonTeal', cx - face * (w / 2 - 0.34), h + 3.2, cz, 0.08, 0.2, d - 2.2);
    for (let i = -1; i <= 1; i++) box(i % 2 ? 'neonPink' : 'neonTeal', cx + face * (w / 2 - 0.2), h + 6.22, cz + i * (d * 0.3), 0.36, 0.16, 0.36);
    if (topperType === 'star') star(topperMat, cx, h + 7.95, cz, 1.4);
    else heart(topperMat, cx, h + 7.65, cz, 1.25);
    note('neonPink', cx + face * (w / 2 - 1.0), h + 7.6, cz, 0.85);
  }
  stage(15.5, 13.0, 9.0, 6.0, 0.85, -1, 'neonPink', 'star');
  stage(-15.5, 15.0, 7.0, 5.0, 0.72, 1, 'neonTeal', 'heart');

  // ---- Giant twin-tails: two sweeping teal tails on hair-tie plinths near the south entrance ----
  function twinTail(side) {
    const bx = side * 9.5, bz = 22.5;
    solid('white', bx, bz, 2.0, 2.0, 0.45);
    box('pink', bx, 0.5, bz, 2.12, 0.14, 2.12);
    cyl('dark', bx, 1.2, bz, 0.9, 1.35, 12);
    cyl('neonPink', bx, 1.78, bz, 0.94, 0.14, 12);
    cyl('neonPink', bx, 0.72, bz, 0.94, 0.14, 12);
    box('teal', bx, 1.15, bz, 1.9, 0.24, 0.36);
    const N = 14;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const px = bx + side * (1.3 * Math.sin(t * Math.PI * 1.2) + 3.6 * t * t);
      const py = 1.55 + 9.3 * t - 1.1 * t * t;
      const pz = bz - 1.1 * Math.sin(t * Math.PI) + 0.4 * t;
      const r = 0.95 + 0.55 * Math.sin(t * Math.PI) - 0.55 * t;
      sphere('teal', px, py, pz, r, 10);
      if (i % 2 === 1) sphere('tealLight', px + side * 0.34, py + 0.1, pz - 0.16, r * 0.54, 8);
    }
    const tipX = bx + side * (1.3 * Math.sin(1.2 * Math.PI) + 3.6);
    const tipY = 1.55 + 9.3 - 1.1;
    const tipZ = bz + 0.4;
    sphere('neonTeal', tipX, tipY + 0.15, tipZ, 0.32, 8);
  }
  twinTail(-1);
  twinTail(1);

  // ---- Giant music notes on pedestals, pennant arches and glowing posts ----
  function notePost(mat, x, z, s = 0.78) {
    solid('white', x, z, 1.1, 1.1, 0.8);
    box('pink', x, 0.86, z, 1.2, 0.12, 1.2);
    cyl('metal', x, 1.35, z, 0.07, 1.1, 6);
    note(mat, x, 2.2, z, s);
  }
  notePost('neonTeal', -8.4, 1.2);
  notePost('neonPink', 8.4, 1.2);
  function arch(z) {
    for (const s of [-1, 1]) {
      const x = s * 4.9;
      cyl('metal', x, 2.3, z, 0.09, 4.6, 8);
      cone('neonTeal', x, 4.85, z, 0.18, 0.45, 8);
      k.solids.push({ x, z, w: 0.22, d: 0.22, top: 4.6, base: 0 });
    }
    const mats = ['pink', 'white', 'teal'];
    for (let i = 0; i < 15; i++) {
      const u = (i + 0.5) / 15;
      const x = -4.9 + u * 9.8;
      const y = 4.42 - 1.15 * 4 * u * (1 - u);
      boxR(mats[i % 3], x, y - 0.2, z, 0.34, 0.42, 0.06, 0, 0, Math.PI / 4);
      const u2 = Math.min(1, (i + 1.5) / 15);
      const x2 = -4.9 + u2 * 9.8;
      const y2 = 4.42 - 1.15 * 4 * u2 * (1 - u2);
      boxR('tealDark', (x + x2) / 2, (y + y2) / 2, z, Math.hypot(x2 - x, y2 - y), 0.045, 0.045, 0, 0, Math.atan2(y2 - y, x2 - x));
    }
  }
  arch(6.4);
  arch(16.2);
  function glowPost(x, z, mat) {
    cyl('metal', x, 1.9, z, 0.08, 3.8, 8);
    box('pink', x, 3.62, z, 0.46, 0.1, 0.46);
    sphere(mat, x, 4.0, z, 0.32, 10);
    k.solids.push({ x, z, w: 0.24, d: 0.24, top: 3.0, base: 0 });
  }
  glowPost(-4.4, 21.6, 'neonPink');
  glowPost(4.4, 21.6, 'neonTeal');
  glowPost(-4.4, 1.4, 'neonTeal');
  glowPost(4.4, 1.4, 'neonPink');

  // ---- Skyline: pastel hills, clouds and big floating hearts, stars and notes outside the walls ----
  for (const [x, z, r, key] of [[-46, -34, 24, 'skyPink'], [48, -34, 26, 'skyMint'], [-50, 32, 24, 'skyMint'], [48, 34, 25, 'skyPink'], [0, 58, 30, 'skyPink'], [0, -64, 32, 'skyMint']]) {
    sphere(key, x, -3, z, r, 10, true);
  }
  for (const [x, y, z, s] of [[-34, 26, -26, 1.1], [32, 24, -30, 1.0], [-36, 23, 26, 0.9], [34, 27, 26, 1.0], [2, 29, -42, 1.2], [-8, 28, 46, 1.1]]) {
    for (let i = 0; i < 3; i++) sphere('cloud', x + (i - 1) * 2.6 * s, y + (i === 1 ? 0.7 * s : 0), z, (i === 1 ? 2.6 : 1.9) * s, 8, true);
  }
  heart('pink', -35, 18, 20, 4.2, true);
  star('neonTeal', 36, 19, 19, 4.2, true);
  note('pink', 35, 17, -22, 3.4, true);
  heart('neonPink', -34, 20, -20, 3.0, true);
  star('pink', -2, 23, 44, 3.0, true);

  // ---- Point lights: pink at the castle gate and west stage, teal in the courtyard and main stage ----
  k.lights.push({ x: 0, y: 5.0, z: -4.6, color: 0xff8fc0, intensity: 22, distance: 24 });
  k.lights.push({ x: 0, y: 4.6, z: -11.4, color: 0x7ff0e6, intensity: 16, distance: 20 });
  k.lights.push({ x: 14.5, y: 5.8, z: 13.0, color: 0x7ff0e6, intensity: 24, distance: 26 });
  k.lights.push({ x: -14.5, y: 5.4, z: 15.0, color: 0xff9fce, intensity: 20, distance: 24 });

  // Spawns and patrol routes (checked against the solid layout; first 6 are used in Classic).
  const enemySpawns = [
    { x: -4.2, z: -8.8, patrol: [[-4.2, -8.8], [-6.8, -8.6], [-6.8, -12.2], [-4.0, -12.0], [-2.6, -15.7], [-2.6, -8.8]] },
    { x: 4.2, z: -8.8, patrol: [[4.2, -8.8], [6.8, -8.6], [6.8, -12.2], [4.0, -12.0], [2.6, -15.7], [2.6, -8.8]] },
    { x: 1.2, z: -8.9, patrol: [[0.6, -8.9], [4.2, -9.0], [4.2, -11.2], [4.2, -9.0]] },
    { x: 0, z: -19.2, patrol: [[0, -18.6], [-6.4, -18.6], [-6.4, -22.9], [6.4, -22.9], [6.4, -18.6]] },
    { x: -5.5, z: 3.2, patrol: [[-5.5, 3.2], [-10.5, 3.6], [-10.0, 7.4], [-9.6, 8.2], [-6.4, 8.2], [-6.8, 12.4], [-6.8, 16.0], [-6.6, 20.0], [-6.8, 16.0], [-6.8, 12.4], [-6.4, 8.2], [-9.6, 8.2], [-10.0, 7.4], [-10.5, 3.6]] },
    { x: 5.5, z: 3.2, patrol: [[5.5, 3.2], [10.5, 3.6], [10.0, 7.4], [9.6, 8.2], [6.4, 8.2], [6.8, 12.4], [6.8, 16.0], [6.6, 20.0], [6.8, 16.0], [6.8, 12.4], [6.4, 8.2], [9.6, 8.2], [10.0, 7.4], [10.5, 3.6]] },
    { x: 0, z: 2.2, patrol: [[0, 2.2], [-3.2, 2.2], [-3.2, 8.6], [0, 8.8], [3.2, 8.6], [3.2, 2.2]] },
    { x: 6.6, z: 14.4, patrol: [[6.6, 14.4], [6.6, 19.0], [6.0, 20.6], [6.6, 17.6]] },
    { x: -6.6, z: 14.4, patrol: [[-6.6, 14.4], [-6.6, 19.0], [-6.0, 20.6], [-6.6, 17.6]] },
    { x: 0, z: -22.0, patrol: [[0, -19.6], [0, -23.0]] },
  ];

  return k.finish({
    id: 'mikulandia', name: 'Miku Landia', spawn: { x: 0, z: 22.5 },
    enemySpawns, enemyCount: 6,
    fog: { color: 0xffd9ec, density: 0.0026 },
    sunIntensity: 3.05, sunColor: 0xfff1e4, sunDir: [-0.34, 0.72, 0.46], skyExposure: 1.0, sky: 'day', ambient: 'dust', exposure: 1.04,
    hemi: { sky: 0xc6ecff, ground: 0xffc8de, intensity: 0.95 }, fill: { color: 0xff9fce, intensity: 0.42 },
  });
}

/* ------------------------------------------------------------------ */
/* Gun Game Arena: neon colosseum built for the 40-gun ladder.         */
/* Central score monument, ring of cover, numbered gun gates, tiers   */
/* and floodlights around an open circular fighting floor.            */
/* ------------------------------------------------------------------ */
function buildGunGameArena() {
  const k = makeKit({
    floor: new THREE.MeshStandardMaterial({ color: 0x1a222e, roughness: 0.86 }),
    floorAlt: new THREE.MeshStandardMaterial({ color: 0x263342, roughness: 0.82 }),
    floorGold: new THREE.MeshStandardMaterial({ color: 0x3d3423, roughness: 0.8 }),
    wall: new THREE.MeshStandardMaterial({ color: 0x2a3546, roughness: 0.86 }),
    wallDark: new THREE.MeshStandardMaterial({ color: 0x121821, roughness: 0.88 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8e9bab, roughness: 0.38, metalness: 0.78 }),
    metalDark: new THREE.MeshStandardMaterial({ color: 0x222a36, roughness: 0.42, metalness: 0.82 }),
    accent: new THREE.MeshStandardMaterial({ color: 0xffb65a, roughness: 0.45, metalness: 0.2, emissive: 0xff8a20, emissiveIntensity: 2.2 }),
    accentCool: new THREE.MeshStandardMaterial({ color: 0x7fe8ff, roughness: 0.45, metalness: 0.2, emissive: 0x2bb8ff, emissiveIntensity: 2.2 }),
    crate: new THREE.MeshStandardMaterial({ color: 0x43546e, roughness: 0.82 }),
    crateDark: new THREE.MeshStandardMaterial({ color: 0x222d3e, roughness: 0.86 }),
    tier: new THREE.MeshStandardMaterial({ color: 0x4a4132, roughness: 0.86 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff0d0, roughness: 0.4, emissive: 0xffdca0, emissiveIntensity: 2.8 }),
    sky: new THREE.MeshStandardMaterial({ color: 0x1b2436, roughness: 1.0 }),
    skyDark: new THREE.MeshStandardMaterial({ color: 0x0d131d, roughness: 1.0 }),
  });
  const { box, boxR, cyl, cone, plane, disk, solid, addSign, crate, barrier, sphere, disc } = k;

  // ---- Open circular floor with gold rings and lane markings ----
  plane('floor', 0, 0, 0, 60, 60);
  disc('floorAlt', 0, 0.012, 0, 18, 48);
  disc('floorGold', 0, 0.02, 0, 13.5, 40);
  disc('floorAlt', 0, 0.026, 0, 12.6, 40);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    boxR('accent', Math.sin(a) * 16.5, 0.03, Math.cos(a) * 16.5, 0.35, 0.02, 5.2, a, 0, 0);
  }
  // Spawn apron.
  box('floorGold', 0, 0.035, 22, 7.5, 0.02, 3.4);
  box('accent', -3.9, 0.04, 22, 0.18, 0.03, 3.5);
  box('accent', 3.9, 0.04, 22, 0.18, 0.03, 3.5);

  // ---- Perimeter walls with neon bands and corner pylons ----
  const W = 26.2;
  solid('wall', 0, -W, 53.2, 0.8, 2.8);
  solid('wall', 0, W, 53.2, 0.8, 2.8);
  solid('wall', -W, 0, 0.8, 53.2, 2.8);
  solid('wall', W, 0, 0.8, 53.2, 2.8);
  for (const s of [-1, 1]) {
    box('wallDark', 0, 0.45, s * (W - 0.43), 52.6, 0.9, 0.08);
    box('accent', 0, 1.55, s * (W - 0.43), 52.6, 0.12, 0.06);
    box('accentCool', 0, 2.2, s * (W - 0.43), 52.6, 0.08, 0.06);
    box('wallDark', 0, 2.84, s * W, 53.4, 0.16, 0.98);
    box('wallDark', s * (W - 0.43), 0.45, 0, 0.08, 0.9, 52.6);
    box('accent', s * (W - 0.43), 1.55, 0, 0.06, 0.12, 52.6);
    box('accentCool', s * (W - 0.43), 2.2, 0, 0.06, 0.08, 52.6);
    box('wallDark', s * W, 2.84, 0, 0.98, 0.16, 53.4);
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      solid('wall', sx * 24, sz * 24, 3.0, 3.0, 4.2);
      box('metalDark', sx * 24, 4.3, sz * 24, 3.4, 0.22, 3.4);
      box('accent', sx * 24, 4.48, sz * 24, 2.0, 0.16, 2.0);
      cone('metalDark', sx * 24, 5.1, sz * 24, 1.8, 1.3, 4);
      box('lamp', sx * 24, 3.4, sz * 23.42, 0.5, 0.9, 0.1);
    }
  }
  // Wall-mounted coloured panels.
  for (let i = -5; i <= 5; i++) {
    if (i === 0) continue;
    const mat = i % 2 ? 'accent' : 'accentCool';
    box(mat, i * 4.2, 1.1, -W + 0.42, 0.3, 1.0, 0.05);
    box(mat, i * 4.2, 1.1, W - 0.42, 0.3, 1.0, 0.05);
    box(mat, -W + 0.42, 1.1, i * 4.2, 0.05, 1.0, 0.3);
    box(mat, W - 0.42, 1.1, i * 4.2, 0.05, 1.0, 0.3);
  }

  // ---- Central score monument: "40 GUNS" tower ----
  solid('wallDark', 0, 0, 3.4, 3.4, 2.2);
  box('floorGold', 0, 2.26, 0, 3.7, 0.14, 3.7);
  box('accent', 0, 2.36, 1.65, 3.0, 0.08, 0.08);
  box('accentCool', 0, 2.36, -1.65, 3.0, 0.08, 0.08);
  for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) cyl('accent', dx, 2.5, dz, 0.16, 0.5, 8);
  cyl('metalDark', 0, 3.1, 0, 0.16, 1.6, 8);
  box('accent', 0, 4.0, 0, 1.5, 1.5, 0.3);
  addSign('40', 0, 4.0, 0.17, 1.2, 1.2, 0, { w: 256, h: 256, bg: '#12161d', fg: '#ffcf7a', border: '#ff9a3a', font: '900 170px Inter, Arial, sans-serif' });
  addSign('40', 0, 4.0, -0.17, 1.2, 1.2, Math.PI, { w: 256, h: 256, bg: '#12161d', fg: '#ffcf7a', border: '#ff9a3a', font: '900 170px Inter, Arial, sans-serif' });

  // ---- Southern gate and main scoreboard above the spawn ----
  for (const s of [-1, 1]) {
    solid('wall', s * 7.4, 25.4, 1.6, 1.6, 5.4);
    box('accent', s * 7.4, 3.0, 24.56, 0.8, 0.14, 0.06);
    box('accentCool', s * 7.4, 4.2, 24.56, 0.8, 0.14, 0.06);
    box('lamp', s * 6.4, 5.9, 24.4, 0.5, 0.16, 0.3);
  }
  box('metalDark', 0, 5.35, 25.4, 16.6, 0.22, 0.3);
  box('wallDark', 0, 4.55, 25.32, 12.6, 1.7, 0.12);
  addSign('GUN GAME', 0, 4.55, 25.25, 12.0, 1.45, Math.PI, { w: 1024, h: 128, bg: '#10151d', fg: '#ffd27d', border: '#ff9a3a', font: '900 88px Inter, Arial, sans-serif' });
  addSign('ONE KILL · NEXT GUN · 40 TO WIN', 0, 3.35, 25.19, 11.0, 0.58, Math.PI, { w: 1024, h: 64, bg: '#12161d', fg: '#8fe9ff', border: '#2bb8ff', font: '700 34px Inter, Arial, sans-serif' });

  // ---- Northern gate with the big ladder scoreboard ----
  for (const s of [-1, 1]) {
    solid('wall', s * 6.6, -25.4, 1.5, 1.5, 4.4);
    box('accent', s * 6.6, 2.4, -24.58, 0.7, 0.14, 0.06);
    box('accentCool', s * 6.6, 3.4, -24.58, 0.7, 0.14, 0.06);
  }
  box('metalDark', 0, 4.35, -25.4, 15.0, 0.2, 0.3);
  addSign('GUN GAME ARENA', 0, 4.3, -25.12, 9.4, 1.05, 0, { w: 1024, h: 112, bg: '#0f141c', fg: '#ffd27d', border: '#ff9a3a', font: '900 76px Inter, Arial, sans-serif' });
  addSign('PISTOL › SMG › SHOTGUN › RIFLE › SNIPER', 0, 3.42, -25.1, 9.4, 0.52, 0, { w: 1024, h: 58, bg: '#11161f', fg: '#8fe9ff', border: '#2bb8ff', font: '700 30px Inter, Arial, sans-serif' });

  // ---- Side gun gates with numbered signs ----
  const gateDefs = [
    { x: -25.3, z: -8, ry: Math.PI / 2, n: '10' }, { x: -25.3, z: 8, ry: Math.PI / 2, n: '20' },
    { x: 25.3, z: -8, ry: -Math.PI / 2, n: '30' }, { x: 25.3, z: 8, ry: -Math.PI / 2, n: '40' },
  ];
  for (const g of gateDefs) {
    const alongX = Math.abs(g.x) < 20;
    for (const s of [-1, 1]) {
      const px = alongX ? g.x + s * 2.0 : g.x, pz = alongX ? g.z : g.z + s * 2.0;
      box('metalDark', px, 1.7, pz, 0.5, 3.4, 0.5);
      box('accent', px, 3.3, pz, 0.62, 0.12, 0.62);
    }
    box('accent', g.x, 3.25, g.z, alongX ? 4.6 : 0.12, 0.14, alongX ? 0.12 : 4.6);
    addSign(`GUN ${g.n}`, g.x + Math.sign(g.x) * -0.28, 2.45, g.z, 2.2, 0.95, g.ry, { w: 256, h: 112, bg: '#10151d', fg: '#ffd27d', border: '#ff9a3a', font: '900 58px Inter, Arial, sans-serif' });
  }

  // ---- Cover: crates, barriers, low walls and raised tier platforms ----
  const crates = [[-6, 15, 'crate'], [6, 15, 'crate'], [-17, 3, 'crate'], [17, -3, 'crate'], [-5, -9, 'crate'], [5, -9, 'crate'], [-18, -14, 'crate'], [18, 14, 'crate']];
  for (const [x, z, key] of crates) crate(key, 'crateDark', x, z, 1.35, 0, (x + z) * 0.13);
  const barriers = [[-9.5, 9.5, 0], [9.5, 9.5, 0], [-9.5, -9.5, 0], [9.5, -9.5, 0], [-14.5, 0, Math.PI / 2], [14.5, 0, Math.PI / 2], [0, -15, 0]];
  for (const [x, z, ry] of barriers) barrier('wallDark', 'accent', x, z, ry);
  // Raised platforms at the four gun gates with short ramps (low solids walk over).
  for (const [x, z, w, d] of [[-21, -8, 5.4, 8], [-21, 8, 5.4, 8], [21, -8, 5.4, 8], [21, 8, 5.4, 8]]) {
    solid('tier', x, z, w, d, 0.36);
    box('floorGold', x, 0.39, z, w - 0.6, 0.04, d - 0.6);
    box('accent', x, 0.44, z + (z > 0 ? -d / 2 + 0.2 : d / 2 - 0.2), w - 0.9, 0.06, 0.12);
  }
  // Weapon racks as decorative silhouettes on the platforms.
  for (const [x, z] of [[-21, -8], [-21, 8], [21, -8], [21, 8]]) {
    box('metalDark', x, 1.05, z, 0.16, 1.4, 0.16);
    box('metal', x - 0.45, 1.72, z, 0.95, 0.14, 0.2);
    box('metal', x + 0.4, 1.6, z, 0.8, 0.12, 0.16);
    box('accentCool', x, 1.8, z, 0.34, 0.06, 0.3);
  }
  // Overhead light rigs (visual only; real lights are listed in k.lights).
  for (const [x, z] of [[-11, -11], [11, -11], [-11, 11], [11, 11]]) {
    cyl('metalDark', x, 3.2, z, 0.12, 6.4, 8);
    box('metalDark', x, 6.45, z, 0.16, 0.16, 2.6);
    box('lamp', x, 6.32, z, 0.72, 0.12, 0.45);
    k.solids.push({ x, z, w: 0.28, d: 0.28, top: 3.0, base: 0 });
    k.lights.push({ x, y: 5.9, z, color: 0xffe0b0, intensity: 26, distance: 24 });
  }

  // ---- Skyline: dark towers with neon strips around the arena ----
  const skyTowers = [[-38, -30, 12, 22, 12], [38, -30, 13, 28, 13], [-42, 28, 12, 18, 12], [40, 26, 14, 24, 14], [-20, -44, 16, 26, 12], [20, 44, 16, 20, 12], [0, -48, 14, 32, 12]];
  for (const [x, z, w, h, d] of skyTowers) {
    box('skyDark', x, h / 2, z, w, h, d, 0, true);
    for (let i = 0; i < 5; i++) box(i % 2 ? 'accentCool' : 'accent', x, 4 + i * (h * 0.16), z + d / 2 + 0.05, w * 0.72, 0.32, 0.1, 0, true);
  }
  for (let i = -4; i <= 4; i++) {
    box('sky', i * 7, 19 + Math.abs(i) * 1.2, -42, 0.22, 0.22, 54, 0, true);
    box('accent', i * 7, 19 + Math.abs(i) * 1.2, -41, 0.5, 0.5, 0.5, 0, true);
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) box('lamp', s * 41, 8 + i * 3.2, 8 - i * 8, 1.0, 0.9, 1.0, 0, true);
  }
  k.lights.push({ x: 0, y: 4.2, z: -4.5, color: 0xffa24a, intensity: 20, distance: 24 });
  k.lights.push({ x: -18, y: 4.5, z: 15, color: 0x6fdcff, intensity: 18, distance: 22 });
  k.lights.push({ x: 18, y: 4.5, z: 15, color: 0x6fdcff, intensity: 18, distance: 22 });

  const enemySpawns = [
    { x: -7, z: 12, patrol: [[-7, 12], [-11, 12], [-8, 6]] },
    { x: 7, z: 12, patrol: [[7, 12], [11, 12], [8, 6]] },
    { x: -16, z: 4, patrol: [[-16, 4], [-17, 0], [-12, 2]] },
    { x: 16, z: -4, patrol: [[16, -4], [17, 0], [12, -2]] },
    { x: -7, z: -13, patrol: [[-7, -13], [-3, -14], [-8, -8]] },
    { x: 7, z: -13, patrol: [[7, -13], [3, -14], [8, -8]] },
    { x: 0, z: -17, patrol: [[0, -17], [-4, -18], [4, -18]] },
    { x: -18, z: 14, patrol: [[-18, 14], [-14, 15], [-19, 10]] },
    { x: 18, z: 14, patrol: [[18, 14], [14, 15], [19, 10]] },
    { x: -18, z: -15, patrol: [[-18, -15], [-14, -16], [-19, -11]] },
    { x: 18, z: -15, patrol: [[18, -15], [14, -16], [19, -11]] },
    { x: 3, z: 18, patrol: [[3, 18], [8, 19], [0, 17]] },
  ];

  return k.finish({
    id: 'gungame', name: 'Gun Game Arena', spawn: { x: 0, z: 22 },
    enemySpawns, enemyCount: 6,
    fog: { color: 0x162033, density: 0.0046 },
    sunIntensity: 2.5, sunColor: 0xffe4c4, skyExposure: 1.0, sky: 'night', ambient: 'dust', exposure: 1.1,
    hemi: { sky: 0x7b96d8, ground: 0x2a2622, intensity: 0.78 }, fill: { color: 0x6fb8ff, intensity: 0.46 },
  });
}

/* ------------------------------------------------------------------ */
/* Killhouse Sector 7: the Project Vanguard arena, rebuilt as a         */
/* 42 x 32 m three-lane killhouse for Crossplay.                        */
/* ------------------------------------------------------------------ */
function buildKillhouse() {
  const k = makeKit({
    floor: new THREE.MeshStandardMaterial({ color: 0x1d2229, roughness: 0.88 }),
    floorAlt: new THREE.MeshStandardMaterial({ color: 0x2b323b, roughness: 0.84 }),
    lane: new THREE.MeshStandardMaterial({ color: 0x3a3324, roughness: 0.8 }),
    wall: new THREE.MeshStandardMaterial({ color: 0x39424d, roughness: 0.86 }),
    wallDark: new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.9 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8e9bab, roughness: 0.4, metalness: 0.75 }),
    metalDark: new THREE.MeshStandardMaterial({ color: 0x252d38, roughness: 0.45, metalness: 0.8 }),
    accent: new THREE.MeshStandardMaterial({ color: 0xffb65a, roughness: 0.45, metalness: 0.2, emissive: 0xff8a20, emissiveIntensity: 2.0 }),
    accentCool: new THREE.MeshStandardMaterial({ color: 0x7fe8ff, roughness: 0.45, metalness: 0.2, emissive: 0x2bb8ff, emissiveIntensity: 2.0 }),
    crate: new THREE.MeshStandardMaterial({ color: 0x4a5a48, roughness: 0.84 }),
    crateDark: new THREE.MeshStandardMaterial({ color: 0x28322c, roughness: 0.88 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff0d0, roughness: 0.4, emissive: 0xffdca0, emissiveIntensity: 2.8 }),
    sky: new THREE.MeshStandardMaterial({ color: 0x1a2333, roughness: 1.0 }),
    skyDark: new THREE.MeshStandardMaterial({ color: 0x0e141d, roughness: 1.0 }),
  });
  const { box, cyl, cone, plane, disc, solid, addSign, crate, barrier, sphere } = k;

  // Floor with three lanes: west, centre and east.
  plane('floor', 0, 0, 0, 62, 62);
  disc('floorAlt', 0, 0.012, 0, 15.5, 36);
  for (const x of [-13, 0, 13]) {
    box('floorAlt', x, 0.02, 0, 4.6, 0.02, 30);
    box('lane', x - 2.2, 0.03, 0, 0.16, 0.02, 30);
    box('lane', x + 2.2, 0.03, 0, 0.16, 0.02, 30);
  }
  for (const z of [-10, 0, 10]) box('lane', 0, 0.03, z, 40, 0.02, 0.14);

  // Perimeter walls with accent bands.
  const W = 21, D = 16, H = 5.0;
  solid('wall', 0, -D, W * 2 + 0.8, 0.8, H);
  solid('wall', 0, D, W * 2 + 0.8, 0.8, H);
  solid('wall', -W, 0, 0.8, D * 2 + 0.8, H);
  solid('wall', W, 0, 0.8, D * 2 + 0.8, H);
  for (const s of [-1, 1]) {
    box('wallDark', 0, 1.1, s * (D - 0.42), W * 2, 1.2, 0.1);
    box('accent', 0, 2.6, s * (D - 0.43), W * 2, 0.1, 0.06);
    box('wallDark', s * (W - 0.42), 1.1, 0, 0.1, 1.2, D * 2);
    box('accentCool', s * (W - 0.43), 2.6, 0, 0.06, 0.1, D * 2);
  }
  addSign('KILLHOUSE // SECTOR 7', 0, 3.4, -D + 0.05, 10, 1.5, 0, { bg: '#10151d', fg: '#ffcf8a', border: '#ff9a3c' });
  addSign('VANGUARD', 0, 3.3, D - 0.05, 7, 1.3, Math.PI, { bg: '#10151d', fg: '#8fe6ff', border: '#3fb8ff' });

  // Central killhouse: a two-room block with doorways on both lanes.
  solid('wallDark', 0, 0, 12.5, 0.7, 3.2);
  solid('wallDark', -6.25, -2.8, 0.7, 5.6, 3.2);
  solid('wallDark', 6.25, -2.8, 0.7, 5.6, 3.2);
  solid('wallDark', -6.25, 2.8, 0.7, 5.6, 3.2);
  solid('wallDark', 6.25, 2.8, 0.7, 5.6, 3.2);
  solid('wallDark', -4.2, -5.25, 4.1, 0.7, 3.2);
  solid('wallDark', 4.2, -5.25, 4.1, 0.7, 3.2);
  solid('wallDark', -4.2, 5.25, 4.1, 0.7, 3.2);
  solid('wallDark', 4.2, 5.25, 4.1, 0.7, 3.2);
  box('wall', 0, 3.32, 0, 13.2, 0.24, 5.8);
  box('metalDark', -2.2, 3.5, 0, 8.8, 0.2, 5.4);
  box('metal', 0, 3.62, 0, 6.2, 0.1, 3.4);
  box('lamp', 0, 3.52, 0, 1.0, 0.14, 0.5);
  box('accent', -6.25, 1.4, 5.1, 0.14, 1.0, 0.6);
  box('accentCool', 6.25, 1.4, -5.1, 0.14, 1.0, 0.6);
  // Room cover and crates.
  crate('crate', 'crateDark', -2.6, -2.2, 1.2);
  crate('crate', 'crateDark', 2.8, 2.3, 1.2);
  barrier('metalDark', 'accent', 0, -7.5, 0);
  barrier('metalDark', 'accentCool', 0, 7.8, 0);

  // Lane cover: crates, containers and barriers.
  crate('crate', 'crateDark', -13, -5.5, 1.5);
  crate('crate', 'crateDark', -14.4, -5.5, 1.5);
  crate('crate', 'crateDark', -13.7, -5.5, 1.5, 1.5);
  crate('crate', 'crateDark', 13, 5.5, 1.5);
  crate('crate', 'crateDark', 14.4, 5.5, 1.5);
  crate('crate', 'crateDark', 13.7, 5.5, 1.5, 1.5);
  solid('metalDark', -16.8, 2.0, 2.2, 5.2, 2.5);
  box('accent', -16.8, 2.56, 2.0, 2.3, 0.12, 5.3);
  solid('metalDark', 16.8, -2.0, 2.2, 5.2, 2.5);
  box('accentCool', 16.8, 2.56, -2.0, 2.3, 0.12, 5.3);
  barrier('metalDark', 'accent', -10.5, 8.5, 0);
  barrier('metalDark', 'accent', 10.5, -8.5, 0);
  barrier('metalDark', 'accentCool', -10.5, -8.5, 0);
  barrier('metalDark', 'accentCool', 10.5, 8.5, 0);
  crate('crate', 'crateDark', -4.5, 11.0, 1.2);
  crate('crate', 'crateDark', 4.5, -11.0, 1.2);

  // Corner pylons and floodlight rigs.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      solid('metalDark', sx * (W - 1.4), sz * (D - 1.4), 1.4, 1.4, 6.4);
      box('accent', sx * (W - 1.4), 6.5, sz * (D - 1.4), 1.5, 0.16, 1.5);
      cone('metalDark', sx * (W - 1.4), 7.2, sz * (D - 1.4), 0.9, 1.2, 4);
    }
  }
  for (const [x, z] of [[-10, -6], [10, -6], [-10, 6], [10, 6]]) {
    cyl('metalDark', x, 3.4, z, 0.12, 6.8, 8);
    box('metalDark', x, 6.85, z, 0.16, 0.16, 2.8);
    box('lamp', x, 6.72, z, 0.72, 0.12, 0.5);
    k.solids.push({ x, z, w: 0.28, d: 0.28, top: 3.0, base: 0 });
    k.lights.push({ x, y: 6.2, z, color: 0xffe0b0, intensity: 22, distance: 24 });
  }
  k.lights.push({ x: 0, y: 3.0, z: 0, color: 0xffa24a, intensity: 18, distance: 20 });
  k.lights.push({ x: -15, y: 3.4, z: 0, color: 0x6fdcff, intensity: 15, distance: 20 });
  k.lights.push({ x: 15, y: 3.4, z: 0, color: 0x6fdcff, intensity: 15, distance: 20 });

  // Skyline outside the walls.
  for (const [x, z, w, h, d] of [[-32, -22, 12, 18, 12], [32, -22, 14, 24, 12], [-34, 22, 13, 16, 12], [34, 20, 12, 20, 12], [0, -30, 18, 26, 12], [0, 32, 18, 18, 12]]) {
    box('skyDark', x, h / 2, z, w, h, d, 0, true);
    box('accentCool', x, h - 1.2, z + d / 2 + 0.05, w * 0.7, 0.28, 0.1, 0, true);
    box('accent', x, h * 0.55, z + d / 2 + 0.05, w * 0.55, 0.24, 0.1, 0, true);
  }
  for (let i = -3; i <= 3; i++) box('sky', i * 8, 15 + Math.abs(i) * 1.1, -28, 0.2, 0.2, 42, 0, true);

  const enemySpawns = [
    { x: -13, z: -9, patrol: [[-13, -9], [-13, -2], [-16, 0]] },
    { x: 13, z: -9, patrol: [[13, -9], [13, -2], [16, 0]] },
    { x: -13, z: 8, patrol: [[-13, 8], [-17, 6], [-13, 3]] },
    { x: 13, z: 8, patrol: [[13, 8], [17, 6], [13, 3]] },
    { x: 0, z: -11, patrol: [[0, -11], [-3, -9], [3, -9]] },
    { x: 0, z: 10, patrol: [[0, 10], [-3, 9], [3, 9]] },
    { x: -3.5, z: -2, patrol: [[-3.5, -2], [-2, 3], [2.5, 3]] },
    { x: 3.5, z: 2, patrol: [[3.5, 2], [2, -3], [-2.5, -3]] },
    { x: -8, z: -11, patrol: [[-8, -11], [-5, -8], [-9, -7]] },
    { x: 8, z: 11, patrol: [[8, 11], [5, 8], [9, 7]] },
    { x: -15, z: 0, patrol: [[-15, 0], [-12, 2], [-12, -2]] },
    { x: 15, z: 0, patrol: [[15, 0], [12, -2], [12, 2]] },
  ];

  return k.finish({
    id: 'killhouse', name: 'Killhouse Sector 7', spawn: { x: 0, z: 13.5 },
    enemySpawns, enemyCount: 7,
    fog: { color: 0x141c29, density: 0.0042 },
    sunIntensity: 2.7, sunColor: 0xffe4c4, skyExposure: 1.0, sky: 'night', ambient: 'dust', exposure: 1.12,
    hemi: { sky: 0x7b96d8, ground: 0x2a2622, intensity: 0.82 }, fill: { color: 0x6fb8ff, intensity: 0.5 },
  });
}

const extraCache = new Map();

export function buildExtraMap(id) {
  if (extraCache.has(id)) return extraCache.get(id);
  let m = null;
  if (id === 'killhouse') m = buildKillhouse();
  else if (id === 'frost') m = buildFrost();
  else if (id === 'harbor') m = buildHarbor();
  else if (id === 'neon') m = buildNeon();
  else if (id === 'ruins') m = buildRuins();
  else if (id === 'gungame') m = buildGunGameArena();
  else if (id === 'battlefield') m = buildBattlefield();
  else if (id === 'sandbox') m = buildSandbox();
  else if (id === 'mikulandia') m = buildMikuLandia();
  if (m) extraCache.set(id, m);
  return m;
}
