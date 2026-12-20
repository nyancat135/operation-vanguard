import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { IMPORTED_MAP_IDS, IMPORTED_MAPS } from './importedMapData.js';

/* Imported Sketchfab maps: Resoforge Arena (Space_One) and Industrial Zone (novikto).
   The glTF geometry is rendered from the preloaded templates; movement, bullets and
   camera use the generated 0.5 m collision grid + a light invisible collision mesh. */

const templates = { resoforge: null, industrial: null, tdm: null };
let detailTex = null;

function getDetailTex() {
  if (detailTex) return detailTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  let seed = 1337;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 256 * 256; i++) {
    const n = 118 + Math.floor(rnd() * 44) + Math.sin((i % 256) * 0.39) * 4;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = n;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  detailTex = new THREE.CanvasTexture(c);
  detailTex.wrapS = detailTex.wrapT = THREE.RepeatWrapping;
  detailTex.repeat.set(5, 5);
  detailTex.colorSpace = THREE.NoColorSpace;
  return detailTex;
}

const RESO_MAT = {
  material: { roughness: 0.72, metalness: 0.04 },
  '3.015': { roughness: 0.72, metalness: 0.04 },
  '3.010': { roughness: 0.72, metalness: 0.04 },
  Point: { roughness: 0.7, metalness: 0.05 },
  material_3: { roughness: 0.55, metalness: 0.12 },
  material_4: { roughness: 0.42, metalness: 0.42 },
  material_6: { roughness: 0.5, metalness: 0.08 },
  blue: { roughness: 0.46, metalness: 0.35 },
  material_8: { roughness: 0.62, metalness: 0.18 },
  material_9: { roughness: 0.5, metalness: 0.1 },
  barier: { roughness: 0.58, metalness: 0.28 },
  material_11: { roughness: 0.5, metalness: 0.35 },
  stair: { roughness: 0.68, metalness: 0.2 },
  plane: { roughness: 0.86, metalness: 0.08 },
};

/* One-time upgrade of the raw glTF template for realistic rendering, called at boot. */
export function setupImportedTemplate(id, scene) {
  if (!scene) return;
  templates[id] = scene;
  scene.updateMatrixWorld(true);
  const detail = getDetailTex();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      m.envMapIntensity = 1.25;
      if (m.map) {
        m.map.colorSpace = THREE.SRGBColorSpace;
        m.map.anisotropy = 8;
        m.map.needsUpdate = true;
      }
      if (m.normalMap) {
        m.normalMap.anisotropy = 8;
        m.normalMap.needsUpdate = true;
        m.normalScale.set(1.15, 1.15);
      }
      if (id === 'industrial') {
        if (m.name === 'Glass') {
          m.transparent = true;
          m.opacity = 0.28;
          m.roughness = 0.08;
          m.metalness = 0.1;
          m.color.setHex(0x9fc4e8);
          m.depthWrite = false;
        } else {
          m.roughness = Math.min(0.92, Math.max(0.38, (m.roughness ?? 0.8) * 0.84));
          m.metalness = m.name === 'Color_Profile' ? 0.72 : Math.min(0.3, (m.metalness ?? 0) * 0.7 + 0.05);
        }
      } else if (id === 'tdm') {
        // Fps Tdm Map by Riyan: brick, concrete, corrugated metal, wood and team-colour tiles.
        const metal = m.name === 'material_9';
        m.roughness = metal ? 0.48 : (m.name === 'material_1' || m.name === 'material_6' || m.name === 'material_11' || m.name === 'material_12' || m.name === 'material_13' || m.name === 'material_14' || m.name === 'material_18') ? 0.86 : 0.78;
        m.metalness = metal ? 0.38 : 0.03;
        if (o.geometry && o.geometry.attributes.uv && !m.bumpMap && !metal) {
          m.bumpMap = detail;
          m.bumpScale = 0.022;
          m.roughnessMap = detail;
        }
        m.side = THREE.FrontSide;
      } else if (id === 'resoforge') {
        const cfg = RESO_MAT[m.name] || { roughness: 0.6, metalness: 0.2 };
        m.roughness = cfg.roughness;
        m.metalness = cfg.metalness;
        // The raw Resoforge textures are very saturated orange/red. Cool and mute the
        // albedo a little so the warehouse reads as weathered paint under real light.
        if (m.color) m.color.multiply(new THREE.Color(0.94, 0.94, 0.97));
        if (o.geometry && o.geometry.attributes.uv && !m.bumpMap) {
          m.bumpMap = detail;
          m.bumpScale = 0.035;
          m.roughnessMap = detail;
        }
        m.side = THREE.FrontSide;
      }
      m.needsUpdate = true;
    }
  });
}

