import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getGunMats, addRBox, addBox, addTorus } from './gunKit.js';
import { GUN_BUILDERS } from './gunModels.js';
import { PACK_MODELS } from './gunPackData.js';
import { GG_DEFS, PACK_MAT_KEYS } from './gunPack.js';

const BASE = import.meta.env.BASE_URL || '/';

/* ------------------------------------------------------------------ */
/* Weapon definitions                                                  */
/* ------------------------------------------------------------------ */
// Gun models are baked from the Quaternius 50+ LowPoly Guns pack (CC0 1.0).
// Model space: barrel points along -Z, up is +Y, origin sits on the bore line at the grip.
// `model` is the pack model, `scopeModel` the pack scope attached on top (scoped guns).
// `scope` is the first-person scope overlay type when zoomed in (ADS).
export const WEAPON_DEFS = [
  {
    id: 'm4', name: 'M4A1 CARBINE', short: 'M4A1', type: 'gun', mode: 'AUTO', key: '1',
    magSize: 30, reserve: 150, rpm: 720, damage: 32, pellets: 1,
    spread: 1.15, adsSpread: 0.22, reloadTime: 1.9, range: 150, falloffStart: 30,
    recoilPitch: 0.0105, recoilYaw: 0.0042, adsFov: 34, cycleTime: 0.12, shake: 0.22,
    viewPos: [0.165, -0.175, -0.47], adsPos: [0.0, -0.09, -0.40], viewScale: 0.92,
    rightHand: [0.0, -0.12, 0.05], leftHand: [0.0, -0.07, -0.27],
    sound: 'm4', tracer: 0xffd27a, muzzleScale: 1.0, scope: 'acog', scopeName: '2.5× PRISM',
    model: 'assaultrifle2-2', wpModel: 'ThirdPersonM4A1', scopeModel: 'scope-1', icon: '/assets/guns/icons/assaultrifle2-2.webp',
  },
  {
    id: 'ak', name: 'AK-47', short: 'AK-47', type: 'gun', mode: 'AUTO', key: '2',
    magSize: 30, reserve: 120, rpm: 600, damage: 40, pellets: 1,
    spread: 1.45, adsSpread: 0.30, reloadTime: 2.25, range: 150, falloffStart: 28,
    recoilPitch: 0.0155, recoilYaw: 0.0062, adsFov: 40, cycleTime: 0.14, shake: 0.3,
    viewPos: [0.17, -0.18, -0.49], adsPos: [0.0, -0.10, -0.42], viewScale: 0.92,
    rightHand: [0.0, -0.12, 0.055], leftHand: [0.0, -0.065, -0.26],
    sound: 'ak', tracer: 0xffc46a, muzzleScale: 1.1,
    model: 'assaultrifle-2', wpModel: 'ThirdPersonAK47', icon: '/assets/guns/icons/assaultrifle-2.webp',
  },
  {
    id: 'mp5', name: 'MP5 SMG', short: 'MP5', type: 'gun', mode: 'AUTO', key: '3',
    magSize: 30, reserve: 180, rpm: 850, damage: 24, pellets: 1,
    spread: 1.0, adsSpread: 0.34, reloadTime: 1.65, range: 110, falloffStart: 16,
    recoilPitch: 0.0072, recoilYaw: 0.0038, adsFov: 44, cycleTime: 0.1, shake: 0.16,
    viewPos: [0.16, -0.165, -0.43], adsPos: [0.0, -0.075, -0.36], viewScale: 0.95,
    rightHand: [0.0, -0.12, 0.045], leftHand: [0.0, -0.06, -0.20],
    sound: 'mp5', tracer: 0xffe09a, muzzleScale: 0.85,
    model: 'submachinegun-1', wpModel: 'ThirdPersonMiniUzi', icon: '/assets/guns/icons/submachinegun-1.webp',
  },
  {
    id: 'spas', name: 'SPAS-12 SHOTGUN', short: 'SPAS', type: 'gun', mode: 'PUMP', key: '4',
    magSize: 7, reserve: 35, rpm: 68, damage: 16, pellets: 8,
    spread: 4.4, adsSpread: 3.1, reloadTime: 2.6, range: 55, falloffStart: 8,
    recoilPitch: 0.034, recoilYaw: 0.009, adsFov: 48, cycleTime: 0.55, shake: 0.6,
    viewPos: [0.18, -0.185, -0.50], adsPos: [0.0, -0.045, -0.42], viewScale: 0.90,
    rightHand: [0.0, -0.115, 0.06], leftHand: [0.0, -0.055, -0.34],
    sound: 'spas', tracer: 0xffd9a0, muzzleScale: 1.5,
    model: 'shotgun-2', wpModel: 'ThirdPersonM1014', icon: '/assets/guns/icons/shotgun-2.webp',
  },
  {
    id: 'sniper', name: 'INTERVENTION SNIPER', short: 'SNIPER', type: 'gun', mode: 'BOLT', key: '5',
    magSize: 5, reserve: 30, rpm: 46, damage: 120, pellets: 1,
    spread: 8.5, adsSpread: 0.02, reloadTime: 2.9, range: 260, falloffStart: 80,
    recoilPitch: 0.045, recoilYaw: 0.007, adsFov: 17, cycleTime: 0.8, shake: 0.7,
    viewPos: [0.18, -0.185, -0.52], adsPos: [0.0, -0.06, -0.44], viewScale: 0.88,
    rightHand: [0.0, -0.115, 0.06], leftHand: [0.0, -0.055, -0.30],
    sound: 'sniper', tracer: 0xfff0c0, muzzleScale: 1.7, scope: 'sniper', scopeName: '8× SCOPE',
    model: 'sniperrifle-2', wpModel: 'ThirdPersonAWP', icon: '/assets/guns/icons/sniperrifle-2.webp',
  },
  {
    id: 'knife', name: 'COMBAT KNIFE', short: 'KNIFE', type: 'knife', mode: 'MELEE', key: '6',
    damage: 55, range: 1.9, swingTime: 0.46,
    viewPos: [0.22, -0.20, -0.42], adsPos: [0.22, -0.20, -0.42], viewScale: 1.0,
    wpModel: 'ThirdPersonKnife_01',
    rightHand: [0, 0, 0.035], leftHand: null,
    sound: 'knife',
  },
  {
    id: 'karambit', name: 'KARAMBIT', short: 'KARAMBIT', type: 'knife', mode: 'MELEE', key: '7',
    damage: 42, range: 1.65, swingTime: 0.34,
    viewPos: [0.22, -0.20, -0.40], adsPos: [0.22, -0.20, -0.40], viewScale: 1.0,
    wpModel: 'ThirdPersonKnife_02',
    rightHand: [0, 0, 0.045], leftHand: null,
    sound: 'knife',
  },
  // Project Vanguard guns, usable in every Crossplay mode (slots 8, 9 and 0).
  {
    id: 'scarh', name: 'SCAR-H "HEAVY"', short: 'SCAR-H', type: 'gun', mode: 'AUTO', key: '8',
    magSize: 20, reserve: 80, rpm: 540, damage: 46, pellets: 1,
    spread: 1.65, adsSpread: 0.24, reloadTime: 2.45, range: 160, falloffStart: 34,
    recoilPitch: 0.0165, recoilYaw: 0.0068, adsFov: 36, cycleTime: 0.12, shake: 0.34,
    viewPos: [0.17, -0.18, -0.48], adsPos: [0.0, -0.10, -0.42], viewScale: 0.92,
    rightHand: [0.0, -0.12, 0.05], leftHand: [0.0, -0.065, -0.28],
    sound: 'ak', tracer: 0xffc46a, muzzleScale: 1.15, scope: 'acog', scopeName: '3.5× PRISM',
    model: 'assaultrifle-4', wpModel: 'ThirdPersonSCARL', icon: '/assets/guns/icons/assaultrifle-4.webp',
    vanguardBase: { adsMs: 270, muzzleVelocity: 920, penetrationBonus: 0.08 },
  },
  {
    id: 'vector45', name: 'VECTOR-45 "VIPER"', short: 'VECTOR', type: 'gun', mode: 'AUTO', key: '9',
    magSize: 25, reserve: 125, rpm: 1080, damage: 24, pellets: 1,
    spread: 1.05, adsSpread: 0.30, reloadTime: 2.05, range: 105, falloffStart: 15,
    recoilPitch: 0.0058, recoilYaw: 0.0032, adsFov: 46, cycleTime: 0.085, shake: 0.14,
    viewPos: [0.155, -0.165, -0.44], adsPos: [0.0, -0.08, -0.37], viewScale: 0.95,
    rightHand: [0.0, -0.12, 0.045], leftHand: [0.0, -0.06, -0.21],
    sound: 'mp5', tracer: 0xffe09a, muzzleScale: 0.8,
    model: 'submachinegun-3', wpModel: 'ThirdPersonMiniUzi', icon: '/assets/guns/icons/submachinegun-3.webp',
    vanguardBase: { adsMs: 135, muzzleVelocity: 780, penetrationBonus: 0 },
  },
  {
    id: 'mcpr300', name: 'MCPR-300 "LONGBOW II"', short: 'MCPR-300', type: 'gun', mode: 'BOLT', key: '0',
    magSize: 5, reserve: 25, rpm: 46, damage: 130, pellets: 1,
    spread: 5.2, adsSpread: 0.02, reloadTime: 3.0, range: 280, falloffStart: 90,
    recoilPitch: 0.048, recoilYaw: 0.008, adsFov: 17, cycleTime: 0.8, shake: 0.72,
    viewPos: [0.18, -0.185, -0.52], adsPos: [0.0, -0.06, -0.44], viewScale: 0.88,
    rightHand: [0.0, -0.115, 0.06], leftHand: [0.0, -0.055, -0.30],
    sound: 'sniper', tracer: 0xfff0c0, muzzleScale: 1.7, scope: 'sniper', scopeName: '8× SCOPE',
    model: 'sniperrifle-4', wpModel: 'ThirdPersonM82B', icon: '/assets/guns/icons/sniperrifle-4.webp',
    vanguardBase: { adsMs: 360, muzzleVelocity: 950, penetrationBonus: 0.15 },
  },
];

