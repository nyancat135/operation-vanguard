#!/usr/bin/env python3
"""Bake compact character GLBs for Operation Nightfall.

Sources (tools/quaternius_chars/, all CC0 by Quaternius):
  men_swat.gltf       Ultimate Modular Men - Swat (male soldier)
  women_soldier.gltf  Ultimate Modular Women - Soldier (female soldier)
  zombie_basic.gltf / zombie_chubby.gltf / zombie_arm.gltf  Zombie Apocalypse Kit

Animation source: tools/operator_source.glb (the old operator GLB, 36 clips on a
Mixamo-style rig).  The clips are retargeted onto the Quaternius soldier rig with
world-space rotation deltas and world-space position deltas, so every clip the
game already uses (Idle, Walk, Run, Jump, Death, Pick Up, Punch, Fight Idle and
all emotes) keeps working on the new models.

Zombie GLBs are converted from the Quaternius glTF files as-is; their own clip
names are kept and the game's clip names (Fight Idle, Pick Up) are added as
aliases.

Outputs (public/assets/chars/):
  soldier_m.glb, soldier_f.glb, zombie_a.glb, zombie_b.glb, zombie_c.glb
"""
import base64
import json
import math
import os
import struct

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'tools', 'quaternius_chars')
OUT = os.path.join(ROOT, 'public', 'assets', 'chars')
OLD = os.path.join(ROOT, 'tools', 'operator_source.glb')

ROT_TOL = math.radians(0.8)     # max rotation error of a dropped key
TRANS_TOL = 0.0012               # max translation error (m) of a dropped key
POS_SCALE = 1.0                  # old clip motion scale for the new models


# ----------------------------------------------------------------------------
# Quaternion helpers (x, y, z, w)
# ----------------------------------------------------------------------------
def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz)


def qconj(q):
    return (-q[0], -q[1], -q[2], q[3])


def qnorm(q):
    l = math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) or 1.0
    return (q[0] / l, q[1] / l, q[2] / l, q[3] / l)


def qrot(q, v):
    x, y, z, w = q
    vx, vy, vz = v
    tx = 2 * (y * vz - z * vy)
    ty = 2 * (z * vx - x * vz)
    tz = 2 * (x * vy - y * vx)
    return (vx + w * tx + (y * tz - z * ty),
            vy + w * ty + (z * tx - x * tz),
            vz + w * tz + (x * ty - y * tx))


def qslerp(a, b, t):
    d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
    if d < 0:
        b = (-b[0], -b[1], -b[2], -b[3])
        d = -d
    if d > 0.9995:
        return qnorm((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t,
                      a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t))
    th = math.acos(max(-1.0, min(1.0, d)))
    s = math.sin(th)
    wa = math.sin((1 - t) * th) / s
    wb = math.sin(t * th) / s
    return qnorm((a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb,
                  a[2] * wa + b[2] * wb, a[3] * wa + b[3] * wb))


def q_from_mat(m):
    """3x3 rotation matrix (rows) -> quaternion."""
    tr = m[0][0] + m[1][1] + m[2][2]
    if tr > 0:
        s = math.sqrt(tr + 1.0) * 2
        w = 0.25 * s
        x = (m[2][1] - m[1][2]) / s
        y = (m[0][2] - m[2][0]) / s
        z = (m[1][0] - m[0][1]) / s
    elif m[0][0] > m[1][1] and m[0][0] > m[2][2]:
        s = math.sqrt(1.0 + m[0][0] - m[1][1] - m[2][2]) * 2
        w = (m[2][1] - m[1][2]) / s
        x = 0.25 * s
        y = (m[0][1] + m[1][0]) / s
        z = (m[0][2] + m[2][0]) / s
    elif m[1][1] > m[2][2]:
        s = math.sqrt(1.0 + m[1][1] - m[0][0] - m[2][2]) * 2
        w = (m[0][2] - m[2][0]) / s
        x = (m[0][1] + m[1][0]) / s
        y = 0.25 * s
        z = (m[1][2] + m[2][1]) / s
    else:
        s = math.sqrt(1.0 + m[2][2] - m[0][0] - m[1][1]) * 2
        w = (m[1][0] - m[0][1]) / s
        x = (m[0][2] + m[2][0]) / s
        y = (m[1][2] + m[2][1]) / s
        z = 0.25 * s
    return qnorm((x, y, z, w))


def mat_mul(a, b):
    return [[sum(a[r][k] * b[k][c] for k in range(4)) for c in range(4)] for r in range(4)]


def mat_inv(m):
    R = [[m[r][c] for c in range(3)] for r in range(3)]
    t = [m[r][3] for r in range(3)]
    Rt = [[R[c][r] for c in range(3)] for r in range(3)]
    nt = [-sum(Rt[r][c] * t[c] for c in range(3)) for r in range(3)]
    return [Rt[r] + [nt[r]] for r in range(3)] + [[0, 0, 0, 1]]


# ----------------------------------------------------------------------------
# File helpers
# ----------------------------------------------------------------------------
def load_gltf(path):
    j = json.load(open(path))
    uri = j['buffers'][0]['uri']
    b = base64.b64decode(uri.split(',', 1)[1])
    return j, b


def load_glb(path):
    d = open(path, 'rb').read()
    assert d[:4] == b'glTF'
    off = 12
    j = None
    b = b''
    while off < len(d):
        clen, ct = struct.unpack_from('<II', d, off)
        chunk = d[off + 8: off + 8 + clen]
        if ct == 0x4E4F534A:
            j = json.loads(chunk)
        elif ct == 0x004E4942:
            b = chunk
        off += 8 + clen + ((4 - clen % 4) % 4 if False else 0)
        # chunks are already 4-byte aligned in valid GLBs
        if clen % 4:
            off += 4 - clen % 4
    return j, b


