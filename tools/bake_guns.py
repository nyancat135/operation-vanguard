#!/usr/bin/env python3
"""Bake the Quaternius 50+ LowPoly Guns (CC0) into compact .nfm files for Operation Nightfall.

Input : tools/quaternius_guns/*.glb   (original GLB downloads, kept in the repo)
Output: public/assets/guns/<name>.nfm (small binary: quantized positions, int8 normals, uint16 indices)
        src/gunPackData.js            (per-model info: bounds, muzzle, scope mount, eye height)

Source model space: barrel along +X, up +Y, width Z.
Game model space  : barrel along -Z, up +Y, width X, origin on the bore line under the trigger/grip area.

Run: python3 tools/bake_guns.py   (from nightfall_web/)
"""
import json, math, os, struct, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'tools', 'quaternius_guns')
OUT = os.path.join(ROOT, 'public', 'assets', 'guns')
DATA_JS = os.path.join(ROOT, 'src', 'gunPackData.js')

# name -> (category, target length in metres for the category median, rear fraction (grip) of the length)
GUNS = {}
def gun(name, cat, rear):
    GUNS[name] = (cat, rear)

for i in range(1, 7): gun(f'pistol-{i}', 'pistol', 0.20)
for i in range(1, 6): gun(f'revolver-{i}', 'revolver', 0.17)
for i in range(1, 6): gun(f'submachinegun-{i}', 'smg', 0.28)
for i in range(1, 5): gun(f'shotgun-{i}', 'shotgun', 0.27)
gun('shotgun-sawedoff', 'shotgun', 0.34)
gun('shotgun-shortstock', 'shotgun', 0.27)
for i in range(1, 6): gun(f'assaultrifle-{i}', 'rifle', 0.31)
for i in range(1, 5): gun(f'assaultrifle2-{i}', 'carbine', 0.31)
for i in range(1, 4): gun(f'bullpup-{i}', 'bullpup', 0.37)
for i in range(1, 7): gun(f'sniperrifle-{i}', 'sniper', 0.30)

# target length (metres) for the median raw length of each category
CAT_LEN = {'pistol': 0.40, 'revolver': 0.44, 'smg': 0.76, 'shotgun': 1.22, 'rifle': 1.06, 'carbine': 1.12, 'bullpup': 1.04, 'sniper': 1.46}
# attachments: name -> target length (metres)
SCOPES = {'scope-1': 0.24, 'scope-2': 0.34, 'scope-3': 0.28}


def read_glb(path):
    d = open(path, 'rb').read()
    magic, ver, total = struct.unpack('<III', d[:12])
    assert magic == 0x46546C67, path
    off = 12
    j = None
    b = None
    while off < total:
        clen, ctype = struct.unpack('<II', d[off:off + 8])
        off += 8
        if ctype == 0x4E4F534A:
            j = json.loads(d[off:off + clen])
        elif ctype == 0x004E4942:
            b = d[off:off + clen]
        off += clen
    return j, b


def accessor(j, b, idx):
    a = j['accessors'][idx]
    bv = j['bufferViews'][a['bufferView']]
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    comp = a['componentType']
    typ = a['type']
    ncomp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[typ]
    fmt = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}[comp]
    size = struct.calcsize(fmt) * ncomp
    stride = bv.get('byteStride', size)
    out = []
    for i in range(a['count']):
        o = start + i * stride
        vals = struct.unpack_from('<' + fmt * ncomp, b, o)
        out.append(vals if ncomp > 1 else vals[0])
    return out


def read_parts(name):
    j, b = read_glb(os.path.join(SRC, name + '.glb'))
    parts = []
    for n in j['nodes']:
        if 'mesh' not in n:
            continue
        assert 'translation' not in n and 'rotation' not in n and 'scale' not in n and 'matrix' not in n, name
        mesh = j['meshes'][n['mesh']]
        for p in mesh['primitives']:
            assert p.get('mode', 4) == 4
            pos = accessor(j, b, p['attributes']['POSITION'])
            nrm = accessor(j, b, p['attributes']['NORMAL']) if 'NORMAL' in p['attributes'] else None
            if 'indices' in p:
                idx = accessor(j, b, p['indices'])
            else:
                idx = list(range(len(pos)))
            parts.append({'mat': n.get('name') or 'Metal', 'pos': pos, 'nrm': nrm, 'idx': idx})
    return parts


