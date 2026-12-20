import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyNamedPbr } from './textures.js';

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

/* ------------------------------------------------------------------ */
/* Map 2: Dune Outpost                                                 */
/* A sunset desert fort built procedurally. Geometry is merged per      */
/* material so the whole map draws in about 20 calls.                   */
/* ------------------------------------------------------------------ */

const CELL = 0.25;
const X0 = -28;
const Y0 = -28;
const NX = 224;
const NY = 224;

function textTexture(text, { w = 512, h = 128, bg = '#2a1c12', fg = '#ffd699', border = '#ff9a45', font = '800 64px Inter, Arial, sans-serif' } = {}) {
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

export function buildOutpost() {
  const group = new THREE.Group();
  group.name = 'DuneOutpost';
  const skyGroup = new THREE.Group();
  skyGroup.name = 'DuneOutpostSkyline';
  group.add(skyGroup);

  const mats = {
    sand: new THREE.MeshStandardMaterial({ color: 0xc79a62, roughness: 0.96, metalness: 0.0 }),
    sandDark: new THREE.MeshStandardMaterial({ color: 0xa87a48, roughness: 0.96 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xb9a58b, roughness: 0.9 }),
    concreteDark: new THREE.MeshStandardMaterial({ color: 0x7d6f5e, roughness: 0.92 }),
    adobe: new THREE.MeshStandardMaterial({ color: 0xc98f5a, roughness: 0.93 }),
    adobeLight: new THREE.MeshStandardMaterial({ color: 0xdcb07a, roughness: 0.93 }),
    terracotta: new THREE.MeshStandardMaterial({ color: 0xb35a3c, roughness: 0.85 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6e4526, roughness: 0.82 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x4a2d18, roughness: 0.85 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x5b6068, roughness: 0.45, metalness: 0.8 }),
    metalDark: new THREE.MeshStandardMaterial({ color: 0x2f333a, roughness: 0.42, metalness: 0.85 }),
    olive: new THREE.MeshStandardMaterial({ color: 0x5a5f3a, roughness: 0.72, metalness: 0.15 }),
    teal: new THREE.MeshStandardMaterial({ color: 0x2f7f7a, roughness: 0.6, metalness: 0.25 }),
    red: new THREE.MeshStandardMaterial({ color: 0xa83a2a, roughness: 0.68, metalness: 0.15 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.62, metalness: 0.2 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0xd8c7a4, roughness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 0.25, metalness: 0.2, emissive: 0xffa24a, emissiveIntensity: 1.35 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffe0b0, roughness: 0.4, emissive: 0xffc070, emissiveIntensity: 2.6 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x3f6b3a, roughness: 0.85 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.92 }),
    sky: new THREE.MeshStandardMaterial({ color: 0x9a6a48, roughness: 1.0 }),
    skyDark: new THREE.MeshStandardMaterial({ color: 0x6e4a36, roughness: 1.0 }),
  };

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
  const cyl = (key, x, y, z, r, h, seg = 12, rx = 0, rz = 0, sky = false) => pushGeo(key, new THREE.CylinderGeometry(r, r, h, seg), x, y, z, 0, rx, rz, sky);
  const cone = (key, x, y, z, r, h, seg = 8, sky = false) => pushGeo(key, new THREE.ConeGeometry(r, h, seg), x, y, z, 0, 0, 0, sky);
  const plane = (key, x, y, z, w, d, ry = 0, sky = false) => pushGeo(key, new THREE.PlaneGeometry(w, d), x, y, z, ry, -Math.PI / 2, 0, sky);

  // Solid box: visual + collision + grid height.
  function solid(key, x, z, w, d, h, y0 = 0, ry = 0) {
    box(key, x, y0 + h / 2, z, w, h, d, ry);
    solids.push({ x, z, w, d, top: y0 + h, base: y0 });
  }

  /* ---------------- Ground ---------------- */
  plane('sand', 0, 0, 0, 64, 64);
  plane('concrete', 0, 0.015, -1, 26, 30);
  plane('concreteDark', 0, 0.022, 20, 7, 12);
  plane('concreteDark', 0, 0.022, -20, 6, 12);
  // Road stripes
  for (let i = 0; i < 6; i++) plane('canvas', 0, 0.03, 15 + i * 1.8, 0.22, 1.0);

  /* ---------------- Perimeter walls ---------------- */
  const wallH = 3.2;
  solid('adobe', 0, -26, 52.6, 0.7, wallH);
  solid('adobe', 26, 0, 0.7, 52.6, wallH);
  solid('adobe', -26, 0, 0.7, 52.6, wallH);
  solid('adobe', -15, 26, 22.6, 0.7, wallH);
  solid('adobe', 15, 26, 22.6, 0.7, wallH);
  // Gate towers
  for (const sx of [-1, 1]) {
    solid('adobeLight', sx * 5.2, 26, 2.6, 2.6, 5.6);
    box('adobe', sx * 5.2, 5.75, 26, 3.0, 0.3, 3.0);
    box('woodDark', sx * 5.2, 5.95, 26, 2.2, 0.12, 2.2);
    box('glass', sx * 5.2, 4.2, 24.68, 1.0, 0.8, 0.06);
    box('lamp', sx * 5.2, 5.0, 24.62, 0.35, 0.35, 0.12);
  }
  // Gate beam + sign
  box('woodDark', 0, 4.4, 26, 8.4, 0.5, 0.5);
  box('adobe', 0, 4.9, 26, 9.0, 0.25, 0.8);
  // Crenellations along walls
  for (let i = -24; i <= 24; i += 3) {
    if (Math.abs(i) > 3.5) {
      box('adobeLight', i, wallH + 0.25, -26, 1.2, 0.5, 0.8);
      box('adobeLight', i, wallH + 0.25, 26, 1.2, 0.5, 0.8);
    }
    box('adobeLight', -26, wallH + 0.25, i, 0.8, 0.5, 1.2);
    box('adobeLight', 26, wallH + 0.25, i, 0.8, 0.5, 1.2);
  }
  // Corner towers
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    solid('adobeLight', sx * 25.4, sz * 25.4, 3.2, 3.2, 6.4);
    box('adobe', sx * 25.4, 6.55, sz * 25.4, 3.8, 0.3, 3.8);
    box('woodDark', sx * 25.4, 6.8, sz * 25.4, 2.6, 0.16, 2.6);
    box('lamp', sx * 25.4, 5.2, sz * 25.4 - sz * 1.62, 0.32, 0.32, 0.12);
  }

  /* ---------------- Buildings ---------------- */
  // 1. North barracks
  solid('adobe', -10, -20, 12, 8, 6.2);
  box('adobeLight', -10, 6.32, -20, 12.7, 0.24, 8.7);
  for (const [dx, dz, w, d] of [[0, -4.2, 12.7, 0.3], [0, 4.2, 12.7, 0.3], [-6.2, 0, 0.3, 8.7], [6.2, 0, 0.3, 8.7]]) {
    box('adobe', -10 + dx, 6.65, -20 + dz, w, 0.45, d);
  }
  for (const wx of [-14.2, -12.2, -7.8, -5.8]) {
    box('glass', wx, 3.3, -15.96, 1.0, 1.25, 0.08);
    box('glass', wx, 4.9, -15.96, 1.0, 1.25, 0.08);
    box('woodDark', wx, 2.62, -15.9, 1.2, 0.1, 0.16);
    box('woodDark', wx, 4.22, -15.9, 1.2, 0.1, 0.16);
    box('woodDark', wx, 5.58, -15.9, 1.2, 0.1, 0.16);
  }
  box('woodDark', -10, 1.15, -15.95, 1.3, 2.3, 0.12);
  box('terracotta', -10, 2.72, -15.3, 2.8, 0.12, 1.4, 0.0);
  box('concrete', -10, 0.08, -15.5, 2.2, 0.16, 1.0);
  // Roof clutter
  box('metal', -13.5, 6.75, -21.5, 1.3, 0.7, 1.0);
  box('metal', -6.2, 6.75, -21.5, 1.3, 0.7, 1.0);
  cyl('metal', -12.5, 7.3, -18.2, 0.9, 1.7, 14);
  cone('metalDark', -12.5, 8.35, -18.2, 1.0, 0.4, 14);
  cyl('metalDark', -7.0, 7.8, -19.0, 0.05, 2.6, 8);
  box('red', -7.0, 9.1, -19.0, 0.12, 0.12, 0.12);

  // 2. East garage
  solid('concrete', 16, -14, 12, 10, 5.2);
  box('concreteDark', 16, 5.32, -14, 12.7, 0.24, 10.7);
  box('metalDark', 16, 1.7, -8.96, 4.4, 3.4, 0.1);
  for (let i = 0; i < 5; i++) box('metal', 14.2 + i * 0.9, 1.7, -8.9, 0.08, 3.3, 0.06);
  box('glass', 12.2, 3.6, -8.96, 1.1, 1.0, 0.08);
  box('glass', 19.8, 3.6, -8.96, 1.1, 1.0, 0.08);
  box('terracotta', 16, 3.75, -8.2, 5.4, 0.12, 1.6);
  box('metal', 13.5, 5.8, -17.5, 1.4, 0.8, 1.1);
  box('metal', 19.0, 5.8, -17.5, 1.4, 0.8, 1.1);
  cyl('metalDark', 19.5, 6.4, -11.5, 0.7, 1.4, 12);
  // Garage sign
  const garageSign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), new THREE.MeshBasicMaterial({ map: textTexture('GARAGE', { w: 512, h: 128, font: '800 70px Inter, Arial, sans-serif' }), toneMapped: false }));
  garageSign.position.set(16, 4.55, -8.86);
  group.add(garageSign);

  // 3. West market building
  solid('adobeLight', -17, 7, 10, 10, 5.6);
  box('adobe', -17, 5.72, 7, 10.7, 0.24, 10.7);
  for (const wz of [3.6, 6.2, 8.8, 11.2]) {
    box('glass', -11.96, 3.2, wz, 0.08, 1.2, 1.0);
    box('woodDark', -11.9, 2.52, wz, 0.16, 0.1, 1.2);
  }
  box('woodDark', -11.95, 1.15, 5.0, 0.12, 2.3, 1.3);
  // Striped awning on east face
  for (let i = 0; i < 8; i++) {
    box(i % 2 ? 'red' : 'canvas', -11.2, 2.75, 2.6 + i * 0.9, 1.5, 0.1, 0.9, 0, false);
  }
  box('woodDark', -11.2, 2.55, 2.6, 0.1, 0.1, 6.6);
  box('woodDark', -11.2, 2.55, 8.9, 0.1, 0.1, 6.6);
  const marketSign = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.75), new THREE.MeshBasicMaterial({ map: textTexture('MARKET', { w: 512, h: 128, font: '800 70px Inter, Arial, sans-serif' }), toneMapped: false }));
  marketSign.position.set(-11.86, 4.35, 7);
  marketSign.rotation.y = Math.PI / 2;
  group.add(marketSign);
  box('metal', -19.5, 6.15, 4.5, 1.3, 0.7, 1.0);
  cyl('metal', -19.5, 6.7, 9.5, 0.8, 1.5, 12);

  // 4. South-east shed
  solid('adobe', 15, 13, 6, 6, 3.4);
  box('woodDark', 15, 3.52, 13, 6.7, 0.2, 6.7);
  box('woodDark', 15, 1.1, 9.96, 1.1, 2.2, 0.1);
  box('glass', 17.0, 2.2, 9.96, 0.8, 0.8, 0.08);
  box('metal', 15, 3.85, 13, 1.2, 0.5, 0.9);

  // 5. Central watchtower
  solid('adobe', 0, -6, 4.2, 4.2, 4.4);
  box('adobeLight', 0, 4.5, -6, 4.8, 0.22, 4.8);
  for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
    box('woodDark', dx, 5.6, -6 + dz, 0.18, 2.2, 0.18);
  }
  box('wood', 0, 5.35, -4.35, 3.4, 0.9, 0.12);
  box('wood', 0, 5.35, -7.65, 3.4, 0.9, 0.12);
  box('wood', -1.65, 5.35, -6, 0.12, 0.9, 3.4);
  box('wood', 1.65, 5.35, -6, 0.12, 0.9, 3.4);
  cone('terracotta', 0, 7.25, -6, 2.9, 1.5, 4);
  box('lamp', 0, 6.55, -4.1, 0.4, 0.4, 0.16);
  // Ladder
  for (const dx of [-0.25, 0.25]) box('metal', dx, 2.2, -3.82, 0.06, 4.4, 0.06);
  for (let i = 0; i < 9; i++) box('metal', 0, 0.4 + i * 0.45, -3.82, 0.55, 0.05, 0.05);
  const towerSign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.85), new THREE.MeshBasicMaterial({ map: textTexture('DUNE OUTPOST', { w: 512, h: 128, font: '800 62px Inter, Arial, sans-serif' }), toneMapped: false }));
  towerSign.position.set(0, 3.35, -3.84);
  group.add(towerSign);

  // 6. Water tower
  solid('metalDark', -20, -20, 2.6, 2.6, 3.0);
  for (const [dx, dz] of [[-1.0, -1.0], [1.0, -1.0], [-1.0, 1.0], [1.0, 1.0]]) {
    cyl('metal', -20 + dx, 3.4, -20 + dz, 0.09, 6.8, 8);
  }
  cyl('metal', -20, 7.2, -20, 1.9, 2.4, 16);
  cone('metalDark', -20, 8.75, -20, 2.1, 0.7, 16);
  box('metal', -20, 5.9, -20, 4.4, 0.12, 0.12);

  /* ---------------- Props & cover ---------------- */
  function sandbagWall(x, z, len, alongX = true, rows = 4) {
    const bagW = 0.52, bagH = 0.27, bagD = 0.34;
    const n = Math.max(1, Math.round(len / bagW));
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * bagW * 0.5;
      for (let i = 0; i < n; i++) {
        const u = -len / 2 + bagW * 0.5 + i * bagW + (r % 2 ? bagW * 0.5 : 0) - (r % 2 ? bagW * 0.25 : 0);
        if (u > len / 2 - bagW * 0.25) continue;
        const y = bagH * 0.5 + r * bagH;
        const key = (i + r) % 3 === 0 ? 'sandDark' : 'adobeLight';
        if (alongX) box(key, x + u, y, z + (r % 2 ? 0.03 : -0.03), bagW * 0.96, bagH * 0.94, bagD, (Math.random() - 0.5) * 0.12);
        else box(key, x + (r % 2 ? 0.03 : -0.03), y, z + u, bagD, bagH * 0.94, bagW * 0.96, (Math.random() - 0.5) * 0.12);
      }
    }
    const top = rows * bagH + 0.02;
    if (alongX) solids.push({ x, z, w: len, d: bagD + 0.08, top, base: 0 });
    else solids.push({ x, z, w: bagD + 0.08, d: len, top, base: 0 });
  }
  function barrier(x, z, ry = 0) {
    const alongX = Math.abs(Math.sin(ry)) < 0.5;
    const w = alongX ? 2.2 : 0.5, d = alongX ? 0.5 : 2.2;
    box('concrete', x, 0.42, z, w, 0.84, d, ry);
    box('concreteDark', x, 0.9, z, w * 0.82, 0.14, d * 0.82, ry);
    for (let i = -1; i <= 1; i++) {
      if (alongX) box(i % 2 ? 'yellow' : 'metalDark', x + i * 0.62, 0.62, z + (d / 2 + 0.005) * (i === 0 ? 1 : 1), 0.5, 0.22, 0.02, ry);
      else box(i % 2 ? 'yellow' : 'metalDark', x + (w / 2 + 0.005), 0.62, z + i * 0.62, 0.02, 0.22, 0.5, ry);
    }
    solids.push({ x, z, w, d, top: 0.98, base: 0 });
  }
  function crate(x, z, size = 1.0, y0 = 0, ry = 0) {
    box('wood', x, y0 + size / 2, z, size, size, size, ry);
    const t = 0.07;
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      box('woodDark', x + dx * (size / 2 - t / 2), y0 + size / 2, z + dz * (size / 2 - t / 2), t, size + 0.02, t, ry);
    }
    box('woodDark', x, y0 + size - t / 2, z, size + 0.02, t, size + 0.02, ry);
    box('woodDark', x, y0 + t / 2, z, size + 0.02, t, size + 0.02, ry);
    solids.push({ x, z, w: size, d: size, top: y0 + size, base: y0 });
  }
  function barrel(x, z, key = 'red') {
    cyl(key, x, 0.46, z, 0.3, 0.92, 12);
    cyl('metalDark', x, 0.3, z, 0.315, 0.05, 12);
    cyl('metalDark', x, 0.62, z, 0.315, 0.05, 12);
    solids.push({ x, z, w: 0.62, d: 0.62, top: 0.92, base: 0 });
  }
  function tireStack(x, z) {
    for (let i = 0; i < 3; i++) cyl('tire', x, 0.14 + i * 0.26, z, 0.42, 0.24, 14);
    solids.push({ x, z, w: 0.84, d: 0.84, top: 0.82, base: 0 });
  }
  function palm(x, z, h = 6.2) {
    cyl('trunk', x, h / 2, z, 0.2, h, 8);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.3;
      const leaf = new THREE.ConeGeometry(0.42, 2.6, 4);
      leaf.rotateX(Math.PI / 2);
      pushGeo('leaf', leaf, x + Math.cos(a) * 1.15, h + 0.15, z + Math.sin(a) * 1.15, -a + Math.PI / 2, 0.5, 0);
    }
    cone('leaf', x, h + 0.2, z, 0.7, 1.0, 6);
    solids.push({ x, z, w: 0.5, d: 0.5, top: 3.0, base: 0 });
  }
  function lampPost(x, z, withLight = true) {
    cyl('metalDark', x, 2.1, z, 0.08, 4.2, 8);
    box('metalDark', x, 4.15, z, 0.9, 0.08, 0.08);
    box('lamp', x + 0.38, 4.05, z, 0.3, 0.14, 0.22);
    solids.push({ x, z, w: 0.24, d: 0.24, top: 3.0, base: 0 });
    if (withLight) lights.push({ x: x + 0.38, y: 3.9, z, color: 0xffb066, intensity: 11, distance: 15 });
  }
  function container(x, z, w, d, key) {
    solid(key, x, z, w, d, 2.6);
    box('metalDark', x, 2.62, z, w + 0.06, 0.08, d + 0.06);
    box('metalDark', x, 0.04, z, w + 0.06, 0.08, d + 0.06);
    const alongX = w > d;
    const len = alongX ? w : d;
    for (let i = -Math.floor(len / 2) + 0.4; i < len / 2; i += 0.45) {
      if (alongX) {
        box('metalDark', x + i, 1.3, z + d / 2 + 0.01, 0.08, 2.4, 0.03);
        box('metalDark', x + i, 1.3, z - d / 2 - 0.01, 0.08, 2.4, 0.03);
      } else {
        box('metalDark', x + w / 2 + 0.01, 1.3, z + i, 0.03, 2.4, 0.08);
        box('metalDark', x - w / 2 - 0.01, 1.3, z + i, 0.03, 2.4, 0.08);
      }
    }
  }
  function stall(x, z, ry = 0) {
    const alongX = Math.abs(Math.sin(ry)) < 0.5;
    const w = alongX ? 2.8 : 1.0, d = alongX ? 1.0 : 2.8;
    solid('wood', x, z, w, d, 1.0);
    for (const [dx, dz] of [[-1.3, -0.55], [1.3, -0.55], [-1.3, 0.55], [1.3, 0.55]]) {
      const px = alongX ? x + dx : x + dz * 0.9;
      const pz = alongX ? z + dz : z + dx;
      box('woodDark', px, 1.2, pz, 0.1, 2.4, 0.1);
      solids.push({ x: px, z: pz, w: 0.16, d: 0.16, top: 2.4, base: 0 });
    }
    for (let i = 0; i < 6; i++) {
      const u = -1.35 + i * 0.54;
      if (alongX) box(i % 2 ? 'red' : 'canvas', x + u, 2.5, z, 0.54, 0.08, 1.7, 0);
      else box(i % 2 ? 'red' : 'canvas', x, 2.5, z + u, 1.7, 0.08, 0.54, 0);
    }
    // goods on the counter
    box('teal', x - 0.6, 1.12, z, 0.35, 0.24, 0.35);
    box('yellow', x + 0.1, 1.1, z, 0.4, 0.2, 0.3);
    box('red', x + 0.7, 1.12, z, 0.3, 0.24, 0.3);
  }
  function truck(x, z) {
    solid('olive', x, z, 2.5, 5.6, 2.5);
    box('olive', x, 2.55, z - 0.6, 2.55, 0.1, 4.2);
    box('metalDark', x, 1.5, z + 2.55, 2.3, 1.5, 0.5);
    box('glass', x, 2.05, z + 2.82, 1.9, 0.6, 0.06);
    for (const [dx, dz] of [[-1.2, -1.7], [1.2, -1.7], [-1.2, 1.5], [1.2, 1.5]]) {
      cyl('tire', x + dx, 0.48, z + dz, 0.48, 0.3, 14, 0, Math.PI / 2);
    }
    box('metalDark', x, 2.7, z - 0.6, 2.2, 0.12, 3.8);
  }

  // Sandbag cover
  sandbagWall(-4, 8, 3.2, true);
  sandbagWall(5, 3, 3.2, true);
  sandbagWall(-7, -1, 2.8, false);
  sandbagWall(8, -3, 3.0, true);
  sandbagWall(-2, -13, 3.0, true);
  sandbagWall(12, 6, 2.6, false);
  sandbagWall(-12, 15, 2.8, true);

  // Jersey barriers
  barrier(3, 12, 0);
  barrier(-9, 12, 0);
  barrier(11, 1, Math.PI / 2);
  barrier(-11, -6, 0);
  barrier(2, -2, Math.PI / 2);
  barrier(-3, 19, 0);

  // Crates
  crate(-15, -14, 1.2);
  crate(-13.7, -14.2, 1.0);
  crate(-14.4, -14.1, 0.9, 1.2);
  crate(12.4, -7.4, 1.2);
  crate(13.7, -7.6, 1.0);
  crate(-12.6, 11.6, 1.2);
  crate(18.6, 8.2, 1.2);
  crate(5.4, 16.2, 1.0);
  crate(-4.2, 4.4, 1.0);
  crate(19.2, -4.8, 1.0);
  crate(-18.5, 14.5, 1.1);

  // Barrels
  barrel(-13.2, -15.2, 'red');
  barrel(-12.4, -15.5, 'teal');
  barrel(14.2, -9.4, 'yellow');
  barrel(15.1, -9.2, 'red');
  barrel(19.6, 7.0, 'teal');
  barrel(-11.4, 13.0, 'yellow');
  barrel(6.2, 15.2, 'red');
  barrel(-2.4, -10.2, 'teal');
  barrel(21.0, -2.0, 'red');

  // Tires
  tireStack(12.2, -5.6);
  tireStack(-12.4, 14.6);

  // Containers
  container(-19.5, -6.0, 2.5, 6.1, 'teal');
  container(19.5, 2.8, 6.1, 2.5, 'red');
  container(-7.5, 20.5, 6.1, 2.5, 'olive');

  // Market stalls
  stall(-7.2, 15.2, 0);
  stall(7.4, 16.4, 0);

  // Truck
  truck(10.5, 20.2);

  // Palms
  palm(-12.5, 18.5, 6.4);
  palm(12.5, 21.0, 6.0);
  palm(-22.5, 14.5, 6.8);
  palm(22.5, 14.0, 6.2);
  palm(-22.5, -14.5, 6.6);
  palm(22.5, -21.0, 6.4);
  palm(4.0, -21.5, 6.0);
  palm(-4.5, 11.5, 5.8);

  // Lamps
  lampPost(-6.0, 10.5, true);
  lampPost(6.0, 7.5, true);
  lampPost(-10.0, -8.0, true);
  lampPost(10.0, -10.0, true);
  lampPost(0.0, 18.5, false);

  // Cables between lamp posts
  const cable = (x1, y1, z1, x2, y2, z2) => {
    const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
    const len = a.distanceTo(b);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const g = new THREE.CylinderGeometry(0.015, 0.015, len, 5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
    if (!buckets.has('metalDark')) buckets.set('metalDark', []);
    buckets.get('metalDark').push(g);
  };
  cable(-6, 4.1, 10.5, 6, 4.1, 7.5);
  cable(6, 4.1, 7.5, 10, 4.1, -10);
  cable(-10, 4.1, -8, -6, 4.1, 10.5);
  cable(-6, 4.1, 10.5, 0, 4.1, 18.5);

  // Hanging string lights across the courtyard
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const x = -8 + t * 16;
    const y = 4.4 - Math.sin(t * Math.PI) * 0.7;
    const z = 13.5;
    box('lamp', x, y, z, 0.12, 0.12, 0.12);
  }

  /* ---------------- Skyline / dunes (no shadows) ---------------- */
  const duneSpots = [
    [-58, 10, 26, 11], [-52, -40, 30, 13], [-20, -62, 34, 14], [22, -64, 30, 12],
    [56, -38, 28, 12], [60, 8, 26, 10], [50, 46, 30, 12], [10, 62, 32, 11], [-34, 58, 28, 12],
  ];
  for (const [x, z, r, h] of duneSpots) cone('sky', x, h / 2 - 0.5, z, r, h, 7, true);
  const towers = [
    [-46, -52, 10, 22, 9], [-30, -58, 8, 16, 8], [40, -56, 12, 26, 10], [54, -30, 9, 18, 9],
    [56, 24, 11, 20, 9], [36, 54, 10, 17, 8], [-44, 46, 12, 21, 9], [-58, 20, 9, 15, 8],
  ];
  for (const [x, z, w, h, d] of towers) {
    box('skyDark', x, h / 2, z, w, h, d, 0, true);
    for (let i = 0; i < 4; i++) {
      box('sky', x + (i % 2 ? 1 : -1) * w * 0.22, h * 0.35 + i * h * 0.14, z + d / 2 + 0.02, w * 0.16, h * 0.06, 0.05, 0, true);
    }
  }

  /* ---------------- Build merged meshes ---------------- */
  for (const key of Object.keys(mats)) applyNamedPbr(mats[key], key, { normalScale: 0.85 });
  for (const [key, list] of buckets) {
    const merged = mergeGeometries(list, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mats[key] || mats.concrete);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `outpost_${key}`;
    group.add(mesh);
  }
  for (const [key, list] of skyBuckets) {
    const merged = mergeGeometries(list, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mats[key] || mats.sky);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.name = `outpost_sky_${key}`;
    skyGroup.add(mesh);
  }

  /* ---------------- Collision mesh ---------------- */
  const colGeos = [];
  for (const s of solids) {
    const g = new THREE.BoxGeometry(s.w, s.top - s.base, s.d).toNonIndexed();
    g.translate(s.x, (s.top + s.base) / 2, s.z);
    colGeos.push(g);
  }
  const groundGeo = new THREE.PlaneGeometry(64, 64).toNonIndexed();
  groundGeo.rotateX(-Math.PI / 2);
  colGeos.push(groundGeo);
  const colMerged = mergeGeometries(colGeos, false);
  const collisionMesh = new THREE.Mesh(colMerged, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  collisionMesh.name = 'outpost_collision';
  collisionMesh.frustumCulled = false;
  group.add(collisionMesh);

  /* ---------------- Grid ---------------- */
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
  const grid = {
    version: 2,
    cell: CELL, x0: X0, y0: Y0, nx: NX, ny: NY,
    ground: new Array(N).fill(0),
    spawn: [0, 0, -22],
    bounds: [-28, 28, -28, 28],
    top: topCm,
    blocked,
  };

  const enemySpawns = [
    { x: 0, z: 0, patrol: [[0, 0], [-3, 2], [2, 3]] },
    { x: -8, z: -10, patrol: [[-8, -10], [-5, -11], [-9, -4]] },
    { x: 8, z: -8, patrol: [[8, -8], [12, -4], [4, -10]] },
    { x: -9, z: 4, patrol: [[-9, 4], [-8, 10], [-4, 6]] },
    { x: 8, z: 12, patrol: [[8, 12], [3, 14], [9, 6]] },
    { x: 0, z: -15, patrol: [[0, -15], [-3, -12], [3, -12]] },
    // Extra points used when randomized deploy is on.
    { x: 0, z: 9, patrol: [[0, 9], [0, 5], [2, 7]] },
    { x: -15, z: -2, patrol: [[-15, -2], [-13, -3], [-14, -8]] },
    { x: 21, z: 10.5, patrol: [[21, 10.5], [19.5, 12], [20, 14]] },
    { x: 4, z: -20, patrol: [[4, -20], [7, -20], [4, -17]] },
  ];

  return {
    id: 'outpost',
    name: 'Dune Outpost',
    group,
    collisionMesh,
    grid,
    lights,
    enemySpawns,
    spawn: { x: 0, z: 22, yaw: 0 },
    fog: { color: 0xd98a52, density: 0.0072 },
    sunIntensity: 3.25,
    skyExposure: 1.0,
    ambient: 'dust',
    exposure: 1.06,
  };
}
