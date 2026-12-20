import * as THREE from 'three';
import type { CollisionWorld } from '../physics/CollisionWorld';

export interface PerceptionTarget {
  id: string;
  team: number;
  position: THREE.Vector3;
  eye: THREE.Vector3;
  height: number;
  alive: boolean;
  isPlayer: boolean;
  isZombie: boolean;
  crouching: boolean;
}

export interface NoiseEvent {
  pos: THREE.Vector3;
  radius: number;
  team: number;
  time: number;
  kind: 'gunfire' | 'footstep' | 'explosion';
}

export interface PerceptionWorld {
  collision: CollisionWorld;
  isSmokeBlocked: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
  getNoises: () => readonly NoiseEvent[];
}

const HALF_FOV_RAD = (115 * 0.5 * Math.PI) / 180;
const COS_HALF_FOV = Math.cos(HALF_FOV_RAD);
const VISION_RANGE = 50;

const scratchEye = new THREE.Vector3();
const scratchDir = new THREE.Vector3();
const scratchChest = new THREE.Vector3();

/**
 * Bot senses: 115° forward vision cone (50m), close-range peripheral awareness,
 * acoustic hearing for unsuppressed gunfire / sprinting footsteps, smoke and
 * geometry line-of-sight occlusion, and flashbang blinding.
 */
export class PerceptionModule {
  target: PerceptionTarget | null = null;
  visible = false;
  lastKnownPos = new THREE.Vector3();
  lastKnownAt = -999;
  blindUntil = 0;

  blind(now: number, seconds: number): void {
    this.blindUntil = Math.max(this.blindUntil, now + seconds);
    this.target = null;
    this.visible = false;
  }

  isBlinded(now: number): boolean {
    return now < this.blindUntil;
  }

  clearLastKnown(): void {
    this.lastKnownAt = -999;
    this.target = null;
    this.visible = false;
  }

  update(
    now: number,
    pos: THREE.Vector3,
    height: number,
    yaw: number,
    team: number,
    isZombie: boolean,
    targets: readonly PerceptionTarget[],
    pworld: PerceptionWorld,
  ): void {
    const blinded = now < this.blindUntil;
    scratchEye.set(pos.x, pos.y + height - 0.14, pos.z);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);

    let best: PerceptionTarget | null = null;
    let bestDist = Infinity;
    if (!blinded) {
      for (const target of targets) {
        if (!target.alive || target.team === team) continue;
        const dx = target.position.x - pos.x;
        const dz = target.position.z - pos.z;
        const distXZ = Math.hypot(dx, dz);
        if (distXZ > VISION_RANGE) continue;
        if (!isZombie && distXZ > 4.4) {
          const inv = 1 / Math.max(0.001, distXZ);
          const dot = (dx * inv) * fx + (dz * inv) * fz;
          if (dot < COS_HALF_FOV) continue;
        }
        // Chest-height aim point.
        scratchChest.set(target.position.x, target.position.y + target.height * 0.62, target.position.z);
        scratchDir.copy(scratchChest).sub(scratchEye);
        const dist = scratchDir.length();
        if (dist < 0.2) continue;
        scratchDir.divideScalar(dist);
        if (pworld.isSmokeBlocked(scratchEye, scratchChest)) continue;
        const hit = pworld.collision.raycast(scratchEye, scratchDir, Math.max(0.01, dist - 0.3));
        if (hit) continue;
        if (dist < bestDist) {
          bestDist = dist;
          best = target;
        }
      }
    }

    if (best) {
      this.target = best;
      this.visible = true;
      this.lastKnownPos.set(best.position.x, best.position.y, best.position.z);
      this.lastKnownAt = now;
    } else {
      this.target = null;
      this.visible = false;
    }

    // Acoustic sensors: unsuppressed gunfire, sprint footsteps, explosions.
    const noises = pworld.getNoises();
    for (let i = 0; i < noises.length; i++) {
      const n = noises[i]!;
      if (n.team === team) continue;
      const age = now - n.time;
      if (age < 0 || age > 0.3) continue;
      const dist = Math.hypot(n.pos.x - pos.x, n.pos.z - pos.z);
      if (dist > n.radius) continue;
      if (n.kind === 'footstep' && isZombie) continue;
      // Loud noises are always localized; quiet ones only if not already seeing something.
      if (!best || dist < bestDist) {
        if (n.time >= this.lastKnownAt - 0.05) {
          this.lastKnownPos.set(n.pos.x, n.pos.y, n.pos.z);
          this.lastKnownAt = Math.max(this.lastKnownAt, n.time);
        }
      }
    }
  }
}
