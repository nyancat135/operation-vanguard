#!/usr/bin/env python3
"""Voxelise imported Sketchfab glTF maps into Operation Nightfall collision grids.

World transform per map: world = (raw - centerXZ) * scale, y = (rawY - groundY) * scale.
Grid: 112 x 112 m (half 56), 0.5 m cells, top heights clipped to 3 m, 1 m border walls are
added by the game's setupGrid(). Cells with no floor geometry are blocked so the player
cannot walk off a floating island.
"""
import json, struct, math, collections, random, sys, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Works both from nightfall_web/tools and from a workspace-level tools/ copy.
PROJECT = ROOT if os.path.basename(ROOT) == 'nightfall_web' else os.path.join(ROOT, 'nightfall_web')
MODELS = os.path.join(ROOT, 'models_raw')
if not os.path.isdir(MODELS):
    MODELS = os.path.join(ROOT, '..', 'models_raw')
HALF = 56.0
CELL = 0.5
# Walkability thresholds are doubled with the 2x world scale so ramps and
# raised floors stay walkable at the new size.
VOX_STEP = 0.70
VOX_FLOOR_MIN = -0.70
VOX_FLOOR_MAX = 2.40
NX = NY = int(HALF * 2 / CELL)


def mul(a, b):
    return [sum(a[i * 4 + k] * b[k * 4 + j] for k in range(4)) for i in range(4) for j in range(4)]


def nm(n):
    if 'matrix' in n:
        return n['matrix']
    t = n.get('translation', [0, 0, 0]); x, y, z, w = n.get('rotation', [0, 0, 0, 1]); s = n.get('scale', [1, 1, 1])
    R = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
         2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
         2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
         0, 0, 0, 1]
    S = [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1]
    T = [1, 0, 0, t[0], 0, 1, 0, t[1], 0, 0, 1, t[2], 0, 0, 0, 1]
    return mul(T, mul(R, S))


def xf(m, p):
    x, y, z = p
    return (m[0] * x + m[4] * y + m[8] * z + m[12],
            m[1] * x + m[5] * y + m[9] * z + m[13],
            m[2] * x + m[6] * y + m[10] * z + m[14])


def read_gltf(path):
    base = os.path.dirname(path)
    g = json.load(open(path)); bufs = [open(os.path.join(base, b['uri']), 'rb').read() for b in g['buffers']]

    def acc(i):
        a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]; data = bufs[bv.get('buffer', 0)]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride', 0)
        comp = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}[a['componentType']]
        ncomp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        step = stride or comp[1] * ncomp
        out = []
        for k in range(a['count']):
            vals = struct.unpack_from('<' + comp[0] * ncomp, data, off + k * step)
            out.append(vals if ncomp > 1 else vals[0])
        return out

    tris = []; nodes = g['nodes']; meshes = g['meshes']

    def walk(i, pm):
        n = nodes[i]; m = mul(pm, nm(n))
        if 'mesh' in n:
            for pr in meshes[n['mesh']]['primitives']:
                if pr.get('mode', 4) != 4:
                    continue
                pos = acc(pr['attributes']['POSITION'])
                idx = acc(pr['indices']) if 'indices' in pr else list(range(len(pos)))
                for k in range(0, len(idx) - 2, 3):
                    tris.append((xf(m, pos[idx[k]]), xf(m, pos[idx[k + 1]]), xf(m, pos[idx[k + 2]])))
        for c in n.get('children', []):
            walk(c, m)

    I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    for r in g['scenes'][g.get('scene', 0)]['nodes']:
        walk(r, I)
    return tris


