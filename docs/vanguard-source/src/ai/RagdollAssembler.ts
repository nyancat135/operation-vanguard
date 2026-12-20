import * as THREE from 'three';
import type { CollisionWorld } from '../physics/CollisionWorld';
import { RigidBodyLight } from '../physics/RigidBodyLight';

export interface OperatorPart {
  key: string;
  object: THREE.Group;
  half: THREE.Vector3;
  parentIndex: number;
}

export interface OperatorModel {
  group: THREE.Group;
  parts: OperatorPart[];
  muzzle: THREE.Object3D;
  accent: number;
}

const TEAM_PALETTES: Array<{ uniform: number; accent: number; vest: number; helmet: number }> = [
  { uniform: 0x304d49, accent: 0x5fd8c8, vest: 0x1d2a2b, helmet: 0x243436 }, // Coalition / player team
  { uniform: 0x532827, accent: 0xff5c4a, vest: 0x211b1c, helmet: 0x2f1c1e }, // Taskforce / enemy
  { uniform: 0x4b4a57, accent: 0xc29bff, vest: 0x23222b, helmet: 0x2a2933 },
  { uniform: 0x5a4a2a, accent: 0xffc857, vest: 0x2a2418, helmet: 0x33291a },
  { uniform: 0x2d465e, accent: 0x7fbcff, vest: 0x1b242f, helmet: 0x1e2d3b },
  { uniform: 0x59363c, accent: 0xff8eb1, vest: 0x28191c, helmet: 0x321f22 },
  { uniform: 0x3f5334, accent: 0xb6e86f, vest: 0x1f281a, helmet: 0x283321 },
  { uniform: 0x4a3d5a, accent: 0xd89bff, vest: 0x221c28, helmet: 0x2b2334 },
];

