import * as THREE from 'three';
import { addBox, addRBox, addCyl, addSphere, addTorus, addLens, addPin } from './gunKit.js';

// The guns now come from the Quaternius 50+ LowPoly Guns pack (see weapons.js / gunPack.js).
// Only the two melee weapons are still built from primitives.
// Gun model space: barrel points along -Z, up is +Y, origin sits at the grip.

function buildKnife(g, M) {
  addRBox(g, M.steel, 0.0075, 0.044, 0.2, 0, 0.008, -0.155, 0.002);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.095, 4), M.steel);
  tip.rotation.x = -Math.PI / 2;
  tip.rotation.z = Math.PI / 4;
  tip.scale.set(0.16, 1, 1);
  tip.position.set(0, 0.008, -0.296);
  g.add(tip);
  addRBox(g, M.darkSteel, 0.006, 0.018, 0.07, 0, 0.031, -0.235, 0.002, 0.38);
  addBox(g, M.lensBlue, 0.0025, 0.008, 0.19, 0.0042, -0.014, -0.155);
  addRBox(g, M.darkSteel, 0.034, 0.016, 0.024, 0, 0.002, -0.052, 0.004);
  addRBox(g, M.grip, 0.032, 0.042, 0.13, 0, 0, 0.03, 0.01);
  for (let i = 0; i < 4; i++) addRBox(g, M.rubber, 0.035, 0.045, 0.012, 0, 0, -0.005 + i * 0.03, 0.004);
  addCyl(g, M.steel, 0.019, 0.024, 0, 0, 0.108, Math.PI / 2, 0, 0, 20);
  addTorus(g, M.darkSteel, 0.009, 0.003, 0, 0, 0.128, 0, 0, 0, 6, 14);
  for (let i = 0; i < 5; i++) addBox(g, M.darkSteel, 0.0085, 0.01, 0.014, 0, 0.035, -0.085 - i * 0.028);
  for (let i = 0; i < 3; i++) addPin(g, M.steel, 0, 0.002, -0.02 + i * 0.045, 0.0045, 0.038);
  return [0, 0.008, -0.35];
}

function buildKarambit(g, M) {
  const blade = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.012, 8, 22, Math.PI * 0.85), M.steel);
  blade.rotation.y = Math.PI / 2;
  blade.scale.set(1, 1, 0.34);
  blade.position.set(0, 0.055, -0.075);
  g.add(blade);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.075, 4), M.steel);
  tip.rotation.x = -Math.PI / 2 - 0.45;
  tip.rotation.z = Math.PI / 4;
  tip.scale.set(0.16, 1, 1);
  tip.position.set(0, 0.04, -0.16);
  g.add(tip);
  const fuller = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.0028, 6, 18, Math.PI * 0.65), M.darkSteel);
  fuller.rotation.y = Math.PI / 2;
  fuller.position.set(0, 0.05, -0.06);
  g.add(fuller);
  addRBox(g, M.grip, 0.032, 0.04, 0.125, 0, 0, 0.045, 0.01);
  for (let i = 0; i < 4; i++) addRBox(g, M.rubber, 0.035, 0.043, 0.011, 0, 0, 0.008 + i * 0.028, 0.004);
  addTorus(g, M.darkSteel, 0.026, 0.007, 0, 0, 0.128, 0, 0, 0, 10, 24);
  addRBox(g, M.darkSteel, 0.026, 0.017, 0.022, 0, 0.002, -0.022, 0.004);
  addCyl(g, M.steel, 0.006, 0.032, 0, 0.0, -0.022, 0, 0, Math.PI / 2, 12);
  addRBox(g, M.darkSteel, 0.022, 0.014, 0.024, 0, 0.02, 0.006, 0.003, 0.35);
  addBox(g, M.lensBlue, 0.0022, 0.006, 0.1, 0.0, 0.068, -0.075);
  return [0, 0.08, -0.15];
}

export const GUN_BUILDERS = { knife: buildKnife, karambit: buildKarambit };