def voxelise(tris, scale, center_x, center_z, ground_y):
    top = [0.0] * (NX * NY)
    floor = [False] * (NX * NY)
    def w(p):
        return ((p[0] - center_x) * scale, (p[1] - ground_y) * scale, (p[2] - center_z) * scale)
    for ta, tb, tc in tris:
        a = w(ta); b = w(tb); c = w(tc)
        # cell range from xz bbox
        minx = min(a[0], b[0], c[0]); maxx = max(a[0], b[0], c[0])
        minz = min(a[2], b[2], c[2]); maxz = max(a[2], b[2], c[2])
        if maxx < -HALF or minx > HALF or maxz < -HALF or minz > HALF:
            continue
        ix0 = max(0, int(math.floor((minx + HALF) / CELL))); ix1 = min(NX - 1, int(math.floor((maxx + HALF) / CELL)))
        iz0 = max(0, int(math.floor((minz + HALF) / CELL))); iz1 = min(NY - 1, int(math.floor((maxz + HALF) / CELL)))
        den = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2])
        if abs(den) < 1e-9:
            continue
        inv = 1.0 / den
        ymin = min(a[1], b[1], c[1]); ymax = max(a[1], b[1], c[1])
        for iz in range(iz0, iz1 + 1):
            pz = -HALF + (iz + 0.5) * CELL
            for ix in range(ix0, ix1 + 1):
                px = -HALF + (ix + 0.5) * CELL
                u = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) * inv
                v = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) * inv
                ww = 1 - u - v
                if u < -1e-6 or v < -1e-6 or ww < -1e-6:
                    continue
                y = u * a[1] + v * b[1] + ww * c[1]
                i = iz * NX + ix
                if y >= VOX_FLOOR_MIN and y <= VOX_FLOOR_MAX:
                    floor[i] = True
                if y > top[i]:
                    top[i] = y
    blocked = [False] * (NX * NY)
    top_clip = [0.0] * (NX * NY)
    for i in range(NX * NY):
        if not floor[i]:
            blocked[i] = True
        elif top[i] > VOX_STEP:
            blocked[i] = True
            top_clip[i] = min(3.0, top[i])
    # 1 m border ring, as the game adds
    band = 2
    for iz in range(NY):
        for ix in range(NX):
            if ix < band or ix >= NX - band or iz < band or iz >= NY - band:
                i = iz * NX + ix
                blocked[i] = True
                top_clip[i] = max(top_clip[i], 9.0)
    return blocked, top_clip, floor


def free_cell_map(blocked):
    free = [not b for b in blocked]
    # player radius clearance: all 3x3 cells around must be free
    clear = [False] * (NX * NY)
    for iz in range(1, NY - 1):
        for ix in range(1, NX - 1):
            ok = True
            for dz in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if not free[(iz + dz) * NX + ix + dx]:
                        ok = False; break
                if not ok: break
            clear[iz * NX + ix] = ok
    return clear


def components(clear):
    comp = [-1] * (NX * NY); sizes = []
    for iz in range(1, NY - 1):
        for ix in range(1, NX - 1):
            i = iz * NX + ix
            if not clear[i] or comp[i] != -1:
                continue
            cid = len(sizes); n = 0; q = collections.deque([(ix, iz)]); comp[i] = cid
            while q:
                x, z = q.popleft(); n += 1
                for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    j = (z + dz) * NX + x + dx
                    if clear[j] and comp[j] == -1:
                        comp[j] = cid; q.append((x + dx, z + dz))
            sizes.append(n)
    return comp, sizes


def ascii_map(blocked, clear, comp, main_id):
    chars = []
    step = 2  # 1 m
    for iz in range(0, NY, step):
        row = ''
        for ix in range(0, NX, step):
            i = iz * NX + ix
            if blocked[i]:
                row += '#'
            elif comp[i] == main_id:
                row += '.'
            elif clear[i]:
                row += 'o'
            else:
                row += ' '
        chars.append(row)
    return '\n'.join(chars)


def cell_xy(ix, iz):
    return (-HALF + (ix + 0.5) * CELL, -HALF + (iz + 0.5) * CELL)


def cell_of(x, z):
    return int((x + HALF) / CELL), int((z + HALF) / CELL)


def snap_point(clear, comp, main_id, x, z, max_r=48):
    """Return (x, z, moved): snap a point to the nearest cell in the main walkable component."""
    ix, iz = cell_of(x, z)
    if 0 <= ix < NX and 0 <= iz < NY:
        i = iz * NX + ix
        if clear[i] and comp[i] == main_id:
            return x, z, False
    best = None
    for r in range(1, max_r + 1):
        for dz in range(-r, r + 1):
            for dx in range(-r, r + 1):
                if max(abs(dx), abs(dz)) != r:
                    continue
                jx, jz = ix + dx, iz + dz
                if jx < 0 or jz < 0 or jx >= NX or jz >= NY:
                    continue
                j = jz * NX + jx
                if clear[j] and comp[j] == main_id:
                    px, pz = cell_xy(jx, jz)
                    d = (px - x) ** 2 + (pz - z) ** 2
                    if best is None or d < best[0]:
                        best = (d, px, pz)
        if best is not None:
            return best[1], best[2], True
    return x, z, False


def bfs_dist(clear, comp, main_id, sx, sz):
    dist = [-1] * (NX * NY); six, siz = cell_of(sx, sz)
    si = siz * NX + six
    if not clear[si] or comp[si] != main_id:
        return None
    dist[si] = 0; q = collections.deque([(six, siz)])
    while q:
        x, z = q.popleft(); d = dist[z * NX + x]
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            j = (z + dz) * NX + x + dx
            if clear[j] and comp[j] == main_id and dist[j] == -1:
                dist[j] = d + 1; q.append((x + dx, z + dz))
    return dist