/** Builds a procedural humanoid operator from ten articulated visual parts. */
export function buildOperatorModel(team: number, isZombie = false, accentOverride?: number): OperatorModel {
  const group = new THREE.Group();
  group.name = 'operator';
  const palette = TEAM_PALETTES[((isZombie ? 2 : team) % TEAM_PALETTES.length + TEAM_PALETTES.length) % TEAM_PALETTES.length]!;
  const accent = accentOverride ?? (isZombie ? 0xf2e36b : palette.accent);
  const matUniform = new THREE.MeshStandardMaterial({ color: isZombie ? 0x3c4a37 : palette.uniform, roughness: 0.86, metalness: 0.05 });
  const matVest = new THREE.MeshStandardMaterial({ color: palette.vest, roughness: 0.72, metalness: 0.16 });
  const matSkin = new THREE.MeshStandardMaterial({ color: isZombie ? 0x7d9275 : 0xb98b6e, roughness: 0.86, metalness: 0.0 });
  const matHelmet = new THREE.MeshStandardMaterial({ color: palette.helmet, roughness: 0.55, metalness: 0.35 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x14171a, roughness: 0.65, metalness: 0.35 });
  const matAccent = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accent).multiplyScalar(0.45), emissive: new THREE.Color(accent), emissiveIntensity: isZombie ? 2.6 : 1.5, roughness: 0.4,
  });

  const makePart = (key: string, parentIndex: number, x: number, y: number, z: number, rx: number, rz: number): THREE.Group => {
    const part = new THREE.Group();
    part.name = key;
    part.position.set(x, y, z);
    part.rotation.set(rx, 0, rz);
    group.add(part);
    return part;
  };
  const addBox = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rx = 0, rz = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.x = rx;
    mesh.rotation.z = rz;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  };

  // Index 0: torso (+ pelvis, vest, chest rig, weapon).
  const torso = makePart('torso', -1, 0, 1.15, 0, 0, 0);
  addBox(torso, 0.46, 0.62, 0.25, 0, 0, 0, matUniform);
  addBox(torso, 0.4, 0.24, 0.27, 0, -0.34, 0, matUniform);
  addBox(torso, 0.5, 0.4, 0.33, 0, 0.08, 0, matVest);
  addBox(torso, 0.34, 0.12, 0.05, 0, 0.14, -0.185, matDark);
  addBox(torso, 0.2, 0.035, 0.02, 0.05, -0.02, -0.17, matAccent);
  addBox(torso, 0.42, 0.075, 0.28, 0, -0.24, 0, matDark);
  // Shoulder armor.
  addBox(torso, 0.17, 0.13, 0.24, -0.3, 0.24, 0, matHelmet, 0, -0.25);
  addBox(torso, 0.17, 0.13, 0.24, 0.3, 0.24, 0, matHelmet, 0, 0.25);
  if (!isZombie) {
    // Procedural rifle slung across the chest, pointing forward (-Z).
    const gun = new THREE.Group();
    gun.position.set(0.17, 0.04, -0.19);
    torso.add(gun);
    addBox(gun, 0.065, 0.11, 0.52, 0, 0, -0.24, matDark);
    addBox(gun, 0.028, 0.028, 0.34, 0, 0.018, -0.64, matDark);
    addBox(gun, 0.055, 0.2, 0.055, 0, -0.09, -0.13, matDark, -0.22);
    addBox(gun, 0.06, 0.07, 0.25, 0, 0.0, 0.17, matVest);
    addBox(gun, 0.068, 0.026, 0.12, 0, 0.085, -0.18, matAccent);
  }

  // Index 1: head / helmet.
  const head = makePart('head', 0, 0, 1.65, 0, 0, 0);
  addBox(head, 0.13, 0.09, 0.13, 0, -0.17, 0, matSkin);
  addBox(head, 0.25, 0.26, 0.24, 0, 0, 0, matSkin);
  if (isZombie) {
    addBox(head, 0.3, 0.09, 0.26, 0, 0.11, 0.01, matVest);
    addBox(head, 0.055, 0.045, 0.025, -0.065, 0.03, -0.124, matAccent);
    addBox(head, 0.055, 0.045, 0.025, 0.065, 0.03, -0.124, matAccent);
    addBox(head, 0.11, 0.025, 0.02, 0, -0.065, -0.125, matDark);
  } else {
    addBox(head, 0.3, 0.15, 0.3, 0, 0.085, 0, matHelmet);
    addBox(head, 0.32, 0.045, 0.33, 0, 0.055, -0.015, matHelmet);
    addBox(head, 0.2, 0.065, 0.035, 0, 0.02, -0.125, matAccent);
    addBox(head, 0.07, 0.07, 0.09, -0.15, 0.04, 0, matDark);
    addBox(head, 0.07, 0.07, 0.09, 0.15, 0.04, 0, matDark);
  }

  // Arms (indices 2-5). Posed toward a rifle; zombies reach forward.
  const armPose = isZombie
    ? { ux: 0.31, uy: 1.36, uz: -0.2, urx: -1.12, urz: 0.1, lx: 0.25, ly: 1.3, lz: -0.52, lrx: -1.3, lrz: 0.08 }
    : { ux: 0.3, uy: 1.33, uz: -0.1, urx: -0.62, urz: 0.18, lx: 0.13, ly: 1.17, lz: -0.34, lrx: -1.2, lrz: 0.48 };
  const upperArmL = makePart('upperArmL', 0, -armPose.ux, armPose.uy, armPose.uz, armPose.urx, -armPose.urz);
  addBox(upperArmL, 0.145, 0.34, 0.16, 0, -0.1, 0, matUniform);
  addBox(upperArmL, 0.155, 0.1, 0.18, 0, 0.04, 0, matVest);
  const lowerArmL = makePart('lowerArmL', 2, -armPose.lx, armPose.ly, armPose.lz, armPose.lrx, -armPose.lrz);
  addBox(lowerArmL, 0.13, 0.31, 0.14, 0, -0.08, 0, matUniform);
  addBox(lowerArmL, 0.14, 0.1, 0.16, 0, -0.26, 0, matDark);
  const upperArmR = makePart('upperArmR', 0, armPose.ux, armPose.uy, armPose.uz, armPose.urx, armPose.urz);
  addBox(upperArmR, 0.145, 0.34, 0.16, 0, -0.1, 0, matUniform);
  addBox(upperArmR, 0.155, 0.1, 0.18, 0, 0.04, 0, matVest);
  const lowerArmR = makePart('lowerArmR', 4, armPose.lx, armPose.ly, armPose.lz, armPose.lrx, armPose.lrz);
  addBox(lowerArmR, 0.13, 0.31, 0.14, 0, -0.08, 0, matUniform);
  addBox(lowerArmR, 0.14, 0.1, 0.16, 0, -0.26, 0, matDark);

  // Legs (indices 6-9).
  const upperLegL = makePart('upperLegL', 0, -0.12, 0.56, 0, 0.04, 0);
  addBox(upperLegL, 0.17, 0.42, 0.2, 0, 0, 0, matUniform);
  addBox(upperLegL, 0.15, 0.12, 0.05, 0, -0.12, -0.115, matVest);
  const lowerLegL = makePart('lowerLegL', 6, -0.12, 0.22, 0.02, -0.03, 0);
  addBox(lowerLegL, 0.15, 0.42, 0.17, 0, 0, 0, matUniform);
  addBox(lowerLegL, 0.16, 0.14, 0.29, 0, -0.17, -0.055, matDark);
  addBox(lowerLegL, 0.155, 0.06, 0.18, 0, 0.12, 0, matHelmet);
  const upperLegR = makePart('upperLegR', 0, 0.12, 0.56, 0, 0.04, 0);
  addBox(upperLegR, 0.17, 0.42, 0.2, 0, 0, 0, matUniform);
  addBox(upperLegR, 0.15, 0.12, 0.05, 0, -0.12, -0.115, matVest);
  const lowerLegR = makePart('lowerLegR', 8, 0.12, 0.22, 0.02, -0.03, 0);
  addBox(lowerLegR, 0.15, 0.42, 0.17, 0, 0, 0, matUniform);
  addBox(lowerLegR, 0.16, 0.14, 0.29, 0, -0.17, -0.055, matDark);
  addBox(lowerLegR, 0.155, 0.06, 0.18, 0, 0.12, 0, matHelmet);

  const parts: OperatorPart[] = [
    { key: 'torso', object: torso, half: new THREE.Vector3(0.25, 0.38, 0.17), parentIndex: -1 },
    { key: 'head', object: head, half: new THREE.Vector3(0.15, 0.15, 0.15), parentIndex: 0 },
    { key: 'upperArmL', object: upperArmL, half: new THREE.Vector3(0.08, 0.18, 0.09), parentIndex: 0 },
    { key: 'lowerArmL', object: lowerArmL, half: new THREE.Vector3(0.07, 0.17, 0.08), parentIndex: 2 },
    { key: 'upperArmR', object: upperArmR, half: new THREE.Vector3(0.08, 0.18, 0.09), parentIndex: 0 },
    { key: 'lowerArmR', object: lowerArmR, half: new THREE.Vector3(0.07, 0.17, 0.08), parentIndex: 4 },
    { key: 'upperLegL', object: upperLegL, half: new THREE.Vector3(0.09, 0.22, 0.11), parentIndex: 0 },
    { key: 'lowerLegL', object: lowerLegL, half: new THREE.Vector3(0.08, 0.22, 0.1), parentIndex: 6 },
    { key: 'upperLegR', object: upperLegR, half: new THREE.Vector3(0.09, 0.22, 0.11), parentIndex: 0 },
    { key: 'lowerLegR', object: lowerLegR, half: new THREE.Vector3(0.08, 0.22, 0.1), parentIndex: 8 },
  ];

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0.17, 1.23, -0.82);
  group.add(muzzle);

  return { group, parts, muzzle, accent };
}