function buildCollisionMesh(id, grid) {
  const { cell, x0, nx, ny, y0, top } = grid;
  const geos = [];
  for (let iy = 0; iy < ny; iy++) {
    let ix = 0;
    while (ix < nx) {
      const cm = top[iy * nx + ix];
      if (!cm) { ix++; continue; }
      let ix1 = ix;
      while (ix1 + 1 < nx && top[iy * nx + ix1 + 1] === cm) ix1++;
      const h = cm * 0.01;
      const w = (ix1 - ix + 1) * cell;
      const cx = x0 + (ix + (ix1 - ix + 1) / 2) * cell;
      const cz = -(y0 + (iy + 0.5) * cell);
      const g = new THREE.BoxGeometry(w, h, cell).toNonIndexed();
      g.translate(cx, h / 2, cz);
      geos.push(g);
      ix = ix1 + 1;
    }
  }
  // Collision floor so bullets/camera hit the ground even over open cells.
  const fw = nx * cell, fd = ny * cell;
  const floor = new THREE.BoxGeometry(fw, 0.2, fd).toNonIndexed();
  floor.translate(x0 + fw / 2, -0.1, -(y0 + fd / 2));
  geos.push(floor);
  const merged = mergeGeometries(geos, false);
  const mesh = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  mesh.name = `${id}_collision`;
  mesh.frustumCulled = false;
  return mesh;
}

const VISUAL = {
  resoforge: {
    name: 'Resoforge Arena', sub: 'RESOFORGE ARENA',
    enemyCount: 8,
    atmosphere: {
      fog: { color: 0x141c28, density: 0.0052 },
      sunIntensity: 0.86, sunColor: 0xb9caff, sunDir: [-0.38, 0.78, 0.36], skyExposure: 0.95, sky: 'night', ambient: 'dust', exposure: 1.19,
      hemi: { sky: 0x8fa3d8, ground: 0x2b2622, intensity: 0.8 }, fill: { color: 0x7fa8ff, intensity: 0.52 },
    },
    lights: [
      { x: -12, y: 14.4, z: -34, color: 0xffc48a, intensity: 120, distance: 36 },
      { x: 12, y: 14.4, z: -34, color: 0xffc48a, intensity: 120, distance: 36 },
      { x: -12, y: 14.4, z: -19, color: 0xffd0a0, intensity: 115, distance: 36 },
      { x: 12, y: 14.4, z: -19, color: 0xffd0a0, intensity: 115, distance: 36 },
      { x: 0, y: 13.6, z: -7, color: 0x9fc8ff, intensity: 85, distance: 32 },
      { x: 0, y: 13.6, z: -40, color: 0x9fc8ff, intensity: 80, distance: 30 },
    ],
    lampColor: 0xffd9a8,
    viewOffset: { x: 0, z: -21 },
  },
  industrial: {
    name: 'Industrial Zone', sub: 'INDUSTRIAL ZONE',
    enemyCount: 8,
    atmosphere: {
      fog: { color: 0xb7c4d2, density: 0.0026 },
      sunIntensity: 3.55, sunColor: 0xffe3bd, sunDir: [-0.46, 0.64, 0.4], skyExposure: 1.04, sky: 'day', ambient: 'dust', exposure: 1.04,
      hemi: { sky: 0xb8d0ff, ground: 0x6c6254, intensity: 0.92 }, fill: { color: 0x9bb6ff, intensity: 0.48 },
    },
    lights: [
      { x: 16, y: 10.8, z: 16, color: 0xffc37a, intensity: 52, distance: 30 },
      { x: -24, y: 10.8, z: 4, color: 0xffc37a, intensity: 52, distance: 30 },
      { x: 32, y: 10.8, z: -16, color: 0xffc37a, intensity: 48, distance: 28 },
      { x: -16, y: 10.8, z: -24, color: 0xffc37a, intensity: 48, distance: 28 },
      { x: 0, y: 10.8, z: 34, color: 0xffd090, intensity: 48, distance: 28 },
    ],
    lampColor: 0xffd7a0,
    viewOffset: { x: 0, z: 0 },
  },
  tdm: {
    name: 'FPS TDM Arena', sub: 'FPS TDM ARENA',
    enemyCount: 8,
    atmosphere: {
      fog: { color: 0xb9c7d4, density: 0.0020 },
      sunIntensity: 3.2, sunColor: 0xffe8c4, sunDir: [-0.42, 0.7, 0.34], skyExposure: 1.0, sky: 'day', ambient: 'dust', exposure: 1.05,
      hemi: { sky: 0xbdd4f5, ground: 0x6a5c4e, intensity: 0.9 }, fill: { color: 0xa4baff, intensity: 0.42 },
    },
    lights: [
      { x: -20.5, y: 11.2, z: 24.5, color: 0xffd29a, intensity: 56, distance: 30 },
      { x: 20.5, y: 11.2, z: 24.5, color: 0xffd29a, intensity: 56, distance: 30 },
      { x: -20.5, y: 11.2, z: -24.5, color: 0xffd29a, intensity: 56, distance: 30 },
      { x: 20.5, y: 11.2, z: -24.5, color: 0xffd29a, intensity: 56, distance: 30 },
      { x: 0, y: 12.8, z: 10.5, color: 0xffe0b0, intensity: 64, distance: 32 },
    ],
    lampColor: 0xffd9a8,
    viewOffset: { x: 0, z: 40.5 },
  },
};

