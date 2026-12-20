import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { applyPbr } from './textures.js';
import { getGunMats } from './gunKit.js';

/* ------------------------------------------------------------------ */
/* Medkit prop: opens, pills in a blister pack, a bottle and bandage.  */
/* Used in first person (with gloved hands) and in third person.       */
/* Origin: bottom centre of the closed case.                           */
/* ------------------------------------------------------------------ */
function rbox(parent, mat, w, h, d, x, y, z, r = 0.006, rx = 0, ry = 0, rz = 0, seg = 2) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.02, h / 2.02, d / 2.02)), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}
function cyl(parent, mat, r, len, x, y, z, rx = Math.PI / 2, ry = 0, rz = 0, seg = 18, rTop = r) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, r, len, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}
function sph(parent, mat, r, x, y, z, seg = 14) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(8, Math.round(seg * 0.7))), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function buildHand(M, side) {
  const h = new THREE.Group();
  const sx = side === 'right' ? 1 : -1;
  rbox(h, M.skin, 0.072, 0.05, 0.085, 0, 0, 0, 0.018);
  rbox(h, M.skinShade, 0.058, 0.014, 0.05, 0, 0.026, -0.008, 0.007);
  for (let i = 0; i < 4; i++) {
    rbox(h, M.skin, 0.0155, 0.04, 0.05, -0.025 + i * 0.0165, 0.004, -0.058, 0.007, 0.5);
    rbox(h, M.skinShade, 0.014, 0.018, 0.028, -0.025 + i * 0.0165, 0.027, -0.05, 0.006, 0.5);
  }
  rbox(h, M.skin, 0.022, 0.044, 0.052, sx * 0.042, 0.008, -0.022, 0.009, 0, 0, sx * -0.5);
  rbox(h, M.skinShade, 0.08, 0.022, 0.032, 0, -0.03, 0.01, 0.008);
  rbox(h, M.cuff, 0.084, 0.07, 0.03, 0, 0, 0.062, 0.01);
  rbox(h, M.sleeve, 0.094, 0.086, 0.3, 0, -0.004, 0.23, 0.028);
  rbox(h, M.sleeveCamo, 0.1, 0.092, 0.08, 0, -0.004, 0.39, 0.03);
  return h;
}

