import * as THREE from 'three';
import type { CollisionWorld } from '../physics/CollisionWorld';

interface HeapNode {
  idx: number;
  f: number;
}

class MinHeap {
  private readonly nodes: HeapNode[] = [];

  get size(): number {
    return this.nodes.length;
  }

  clear(): void {
    this.nodes.length = 0;
  }

  push(idx: number, f: number): void {
    const node = { idx, f };
    const a = this.nodes;
    a.push(node);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p]!.f <= a[i]!.f) break;
      const tmp = a[p]!;
      a[p] = a[i]!;
      a[i] = tmp;
      i = p;
    }
  }

  pop(): HeapNode | null {
    const a = this.nodes;
    if (a.length === 0) return null;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l]!.f < a[m]!.f) m = l;
        if (r < a.length && a[r]!.f < a[m]!.f) m = r;
        if (m === i) break;
        const tmp = a[m]!;
        a[m] = a[i]!;
        a[i] = tmp;
        i = m;
      }
    }
    return top;
  }
}

const NEIGHBORS: Array<[number, number, number]> = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

/**
 * Automated 0.75m navigation grid: voxel-like extraction of walkable floors,
 * ramps and tagged elevated decks (gantry catwalks), plus A* pathfinding with
 * automatic step-up / drop links. Bots follow the returned cell-center paths.
 */