GAMEPLAY = {
    'resoforge': dict(
        scale=2.6, center_x=0.0, center_z=0.0, ground_y=0.0,
        spawn=dict(x=7.75, z=-20.25),
        enemySpawns=[
            dict(x=9.75, z=-3.25, patrol=[[9.75, -3.25], [8.75, -7.25], [6.25, -4.25]]),
            dict(x=-9.25, z=-1.25, patrol=[[-9.25, -1.25], [-8.75, -5.75], [-6.75, -3.25]]),
            dict(x=-0.75, z=-10.75, patrol=[[-0.75, -10.75], [-3.75, -12.75], [-1.25, -15.25]]),
            dict(x=8.75, z=-11.75, patrol=[[8.75, -11.75], [9.75, -16.25], [8.25, -7.25]]),
            dict(x=-5.75, z=-15.25, patrol=[[-5.75, -15.25], [-5.25, -20.25], [-7.75, -12.75]]),
            dict(x=3.75, z=-15.25, patrol=[[3.75, -15.25], [3.25, -20.25], [1.25, -17.75]]),
            dict(x=-0.75, z=-19.75, patrol=[[-0.75, -19.75], [-5.25, -20.25], [3.25, -20.25]]),
            dict(x=2.25, z=-4.25, patrol=[[2.25, -4.25], [6.25, -4.25], [-0.75, -6.75]]),
        ],
        blueSpawns=[[7.75, -20.25], [3.25, -20.25], [-5.25, -20.25]],
        redSpawns=[[9.75, -3.25], [-9.25, -1.25], [8.25, -7.25]],
        flags=[dict(id='A', x=8.75, z=-11.75), dict(id='B', x=2.25, z=-4.25), dict(id='C', x=-5.75, z=-15.25)],
        pickups=[dict(x=3.75, z=-15.25, def_=1), dict(x=6.25, z=-4.25, def_=2), dict(x=-5.25, z=-9.75, def_=3), dict(x=-3.75, z=-12.75, def_=4), dict(x=-4.25, z=-5.25, def_=0)],
    ),
    'industrial': dict(
        scale=0.32, center_x=8.36, center_z=-4.35, ground_y=1.0,
        spawn=dict(x=21.25, z=20.25),
        enemySpawns=[
            dict(x=0.75, z=4.25, patrol=[[0.75, 4.25], [8.75, 1.25], [1.75, 11.75]]),
            dict(x=-13.75, z=5.75, patrol=[[-13.75, 5.75], [-17.25, -0.75], [-6.75, 0.75]]),
            dict(x=16.75, z=5.25, patrol=[[16.75, 5.25], [15.25, -4.75], [8.75, 1.25]]),
            dict(x=-8.25, z=-7.25, patrol=[[-8.25, -7.25], [-6.75, 0.75], [-16.75, -11.75]]),
            dict(x=4.25, z=-17.75, patrol=[[4.25, -17.75], [12.75, -21.25], [-10.25, -15.75]]),
            dict(x=-10.25, z=-15.75, patrol=[[-10.25, -15.75], [-16.75, -11.75], [-8.25, -7.25]]),
            dict(x=8.25, z=15.75, patrol=[[8.25, 15.75], [1.75, 11.75], [-5.75, 11.75]]),
            dict(x=-5.75, z=11.75, patrol=[[-5.75, 11.75], [-3.75, 21.25], [1.75, 11.75]]),
            dict(x=-17.75, z=-19.25, patrol=[[-17.75, -19.25], [-10.25, -15.75], [-13.75, 5.75]]),
            dict(x=23.75, z=-9.25, patrol=[[23.75, -9.25], [15.25, -4.75], [23.75, -0.25]]),
        ],
        blueSpawns=[[21.25, 20.25], [24.25, 11.25], [8.25, 15.75]],
        redSpawns=[[-21.25, 17.75], [-17.75, -19.25], [-22.75, -6.25]],
        flags=[dict(id='A', x=0.75, z=4.25), dict(id='B', x=16.75, z=5.25), dict(id='C', x=-10.25, z=-15.75)],
        pickups=[dict(x=4.25, z=-17.75, def_=1), dict(x=8.75, z=1.25, def_=2), dict(x=-13.75, z=5.75, def_=3), dict(x=15.25, z=-4.75, def_=4), dict(x=-6.75, z=0.75, def_=0), dict(x=1.75, z=11.75, def_=2)],
    ),
    # Fps Tdm Map by Riyan. Raw map is 66 x 82 units; at 0.6 it fits the 56 m grid.
    'tdm': dict(
        scale=0.6, center_x=0.0, center_z=0.0, ground_y=0.0,
        spawn=dict(x=0.0, z=20.25),
        enemySpawns=[
            dict(x=0.0, z=-20.25, patrol=[[0.0, -20.25], [-10.25, -20.25], [0.0, -20.25]]),
            dict(x=10.25, z=-20.25, patrol=[[10.25, -20.25], [0.0, -20.25], [10.25, -20.25]]),
            dict(x=0.0, z=-12.25, patrol=[[0.0, -12.25], [-5.25, -14.25], [0.0, -12.25]]),
            dict(x=10.25, z=-8.25, patrol=[[10.25, -8.25], [5.25, -14.25], [10.25, -8.25]]),
            dict(x=0.0, z=12.25, patrol=[[0.0, 12.25], [5.25, 14.25], [0.0, 12.25]]),
            dict(x=-10.25, z=8.25, patrol=[[-10.25, 8.25], [-5.25, 14.25], [-10.25, 8.25]]),
            dict(x=14.25, z=14.25, patrol=[[14.25, 14.25], [10.25, 20.25], [14.25, 14.25]]),
            dict(x=-14.25, z=14.25, patrol=[[-14.25, 14.25], [-10.25, 20.25], [-14.25, 14.25]]),
            dict(x=0.0, z=-5.25, patrol=[[0.0, -5.25], [0.0, -12.25], [0.0, -5.25]]),
            dict(x=0.0, z=5.25, patrol=[[0.0, 5.25], [0.0, 12.25], [0.0, 5.25]]),
        ],
        blueSpawns=[[0.0, 20.25], [-10.25, 20.25], [10.25, 20.25]],
        redSpawns=[[0.0, -20.25], [-10.25, -20.25], [10.25, -20.25]],
        flags=[dict(id='A', x=0.0, z=-12.25), dict(id='B', x=10.25, z=8.25), dict(id='C', x=-10.25, z=-8.25)],
        pickups=[dict(x=-10.25, z=8.25, def_=0), dict(x=10.25, z=-8.25, def_=1), dict(x=0.0, z=5.25, def_=2), dict(x=0.0, z=-5.25, def_=3), dict(x=-14.25, z=14.25, def_=4), dict(x=14.25, z=-14.25, def_=2)],
    ),
}

