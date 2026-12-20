/**
 * Uniform XZ spatial hash grid used as a broadphase for collision and ray queries.
 * Items are integer handles (collider indices).
 */
export class SpatialHashGrid {
  private readonly cells: number[][];
  private readonly cols: number;
  private readonly rows: number;
  private readonly invCell: number;

  constructor(
    private readonly minX: number,
    private readonly minZ: number,
    private readonly maxX: number,
    private readonly maxZ: number,
    private readonly cellSize = 4,
  ) {
    this.invCell = 1 / cellSize;
    this.cols = Math.max(1, Math.ceil((maxX - minX) / cellSize));
    this.rows = Math.max(1, Math.ceil((maxZ - minZ) / cellSize));
    this.cells = new Array(this.cols * this.rows);
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = [];
  }

  clear(): void {
    for (const cell of this.cells) cell.length = 0;
  }

  private clampCol(x: number): number {
    return Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.minX) * this.invCell)));
  }

  private clampRow(z: number): number {
    return Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.minZ) * this.invCell)));
  }

  insert(handle: number, minX: number, minZ: number, maxX: number, maxZ: number): void {
    const c0 = this.clampCol(minX);
    const c1 = this.clampCol(maxX);
    const r0 = this.clampRow(minZ);
    const r1 = this.clampRow(maxZ);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        this.cells[r * this.cols + c]!.push(handle);
      }
    }
  }

  /** Collect unique handles overlapping an XZ rectangle. */
  query(minX: number, minZ: number, maxX: number, maxZ: number, out: number[], stamp: Int32Array, stampId: number): number[] {
    out.length = 0;
    const c0 = this.clampCol(minX);
    const c1 = this.clampCol(maxX);
    const r0 = this.clampRow(minZ);
    const r1 = this.clampRow(maxZ);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const cell = this.cells[r * this.cols + c]!;
        for (let i = 0; i < cell.length; i++) {
          const h = cell[i]!;
          if (stamp[h] !== stampId) {
            stamp[h] = stampId;
            out.push(h);
          }
        }
      }
    }
    return out;
  }

  /**
   * DDA traversal over XZ cells along a ray. The visitor receives each cell's handles.
   * Returns false when the ray starts outside the grid bounds.
   */
  traverseRay(
    ox: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number,
    visit: (cell: readonly number[]) => void,
  ): boolean {
    if (ox < this.minX || ox > this.maxX || oz < this.minZ || oz > this.maxZ) return false;
    let c = this.clampCol(ox);
    let r = this.clampRow(oz);
    const stepC = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepR = dz > 0 ? 1 : dz < 0 ? -1 : 0;
    const tDeltaX = stepC !== 0 ? Math.abs(this.cellSize / dx) : Infinity;
    const tDeltaZ = stepR !== 0 ? Math.abs(this.cellSize / dz) : Infinity;
    const nextBoundaryX = this.minX + (c + (stepC > 0 ? 1 : 0)) * this.cellSize;
    const nextBoundaryZ = this.minZ + (r + (stepR > 0 ? 1 : 0)) * this.cellSize;
    let tMaxX = stepC !== 0 ? (nextBoundaryX - ox) / dx : Infinity;
    let tMaxZ = stepR !== 0 ? (nextBoundaryZ - oz) / dz : Infinity;
    if (tMaxX < 0) tMaxX = 0;
    if (tMaxZ < 0) tMaxZ = 0;
    let t = 0;
    let guard = 0;
    while (t <= maxDist && guard++ < 512) {
      visit(this.cells[r * this.cols + c]!);
      if (stepC === 0 && stepR === 0) break;
      if (tMaxX < tMaxZ) {
        t = tMaxX;
        tMaxX += tDeltaX;
        c += stepC;
        if (c < 0 || c >= this.cols) break;
      } else {
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        r += stepR;
        if (r < 0 || r >= this.rows) break;
      }
    }
    return true;
  }

  /** Visit every cell handle (used as a fallback for rays starting outside bounds). */
  forEachHandle(visit: (handle: number) => void): void {
    for (const cell of this.cells) {
      for (let i = 0; i < cell.length; i++) visit(cell[i]!);
    }
  }
}
