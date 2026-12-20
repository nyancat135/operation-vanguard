#!/usr/bin/env python3
"""Bake the static Sketchfab Zombie by piRat / GrimZu (CC-BY-4.0) into a
compact animated game GLB for Operation Nightfall.

The source model has no skeleton and no clips; it is a static mesh posed in a
classic arms-forward zombie stride. It is fitted to a human-proportioned
skeleton derived from the Quaternius zombie rig in tools/quaternius_chars/zombie_basic.gltf,
and the 18 existing zombie clips from that rig are retargeted onto it (local rotation
tracking plus world-space body/foot placement). Textures are re-encoded as
compact JPEG images.
"""
import io
import json
import math
import os
import sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import bake_chars as B  # noqa: E402

RAW = os.path.join(os.path.dirname(ROOT), 'models_raw', 'zombie')
OUT = os.path.join(ROOT, 'public', 'assets', 'chars')
BASE_GLTF = os.path.join(ROOT, 'tools', 'quaternius_chars', 'zombie_basic.gltf')
OUT_GLB = os.path.join(OUT, 'zombie_pirat.glb')
TARGET_HEIGHT = 1.80
SRC_HEIGHT = 1.36
ROT_TOL = math.radians(0.8)
TRANS_TOL = 0.0012
HAND_SCALE = 1.0


def mat_from_trs(t, r, s):
    x, y, z, w = r
    R = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]
    M = [[R[row][c] * s[c] for c in range(3)] + [t[row]] for row in range(3)]
    M.append([0.0, 0.0, 0.0, 1.0])
    return M


def node_local_matrix(n):
    if 'matrix' in n:
        c = n['matrix']
        return [[float(c[col * 4 + row]) for col in range(4)] for row in range(4)]
    return mat_from_trs(
        n.get('translation', [0.0, 0.0, 0.0]),
        B.qnorm(tuple(n.get('rotation', [0.0, 0.0, 0.0, 1.0]))),
        n.get('scale', [1.0, 1.0, 1.0]),
    )


def mat_inv(m):
    n = 4
    a = [list(m[r]) + [1.0 if r == c else 0.0 for c in range(n)] for r in range(n)]
    for col in range(n):
        piv = max(range(col, n), key=lambda r: abs(a[r][col]))
        if abs(a[piv][col]) < 1e-12:
            raise ValueError('singular matrix')
        a[col], a[piv] = a[piv], a[col]
        f = a[col][col]
        a[col] = [v / f for v in a[col]]
        for r in range(n):
            if r != col and abs(a[r][col]) > 1e-15:
                k = a[r][col]
                a[r] = [a[r][j] - k * a[col][j] for j in range(2 * n)]
    return [row[n:] for row in a]


def mat_point(m, p):
    return (m[0][0] * p[0] + m[0][1] * p[1] + m[0][2] * p[2] + m[0][3],
            m[1][0] * p[0] + m[1][1] * p[1] + m[1][2] * p[2] + m[1][3],
            m[2][0] * p[0] + m[2][1] * p[1] + m[2][2] * p[2] + m[2][3])


def seg_dist(p, a, b):
    ab = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
    ap = (p[0] - a[0], p[1] - a[1], p[2] - a[2])
    l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2]
    t = 0.0 if l2 < 1e-12 else max(0.0, min(1.0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2))
    q = (a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t)
    dx, dy, dz = p[0] - q[0], p[1] - q[1], p[2] - q[2]
    return math.sqrt(dx * dx + dy * dy + dz * dz)


def vadd(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def vsub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def vscale(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)


def vnorm(a):
    l = math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) or 1.0
    return (a[0] / l, a[1] / l, a[2] / l)


def q_from_world_rot(m):
    R = [[m[r][c] for c in range(3)] for r in range(3)]
    return B.q_from_mat(R)


