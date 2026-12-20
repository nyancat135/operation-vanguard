// Rebuild public/assets/grid.json from the rendered map mesh (map.glb).
// Each cell stores the top height (cm) of solid geometry that occupies the
// player's body zone (ground + 0.04 m .. ground + 1.95 m). Low cover such as
// sandbags and stone barricades gets its real top height, so the player can
// jump over it. Tall walls keep their real height (capped at 20 m) and always block.
import fs from 'node:fs';
import { getMeshes } from './glb.mjs';

const GRID = 'public/assets/grid.json';
const MAP = 'public/assets/map.glb';
const old = JSON.parse(fs.readFileSync(GRID, 'utf8'));
const { nx, ny, cell, x0, y0, ground, spawn, bounds } = old;
const N = nx * ny;
const top = new Float32Array(N);
const CLEAR = 1.95;      // geometry fully above this height is overhead and ignored
const TALL = 20.0;       // cap for tall obstacles (higher than any jump)
const MIN_H = 0.04;      // ignore flat ground-level geometry

const gh = (ix, iy) => ground[iy * nx + ix] * 0.01;

function clipPoly(poly, axis, bound, keepGreater) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const av = axis === 0 ? a[0] : a[2];
    const bv = axis === 0 ? b[0] : b[2];
    const ain = keepGreater ? av >= bound : av <= bound;
    const bin = keepGreater ? bv >= bound : bv <= bound;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (bound - av) / (bv - av);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}

const meshes = getMeshes(MAP);
let triCount = 0;
for (const m of meshes) {
  if (m.name === 'WEB_01_Ground' || m.name === 'WEB_05_Background_Skyline') continue;
  const v = m.verts;
  for (let t = 0; t < m.tris; t++) {
    const i0 = (m.idx ? m.idx[t * 3] : t * 3) * 3;
    const i1 = (m.idx ? m.idx[t * 3 + 1] : t * 3 + 1) * 3;
    const i2 = (m.idx ? m.idx[t * 3 + 2] : t * 3 + 2) * 3;
    const ax = v[i0], ay = v[i0 + 1], az = v[i0 + 2];
    const bx = v[i1], by = v[i1 + 1], bz = v[i1 + 2];
    const cx = v[i2], cy = v[i2 + 1], cz = v[i2 + 2];
    const minX = Math.min(ax, bx, cx), maxX = Math.max(ax, bx, cx);
    const minY = Math.min(ay, by, cy), maxY = Math.max(ay, by, cy);
    const minZ = Math.min(az, bz, cz), maxZ = Math.max(az, bz, cz);
    if (maxY <= MIN_H || minY >= 2.0) continue;
    // grid cell bounds in Blender XY (by = -z)
    const ix0 = Math.max(0, Math.floor((minX - x0) / cell));
    const ix1 = Math.min(nx - 1, Math.floor((maxX - x0) / cell));
    const iy0 = Math.max(0, Math.floor((-maxZ - y0) / cell));
    const iy1 = Math.min(ny - 1, Math.floor((-minZ - y0) / cell));
    if (ix0 > ix1 || iy0 > iy1) continue;
    triCount++;
    for (let iy = iy0; iy <= iy1; iy++) {
      const by0 = y0 + iy * cell, by1 = by0 + cell;
      const zLo = -by1, zHi = -by0;
      for (let ix = ix0; ix <= ix1; ix++) {
        const bx0 = x0 + ix * cell, bx1 = bx0 + cell;
        let poly = [[ax, ay, az], [bx, by, bz], [cx, cy, cz]];
        poly = clipPoly(poly, 0, bx0, true);
        if (poly.length < 3) continue;
        poly = clipPoly(poly, 0, bx1, false);
        if (poly.length < 3) continue;
        poly = clipPoly(poly, 2, zLo, true);
        if (poly.length < 3) continue;
        poly = clipPoly(poly, 2, zHi, false);
        if (poly.length < 3) continue;
        let pMinY = Infinity, pMaxY = -Infinity;
        for (const p of poly) { if (p[1] < pMinY) pMinY = p[1]; if (p[1] > pMaxY) pMaxY = p[1]; }
        const g = gh(ix, iy);
        if (pMaxY <= g + MIN_H) continue;
        if (pMinY >= g + CLEAR) continue;
        const h = Math.min(TALL, pMaxY);
        const idx = iy * nx + ix;
        if (h > top[idx]) top[idx] = h;
      }
    }
  }
}