# World scale-up for the v27 map size fix: every imported map is twice as large
# as before, with its collision grid, spawns, flags, pickups and patrols doubled.
WORLD_SCALE = 2.0


def _scale_map(gp):
    k = WORLD_SCALE
    gp['scale'] *= k
    def pt(x, z):
        return x * k, z * k
    gp['spawn'] = dict(x=gp['spawn']['x'] * k, z=gp['spawn']['z'] * k)
    for s in gp['enemySpawns']:
        s['x'] *= k; s['z'] *= k
        s['patrol'] = [[p[0] * k, p[1] * k] for p in s['patrol']]
    gp['blueSpawns'] = [[p[0] * k, p[1] * k] for p in gp['blueSpawns']]
    gp['redSpawns'] = [[p[0] * k, p[1] * k] for p in gp['redSpawns']]
    for f in gp['flags']:
        f['x'] *= k; f['z'] *= k
    for p in gp['pickups']:
        p['x'] *= k; p['z'] *= k
    return gp


for _gp in GAMEPLAY.values():
    _scale_map(_gp)
# Resoforge's playable hall lies on the -Z side of its raw map, so the player
# spawns at the south end looking north (+Z) across the enlarged warehouse.
GAMEPLAY['resoforge']['spawn']['yaw'] = math.pi
# Slight step forward so the third-person camera sits inside the hall, not in the south wall.
GAMEPLAY['resoforge']['spawn']['z'] = -35.0

SOURCES = {
    'resoforge': 'models_raw/map-resoforge/scene.gltf',
    'industrial': 'models_raw/industrial-zone/scene.gltf',
    'tdm': 'models_raw/fps-tdm-map/scene.gltf',
}


