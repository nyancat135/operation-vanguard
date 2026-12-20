import * as THREE from 'three';
import { MATERIAL_PROFILES, raySlab, type CollisionWorld, type RaycastHit, type WorldMaterial } from '../physics/CollisionWorld';
import type { HitZone } from '../core/GameTypes';

export interface ShotDamage {
  head: number;
  chest: number;
  limb: number;
}

export interface ShotSpec {
  sourceId: string;
  sourceTeam: number;
  weaponId: string;
  weaponName: string;
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  muzzlePosition: THREE.Vector3;
  damage: ShotDamage;
  range: number;
  muzzleVelocity: number;
  penetrationBonus: number;
  upgraded: boolean;
  isBot: boolean;
  loudnessMult: number;
}

export interface DamageApplyResult {
  killed: boolean;
  armorHit?: boolean;
}

export interface BallisticTarget {
  id: string;
  team: number;
  alive: boolean;
  isPlayer: boolean;
  isZombie: boolean;
  position: THREE.Vector3;
  height: number;
  radius: number;
  takeDamage(
    amount: number,
    zone: HitZone,
    sourceId: string,
    sourceTeam: number,
    dir: THREE.Vector3,
    point: THREE.Vector3,
    spec: ShotSpec,
  ): DamageApplyResult;
}

export interface TargetHitEvent {
  target: BallisticTarget;
  zone: HitZone;
  damage: number;
  killed: boolean;
  armorHit: boolean;
  point: THREE.Vector3;
  dir: THREE.Vector3;
  spec: ShotSpec;
}

export interface WorldHitEvent {
  hit: RaycastHit;
  dir: THREE.Vector3;
  spec: ShotSpec;
}

export interface PenetrationEvent {
  material: WorldMaterial;
  entry: THREE.Vector3;
  exit: THREE.Vector3;
  retention: number;
  spec: ShotSpec;
}

export interface RicochetEvent {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  dir: THREE.Vector3;
  spec: ShotSpec;
}

export interface TracerEvent {
  from: THREE.Vector3;
  to: THREE.Vector3;
  spec: ShotSpec;
  pellet: number;
}

export interface BallisticCallbacks {
  onTargetHit?: (event: TargetHitEvent) => void;
  onWorldHit?: (event: WorldHitEvent) => void;
  onPenetration?: (event: PenetrationEvent) => void;
  onRicochet?: (event: RicochetEvent) => void;
  onTracer?: (event: TracerEvent) => void;
}

export const HITSCAN_RANGE = 30;
const MAX_PENETRATIONS = 3;
const MAX_RANGE = 260;

interface Projectile {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  spec: ShotSpec;
  damage: ShotDamage;
  retention: number;
  pellet: number;
  penetrationsLeft: number;
  tracerStart: THREE.Vector3;
  trailDistance: number;
}

interface TargetIntersection {
  t: number;
  zone: HitZone;
  point: THREE.Vector3;
}

/** Ray vs finite vertical cylinder (XZ quadratic). Returns entry t or null. */
export function rayCylinderY(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  cx: number, cz: number,
  yMin: number, yMax: number,
  radius: number,
  maxT = Infinity,
): number | null {
  const a = dx * dx + dz * dz;
  if (a < 1e-10) return null;
  const fx = ox - cx;
  const fz = oz - cz;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const inv = 1 / (2 * a);
  let t = (-b - sq) * inv;
  if (t < 0) t = (-b + sq) * inv;
  if (t < 0 || t > maxT) return null;
  const y = oy + dy * t;
  if (y < yMin || y > yMax) return null;
  return t;
}

/** Ray vs sphere. Returns entry t or null. */
export function raySphere(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  cx: number, cy: number, cz: number,
  radius: number,
  maxT = Infinity,
): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const fz = oz - cz;
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const c = fx * fx + fy * fy + fz * fz - radius * radius;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  let t = (-b - sq) * 0.5;
  if (t < 0) t = (-b + sq) * 0.5;
  if (t < 0 || t > maxT) return null;
  return t;
}

