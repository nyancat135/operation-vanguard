import * as THREE from 'three';
import { SpatialHashGrid } from '../core/SpatialHashGrid';
import type { SurfaceKind } from '../core/GameTypes';

export type WorldMaterial = Exclude<SurfaceKind, 'flesh'>;

export interface MaterialPenetrationProfile {
  material: WorldMaterial;
  retention: number;
  label: string;
}

export const MATERIAL_PROFILES: Record<WorldMaterial, MaterialPenetrationProfile> = {
  glass: { material: 'glass', retention: 0.95, label: 'Tempered Glass' },
  wood: { material: 'wood', retention: 0.72, label: 'Plywood' },
  metal: { material: 'metal', retention: 0.55, label: 'Sheet Metal' },
  concrete: { material: 'concrete', retention: 0, label: 'Concrete' },
};

export interface RampSpec {
  axis: 'x' | 'z';
  yMin: number;
  yMax: number;
}

export interface Collider {
  id: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  material: WorldMaterial;
  name: string;
  enabled: boolean;
  penetrable: number;
  walkableTop: boolean;
  ramp?: RampSpec;
  propId?: string;
  tag?: string;
}

export interface AddBoxOptions {
  x: number;
  z: number;
  y?: number;
  w: number;
  h: number;
  d: number;
  material?: WorldMaterial;
  name?: string;
  walkableTop?: boolean;
  penetrable?: number;
  propId?: string;
  tag?: string;
  enabled?: boolean;
}

export interface AddRampOptions {
  x: number;
  z: number;
  w: number;
  d: number;
  axis: 'x' | 'z';
  yMin: number;
  yMax: number;
  material?: WorldMaterial;
  name?: string;
  propId?: string;
  tag?: string;
}

export interface RaycastHit {
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  colliderId: number;
  material: WorldMaterial;
  collider: Collider | null;
  propId?: string;
}

export interface SurfaceInfo {
  y: number;
  material: WorldMaterial;
  colliderId: number;
}

interface SlabResult {
  tMin: number;
  tMax: number;
  axis: number;
  sign: number;
}

/** Ray vs AABB slab test. Returns entry/exit distances and entry normal axis. */
export function raySlab(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  minX: number, minY: number, minZ: number,
  maxX: number, maxY: number, maxZ: number,
): SlabResult | null {
  let tMin = -Infinity;
  let tMax = Infinity;
  let axis = 0;
  let sign = 1;
  const origins = [ox, oy, oz];
  const dirs = [dx, dy, dz];
  const mins = [minX, minY, minZ];
  const maxs = [maxX, maxY, maxZ];
  for (let i = 0; i < 3; i++) {
    const o = origins[i]!;
    const d = dirs[i]!;
    if (Math.abs(d) < 1e-9) {
      if (o < mins[i]! || o > maxs[i]!) return null;
      continue;
    }
    const inv = 1 / d;
    let t1 = (mins[i]! - o) * inv;
    let t2 = (maxs[i]! - o) * inv;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      axis = i;
      sign = s;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }
  if (tMax < 0) return null;
  return { tMin, tMax, axis, sign };
}

/**
 * Registry of static and dynamic colliders (AABBs + walkable ramps) with a
 * uniform XZ broadphase grid for raycasts, capsule sweeps and sphere bounces.
 */
export class CollisionWorld {
  readonly bounds = { minX: -46, maxX: 46, minZ: -33, maxZ: 33 };
  readonly colliders: Collider[] = [];
  readonly floorMaterial: WorldMaterial = 'concrete';
  private grid: SpatialHashGrid;
  private gridDirty = false;
  private readonly queryScratch: number[] = [];
  private readonly queryStamp: Int32Array = new Int32Array(2048);
  private readonly rayStamp: Int32Array = new Int32Array(2048);
  private stampCounter = 0;
  private rayCounter = 0;

  constructor() {
    this.grid = new SpatialHashGrid(-48, -35, 48, 35, 4);
  }