// Everything selectable by index: the 7 regular slots, then the 40 Gun Game guns (index 7..46).
export const ALL_WEAPON_DEFS = [...WEAPON_DEFS, ...GG_DEFS];

/* Put the sights on the camera line when aiming: the scope / rail height comes from the baked model. */
for (const def of ALL_WEAPON_DEFS) {
  if (!def.model || !PACK_MODELS[def.model]) continue;
  const info = PACK_MODELS[def.model];
  const scopeInfo = def.scopeModel && PACK_MODELS[def.scopeModel];
  const sightY = scopeInfo ? info.topY + scopeInfo.eyeY : (typeof info.eyeY === 'number' ? info.eyeY : info.topY + 0.014);
  def.sightY = +sightY.toFixed(4);
  def.adsPos = [0, -(sightY * (def.viewScale || 1)), def.adsPos[2]];
  if (def.wpModel) {
    const wpShort = def.wpModel.replace('ThirdPerson', '');
    def.icon = `${BASE}assets/weapons-pack/icons/${wpShort}.webp`;
  } else {
    def.icon = `${BASE}assets/guns/icons/${def.model}.webp`;
  }
}
// Old Quaternius icon path kept as a fallback for the weapon pack defs.
for (const def of ALL_WEAPON_DEFS) {
  if (def.wpModel) def.iconFallback = `${BASE}assets/guns/icons/${def.model}.webp`;
}

