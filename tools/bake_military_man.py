#!/usr/bin/env python3
"""Bake the static Sketchfab Military Man model into a playable game character.

The source model is a static T-pose mesh (no skeleton, no clips). It is skinned
onto the existing cannonical 62-joint character skeleton from soldier_m.glb,
whose arm joints are fitted to the Military Man arm proportions so the gun IK
puts his hands on the gun. The 36 clips of soldier_m.glb are kept unchanged.
Textures are re-encoded as compact JPEG files.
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

RAW = os.path.join(os.path.dirname(ROOT), 'models_raw', 'military-man')
OUT = os.path.join(ROOT, 'public', 'assets', 'chars')
BASE_GLB = os.path.join(OUT, 'soldier_m.glb')
OUT_GLB = os.path.join(OUT, 'military_man.glb')
TARGET_HEIGHT = 1.86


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

    # name -> node id, restricted to skeleton joints
    skin = j['skins'][0]
    joints = skin['joints']
    joint_index = {ji: k for k, ji in enumerate(joints)}
    jid = {nodes[ji].get('name', ''): ji for ji in joints}
    old_wp = {ji: wpos(ji) for ji in joints}
    old_wr = {}
    for ji in joints:
        M = world(ji)
        # rotation part of the world matrix (scale is 1 in this rig)
        R = [[M[r][c] for c in range(3)] for r in range(3)]
        old_wr[ji] = B.q_from_mat(R)

    # ------------------------------------------------ fit arm joints to mesh
    # Raw military arm: shoulder ~19 cm, wrist ~77 cm, fingertips ~106.7 cm;
    # height 182.4 cm. Placed in metres with the same arm height as the rig.
    new_wp = dict(old_wp)
    arm_chains = {}
    finger_names = [f'{f}{k}{s}' for s in ('.L', '.R') for f in ('Index', 'Middle', 'Ring', 'Pinky') for k in (1, 2, 3, 4)]
    finger_names += [f'Thumb{k}{s}' for s in ('.L', '.R') for k in (1, 2, 3)]
    for side, s in (('.L', 1.0), ('.R', -1.0)):
        chain = [f'UpperArm{side}', f'LowerArm{side}', f'Wrist{side}'] + [f'{f}{k}{side}' for f in ('Index', 'Middle', 'Ring', 'Pinky') for k in (1, 2, 3, 4)] + [f'Thumb{k}{side}' for k in (1, 2, 3)]
        arm_chains[s] = [jid[nm] for nm in chain]
        ua, la, wr = jid[f'UpperArm{side}'], jid[f'LowerArm{side}'], jid[f'Wrist{side}']
        new_wp[ua] = (s * 0.200, old_wp[ua][1], 0.060)
        new_wp[la] = (s * 0.453, old_wp[la][1], 0.060)
        new_wp[wr] = (s * 0.780, old_wp[wr][1], 0.075)
        for nm in (f'Index1{side}', f'Index2{side}', f'Index3{side}', f'Index4{side}', f'Middle1{side}', f'Middle2{side}', f'Middle3{side}', f'Middle4{side}',
                   f'Ring1{side}', f'Ring2{side}', f'Ring3{side}', f'Ring4{side}', f'Pinky1{side}', f'Pinky2{side}', f'Pinky3{side}', f'Pinky4{side}',
                   f'Thumb1{side}', f'Thumb2{side}', f'Thumb3{side}'):
            ji = jid[nm]
            ox, oy, oz = old_wp[ji]
            nx = s * (0.780 + (abs(ox) - 0.568) * 1.25)
            nz = 0.075 + (oz - 0.086) * 1.0
            new_wp[ji] = (nx, oy, nz)

    # rewrite local translations in parent-first order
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

    # ---------------------------------------------------------------- source mesh
    sj = json.load(open(os.path.join(RAW, 'scene.gltf')))
    sb = open(os.path.join(RAW, sj['buffers'][0]['uri']), 'rb').read()
    smeshes = sj['meshes']
    all_z = []
    for m in smeshes:
        for prim in m['primitives']:
            for p in B.accessor_rows(sj, sb, prim['attributes']['POSITION']):
                all_z.append(p[2])
    zmin, zmax = min(all_z), max(all_z)
    S = TARGET_HEIGHT / (zmax - zmin)
    # align depth so the straight arm mesh sits at the rig arm depth (~0.06)
    arm_ys = []
    for mi in (6, 1):
        for prim in smeshes[mi]['primitives']:
            for p in B.accessor_rows(sj, sb, prim['attributes']['POSITION']):
                if p[0] > 30 and 130 < p[2] < 150:
                    arm_ys.append(p[1])
    y_ref = (sum(arm_ys) / len(arm_ys)) + 0.060 / S
    print(f'  raw height {zmax - zmin:.2f} cm, scale {S:.6f}, y_ref {y_ref:.2f} cm')

    def G(p):
        return (p[0] * S, (p[2] - zmin) * S, -(p[1] - y_ref) * S)

    def GN(n):
        v = (n[0], n[2], -n[1])
        l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) or 1.0
        return (v[0] / l, v[1] / l, v[2] / l)

    # ---------------------------------------------------------------- bone segments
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
    add_seg(torso_bones, 'Head', ext=(0.0, 0.18, 0.0))
    arm_bones = {1.0: [], -1.0: []}
    leg_bones = {1.0: [], -1.0: []}
    for side, s in (('.L', 1.0), ('.R', -1.0)):
        ab = arm_bones[s]
        add_seg(ab, f'Shoulder{side}', f'UpperArm{side}')
        add_seg(ab, f'UpperArm{side}', f'LowerArm{side}')
        add_seg(ab, f'LowerArm{side}', f'Wrist{side}')
        add_seg(ab, f'Wrist{side}', f'Middle1{side}')
        for f, kk in (('Index', 4), ('Middle', 4), ('Ring', 4), ('Pinky', 4), ('Thumb', 3)):
            for k in range(1, kk):
                add_seg(ab, f'{f}{k}{side}', f'{f}{k+1}{side}')
            add_seg(ab, f'{f}{kk}{side}', ext=(s * 0.025, 0.0, 0.0))
        lb = leg_bones[s]
        add_seg(lb, f'UpperLeg{side}', f'LowerLeg{side}')
        add_seg(lb, f'LowerLeg{side}', f'Foot{side}')
        add_seg(lb, f'Foot{side}', ext=(s * 0.04, -0.05, 0.14))

    def weights_for(p):
        x, y, z = p
        s = 1.0 if x >= 0 else -1.0
        if y > 1.15 and abs(x) > 0.245:
            cand = arm_bones[s]
        else:
            cand = list(torso_bones) + list(leg_bones[s])
            if abs(x) < 0.07:
                cand += leg_bones[-s]
            if y > 1.18 and abs(x) > 0.09:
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

    # ---------------------------------------------------------------- materials
    def tex_source(m, key):
        sg = m.get('extensions', {}).get('KHR_materials_pbrSpecularGlossiness', {})
        t = sg.get(key) or m.get(key)
        if not t:
            return None
        return sj['textures'][t['index']]['source']

    images, textures = [], []

    def get_jpeg(img_idx, max_size, quality, label):
        im = Image.open(os.path.join(RAW, sj['images'][img_idx]['uri']))
        data = jpeg_bytes(im, max_size, quality)
        images.append({'bufferView': add_view(data), 'mimeType': 'image/jpeg', 'name': label})
        textures.append({'source': len(images) - 1, 'sampler': 0})
        return len(textures) - 1

    roughness = {'Body': 0.78, 'Bottom': 0.8, 'Glove': 0.65, 'Hair': 0.85, 'material': 0.7, 'Shoes': 0.6, 'material_6': 0.72}
    new_mats = []
    mat_map = []
    for mi, sm in enumerate(sj['materials']):
        name = sm.get('name', f'material_{mi}')
        pbr = {'metallicFactor': 0.0, 'roughnessFactor': roughness.get(name, 0.75)}
        di = tex_source(sm, 'diffuseTexture')
        if di is not None:
            pbr['baseColorTexture'] = {'index': get_jpeg(di, 1024, 88, f'military_{name}_diffuse')}
        nm = tex_source(sm, 'normalTexture')
        mat = {'name': 'Military_' + name, 'doubleSided': True, 'pbrMetallicRoughness': pbr}
        if nm is not None:
            mat['normalTexture'] = {'index': get_jpeg(nm, 1024, 90, f'military_{name}_normal')}
        new_mats.append(mat)
        mat_map.append(len(new_mats) - 1)
    j['materials'] = new_mats
    j['textures'] = textures
    j['images'] = images
    j['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]

    # ---------------------------------------------------------------- mesh primitives
    prims = []
    total_v = 0
    for mi, m in enumerate(smeshes):
        for prim in m['primitives']:
            src = prim['attributes']
            pos_src = B.accessor_rows(sj, sb, src['POSITION'])
            nrm_src = B.accessor_rows(sj, sb, src['NORMAL'])
            uv_src = B.accessor_rows(sj, sb, src['TEXCOORD_0'])
            pos = [G(p) for p in pos_src]
            nrm = [GN(n) for n in nrm_src]
            jn, wt = [], []
            for p in pos:
                ws = weights_for(p)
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
    j['meshes'] = [{'name': 'MilitaryMan', 'primitives': prims}]

    # ---------------------------------------------------------------- inverse bind matrices
    ibm = []
    for ji in joints:
        im = mat_inv4(world(ji))
        ibm.append([im[r][c] for c in range(4) for r in range(4)])
    skin['inverseBindMatrices'] = add_acc_f32(ibm, 'MAT4')

    # ---------------------------------------------------------------- nodes / scene
    # clear the old mesh nodes so no node points at a removed mesh
    for i, n in enumerate(nodes):
        if 'mesh' in n or n.get('name', '').startswith('PT.'):
            n.pop('mesh', None)
            n.pop('skin', None)
            n.pop('children', None)
            n['name'] = 'Unused_%d' % i
    root_node = next(i for i, n in enumerate(nodes) if n.get('name') == 'CharacterArmature')
    mesh_node = len(nodes)
    nodes.append({'name': 'MilitaryMan', 'mesh': 0, 'skin': 0})
    root_joint = next(ji for ji in joints if ji not in parent or parent[ji] == root_node)
    nodes[root_node]['children'] = [root_joint, mesh_node]
    j['scenes'] = [{'nodes': [root_node]}]
    j['scene'] = 0
    for k in ('cameras', 'extensionsUsed', 'extensionsRequired'):
        j.pop(k, None)
    j['asset'] = {'version': '2.0', 'generator': 'Operation Nightfall bake_military_man.py'}

    B.write_glb(OUT_GLB, j, buf)
    print(f'military_man.glb: {os.path.getsize(OUT_GLB) / 1024:.0f} KB, prims {len(prims)}, verts {total_v}, images {len(images)}, clips {len(j["animations"])}')


if __name__ == '__main__':
    main()