COMP = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def accessor_rows(j, b, idx):
    a = j['accessors'][idx]
    bv = j['bufferViews'][a['bufferView']]
    fmt, sz = COMP[a['componentType']]
    n = NCOMP[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', sz * n)
    rows = []
    for i in range(a['count']):
        rows.append(struct.unpack_from('<' + fmt * n, b, off + i * stride))
    return rows


def accessor_floats(j, b, idx):
    return [r[0] for r in accessor_rows(j, b, idx)]


class Packer:
    """Builds a fresh compact buffer + accessor list for the output GLB."""

    def __init__(self, j, b):
        self.old_j = j
        self.old_b = b
        self.buf = bytearray()
        self.views = []
        self.accessors = []

    def add_raw(self, data, target=None):
        while len(self.buf) % 4:
            self.buf.append(0)
        off = len(self.buf)
        self.buf.extend(data)
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target is not None:
            bv['target'] = target
        self.views.append(bv)
        return len(self.views) - 1

    def copy_accessor(self, idx):
        """Copy one of the source accessors (mesh data, skin) into the new buffer."""
        a = self.old_j['accessors'][idx]
        bv = self.old_j['bufferViews'][a['bufferView']]
        fmt, sz = COMP[a['componentType']]
        n = NCOMP[a['type']]
        stride = bv.get('byteStride', sz * n)
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        if stride == sz * n:
            data = bytes(self.old_b[off:off + a['count'] * sz * n])
        else:
            data = bytearray()
            for i in range(a['count']):
                data.extend(self.old_b[off + i * stride: off + i * stride + sz * n])
        view = self.add_raw(data, bv.get('target'))
        na = {k: v for k, v in a.items() if k not in ('bufferView', 'byteOffset', 'byteStride')}
        na['bufferView'] = view
        self.accessors.append(na)
        return len(self.accessors) - 1

    def add_vec3(self, rows, target=None):
        flat = [float(x) for r in rows for x in r]
        data = struct.pack('<' + 'f' * len(flat), *flat)
        view = self.add_raw(data, target)
        mins = [min(r[k] for r in rows) for k in range(3)]
        maxs = [max(r[k] for r in rows) for k in range(3)]
        self.accessors.append({'bufferView': view, 'componentType': 5126, 'count': len(rows), 'type': 'VEC3', 'min': mins, 'max': maxs})
        return len(self.accessors) - 1

    def begin_shared(self):
        """All following add_floats data goes into one shared bufferView."""
        while len(self.buf) % 4:
            self.buf.append(0)
        self.shared_start = len(self.buf)
        self.views.append({'buffer': 0, 'byteOffset': self.shared_start, 'byteLength': 0})
        self.shared_idx = len(self.views) - 1

    def add_floats(self, rows, typ):
        flat = []
        for r in rows:
            if isinstance(r, (int, float)):
                flat.append(float(r))
            else:
                flat.extend(float(x) for x in r)
        data = struct.pack('<' + 'f' * len(flat), *flat)
        while len(self.buf) % 4:
            self.buf.append(0)
        off = len(self.buf) - self.shared_start
        self.buf.extend(data)
        self.views[self.shared_idx]['byteLength'] = len(self.buf) - self.shared_start
        acc = {'bufferView': self.shared_idx, 'byteOffset': off, 'componentType': 5126, 'count': len(rows), 'type': typ}
        self.accessors.append(acc)
        return len(self.accessors) - 1

    def add_custom(self, rows, component_type, typ, target=None, minmax=False):
        """Add an accessor for extra skinned geometry (normals, joints, weights, indices)."""
        fmt = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}[component_type]
        flat = []
        for r in rows:
            if isinstance(r, (int, float)):
                flat.append(r)
            else:
                flat.extend(r)
        if fmt == 'f':
            data = struct.pack('<%df' % len(flat), *[float(v) for v in flat])
        else:
            data = struct.pack('<%d%s' % (len(flat), fmt), *[int(v) for v in flat])
        view = self.add_raw(data, target)
        acc = {'bufferView': view, 'componentType': component_type, 'count': len(rows), 'type': typ}
        if minmax:
            n = NCOMP[typ]
            acc['min'] = [min(r[k] for r in rows) for k in range(n)]
            acc['max'] = [max(r[k] for r in rows) for k in range(n)]
        self.accessors.append(acc)
        return len(self.accessors) - 1


def repack_mesh(j, b, packer, drop_attrs=('TEXCOORD_0',), xform=None):
    """Copy the meshes / materials / skin actually used into a compact layout.
    xform(pos, normal) can reshape the bind-pose vertices (used to widen the soldiers)."""
    nodes = j['nodes']
    old_meshes = j['meshes']
    old_mats = j.get('materials', [])
    mat_remap = {}
    new_mats = []
    mesh_remap = {}
    new_meshes = []
    for ni, n in enumerate(nodes):
        if 'mesh' not in n:
            continue
        mi = n['mesh']
        if mi in mesh_remap:
            n['mesh'] = mesh_remap[mi]
            continue
        m = old_meshes[mi]
        prims = []
        for prim in m['primitives']:
            attrs = {}
            for k, ai in prim['attributes'].items():
                if k in drop_attrs:
                    continue
                if k == 'POSITION' and xform is not None:
                    pos = accessor_rows(j, b, ai)
                    nrm = accessor_rows(j, b, prim['attributes']['NORMAL']) if 'NORMAL' in prim['attributes'] else None
                    newp = [xform(p, nrm[i] if nrm else (0.0, 1.0, 0.0)) for i, p in enumerate(pos)]
                    attrs[k] = packer.add_vec3(newp)
                else:
                    attrs[k] = packer.copy_accessor(ai)
            np = {'attributes': attrs}
            if 'indices' in prim:
                np['indices'] = packer.copy_accessor(prim['indices'])
            if 'material' in prim:
                omi = prim['material']
                if omi not in mat_remap:
                    mat_remap[omi] = len(new_mats)
                    new_mats.append(old_mats[omi])
                np['material'] = mat_remap[omi]
            if 'mode' in prim:
                np['mode'] = prim['mode']
            prims.append(np)
        new_meshes.append({'name': m.get('name', f'mesh{mi}'), 'primitives': prims})
        mesh_remap[mi] = len(new_meshes) - 1
        n['mesh'] = mesh_remap[mi]
    j['meshes'] = new_meshes
    j['materials'] = new_mats
    j.pop('textures', None)
    j.pop('images', None)
    j.pop('samplers', None)
    for sk in j.get('skins', []):
        if 'inverseBindMatrices' in sk:
            sk['inverseBindMatrices'] = packer.copy_accessor(sk['inverseBindMatrices'])
    j.pop('animations', None)


def write_glb(path, j, b):
    while len(b) % 4:
        b.append(0)
    j['buffers'] = [{'byteLength': len(b)}]
    js = json.dumps(j, separators=(',', ':')).encode('utf-8')
    while len(js) % 4:
        js += b' '
    total = 12 + 8 + len(js) + 8 + len(b)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A))
        f.write(js)
        f.write(struct.pack('<II', len(b), 0x004E4942))
        f.write(bytes(b))


# ----------------------------------------------------------------------------
# Old animation source
# ----------------------------------------------------------------------------
class OldRig:
    def __init__(self):
        self.j, self.b = load_glb(OLD)
        nodes = self.j['nodes']
        self.names = [n.get('name', '') for n in nodes]
        self.parent = {}
        for i, n in enumerate(nodes):
            for c in n.get('children', []):
                self.parent[c] = i
        self.joints = self.j['skins'][0]['joints']
        self.order = []
        seen = set()

        def walk(i):
            if i in seen:
                return
            seen.add(i)
            if i in self.parent:
                walk(self.parent[i])
            self.order.append(i)

        for ji in self.joints:
            walk(ji)
        self.idx_by_name = {self.names[i].split(':')[-1]: i for i in self.joints}
        # rest local transforms (all identity rotations in this file)
        self.rest_t = {}
        self.rest_r = {}
        for i in self.order:
            n = nodes[i]
            self.rest_t[i] = tuple(n.get('translation', (0, 0, 0)))
            self.rest_r[i] = qnorm(tuple(n.get('rotation', (0, 0, 0, 1))))
        # rest world
        self.rest_wp = {}
        self.rest_wr = {}
        for i in self.order:
            p = self.parent.get(i)
            if p is None:
                self.rest_wp[i] = self.rest_t[i]
                self.rest_wr[i] = self.rest_r[i]
            else:
                wp = self.rest_wp[p]
                wr = self.rest_wr[p]
                t = qrot(wr, self.rest_t[i])
                self.rest_wp[i] = (wp[0] + t[0], wp[1] + t[1], wp[2] + t[2])
                self.rest_wr[i] = qmul(wr, self.rest_r[i])
        self.clips = {}
        for a in self.j['animations']:
            tracks = {}
            times = set()
            for ch in a['channels']:
                s = a['samplers'][ch['sampler']]
                node = ch['target']['node']
                path = ch['target']['path']
                if path == 'scale':
                    continue
                t = accessor_floats(self.j, self.b, s['input'])
                vals = accessor_rows(self.j, self.b, s['output'])
                tracks.setdefault(node, {})[path] = (t, vals, s.get('interpolation', 'LINEAR'))
                for x in t:
                    times.add(round(x, 4))
            grid = sorted(times)
            self.clips[a['name']] = (tracks, grid)

    def sample(self, track, t, is_rot):
        times, vals, interp = track
        if t <= times[0]:
            return vals[0]
        if t >= times[-1]:
            return vals[-1]
        lo, hi = 0, len(times) - 1
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if times[mid] <= t:
                lo = mid
            else:
                hi = mid
        if interp == 'STEP':
            return vals[lo]
        u = (t - times[lo]) / (times[hi] - times[lo])
        a, b = vals[lo], vals[hi]
        if is_rot:
            return qslerp(a, b, u)
        return tuple(a[k] + (b[k] - a[k]) * u for k in range(len(a)))