  private nextStamp(): number {
    this.stampCounter++;
    if (this.stampCounter > 1_000_000_000) {
      this.queryStamp.fill(0);
      this.stampCounter = 1;
    }
    return this.stampCounter;
  }

  addBox(opts: AddBoxOptions): Collider {
    const y = opts.y ?? 0;
    const material = opts.material ?? 'concrete';
    const halfW = opts.w / 2;
    const halfD = opts.d / 2;
    const collider: Collider = {
      id: this.colliders.length,
      minX: opts.x - halfW,
      maxX: opts.x + halfW,
      minY: y,
      maxY: y + opts.h,
      minZ: opts.z - halfD,
      maxZ: opts.z + halfD,
      material,
      name: opts.name ?? 'box',
      enabled: opts.enabled ?? true,
      penetrable: opts.penetrable ?? MATERIAL_PROFILES[material].retention,
      walkableTop: opts.walkableTop ?? false,
      propId: opts.propId,
      tag: opts.tag,
    };
    this.colliders.push(collider);
    this.gridDirty = true;
    return collider;
  }

  addRamp(opts: AddRampOptions): Collider {
    const material = opts.material ?? 'metal';
    const yLow = Math.min(opts.yMin, opts.yMax);
    const yHigh = Math.max(opts.yMin, opts.yMax);
    const collider: Collider = {
      id: this.colliders.length,
      minX: opts.x - opts.w / 2,
      maxX: opts.x + opts.w / 2,
      minZ: opts.z - opts.d / 2,
      maxZ: opts.z + opts.d / 2,
      minY: yLow - 0.18,
      maxY: yHigh,
      material,
      name: opts.name ?? 'ramp',
      enabled: true,
      penetrable: MATERIAL_PROFILES[material].retention,
      walkableTop: true,
      ramp: { axis: opts.axis, yMin: opts.yMin, yMax: opts.yMax },
      propId: opts.propId,
      tag: opts.tag ?? 'ramp',
    };
    this.colliders.push(collider);
    this.gridDirty = true;
    return collider;
  }

  get(id: number): Collider | undefined {
    return this.colliders[id];
  }

  setEnabled(id: number, enabled: boolean): void {
    const c = this.colliders[id];
    if (!c || c.enabled === enabled) return;
    c.enabled = enabled;
    this.gridDirty = true;
  }

  /** Rebuild the broadphase if anything changed. Also re-inserts enabled colliders only. */
  private ensureGrid(): void {
    if (!this.gridDirty) return;
    this.gridDirty = false;
    this.grid.clear();
    for (const c of this.colliders) {
      if (!c.enabled) continue;
      this.grid.insert(c.id, c.minX, c.minZ, c.maxX, c.maxZ);
    }
  }

  query(minX: number, minZ: number, maxX: number, maxZ: number): number[] {
    this.ensureGrid();
    return this.grid.query(minX, minZ, maxX, maxZ, this.queryScratch, this.queryStamp, this.nextStamp());
  }

  rampHeight(c: Collider, x: number, z: number): number {
    const r = c.ramp!;
    if (r.axis === 'z') {
      const t = THREE.MathUtils.clamp((z - c.minZ) / (c.maxZ - c.minZ), 0, 1);
      return r.yMin + (r.yMax - r.yMin) * t;
    }
    const t = THREE.MathUtils.clamp((x - c.minX) / (c.maxX - c.minX), 0, 1);
    return r.yMin + (r.yMax - r.yMin) * t;
  }