def main():
    import base64
    out = []
    for name, gp in GAMEPLAY.items():
        tris = read_gltf(os.path.join(MODELS, os.path.basename(os.path.dirname(SOURCES[name])), 'scene.gltf'))
        blocked, top, floor = voxelise(tris, gp['scale'], gp['center_x'], gp['center_z'], gp['ground_y'])
        clear = free_cell_map(blocked)
        comp, sizes = components(clear)
        main_id = max(range(len(sizes)), key=lambda i: sizes[i])
        def is_clear(x, z):
            ix, iz = cell_of(x, z)
            if ix < 0 or iz < 0 or ix >= NX or iz >= NY:
                return False
            i = iz * NX + ix
            return clear[i] and comp[i] == main_id
        bad = []
        moved = []

        def snap_xy(label, x, z):
            nx_, nz_, ch = snap_point(clear, comp, main_id, x, z)
            if ch:
                moved.append((label, round(x, 2), round(z, 2), round(nx_, 2), round(nz_, 2)))
            if not is_clear(nx_, nz_):
                bad.append((label, nx_, nz_))
            return nx_, nz_

        gp['spawn']['x'], gp['spawn']['z'] = snap_xy('spawn', gp['spawn']['x'], gp['spawn']['z'])
        for i, s in enumerate(gp['enemySpawns']):
            s['x'], s['z'] = snap_xy(f'enemy{i}', s['x'], s['z'])
            for j, p in enumerate(s['patrol']):
                p[0], p[1] = snap_xy(f'enemy{i}.patrol{j}', p[0], p[1])
        for i, p in enumerate(gp['blueSpawns']):
            p[0], p[1] = snap_xy(f'blue{i}', p[0], p[1])
        for i, p in enumerate(gp['redSpawns']):
            p[0], p[1] = snap_xy(f'red{i}', p[0], p[1])
        for f in gp['flags']:
            f['x'], f['z'] = snap_xy(f'flag{f["id"]}', f['x'], f['z'])
        for i, p in enumerate(gp['pickups']):
            p['x'], p['z'] = snap_xy(f'pickup{i}', p['x'], p['z'])
        if moved:
            print('snapped points on', name, moved)
        if bad:
            print('WARNING not clear on', name, bad)
        # flip Z so grid rows follow the game's -z convention
        top_eng = [0] * (NX * NY)
        blocked_eng = ['0'] * (NX * NY)
        for iz in range(NY):
            iy = NY - 1 - iz
            for ix in range(NX):
                i = iz * NX + ix
                j = iy * NX + ix
                top_eng[j] = min(300, round(top[i] * 100))
                blocked_eng[j] = '1' if blocked[i] else '0'
        out.append((name, dict(gp=gp, top_eng=top_eng, blocked_eng=''.join(blocked_eng), bad=bad)))
        print(name, 'clear', sum(clear), 'component', sizes[main_id], 'bad points', len(bad))

    def js_json(v):
        return json.dumps(v, separators=(',', ':'))

    js = "// Generated by tools/build_imported_maps.py from the Sketchfab glTF maps. Do not edit by hand.\n"
    js += "// Grid rows follow the game convention: y0 = -56 maps to +z = 56 (row index grows as z drops).\n"
    js += "export const IMPORTED_MAP_IDS = ['resoforge', 'industrial', 'tdm'];\n"
    js += "export const IMPORTED_MAPS = {\n"
    for name, d in out:
        gp = d['gp']
        # strip helper def_ -> def
        gp2 = json.loads(js_json(gp))
        for p in gp2['pickups']:
            p['def'] = p.pop('def_')
        meta = {
            'id': name,
            'scale': gp2['scale'], 'centerX': gp2['center_x'], 'centerZ': gp2['center_z'], 'groundY': gp2['ground_y'],
            'spawn': gp2['spawn'], 'enemySpawns': gp2['enemySpawns'],
            'blueSpawns': gp2['blueSpawns'], 'redSpawns': gp2['redSpawns'],
            'flags': gp2['flags'], 'pickups': gp2['pickups'],
        }
        grid = {
            'version': 2, 'cell': CELL, 'x0': -HALF, 'y0': -HALF, 'nx': NX, 'ny': NY,
            'ground': [0] * (NX * NY),
            'spawn': [gp2['spawn']['x'], 0, -gp2['spawn']['z']],
            'spawnYaw': gp2['spawn'].get('yaw', 0.0),
            'bounds': [-HALF, HALF, -HALF, HALF],
            'top': d['top_eng'], 'blocked': d['blocked_eng'],
        }
        js += f"  {name}: {{\n"
        js += f"    meta: {js_json(meta)},\n"
        js += f"    grid: {js_json(grid)},\n"
        js += "  },\n"
    js += "};\n"
    dest = os.path.join(PROJECT, 'src/importedMapData.js')
    open(dest, 'w').write(js)
    print('wrote', dest, len(js), 'bytes')

if __name__ == '__main__':
    main()