# ----------------------------------------------------------------------------
# New skeleton (Quaternius Modular soldiers)
# ----------------------------------------------------------------------------
# old mixamo bone name -> new Quaternius bone name
def bone_map():
    m = {
        'Hips': 'Body',
        'Spine': 'Hips',
        'Spine1': 'Torso',
        'Spine2': 'Chest',
        'Neck': 'Neck',
        'Head': 'Head',
        'LeftShoulder': 'Shoulder.L', 'LeftArm': 'UpperArm.L', 'LeftForeArm': 'LowerArm.L', 'LeftHand': 'Wrist.L',
        'RightShoulder': 'Shoulder.R', 'RightArm': 'UpperArm.R', 'RightForeArm': 'LowerArm.R', 'RightHand': 'Wrist.R',
        'LeftUpLeg': 'UpperLeg.L', 'LeftLeg': 'LowerLeg.L', 'LeftFoot': 'Foot.L',
        'RightUpLeg': 'UpperLeg.R', 'RightLeg': 'LowerLeg.R', 'RightFoot': 'Foot.R',
    }
    for side, s in (('Left', 'L'), ('Right', 'R')):
        for finger in ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky'):
            for k in range(1, 5):
                m[f'{side}Hand{finger}{k}'] = f'{finger}{k}.{s}'
    return m


class NewRig:
    def __init__(self, j, b, drop_nodes=()):
        self.j = j
        nodes = j['nodes']
        self.nodes = nodes
        if drop_nodes:
            # detach dropped nodes (e.g. the built-in Pistol mesh of the Swat model)
            drop = set()
            for i, n in enumerate(nodes):
                if n.get('name') in drop_nodes:
                    drop.add(i)
                    for c in n.get('children', []):
                        self._detach(nodes, c, drop)
            for i, n in enumerate(nodes):
                if 'children' in n:
                    n['children'] = [c for c in n['children'] if c not in drop]
            j['scenes'] = [{'nodes': [c for c in s['nodes'] if c not in drop]} for s in j['scenes']]
        self.parent = {}
        for i, n in enumerate(nodes):
            for c in n.get('children', []):
                self.parent[c] = i
        self.names = [n.get('name', '') for n in nodes]
        self.by_name = {n: i for i, n in enumerate(self.names)}
        skin = j['skins'][0]
        self.joints = skin['joints']
        self.joint_set = set(self.joints)
        # bind pose from inverse bind matrices
        ibm_idx = skin['inverseBindMatrices']
        rows = accessor_rows(j, b, ibm_idx)
        self.bind_world = {}
        for k, ji in enumerate(self.joints):
            vals = rows[k]
            m = [[vals[c * 4 + r] for c in range(4)] for r in range(4)]
            self.bind_world[ji] = mat_inv(m)
        # include non-joint path nodes (CharacterArmature) with identity bind
        self.order = []
        seen = set()

        def walk(i):
            if i in seen:
                return
            seen.add(i)
            if i in self.parent:
                walk(self.parent[i])
            self.order.append(i)

        for i in range(len(nodes)):
            walk(i)
        self.bind_local_p = {}
        self.bind_local_r = {}
        self.bind_wp = {}
        self.bind_wr = {}
        for i in self.order:
            p = self.parent.get(i)
            if i in self.joint_set:
                bw = self.bind_world[i]
                wr = q_from_mat([[bw[r][c] for c in range(3)] for r in range(3)])
                wp = (bw[0][3], bw[1][3], bw[2][3])
            else:
                wr = (0.0, 0.0, 0.0, 1.0)
                wp = (0.0, 0.0, 0.0)
            self.bind_wp[i] = wp
            self.bind_wr[i] = wr
            if p is None or p not in self.joint_set:
                self.bind_local_p[i] = wp
                self.bind_local_r[i] = wr
            else:
                pr = self.bind_wr[p]
                pp = self.bind_wp[p]
                d = (wp[0] - pp[0], wp[1] - pp[1], wp[2] - pp[2])
                self.bind_local_p[i] = qrot(qconj(pr), d)
                self.bind_local_r[i] = qmul(qconj(pr), wr)
        # write bind pose into the nodes: the static model pose is now the T-pose
        for i in self.joints:
            n = nodes[i]
            n['translation'] = [round(x, 6) for x in self.bind_local_p[i]]
            n['rotation'] = [round(x, 6) for x in self.bind_local_r[i]]
            n.pop('scale', None)
            n.pop('matrix', None)

    def _detach(self, nodes, i, drop):
        drop.add(i)
        for c in nodes[i].get('children', []):
            self._detach(nodes, c, drop)


def decimate_rot(times, quats, tol):
    n = len(times)
    if n <= 2:
        return list(range(n))
    cos_half = math.cos(tol / 2)
    keep = [0]
    i = 0
    while i < n - 1:
        best = i + 1
        e = i + 2
        while e < n:
            ok = True
            span = times[e] - times[i]
            for k in range(i + 1, e):
                u = (times[k] - times[i]) / span
                qs = qslerp(quats[i], quats[e], u)
                qk = quats[k]
                d = abs(qs[0] * qk[0] + qs[1] * qk[1] + qs[2] * qk[2] + qs[3] * qk[3])
                if d < cos_half:
                    ok = False
                    break
            if not ok:
                break
            best = e
            e += 1
        keep.append(best)
        i = best
    return keep


def decimate_lin(times, vals, tol):
    n = len(times)
    if n <= 2:
        return list(range(n))
    keep = [0]
    i = 0
    while i < n - 1:
        best = i + 1
        e = i + 2
        while e < n:
            ok = True
            span = times[e] - times[i]
            va, vb = vals[i], vals[e]
            for k in range(i + 1, e):
                u = (times[k] - times[i]) / span
                for c in range(len(va)):
                    if abs(va[c] + (vb[c] - va[c]) * u - vals[k][c]) > tol:
                        ok = False
                        break
                if not ok:
                    break
            if not ok:
                break
            best = e
            e += 1
        keep.append(best)
        i = best
    return keep


# ----------------------------------------------------------------------------
# Soldier build: wider torso and legs, thicker arms, so they look solid
# like real soldiers instead of thin mannequins. Works on the T-pose bind
# mesh: arms run along X, so only the torso / legs are scaled in X and the
# arms are thickened around their own axis (their length stays the same).
# ----------------------------------------------------------------------------
def soldier_xform(arm_f=1.30, torso_w=1.22, torso_d=1.12):
    def xf(p, n):
        x, y, z = p
        ax = abs(x)
        if ax <= 0.20:
            wx = torso_w
        elif ax >= 0.34:
            wx = 1.0
        else:
            wx = torso_w + (1.0 - torso_w) * (ax - 0.20) / 0.14
        if y > 1.50 and ax < 0.20:
            # Head and neck: a small width change only.
            x *= 1.06
            z = 0.08 + (z - 0.08) * 1.04
            k = 0.004
        else:
            x *= wx
            if ax > 0.26:
                # Arm or hand: thicken the cross-section around the arm axis.
                f = arm_f if ax <= 0.70 else 1.0 + (arm_f - 1.0) * 0.45
                y = 1.465 + (y - 1.465) * f
                z = 0.10 + (z - 0.10) * f
                k = 0.004
            else:
                # Torso, legs and boots.
                z = 0.06 + (z - 0.06) * torso_d
                k = 0.008
        return (x + n[0] * k, y + n[1] * k, z + n[2] * k)
    return xf


