import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { applyPbr } from './textures.js';

/* ------------------------------------------------------------------ */
/* Supply drop crate with lid, beacon, marker, loot and parachute.     */
/* Origin: ground centre of the crate.                                 */
/* ------------------------------------------------------------------ */
function rbox(parent, mat, w, h, d, x, y, z, r = 0.012, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.02, h / 2.02, d / 2.02)), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function box(parent, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function cyl(parent, mat, r, len, x, y, z, rx = Math.PI / 2, ry = 0, rz = 0, seg = 18, rTop = r) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, r, len, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function makeSupplyTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#3c4428'; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#d9c07a'; g.lineWidth = 6; g.strokeRect(6, 6, 244, 116);
  g.fillStyle = '#f2e6c8'; g.font = '800 44px Inter, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('SUPPLY', 128, 52);
  g.fillStyle = '#ffb257'; g.font = '700 22px Inter, Arial, sans-serif';
  g.fillText('AMMO · MEDKIT', 128, 92);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function makeMarkerTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 128);
  g.fillStyle = 'rgba(10,10,12,0.72)';
  g.beginPath();
  g.roundRect(24, 18, 208, 52, 26);
  g.fill();
  g.strokeStyle = 'rgba(255,178,87,0.95)'; g.lineWidth = 4; g.stroke();
  g.fillStyle = '#ffd9a0'; g.font = '800 26px Inter, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('SUPPLY DROP', 128, 45);
  g.fillStyle = '#ffb257';
  g.beginPath();
  g.moveTo(128, 104); g.lineTo(108, 78); g.lineTo(148, 78); g.closePath();
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildSupplyCrate() {
  const std = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const M = {
    body: std(0x4d5a34, 0.18, 0.62),
    bodyDark: std(0x343e24, 0.2, 0.66),
    trim: std(0x1d2024, 0.35, 0.55),
    tan: std(0x8f7750, 0.15, 0.68),
    steel: std(0x9aa1ab, 0.95, 0.3),
    steelDark: std(0x3a4048, 0.9, 0.38),
    rubber: std(0x181a1d, 0.05, 0.92),
    yellow: std(0xe0b23c, 0.25, 0.5, { emissive: 0x2a1e05, emissiveIntensity: 0.3 }),
    white: std(0xe9e5d8, 0.08, 0.6),
    red: std(0xc22f2a, 0.2, 0.45, { emissive: 0x3a0c0a, emissiveIntensity: 0.35 }),
    brass: std(0xc9a04a, 0.95, 0.3),
    ammo: std(0x39402a, 0.3, 0.55),
    glow: std(0x9ff2c4, 0.0, 0.3, { emissive: 0x3dff9c, emissiveIntensity: 1.8 }),
    beacon: std(0xffb257, 0.2, 0.3, { emissive: 0xff8a2a, emissiveIntensity: 3.2 }),
    orange: std(0xe06a2a, 0.05, 0.72, { side: THREE.DoubleSide }),
    cream: std(0xf0e6d0, 0.05, 0.72, { side: THREE.DoubleSide }),
  };
  applyPbr(M.body, 'polymer', { normalScale: 0.8 });
  applyPbr(M.bodyDark, 'polymer', { normalScale: 0.8 });
  applyPbr(M.trim, 'metal', { normalScale: 0.5 });
  applyPbr(M.tan, 'fabric', { normalScale: 0.9 });
  applyPbr(M.steel, 'metal', { normalScale: 0.4 });
  applyPbr(M.steelDark, 'metal', { normalScale: 0.5 });
  applyPbr(M.rubber, 'rubber', { normalScale: 0.9 });
  applyPbr(M.yellow, 'polymer', { normalScale: 0.5 });
  applyPbr(M.white, 'polymer', { normalScale: 0.4 });
  applyPbr(M.ammo, 'metal', { normalScale: 0.5 });
  applyPbr(M.orange, 'fabric', { normalScale: 0.7 });

  const root = new THREE.Group();

  // Crate body
  rbox(root, M.body, 0.98, 0.62, 0.7, 0, 0.33, 0, 0.024);
  rbox(root, M.bodyDark, 0.9, 0.06, 0.62, 0, 0.035, 0, 0.014);
  for (const sx of [-1, 1]) {
    rbox(root, M.tan, 0.055, 0.3, 0.72, sx * 0.33, 0.36, 0, 0.01);
    rbox(root, M.steel, 0.09, 0.07, 0.03, sx * 0.33, 0.56, 0.36, 0.008);
    rbox(root, M.rubber, 0.05, 0.18, 0.04, sx * 0.33, 0.2, 0.355, 0.008);
    rbox(root, M.tan, 0.14, 0.22, 0.05, sx * 0.5, 0.34, 0, 0.012);
  }
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    rbox(root, M.trim, 0.08, 0.64, 0.08, sx * 0.465, 0.33, sz * 0.32, 0.014);
  }
  rbox(root, M.yellow, 0.7, 0.05, 0.012, 0, 0.14, 0.352, 0.004);
  for (let i = 0; i < 6; i++) rbox(root, M.trim, 0.07, 0.052, 0.014, -0.29 + i * 0.116, 0.14, 0.354, 0.004, 0, 0, 0.5);
  // Front + side plates
  const signMat = new THREE.MeshStandardMaterial({ map: makeSupplyTexture(), roughness: 0.7, metalness: 0.1 });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.28), signMat);
  sign.position.set(0, 0.36, 0.353);
  root.add(sign);
  const signBack = sign.clone(); signBack.position.set(0, 0.36, -0.353); signBack.rotation.y = Math.PI; root.add(signBack);

  // Inner tray + loot
  rbox(root, M.bodyDark, 0.86, 0.05, 0.58, 0, 0.62, 0, 0.01);
  rbox(root, M.trim, 0.8, 0.02, 0.52, 0, 0.64, 0, 0.006);

  const loot = new THREE.Group();
  root.add(loot);
  for (let i = 0; i < 3; i++) {
    const ax = -0.25 + i * 0.25;
    rbox(loot, M.ammo, 0.2, 0.15, 0.14, ax, 0.72, -0.14, 0.01);
    rbox(loot, M.bodyDark, 0.21, 0.035, 0.15, ax, 0.79, -0.14, 0.008);
    rbox(loot, M.steel, 0.12, 0.014, 0.03, ax, 0.81, -0.14, 0.004);
    for (let b = 0; b < 3; b++) cyl(loot, M.brass, 0.011, 0.03, ax - 0.06 + b * 0.06, 0.83, -0.14, 0, 0, 0, 10);
  }
  // Medkit box inside
  rbox(loot, M.white, 0.2, 0.12, 0.15, 0.02, 0.71, 0.1, 0.01);
  rbox(loot, M.red, 0.09, 0.028, 0.006, 0.02, 0.71, 0.178, 0.003);
  rbox(loot, M.red, 0.028, 0.09, 0.006, 0.02, 0.71, 0.178, 0.003);
  rbox(loot, M.trim, 0.205, 0.03, 0.155, 0.02, 0.775, 0.1, 0.006);
  // Inner green glow strips
  box(loot, M.glow, 0.008, 0.012, 0.46, -0.42, 0.645, 0);
  box(loot, M.glow, 0.008, 0.012, 0.46, 0.42, 0.645, 0);
  loot.visible = false;

  // Lid (hinged at back edge)
  const lid = new THREE.Group();
  lid.position.set(0, 0.64, -0.35);
  rbox(lid, M.body, 0.98, 0.075, 0.7, 0, 0.038, 0.35, 0.02);
  for (let i = 0; i < 4; i++) rbox(lid, M.bodyDark, 0.1, 0.03, 0.66, -0.33 + i * 0.22, 0.08, 0.35, 0.01);
  rbox(lid, M.white, 0.24, 0.012, 0.24, 0, 0.082, 0.35, 0.004);
  rbox(lid, M.red, 0.16, 0.012, 0.05, 0, 0.088, 0.35, 0.003);
  rbox(lid, M.red, 0.05, 0.012, 0.16, 0, 0.088, 0.35, 0.003);
  for (const sx of [-1, 1]) {
    rbox(lid, M.steel, 0.09, 0.06, 0.04, sx * 0.33, 0.04, 0.695, 0.01);
    cyl(lid, M.steelDark, 0.018, 0.06, sx * 0.42, 0.02, 0.02, 0, 0, Math.PI / 2, 12);
  }
  root.add(lid);

  // Beacon post on the lid front corner
  const beacon = new THREE.Group();
  beacon.position.set(0.385, 0.08, 0.62);
  cyl(beacon, M.trim, 0.02, 0.12, 0, 0.06, 0, 0, 0, 0, 12);
  cyl(beacon, M.steelDark, 0.034, 0.03, 0, 0.13, 0, 0, 0, 0, 14);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.034, 14, 10), M.beacon);
  lens.position.y = 0.165;
  beacon.add(lens);
  lid.add(beacon);

  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 1, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,230,170,1)');
    gr.addColorStop(0.3, 'rgba(255,170,80,0.6)');
    gr.addColorStop(1, 'rgba(255,120,40,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const beaconGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffc070, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  beaconGlow.scale.set(1.3, 1.3, 1);
  beaconGlow.position.set(0, 0.17, 0);
  beaconGlow.visible = false;
  beacon.add(beaconGlow);

  // Light beam + ground ring (shown once landed)
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffb257, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.26, 22, 14, 1, true), beamMat);
  beam.position.set(0, 11.2, 0);
  beam.visible = false;
  root.add(beam);

  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc470, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.84, 40), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.035;
  ring.visible = false;
  root.add(ring);

  // Floating marker
  const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeMarkerTexture(), transparent: true, depthWrite: false, toneMapped: false }));
  marker.scale.set(2.4, 1.2, 1);
  marker.position.set(0, 3.0, 0);
  marker.visible = false;
  root.add(marker);

  // Parachute: striped canopy + lines, collapses after landing
  const chute = new THREE.Group();
  root.add(chute);
  const canopy = new THREE.Group();
  const R = 1.95;
  for (let i = 0; i < 12; i++) {
    const geo = new THREE.SphereGeometry(R, 10, 10, (i / 12) * Math.PI * 2, (Math.PI * 2) / 12, 0, 1.12);
    const m = new THREE.Mesh(geo, i % 2 ? M.cream : M.orange);
    m.castShadow = true;
    canopy.add(m);
  }
  canopy.scale.set(1, 0.62, 1);
  canopy.position.y = 2.35;
  chute.add(canopy);
  // vent ring on top
  const rimR = R * Math.sin(1.12) * 0.99;
  const rimY = 2.35 + Math.cos(1.12) * R * 0.62;
  const vent = new THREE.Mesh(new THREE.TorusGeometry(R * Math.sin(0.32) * 0.94, 0.04, 6, 24), M.bodyDark);
  vent.rotation.x = Math.PI / 2;
  vent.position.y = 2.35 + Math.cos(0.32) * R * 0.62;
  chute.add(vent);
  const linePts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const rx = Math.cos(a) * rimR;
    const rz = Math.sin(a) * rimR;
    linePts.push(rx, rimY, rz, Math.cos(a) * 0.44, 0.72, Math.sin(a) * 0.3);
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
  const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x2a2a2e, transparent: true, opacity: 0.85 }));
  chute.add(lines);

  root.userData.parts = { lid, loot, beacon, beaconGlow, beam, ring, marker, chute, canopy, lines, rimY };
  return root;
}
