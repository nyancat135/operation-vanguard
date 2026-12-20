import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { applyPbr } from './textures.js';

/* ------------------------------------------------------------------ */
/* Shared high-detail gun materials + geometry helpers                 */
/* ------------------------------------------------------------------ */
let MATS = null;

export function getGunMats() {
  if (MATS) return MATS;
  const std = (color, metalness, roughness, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  MATS = {
    black: std(0x15171b, 0.82, 0.44),
    gunmetal: std(0x2b3038, 0.9, 0.34),
    steel: std(0x9aa1ab, 0.96, 0.26),
    darkSteel: std(0x3b414a, 0.9, 0.38),
    greySteel: std(0x646b75, 0.86, 0.36),
    polymer: std(0x1b1d21, 0.12, 0.74),
    tan: std(0x9a7a52, 0.22, 0.62),
    tanDark: std(0x6f5638, 0.2, 0.66),
    olive: std(0x4c5238, 0.28, 0.6),
    wood: std(0x7a4020, 0.05, 0.52),
    woodDark: std(0x4a2612, 0.05, 0.58),
    brass: std(0xc9a04a, 0.95, 0.3),
    lens: std(0x122b38, 0.6, 0.1, { emissive: 0x102c3c, emissiveIntensity: 0.4 }),
    lensBlue: std(0x0c2236, 0.75, 0.06, { emissive: 0x16405c, emissiveIntensity: 0.55 }),
    redLens: std(0x1a0c0c, 0.55, 0.14),
    reflexGlass: new THREE.MeshStandardMaterial({
      color: 0x7fb6e0, metalness: 0.3, roughness: 0.05, transparent: true, opacity: 0.22,
      emissive: 0x1c4a6a, emissiveIntensity: 0.35, depthWrite: false,
    }),
    grip: std(0x121316, 0.08, 0.86),
    glove: std(0x1c1e22, 0.05, 0.86),
    glovePad: std(0x2c3038, 0.1, 0.7),
    sleeve: std(0x4c5238, 0.05, 0.88),
    sleeveCamo: std(0x3b422e, 0.04, 0.9),
    // First-person arms: skin and uniform colours are set from the chosen soldier.
    skin: std(0xcead86, 0.02, 0.72),
    skinShade: std(0xa9855f, 0.02, 0.78),
    cuff: std(0x33302c, 0.05, 0.86),
    rubber: std(0x1e2126, 0.04, 0.94),
    tritium: std(0x9ff2c4, 0.0, 0.3, { emissive: 0x3dff9c, emissiveIntensity: 1.5 }),
    fiberRed: std(0xff4030, 0.0, 0.3, { emissive: 0xff2a1a, emissiveIntensity: 1.5 }),
    reticle: new THREE.MeshBasicMaterial({ color: 0xff3a2a, toneMapped: false }),
    glint: new THREE.MeshBasicMaterial({ color: 0xa8dcff, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  };
  applyPbr(MATS.black, 'metal', { normalScale: 0.5, envMapIntensity: 1.2 });
  applyPbr(MATS.gunmetal, 'metal', { normalScale: 0.55, envMapIntensity: 1.25 });
  applyPbr(MATS.steel, 'metal', { normalScale: 0.45, envMapIntensity: 1.35 });
  applyPbr(MATS.darkSteel, 'metal', { normalScale: 0.55, envMapIntensity: 1.2 });
  applyPbr(MATS.greySteel, 'metal', { normalScale: 0.5, envMapIntensity: 1.3 });
  applyPbr(MATS.brass, 'metal', { normalScale: 0.4, envMapIntensity: 1.35 });
  applyPbr(MATS.polymer, 'polymer', { normalScale: 0.65, envMapIntensity: 1.0 });
  applyPbr(MATS.tan, 'polymer', { normalScale: 0.6, envMapIntensity: 1.0 });
  applyPbr(MATS.tanDark, 'polymer', { normalScale: 0.6, envMapIntensity: 1.0 });
  applyPbr(MATS.olive, 'polymer', { normalScale: 0.6, envMapIntensity: 1.0 });
  applyPbr(MATS.wood, 'wood', { normalScale: 0.7, envMapIntensity: 1.0 });
  applyPbr(MATS.woodDark, 'wood', { normalScale: 0.7, envMapIntensity: 1.0 });
  applyPbr(MATS.grip, 'rubber', { normalScale: 0.9, envMapIntensity: 0.9 });
  applyPbr(MATS.rubber, 'rubber', { normalScale: 0.9, envMapIntensity: 0.9 });
  applyPbr(MATS.glove, 'fabric', { normalScale: 0.9, envMapIntensity: 0.9 });
  applyPbr(MATS.glovePad, 'rubber', { normalScale: 0.8, envMapIntensity: 0.95 });
  applyPbr(MATS.sleeve, 'fabric', { normalScale: 0.9, envMapIntensity: 0.9 });
  applyPbr(MATS.sleeveCamo, 'camo', { normalScale: 0.9, envMapIntensity: 0.9 });
  return MATS;
}

export function addBox(parent, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

export function addRBox(parent, mat, w, h, d, x, y, z, r = 0.006, rx = 0, ry = 0, rz = 0, seg = 2) {
  const rad = Math.min(r, w / 2.02, h / 2.02, d / 2.02);
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, rad), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

export function addCyl(parent, mat, r, len, x, y, z, rx = Math.PI / 2, ry = 0, rz = 0, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

export function addCyl2(parent, mat, rTop, rBot, len, x, y, z, rx = Math.PI / 2, ry = 0, rz = 0, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

export function addSphere(parent, mat, r, x, y, z, seg = 14) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(8, Math.round(seg * 0.7))), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

export function addTorus(parent, mat, R, r, x, y, z, rx = 0, ry = 0, rz = 0, seg = 8, tseg = 24) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, r, seg, tseg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

/* Small screw / pin along X so it reads on the side of a receiver. */
export function addPin(parent, mat, x, y, z, r = 0.005, len = 0.01) {
  return addCyl(parent, mat, r, len, x, y, z, 0, 0, Math.PI / 2, 10);
}

/* Lens disc facing forward (-Z). */
export function addLens(parent, mat, r, x, y, z, seg = 24) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, seg), mat);
  m.position.set(x, y, z);
  m.rotation.y = Math.PI;
  parent.add(m);
  return m;
}