/* ------------------------------------------------------------------ */
/* 00amza Weapons Pack Lowpoly Pro (CC BY 4.0)                         */
/* Each gun def names a ThirdPerson* node from scene.gltf. The raw     */
/* models lie in the XY plane with the muzzle towards -X; we rotate    */
/* them to the game gun space (barrel -Z, up +Y), centre them and      */
/* measure muzzle, length and sight height.                            */
/* ------------------------------------------------------------------ */
const wpModels = new Map();   // wpModel name -> { template: Group, info }
const WP_TOP_Y = 0.055;

// Handgun grips for the weapon pack models, measured from the model vertices (gun space).
// The pack handguns are real size, so each handgun def gets its own hand offsets: the right
// palm sits on the grip and the left palm wraps over it on the left side, a little lower
// and forward. Longer guns keep the hand offsets from their category definitions.
const WP_HANDGUN_GRIP = {
  ThirdPersonM9: { right: [0.0, -0.047, 0.080], left: [-0.018, -0.061, 0.066] },
  ThirdPersonG18: { right: [0.0, -0.068, 0.070], left: [-0.018, -0.082, 0.056] },
  ThirdPersonM1917: { right: [0.0, -0.070, 0.102], left: [-0.018, -0.084, 0.088] },
  ThirdPersonDesertEagle: { right: [0.0, -0.080, 0.102], left: [-0.018, -0.094, 0.088] },
  ThirdPersonM1873: { right: [0.0, -0.072, 0.182], left: [-0.018, -0.086, 0.168] },
};