export function buildImportedMap(id) {
  if (!IMPORTED_MAP_IDS.includes(id)) return null;
  const entry = IMPORTED_MAPS[id];
  const style = VISUAL[id];
  const meta = entry.meta;
  const grid = entry.grid;
  const group = new THREE.Group();
  group.name = `${id}_imported`;
  const root = (templates[id] || new THREE.Group()).clone(true);
  root.scale.setScalar(meta.scale);
  root.position.set(-meta.centerX * meta.scale, -meta.groundY * meta.scale, -meta.centerZ * meta.scale);
  root.name = `${id}_gltf`;
  group.add(root);
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
  });

  // Ground / water base under the imported geometry.
  const baseMat = id === 'industrial'
    ? new THREE.MeshStandardMaterial({ color: 0x263646, roughness: 0.16, metalness: 0.55, envMapIntensity: 1.1 })
    : new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.94, metalness: 0.05 });
  const base = new THREE.Mesh(new THREE.PlaneGeometry(340, 340), baseMat);
  base.rotation.x = -Math.PI / 2;
  base.position.y = id === 'industrial' ? -2.4 : -0.08;
  base.receiveShadow = true;
  base.name = `${id}_base`;
  group.add(base);

  // Ceiling / street lamps that match the gameplay lights.
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfff0d8, roughness: 0.35, emissive: style.lampColor, emissiveIntensity: 2.8,
  });
  for (const l of style.lights) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(id === 'resoforge' ? 0.26 : 0.2, 10, 8), lampMat);
    lamp.position.set(l.x, l.y + (id === 'resoforge' ? 0.3 : -0.45), l.z);
    group.add(lamp);
  }

  const collisionMesh = buildCollisionMesh(id, grid);
  group.add(collisionMesh);

  // Battlefield capture flags exist only on the Battlefield map. Imported maps build none.
  const flags = [];
  const enemySpawns = (meta.enemySpawns || []).map((s) => ({
    ...s, patrol: (s.patrol || [[s.x, s.z]]).map((p) => [...p]),
  }));
  const pickups = (meta.pickups || []).map((p) => ({ ...p }));

  return {
    id, name: style.name, sub: style.sub,
    spawn: { ...meta.spawn },
    enemySpawns, enemyCount: style.enemyCount,
    blueSpawns: meta.blueSpawns, redSpawns: meta.redSpawns,
    flags, pickups,
    lights: style.lights,
    group, collisionMesh, grid,
    ...style.atmosphere,
  };
}