  /** Highest walkable surface at or below footY + maxStepUp. Ground plane is y = 0. */
  surfaceBelow(x: number, z: number, footY: number, radius: number, maxStepUp: number): SurfaceInfo {
    let bestY = 0;
    let bestMat: WorldMaterial = this.floorMaterial;
    let bestId = -1;
    const limit = footY + maxStepUp + 0.02;
    const pad = radius * 0.55;
    const handles = this.query(x - pad - 0.5, z - pad - 0.5, x + pad + 0.5, z + pad + 0.5);
    for (let i = 0; i < handles.length; i++) {
      const c = this.colliders[handles[i]!]!;
      if (!c.enabled) continue;
      if (x + pad < c.minX || x - pad > c.maxX || z + pad < c.minZ || z - pad > c.maxZ) continue;
      if (c.ramp) {
        const h = this.rampHeight(c, x, z);
        if (h <= limit && h > bestY) {
          bestY = h;
          bestMat = c.material;
          bestId = c.id;
        }
      } else if (c.walkableTop) {
        if (c.maxY <= limit && c.maxY > bestY) {
          bestY = c.maxY;
          bestMat = c.material;
          bestId = c.id;
        }
      }
    }
    return { y: bestY, material: bestMat, colliderId: bestId };
  }

  /** Highest navigable surface at any height (used by nav generation). */
  topSurfaceAt(x: number, z: number, maxHeight = 5.2): SurfaceInfo | null {
    let bestY = 0;
    let bestMat: WorldMaterial = this.floorMaterial;
    let bestId = -1;
    const handles = this.query(x - 0.1, z - 0.1, x + 0.1, z + 0.1);
    for (let i = 0; i < handles.length; i++) {
      const c = this.colliders[handles[i]!]!;
      if (!c.enabled) continue;
      if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
      if (c.ramp) {
        const h = this.rampHeight(c, x, z);
        if (h > bestY && h <= maxHeight) {
          bestY = h;
          bestMat = c.material;
          bestId = c.id;
        }
      } else if (c.walkableTop) {
        const h = c.maxY;
        if (h > bestY && h <= maxHeight) {
          bestY = h;
          bestMat = c.material;
          bestId = c.id;
        }
      }
    }
    return { y: bestY, material: bestMat, colliderId: bestId };
  }