// First-person hold for the pack sniper rifles. Their models are about 1.1 m long and their
// stock reached back past the camera at the old rifle offset, while the forearm went up into
// the stock. The gun now sits further forward, and both hands hold it from below with the
// forearms angled down and back, away from the stock. Measured from each model's vertices.
const WP_FP_SNIPER_HOLD = {
  ThirdPersonAWP: {
    viewPos: [0.115, -0.175, -0.80], adsZ: -0.74,
    rightHand: [0.004, -0.128, 0.15], handRightRot: [0.42, 0.08, 0.2],
    leftHand: [-0.016, -0.09, -0.03], handLeftRot: [0.5, -0.1, -0.28],
  },
  ThirdPersonM24: {
    viewPos: [0.125, -0.18, -0.80], adsZ: -0.74,
    rightHand: [0.004, -0.205, 0.13], handRightRot: [0.52, 0.08, 0.2],
    leftHand: [-0.018, -0.185, -0.20], handLeftRot: [0.45, -0.1, -0.26],
  },
  ThirdPersonKAR98K: {
    viewPos: [0.12, -0.175, -0.82], adsZ: -0.76,
    rightHand: [0.004, -0.122, 0.14], handRightRot: [0.48, 0.08, 0.2],
    leftHand: [-0.016, -0.088, -0.18], handLeftRot: [0.5, -0.1, -0.26],
  },
  ThirdPersonM82B: {
    viewPos: [0.115, -0.18, -0.80], adsZ: -0.74,
    rightHand: [0.004, -0.205, 0.16], handRightRot: [0.42, 0.08, 0.2],
    leftHand: [-0.02, -0.112, -0.17], handLeftRot: [0.48, -0.1, -0.26],
  },
};

function prepareWpModel(name, scene) {
  if (wpModels.has(name)) return wpModels.get(name);
  const src = scene.getObjectByName(name);
  if (!src) return null;
  const clone = src.clone(true);
  const wp = new THREE.Vector3(), wq = new THREE.Quaternion(), ws = new THREE.Vector3();
  src.matrixWorld.decompose(wp, wq, ws);
  clone.position.copy(wp); clone.quaternion.copy(wq); clone.scale.copy(ws);
  clone.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const cloned = mats.map((m) => {
      const nm = m.clone();
      if (nm.map) {
        nm.map.colorSpace = THREE.SRGBColorSpace;
        nm.map.anisotropy = 8;
        nm.map.needsUpdate = true;
      }
      nm.metalness = Math.min(0.5, Math.max(0.25, nm.metalness || 0.32));
      nm.roughness = 0.5;
      nm.envMapIntensity = 1.35;
      nm.side = THREE.FrontSide;
      nm.needsUpdate = true;
      return nm;
    });
    o.material = Array.isArray(o.material) ? cloned : cloned[0];
    o.castShadow = true;
    o.receiveShadow = true;
    o.userData.matKey = 'gunmetal';
    o.userData.baseMat = o.material;
    o.userData.wpPart = true;
  });
  const holder = new THREE.Group();
  holder.add(clone);
  const inner = new THREE.Group();
  inner.rotation.y = -Math.PI / 2;
  inner.add(holder);
  const template = new THREE.Group();
  template.add(inner);
  template.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(template);
  const c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, WP_TOP_Y - box.max.y, -c.z);
  template.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(template);
  const info = {
    len: +(box2.max.z - box2.min.z).toFixed(4),
    minZ: +box2.min.z.toFixed(4), maxZ: +box2.max.z.toFixed(4),
    muzzleZ: +box2.min.z.toFixed(4), topY: +box2.max.y.toFixed(4), eyeY: +box2.max.y.toFixed(4),
    minY: +box2.min.y.toFixed(4), maxY: +box2.max.y.toFixed(4),
    halfW: +((box2.max.x - box2.min.x) / 2).toFixed(4),
  };
  const rec = { template, info };
  wpModels.set(name, rec);
  return rec;
}

