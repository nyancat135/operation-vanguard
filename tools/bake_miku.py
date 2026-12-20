#!/usr/bin/env python3
"""Bake the Sketchfab "Hatsune Miku" model by Tigerar1 into the game character.

Source: models_raw/hatsune-miku/ (scene.gltf, scene.bin, 4 PNG textures).
The source model is a static T-pose mesh (no skeleton, no clips) and is
Sketchfab Standard licensed by Tigerar1.

It is skinned onto the canonical 62-joint character skeleton from
soldier_m.glb. Her arm joints are fitted to her T-pose sleeves and hands so
the two-bone gun IK puts both hands on the gun, and the 36 animation clips
from soldier_m.glb are kept. The twin-tails and face are weighted to the
Head joint so the long hair follows the head. Textures are re-encoded as
compact JPEG files.
"""
import io
import json
import math
import os
import struct
import sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import bake_chars as B  # noqa: E402

RAW = os.path.join(os.path.dirname(ROOT), 'models_raw', 'hatsune-miku')
OUT = os.path.join(ROOT, 'public', 'assets', 'chars')
BASE_GLB = os.path.join(OUT, 'soldier_m.glb')
OUT_GLB = os.path.join(OUT, 'miku.glb')
TARGET_HEIGHT = 1.78


def mat_from_trs(n):
    T = [[1.0 if i == k else 0.0 for k in range(4)] for i in range(4)]
    t = n.get('translation', [0.0, 0.0, 0.0])
    R = n.get('rotation', [0.0, 0.0, 0.0, 1.0])
    S = n.get('scale', [1.0, 1.0, 1.0])
    x, y, z, w = R
    RR = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]
    for i in range(3):
        for k in range(3):
            T[i][k] = RR[i][k] * S[k]
        T[i][3] = t[i]
    return T


def mat_inv4(m):
    a = [list(m[r]) + [1.0 if r == c else 0.0 for c in range(4)] for r in range(4)]
    for col in range(4):
        piv = max(range(col, 4), key=lambda r: abs(a[r][col]))
        a[col], a[piv] = a[piv], a[col]
        f = a[col][col]
        a[col] = [v / f for v in a[col]]
        for r in range(4):
            if r != col and abs(a[r][col]) > 1e-15:
                k = a[r][col]
                a[r] = [a[r][j] - k * a[col][j] for j in range(8)]
    return [row[4:] for row in a]


def seg_dist(p, a, b):
    ab = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
    ap = (p[0] - a[0], p[1] - a[1], p[2] - a[2])
    l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2]
    t = 0.0 if l2 < 1e-12 else max(0.0, min(1.0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2))
    q = (a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t)
    dx, dy, dz = p[0] - q[0], p[1] - q[1], p[2] - q[2]
    return math.sqrt(dx * dx + dy * dy + dz * dz)


def vnorm(v):
    l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) or 1.0
    return (v[0] / l, v[1] / l, v[2] / l)


def jpeg_bytes(im, max_size, quality):
    im = im.convert('RGB')
    if max(im.size) > max_size:
        f = max_size / max(im.size)
        im = im.resize((max(1, round(im.width * f)), max(1, round(im.height * f))), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format='JPEG', quality=quality, optimize=True, progressive=False)
    return buf.getvalue()