/** Test a ray against a combatant's head sphere and torso/limb cylinder. */
export function intersectTarget(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  target: BallisticTarget,
  maxT: number,
): TargetIntersection | null {
  const feet = target.position;
  const height = target.height;
  const radius = target.radius;
  const headCenterY = feet.y + height - Math.min(0.17, height * 0.18);
  const headRadius = 0.205;
  const tHead = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, feet.x, headCenterY, feet.z, headRadius, maxT);
  const bodyBottom = feet.y + 0.04;
  const bodyTop = feet.y + height - 0.3;
  const tBody = bodyTop > bodyBottom
    ? rayCylinderY(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, feet.x, feet.z, bodyBottom, bodyTop, radius, maxT)
    : null;

  let bestT = Infinity;
  let zone: HitZone = 'torso';
  if (tHead !== null && tHead < bestT) {
    bestT = tHead;
    zone = 'head';
  }
  if (tBody !== null && tBody < bestT) {
    bestT = tBody;
    const hitY = origin.y + dir.y * tBody - feet.y;
    zone = hitY < height * 0.42 ? 'limb' : 'torso';
  }
  if (!Number.isFinite(bestT)) return null;
  return {
    t: bestT,
    zone,
    point: new THREE.Vector3(origin.x + dir.x * bestT, origin.y + dir.y * bestT, origin.z + dir.z * bestT),
  };
}

/**
 * Hybrid ballistics:
 *  - 0–30m: zero-latency hitscan raycast with material wall penetration.
 *  - >30m: hand-off to sub-stepped physical projectiles with drag and 9.81 m/s² drop.
 */
export class BallisticsEngine {
  private readonly projectiles: Projectile[] = [];
  private projectileCursor = 0;
  readonly activeProjectileCount = { value: 0 };