def color_lin(hex_color):
    """sRGB hex string -> linear RGBA baseColorFactor."""
    s = hex_color.lstrip('#')
    vals = [int(s[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]

    def f(v):
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return [round(f(v), 6) for v in vals] + [1.0]


def make_material(name, color, rough=0.6, metal=0.0, double=True):
    return {
        'name': name,
        'doubleSided': double,
        'pbrMetallicRoughness': {
            'baseColorFactor': color_lin(color) if isinstance(color, str) else list(color),
            'metallicFactor': metal,
            'roughnessFactor': rough,
        },
    }


def bake_soldier(old, src_name, out_name, drop_nodes=(), widen=None, skin=None, miku=False, extra_geo=None):
    j, b = load_gltf(os.path.join(SRC, src_name))
    if skin is not None:
        for mat in j.get('materials', []):
            if mat.get('name') == 'Skin':
                mat['pbrMetallicRoughness']['baseColorFactor'] = list(skin)
    if miku:
        # Hatsune Miku (fan character) uses the female soldier base mesh, recoloured
        # and widened the same way. Sleeves become bare skin (sleeveless grey top),
        # the trousers become bare skin under new socks, and the hair/eyes turn teal.
        src_mats = j.get('materials', [])
        j['materials'] = [
            make_material('MikuTop', '#8d939a', rough=0.72),
            make_material('MikuSkin', '#f3d2be', rough=0.58),
            make_material('MikuHair', '#39c5bb', rough=0.42, metal=0.05),
            make_material('MikuBlack', '#14161a', rough=0.70),
            make_material('MikuBoot', '#191c22', rough=0.52),
            make_material('MikuEye', '#2cc0b8', rough=0.35),
        ]
        top, mskin, hair, black, boot, eye = range(6)
        for node in j['nodes']:
            if 'mesh' not in node:
                continue
            nm = node.get('name', '')
            for prim in j['meshes'][node['mesh']]['primitives']:
                oldname = src_mats[prim['material']].get('name') if 'material' in prim else ''
                target = None
                if nm == 'Soldier_Body':
                    if oldname == 'Black':
                        target = top
                    elif oldname in ('Swat', 'Skin'):
                        target = mskin
                elif nm == 'Soldier_Legs':
                    if oldname == 'Grey':
                        target = black
                    elif oldname in ('Black', 'Swat'):
                        target = mskin
                elif nm == 'Soldier_Feet':
                    if oldname in ('Grey', 'Black'):
                        target = boot
                elif nm == 'Soldier_Head':
                    if oldname == 'Skin':
                        target = mskin
                    elif oldname == 'Hair_Brown':
                        target = hair
                    elif oldname == 'Brown':
                        target = eye
                if target is not None:
                    prim['material'] = target
    rig = NewRig(j, b, drop_nodes=drop_nodes)
    # mapping: new node index -> old joint index
    name_map = bone_map()
    mapping = {}
    for old_name, new_name in name_map.items():
        if new_name in rig.by_name and old_name in old.idx_by_name:
            mapping[rig.by_name[new_name]] = old.idx_by_name[old_name]
    print(f'    mapped bones: {len(mapping)}')
    # old joints needed: mapped ones + their ancestors (for world transforms)
    order_old = old.order
    # new joints in hierarchy order
    order_new = [i for i in rig.order if i in rig.joint_set]
    # which new joints need a translation track
    need_trans = set()
    for nname in ('Body', 'Foot.L', 'Foot.R'):
        if nname in rig.by_name:
            need_trans.add(rig.by_name[nname])

    # sample everything
    tracks_out = []  # (name, [(node, path, times, values)])
    total_keys = 0
    grid_cache = {}
    for clip_name, (tracks, grid) in old.clips.items():
        # collect sample data per old joint
        loc_t = {}
        loc_r = {}
        for ji in order_old:
            tr = tracks.get(ji, {})
            loc_t[ji] = []
            loc_r[ji] = []
            for t in grid:
                if 'translation' in tr:
                    loc_t[ji].append(tr['translation'][1] if False else old.sample(tr['translation'], t, False))
                else:
                    loc_t[ji].append(old.rest_t[ji])
                if 'rotation' in tr:
                    loc_r[ji].append(old.sample(tr['rotation'], t, True))
                else:
                    loc_r[ji].append(old.rest_r[ji])
        # world transforms per frame
        wp = {ji: [] for ji in order_old}
        wr = {ji: [] for ji in order_old}
        for fi, t in enumerate(grid):
            for ji in order_old:
                p = old.parent.get(ji)
                if p is None:
                    wp[ji].append(loc_t[ji][fi])
                    wr[ji].append(loc_r[ji][fi])
                else:
                    pwr = wr[p][fi]
                    pwp = wp[p][fi]
                    d = qrot(pwr, loc_t[ji][fi])
                    wp[ji].append((pwp[0] + d[0], pwp[1] + d[1], pwp[2] + d[2]))
                    wr[ji].append(qmul(pwr, loc_r[ji][fi]))
        # new local transforms per frame
        n_local_r = {}
        n_local_t = {}
        for fi in range(len(grid)):
            frame_r = {}
            frame_p = {}
            for ni in rig.order:
                p = rig.parent.get(ni)
                pr = frame_r[p] if p is not None and p in frame_r else (0.0, 0.0, 0.0, 1.0)
                pp = frame_p[p] if p is not None and p in frame_p else (0.0, 0.0, 0.0)
                if ni in mapping:
                    oj = mapping[ni]
                    # world rotation = (old rest world rot)^-1 * old world rot * bind rot
                    # (world-space delta pre-multiplies the bind orientation)
                    delta = qmul(qconj(old.rest_wr[oj]), wr[oj][fi])
                    w_rot = qmul(delta, rig.bind_wr[ni])
                    dw = wp[oj][fi]
                    rw = old.rest_wp[oj]
                    w_pos = (rig.bind_wp[ni][0] + POS_SCALE * (dw[0] - rw[0]),
                             rig.bind_wp[ni][1] + POS_SCALE * (dw[1] - rw[1]),
                             rig.bind_wp[ni][2] + POS_SCALE * (dw[2] - rw[2]))
                else:
                    w_rot = qmul(pr, rig.bind_local_r[ni])
                    d = qrot(pr, rig.bind_local_p[ni])
                    w_pos = (pp[0] + d[0], pp[1] + d[1], pp[2] + d[2])
                l_rot = qmul(qconj(pr), w_rot)
                delta = (w_pos[0] - pp[0], w_pos[1] - pp[1], w_pos[2] - pp[2])
                l_t = qrot(qconj(pr), delta)
                frame_r[ni] = w_rot
                frame_p[ni] = w_pos
                if ni in mapping:
                    n_local_r.setdefault(ni, []).append(l_rot)
                    n_local_t.setdefault(ni, []).append(l_t)
        # decimate + build tracks
        anim_tracks = []
        for ni in order_new:
            if ni not in n_local_r:
                continue
            node_name = rig.names[ni]
            qs = n_local_r[ni]
            keep = decimate_rot(grid, qs, ROT_TOL)
            times = [grid[k] for k in keep]
            vals = [qs[k] for k in keep]
            anim_tracks.append(('rotation', ni, times, vals))
            total_keys += len(keep)
            ts = n_local_t[ni]
            base = rig.bind_local_p[ni]
            if ni in need_trans:
                keep = decimate_lin(grid, ts, TRANS_TOL)
                times = [grid[k] for k in keep]
                vals = [ts[k] for k in keep]
                anim_tracks.append(('translation', ni, times, vals))
                total_keys += len(keep)
        tracks_out.append((clip_name, anim_tracks))
    # write accessors + animations
    packer = Packer(j, b)
    j['skins'], old_ibm = j['skins'], j['skins'][0]['inverseBindMatrices']
    repack_mesh(j, b, packer, xform=widen)
    if extra_geo is not None:
        extra_geo(j, packer, rig)
    packer.begin_shared()
    animations = []
    for clip_name, anim_tracks in tracks_out:
        samplers = []
        channels = []
        for path, ni, times, vals in anim_tracks:
            acc_in = packer.add_floats(times, 'SCALAR')
            acc_out = packer.add_floats(vals, 'VEC4' if path == 'rotation' else 'VEC3')
            samplers.append({'input': acc_in, 'output': acc_out, 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': ni, 'path': path}})
        animations.append({'name': clip_name, 'channels': channels, 'samplers': samplers})
    j['animations'] = animations
    j['accessors'] = packer.accessors
    j['bufferViews'] = packer.views
    j['asset'] = {'version': '2.0', 'generator': 'Operation Nightfall bake_chars.py (Quaternius CC0 characters, retargeted clips)'}
    out_path = os.path.join(OUT, out_name)
    write_glb(out_path, j, packer.buf)
    print(f'  {out_name}: {os.path.getsize(out_path) / 1024:.0f} KB, clips {len(animations)}, keys {total_keys}')


# ----------------------------------------------------------------------------
# Zombies: glTF -> GLB with game clip aliases
# ----------------------------------------------------------------------------
ZOMBIE_ALIASES = {
    # game clip name -> (preferred native clip, fallback)
    'Fight Idle': ('Idle_Attack', 'Run_Arms'),
    'Pick Up': ('Idle', None),
}


def bake_zombie(src_name, out_name):
    j, b = load_gltf(os.path.join(SRC, src_name))
    j['asset'] = {'version': '2.0', 'generator': 'Operation Nightfall bake_chars.py (Quaternius CC0 zombies)'}
    anims = list(j.get('animations', []))
    by_name = {a['name']: a for a in anims}
    extra = []
    for game_name, (primary, fallback) in ZOMBIE_ALIASES.items():
        src = by_name.get(primary) or (by_name.get(fallback) if fallback else None)
        if src is None:
            print(f'  WARN: {out_name}: no clip for alias {game_name}')
            continue
        alias = json.loads(json.dumps(src))
        alias['name'] = game_name
        extra.append(alias)
    # replace an existing clip with the same name if present (none expected)
    names = {a['name'] for a in anims}
    for a in extra:
        if a['name'] not in names:
            anims.append(a)
    j['animations'] = anims
    out_path = os.path.join(OUT, out_name)
    write_glb(out_path, j, bytearray(b))
    print(f'  {out_name}: {os.path.getsize(out_path) / 1024:.0f} KB, clips {len(anims)}')


# ---------------------------------------------------------------------------
# Hatsune Miku extras (fan character)
# Built on the same widened female soldier rig so every clip, the third-person
# gun IK, the gun on the back and the first-person hands keep working.
# All pieces are skinned to the rig: hair and headset to Head, skirt and top
# trim to Body/Chest, socks to the leg bones and boot trim to LowerLeg.
# ---------------------------------------------------------------------------
MIKU_MATERIALS = {
    'MikuTop': ('#8d939a', 0.72, 0.0),
    'MikuSkin': ('#f3d2be', 0.58, 0.0),
    'MikuHair': ('#39c5bb', 0.42, 0.05),
    'MikuBlack': ('#14161a', 0.70, 0.0),
    'MikuBoot': ('#191c22', 0.52, 0.0),
    'MikuEye': ('#2cc0b8', 0.35, 0.0),
    'MikuTeal': ('#35c3ba', 0.45, 0.0),
    'MikuCollar': ('#3ac8be', 0.48, 0.0),
    'MikuTie': ('#2cb4ad', 0.50, 0.0),
    'MikuSkirt': ('#12141a', 0.68, 0.0),
    'MikuSock': ('#111318', 0.72, 0.0),
    'MikuWhite': ('#f8f8f5', 0.42, 0.0),
    'MikuIris': ('#30c9bf', 0.32, 0.0),
    'MikuPupil': ('#0d1518', 0.32, 0.0),
    'MikuHeadset': ('#191c23', 0.42, 0.20),
}


def get_or_add_material(j, name):
    for i, m in enumerate(j.get('materials', [])):
        if m.get('name') == name:
            return i
    spec = MIKU_MATERIALS.get(name, ('#ff00ff', 0.6, 0.0))
    j.setdefault('materials', []).append(make_material(name, spec[0], rough=spec[1], metal=spec[2]))
    return len(j['materials']) - 1


def _vnorm(v):
    l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) or 1.0
    return (v[0] / l, v[1] / l, v[2] / l)


def _vsub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _vcross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _rot3(rx, ry, rz):
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    # R = Rz * Ry * Rx (rows)
    return [
        [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
        [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
        [-sy, cy * sx, cy * cx],
    ]


def _rmul(R, v):
    return (R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2],
            R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2],
            R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2])


def _weights(w):
    if isinstance(w, str):
        return [(w, 1.0)]
    if callable(w):
        raise TypeError('call weight functions before passing weights')
    return list(w)


class MikuPrim:
    def __init__(self, material):
        self.material = material
        self.verts = []
        self.idx = []

    def vert(self, pos, normal, weight):
        self.verts.append((tuple(round(x, 5) for x in pos), _vnorm(normal), weight))
        return len(self.verts) - 1

    def tri(self, a, b, c):
        self.idx.extend((a, b, c))

    def quad(self, a, b, c, d):
        self.idx.extend((a, b, c, a, c, d))


class MikuMesh:
    """Collects extra skinned primitives and flushes them as one mesh node."""

    def __init__(self, j, packer):
        self.j = j
        self.packer = packer
        skin = j['skins'][0]
        self.joint_index = {j['nodes'][ji].get('name'): k for k, ji in enumerate(skin['joints'])}
        self.prims = []

    def prim(self, material):
        p = MikuPrim(material)
        self.prims.append(p)
        return p

    def flush(self, name, parent_name='CharacterArmature'):
        j = self.j
        packer = self.packer
        mesh_prims = []
        for pr in self.prims:
            mi = get_or_add_material(j, pr.material)
            positions, normals, joints_rows, weights_rows = [], [], [], []
            for pos, nrm, wts in pr.verts:
                positions.append(pos)
                normals.append(nrm)
                if isinstance(wts, str):
                    wts = [(wts, 1.0)]
                wts = sorted(wts, key=lambda x: -x[1])[:4]
                tot = sum(w for _, w in wts) or 1.0
                jr = [0, 0, 0, 0]
                wr = [0.0, 0.0, 0.0, 0.0]
                for k, (jn, w) in enumerate(wts):
                    jr[k] = self.joint_index[jn]
                    wr[k] = round(w / tot, 5)
                joints_rows.append(tuple(jr))
                weights_rows.append(tuple(wr))
            pos_acc = packer.add_vec3(positions, 34962)
            nrm_acc = packer.add_vec3(normals, 34962)
            jnt_acc = packer.add_custom(joints_rows, 5123, 'VEC4', 34962)
            wgt_acc = packer.add_custom(weights_rows, 5126, 'VEC4', 34962)
            if len(positions) <= 65535:
                idx_acc = packer.add_custom([(i,) for i in pr.idx], 5123, 'SCALAR', 34963)
            else:
                idx_acc = packer.add_custom([(i,) for i in pr.idx], 5125, 'SCALAR', 34963)
            mesh_prims.append({
                'attributes': {'POSITION': pos_acc, 'NORMAL': nrm_acc, 'JOINTS_0': jnt_acc, 'WEIGHTS_0': wgt_acc},
                'indices': idx_acc,
                'material': mi,
            })
        j['meshes'].append({'name': name, 'primitives': mesh_prims})
        mesh_idx = len(j['meshes']) - 1
        j['nodes'].append({'name': name, 'mesh': mesh_idx, 'skin': 0})
        node_idx = len(j['nodes']) - 1
        for n in j['nodes']:
            if n.get('name') == parent_name and 'children' in n:
                n['children'].append(node_idx)
                break
        else:
            j['scenes'][0]['nodes'].append(node_idx)


def _catmull(points, samples):
    """Sample a Catmull-Rom curve through (x, y, z, radius) control points."""
    ext = [points[0]] + list(points) + [points[-1]]
    segs = len(points) - 1
    out = []
    for k in range(samples + 1):
        u = k / samples * segs
        i = min(int(u), segs - 1)
        t = u - i
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        vals = []
        for c in range(len(p1)):
            a, b, cc, d = p0[c], p1[c], p2[c], p3[c]
            vals.append(0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t * t + (-a + 3 * b - 3 * cc + d) * t * t * t))
        out.append(tuple(vals))
    return out


def add_tube(mesh, pts, radii, sides, material, weight_fn, cap_start=False, cap_end=True):
    pr = mesh.prim(material)
    n = len(pts)
    frames = []
    rings = []
    for i in range(n):
        if i == 0:
            t = _vsub(pts[1], pts[0])
        elif i == n - 1:
            t = _vsub(pts[-1], pts[-2])
        else:
            t = _vsub(pts[i + 1], pts[i - 1])
        t = _vnorm(t)
        ref = (0.0, 0.0, 1.0) if abs(t[2]) < 0.9 else (1.0, 0.0, 0.0)
        u = _vnorm(_vcross(t, ref))
        v = _vnorm(_vcross(t, u))
        frames.append((u, v, t))
        rr = radii[i]
        ru, rv = rr if isinstance(rr, (tuple, list)) else (rr, rr)
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            ca, sa = math.cos(a), math.sin(a)
            dx = u[0] * ca * ru + v[0] * sa * rv
            dy = u[1] * ca * ru + v[1] * sa * rv
            dz = u[2] * ca * ru + v[2] * sa * rv
            nrm = _vnorm((u[0] * ca / max(ru, 1e-5) + v[0] * sa / max(rv, 1e-5),
                          u[1] * ca / max(ru, 1e-5) + v[1] * sa / max(rv, 1e-5),
                          u[2] * ca / max(ru, 1e-5) + v[2] * sa / max(rv, 1e-5)))
            pos = (pts[i][0] + dx, pts[i][1] + dy, pts[i][2] + dz)
            ring.append(pr.vert(pos, nrm, weight_fn(pos)))
        rings.append(ring)
    for i in range(n - 1):
        for k in range(sides):
            k2 = (k + 1) % sides
            a = rings[i][k]
            b = rings[i][k2]
            c = rings[i + 1][k2]
            d = rings[i + 1][k]
            pr.tri(a, b, c)
            pr.tri(a, c, d)
    if cap_end:
        _, _, t = frames[-1]
        cpos = pts[-1]
        ci = pr.vert(cpos, t, weight_fn(cpos))
        ring = rings[-1]
        for k in range(sides):
            pr.tri(ci, ring[k], ring[(k + 1) % sides])
    if cap_start:
        _, _, t = frames[0]
        cpos = pts[0]
        ci = pr.vert(cpos, (-t[0], -t[1], -t[2]), weight_fn(cpos))
        ring = rings[0]
        for k in range(sides):
            pr.tri(ci, ring[(k + 1) % sides], ring[k])


def add_torus(mesh, center_fn, tube_r, material, weight, around=28, sides=8):
    pr = mesh.prim(material)
    rings = []
    for i in range(around):
        th = 2 * math.pi * i / around
        p = center_fn(th)
        p2 = center_fn(th + 0.01)
        pm = center_fn(th - 0.01)
        t = _vnorm(_vsub(p2, pm))
        rdir = _vnorm(_vcross((0.0, 1.0, 0.0), t))
        udir = _vnorm(_vcross(t, rdir))
        ring = []
        for k in range(sides):
            ph = 2 * math.pi * k / sides
            cp, sp = math.cos(ph), math.sin(ph)
            d = (rdir[0] * cp + udir[0] * sp, rdir[1] * cp + udir[1] * sp, rdir[2] * cp + udir[2] * sp)
            pos = (p[0] + d[0] * tube_r, p[1] + d[1] * tube_r, p[2] + d[2] * tube_r)
            ring.append(pr.vert(pos, d, weight))
        rings.append(ring)
    for i in range(around):
        i2 = (i + 1) % around
        for k in range(sides):
            k2 = (k + 1) % sides
            a = rings[i][k]
            b = rings[i][k2]
            c = rings[i2][k2]
            d = rings[i2][k]
            pr.tri(a, b, c)
            pr.tri(a, c, d)


def add_pleated_band(mesh, profile, material, weight, pleats=14, amp_top=0.03, amp_bottom=0.11, center_z=0.07):
    """Open flared ring with knife pleats (skirt and hem band). Profile goes top -> hem."""
    pr = mesh.prim(material)
    n_ang = pleats * 2
    rows = []
    y0, y1 = profile[0][0], profile[-1][0]
    for (y, rx, rz) in profile:
        t = (y - y0) / (y1 - y0) if y1 != y0 else 0.0
        t = max(0.0, min(1.0, t))
        amp = amp_top + (amp_bottom - amp_top) * t
        ring = []
        for k in range(n_ang):
            th = 2 * math.pi * k / n_ang
            f = 1.0 if k % 2 == 0 else (1.0 - amp)
            x = rx * f * math.cos(th)
            z = center_z + rz * f * math.sin(th)
            nrm = _vnorm((math.cos(th), 0.0, math.sin(th)))
            ring.append(pr.vert((x, y, z), nrm, weight))
        rows.append(ring)
    for i in range(len(rows) - 1):
        for k in range(n_ang):
            k2 = (k + 1) % n_ang
            a = rows[i][k]
            b = rows[i][k2]
            c = rows[i + 1][k2]
            d = rows[i + 1][k]
            pr.tri(a, b, c)
            pr.tri(a, c, d)


def add_ring_band(mesh, profile, material, weight_fn, center_x=0.0, center_z=0.0, segments=16):
    """Open ring shell around an ellipse, profile goes top -> bottom."""
    pr = mesh.prim(material)
    rows = []
    for (y, rx, rz) in profile:
        ring = []
        for k in range(segments):
            th = 2 * math.pi * k / segments
            x = center_x + rx * math.cos(th)
            z = center_z + rz * math.sin(th)
            nrm = _vnorm((math.cos(th) / max(rx, 1e-5), 0.0, math.sin(th) / max(rz, 1e-5)))
            ring.append(pr.vert((x, y, z), nrm, weight_fn((x, y, z))))
        rows.append(ring)
    for i in range(len(rows) - 1):
        for k in range(segments):
            k2 = (k + 1) % segments
            a = rows[i][k]
            b = rows[i][k2]
            c = rows[i + 1][k2]
            d = rows[i + 1][k]
            pr.tri(a, b, c)
            pr.tri(a, c, d)


def add_box(mesh, center, size, material, weight, rot=(0.0, 0.0, 0.0)):
    pr = mesh.prim(material)
    hx, hy, hz = size[0] / 2.0, size[1] / 2.0, size[2] / 2.0
    R = _rot3(*rot)
    cx, cy, cz = center
    faces = [
        ((0, 0, 1), [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)]),
        ((0, 0, -1), [(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)]),
        ((1, 0, 0), [(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)]),
        ((-1, 0, 0), [(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)]),
        ((0, 1, 0), [(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)]),
        ((0, -1, 0), [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)]),
    ]
    for nrm, corners in faces:
        rn = _rmul(R, nrm)
        ids = []
        for c in corners:
            rc = _rmul(R, c)
            ids.append(pr.vert((cx + rc[0], cy + rc[1], cz + rc[2]), rn, weight))
        pr.quad(ids[0], ids[1], ids[2], ids[3])