// The Central Station is an open tunnel in the mesh, but the arch has a closed
// gate. Block its entire footprint (tunnel and side halls) at full building
// height so the middle building can never be walked or jumped through.
let stationBlocked = 0;
for (let iy = 0; iy < ny; iy++) {
  const z = -(y0 + (iy + 0.5) * cell);
  if (z < -15.0 || z > -1.6) continue;
  for (let ix = 0; ix < nx; ix++) {
    const x = x0 + (ix + 0.5) * cell;
    if (x < -6.75 || x > 6.75) continue;
    const idx = iy * nx + ix;
    if (top[idx] < TALL) { top[idx] = TALL; stationBlocked++; }
  }
}

// Encode
const topCm = new Array(N);
let blockedStr = '';
let tall = 0, low = 0, free = 0;
for (let i = 0; i < N; i++) {
  const cm = Math.min(2000, Math.round(top[i] * 100));
  topCm[i] = cm;
  blockedStr += cm > 30 ? '1' : '0';
  if (cm > 160) tall++; else if (cm > 30) low++; else free++;
}
const out = {
  version: 2,
  cell, x0, y0, nx, ny,
  ground, spawn, bounds,
  top: topCm,
  blocked: blockedStr,
};
fs.writeFileSync(GRID, JSON.stringify(out));
console.log('triangles rasterized', triCount, 'station cells blocked', stationBlocked);
console.log('cells: tall', tall, 'low cover', low, 'free', free, 'total', N);
console.log('grid.json bytes', fs.statSync(GRID).size);

// Compare with the old grid
function freeOld(x, z, r = 0.25) {
  const by = -z, d = r * 0.7071;
  const pts = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [d, d], [-d, d], [d, -d], [-d, -d]];
  for (const [ox, oy] of pts) {
    const ix = Math.floor((x + ox - x0) / cell), iy = Math.floor((by + oy - y0) / cell);
    if (ix < 0 || iy < 0 || ix >= nx || iy >= ny || old.blocked[iy * nx + ix] === '1') return false;
  }
  return true;
}
function freeNew(x, z, r = 0.25, y = 0) {
  const by = -z, d = r * 0.7071;
  const pts = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [d, d], [-d, d], [d, -d], [-d, -d]];
  for (const [ox, oy] of pts) {
    const ix = Math.floor((x + ox - x0) / cell), iy = Math.floor((by + oy - y0) / cell);
    if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) return false;
    if (topCm[iy * nx + ix] > (y + 0.22) * 100) return false;
  }
  return true;
}
// clusters where old was free but new blocks (missed objects)
const missed = [];
for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
  const x = x0 + (ix + 0.5) * cell, z = -(y0 + (iy + 0.5) * cell);
  if (freeOld(x, z) && !freeNew(x, z)) missed.push([x, z, topCm[iy * nx + ix]]);
}
const clusters = new Map();
for (const [x, z, h] of missed) {
  const k = Math.floor(x / 4) * 4 + ',' + Math.floor(z / 4) * 4;
  const c = clusters.get(k) || { n: 0, maxH: 0 };
  c.n++; c.maxH = Math.max(c.maxH, h); clusters.set(k, c);
}
console.log('old-free but new-blocked cells:', missed.length, 'clusters (4m):');
console.log([...clusters.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 30).map(([k, c]) => `${k}(${c.n},h${c.maxH})`).join(' '));
// flood fill reachability at ground level
const seen = new Uint8Array(N);
const sx = Math.floor((spawn[0] - x0) / cell), sy = Math.floor((-(-spawn[2]) - y0) / cell);
const stack = [[sx, sy]]; seen[sy * nx + sx] = 1; let reach = 0;
while (stack.length) {
  const [ix, iy] = stack.pop(); reach++;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = ix + dx, y = iy + dy;
    if (x < 0 || y < 0 || x >= nx || y >= ny || seen[y * nx + x]) continue;
    if (!freeNew(x0 + (x + 0.5) * cell, -(y0 + (y + 0.5) * cell))) continue;
    seen[y * nx + x] = 1; stack.push([x, y]);
  }
}
let freeCells = 0;
for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) if (freeNew(x0 + (ix + 0.5) * cell, -(y0 + (iy + 0.5) * cell))) freeCells++;
console.log('spawn free:', freeNew(spawn[0], -spawn[2]), 'reachable', reach, 'free cells', freeCells);