export function hasWeaponPack() { return wpModels.size > 0; }

export function setupWeaponPackGltf(gltf) {
  if (!gltf || !gltf.scene) return;
  gltf.scene.updateMatrixWorld(true);
  for (const def of ALL_WEAPON_DEFS) {
    if (!def.wpModel) continue;
    prepareWpModel(def.wpModel, gltf.scene);
  }
  for (const def of ALL_WEAPON_DEFS) {
    const rec = def.wpModel && wpModels.get(def.wpModel);
    if (!rec) continue;
    def.sightY = rec.info.topY;
    def.adsPos = [0, -(rec.info.topY * (def.viewScale || 1)), def.adsPos[2]];
    if (def.cat === 'pistol' || def.cat === 'revolver') {
      const grip = WP_HANDGUN_GRIP[def.wpModel];
      if (grip) {
        def.handgun = true;
        def.rightHand = grip.right.slice();
        def.leftHand = grip.left.slice();
      }
    }
    if (def.id === 'sniper' || def.cat === 'sniper') {
      const hold = WP_FP_SNIPER_HOLD[def.wpModel];
      if (hold) {
        def.sniperHold = true;
        def.viewPos = hold.viewPos.slice();
        // First-person hands only: the third-person both-hand IK keeps the rifle hand offsets
        // from its category definition (unchanged since v34).
        def.fpRightHand = hold.rightHand.slice();
        def.fpLeftHand = hold.leftHand.slice();
        def.handRightRot = hold.handRightRot.slice();
        def.handLeftRot = hold.handLeftRot.slice();
        // Keep the stock in front of the camera while aiming in; the scope overlay hides the gun at full zoom.
        def.adsPos[2] = hold.adsZ;
      }
    }
  }
}

export function getWeaponPackModelNames() {
  return [...new Set(ALL_WEAPON_DEFS.map((d) => d.wpModel).filter(Boolean))];
}

function buildWeaponPackModel(def) {
  const rec = wpModels.get(def.wpModel);
  const group = new THREE.Group();
  group.userData.model = def.model || null;
  group.userData.wpModel = def.wpModel;
  group.userData.wpInfo = rec.info;
  const model = rec.template.clone(true);
  model.traverse((o) => {
    if (o.isMesh) {
      o.userData.matKey = 'gunmetal';
      o.userData.baseMat = o.material;
      o.userData.wpPart = true;
      o.userData.modelPart = true;
    }
  });
  group.add(model);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, rec.info.muzzleZ);
  group.add(muzzle);
  group.userData.muzzle = muzzle;
  return group;
}

// Model files to fetch at boot: the pack models used by regular guns and by the Gun Game ladder, plus the scopes.
export const PACK_FILE_NAMES = [...new Set(
  ALL_WEAPON_DEFS.flatMap((d) => [d.model, d.scopeModel].filter(Boolean))
)];

/* ------------------------------------------------------------------ */
/* Pack model loader (.nfm: compact baked GLB, see tools/bake_guns.py) */
/* ------------------------------------------------------------------ */
const packParts = new Map(); // model name -> [{ matKey, geo, tris }]