export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cell: number;
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  readonly walkable: Uint8Array;
  readonly height: Float32Array;
  private readonly gScore: Float32Array;
  private readonly fScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly closed: Uint8Array;
  private readonly openStamp: Int32Array;
  private readonly heap = new MinHeap();
  private stamp = 0;

  constructor(world: CollisionWorld, cell = 0.75) {
    this.cell = cell;
    this.minX = world.bounds.minX;
    this.maxX = world.bounds.maxX;
    this.minZ = world.bounds.minZ;
    this.maxZ = world.bounds.maxZ;
    this.cols = Math.ceil((this.maxX - this.minX) / cell);
    this.rows = Math.ceil((this.maxZ - this.minZ) / cell);
    const n = this.cols * this.rows;
    this.walkable = new Uint8Array(n);
    this.height = new Float32Array(n);
    this.gScore = new Float32Array(n);
    this.fScore = new Float32Array(n);
    this.cameFrom = new Int32Array(n);
    this.closed = new Uint8Array(n);
    this.openStamp = new Int32Array(n);
    this.extract(world);
  }

  private extract(world: CollisionWorld): void {
    const radiusPad = 0.27; // keeps bot capsules clear of walls
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const idx = r * this.cols + c;
        const x = this.minX + (c + 0.5) * this.cell;
        const z = this.minZ + (r + 0.5) * this.cell;
        const handles = world.query(x - 0.6, z - 0.6, x + 0.6, z + 0.6);
        // Copy handles because recursive queries would reuse the scratch buffer.
        const ids = handles.slice();
        let rampBest = -1;
        let deckBest = -1;
        let blocked = false;

        for (const hid of ids) {
          const col = world.colliders[hid]!;
          if (!col.enabled) continue;
          if (col.ramp) {
            if (x >= col.minX - 0.1 && x <= col.maxX + 0.1 && z >= col.minZ - 0.1 && z <= col.maxZ + 0.1) {
              const h = world.rampHeight(col, x, z);
              if (h > rampBest) rampBest = h;
            }
            continue;
          }
          if (col.tag === 'nav_deck') {
            if (x >= col.minX - 0.08 && x <= col.maxX + 0.08 && z >= col.minZ - 0.08 && z <= col.maxZ + 0.08) {
              if (col.maxY > deckBest) deckBest = col.maxY;
            }
          }
        }

        if (rampBest >= 0) {
          // Ramps are open; accept the ramp surface.
          this.walkable[idx] = 1;
          this.height[idx] = rampBest;
          continue;
        }
        if (deckBest >= 0) {
          this.walkable[idx] = 1;
          this.height[idx] = deckBest;
          continue;
        }

        for (const hid of ids) {
          const col = world.colliders[hid]!;
          if (!col.enabled || col.ramp || col.tag === 'nav_deck') continue;
          if (x + radiusPad <= col.minX || x - radiusPad >= col.maxX) continue;
          if (z + radiusPad <= col.minZ || z - radiusPad >= col.maxZ) continue;
          // Anything occupying the body band between 0.22m and 1.75m above the floor blocks it.
          if (col.maxY <= 0.22 || col.minY >= 1.75) continue;
          blocked = true;
          break;
        }
        if (!blocked) {
          this.walkable[idx] = 1;
          this.height[idx] = 0;
        }
      }
    }
  }

  inBounds(c: number, r: number): boolean {
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows;
  }

  cellIndexAt(x: number, z: number): number {
    const c = Math.floor((x - this.minX) / this.cell);
    const r = Math.floor((z - this.minZ) / this.cell);
    if (!this.inBounds(c, r)) return -1;
    return r * this.cols + c;
  }

  cellCenter(idx: number, out: THREE.Vector3): THREE.Vector3 {
    const c = idx % this.cols;
    const r = Math.floor(idx / this.cols);
    out.set(this.minX + (c + 0.5) * this.cell, this.height[idx] ?? 0, this.minZ + (r + 0.5) * this.cell);
    return out;
  }

  isWalkableAt(x: number, z: number): boolean {
    const idx = this.cellIndexAt(x, z);
    return idx >= 0 && this.walkable[idx] === 1;
  }

  heightAt(x: number, z: number): number {
    const idx = this.cellIndexAt(x, z);
    return idx >= 0 && this.walkable[idx] === 1 ? this.height[idx]! : 0;
  }

  nearestWalkableIndex(x: number, z: number, maxRing = 8): number {
    const c0 = Math.floor((x - this.minX) / this.cell);
    const r0 = Math.floor((z - this.minZ) / this.cell);
    const direct = this.cellIndexAt(x, z);
    if (direct >= 0 && this.walkable[direct] === 1) return direct;
    let best = -1;
    let bestD = Infinity;
    for (let ring = 1; ring <= maxRing; ring++) {
      for (let dr = -ring; dr <= ring; dr++) {
        for (let dc = -ring; dc <= ring; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
          const c = c0 + dc;
          const r = r0 + dr;
          if (!this.inBounds(c, r)) continue;
          const idx = r * this.cols + c;
          if (this.walkable[idx] !== 1) continue;
          const wx = this.minX + (c + 0.5) * this.cell;
          const wz = this.minZ + (r + 0.5) * this.cell;
          const d = (wx - x) * (wx - x) + (wz - z) * (wz - z);
          if (d < bestD) {
            bestD = d;
            best = idx;
          }
        }
      }
      if (best >= 0) return best;
    }
    return best;
  }

  nearestWalkable(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const idx = this.nearestWalkableIndex(x, z);
    if (idx < 0) return out.set(x, 0, z);
    return this.cellCenter(idx, out);
  }

  private canStep(fromIdx: number, toIdx: number, dh: number): boolean {
    const hFrom = this.height[fromIdx]!;
    const hTo = this.height[toIdx]!;
    const diff = hTo - hFrom;
    // Climbs allowed up to 0.52m per cell (ramps are ~0.34m/cell); drops up to 2.4m.
    if (diff > 0.52 + dh) return false;
    if (diff < -2.4) return false;
    return true;
  }

  /** A* over walkable cells. Returns cell-center waypoints (excluding the start cell). */
  findPath(start: THREE.Vector3, goal: THREE.Vector3): THREE.Vector3[] {
    const startIdx = this.nearestWalkableIndex(start.x, start.z, 5);
    const goalIdx = this.nearestWalkableIndex(goal.x, goal.z, 8);
    if (startIdx < 0 || goalIdx < 0) return [];
    if (startIdx === goalIdx) {
      const p = new THREE.Vector3();
      this.cellCenter(goalIdx, p);
      return [p];
    }
    const n = this.cols * this.rows;
    this.gScore.fill(Infinity, 0, n);
    this.fScore.fill(Infinity, 0, n);
    this.cameFrom.fill(-1, 0, n);
    this.closed.fill(0, 0, n);
    this.heap.clear();
    this.stamp++;
    if (this.stamp > 2_000_000_000) {
      this.openStamp.fill(0);
      this.stamp = 1;
    }
    const gc = goalIdx % this.cols;
    const gr = Math.floor(goalIdx / this.cols);
    const heur = (idx: number): number => {
      const c = idx % this.cols;
      const r = Math.floor(idx / this.cols);
      const dx = Math.abs(c - gc);
      const dz = Math.abs(r - gr);
      const oct = Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
      return oct * this.cell;
    };
    this.gScore[startIdx] = 0;
    this.fScore[startIdx] = heur(startIdx);
    this.openStamp[startIdx] = this.stamp;
    this.heap.push(startIdx, this.fScore[startIdx]!);

    let found = false;
    let guard = 0;
    while (this.heap.size > 0 && guard++ < n * 2) {
      const node = this.heap.pop()!;
      const cur = node.idx;
      if (this.closed[cur] === 1) continue;
      this.closed[cur] = 1;
      if (cur === goalIdx) {
        found = true;
        break;
      }
      const cc = cur % this.cols;
      const cr = Math.floor(cur / this.cols);
      const curH = this.height[cur]!;
      for (const [dc, dr, stepCost] of NEIGHBORS) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (!this.inBounds(nc, nr)) continue;
        const ni = nr * this.cols + nc;
        if (this.walkable[ni] !== 1 || this.closed[ni] === 1) continue;
        if (dc !== 0 && dr !== 0) {
          // Prevent corner cutting through blocked orthogonal cells.
          const a = cr * this.cols + nc;
          const b = nr * this.cols + cc;
          if (this.walkable[a] !== 1 || this.walkable[b] !== 1) continue;
          if (!this.canStep(cur, a, 0) || !this.canStep(cur, b, 0)) continue;
        }
        const stepUp = this.height[ni]! - curH;
        if (!this.canStep(cur, ni, 0)) continue;
        // Prefer staying on the same elevation; slight penalty for climbs/steep ramps.
        const cost = stepCost * this.cell + Math.max(0, stepUp) * 0.45 + Math.abs(stepUp) * 0.08;
        const tentative = this.gScore[cur]! + cost;
        if (tentative < this.gScore[ni]!) {
          this.gScore[ni] = tentative;
          this.fScore[ni] = tentative + heur(ni);
          this.cameFrom[ni] = cur;
          this.openStamp[ni] = this.stamp;
          this.heap.push(ni, this.fScore[ni]!);
        }
      }
    }
    if (!found) return [];
    const idxPath: number[] = [];
    let cur = goalIdx;
    let safety = 0;
    while (cur !== -1 && safety++ < n) {
      idxPath.push(cur);
      if (cur === startIdx) break;
      cur = this.cameFrom[cur]!;
    }
    idxPath.reverse();
    const path: THREE.Vector3[] = [];
    const pos = new THREE.Vector3();
    for (let i = 1; i < idxPath.length; i++) {
      this.cellCenter(idxPath[i]!, pos);
      path.push(pos.clone());
    }
    return path;
  }

  randomWalkable(rng: () => number = Math.random, near?: THREE.Vector3, radius = 14): THREE.Vector3 {
    for (let tries = 0; tries < 40; tries++) {
      const idx = Math.floor(rng() * this.walkable.length);
      if (this.walkable[idx] !== 1) continue;
      const p = this.cellCenter(idx, new THREE.Vector3());
      if (near && p.distanceTo(near) > radius) continue;
      return p;
    }
    return new THREE.Vector3(0, 0, 10);
  }

  get walkableCount(): number {
    let c = 0;
    for (let i = 0; i < this.walkable.length; i++) if (this.walkable[i] === 1) c++;
    return c;
  }
}

/** Build the navigation grid from the collision world. */
export function generateNavGrid(world: CollisionWorld, cell = 0.75): NavGrid {
  return new NavGrid(world, cell);
}