def write_nfm(path, parts):
    """parts: [{mat, pos:[(x,y,z)], nrm:[(x,y,z)], idx:[i]}] already in game space (metres)."""
    n = len(parts)
    head = bytearray()
    head += b'NFM1'
    head += struct.pack('<H', n)
    datas = []
    for p in parts:
        mb = p['mat'].encode('ascii')[:60]
        v = len(p['pos'])
        t = len(p['idx']) // 3
        assert v < 65536
        mn = [min(c[k] for c in p['pos']) for k in range(3)]
        mx = [max(c[k] for c in p['pos']) for k in range(3)]
        head += struct.pack('<B', len(mb)) + mb + struct.pack('<HII', v, t, 0)[:0]
        head += struct.pack('<HI', v, t)
        head += struct.pack('<ffffff', mn[0], mn[1], mn[2], mx[0], mx[1], mx[2])
        # quantize
        rng = [max(1e-6, mx[k] - mn[k]) for k in range(3)]
        q = bytearray()
        for c in p['pos']:
            for k in range(3):
                val = int(round((c[k] - mn[k]) / rng[k] * 65535.0)) - 32768
                val = max(-32768, min(32767, val))
                q += struct.pack('<h', val)
        nb = bytearray()
        for nr in p['nrm']:
            L = math.sqrt(nr[0] ** 2 + nr[1] ** 2 + nr[2] ** 2) or 1.0
            for k in range(3):
                nb += struct.pack('<b', max(-127, min(127, int(round(nr[k] / L * 127.0)))))
        ib = bytearray()
        for ii in p['idx']:
            ib += struct.pack('<H', ii)
        datas.append((bytes(q), bytes(nb), bytes(ib)))
    buf = bytearray(head)
    while len(buf) % 4:
        buf += b'\x00'
    for q, nb, ib in datas:
        buf += q
        while len(buf) % 4:
            buf += b'\x00'
        buf += nb
        while len(buf) % 4:
            buf += b'\x00'
        buf += ib
        while len(buf) % 4:
            buf += b'\x00'
    open(path, 'wb').write(buf)
    return len(buf)


def rotate_n(v):
    return (v[2], v[1], -v[0])


