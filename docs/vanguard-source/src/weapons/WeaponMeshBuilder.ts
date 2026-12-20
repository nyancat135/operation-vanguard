import * as THREE from 'three';
import { ATTACHMENT_BY_ID, CAMO_INFO, type CamoId, type OpticSpec, type ResolvedWeaponStats } from './WeaponDefinitions';
import { createMuzzleFlashTexture, createReticleMaterial, type ReticleHandle } from '../vfx/ShaderEffects';

export interface WeaponModelOptions {
  camo?: CamoId;
  upgraded?: boolean;
  includeArms?: boolean;
}

export interface WeaponModel {
  group: THREE.Group;
  muzzle: THREE.Object3D;
  muzzleFlash: THREE.Group;
  opticCenter: THREE.Vector3;
  adsPosition: THREE.Vector3;
  reticle: ReticleHandle | null;
  optic: OpticSpec;
  isScoped: boolean;
  barrelNode: THREE.Object3D;
  dispose: () => void;
}

let sharedFlashTexture: THREE.CanvasTexture | null = null;
function flashTexture(): THREE.CanvasTexture {
  if (!sharedFlashTexture) sharedFlashTexture = createMuzzleFlashTexture();
  return sharedFlashTexture;
}

/**
 * Procedurally builds a multi-part firearm plus gloved arms. Attachment meshes are
 * mounted dynamically per slot so Gunsmith swaps visibly rebuild the weapon.
 */