def add_disc(mesh, center, rx, ry, material, weight, segments=16):
    """Flat ellipse facing +Z (eyes)."""
    pr = mesh.prim(material)
    cx, cy, cz = center
    ci = pr.vert((cx, cy, cz), (0.0, 0.0, 1.0), weight)
    ring = []
    for k in range(segments):
        a = 2 * math.pi * k / segments
        ring.append(pr.vert((cx + rx * math.cos(a), cy + ry * math.sin(a), cz), (0.0, 0.0, 1.0), weight))
    for k in range(segments):
        pr.tri(ci, ring[k], ring[(k + 1) % segments])


def add_ribbon(mesh, controls, material, weight_fn, thickness=0.014):
    """Flat tie strip. Controls: (y, z, half_width) from top to bottom."""
    pr = mesh.prim(material)
    ht = thickness / 2.0
    rows = []
    for (y, z, hw) in controls:
        w = weight_fn(y)
        zf, zb = z + ht, z - ht
        row = {
            'ftl': pr.vert((-hw, y, zf), (0, 0, 1), w), 'ftr': pr.vert((hw, y, zf), (0, 0, 1), w),
            'fbl': pr.vert((-hw, y, zb), (0, 0, 1), w), 'fbr': pr.vert((hw, y, zb), (0, 0, 1), w),
            'btl': pr.vert((-hw, y, zf), (0, 0, -1), w), 'btr': pr.vert((hw, y, zf), (0, 0, -1), w),
            'bbl': pr.vert((-hw, y, zb), (0, 0, -1), w), 'bbr': pr.vert((hw, y, zb), (0, 0, -1), w),
            'lt': pr.vert((-hw, y, zf), (-1, 0, 0), w), 'lb': pr.vert((-hw, y, zb), (-1, 0, 0), w),
            'rt': pr.vert((hw, y, zf), (1, 0, 0), w), 'rb': pr.vert((hw, y, zb), (1, 0, 0), w),
        }
        rows.append(row)
    for i in range(len(rows) - 1):
        t, b = rows[i], rows[i + 1]
        # front (+Z)
        pr.quad(t['ftl'], b['fbl'], b['fbr'], t['ftr'])
        # back (-Z)
        pr.quad(t['btr'], b['bbr'], b['bbl'], t['btl'])
        # left side (-X): top-front -> top-back -> bottom-back -> bottom-front
        pr.quad(t['lt'], t['lb'], b['lb'], b['lt'])
        # right side (+X): top-front -> bottom-front -> bottom-back -> top-back
        pr.quad(t['rt'], b['rt'], b['rb'], t['rb'])
    # top (+Y) and bottom (-Y) caps
    t0, b_last = rows[0], rows[-1]
    pr.quad(t0['ftl'], t0['ftr'], t0['btr'], t0['btl'])
    pr.quad(b_last['ftl'], b_last['btl'], b_last['btr'], b_last['ftr'])