def bake_gun(name, cat, rear, s):
    parts = read_parts(name)
    xs = [c[0] for p in parts for c in p['pos']]
    ys = [c[1] for p in parts for c in p['pos']]
    mnx, mxx = min(xs), max(xs)
    raw_len = mxx - mnx
    # barrel tip: centroid of the last 1.5% of the length
    tip = [c for p in parts for c in p['pos'] if c[0] >= mxx - 0.015 * raw_len]
    my = sum(c[1] for c in tip) / len(tip)
    mz = sum(c[2] for c in tip) / len(tip)
    x0 = mnx + rear * raw_len
    y0 = my
    z0 = mz
    out_parts = []
    for p in parts:
        pos = [((c[2] - z0) * s, (c[1] - y0) * s, -(c[0] - x0) * s) for c in p['pos']]
        nrm = [rotate_n(c) for c in p['nrm']] if p['nrm'] else [(0.0, 1.0, 0.0)] * len(pos)
        out_parts.append({'mat': p['mat'], 'pos': pos, 'nrm': nrm, 'idx': p['idx']})
    size = write_nfm(os.path.join(OUT, name + '.nfm'), out_parts)
    ys2 = [c[1] for p in out_parts for c in p['pos']]
    zs2 = [c[2] for p in out_parts for c in p['pos']]
    xs2 = [c[0] for p in out_parts for c in p['pos']]
    blen = raw_len * s
    front = (mxx - x0) * s
    # scope mount: top of the receiver, slightly forward of the grip
    scope_z = -0.16 * blen
    zone = [c[1] for p in out_parts for c in p['pos'] if scope_z - 0.085 * blen <= c[2] <= scope_z + 0.085 * blen]
    top_y = max(zone) if zone else max(ys2)
    # built-in scope lens height (snipers): mean y of the Glass mesh, if any
    glass = [c[1] for p in out_parts if p['mat'] == 'Glass' for c in p['pos']]
    eye_y = (sum(glass) / len(glass)) if glass else None
    info = {
        'len': round(blen, 4), 'front': round(front, 4),
        'muzzleZ': round(-front, 4),
        'topY': round(top_y, 4), 'scopeZ': round(scope_z, 4),
        'minY': round(min(ys2), 4), 'maxY': round(max(ys2), 4),
        'minZ': round(min(zs2), 4), 'maxZ': round(max(zs2), 4),
        'halfW': round(max(abs(min(xs2)), abs(max(xs2))), 4),
        'tris': sum(len(p['idx']) // 3 for p in out_parts),
        'bytes': size,
        'mats': sorted(set(p['mat'] for p in out_parts)),
    }
    if eye_y is not None:
        info['eyeY'] = round(eye_y, 4)
    return info


def bake_scope(name, s):
    parts = read_parts(name)
    xs = [c[0] for p in parts for c in p['pos']]
    ys = [c[1] for p in parts for c in p['pos']]
    zs = [c[2] for p in parts for c in p['pos']]
    x0 = (min(xs) + max(xs)) / 2
    z0 = (min(zs) + max(zs)) / 2
    y0 = min(ys)
    out_parts = []
    for p in parts:
        pos = [((c[2] - z0) * s, (c[1] - y0) * s, -(c[0] - x0) * s) for c in p['pos']]
        nrm = [rotate_n(c) for c in p['nrm']] if p['nrm'] else [(0.0, 1.0, 0.0)] * len(pos)
        out_parts.append({'mat': p['mat'], 'pos': pos, 'nrm': nrm, 'idx': p['idx']})
    size = write_nfm(os.path.join(OUT, name + '.nfm'), out_parts)
    glass = [c[1] for p in out_parts if p['mat'] == 'Glass' for c in p['pos']]
    ys2 = [c[1] for p in out_parts for c in p['pos']]
    info = {
        'scope': True,
        'len': round((max(xs) - min(xs)) * s, 4),
        'eyeY': round(sum(glass) / len(glass), 4) if glass else round(max(ys2) * 0.6, 4),
        'maxY': round(max(ys2), 4),
        'tris': sum(len(p['idx']) // 3 for p in out_parts),
        'bytes': size,
        'mats': sorted(set(p['mat'] for p in out_parts)),
    }
    return info


def main():
    os.makedirs(OUT, exist_ok=True)
    # raw lengths per category for the median scale
    raw = {}
    for name, (cat, rear) in GUNS.items():
        parts = read_parts(name)
        xs = [c[0] for p in parts for c in p['pos']]
        raw[name] = max(xs) - min(xs)
    cats = {}
    for name, (cat, _) in GUNS.items():
        cats.setdefault(cat, []).append(raw[name])
    scale = {}
    for cat, lens in cats.items():
        lens = sorted(lens)
        med = lens[len(lens) // 2]
        scale[cat] = CAT_LEN[cat] / med
        print(f'{cat:8s} median raw {med:.2f} -> scale {scale[cat]:.4f}')
    out = {}
    total = 0
    for name in sorted(GUNS):
        cat, rear = GUNS[name]
        info = bake_gun(name, cat, rear, scale[cat])
        out[name] = info
        total += info['bytes']
    for name, tlen in SCOPES.items():
        parts = read_parts(name)
        xs = [c[0] for p in parts for c in p['pos']]
        s = tlen / (max(xs) - min(xs))
        info = bake_scope(name, s)
        out[name] = info
        total += info['bytes']
    lines = [
        '// Generated by tools/bake_guns.py from the Quaternius 50+ LowPoly Guns pack (CC0 1.0).',
        '// Model space: barrel along -Z, up +Y, origin on the bore line at the grip.',
        '// Do not edit by hand: re-run the bake script instead.',
        'export const PACK_MODELS = {',
    ]
    for name in sorted(out):
        lines.append(f"  '{name}': {json.dumps(out[name], separators=(',', ':'))},")
    lines.append('};')
    lines.append('')
    lines.append("export const PACK_MODEL_NAMES = Object.keys(PACK_MODELS);")
    lines.append('')
    open(DATA_JS, 'w').write('\n'.join(lines))
    print(f'{len(out)} models, {total / 1024:.0f} KB total, wrote {os.path.relpath(DATA_JS, ROOT)}')


if __name__ == '__main__':
    main()