  /** True when a vertical capsule at this position intersects no blocking geometry. */
  isCapsuleFree(x: number, feetY: number, z: number, radius: number, height: number): boolean {
    const handles = this.query(x - radius - 0.2, z - radius - 0.2, x + radius + 0.2, z + radius + 0.2);
    const bottom = feetY + 0.035;
    const top = feetY + height - 0.02;
    for (let i = 0; i < handles.length; i++) {
      const c = this.colliders[handles[i]!]!;
      if (!c.enabled || c.ramp) continue;
      if (top <= c.minY + 0.001 || bottom >= c.maxY - 0.001) continue;
      const cx = Math.max(c.minX, Math.min(x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(z, c.maxZ));
      const ddx = x - cx;
      const ddz = z - cz;
      if (ddx * ddx + ddz * ddz < radius * radius - 1e-5) return false;
    }
    return true;
  }

  /** First blocking collider overlapped by a capsule (for debug / mantle probes). */
  collidesCapsule(x: number, feetY: number, z: number, radius: number, height: number): Collider | null {
    const handles = this.query(x - radius - 0.2, z - radius - 0.2, x + radius + 0.2, z + radius + 0.2);
    const bottom = feetY + 0.035;
    const top = feetY + height - 0.02;
    for (let i = 0; i < handles.length; i++) {
      const c = this.colliders[handles[i]!]!;
      if (!c.enabled || c.ramp) continue;
      if (top <= c.minY + 0.001 || bottom >= c.maxY - 0.001) continue;
      const cx = Math.max(c.minX, Math.min(x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(z, c.maxZ));
      const ddx = x - cx;
      const ddz = z - cz;
      if (ddx * ddx + ddz * ddz < radius * radius - 1e-5) return c;
    }
    return null;
  }

  /**
   * Find a mantle-able ledge top under/near (x,z) between footY+minRise and
   * footY+maxRise. Verifies standing headroom at the target point.
   */
  ledgeHeightAt(x: number, z: number, footY: number, radius: number, minRise: number, maxRise: number): number | null {
    const margin = radius * 0.35;
    const handles = this.query(x - 0.6, z - 0.6, x + 0.6, z + 0.6);
    let best: number | null = null;
    for (let i = 0; i < handles.length; i++) {
      const c = this.colliders[handles[i]!]!;
      if (!c.enabled || c.ramp || !c.walkableTop || c.material === 'glass') continue;
      if (c.propId && c.propId.startsWith('barrel')) continue;
      const rise = c.maxY - footY;
      if (rise < minRise || rise > maxRise) continue;
      if (x < c.minX - margin || x > c.maxX + margin || z < c.minZ - margin || z > c.maxZ + margin) continue;
      // Require the center to be mostly over the top surface.
      if (x < c.minX - radius * 0.15 || x > c.maxX + radius * 0.15) continue;
      if (z < c.minZ - radius * 0.15 || z > c.maxZ + radius * 0.15) continue;
      if (best === null || c.maxY > best) best = c.maxY;
    }
    if (best === null) return null;
    if (!this.isCapsuleFree(x, best + 0.02, z, radius, 1.8)) return null;
    // Keep the mantle target inside the arena bounds.
    if (x < this.bounds.minX + 1 || x > this.bounds.maxX - 1 || z < this.bounds.minZ + 1 || z > this.bounds.maxZ - 1) return null;
    return best;
  }

  /** Cast a ray against world AABBs and the ground plane. */
  raycast(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    ignoreColliderId = -1,
  ): RaycastHit | null {
    this.ensureGrid();
    let bestT = maxDist;
    let bestNormalAxis = -1;
    let bestSign = 1;
    let bestCollider: Collider | null = null;
    let bestMaterial: WorldMaterial = this.floorMaterial;

    // Ground plane y = 0 inside arena bounds.
    if (dir.y < -1e-6 && origin.y > 0) {
      const tg = -origin.y / dir.y;
      if (tg >= 0 && tg < bestT) {
        const gx = origin.x + dir.x * tg;
        const gz = origin.z + dir.z * tg;
        if (gx >= this.bounds.minX && gx <= this.bounds.maxX && gz >= this.bounds.minZ && gz <= this.bounds.maxZ) {
          bestT = tg;
          bestNormalAxis = 1;
          bestSign = 1;
          bestCollider = null;
          bestMaterial = this.floorMaterial;
        }
      }
    }

    const stamp = ++this.rayCounter;
    const ox = origin.x, oy = origin.y, oz = origin.z;
    const dx = dir.x, dy = dir.y, dz = dir.z;
    const testHandle = (h: number): void => {
      if (this.rayStamp[h] === stamp) return;
      this.rayStamp[h] = stamp;
      if (h === ignoreColliderId) return;
      const c = this.colliders[h]!;
      if (!c.enabled) return;
      const r = raySlab(ox, oy, oz, dx, dy, dz, c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ);
      if (!r) return;
      const t = r.tMin >= 0 ? r.tMin : 0;
      if (t < bestT) {
        bestT = t;
        bestNormalAxis = r.axis;
        bestSign = r.sign;
        bestCollider = c;
        bestMaterial = c.material;
      }
    };

    const inside = this.grid.traverseRay(ox, oz, dx, dz, maxDist, (cell) => {
      for (let i = 0; i < cell.length; i++) testHandle(cell[i]!);
    });
    if (!inside) {
      for (let i = 0; i < this.colliders.length; i++) testHandle(i);
    }
    if (bestNormalAxis === -1 && bestT >= maxDist) return null;
    if (bestT > maxDist) return null;
    const point = new THREE.Vector3(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT);
    const normal = new THREE.Vector3();
    if (bestNormalAxis === 0) normal.x = bestSign;
    else if (bestNormalAxis === 1) normal.y = bestSign;
    else if (bestNormalAxis === 2) normal.z = bestSign;
    else normal.set(-dx, -dy, -dz);
    const hitCollider = bestCollider as unknown as Collider | null;
    return {
      distance: bestT,
      point,
      normal,
      colliderId: hitCollider ? hitCollider.id : -1,
      material: bestMaterial,
      collider: hitCollider,
      propId: hitCollider?.propId,
    };
  }

  /**
   * Resolve a sphere against the arena. Mutates pos and vel. Returns impact speed
   * (0 if no contact occurred this step).
   */
  collideSphere(pos: THREE.Vector3, radius: number, vel: THREE.Vector3, restitution: number, friction: number): number {
    let impact = 0;
    // Walkable top / ground contact.
    const floor = this.surfaceBelow(pos.x, pos.z, pos.y + radius, radius, 0.08);
    if (pos.y - radius < floor.y) {
      pos.y = floor.y + radius;
      if (vel.y < 0) {
        impact = Math.max(impact, -vel.y);
        vel.y = -vel.y * restitution;
        if (Math.abs(vel.y) < 0.65) vel.y = 0;
      }
      const f = Math.max(0, 1 - friction);
      vel.x *= f;
      vel.z *= f;
    }
    // Vertical solids.
    const handles = this.query(pos.x - radius - 0.5, pos.z - radius - 0.5, pos.x + radius + 0.5, pos.z + radius + 0.5);
    for (let i = 0; i < handles.length; i++) {
      const c = this.colliders[handles[i]!]!;
      if (!c.enabled || c.ramp) continue;
      if (pos.y + radius < c.minY || pos.y - radius > c.maxY) continue;
      const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
      const cy = Math.max(c.minY, Math.min(pos.y, c.maxY));
      const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      let nx = pos.x - cx, ny = pos.y - cy, nz = pos.z - cz;
      let dist = Math.hypot(nx, ny, nz);
      if (dist >= radius) continue;
      if (dist < 1e-6) {
        // Center is inside: push out through the nearest face.
        const distances = [
          pos.x - c.minX, c.maxX - pos.x, pos.y - c.minY, c.maxY - pos.y, pos.z - c.minZ, c.maxZ - pos.z,
        ];
        let best = 0;
        for (let k = 1; k < 6; k++) if (distances[k]! < distances[best]!) best = k;
        nx = best === 0 ? -1 : best === 1 ? 1 : 0;
        ny = best === 2 ? -1 : best === 3 ? 1 : 0;
        nz = best === 4 ? -1 : best === 5 ? 1 : 0;
        dist = 0;
        const push = (best < 2 ? c.maxX - c.minX : best < 4 ? c.maxY - c.minY : c.maxZ - c.minZ) * 0.5 + radius + 0.001;
        if (best === 0) pos.x -= push;
        else if (best === 1) pos.x += push;
        else if (best === 2) pos.y -= push;
        else if (best === 3) pos.y += push;
        else if (best === 4) pos.z -= push;
        else pos.z += push;
      } else {
        nx /= dist;
        ny /= dist;
        nz /= dist;
        pos.x += nx * (radius - dist);
        pos.y += ny * (radius - dist);
        pos.z += nz * (radius - dist);
      }
      const vn = vel.x * nx + vel.y * ny + vel.z * nz;
      if (vn < 0) {
        impact = Math.max(impact, -vn);
        const bounce = 1 + restitution;
        vel.x -= nx * vn * bounce;
        vel.y -= ny * vn * bounce;
        vel.z -= nz * vn * bounce;
        // Tangential friction.
        const tx = vel.x - nx * (vel.x * nx + vel.y * ny + vel.z * nz);
        const ty = vel.y - ny * (vel.x * nx + vel.y * ny + vel.z * nz);
        const tz = vel.z - nz * (vel.x * nx + vel.y * ny + vel.z * nz);
        vel.x -= tx * friction;
        vel.y -= ty * friction;
        vel.z -= tz * friction;
      }
    }
    // Hard clamp to arena envelope.
    pos.x = Math.max(this.bounds.minX + 0.5, Math.min(this.bounds.maxX - 0.5, pos.x));
    pos.z = Math.max(this.bounds.minZ + 0.5, Math.min(this.bounds.maxZ - 0.5, pos.z));
    return impact;
  }
}