function parseNfm(buf) {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'NFM1') throw new Error('bad gun model file');
  const n = dv.getUint16(4, true);
  let off = 6;
  const heads = [];
  for (let i = 0; i < n; i++) {
    const nl = dv.getUint8(off); off += 1;
    let mat = '';
    for (let k = 0; k < nl; k++) mat += String.fromCharCode(dv.getUint8(off + k));
    off += nl;
    const verts = dv.getUint16(off, true); off += 2;
    const tris = dv.getUint32(off, true); off += 4;
    const mn = [dv.getFloat32(off, true), dv.getFloat32(off + 4, true), dv.getFloat32(off + 8, true)]; off += 12;
    const mx = [dv.getFloat32(off, true), dv.getFloat32(off + 4, true), dv.getFloat32(off + 8, true)]; off += 12;
    heads.push({ mat, verts, tris, mn, mx });
  }
  off = (off + 3) & ~3;
  const out = [];
  for (const h of heads) {
    const v = h.verts, t = h.tris;
    const q = new Int16Array(buf, off, v * 3); off = (off + v * 6 + 3) & ~3;
    const nb = new Int8Array(buf, off, v * 3); off = (off + v * 3 + 3) & ~3;
    const ib = new Uint16Array(buf, off, t * 3); off = (off + t * 6 + 3) & ~3;
    const pos = new Float32Array(v * 3);
    const nrm = new Float32Array(v * 3);
    for (let i = 0; i < v; i++) {
      for (let k = 0; k < 3; k++) {
        pos[i * 3 + k] = h.mn[k] + ((q[i * 3 + k] + 32768) / 65535) * (h.mx[k] - h.mn[k]);
        nrm[i * 3 + k] = nb[i * 3 + k] / 127;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(ib), 1));
    geo.computeBoundingSphere();
    out.push({ matKey: PACK_MAT_KEYS[h.mat] || 'gunmetal', geo, tris: t });
  }
  return out;
}