interface RagdollSegment {
  object: THREE.Object3D;
  body: RigidBodyLight;
  radius: number;
  baseScale: number;
}

interface RagdollConstraint {
  a: number;
  b: number;
  rest: number;
}

interface ActiveRagdoll {
  segments: RagdollSegment[];
  constraints: RagdollConstraint[];
  age: number;
  maxAge: number;
}

/**
 * Converts a dead operator's ten visual parts into constraint-linked rigid
 * bodies launched along the fatal bullet's momentum vector.
 */
export class RagdollAssembler {
  private readonly ragdolls: ActiveRagdoll[] = [];

  constructor(private readonly scene: THREE.Scene) {}

  get count(): number {
    return this.ragdolls.length;
  }

  spawn(model: OperatorModel, dir: THREE.Vector3, strength: number): void {
    const root = model.group;
    if (root.parent) root.parent.remove(root);
    root.updateWorldMatrix(true, true);
    const segments: RagdollSegment[] = [];
    const centers: THREE.Vector3[] = [];
    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    const impulse = dir.clone().normalize();
    const rootPos = new THREE.Vector3();
    root.getWorldPosition(rootPos);

    for (const part of model.parts) {
      part.object.getWorldPosition(worldPos);
      part.object.getWorldQuaternion(worldQuat);
      const clone = part.object.clone(true);
      clone.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = false;
          mesh.receiveShadow = false;
        }
      });
      clone.position.copy(worldPos);
      clone.quaternion.copy(worldQuat);
      clone.scale.set(1, 1, 1);
      this.scene.add(clone);

      const radius = Math.max(0.13, Math.min(0.24, (part.half.x + part.half.y + part.half.z) / 3 * 1.15));
      const body = new RigidBodyLight(radius, 0.18, 0.38);
      body.pos.copy(worldPos);
      body.quat.copy(worldQuat);
      const radial = worldPos.clone().sub(rootPos);
      radial.y = 0;
      const lateral = new THREE.Vector3((Math.random() - 0.5) * 1.3, 0, (Math.random() - 0.5) * 1.3);
      body.vel.copy(impulse)
        .multiplyScalar(strength * (0.7 + Math.random() * 0.55))
        .addScaledVector(radial, 1.25)
        .add(lateral);
      body.vel.y += 1.15 + Math.random() * 1.5 + Math.min(2.2, strength * 0.12);
      body.angVel.set((Math.random() - 0.5) * 11, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 11);
      segments.push({ object: clone, body, radius, baseScale: 1 });
      centers.push(worldPos.clone());
    }

    const constraints: RagdollConstraint[] = [];
    for (let i = 0; i < model.parts.length; i++) {
      const parent = model.parts[i]!.parentIndex;
      if (parent >= 0 && parent < centers.length) {
        constraints.push({ a: parent, b: i, rest: centers[parent]!.distanceTo(centers[i]!) });
      }
    }
    this.ragdolls.push({ segments, constraints, age: 0, maxAge: 6.0 });
  }

  update(dt: number, world: CollisionWorld): void {
    for (let r = this.ragdolls.length - 1; r >= 0; r--) {
      const rag = this.ragdolls[r]!;
      rag.age += dt;
      for (const seg of rag.segments) {
        seg.body.step(dt, world);
        // Clamp velocities for stability.
        if (seg.body.vel.lengthSq() > 900) seg.body.vel.setLength(30);
      }
      // Iterative positional constraint solving (articulated joints stay connected).
      for (let iter = 0; iter < 2; iter++) {
        for (const c of rag.constraints) {
          const a = rag.segments[c.a]!.body.pos;
          const b = rag.segments[c.b]!.body.pos;
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < 1e-4) continue;
          const diff = (dist - c.rest) / dist;
          if (diff > 0.05) {
            const k = 0.42;
            if (c.a === 0) {
              b.x -= dx * diff * k;
              b.y -= dy * diff * k;
              b.z -= dz * diff * k;
            } else {
              a.x += dx * diff * k * 0.45; a.y += dy * diff * k * 0.45; a.z += dz * diff * k * 0.45;
              b.x -= dx * diff * k * 0.55; b.y -= dy * diff * k * 0.55; b.z -= dz * diff * k * 0.55;
            }
          }
        }
      }
      const fade = rag.age > rag.maxAge - 0.8 ? Math.max(0, (rag.maxAge - rag.age) / 0.8) : 1;
      for (const seg of rag.segments) {
        seg.object.position.copy(seg.body.pos);
        seg.object.quaternion.copy(seg.body.quat);
        seg.object.scale.setScalar(Math.max(0.01, fade));
      }
      if (rag.age >= rag.maxAge) {
        for (const seg of rag.segments) this.scene.remove(seg.object);
        this.ragdolls.splice(r, 1);
      }
    }
  }

  clear(): void {
    for (const rag of this.ragdolls) {
      for (const seg of rag.segments) this.scene.remove(seg.object);
    }
    this.ragdolls.length = 0;
  }
}
