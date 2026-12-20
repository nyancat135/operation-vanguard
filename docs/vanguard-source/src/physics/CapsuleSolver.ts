import * as THREE from 'three';
import type { CollisionWorld, WorldMaterial } from './CollisionWorld';

export interface CapsuleMoveResult {
  grounded: boolean;
  hitWall: boolean;
  hitCeiling: boolean;
  steppedUp: boolean;
  floorMaterial: WorldMaterial;
  floorColliderId: number;
}

const moveResult: CapsuleMoveResult = {
  grounded: false,
  hitWall: false,
  hitCeiling: false,
  steppedUp: false,
  floorMaterial: 'concrete',
  floorColliderId: -1,
};

const probe = new THREE.Vector3();

/**
 * Swept vertical capsule vs. static AABB world. Sub-steps prevent tunnelling at
 * slide/dive speeds. Returns a shared result object (do not retain references).
 * Mutates `pos` in place; the caller owns velocity integration.
 */
export function moveCapsule(
  world: CollisionWorld,
  pos: THREE.Vector3,
  dx: number,
  dy: number,
  dz: number,
  radius: number,
  height: number,
  wasGrounded: boolean,
  stepHeight: number,
): CapsuleMoveResult {
  moveResult.grounded = wasGrounded;
  moveResult.hitWall = false;
  moveResult.hitCeiling = false;
  moveResult.steppedUp = false;

  const horizontal = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(horizontal / 0.105));
  const sx = dx / steps;
  const sz = dz / steps;

  for (let s = 0; s < steps; s++) {
    // X axis.
    if (Math.abs(sx) > 1e-7) {
      if (world.isCapsuleFree(pos.x + sx, pos.y, pos.z, radius, height)) {
        pos.x += sx;
      } else {
        let handled = false;
        if (wasGrounded && stepHeight > 0) {
          if (
            world.isCapsuleFree(pos.x + sx, pos.y + stepHeight, pos.z, radius, height) &&
            world.isCapsuleFree(pos.x, pos.y + stepHeight, pos.z, radius, height)
          ) {
            pos.x += sx;
            pos.y += stepHeight;
            moveResult.steppedUp = true;
            handled = true;
          }
        }
        if (!handled) moveResult.hitWall = true;
      }
    }
    // Z axis.
    if (Math.abs(sz) > 1e-7) {
      if (world.isCapsuleFree(pos.x, pos.y, pos.z + sz, radius, height)) {
        pos.z += sz;
      } else {
        let handled = false;
        if (wasGrounded && stepHeight > 0) {
          if (
            world.isCapsuleFree(pos.x, pos.y + stepHeight, pos.z + sz, radius, height) &&
            world.isCapsuleFree(pos.x, pos.y + stepHeight, pos.z, radius, height)
          ) {
            pos.z += sz;
            pos.y += stepHeight;
            moveResult.steppedUp = true;
            handled = true;
          }
        }
        if (!handled) moveResult.hitWall = true;
      }
    }
  }

  // Vertical motion.
  if (Math.abs(dy) > 1e-7) {
    const vSteps = Math.max(1, Math.ceil(Math.abs(dy) / 0.1));
    const sdy = dy / vSteps;
    for (let s = 0; s < vSteps; s++) {
      probe.set(pos.x, pos.y + sdy, pos.z);
      if (world.isCapsuleFree(probe.x, probe.y, probe.z, radius, height)) {
        pos.y += sdy;
      } else if (sdy > 0) {
        moveResult.hitCeiling = true;
        break;
      } else {
        break;
      }
    }
  }

  // Floor resolution. While grounded allow snapping up stairs/ramps by stepHeight.
  const allowUp = wasGrounded ? stepHeight : 0.06;
  const surface = world.surfaceBelow(pos.x, pos.z, pos.y, radius, allowUp);
  if (dy <= 0) {
    if (pos.y <= surface.y + 0.001) {
      pos.y = surface.y;
      moveResult.grounded = true;
    } else if (wasGrounded && pos.y - surface.y <= stepHeight + 0.02) {
      // Keep contact when walking down small steps or off ramps.
      pos.y = surface.y;
      moveResult.grounded = true;
    } else {
      moveResult.grounded = false;
    }
  } else {
    moveResult.grounded = false;
  }

  moveResult.floorMaterial = surface.material;
  moveResult.floorColliderId = surface.colliderId;
  return moveResult;
}

export interface CapsuleSweepResult {
  x: number;
  y: number;
  z: number;
  grounded: boolean;
  hitWall: boolean;
}

const sweepPos = new THREE.Vector3();

/** Stateless helper for tests and tools. */
export function sweepCapsule(
  world: CollisionWorld,
  start: THREE.Vector3,
  dx: number,
  dy: number,
  dz: number,
  radius: number,
  height: number,
  grounded: boolean,
  stepHeight: number,
): CapsuleSweepResult {
  sweepPos.copy(start);
  const r = moveCapsule(world, sweepPos, dx, dy, dz, radius, height, grounded, stepHeight);
  return { x: sweepPos.x, y: sweepPos.y, z: sweepPos.z, grounded: r.grounded, hitWall: r.hitWall };
}