export async function loadGunPack(onProgress) {
  let done = 0;
  const total = PACK_FILE_NAMES.length;
  await Promise.all(PACK_FILE_NAMES.map(async (name) => {
    const res = await fetch(`${BASE}assets/guns/${name}.nfm`);
    if (!res.ok) throw new Error(`gun model ${name}: HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    packParts.set(name, parseNfm(buf));
    done += 1;
    if (onProgress) onProgress(done / total);
  }));
}

export function getPackModelStats(name) {
  const parts = packParts.get(name) || [];
  return { parts: parts.length, tris: parts.reduce((s, p) => s + p.tris, 0), mats: parts.map((p) => p.matKey) };
}

/* ------------------------------------------------------------------ */
/* Merge static parts per material (melee weapons built from boxes)    */
/* ------------------------------------------------------------------ */
function mergeMeshes(group) {
  const byMat = new Map();
  for (const ch of [...group.children]) {
    if (!ch.isMesh || ch.userData.noMerge) continue;
    ch.updateMatrix();
    let geo = ch.geometry.index ? ch.geometry.toNonIndexed() : ch.geometry.clone();
    for (const key of Object.keys(geo.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') geo.deleteAttribute(key);
    }
    geo.applyMatrix4(ch.matrix);
    const key = ch.material.uuid;
    if (!byMat.has(key)) byMat.set(key, { mat: ch.material, geos: [] });
    byMat.get(key).geos.push(geo);
    group.remove(ch);
  }
  for (const { mat, geos } of byMat.values()) {
    let merged = null;
    if (geos.length === 1) merged = geos[0];
    else {
      merged = mergeGeometries(geos, false);
      if (!merged) {
        for (const g of geos) group.add(new THREE.Mesh(g, mat));
        continue;
      }
    }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.userData.merged = true;
    group.add(mesh);
  }
}

/* ------------------------------------------------------------------ */
/* Public builder                                                      */
/* ------------------------------------------------------------------ */
export function buildWeaponModel(def) {
  if (def.wpModel && wpModels.has(def.wpModel)) return buildWeaponPackModel(def);
  const group = new THREE.Group();
  group.userData.model = def.model || null;
  const M = getGunMats();

  if (!def.model) {
    // Melee weapons: built from primitives in gunModels.js.
    const builder = GUN_BUILDERS[def.id];
    const muzzlePos = builder(group, M);
    for (const ch of group.children) {
      if (ch.isGroup) mergeMeshes(ch);
    }
    mergeMeshes(group);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(muzzlePos[0], muzzlePos[1], muzzlePos[2]);
    group.add(muzzle);
    group.userData.muzzle = muzzle;
    return group;
  }

  // Quaternius pack model: one mesh per material, geometry shared between the view and third-person copies.
  const info = PACK_MODELS[def.model];
  for (const p of packParts.get(def.model) || []) {
    const mesh = new THREE.Mesh(p.geo, M[p.matKey] || M.gunmetal);
    mesh.userData.matKey = p.matKey;
    mesh.userData.modelPart = true;
    group.add(mesh);
  }
  // Pack scope attachment on top of the receiver (scoped guns).
  if (def.scopeModel && PACK_MODELS[def.scopeModel]) {
    for (const p of packParts.get(def.scopeModel) || []) {
      const mesh = new THREE.Mesh(p.geo, M[p.matKey] || M.gunmetal);
      mesh.position.set(0, info.topY - 0.004, info.scopeZ);
      mesh.userData.matKey = p.matKey;
      mesh.userData.scopePart = true;
      group.add(mesh);
    }
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, info.muzzleZ);
  group.add(muzzle);
  group.userData.muzzle = muzzle;
  return group;
}

/* Miku-only gun skin, used on every gun: teal furniture, teal-tinted lens and dark grey/black
   metal. Materials are cloned per part key and swapped on the player's gun models only, so
   other characters, bots and gun pickups keep the normal look. Guns have no white accent
   bands or boxes (removed in v34). */
const MIKU_GUN_MATS = {
  wood: { color: 0x2fc4ba, metalness: 0.32, roughness: 0.42, emissive: 0x0a3331, emissiveIntensity: 0.35, name: 'MikuGunTeal' },
  woodDark: { color: 0x1a8284, metalness: 0.35, roughness: 0.45, emissive: 0x062220, emissiveIntensity: 0.3, name: 'MikuGunTealDark' },
  olive: { color: 0x1f9c96, metalness: 0.3, roughness: 0.46, emissive: 0x072927, emissiveIntensity: 0.28, name: 'MikuGunTealMid' },
  gunmetal: { color: 0x2a333a, metalness: 0.88, roughness: 0.32, name: 'MikuGunGunmetal' },
  darkSteel: { color: 0x191e24, metalness: 0.84, roughness: 0.38, name: 'MikuGunDarkSteel' },
  black: { color: 0x11151a, metalness: 0.42, roughness: 0.52, name: 'MikuGunBlack' },
  greySteel: { color: 0xcfdcde, metalness: 0.78, roughness: 0.3, emissive: 0x1d3032, emissiveIntensity: 0.25, name: 'MikuGunLightGrey' },
  steel: { color: 0xe8f1f0, metalness: 0.8, roughness: 0.28, emissive: 0x223b3a, emissiveIntensity: 0.35, name: 'MikuGunLight' },
  lensBlue: { color: 0x0d4744, metalness: 0.3, roughness: 0.2, emissive: 0x1f9f96, emissiveIntensity: 0.55, name: 'MikuGunLens' },
};
const mikuGunMatCache = new Map();

function getMikuGunMat(key, baseMat) {
  const spec = MIKU_GUN_MATS[key];
  if (!spec || !baseMat) return baseMat;
  let mat = mikuGunMatCache.get(key);
  if (!mat) {
    mat = baseMat.clone();
    mat.name = spec.name;
    mat.color.setHex(spec.color);
    mat.metalness = spec.metalness;
    mat.roughness = spec.roughness;
    if (spec.emissive != null) { mat.emissive.setHex(spec.emissive); mat.emissiveIntensity = spec.emissiveIntensity; }
    mat.envMapIntensity = 1.25;
    mat.needsUpdate = true;
    mikuGunMatCache.set(key, mat);
  }
  return mat;
}

/* Turn the Miku gun skin on or off for one player gun model (viewmodel or third-person). */
export function setMikuGunSkin(group, on) {
  if (!group) return;
  let any = false;
  group.traverse((o) => {
    if (!o.isMesh || !o.userData.matKey) return;
    any = true;
    if (!o.userData.baseMat) o.userData.baseMat = o.material;
    o.material = on ? getMikuGunMat(o.userData.matKey, o.userData.baseMat) : o.userData.baseMat;
    o.userData.mikuSkinned = !!on;
  });
  if (!any) return;
  // No white accent box on any gun: drop an old accent group if one is still attached.
  const old = group.getObjectByName('MikuGunAccents');
  if (old && old.parent) old.parent.remove(old);
}

/* Skin state of one player gun model (for tests and debugging). */
export function getMikuGunSkinState(group) {
  if (!group) return null;
  const parts = [];
  let scopeParts = 0;
  group.traverse((o) => {
    if (o.isMesh && o.userData.matKey) {
      if (o.userData.scopePart) scopeParts++;
      parts.push({
        key: o.userData.matKey, mat: o.material && o.material.name ? o.material.name : '',
        color: o.material ? `#${o.material.color.getHexString()}` : '', miku: !!o.userData.mikuSkinned,
        scope: !!o.userData.scopePart,
      });
    }
  });
  return {
    parts, skinned: parts.length > 0 && parts.every((p) => p.miku),
    accentsVisible: false, accentCount: 0, accentName: null, scopeParts, model: group.userData.model || null,
  };
}