def main():
    # ---------------------------------------------------------------- skeleton
    j, b = B.load_glb(BASE_GLB)
    nodes = j['nodes']
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []):
            parent[c] = i
    world_cache = {}

    def world(i):
        if i in world_cache:
            return world_cache[i]
        lm = mat_from_trs(nodes[i])
        if i in parent:
            world_cache[i] = B.mat_mul(world(parent[i]), lm)
        else:
            world_cache[i] = lm
        return world_cache[i]

    def wpos(i):
        M = world(i)
        return (M[0][3], M[1][3], M[2][3])

    skin = j['skins'][0]
    joints = skin['joints']
    joint_index = {ji: k for k, ji in enumerate(joints)}
    jid = {nodes[ji].get('name', ''): ji for ji in joints}
    old_wp = {ji: wpos(ji) for ji in joints}
    old_wr = {}
    for ji in joints:
        M = world(ji)
        R = [[M[r][c] for c in range(3)] for r in range(3)]
        old_wr[ji] = B.q_from_mat(R)

    # ---------------------------------------------------------------- source mesh
    sj = json.load(open(os.path.join(RAW, 'scene.gltf')))
    sb = open(os.path.join(RAW, sj['buffers'][0]['uri']), 'rb').read()
    smeshes = sj['meshes']

    # Source units are centimetres, Z is up, -Y is the front, X is the character's left.
    all_z = []
    arm_ys = []
    for mi, m in enumerate(smeshes):
        for prim in m['primitives']:
            for p in B.accessor_rows(sj, sb, prim['attributes']['POSITION']):
                all_z.append(p[2])
                if mi == 3 and 20.0 < abs(p[0]) < 60.0 and 120.0 < p[2] < 170.0:
                    arm_ys.append(p[1])
    zmin, zmax = min(all_z), max(all_z)
    S = TARGET_HEIGHT / (zmax - zmin)
    y_arm = sum(arm_ys) / len(arm_ys)
    # Put the arm centre-line at the rig arm depth (~0.060 m).
    y_ref = y_arm + 0.060 / S
    print(f'  raw height {zmax - zmin:.2f} cm, scale {S:.6f}, arm y {y_arm:.2f}, y_ref {y_ref:.2f}')

    def G(p):
        return (p[0] * S, (p[2] - zmin) * S, -(p[1] - y_ref) * S)

    def GN(n):
        v = (n[0], n[2], -n[1])
        l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) or 1.0
        return (v[0] / l, v[1] / l, v[2] / l)

    # ---------------------------------------------------------------- fit joints to mesh
    # Miku's T-pose arms slope gently down from the shoulders to her hands.
    # Raw anchors (cm): shoulder, elbow, wrist, middle fingertip.
    new_wp = dict(old_wp)
    arm_chains = {}
    finger_names = [f'{f}{k}{s}' for s in ('.L', '.R') for f in ('Index', 'Middle', 'Ring', 'Pinky') for k in (1, 2, 3, 4)]
    finger_names += [f'Thumb{k}{s}' for s in ('.L', '.R') for k in (1, 2, 3)]
    for side, s in (('.L', 1.0), ('.R', -1.0)):
        chain = [f'Shoulder{side}', f'UpperArm{side}', f'LowerArm{side}', f'Wrist{side}'] + [f'{f}{k}{side}' for f in ('Index', 'Middle', 'Ring', 'Pinky') for k in (1, 2, 3, 4)] + [f'Thumb{k}{side}' for k in (1, 2, 3)]
        arm_chains[s] = [jid[nm] for nm in chain]
        shoulder_p = G((s * 18.5, y_arm, 159.0))
        elbow_p = G((s * 44.0, y_arm, 148.0))
        wrist_p = G((s * 65.0, y_arm, 132.5))
        tip_p = G((s * 79.7, y_arm, 129.5))
        new_wp[jid[f'UpperArm{side}']] = shoulder_p
        new_wp[jid[f'LowerArm{side}']] = elbow_p
        new_wp[jid[f'Wrist{side}']] = wrist_p

        # Hand and fingers: rotate the rig finger offsets to follow Miku's forearm
        # direction and scale them to her hand length.
        ow = old_wp[jid[f'Wrist{side}']]
        ot = old_wp[jid[f'Middle4{side}']]
        old_vec = (ot[0] - ow[0], ot[1] - ow[1], ot[2] - ow[2])
        new_vec = (tip_p[0] - wrist_p[0], tip_p[1] - wrist_p[1], tip_p[2] - wrist_p[2])
        old_len = math.sqrt(sum(v * v for v in old_vec)) or 1.0
        new_len = math.sqrt(sum(v * v for v in new_vec)) or 1.0
        k_hand = new_len / old_len
        ang = math.atan2(new_vec[1], new_vec[0]) - math.atan2(old_vec[1], old_vec[0])
        ca, sa = math.cos(ang), math.sin(ang)
        for nm in [f'{f}{k}{side}' for f in ('Index', 'Middle', 'Ring', 'Pinky') for k in (1, 2, 3, 4)] + [f'Thumb{k}{side}' for k in (1, 2, 3)]:
            ji = jid[nm]
            dx, dy, dz = old_wp[ji][0] - ow[0], old_wp[ji][1] - ow[1], old_wp[ji][2] - ow[2]
            dx, dy, dz = dx * k_hand, dy * k_hand, dz * k_hand
            rx = dx * ca - dy * sa
            ry = dx * sa + dy * ca
            new_wp[ji] = (wrist_p[0] + rx, wrist_p[1] + ry, wrist_p[2] + dz)

    def depth(ji):
        d = 0
        p = parent.get(ji)
        while p is not None:
            d += 1
            p = parent.get(p)
        return d

    arm_set = sorted(set(arm_chains[1.0] + arm_chains[-1.0]), key=depth)
    for ji in arm_set:
        p = parent[ji]
        pr = old_wr[p]
        pw = new_wp.get(p, old_wp[p])
        d = (new_wp[ji][0] - pw[0], new_wp[ji][1] - pw[1], new_wp[ji][2] - pw[2])
        lt = B.qrot(B.qconj(pr), d)
        nodes[ji]['translation'] = [round(x, 6) for x in lt]
    world_cache.clear()
    wp = {ji: wpos(ji) for ji in joints}
    for nm in ('UpperArm.L', 'LowerArm.L', 'Wrist.L', 'Middle4.L', 'UpperArm.R', 'LowerArm.R', 'Wrist.R', 'Middle4.R'):
        print('  joint', nm, [round(v, 3) for v in wp[jid[nm]]])

    # ---------------------------------------------------------------- bone segments for weights
    def add_seg(bones, name, end_name=None, ext=None):
        ji = jid[name]
        a = wp[ji]
        if end_name is not None:
            bb = wp[jid[end_name]]
        else:
            bb = (a[0] + ext[0], a[1] + ext[1], a[2] + ext[2])
        bones.append((joint_index[ji], a, bb))

    torso_bones = []
    add_seg(torso_bones, 'Hips', 'Abdomen')
    add_seg(torso_bones, 'Abdomen', 'Torso')
    add_seg(torso_bones, 'Torso', 'Chest')
    add_seg(torso_bones, 'Chest', 'Neck')
    add_seg(torso_bones, 'Neck', 'Head')
    add_seg(torso_bones, 'Head', ext=(0.0, 0.22, 0.0))
    arm_bones = {1.0: [], -1.0: []}
    leg_bones = {1.0: [], -1.0: []}
    hand_dir = {1.0: (0.0, 0.0, 1.0), -1.0: (0.0, 0.0, 1.0)}
    for side, s in (('.L', 1.0), ('.R', -1.0)):
        w = wp[jid[f'Wrist{side}']]
        tip = wp[jid[f'Middle4{side}']]
        hd = (tip[0] - w[0], tip[1] - w[1], tip[2] - w[2])
        l = math.sqrt(sum(v * v for v in hd)) or 1.0
        hand_dir[s] = (hd[0] / l, hd[1] / l, hd[2] / l)
        ab = arm_bones[s]
        add_seg(ab, f'Shoulder{side}', f'UpperArm{side}')
        add_seg(ab, f'UpperArm{side}', f'LowerArm{side}')
        add_seg(ab, f'LowerArm{side}', f'Wrist{side}')
        add_seg(ab, f'Wrist{side}', f'Middle1{side}')
        for f, kk in (('Index', 4), ('Middle', 4), ('Ring', 4), ('Pinky', 4), ('Thumb', 3)):
            for k in range(1, kk):
                add_seg(ab, f'{f}{k}{side}', f'{f}{k+1}{side}')
            add_seg(ab, f'{f}{kk}{side}', ext=(hand_dir[s][0] * 0.025, hand_dir[s][1] * 0.025, hand_dir[s][2] * 0.025))
        lb = leg_bones[s]
        add_seg(lb, f'UpperLeg{side}', f'LowerLeg{side}')
        add_seg(lb, f'LowerLeg{side}', f'Foot{side}')
        add_seg(lb, f'Foot{side}', ext=(s * 0.04, -0.05, 0.14))

    head_joint = joint_index[jid['Head']]

    def weights_for(p, force_head=False):
        if force_head:
            return [(head_joint, 1.0), (0, 0.0), (0, 0.0), (0, 0.0)]
        x, y, z = p
        s = 1.0 if x >= 0 else -1.0
        if y > 1.02 and abs(x) > 0.145:
            cand = arm_bones[s]
        else:
            cand = list(torso_bones) + list(leg_bones[s])
            if abs(x) < 0.065:
                cand += leg_bones[-s]
            if y > 1.20 and abs(x) > 0.085:
                cand += [arm_bones[s][0], arm_bones[s][1]]
        ds = []
        for bi, a, bb in cand:
            d = seg_dist(p, a, bb)
            ds.append((d, bi))
        ds.sort()
        top = ds[:3]
        ws = [(bi, 1.0 / ((d + 0.018) ** 4)) for d, bi in top]
        tot = sum(w for _, w in ws)
        ws = [(bi, w / tot) for bi, w in ws if w / tot > 0.04]
        tot = sum(w for _, w in ws)
        ws = [(bi, w / tot) for bi, w in ws]
        out = [(bi, w) for bi, w in ws] + [(0, 0.0)] * (4 - len(ws))
        return out[:4]

    # ---------------------------------------------------------------- append helpers
    buf = bytearray(b)
    views = j['bufferViews']
    accs = j['accessors']

    def add_view(data, target=None):
        while len(buf) % 4:
            buf.append(0)
        off = len(buf)
        buf.extend(data)
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target is not None:
            v['target'] = target
        views.append(v)
        return len(views) - 1

    def add_acc_f32(rows, typ, target=None, minmax=False):
        flat = [float(x) for r in rows for x in (r if isinstance(r, (tuple, list)) else (r,))]
        v = add_view(struct.pack('<%df' % len(flat), *flat), target)
        n = B.NCOMP[typ]
        a = {'bufferView': v, 'componentType': 5126, 'count': len(rows), 'type': typ}
        if minmax:
            a['min'] = [min(r[k] for r in rows) for k in range(n)]
            a['max'] = [max(r[k] for r in rows) for k in range(n)]
        accs.append(a)
        return len(accs) - 1

    def add_acc_u16(rows):
        flat = [int(r[0] if isinstance(r, (tuple, list)) else r) for r in rows]
        v = add_view(struct.pack('<%dH' % len(flat), *flat), 34963)
        accs.append({'bufferView': v, 'componentType': 5123, 'count': len(rows), 'type': 'SCALAR'})
        return len(accs) - 1

    def add_acc_u8(rows, typ):
        flat = [int(x) for r in rows for x in r]
        v = add_view(struct.pack('<%dB' % len(flat), *flat), 34962)
        accs.append({'bufferView': v, 'componentType': 5121, 'count': len(rows), 'type': typ})
        return len(accs) - 1

    # ---------------------------------------------------------------- materials / textures
    images, textures = [], []
    tex_cache = {}

    def get_jpeg(uri, max_size, quality, label):
        key = (uri, max_size, quality)
        if key not in tex_cache:
            im = Image.open(os.path.join(RAW, uri))
            data = jpeg_bytes(im, max_size, quality)
            images.append({'bufferView': add_view(data), 'mimeType': 'image/jpeg', 'name': label})
            textures.append({'source': len(images) - 1, 'sampler': 0})
            tex_cache[key] = len(textures) - 1
        return tex_cache[key]

    new_mats = []
    mat_map = []
    src_mat_names = {'body': 'Body', 'body_parts': 'BodyParts', 'face': 'Face', 'hair': 'Hair'}
    for mi, sm in enumerate(sj['materials']):
        name = sm.get('name', f'material_{mi}')
        short = src_mat_names.get(name, name)
        pbr = {'metallicFactor': 0.0, 'roughnessFactor': 0.72}
        bt = sm.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if bt:
            tex_idx = sj['textures'][bt['index']]['source']
            uri = sj['images'][tex_idx]['uri']
            pbr['baseColorTexture'] = {'index': get_jpeg(uri, 512, 92, f'miku_{short}_diffuse')}
        new_mats.append({'name': 'Miku_' + short, 'doubleSided': True, 'pbrMetallicRoughness': pbr})
        mat_map.append(len(new_mats) - 1)
    j['materials'] = new_mats
    j['textures'] = textures
    j['images'] = images
    j['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]

    # ---------------------------------------------------------------- mesh primitives
    prims = []
    total_v = 0
    head_mats = {'hair', 'face'}
    for mi, m in enumerate(smeshes):
        for prim in m['primitives']:
            src = prim['attributes']
            pos_src = B.accessor_rows(sj, sb, src['POSITION'])
            nrm_src = B.accessor_rows(sj, sb, src['NORMAL'])
            uv_src = B.accessor_rows(sj, sb, src['TEXCOORD_0'])
            pos = [G(p) for p in pos_src]
            nrm = [GN(n) for n in nrm_src]
            mat_name = sj['materials'][prim.get('material', 0)].get('name', '')
            force_head = mat_name in head_mats
            jn, wt = [], []
            for p in pos:
                ws = weights_for(p, force_head)
                jn.append([w[0] for w in ws])
                wt.append([w[1] for w in ws])
            idx = [r[0] for r in B.accessor_rows(sj, sb, prim['indices'])]
            attrs = {
                'POSITION': add_acc_f32(pos, 'VEC3', 34962, minmax=True),
                'NORMAL': add_acc_f32(nrm, 'VEC3', 34962),
                'TEXCOORD_0': add_acc_f32(uv_src, 'VEC2', 34962),
                'JOINTS_0': add_acc_u8(jn, 'VEC4'),
                'WEIGHTS_0': add_acc_f32(wt, 'VEC4'),
            }
            prims.append({
                'attributes': attrs,
                'indices': add_acc_u16(idx),
                'material': mat_map[prim.get('material', 0)],
                'mode': 4,
            })
            total_v += len(pos)
    j['meshes'] = [{'name': 'HatsuneMiku', 'primitives': prims}]

    # ---------------------------------------------------------------- inverse bind matrices
    ibm = []
    for ji in joints:
        im = mat_inv4(world(ji))
        ibm.append([im[r][c] for c in range(4) for r in range(4)])
    skin['inverseBindMatrices'] = add_acc_f32(ibm, 'MAT4')

    # ---------------------------------------------------------------- nodes / scene
    for i, n in enumerate(nodes):
        if 'mesh' in n or n.get('name', '').startswith('PT.'):
            n.pop('mesh', None)
            n.pop('skin', None)
            n.pop('children', None)
            n['name'] = 'Unused_%d' % i
    root_node = next(i for i, n in enumerate(nodes) if n.get('name') == 'CharacterArmature')
    mesh_node = len(nodes)
    nodes.append({'name': 'HatsuneMiku', 'mesh': 0, 'skin': 0})
    root_joint = next(ji for ji in joints if ji not in parent or parent[ji] == root_node)
    nodes[root_node]['children'] = [root_joint, mesh_node]
    j['scenes'] = [{'nodes': [root_node]}]
    j['scene'] = 0
    for k in ('cameras', 'extensionsUsed', 'extensionsRequired'):
        j.pop(k, None)
    j['asset'] = {
        'version': '2.0',
        'generator': 'Operation Nightfall bake_miku.py',
        'extras': {
            'title': 'Hatsune Miku',
            'author': 'Tigerar1 (https://sketchfab.com/allanromanreyes)',
            'license': 'SKETCHFAB Standard (https://sketchfab.com/licenses)',
            'source': 'https://sketchfab.com/3d-models/hatsune-miku-34f3e7daa4c64c8a8000ae7f90b01ceb',
        },
    }

    B.write_glb(OUT_GLB, j, buf)
    print(f'miku.glb: {os.path.getsize(OUT_GLB) / 1024:.0f} KB, prims {len(prims)}, verts {total_v}, images {len(images)}, clips {len(j["animations"])}')


if __name__ == '__main__':
    main()
