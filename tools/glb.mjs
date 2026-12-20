import fs from 'node:fs';

export function loadGLB(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'glTF') throw new Error('not a GLB: ' + file);
  const jlen = b.readUInt32LE(12);
  const json = JSON.parse(b.toString('utf8', 20, 20 + jlen));
  let off = 20 + jlen;
  let bin = null;
  while (off < b.length) {
    const clen = b.readUInt32LE(off);
    const ctype = b.readUInt32LE(off + 4);
    if (ctype === 0x004E4942) { bin = b.subarray(off + 8, off + 8 + clen); break; }
    off += 8 + clen;
  }
  return { json, bin };
}

const COMP = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function readAccessor(glb, idx) {
  const { json, bin } = glb;
  const acc = json.accessors[idx];
  const bv = json.bufferViews[acc.bufferView];
  const [Arr, size] = COMP[acc.componentType];
  const n = NCOMP[acc.type];
  const start = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const stride = bv.byteStride || size * n;
  const out = new Arr(acc.count * n);
  if (stride === size * n) {
    const src = new Arr(bin.buffer, bin.byteOffset + start, acc.count * n);
    out.set(src);
  } else {
    const dv = new DataView(bin.buffer, bin.byteOffset + start, acc.count * stride);
    for (let i = 0; i < acc.count; i++) for (let c = 0; c < n; c++) {
      const o = i * stride + c * size;
      out[i * n + c] = acc.componentType === 5126 ? dv.getFloat32(o, true) : acc.componentType === 5123 ? dv.getUint16(o, true) : acc.componentType === 5125 ? dv.getUint32(o, true) : acc.componentType === 5121 ? dv.getUint8(o) : dv.getInt16(o, true);
    }
  }
  return out;
}

function mat4FromNode(node) {
  if (node.matrix) return node.matrix.slice();
  const t = node.translation || [0, 0, 0];
  const r = node.rotation || [0, 0, 0, 1];
  const s = node.scale || [1, 1, 1];
  const [x, y, z, w] = r;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}

export function getMeshes(file) {
  const glb = loadGLB(file);
  const { json } = glb;
  const meshes = [];
  const walk = (ni, parent) => {
    const node = json.nodes[ni];
    const world = mul(parent, mat4FromNode(node));
    if (node.mesh !== undefined) {
      const mesh = json.meshes[node.mesh];
      for (const prim of mesh.primitives) {
        if ((prim.mode ?? 4) !== 4) continue;
        const pos = readAccessor(glb, prim.attributes.POSITION);
        const idx = prim.indices !== undefined ? readAccessor(glb, prim.indices) : null;
        const count = idx ? idx.length : pos.length / 3;
        const verts = new Float32Array(pos.length);
        for (let i = 0; i < pos.length; i += 3) {
          const x = pos[i], y = pos[i + 1], z = pos[i + 2];
          verts[i] = world[0] * x + world[4] * y + world[8] * z + world[12];
          verts[i + 1] = world[1] * x + world[5] * y + world[9] * z + world[13];
          verts[i + 2] = world[2] * x + world[6] * y + world[10] * z + world[14];
        }
        meshes.push({ name: node.name || mesh.name || 'mesh', verts, idx, tris: count / 3 });
      }
    }
    for (const c of node.children || []) walk(c, world);
  };
  const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const r of json.scenes[json.scene || 0].nodes) walk(r, ident);
  return meshes;
}