def jpeg_bytes(im, max_size, quality):
    im = im.convert('RGB')
    if max(im.size) > max_size:
        f = max_size / max(im.size)
        im = im.resize((max(1, round(im.width * f)), max(1, round(im.height * f))), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format='JPEG', quality=quality, optimize=True, progressive=False)
    return buf.getvalue()


class SourceRig:
    """The Quaternius zombie rig (zombie_a.glb): hierarchy, rest pose and clips."""

    def __init__(self):
        self.j, self.b = B.load_gltf(BASE_GLTF)
        nodes = self.j['nodes']
        self.nodes = nodes
        self.names = [n.get('name', '') for n in nodes]
        self.parent = {}
        for i, n in enumerate(nodes):
            for c in n.get('children', []):
                self.parent[c] = i
        self.joints = list(self.j['skins'][0]['joints'])
        self.jset = set(self.joints)
        self.jname = {ji: self.names[ji] for ji in self.joints}
        self.by_name = {self.jname[ji]: ji for ji in self.joints}
        self.rest_t = {}
        self.rest_r = {}
        for ji in self.joints:
            n = nodes[ji]
            self.rest_t[ji] = tuple(n.get('translation', [0.0, 0.0, 0.0]))
            self.rest_r[ji] = B.qnorm(tuple(n.get('rotation', [0.0, 0.0, 0.0, 1.0])))
        # parent-first order over the whole skeleton path (CharacterArmature first)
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
        # clips: node -> path -> (times, values, interpolation)
        self.clips = {}
        for a in self.j['animations']:
            tracks = {}
            times = set()
            for ch in a['channels']:
                s = a['samplers'][ch['sampler']]
                nid = ch['target']['node']
                path = ch['target']['path']
                if path == 'scale' or nid not in self.jset:
                    continue
                t = B.accessor_floats(self.j, self.b, s['input'])
                vals = B.accessor_rows(self.j, self.b, s['output'])
                tracks.setdefault(nid, {})[path] = (t, vals, s.get('interpolation', 'LINEAR'))
                for x in t:
                    times.add(round(float(x), 4))
            self.clips[a['name']] = (tracks, sorted(times))
        # game clip aliases (same as bake_chars.bake_zombie)
        for game_name, base_name in (('Fight Idle', 'Idle_Attack'), ('Pick Up', 'Idle')):
            if game_name not in self.clips and base_name in self.clips:
                self.clips[game_name] = self.clips[base_name]
        # static root world transform (Root has no tracks)
        arm = next(i for i, n in enumerate(nodes) if n.get('name') == 'CharacterArmature')
        self.arm = arm
        root = self.by_name['Root']
        self.root_wr = B.qnorm(self.rest_r[root])
        self.root_wp = self.rest_t[root]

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
            return B.qslerp(a, b, u)
        return tuple(a[k] + (b[k] - a[k]) * u for k in range(len(a)))

    def world_at(self, tracks, t):
        """Source joint world positions and rotations at time t."""
        wp, wr = {}, {}
        arm = self.arm
        wp[arm] = (0.0, 0.0, 0.0)
        wr[arm] = (0.0, 0.0, 0.0, 1.0)
        for ji in self.order:
            if ji == arm:
                continue
            tr = tracks.get(ji, {})
            lt = self.sample(tr['translation'], t, False) if 'translation' in tr else self.rest_t[ji]
            lr = self.sample(tr['rotation'], t, True) if 'rotation' in tr else self.rest_r[ji]
            lr = B.qnorm(lr)
            p = self.parent[ji]
            # non-joint parents (CharacterArmature) are identity
            if p == arm or p not in wp:
                wp[ji] = tuple(lt)
                wr[ji] = lr
            else:
                d = B.qrot(wr[p], lt)
                wp[ji] = vadd(wp[p], d)
                wr[ji] = B.qmul(wr[p], lr)
        return wp, wr