export function buildMedkitModel({ hands = true } = {}) {
  const std = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const M = {
    case: std(0x6d6a48, 0.15, 0.62),
    caseDark: std(0x3a3c2a, 0.2, 0.6),
    trim: std(0x1b1d20, 0.25, 0.6),
    rubber: std(0x17191c, 0.05, 0.92),
    cross: std(0xc22f2a, 0.25, 0.42, { emissive: 0x3a0c0a, emissiveIntensity: 0.35 }),
    white: std(0xe6e3d8, 0.1, 0.55),
    steel: std(0xa7aeb8, 0.95, 0.28),
    blister: std(0xcfd6dd, 0.85, 0.22),
    pillW: std(0xf2efe6, 0.1, 0.4),
    pillA: std(0xe2a23a, 0.1, 0.38, { emissive: 0x3a2608, emissiveIntensity: 0.3 }),
    glass: std(0x3a2412, 0.35, 0.14, { emissive: 0x1c1008, emissiveIntensity: 0.4 }),
    cap: std(0xe9e6dc, 0.1, 0.5),
    label: std(0xf1ede2, 0.05, 0.6),
    bandage: std(0xe8dfcb, 0.0, 0.9),
    led: std(0x9ff2c4, 0.0, 0.3, { emissive: 0x3dff9c, emissiveIntensity: 1.8 }),
  };
  // Hands share the first-person arm materials, so they follow the chosen soldier.
  const GM = getGunMats();
  M.skin = GM.skin; M.skinShade = GM.skinShade; M.cuff = GM.cuff; M.sleeve = GM.sleeve; M.sleeveCamo = GM.sleeveCamo;
  applyPbr(M.case, 'polymer', { normalScale: 0.7 });
  applyPbr(M.caseDark, 'polymer', { normalScale: 0.7 });
  applyPbr(M.trim, 'polymer', { normalScale: 0.6 });
  applyPbr(M.rubber, 'rubber', { normalScale: 0.9 });
  applyPbr(M.white, 'polymer', { normalScale: 0.4 });
  applyPbr(M.steel, 'metal', { normalScale: 0.4 });
  applyPbr(M.blister, 'metal', { normalScale: 0.3 });
  applyPbr(M.glass, 'metal', { normalScale: 0.2 });
  applyPbr(M.label, 'fabric', { normalScale: 0.5 });
  applyPbr(M.bandage, 'fabric', { normalScale: 0.9 });

  const root = new THREE.Group();

  // Case body
  rbox(root, M.case, 0.26, 0.1, 0.18, 0, 0.05, 0, 0.014);
  rbox(root, M.caseDark, 0.238, 0.012, 0.158, 0, 0.101, 0, 0.004);
  rbox(root, M.trim, 0.265, 0.028, 0.186, 0, 0.012, 0, 0.008);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    rbox(root, M.rubber, 0.03, 0.105, 0.03, sx * 0.122, 0.052, sz * 0.082, 0.008);
  }
  for (const sx of [-1, 1]) {
    rbox(root, M.steel, 0.03, 0.022, 0.014, sx * 0.072, 0.086, 0.092, 0.004);
    rbox(root, M.steel, 0.018, 0.01, 0.018, sx * 0.072, 0.07, 0.094, 0.003);
  }
  rbox(root, M.trim, 0.095, 0.018, 0.022, 0, 0.05, 0.098, 0.008);
  for (const sx of [-1, 1]) rbox(root, M.steel, 0.014, 0.03, 0.016, sx * 0.042, 0.052, 0.092, 0.004);
  // Front emblem: white plate + red cross
  rbox(root, M.white, 0.082, 0.082, 0.006, 0, 0.05, 0.0905, 0.004);
  rbox(root, M.cross, 0.054, 0.017, 0.005, 0, 0.05, 0.0935, 0.002);
  rbox(root, M.cross, 0.017, 0.054, 0.005, 0, 0.05, 0.0935, 0.002);
  sph(root, M.led, 0.007, 0.103, 0.092, 0.075, 10);
  // Hinge
  cyl(root, M.steel, 0.008, 0.24, 0, 0.106, -0.09, 0, 0, Math.PI / 2, 14);

  // Lid (hinged at the back edge)
  const lid = new THREE.Group();
  lid.position.set(0, 0.106, -0.09);
  rbox(lid, M.case, 0.26, 0.03, 0.18, 0, 0.016, 0.09, 0.012);
  rbox(lid, M.caseDark, 0.232, 0.008, 0.154, 0, 0.001, 0.09, 0.003);
  rbox(lid, M.white, 0.09, 0.006, 0.09, 0, 0.033, 0.09, 0.003);
  rbox(lid, M.cross, 0.058, 0.006, 0.018, 0, 0.036, 0.09, 0.002);
  rbox(lid, M.cross, 0.018, 0.006, 0.058, 0, 0.036, 0.09, 0.002);
  for (const sx of [-1, 1]) {
    rbox(lid, M.trim, 0.03, 0.04, 0.014, sx * 0.072, 0.014, 0.176, 0.005);
    rbox(lid, M.steel, 0.018, 0.01, 0.02, sx * 0.06, 0.016, -0.004, 0.003);
  }
  root.add(lid);

  // Contents: blister pack, loose pill, bottle, bandage
  const contents = new THREE.Group();
  root.add(contents);
  const blister = new THREE.Group();
  blister.position.set(0.062, 0.108, 0.025);
  rbox(blister, M.blister, 0.072, 0.008, 0.104, 0, 0, 0, 0.003);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      cyl(blister, M.pillW, 0.0105, 0.008, -0.021 + c * 0.021, 0.008, -0.026 + r * 0.052, 0, 0, 0, 12);
      sph(blister, M.pillA, 0.0052, -0.021 + c * 0.021, 0.014, -0.026 + r * 0.052, 8);
    }
  }
  contents.add(blister);

  const pill = new THREE.Group();
  pill.position.set(0.062, 0.132, 0.025);
  cyl(pill, M.pillW, 0.0075, 0.016, -0.008, 0, 0, 0, 0, 0, 12);
  cyl(pill, M.pillA, 0.0075, 0.016, 0.008, 0, 0, 0, 0, 0, 12);
  sph(pill, M.pillW, 0.0075, -0.016, 0, 0, 10);
  sph(pill, M.pillA, 0.0075, 0.016, 0, 0, 10);
  pill.position.y = 0.132;
  contents.add(pill);

  const bottle = new THREE.Group();
  bottle.position.set(-0.064, 0.106, 0.025);
  cyl(bottle, M.glass, 0.026, 0.095, 0, 0.048, 0, 0, 0, 0, 20);
  cyl(bottle, M.glass, 0.026, 0.02, 0, 0.1, 0, 0, 0, 0, 20, 0.014);
  cyl(bottle, M.glass, 0.014, 0.018, 0, 0.112, 0, 0, 0, 0, 16);
  cyl(bottle, M.cap, 0.0165, 0.02, 0, 0.13, 0, 0, 0, 0, 16);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    rbox(bottle, M.cap, 0.004, 0.018, 0.004, Math.cos(a) * 0.0165, 0.13, Math.sin(a) * 0.0165, 0.001);
  }
  cyl(bottle, M.label, 0.0266, 0.045, 0, 0.048, 0, 0, 0, 0, 20);
  rbox(bottle, M.cross, 0.022, 0.008, 0.004, 0, 0.048, 0.0268, 0.001);
  rbox(bottle, M.cross, 0.008, 0.022, 0.004, 0, 0.048, 0.0268, 0.001);
  contents.add(bottle);

  const bandage = new THREE.Group();
  bandage.position.set(0.0, 0.124, -0.058);
  cyl(bandage, M.bandage, 0.024, 0.085, 0, 0, 0, 0, 0, Math.PI / 2, 18);
  cyl(bandage, M.caseDark, 0.01, 0.088, 0, 0, 0, 0, 0, Math.PI / 2, 12);
  cyl(bandage, M.steel, 0.006, 0.09, 0, 0, 0, 0, 0, Math.PI / 2, 10);
  contents.add(bandage);

  // Gloved hands (first person only)
  let handL = null, handR = null;
  if (hands) {
    handL = buildHand(M, 'left');
    handL.position.set(-0.165, 0.03, 0.06);
    handL.rotation.set(0.25, 0.5, 0.15);
    root.add(handL);
    handR = buildHand(M, 'right');
    handR.position.set(0.18, 0.03, 0.06);
    handR.rotation.set(0.25, -0.5, -0.15);
    root.add(handR);
  }

  root.userData.parts = { lid, contents, blister, bottle, pill, bandage, handL, handR, led: root.children.find((c) => c.isMesh) };
  root.userData.home = {
    blister: blister.position.clone(),
    bottle: bottle.position.clone(),
    pill: pill.position.clone(),
    bandage: bandage.position.clone(),
    handL: handL ? handL.position.clone() : new THREE.Vector3(-0.165, 0.03, 0.06),
    handR: handR ? handR.position.clone() : new THREE.Vector3(0.18, 0.03, 0.06),
  };
  root.userData.mats = M;
  return root;
}