def _split_miku_legs(j, packer):
    """Split the base leg mesh by height so the trousers become black thigh-highs
    (with a bare-skin thigh above them and the waistband kept dark under the skirt).
    The sock tube then covers any gaps in the modular leg pieces, and no pale skin
    from the source trousers can poke through the black socks."""
    leg_mesh = None
    for n in j['nodes']:
        if n.get('name') == 'Soldier_Legs' and 'mesh' in n:
            leg_mesh = j['meshes'][n['mesh']]
            break
    if leg_mesh is None:
        return

    def read(idx):
        a = packer.accessors[idx]
        bv = packer.views[a['bufferView']]
        fmt, sz = COMP[a['componentType']]
        ncomp = NCOMP[a['type']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = bv.get('byteStride', sz * ncomp)
        return [struct.unpack_from('<' + fmt * ncomp, packer.buf, off + i * stride) for i in range(a['count'])]

    sock_mat = get_or_add_material(j, 'MikuSock')
    skin_mat = get_or_add_material(j, 'MikuSkin')
    black_mat = get_or_add_material(j, 'MikuBlack')
    new_prims = []
    for prim in leg_mesh['primitives']:
        pos = read(prim['attributes']['POSITION'])
        idx = [r[0] for r in read(prim['indices'])]
        buckets = {sock_mat: [], skin_mat: [], black_mat: []}
        for t in range(0, len(idx), 3):
            a, b, c = idx[t], idx[t + 1], idx[t + 2]
            yc = (pos[a][1] + pos[b][1] + pos[c][1]) / 3.0
            if yc >= 1.05:
                mat = black_mat
            elif yc >= 0.798:
                mat = skin_mat
            else:
                mat = sock_mat
            buckets[mat].extend((a, b, c))
        for mat, tris in buckets.items():
            if not tris:
                continue
            idx_acc = packer.add_custom([(i,) for i in tris], 5123, 'SCALAR', 34963)
            new_prims.append({
                'attributes': dict(prim['attributes']),
                'indices': idx_acc,
                'material': mat,
            })
    leg_mesh['primitives'] = new_prims


def build_miku_extras(j, packer, rig):
    _split_miku_legs(j, packer)
    mesh = MikuMesh(j, packer)

    # Huge teal twin-tails: one long curved tube on each side, plus hair ties.
    tail_ctrl = [
        (0.090, 1.800, 0.010, 0.030),
        (0.160, 1.852, -0.012, 0.044),
        (0.262, 1.842, -0.034, 0.060),
        (0.362, 1.724, -0.050, 0.076),
        (0.430, 1.520, -0.060, 0.086),
        (0.462, 1.260, -0.070, 0.090),
        (0.470, 1.000, -0.080, 0.086),
        (0.462, 0.760, -0.086, 0.076),
        (0.442, 0.585, -0.090, 0.058),
        (0.424, 0.470, -0.092, 0.032),
    ]
    for s in (1.0, -1.0):
        ctrl = [(x * s, y, z, r) for (x, y, z, r) in tail_ctrl]
        sampled = _catmull(ctrl, 36)
        pts = [(v[0], v[1], v[2]) for v in sampled]
        rr = [max(0.008, v[3]) for v in sampled]
        add_tube(mesh, pts, rr, 12, 'MikuHair', lambda p: 'Head', cap_start=False, cap_end=True)
        for a, b, extra, mat in ((1, 5, 0.009, 'MikuHeadset'), (3, 5, 0.013, 'MikuTeal')):
            sub = sampled[a:b + 1]
            add_tube(mesh, [(v[0], v[1], v[2]) for v in sub], [max(0.01, v[3] + extra) for v in sub],
                     12, mat, lambda p: 'Head', cap_start=True, cap_end=True)

    # Black pleated skirt with a thin teal band near the hem.
    add_pleated_band(mesh, [
        (1.155, 0.190, 0.152), (1.100, 0.202, 0.162), (1.030, 0.225, 0.183),
        (0.960, 0.254, 0.207), (0.900, 0.280, 0.231), (0.845, 0.305, 0.256),
    ], 'MikuSkirt', 'Body', pleats=14, amp_top=0.03, amp_bottom=0.11, center_z=0.068)
    add_pleated_band(mesh, [
        (0.902, 0.287, 0.237), (0.876, 0.303, 0.251),
    ], 'MikuTeal', 'Body', pleats=14, amp_top=0.11, amp_bottom=0.11, center_z=0.068)

    # Teal collar around the neck and a teal necktie down the chest.
    def collar_center(th):
        sn = math.sin(th)
        return (0.098 * math.cos(th), 1.535 - 0.030 * max(0.0, sn) ** 2, 0.052 + 0.088 * sn)
    add_torus(mesh, collar_center, 0.016, 'MikuCollar', 'Chest', around=30, sides=8)

    def tie_weight(y):
        if y >= 1.38:
            return [('Chest', 1.0)]
        if y >= 1.30:
            t = (y - 1.30) / 0.08
            return [('Chest', t), ('Torso', 1.0 - t)]
        return [('Torso', 1.0)]
    add_ribbon(mesh, [
        (1.505, 0.138, 0.026), (1.468, 0.196, 0.042), (1.425, 0.214, 0.048),
        (1.375, 0.224, 0.040), (1.320, 0.214, 0.032), (1.262, 0.202, 0.024),
        (1.205, 0.195, 0.014), (1.172, 0.192, 0.003),
    ], 'MikuTie', tie_weight, thickness=0.014)

    # Big teal anime eyes over the face (white, teal iris, dark pupil, highlight, lash).
    for s in (1.0, -1.0):
        add_disc(mesh, (0.047 * s, 1.687, 0.1695), 0.031, 0.025, 'MikuWhite', 'Head', 16)
        add_disc(mesh, (0.046 * s, 1.686, 0.1720), 0.0195, 0.0225, 'MikuIris', 'Head', 16)
        add_disc(mesh, (0.046 * s, 1.684, 0.1740), 0.0080, 0.0130, 'MikuPupil', 'Head', 12)
        add_disc(mesh, (0.039 * s, 1.693, 0.1760), 0.0055, 0.0065, 'MikuWhite', 'Head', 10)
        add_box(mesh, (0.047 * s, 1.714, 0.1640), (0.066, 0.008, 0.008), 'MikuHeadset', 'Head', rot=(0.0, 0.0, s * -0.10))

    # Headset: ear cups with teal panels, a band over the hair and a mic boom.
    for s in (1.0, -1.0):
        add_tube(mesh, [(0.122 * s, 1.675, 0.065), (0.160 * s, 1.675, 0.065)], [0.052, 0.052],
                 12, 'MikuHeadset', lambda p: 'Head', cap_start=True, cap_end=True)
        add_tube(mesh, [(0.158 * s, 1.675, 0.065), (0.172 * s, 1.675, 0.065)], [0.030, 0.030],
                 12, 'MikuTeal', lambda p: 'Head', cap_start=False, cap_end=True)
    band_pts = [
        (0.145, 1.712, 0.060), (0.138, 1.800, 0.055), (0.110, 1.862, 0.050),
        (0.055, 1.895, 0.048), (0.0, 1.902, 0.047), (-0.055, 1.895, 0.048),
        (-0.110, 1.862, 0.050), (-0.138, 1.800, 0.055), (-0.145, 1.712, 0.060),
    ]
    add_tube(mesh, band_pts, [0.013] * len(band_pts), 6, 'MikuHeadset', lambda p: 'Head', cap_start=True, cap_end=True)
    boom_pts = [(0.148, 1.648, 0.094), (0.126, 1.608, 0.156), (0.076, 1.586, 0.201), (0.036, 1.585, 0.226)]
    add_tube(mesh, boom_pts, [0.008] * len(boom_pts), 6, 'MikuHeadset', lambda p: 'Head', cap_start=True, cap_end=True)
    add_box(mesh, (0.030, 1.585, 0.233), (0.028, 0.020, 0.030), 'MikuHeadset', 'Head')
    add_box(mesh, (0.030, 1.585, 0.250), (0.019, 0.013, 0.007), 'MikuTeal', 'Head')

    # Black thigh-high socks with teal trim, and dark boots with teal accents.
    for side, s in (('L', 1.0), ('R', -1.0)):
        cx = 0.120 * s
        cz = 0.066

        def sock_weight(pos, side=side):
            y = pos[1]
            if y >= 0.62:
                return [(f'UpperLeg.{side}', 1.0)]
            if y <= 0.50:
                return [(f'LowerLeg.{side}', 1.0)]
            t = (y - 0.50) / 0.12
            return [(f'UpperLeg.{side}', t), (f'LowerLeg.{side}', 1.0 - t)]

        sock_levels = [
            (0.375, 0.098, 0.100), (0.440, 0.105, 0.108), (0.500, 0.112, 0.113),
            (0.560, 0.118, 0.117), (0.620, 0.120, 0.119), (0.680, 0.124, 0.121),
            (0.740, 0.127, 0.123), (0.762, 0.128, 0.124),
        ]
        add_tube(mesh, [(cx, y, cz) for (y, _, _) in sock_levels],
                 [(rx, rz) for (_, rx, rz) in sock_levels], 14, 'MikuSock', sock_weight,
                 cap_start=False, cap_end=True)
        band_levels = [(0.752, 0.132, 0.128), (0.798, 0.132, 0.128)]
        add_tube(mesh, [(cx, y, cz) for (y, _, _) in band_levels],
                 [(rx, rz) for (_, rx, rz) in band_levels], 14, 'MikuTeal', sock_weight,
                 cap_start=False, cap_end=True)

        boot_w = (lambda pos, side=side: [(f'LowerLeg.{side}', 1.0)])
        bx = 0.114 * s
        add_ring_band(mesh, [(0.292, 0.085, 0.081), (0.245, 0.087, 0.083)], 'MikuTeal', boot_w,
                      center_x=bx, center_z=0.044, segments=16)
        btx = 0.118 * s
        add_ring_band(mesh, [(0.430, 0.117, 0.116), (0.396, 0.114, 0.113)], 'MikuTeal', boot_w,
                      center_x=btx, center_z=0.050, segments=16)

    mesh.flush('MikuExtras')


def main():
    os.makedirs(OUT, exist_ok=True)
    old = OldRig()
    print(f'old clips: {len(old.clips)}')
    print('soldiers:')
    bake_soldier(old, 'men_swat.gltf', 'soldier_m.glb', drop_nodes=('Pistol',), widen=soldier_xform(arm_f=1.30))
    bake_soldier(old, 'women_soldier.gltf', 'soldier_f.glb', widen=soldier_xform(arm_f=1.36), skin=(0.70, 0.50, 0.34, 1.0))
    print('miku (secret fan character):')
    bake_soldier(old, 'women_soldier.gltf', 'miku.glb', widen=soldier_xform(arm_f=1.36), miku=True, extra_geo=build_miku_extras)
    print('zombies:')
    bake_zombie('zombie_basic.gltf', 'zombie_a.glb')
    bake_zombie('zombie_chubby.gltf', 'zombie_b.glb')
    bake_zombie('zombie_arm.gltf', 'zombie_c.glb')


if __name__ == '__main__':
    main()