  constructor() {
    for (let i = 0; i < 48; i++) {
      this.projectiles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        spec: null as unknown as ShotSpec,
        damage: { head: 0, chest: 0, limb: 0 },
        retention: 1,
        pellet: 0,
        penetrationsLeft: MAX_PENETRATIONS,
        tracerStart: new THREE.Vector3(),
        trailDistance: 0,
      });
    }
  }

  clearProjectiles(): void {
    for (const p of this.projectiles) p.active = false;
  }

  private allocateProjectile(): Projectile {
    for (let i = 0; i < this.projectiles.length; i++) {
      const idx = (this.projectileCursor + i) % this.projectiles.length;
      if (!this.projectiles[idx]!.active) {
        this.projectileCursor = (idx + 1) % this.projectiles.length;
        return this.projectiles[idx]!;
      }
    }
    const p = this.projectiles[this.projectileCursor]!;
    this.projectileCursor = (this.projectileCursor + 1) % this.projectiles.length;
    return p;
  }

  /** Cast one pellet. Weapon spread must already be applied to `direction`. */
  firePellet(
    spec: ShotSpec,
    direction: THREE.Vector3,
    world: CollisionWorld,
    targets: BallisticTarget[],
    callbacks: BallisticCallbacks,
    pellet = 0,
  ): void {
    let origin = spec.origin.clone();
    const dir = direction.clone().normalize();
    let remaining = HITSCAN_RANGE;
    let retention = 1;
    let penetrations = 0;
    let travelled = 0;
    const tracerFrom = spec.muzzlePosition.clone();
    let tracerTo = origin.clone().addScaledVector(dir, HITSCAN_RANGE);

    while (remaining > 0.01) {
      const worldHit = world.raycast(origin, dir, remaining);
      let bestTarget: BallisticTarget | null = null;
      let bestHit: TargetIntersection | null = null;
      let bestT = worldHit ? worldHit.distance : remaining;
      for (const target of targets) {
        if (!target.alive || target.team === spec.sourceTeam || target.id === spec.sourceId) continue;
        const hit = intersectTarget(origin, dir, target, bestT);
        if (hit && hit.t < bestT) {
          bestT = hit.t;
          bestTarget = target;
          bestHit = hit;
        }
      }

      if (bestTarget && bestHit) {
        const dmgBase = bestHit.zone === 'head' ? spec.damage.head : bestHit.zone === 'torso' ? spec.damage.chest : spec.damage.limb;
        const falloff = this.falloff(spec.range, travelled + bestHit.t);
        const finalDamage = Math.max(1, Math.round(dmgBase * retention * falloff));
        const result = bestTarget.takeDamage(
          finalDamage, bestHit.zone, spec.sourceId, spec.sourceTeam, dir, bestHit.point, spec,
        );
        callbacks.onTargetHit?.({
          target: bestTarget,
          zone: bestHit.zone,
          damage: finalDamage,
          killed: result.killed,
          armorHit: Boolean(result.armorHit),
          point: bestHit.point,
          dir,
          spec,
        });
        tracerTo = bestHit.point;
        callbacks.onTracer?.({ from: tracerFrom, to: tracerTo, spec, pellet });
        return;
      }

      if (worldHit) {
        travelled += worldHit.distance;
        callbacks.onWorldHit?.({ hit: worldHit, dir, spec });
        tracerTo = worldHit.point.clone();
        const ent = worldHit.collider;
        if (ent && ent.ramp) {
          // Ramps use an approximate bounding slab; treat as solid.
          callbacks.onTracer?.({ from: tracerFrom, to: tracerTo, spec, pellet });
          return;
        }
        const profile = MATERIAL_PROFILES[worldHit.material];
        const baseRetention = worldHit.colliderId < 0 ? 0 : Math.min(1, (ent?.penetrable ?? profile.retention) + spec.penetrationBonus);
        if (baseRetention > 0.01 && penetrations < MAX_PENETRATIONS && ent) {
          // Compute exit from the collider slab.
          const slab = raySlab(
            origin.x, origin.y, origin.z, dir.x, dir.y, dir.z,
            ent.minX, ent.minY, ent.minZ, ent.maxX, ent.maxY, ent.maxZ,
          );
          if (slab && slab.tMax > slab.tMin) {
            const thickness = Math.min(1.2, Math.max(0, slab.tMax - slab.tMin));
            const retentionAfter = Math.min(0.95, baseRetention * Math.max(0.45, 1 - thickness * 0.12));
            const exitPoint = origin.clone().addScaledVector(dir, slab.tMax + 0.03);
            callbacks.onPenetration?.({
              material: worldHit.material,
              entry: worldHit.point.clone(),
              exit: exitPoint.clone(),
              retention: retentionAfter,
              spec,
            });
            retention *= retentionAfter;
            penetrations++;
            origin = exitPoint;
            remaining -= slab.tMax + 0.03;
            travelled += slab.tMax + 0.03 - worldHit.distance;
            tracerTo = exitPoint.clone();
            continue;
          }
        }
        // Impenetrable or out of penetration budget: ricochet spark.
        callbacks.onRicochet?.({
          point: worldHit.point.clone(),
          normal: worldHit.normal.clone(),
          dir,
          spec,
        });
        callbacks.onTracer?.({ from: tracerFrom, to: tracerTo, spec, pellet });
        return;
      }

      // No hit within this segment.
      travelled += remaining;
      tracerTo = origin.clone().addScaledVector(dir, remaining);
      origin = tracerTo.clone();
      remaining = 0;
    }

    callbacks.onTracer?.({ from: tracerFrom, to: tracerTo, spec, pellet });
    // Hand-off beyond hitscan range to a physical projectile.
    this.spawnProjectile(spec, dir, retention, pellet, tracerFrom);
  }

  private falloff(range: number, distance: number): number {
    if (distance <= range) return 1;
    const t = Math.min(1, (distance - range) / Math.max(8, range * 0.85));
    return 1 - 0.4 * t;
  }

  private spawnProjectile(
    spec: ShotSpec,
    dir: THREE.Vector3,
    retention: number,
    pellet: number,
    tracerStart: THREE.Vector3,
    originOverride?: THREE.Vector3,
    penetrationsLeft = MAX_PENETRATIONS,
  ): void {
    const p = this.allocateProjectile();
    p.active = true;
    p.pos.copy(originOverride ?? spec.origin).addScaledVector(dir, HITSCAN_RANGE);
    p.vel.copy(dir).multiplyScalar(spec.muzzleVelocity);
    p.age = 0;
    p.spec = spec;
    p.damage = { ...spec.damage };
    p.retention = retention;
    p.pellet = pellet;
    p.penetrationsLeft = penetrationsLeft;
    p.tracerStart.copy(tracerStart);
    p.trailDistance = 0;
  }

  /** Step all physical projectiles. Must be called every fixed tick. */
  update(dt: number, world: CollisionWorld, targets: BallisticTarget[], callbacks: BallisticCallbacks): void {
    let count = 0;
    const segDir = new THREE.Vector3();
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age > 2.2) {
        callbacks.onTracer?.({ from: p.tracerStart, to: p.pos.clone(), spec: p.spec, pellet: p.pellet });
        p.active = false;
        continue;
      }
      count++;
      const speed = p.vel.length();
      const subSteps = Math.max(1, Math.min(6, Math.ceil((speed * dt) / 3.2)));
      const h = dt / subSteps;
      for (let s = 0; s < subSteps && p.active; s++) {
        // Gravity + mild linear air drag.
        p.vel.y -= 9.81 * h;
        p.vel.multiplyScalar(Math.exp(-0.045 * h));
        const step = p.vel.clone().multiplyScalar(h);
        const dist = step.length();
        if (dist < 1e-5) continue;
        segDir.copy(step).divideScalar(dist);
        const worldHit = world.raycast(p.pos, segDir, dist);
        let bestTarget: BallisticTarget | null = null;
        let bestHit: TargetIntersection | null = null;
        let bestT = worldHit ? worldHit.distance : dist;
        for (const target of targets) {
          if (!target.alive || target.team === p.spec.sourceTeam || target.id === p.spec.sourceId) continue;
          const hit = intersectTarget(p.pos, segDir, target, bestT);
          if (hit && hit.t < bestT) {
            bestT = hit.t;
            bestTarget = target;
            bestHit = hit;
          }
        }
        if (bestTarget && bestHit) {
          const dmgBase = bestHit.zone === 'head' ? p.spec.damage.head : bestHit.zone === 'torso' ? p.spec.damage.chest : p.spec.damage.limb;
          const tm = p.trailDistance + bestHit.t;
          const finalDamage = Math.max(1, Math.round(dmgBase * p.retention * this.falloff(p.spec.range, tm)));
          const result = bestTarget.takeDamage(
            finalDamage, bestHit.zone, p.spec.sourceId, p.spec.sourceTeam, segDir, bestHit.point, p.spec,
          );
          callbacks.onTargetHit?.({
            target: bestTarget, zone: bestHit.zone, damage: finalDamage, killed: result.killed,
            armorHit: Boolean(result.armorHit), point: bestHit.point, dir: segDir.clone(), spec: p.spec,
          });
          callbacks.onTracer?.({ from: p.tracerStart, to: bestHit.point.clone(), spec: p.spec, pellet: p.pellet });
          p.active = false;
          break;
        }
        if (worldHit) {
          callbacks.onWorldHit?.({ hit: worldHit, dir: segDir.clone(), spec: p.spec });
          const ent = worldHit.collider;
          const profile = MATERIAL_PROFILES[worldHit.material];
          const baseRetention = worldHit.colliderId < 0 ? 0 : Math.min(1, (ent?.penetrable ?? profile.retention) + p.spec.penetrationBonus);
          const exitPoint = worldHit.point.clone().addScaledVector(segDir, 0.05);
          callbacks.onTracer?.({ from: p.tracerStart, to: worldHit.point.clone(), spec: p.spec, pellet: p.pellet });
          if (ent && baseRetention > 0.01 && p.penetrationsLeft > 0) {
            callbacks.onPenetration?.({
              material: worldHit.material, entry: worldHit.point.clone(), exit: exitPoint.clone(),
              retention: baseRetention, spec: p.spec,
            });
            p.penetrationsLeft--;
            p.retention *= baseRetention;
            p.pos.copy(exitPoint);
            p.vel.multiplyScalar(0.82);
          } else {
            callbacks.onRicochet?.({ point: worldHit.point.clone(), normal: worldHit.normal.clone(), dir: segDir.clone(), spec: p.spec });
            p.active = false;
          }
          break;
        }
        p.pos.add(step);
        p.trailDistance += dist;
      }
    }
    this.activeProjectileCount.value = count;
  }
}

export function makeShotSpec(partial: Partial<ShotSpec> & Pick<ShotSpec, 'sourceId' | 'sourceTeam' | 'weaponId' | 'weaponName' | 'origin' | 'direction' | 'muzzlePosition' | 'damage'>): ShotSpec {
  return {
    range: 60,
    muzzleVelocity: 900,
    penetrationBonus: 0,
    upgraded: false,
    isBot: false,
    loudnessMult: 1,
    ...partial,
  };
}

/** AABB entry helper re-exported for tests of wall penetration. */
export function rayBoxEntry(
  origin: THREE.Vector3, dir: THREE.Vector3,
  min: THREE.Vector3, max: THREE.Vector3,
): number | null {
  const r = raySlab(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, min.x, min.y, min.z, max.x, max.y, max.z);
  if (!r) return null;
  return Math.max(0, r.tMin);
}
