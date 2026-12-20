import * as THREE from 'three';
import type { CollisionWorld } from '../physics/CollisionWorld';
import type { NavGrid } from './NavGridGenerator';

export interface CoverSpot {
  pos: THREE.Vector3;
  type: 'stand' | 'crouch';
  score: number;
}

const dirScratch = new THREE.Vector3();

/**
 * Raycast-verified cover search. Scans nearby nav cells, checks whether the
 * threat's line of sight is blocked from standing and crouching eye heights,
 * and scores by protection type, distance from the bot, and distance to threat.
 */
export class CoverEvaluator {
  static findCover(
    botPos: THREE.Vector3,
    threatChest: THREE.Vector3,
    nav: NavGrid,
    world: CollisionWorld,
    searchRadius = 8.5,
  ): CoverSpot | null {
    const c0 = Math.floor((botPos.x - nav.minX) / nav.cell);
    const r0 = Math.floor((botPos.z - nav.minZ) / nav.cell);
    const rings = Math.ceil(searchRadius / nav.cell);
    let best: CoverSpot | null = null;
    const cand = new THREE.Vector3();
    let tested = 0;

    for (let dr = -rings; dr <= rings; dr++) {
      for (let dc = -rings; dc <= rings; dc++) {
        const c = c0 + dc;
        const r = r0 + dr;
        if (!nav.inBounds(c, r)) continue;
        const idx = r * nav.cols + c;
        if (nav.walkable[idx] !== 1) continue;
        const wx = nav.minX + (c + 0.5) * nav.cell;
        const wz = nav.minZ + (r + 0.5) * nav.cell;
        const h = nav.height[idx]!;
        const dBot = Math.hypot(wx - botPos.x, wz - botPos.z);
        if (dBot > searchRadius || dBot < 0.4) continue;
        const dThreat = Math.hypot(wx - threatChest.x, wz - threatChest.z);
        if (dThreat < 4.2) continue;
        // Only test cells close to the bot's current elevation (skip unrelated layers).
        if (Math.abs(h - nav.heightAt(botPos.x, botPos.z)) > 0.9) continue;
        if (++tested > 190) break;
        cand.set(wx, h, wz);

        // Threat point is at chest height; stand/crouch eye rays are blocked by cover.
        const standEyeY = h + 1.56;
        const crouchEyeY = h + 0.76;
        const standBlocked = this.isBlocked(world, wx, standEyeY, wz, threatChest);
        const crouchBlocked = standBlocked ? true : this.isBlocked(world, wx, crouchEyeY, wz, threatChest);
        if (!standBlocked && !crouchBlocked) continue;
        const type: 'stand' | 'crouch' = standBlocked ? 'stand' : 'crouch';
        // Prefer standing cover that hides the full body, close to a 3m reposition,
        // and not right on top of the threat.
        let score = type === 'stand' ? 2.2 : 1.35;
        score -= Math.abs(dBot - 3.0) * 0.32;
        score += Math.min(2.0, dThreat * 0.045);
        // Bonus for a nearby cell that keeps distance from the threat.
        if (dThreat > 10) score += 0.4;
        // Slight preference to stay near current position if already good.
        if (!best || score > best.score) {
          best = { pos: new THREE.Vector3(wx, h, wz), type, score };
        }
      }
    }
    void dirScratch;
    return best;
  }

  private static isBlocked(world: CollisionWorld, x: number, eyeY: number, z: number, target: THREE.Vector3): boolean {
    dirScratch.set(target.x - x, target.y - eyeY, target.z - z);
    const dist = dirScratch.length();
    if (dist < 0.05) return false;
    dirScratch.divideScalar(dist);
    const origin = new THREE.Vector3(x, eyeY, z);
    const hit = world.raycast(origin, dirScratch, dist - 0.25);
    return hit !== null;
  }
}