/* First-person hands + sleeves, built in weapon model space. The skin and
   uniform colours come from the chosen soldier (see setHandLook). */
function makeHand(M, side) {
  const h = new THREE.Group();
  const sx = side === 'right' ? 1 : -1;
  addRBox(h, M.skin, 0.078, 0.088, 0.1, 0, 0, 0, 0.022);
  addRBox(h, M.skinShade, 0.062, 0.022, 0.056, 0, 0.05, -0.005, 0.01);
  for (let i = 0; i < 4; i++) {
    addRBox(h, M.skin, 0.017, 0.066, 0.052, -0.028 + i * 0.019, -0.008, -0.062, 0.008, 0.25);
    addRBox(h, M.skinShade, 0.016, 0.02, 0.032, -0.028 + i * 0.019, 0.028, -0.055, 0.007, 0.25);
  }
  addRBox(h, M.skin, 0.024, 0.054, 0.06, sx * 0.045, 0.012, -0.02, 0.01, 0, 0, sx * -0.35);
  addRBox(h, M.skinShade, 0.085, 0.02, 0.03, 0, -0.048, 0.0, 0.008);
  addRBox(h, M.skinShade, 0.08, 0.012, 0.03, 0, 0.032, 0.04, 0.006);
  addRBox(h, M.sleeve, 0.104, 0.104, 0.1, 0, -0.01, 0.1, 0.024);
  addRBox(h, M.sleeveCamo, 0.112, 0.112, 0.24, 0, -0.01, 0.25, 0.03);
  addRBox(h, M.cuff, 0.11, 0.11, 0.038, 0, -0.01, 0.075, 0.014);
  addBox(h, M.rubber, 0.114, 0.016, 0.022, 0, 0.045, 0.2);
  addTorus(h, M.rubber, 0.026, 0.006, sx * 0.052, 0.0, 0.1, 0, 0, 0, 6, 14);
  return h;
}

/* Current first-person arm colours (for tests and debugging). */
export function getHandLook() {
  const M = getGunMats();
  if (!M) return null;
  const hex = (m) => (m ? `#${m.color.getHexString()}` : '');
  return { skin: hex(M.skin), skinShade: hex(M.skinShade), sleeve: hex(M.sleeve), forearm: hex(M.sleeveCamo), cuff: hex(M.cuff) };
}

/* First-person arm look for the chosen soldier: skin, shaded skin, sleeve, forearm and cuff. */
export function setHandLook(look) {
  const M = getGunMats();
  if (!M || !look) return;
  if (look.skin && M.skin) M.skin.color.set(look.skin);
  if (look.skinShade && M.skinShade) M.skinShade.color.set(look.skinShade);
  if (look.sleeve && M.sleeve) M.sleeve.color.set(look.sleeve);
  if (look.forearm && M.sleeveCamo) M.sleeveCamo.color.set(look.forearm);
  if (look.cuff && M.cuff) M.cuff.color.set(look.cuff);
}

export function buildHands(def) {
  const M = getGunMats();
  const g = new THREE.Group();
  const rh = def.fpRightHand || def.rightHand;
  const lh = def.fpLeftHand || def.leftHand;
  if (rh) {
    const r = makeHand(M, 'right');
    r.position.set(rh[0], rh[1], rh[2]);
    const rr = def.handRightRot || [-0.28, 0.05, 0.12];
    r.rotation.set(rr[0], rr[1], rr[2]);
    g.add(r);
  }
  if (lh) {
    const l = makeHand(M, 'left');
    l.position.set(lh[0], lh[1], lh[2]);
    const lr = def.handLeftRot || [0.18, -0.08, -0.14];
    l.rotation.set(lr[0], lr[1], lr[2]);
    g.add(l);
  }
  return g;
}