export function buildWeaponModel(stats: ResolvedWeaponStats, options: WeaponModelOptions = {}): WeaponModel {
  const cls = stats.def.cls;
  const camo = CAMO_INFO[options.camo ?? 'factory'];
  const upgraded = Boolean(options.upgraded);
  const includeArms = options.includeArms ?? true;
  const group = new THREE.Group();
  group.name = `weapon-${stats.id}`;
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const baseColor = new THREE.Color(stats.def.bodyColor).multiply(new THREE.Color(camo.body));
  if (camo.body === 0xffffff) baseColor.set(stats.def.bodyColor);
  const accentColor = new THREE.Color(stats.def.accentColor).multiply(new THREE.Color(camo.accent));
  if (camo.accent === 0xffffff) accentColor.set(stats.def.accentColor);
  if (upgraded) {
    baseColor.set(0x1b1630);
    accentColor.set(0x43f5ff);
  }

  const matMetal = new THREE.MeshStandardMaterial({
    color: baseColor,
    metalness: Math.min(1, 0.72 * camo.metalness),
    roughness: Math.max(0.08, 0.4 * camo.roughness),
    emissive: camo.emissive ?? 0x000000,
    emissiveIntensity: camo.emissive ? 0.4 : 0,
  });
  const matAccent = new THREE.MeshStandardMaterial({
    color: accentColor,
    metalness: Math.min(1, 0.65 * camo.metalness),
    roughness: Math.max(0.1, 0.45 * camo.roughness),
    emissive: upgraded ? new THREE.Color(0x22d9ff) : camo.emissive ? new THREE.Color(accentColor) : new THREE.Color(0x000000),
    emissiveIntensity: upgraded ? 1.5 : camo.emissive ? 0.25 : 0,
  });
  const matPolymer = new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.15, roughness: 0.78 });
  const matGrip = new THREE.MeshStandardMaterial({ color: 0x101214, metalness: 0.1, roughness: 0.9 });
  const matGlove = new THREE.MeshStandardMaterial({ color: 0x23272b, metalness: 0.05, roughness: 0.92 });
  const matSleeve = new THREE.MeshStandardMaterial({ color: upgraded ? 0x2a1f44 : 0x3a4136, metalness: 0.05, roughness: 0.95 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x0c0e10, metalness: 0.35, roughness: 0.6 });
  const matLens = new THREE.MeshPhysicalMaterial({
    color: 0x8fd8ff,
    metalness: 0.1,
    roughness: 0.05,
    transparent: true,
    opacity: 0.18,
    transmission: 0.35,
    depthWrite: false,
  });
  materials.push(matMetal, matAccent, matPolymer, matGrip, matGlove, matSleeve, matDark, matLens);

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  const addMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
    const m = addMesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat, x, y, z);
    m.rotation.set(rx, ry, rz);
    return m;
  };
  const cyl = (rTop: number, rBot: number, len: number, mat: THREE.Material, x: number, y: number, z: number, rx = Math.PI / 2, ry = 0, rz = 0, seg = 10): THREE.Mesh => {
    const m = addMesh(trackGeo(new THREE.CylinderGeometry(rTop, rBot, len, seg)), mat, x, y, z);
    m.rotation.set(rx, ry, rz);
    return m;
  };
  const limb = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, radius: number, mat: THREE.Material): THREE.Mesh => {
    const a = new THREE.Vector3(ax, ay, az);
    const b = new THREE.Vector3(bx, by, bz);
    const dir = b.clone().sub(a);
    const len = dir.length();
    const m = addMesh(trackGeo(new THREE.CylinderGeometry(radius * 0.88, radius, len, 8)), mat, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return m;
  };

  const attIds = new Set(stats.attachmentIds);
  const hasAtt = (id: string): boolean => attIds.has(id);

  // --- Base weapon dimensions by class ---
  interface BaseLayout {
    receiverW: number; receiverH: number; receiverD: number; receiverZ: number;
    handguardLen: number; handguardZ: number; barrelLen: number; barrelZ: number; barrelR: number;
    stockLen: number; muzzleZ: number; railY: number;
  }
  let layout: BaseLayout;
  switch (cls) {
    case 'smg':
      layout = { receiverW: 0.064, receiverH: 0.1, receiverD: 0.3, receiverZ: 0.02, handguardLen: 0.16, handguardZ: -0.2, barrelLen: 0.12, barrelZ: -0.35, barrelR: 0.014, stockLen: 0.2, muzzleZ: -0.43, railY: 0.083 };
      break;
    case 'shotgun':
      layout = { receiverW: 0.068, receiverH: 0.105, receiverD: 0.34, receiverZ: 0.02, handguardLen: 0.13, handguardZ: -0.24, barrelLen: 0.5, barrelZ: -0.43, barrelR: 0.02, stockLen: 0.33, muzzleZ: -0.72, railY: 0.085 };
      break;
    case 'sniper':
      layout = { receiverW: 0.064, receiverH: 0.105, receiverD: 0.36, receiverZ: 0.02, handguardLen: 0.22, handguardZ: -0.24, barrelLen: 0.42, barrelZ: -0.54, barrelR: 0.016, stockLen: 0.36, muzzleZ: -0.79, railY: 0.085 };
      break;
    case 'pistol':
      layout = { receiverW: 0.046, receiverH: 0.07, receiverD: 0.3, receiverZ: -0.06, handguardLen: 0.05, handguardZ: -0.16, barrelLen: 0.04, barrelZ: -0.22, barrelR: 0.012, stockLen: 0, muzzleZ: -0.25, railY: 0.064 };
      break;
    case 'br':
      layout = { receiverW: 0.076, receiverH: 0.115, receiverD: 0.38, receiverZ: 0.01, handguardLen: 0.27, handguardZ: -0.29, barrelLen: 0.34, barrelZ: -0.55, barrelR: 0.017, stockLen: 0.3, muzzleZ: -0.75, railY: 0.095 };
      break;
    default: // ar
      layout = { receiverW: 0.07, receiverH: 0.105, receiverD: 0.35, receiverZ: 0.01, handguardLen: 0.26, handguardZ: -0.27, barrelLen: 0.3, barrelZ: -0.51, barrelR: 0.014, stockLen: 0.28, muzzleZ: -0.69, railY: 0.085 };
  }

  // Barrel length attachments.
  let barrelLen = layout.barrelLen;
  let barrelZ = layout.barrelZ;
  let muzzleZ = layout.muzzleZ;
  let muzzleY = cls === 'shotgun' ? 0.035 : 0.04;
  let barrelR = layout.barrelR;
  if (hasAtt('barrel_marksman')) { barrelLen += 0.12; barrelZ -= 0.06; muzzleZ -= 0.12; }
  if (hasAtt('barrel_cqb')) { barrelLen = Math.max(0.06, barrelLen - 0.1); barrelZ += 0.05; muzzleZ += 0.1; }
  if (hasAtt('barrel_heavy')) { barrelLen += 0.16; barrelZ -= 0.08; muzzleZ -= 0.16; barrelR += 0.003; }
  if (hasAtt('barrel_light')) { barrelLen = Math.max(0.05, barrelLen - 0.04); barrelZ += 0.02; muzzleZ += 0.04; }

  // --- Receiver, rail, grip, stock ---
  box(layout.receiverW, layout.receiverH, layout.receiverD, matMetal, 0, 0.032, layout.receiverZ);
  box(layout.receiverW * 0.82, 0.026, layout.receiverD * 0.72, matPolymer, 0, 0.012, layout.receiverZ + 0.015);
  box(layout.receiverW * 0.55, 0.01, layout.receiverD * 0.86, matDark, 0, 0.032 + layout.receiverH / 2 + 0.005, layout.receiverZ);
  // Ejection port + accent strip.
  box(0.008, 0.028, 0.085, matDark, layout.receiverW / 2 + 0.002, 0.052, layout.receiverZ - 0.03);
  box(layout.receiverW + 0.004, 0.008, 0.05, matAccent, 0, 0.038, layout.receiverZ + 0.065);
  // Trigger guard.
  box(0.018, 0.012, 0.055, matDark, 0, -0.045, layout.receiverZ + 0.045);
  box(0.016, 0.03, 0.012, matDark, 0, -0.03, layout.receiverZ + 0.07);

  if (cls === 'pistol') {
    // Pistol grip and slide.
    const grip = box(0.042, 0.145, 0.062, matGrip, 0, -0.085, 0.055, 0.24, 0, 0);
    grip.position.y = -0.075;
    box(0.05, 0.03, 0.27, matMetal, 0, 0.062, -0.065);
    box(0.012, 0.012, 0.028, matDark, 0, 0.085, 0.02);
    box(0.012, 0.012, 0.028, matDark, 0, 0.085, -0.17);
  } else {
    // Handguard and ventilation slots.
    box(0.056, 0.078, layout.handguardLen, matMetal, 0, 0.036, layout.handguardZ);
    const slots = Math.max(2, Math.floor(layout.handguardLen / 0.05));
    for (let i = 0; i < slots; i++) {
      const t = slots === 1 ? 0.5 : i / (slots - 1);
      const z = layout.handguardZ - layout.handguardLen * 0.38 + t * layout.handguardLen * 0.76;
      box(0.06, 0.018, 0.022, matDark, 0, 0.042, z);
    }
    box(0.03, 0.01, layout.handguardLen * 0.9, matDark, 0, 0.078, layout.handguardZ);
    // Pistol grip.
    const grip = box(0.046, 0.135, 0.06, matGrip, 0, -0.078, 0.095, 0.26, 0, 0);
    grip.name = 'pistol-grip';
    // Stock.
    if (layout.stockLen > 0.1) {
      box(0.052, 0.085, layout.stockLen * 0.62, matPolymer, 0, 0.02, layout.receiverZ + layout.receiverD / 2 + layout.stockLen * 0.3);
      box(0.06, 0.12, 0.035, matGrip, 0, -0.006, layout.receiverZ + layout.receiverD / 2 + layout.stockLen * 0.78);
      box(0.036, 0.05, layout.stockLen * 0.42, matMetal, 0, 0.058, layout.receiverZ + layout.receiverD / 2 + layout.stockLen * 0.25);
      // Cheek pad accent.
      box(0.056, 0.018, layout.stockLen * 0.42, matAccent, 0, 0.092, layout.receiverZ + layout.receiverD / 2 + layout.stockLen * 0.3);
    }
  }

  // --- Barrel & muzzle device ---
  cyl(barrelR, barrelR * 1.05, barrelLen, matMetal, 0, muzzleY, barrelZ, Math.PI / 2, 0, 0, 10);
  if (cls === 'shotgun') {
    // Under-barrel tube + pump forend.
    cyl(0.016, 0.016, barrelLen * 0.8, matDark, 0, 0.002, barrelZ + 0.04, Math.PI / 2, 0, 0, 8);
    box(0.06, 0.056, 0.15, matGrip, 0, 0.018, barrelZ + 0.06);
    for (let i = 0; i < 5; i++) box(0.064, 0.012, 0.012, matDark, 0, 0.02, barrelZ + 0.0 + i * 0.028);
  }
  // Gas block / front sight base.
  if (cls !== 'pistol') {
    box(0.03, 0.03, 0.024, matDark, 0, muzzleY + 0.018, barrelZ - barrelLen * 0.42);
  }

  let muzzleExt = 0.025;
  let muzzleRadius = barrelR * 1.35;
  if (hasAtt('muzzle_suppressor')) {
    cyl(0.024, 0.024, 0.21, matDark, 0, muzzleY, muzzleZ - 0.085, Math.PI / 2, 0, 0, 12);
    cyl(0.026, 0.026, 0.022, matAccent, 0, muzzleY, muzzleZ - 0.185, Math.PI / 2, 0, 0, 12);
    muzzleExt = 0.2;
  } else if (hasAtt('muzzle_tactical_supp')) {
    cyl(0.021, 0.021, 0.145, matDark, 0, muzzleY, muzzleZ - 0.055, Math.PI / 2, 0, 0, 12);
    cyl(0.023, 0.023, 0.018, matAccent, 0, muzzleY, muzzleZ - 0.125, Math.PI / 2, 0, 0, 12);
    muzzleExt = 0.14;
  } else if (hasAtt('muzzle_compensator')) {
    box(0.034, 0.032, 0.072, matMetal, 0, muzzleY, muzzleZ - 0.03);
    for (let i = 0; i < 3; i++) box(0.038, 0.01, 0.008, matDark, 0, muzzleY + 0.012, muzzleZ - 0.01 - i * 0.018);
    muzzleExt = 0.07;
  } else if (hasAtt('muzzle_brake')) {
    box(0.042, 0.03, 0.065, matMetal, 0, muzzleY, muzzleZ - 0.026);
    box(0.052, 0.008, 0.03, matDark, 0, muzzleY, muzzleZ - 0.03);
    muzzleExt = 0.065;
  } else if (hasAtt('muzzle_flash_hider')) {
    cyl(0.017, 0.02, 0.06, matMetal, 0, muzzleY, muzzleZ - 0.025, Math.PI / 2, 0, 0, 8);
    muzzleExt = 0.06;
  } else if (hasAtt('muzzle_breacher')) {
    cyl(0.03, 0.022, 0.075, matAccent, 0, muzzleY, muzzleZ - 0.03, Math.PI / 2, 0, 0, 10);
    muzzleExt = 0.08;
  } else {
    cyl(muzzleRadius, muzzleRadius * 0.9, 0.035, matDark, 0, muzzleY, muzzleZ - 0.005, Math.PI / 2, 0, 0, 8);
  }

  // --- Magazine ---
  if (cls === 'pistol') {
    box(0.03, 0.135, 0.046, matDark, 0, -0.085, 0.074, 0.24, 0, 0);
    box(0.034, 0.016, 0.052, matAccent, 0, -0.152, 0.092, 0.24, 0, 0);
  } else {
    let magH = 0.15;
    let magW = 0.04;
    let magD = 0.064;
    const magBaseY = -0.095;
    const magZ = cls === 'smg' ? 0.0 : -0.06;
    let drum: THREE.Mesh | null = null;
    if (hasAtt('mag_extended')) { magH = 0.23; }
    if (hasAtt('mag_light')) { magH = 0.125; magW = 0.034; }
    if (hasAtt('mag_ap')) { box(0.012, 0.024, 0.03, matAccent, 0, 0.012, -0.12); }
    if (hasAtt('mag_drum')) {
      drum = cyl(0.082, 0.082, 0.06, matDark, 0, -0.12, magZ, 0, 0, Math.PI / 2, 16);
      cyl(0.04, 0.04, 0.064, matAccent, 0, -0.12, magZ, 0, 0, Math.PI / 2, 12);
      box(0.03, 0.07, 0.045, matMetal, 0, -0.04, magZ);
    } else {
      const mag = box(magW, magH, magD, matDark, 0, magBaseY - (magH - 0.15) * 0.5, magZ, -0.12, 0, 0);
      mag.name = 'magazine';
      box(magW + 0.006, 0.018, magD + 0.006, matAccent, 0, magBaseY - magH + 0.005, magZ + 0.01, -0.12, 0, 0);
      if (hasAtt('mag_fast')) {
        for (let i = 0; i < 3; i++) box(magW + 0.008, 0.012, magD + 0.008, matAccent, 0, magBaseY - 0.02 - i * 0.03, magZ, -0.12, 0, 0);
      }
    }
    void drum;
  }

  // --- Underbarrel attachments ---
  const underZ = layout.handguardZ - layout.handguardLen * 0.12;
  if (hasAtt('under_merc')) {
    box(0.05, 0.035, 0.11, matGrip, 0, -0.024, underZ, -0.35, 0, 0);
    box(0.04, 0.018, 0.04, matAccent, 0, -0.046, underZ - 0.03);
  } else if (hasAtt('under_angled')) {
    box(0.052, 0.06, 0.07, matGrip, 0, -0.026, underZ, 0.5, 0, 0);
    box(0.056, 0.012, 0.075, matAccent, 0, 0.0, underZ);
  } else if (hasAtt('under_vertical')) {
    box(0.04, 0.115, 0.045, matGrip, 0, -0.056, underZ, 0.08, 0, 0);
    box(0.046, 0.018, 0.052, matAccent, 0, -0.112, underZ + 0.005);
  } else if (hasAtt('under_rubber')) {
    box(0.062, 0.07, layout.handguardLen * 0.55, matGrip, 0, 0.036, underZ);
    for (let i = 0; i < 3; i++) box(0.066, 0.076, 0.012, matAccent, 0, 0.036, underZ - 0.05 + i * 0.05);
  }

  // --- Optic mounting ---
  const optic = stats.optic;
  let opticCenter = new THREE.Vector3(0, layout.railY + 0.02, -0.03);
  let reticleHandle: ReticleHandle | null = null;
  let reticleMesh: THREE.Mesh | null = null;
  let isScoped = false;
  const reticleZ = -0.036;
  const opticBaseY = layout.railY + 0.012;

  if (optic.type === 'iron') {
    // Rear notch + front post.
    box(0.03, 0.014, 0.02, matDark, 0, layout.railY + 0.01, 0.1);
    box(0.008, 0.024, 0.016, matDark, -0.013, layout.railY + 0.022, 0.1);
    box(0.008, 0.024, 0.016, matDark, 0.013, layout.railY + 0.022, 0.1);
    const fsZ = cls === 'pistol' ? -0.17 : barrelZ - barrelLen * 0.3;
    box(0.006, 0.03, 0.008, matAccent, 0, layout.railY + 0.025, fsZ);
    box(0.02, 0.008, 0.02, matDark, 0, layout.railY + 0.008, fsZ);
    opticCenter.set(0, layout.railY + 0.026, 0.06);
  } else if (optic.type === 'reflex') {
    box(0.044, 0.014, 0.075, matDark, 0, opticBaseY, -0.03);
    box(0.044, 0.008, 0.055, matDark, 0, opticBaseY + 0.067, -0.035);
    box(0.007, 0.07, 0.052, matDark, -0.022, opticBaseY + 0.036, -0.035);
    box(0.007, 0.07, 0.052, matDark, 0.022, opticBaseY + 0.036, -0.035);
    // Lens frame glass.
    const lens = addMesh(trackGeo(new THREE.PlaneGeometry(0.038, 0.055)), matLens, 0, opticBaseY + 0.037, -0.043);
    lens.renderOrder = 2;
    reticleHandle = createReticleMaterial(optic);
    reticleMesh = addMesh(trackGeo(new THREE.PlaneGeometry(0.04, 0.058)), reticleHandle.material, 0, opticBaseY + 0.037, reticleZ);
    reticleMesh.renderOrder = 4;
    opticCenter.set(0, opticBaseY + 0.037, -0.035);
  } else if (optic.type === 'holo') {
    box(0.064, 0.018, 0.085, matDark, 0, opticBaseY, -0.035);
    box(0.06, 0.008, 0.065, matDark, 0, opticBaseY + 0.085, -0.04);
    box(0.008, 0.088, 0.062, matDark, -0.028, opticBaseY + 0.044, -0.04);
    box(0.008, 0.088, 0.062, matDark, 0.028, opticBaseY + 0.044, -0.04);
    box(0.018, 0.03, 0.05, matPolymer, -0.04, opticBaseY + 0.01, -0.03);
    const lens = addMesh(trackGeo(new THREE.PlaneGeometry(0.05, 0.072)), matLens, 0, opticBaseY + 0.045, -0.07);
    lens.renderOrder = 1;
    reticleHandle = createReticleMaterial(optic);
    reticleMesh = addMesh(trackGeo(new THREE.PlaneGeometry(0.052, 0.076)), reticleHandle.material, 0, opticBaseY + 0.045, -0.02);
    reticleMesh.renderOrder = 4;
    opticCenter.set(0, opticBaseY + 0.045, -0.03);
  } else if (optic.type === 'acog') {
    box(0.046, 0.02, 0.085, matDark, 0, opticBaseY, -0.04);
    cyl(0.027, 0.03, 0.13, matDark, 0, opticBaseY + 0.058, -0.045, Math.PI / 2, 0, 0, 16);
    cyl(0.034, 0.034, 0.03, matPolymer, 0, opticBaseY + 0.058, 0.028, Math.PI / 2, 0, 0, 16);
    cyl(0.033, 0.033, 0.022, matAccent, 0, opticBaseY + 0.058, -0.105, Math.PI / 2, 0, 0, 16);
    const lens = addMesh(trackGeo(new THREE.CircleGeometry(0.025, 20)), matLens, 0, opticBaseY + 0.058, -0.112);
    lens.renderOrder = 1;
    reticleHandle = createReticleMaterial(optic);
    reticleMesh = addMesh(trackGeo(new THREE.CircleGeometry(0.026, 20)), reticleHandle.material, 0, opticBaseY + 0.058, -0.05);
    reticleMesh.renderOrder = 4;
    opticCenter.set(0, opticBaseY + 0.058, -0.045);
  } else {
    // Sniper scope: long tube with rings and lens caps. The HUD overlays a full
    // scope view when aiming; the 3D reticle is still visible while lowering.
    isScoped = true;
    box(0.036, 0.024, 0.16, matDark, 0, opticBaseY + 0.005, -0.05);
    box(0.044, 0.036, 0.03, matDark, 0, opticBaseY + 0.035, 0.045);
    box(0.044, 0.036, 0.03, matDark, 0, opticBaseY + 0.035, -0.19);
    cyl(0.032, 0.032, 0.31, matDark, 0, opticBaseY + 0.065, -0.055, Math.PI / 2, 0, 0, 16);
    cyl(0.038, 0.036, 0.045, matPolymer, 0, opticBaseY + 0.065, -0.235, Math.PI / 2, 0, 0, 16);
    cyl(0.037, 0.037, 0.04, matPolymer, 0, opticBaseY + 0.065, 0.115, Math.PI / 2, 0, 0, 16);
    cyl(0.022, 0.022, 0.03, matAccent, 0, opticBaseY + 0.065, -0.04, 0, 0, 0, 14);
    const lens = addMesh(trackGeo(new THREE.CircleGeometry(0.031, 20)), matLens, 0, opticBaseY + 0.065, -0.26);
    lens.renderOrder = 1;
    reticleHandle = createReticleMaterial(optic);
    reticleMesh = addMesh(trackGeo(new THREE.CircleGeometry(0.031, 20)), reticleHandle.material, 0, opticBaseY + 0.065, -0.245);
    reticleMesh.renderOrder = 4;
    opticCenter.set(0, opticBaseY + 0.065, -0.055);
  }

  // --- Gloved arms ---
  if (includeArms) {
    const gripZ = cls === 'pistol' ? 0.12 : 0.11;
    const gripY = -0.065;
    // Right hand wrapped around the grip.
    box(0.056, 0.075, 0.07, matGlove, 0.008, gripY - 0.012, gripZ);
    box(0.018, 0.03, 0.05, matGlove, -0.03, gripY + 0.005, gripZ - 0.01);
    limb(0.035, gripY - 0.06, gripZ + 0.04, 0.19, -0.33, 0.44, 0.05, matSleeve);
    limb(0.024, gripY - 0.045, gripZ + 0.03, 0.08, -0.12, 0.18, 0.043, matGlove);
    // Left hand on the handguard (or supporting the pistol grip).
    if (cls === 'pistol') {
      box(0.05, 0.07, 0.065, matGlove, -0.028, gripY - 0.055, gripZ + 0.025, 0.2, 0.15, 0.3);
      limb(-0.03, gripY - 0.07, gripZ + 0.03, -0.2, -0.34, 0.38, 0.05, matSleeve);
    } else {
      const lz = cls === 'shotgun' ? barrelZ + 0.06 : underZ + 0.03;
      const ly = cls === 'shotgun' ? 0.015 : cls === 'smg' ? 0.02 : 0.005;
      box(0.058, 0.07, 0.075, matGlove, -0.005, ly - 0.025, lz);
      box(0.02, 0.028, 0.05, matGlove, 0.032, ly + 0.01, lz + 0.02);
      limb(-0.02, ly - 0.05, lz, -0.22, -0.34, lz + 0.34, 0.05, matSleeve);
      limb(-0.015, ly - 0.035, lz + 0.015, -0.045, -0.08, lz + 0.09, 0.043, matGlove);
    }
  }

  // --- Muzzle node and flash ---
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  muzzle.position.set(0, muzzleY, muzzleZ - muzzleExt);
  group.add(muzzle);

  const muzzleFlash = new THREE.Group();
  muzzleFlash.position.copy(muzzle.position);
  const flashMat = new THREE.MeshBasicMaterial({
    map: flashTexture(),
    color: upgraded ? 0x7df9ff : 0xffd18a,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  flashMat.color.multiplyScalar(2.2);
  materials.push(flashMat);
  const flashGeo1 = trackGeo(new THREE.PlaneGeometry(0.26, 0.26));
  const flashGeo2 = trackGeo(new THREE.PlaneGeometry(0.17, 0.34));
  const f1 = new THREE.Mesh(flashGeo1, flashMat);
  f1.position.z = -0.1;
  const f2 = new THREE.Mesh(flashGeo2, flashMat);
  f2.rotation.y = Math.PI / 2;
  f2.position.z = -0.13;
  const f3 = new THREE.Mesh(flashGeo1, flashMat);
  f3.rotation.z = Math.PI / 2;
  f3.scale.set(0.75, 0.75, 0.75);
  f3.position.z = -0.07;
  muzzleFlash.add(f1, f2, f3);
  muzzleFlash.visible = false;
  group.add(muzzleFlash);

  group.traverse((o) => {
    o.frustumCulled = false;
    if ((o as THREE.Mesh).isMesh) o.renderOrder = 0;
  });

  const adsPosition = new THREE.Vector3(
    -opticCenter.x,
    -opticCenter.y,
    -0.285 - opticCenter.z,
  );

  return {
    group,
    muzzle,
    muzzleFlash,
    opticCenter,
    adsPosition,
    reticle: reticleHandle,
    optic,
    isScoped,
    barrelNode: muzzle,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      if (group.parent) group.parent.remove(group);
    },
  };
}

/** Returns the muzzle offset for the active attachment layout (for preview labels). */
export function attachmentDisplayName(id: string): string {
  return ATTACHMENT_BY_ID[id]?.name ?? id;
}