def main():
    # ---------------------------------------------------------------- source rig
    src = SourceRig()
    jid = src.by_name
    names = src.names
    joints = src.joints
    parent = src.parent

    walk_tracks, walk_grid = src.clips['Walk']
    # The raw mesh is posed mid-stride. Pick the Walk frame whose limb directions
    # best match each part, so clip deltas swing naturally around the raw pose.
    arm_bones = {'Shoulder', 'UpperArm', 'LowerArm', 'Pinky1', 'Pinky2', 'Pinky3', 'Middle1', 'Middle2', 'Middle3', 'Index1', 'Index2', 'Index3', 'Thumb1', 'Thumb2'}

    def bind_time_for(nm):
        base, _, side = nm.partition('.')
        if base in ('UpperLeg', 'LowerLeg', 'Foot'):
            return 0.66 if side == 'L' else 0.40
        if side == 'L' and base in arm_bones:
            return 0.0
        if side == 'R' and base in arm_bones:
            return 0.66
        return 0.66

    bind_frames = {}

    def bind_frame_for(nm):
        t = min(walk_grid, key=lambda g: abs(g - bind_time_for(nm)))
        if t not in bind_frames:
            bind_frames[t] = src.world_at(walk_tracks, t)
        return bind_frames[t]

    root_wp0, root_wr0 = src.world_at(walk_tracks, walk_grid[0])
    root_wr = root_wr0[jid['Root']]
    root_wp = root_wp0[jid['Root']]
    src_bind_body = bind_frame_for('Body')[0][jid['Body']]

    def bind_wr_for(ji):
        return bind_frame_for(names[ji])[1][ji]

    # ---------------------------------------------------------------- raw model
    sj = json.load(open(os.path.join(RAW, 'scene.gltf')))
    sb = open(os.path.join(RAW, sj['buffers'][0]['uri']), 'rb').read()
    raw_nodes = sj['nodes']
    raw_parent = {}
    for i, n in enumerate(raw_nodes):
        for c in n.get('children', []):
            raw_parent[c] = i
    raw_world = {}

    def raw_w(i):
        if i in raw_world:
            return raw_world[i]
        lm = node_local_matrix(raw_nodes[i])
        raw_world[i] = B.mat_mul(raw_w(raw_parent[i]), lm) if i in raw_parent else lm
        return raw_world[i]

    raw_mesh_nodes = [i for i, n in enumerate(raw_nodes) if 'mesh' in n]
    raw_meshes = []
    for ni in raw_mesh_nodes:
        M = raw_w(ni)
        mesh = sj['meshes'][raw_nodes[ni]['mesh']]
        prim = mesh['primitives'][0]
        pos3 = [mat_point(M, p) for p in B.accessor_rows(sj, sb, prim['attributes']['POSITION'])]
        # raw normals: apply rotation part of node matrix (spans are negligible)
        nrm3 = []
        for n0 in B.accessor_rows(sj, sb, prim['attributes']['NORMAL']):
            nv = vnorm((n0[0], n0[1], n0[2]))
            nrm3.append(vnorm((M[0][0] * nv[0] + M[0][1] * nv[1] + M[0][2] * nv[2],
                               M[1][0] * nv[0] + M[1][1] * nv[1] + M[1][2] * nv[2],
                               M[2][0] * nv[0] + M[2][1] * nv[1] + M[2][2] * nv[2])))
        uv = B.accessor_rows(sj, sb, prim['attributes']['TEXCOORD_0'])
        idx = [r[0] for r in B.accessor_rows(sj, sb, prim['indices'])]
        raw_meshes.append({'mesh': mesh, 'prim': prim, 'pos': pos3, 'nrm': nrm3, 'uv': uv, 'idx': idx})

    all_pos = [p for m in raw_meshes for p in m['pos']]
    ymin = min(p[1] for p in all_pos)
    ymax = max(p[1] for p in all_pos)
    K = TARGET_HEIGHT / (ymax - ymin)
    CX = 0.13
    CZ = 0.06

    def G(p):
        return ((p[0] - CX) * K, (p[1] - ymin) * K, (p[2] - CZ) * K)

    kMove = TARGET_HEIGHT / SRC_HEIGHT
    print(f'raw height {ymax - ymin:.3f} m -> {TARGET_HEIGHT} m (scale {K:.4f}), body move scale {kMove:.3f}')

    # ---------------------------------------------------------------- target skeleton
    # Joint positions in raw model coordinates (left = +X, forward = +Z).
    RAW_POS = {
        'Root': (CX, 0.0, CZ),
        'Body': (CX, 0.90, 0.055),
        'Hips': (CX, 0.93, 0.055),
        'Abdomen': (CX, 1.06, 0.065),
        'Torso': (CX, 1.21, 0.085),
        'Neck': (CX, 1.43, 0.175),
        'Head': (CX, 1.465, 0.27),
        'Shoulder.L': (0.17, 1.39, 0.10),
        'UpperArm.L': (0.285, 1.36, 0.115),
        'LowerArm.L': (0.27, 1.345, 0.42),
        'Shoulder.R': (0.09, 1.38, 0.10),
        'UpperArm.R': (0.00, 1.34, 0.115),
        'LowerArm.R': (0.035, 1.29, 0.35),
        'UpperLeg.L': (0.22, 0.88, 0.07),
        'LowerLeg.L': (0.26, 0.52, 0.33),
        'Foot.L': (0.34, 0.13, 0.45),
        'UpperLeg.R': (0.04, 0.88, 0.06),
        'LowerLeg.R': (-0.03, 0.50, 0.05),
        'Foot.R': (-0.10, 0.13, -0.15),
    }
    WRIST_RAW = {'L': (0.225, 1.34, 0.665), 'R': (0.055, 1.255, 0.555)}

    t_pos = {}
    for nm, p in RAW_POS.items():
        t_pos[jid[nm]] = G(p)
    # finger roots sit at the wrist; finger children extend from the source lengths
    finger_roots = ('Pinky1', 'Middle1', 'Index1', 'Thumb1')
    finger_chain_names = [f'{f}{k}.{s}' for s in ('L', 'R') for f in ('Pinky', 'Middle', 'Index', 'Thumb') for k in (1, 2, 3)]
    for s in ('L', 'R'):
        w = G(WRIST_RAW[s])
        for f in finger_roots:
            t_pos[jid[f'{f}.{s}']] = w

    # all targets need a bind world rotation from the source Walk frame 0
    t_wr = {}
    for nm, ji in jid.items():
        t_wr[ji] = root_wr if nm == 'Root' else bind_wr_for(ji)

    def depth(ji):
        d = 0
        p = parent.get(ji)
        while p is not None:
            d += 1
            p = parent.get(p)
        return d

    # finger joints beyond the root: follow the source finger lengths scaled
    for nm in finger_chain_names:
        if nm not in jid or nm.endswith('1.L') or nm.endswith('1.R'):
            continue
        ji = jid[nm]
        p = parent[ji]
        pn = names[p]
        t_pos[ji] = vadd(t_pos[p], B.qrot(t_wr[p], vscale(src.rest_t[ji], HAND_SCALE)))
    # tongue / eyelid joints are not weighted; place them inside the head
    for nm in ['Tongue1', 'Tongue2', 'Tongue3', 'Tongue4', 'Tongue5', 'Eyelid.L', 'Eyelid.R']:
        ji = jid[nm]
        p = parent[ji]
        t_pos[ji] = vadd(t_pos[p], B.qrot(t_wr[p], vscale(src.rest_t[ji], K)))
    for nm in ('PoleTarget.L', 'PoleTarget.R'):
        ji = jid[nm]
        t_pos[ji] = G((0.13 + (-0.14 if nm.endswith('R') else 0.14), 0.26, 0.06 + 0.98))

    # target local transforms: rest pose = fitted stride, world rotations = source Walk frame 0
    t_local_t, t_local_r = {}, {}
    for ji in sorted(joints, key=depth):
        p = parent.get(ji)
        if names[ji] == 'Root':
            t_pos[ji] = (0.0, 0.0, 0.0)
            t_wr[ji] = root_wr
        if p is None or p not in t_wr:
            pr = (0.0, 0.0, 0.0, 1.0)
            pp = (0.0, 0.0, 0.0)
        else:
            pr, pp = t_wr[p], t_pos[p]
        if names[ji] in ('Tongue1', 'Tongue2', 'Tongue3', 'Tongue4', 'Tongue5', 'Eyelid.L', 'Eyelid.R', 'PoleTarget.L', 'PoleTarget.R'):
            # keep source rest orientation for unweighted helper joints
            lt = src.rest_t[ji]
            if names[ji].startswith('Pole'):
                lt = vscale(lt, K)
            lr = src.rest_r[ji]
        else:
            d = vsub(t_pos[ji], pp)
            lt = B.qrot(B.qconj(pr), d)
            if names[ji] == 'Root':
                lt = (0.0, 0.0, 0.0)
            lr = B.qmul(B.qconj(pr), t_wr[ji])
        t_local_t[ji] = tuple(lt)
        t_local_r[ji] = B.qnorm(lr)
        if names[ji] not in ('Tongue1', 'Tongue2', 'Tongue3', 'Tongue4', 'Tongue5', 'Eyelid.L', 'Eyelid.R', 'PoleTarget.L', 'PoleTarget.R', 'Root'):
            # verify forward kinematics matches the requested bind position
            pwp = vadd(pp, B.qrot(pr, lt))
            if math.dist(pwp, t_pos[ji]) > 1e-5:
                raise RuntimeError(f'FK mismatch {names[ji]}: {pwp} vs {t_pos[ji]}')

    # ---------------------------------------------------------------- bone segments
    segs = []  # (skin joint index, a, b, group, side)
    skin_joints = joints
    jindex = {ji: k for k, ji in enumerate(joints)}
    skin_jname = [names[ji] for ji in joints]

    def add_seg(name, end_name=None, ext=None, group='', side=None):
        ji = jid[name]
        a = t_pos[ji]
        if end_name is not None:
            b = t_pos[jid[end_name]]
        else:
            b = vadd(a, ext)
        segs.append((jindex[ji], a, b, group, side))

    add_seg('Hips', 'Abdomen', group='torso')
    add_seg('Abdomen', 'Torso', group='torso')
    add_seg('Torso', 'Neck', group='torso')
    add_seg('Neck', 'Head', group='torso')
    add_seg('Head', ext=(0.0, 0.18, 0.03), group='head')
    add_seg('Head', ext=(0.0, -0.04, 0.02), group='head')
    for s in ('L', 'R'):
        add_seg(f'Shoulder.{s}', f'UpperArm.{s}', group='arm', side=s)
        add_seg(f'UpperArm.{s}', f'LowerArm.{s}', group='arm', side=s)
        add_seg(f'LowerArm.{s}', f'Pinky1.{s}', group='arm', side=s)
        for f, kk in (('Pinky', 3), ('Middle', 3), ('Index', 3), ('Thumb', 2)):
            for k in range(1, kk):
                add_seg(f'{f}{k}.{s}', f'{f}{k + 1}.{s}', group='hand', side=s)
            last = jid[f'{f}{kk}.{s}']
            prev = jid[f'{f}{max(1, kk - 1)}.{s}']
            d = vnorm(vsub(t_pos[last], t_pos[prev]))
            add_seg(f'{f}{kk}.{s}', ext=vscale(d, 0.035), group='hand', side=s)
        add_seg(f'UpperLeg.{s}', f'LowerLeg.{s}', group='leg', side=s)
        add_seg(f'LowerLeg.{s}', f'Foot.{s}', group='leg', side=s)
        add_seg(f'Foot.{s}', ext=(0.0, -0.035, 0.21), group='foot', side=s)

    def pick(seg_list, p, topn=3):
        ds = sorted((seg_dist(p, a, b), ji) for ji, a, b, g, s in seg_list)
        top = ds[:topn]
        ws = [(ji, 1.0 / ((d + 0.022) ** 4)) for d, ji in top]
        tot = sum(w for _, w in ws)
        ws = [(ji, w / tot) for ji, w in ws if w / tot > 0.045]
        tot = sum(w for _, w in ws)
        ws = [(ji, w / tot) for ji, w in ws]
        return ws + [(0, 0.0)] * (4 - len(ws))

    # per-submesh candidate bones (raw order: torso, head, hands, pants, boots)
    torso_segs = [s for s in segs if s[3] in ('torso', 'arm') and s[3] != 'head']
    head_segs = [s for s in segs if s[3] == 'head']
    pants_segs = [s for s in segs if skin_jname[s[0]] in ('Hips', 'Abdomen', 'Torso', 'UpperLeg.L', 'LowerLeg.L', 'UpperLeg.R', 'LowerLeg.R')]

    def weights_for(p, role):
        x, y, z = p
        if role == 'torso':
            return pick(torso_segs, p)
        if role == 'head':
            return pick(head_segs, p)
        if role == 'hands':
            side = 'R' if p[0] < 0.0 else 'L'
            cand = [s for s in segs if s[4] == side and s[3] in ('arm', 'hand') and skin_jname[s[0]].split('.')[0] in ('LowerArm', 'Pinky1', 'Pinky2', 'Pinky3', 'Middle1', 'Middle2', 'Middle3', 'Index1', 'Index2', 'Index3', 'Thumb1', 'Thumb2')]
            return pick(cand, p)
        if role == 'pants':
            return pick(pants_segs, p)
        if role == 'boots':
            side = 'R' if p[0] < 0.0 else 'L'
            cand = [s for s in segs if s[4] == side and s[3] in ('leg', 'foot') and skin_jname[s[0]] in (f'LowerLeg.{side}', f'Foot.{side}')]
            return pick(cand, p)
        raise ValueError(role)

    roles = ['torso', 'head', 'hands', 'pants', 'boots']
    raw_by_role = {}
    for m in raw_meshes:
        role = roles[m['prim'].get('material', 0)]
        raw_by_role[role] = m

    # ---------------------------------------------------------------- packer + textures
    packer = B.Packer(sj, sb)
    images, textures = [], []

    def add_image(data, name):
        view = packer.add_raw(data)
        images.append({'bufferView': view, 'mimeType': 'image/jpeg', 'name': name})
        return len(images) - 1

    def add_texture(image_idx):
        textures.append({'source': image_idx, 'sampler': 0})
        return len(textures) - 1

    src_mats = sj.get('materials', [])
    src_texs = sj.get('textures', [])
    src_imgs = sj.get('images', [])
    materials = []
    for role in roles:
        m = src_mats[roles.index(role)]
        pbr = m.get('pbrMetallicRoughness', {})
        mat = {'name': 'Pirat_' + role, 'doubleSided': True,
               'pbrMetallicRoughness': {'metallicFactor': 0.0, 'roughnessFactor': 0.78}}
        if 'baseColorFactor' in pbr:
            mat['pbrMetallicRoughness']['baseColorFactor'] = pbr['baseColorFactor']
        bt = pbr.get('baseColorTexture', {}).get('index')
        if bt is not None:
            im_idx = src_texs[bt]['source']
            im = Image.open(os.path.join(RAW, src_imgs[im_idx]['uri']))
            max_sz = min(1024, max(im.size))
            ii = add_image(jpeg_bytes(im, max_sz, 86), f'zombie_{role}_baseColor')
            mat['pbrMetallicRoughness']['baseColorTexture'] = {'index': add_texture(ii)}
        nt = m.get('normalTexture', {}).get('index')
        if nt is not None:
            im_idx = src_texs[nt]['source']
            im = Image.open(os.path.join(RAW, src_imgs[im_idx]['uri']))
            max_sz = min(512, max(im.size))
            ii = add_image(jpeg_bytes(im, max_sz, 88), f'zombie_{role}_normal')
            mat['normalTexture'] = {'index': add_texture(ii)}
        materials.append(mat)

    # ---------------------------------------------------------------- mesh primitives
    total_v = 0
    g_pos = {}
    for role in roles:
        m = raw_by_role[role]
        pos = [G(p) for p in m['pos']]
        nrm = [vnorm(n) for n in m['nrm']]
        g_pos[role] = pos
        jn, wt = [], []
        for p in pos:
            ws = weights_for(p, role)
            jn.append([w[0] for w in ws])
            wt.append([w[1] for w in ws])
        attrs = {
            'POSITION': packer.add_custom(pos, 5126, 'VEC3', 34962, minmax=True),
            'NORMAL': packer.add_custom(nrm, 5126, 'VEC3', 34962),
            'TEXCOORD_0': packer.add_custom(m['uv'], 5126, 'VEC2', 34962),
            'JOINTS_0': packer.add_custom(jn, 5121, 'VEC4', 34962),
            'WEIGHTS_0': packer.add_custom(wt, 5126, 'VEC4', 34962),
        }
        idx_acc = packer.copy_accessor(m['prim']['indices'])
        m['new_attrs'] = attrs
        m['new_indices'] = idx_acc
        total_v += len(pos)
    prims = [{
        'attributes': raw_by_role[role]['new_attrs'],
        'indices': raw_by_role[role]['new_indices'],
        'material': roles.index(role),
        'mode': 4,
    } for role in roles]

    # ---------------------------------------------------------------- skeleton nodes
    nodes = [{'name': 'CharacterArmature'}]
    node_of = {src.arm: 0}
    for ji in joints:
        node_of[ji] = len(nodes)
        nodes.append({'name': names[ji]})
    mesh_node = len(nodes)
    nodes.append({'name': 'ZombiePirat', 'mesh': 0, 'skin': 0})
    for ji in joints:
        n = nodes[node_of[ji]]
        n['translation'] = [round(x, 6) for x in t_local_t[ji]]
        n['rotation'] = [round(x, 6) for x in t_local_r[ji]]
    # hierarchy
    child_map = {}
    for ji in joints:
        p = parent.get(ji)
        if p is None or p not in node_of:
            pn = 0
        else:
            pn = node_of[p]
        child_map.setdefault(pn, []).append(node_of[ji])
    for pn, ch in child_map.items():
        nodes[pn]['children'] = ch
    nodes[0].setdefault('children', []).append(mesh_node)

    # inverse bind matrices = inverse of the fitted rest world transforms
    ibm_rows = []
    for ji in joints:
        wm = mat_from_trs(t_pos[ji], t_wr[ji], [1.0, 1.0, 1.0])
        im = mat_inv(wm)
        ibm_rows.append([im[r][c] for c in range(4) for r in range(4)])
    ibm_acc = packer.add_custom(ibm_rows, 5126, 'MAT4')

    # ---------------------------------------------------------------- retarget clips
    # Target local translations for the upper leg chain (fixed bone lengths).
    lt_upper = {s: t_local_t[jid[f'UpperLeg.{s}']] for s in ('L', 'R')}
    lt_lower = {s: t_local_t[jid[f'LowerLeg.{s}']] for s in ('L', 'R')}
    shin_local = {}
    for s in ('L', 'R'):
        delta = vsub(t_pos[jid[f'Foot.{s}']], t_pos[jid[f'LowerLeg.{s}']])
        shin_local[s] = B.qrot(B.qconj(t_wr[jid[f'LowerLeg.{s}']]), delta)

    skip_rot = {'Root', 'PoleTarget.L', 'PoleTarget.R'}
    anim_specs = []
    total_keys = 0
    for clip_name, (tracks, grid) in src.clips.items():
        if not grid:
            continue
        nf = len(grid)
        # sample source local rotations/world rotations for all joints per frame
        src_wr_frames = {ji: [None] * nf for ji in joints}
        src_wp_frames = {ji: [None] * nf for ji in joints}
        for fi, t in enumerate(grid):
            wp, wr = src.world_at(tracks, t)
            for ji in joints:
                src_wr_frames[ji][fi] = wr[ji]
                src_wp_frames[ji][fi] = wp[ji]
        body_track = []
        foot_tracks = {'L': [], 'R': []}
        for fi, t in enumerate(grid):
            sbw = src_wp_frames[jid['Body']][fi]
            tbw = vadd(t_pos[jid['Body']], vscale(vsub(sbw, src_bind_body), kMove))
            body_track.append(B.qrot(B.qconj(root_wr), tbw))
            body_wr = src_wr_frames[jid['Body']][fi]
            for s in ('L', 'R'):
                hip = vadd(tbw, B.qrot(body_wr, lt_upper[s]))
                up_wr = src_wr_frames[jid[f'UpperLeg.{s}']][fi]
                knee = vadd(hip, B.qrot(up_wr, lt_lower[s]))
                lo_wr = src_wr_frames[jid[f'LowerLeg.{s}']][fi]
                foot_w = vadd(knee, B.qrot(lo_wr, shin_local[s]))
                foot_tracks[s].append(B.qrot(B.qconj(root_wr), foot_w))

        def emit_track(path, node_idx, times, vals, is_rot):
            if is_rot:
                keep = B.decimate_rot(times, vals, ROT_TOL)
            else:
                keep = B.decimate_lin(times, vals, TRANS_TOL)
            return (path, node_idx, [times[k] for k in keep], [vals[k] for k in keep])

        anim_tracks = []
        for ji in sorted(joints, key=depth):
            nm = names[ji]
            if nm in skip_rot:
                continue
            track_set = tracks.get(ji, {})
            if 'rotation' in track_set:
                qs = [B.qnorm(src.sample(track_set['rotation'], t, True)) for t in grid]
            else:
                qs = [src.rest_r[ji]] * nf
            anim_tracks.append(emit_track('rotation', node_of[ji], grid, qs, True))
        anim_tracks.append(emit_track('translation', node_of[jid['Body']], grid, body_track, False))
        for s in ('L', 'R'):
            anim_tracks.append(emit_track('translation', node_of[jid[f'Foot.{s}']], grid, foot_tracks[s], False))
        for _, _, _, vals in anim_tracks:
            total_keys += len(vals)
        anim_specs.append((clip_name, anim_tracks))

    packer.begin_shared()
    animations = []
    for clip_name, anim_tracks in anim_specs:
        samplers_a, channels = [], []
        for path, ni, times, vals in anim_tracks:
            acc_in = packer.add_floats(times, 'SCALAR')
            acc_out = packer.add_floats(vals, 'VEC4' if path == 'rotation' else 'VEC3')
            samplers_a.append({'input': acc_in, 'output': acc_out, 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers_a) - 1, 'target': {'node': ni, 'path': path}})
        animations.append({'name': clip_name, 'channels': channels, 'samplers': samplers_a})

    out = {
        'asset': {'version': '2.0', 'generator': 'Operation Nightfall bake_zombie.py'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': nodes,
        'meshes': [{'name': 'ZombiePirat', 'primitives': prims}],
        'skins': [{'name': 'ZombieArmature', 'joints': [node_of[ji] for ji in joints], 'inverseBindMatrices': ibm_acc}],
        'materials': materials,
        'textures': textures,
        'images': images,
        'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
        'animations': animations,
        'accessors': packer.accessors,
        'bufferViews': packer.views,
    }
    B.write_glb(OUT_GLB, out, packer.buf)
    # embed weights sanity: every vertex must have weight sum ~1
    print(f'zombie_pirat.glb: {os.path.getsize(OUT_GLB) / 1024:.0f} KB, prims {len(prims)}, verts {total_v}, '
          f'images {len(images)}, clips {len(animations)}, keys {total_keys}')


if __name__ == '__main__':
    main()
