#!/usr/bin/env python3
"""Bake the Sketchfab Chun-Li and Forest soldier models into compact game GLBs.

Both source models have no animation clips, so the 36 clips from
tools/operator_source.glb are retargeted onto their skeletons here.
The Forest soldier 8192x8192 textures are resized and embedded as JPEG.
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

RAW = os.path.join(os.path.dirname(ROOT), 'models_raw')
OUT = os.path.join(ROOT, 'public', 'assets', 'chars')
ROT_TOL = math.radians(1.0)
TRANS_TOL = 0.0012
POS_SCALE = 1.0


# ----------------------------------------------------------------------------
# 4x4 matrix helpers (rows)
# ----------------------------------------------------------------------------
def mat_identity():
    return [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]]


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


def mat_inv_general(m):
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


def vnorm(v):
    l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) or 1.0
    return (v[0] / l, v[1] / l, v[2] / l)


def mat_decompose(m):
    s = [math.sqrt(m[0][c] ** 2 + m[1][c] ** 2 + m[2][c] ** 2) or 1.0 for c in range(3)]
    R = [[m[r][c] / s[c] for c in range(3)] for r in range(3)]
    t = (m[0][3], m[1][3], m[2][3])
    return t, B.q_from_mat(R), s


def normal_transform(m, n):
    inv = mat_inv_general(m)
    nx = inv[0][0] * n[0] + inv[1][0] * n[1] + inv[2][0] * n[2]
    ny = inv[0][1] * n[0] + inv[1][1] * n[1] + inv[2][1] * n[2]
    nz = inv[0][2] * n[0] + inv[1][2] * n[1] + inv[2][2] * n[2]
    return vnorm((nx, ny, nz))


def q_between(a, b):
    a = vnorm(a)
    b = vnorm(b)
    d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    if d > 0.999999:
        return (0.0, 0.0, 0.0, 1.0)
    if d < -0.999999:
        # 180 degrees: pick an axis perpendicular to a
        ref = (1.0, 0.0, 0.0) if abs(a[0]) < 0.8 else (0.0, 0.0, 1.0)
        ax = B.qrot((0, 0, 0, 1), ref)
        axis = (a[1] * ax[2] - a[2] * ax[1], a[2] * ax[0] - a[0] * ax[2], a[0] * ax[1] - a[1] * ax[0])
        axis = vnorm(axis)
        return (axis[0], axis[1], axis[2], 0.0)
    cx = a[1] * b[2] - a[2] * b[1]
    cy = a[2] * b[0] - a[0] * b[2]
    cz = a[0] * b[1] - a[1] * b[0]
    q = (cx, cy, cz, 1.0 + d)
    return B.qnorm(q)


# ----------------------------------------------------------------------------
# Bone maps for the two Sketchfab skeletons
# ----------------------------------------------------------------------------
def finger_old_names(side):
    out = []
    for finger, label in (('Thumb', 'thumb'), ('Index', 'index'), ('Middle', 'middle'), ('Ring', 'ring'), ('Pinky', 'pinky')):
        for k in range(1, 4):
            out.append((f'{side}Hand{finger}{k}', f'{label}_0{k}_'))
    return out


def chunli_map(nodes, joints):
    names = {ji: nodes[ji].get('name', '') for ji in joints}

    def find(prefix):
        hits = [ji for ji in joints if names[ji] == prefix or names[ji].startswith(prefix)]
        if not hits:
            raise KeyError(prefix)
        return hits[0]

    m = {
        'Hips': find('pelvis_05'), 'Spine': find('spine_01_06'), 'Spine1': find('spine_02_07'), 'Spine2': find('spine_03_08'),
        'Neck': find('neck_01_077'), 'Head': find('head_079'),
        'LeftShoulder': find('clavicle_l_011'), 'LeftArm': find('upperarm_l_012'), 'LeftForeArm': find('lowerarm_l_013'), 'LeftHand': find('hand_l_014'),
        'RightShoulder': find('clavicle_r_044'), 'RightArm': find('upperarm_r_045'), 'RightForeArm': find('lowerarm_r_046'), 'RightHand': find('hand_r_047'),
        'LeftUpLeg': find('thigh_l_0168'), 'LeftLeg': find('calf_l_0169'), 'LeftFoot': find('foot_l_0172'),
        'RightUpLeg': find('thigh_r_0179'), 'RightLeg': find('calf_r_0180'), 'RightFoot': find('foot_r_0183'),
    }
    for side, s in (('Left', 'l'), ('Right', 'r')):
        for old_name, pref in finger_old_names(side):
            m[old_name] = find(pref + s)
    return m


def forest_map(nodes, joints):
    names = {ji: nodes[ji].get('name', '') for ji in joints}

    def find(prefix):
        for ji in joints:
            if names[ji].startswith(prefix + '_'):
                return ji
        raise KeyError(prefix)

    def bn(num):
        return find(f'Bone.{num:03d}')

    m = {
        'Hips': bn(1), 'Spine': bn(2), 'Spine1': bn(3), 'Neck': bn(4), 'Head': bn(5),
        'LeftShoulder': bn(6), 'RightShoulder': bn(35),
        'LeftArm': bn(13), 'LeftForeArm': bn(14), 'LeftHand': bn(15),
        'RightArm': bn(36), 'RightForeArm': bn(37), 'RightHand': bn(38),
        'LeftUpLeg': bn(7), 'LeftLeg': bn(8), 'LeftFoot': bn(9),
        'RightUpLeg': bn(10), 'RightLeg': bn(11), 'RightFoot': bn(12),
    }
    fingers_left = {
        'Thumb': (16, 17, 18), 'Index': (19, 23, 27), 'Middle': (20, 24, 28), 'Ring': (21, 25, 29), 'Pinky': (22, 26, 30),
    }
    fingers_right = {
        'Thumb': (39, 40, 41), 'Index': (42, 46, 50), 'Middle': (43, 47, 51), 'Ring': (44, 48, 52), 'Pinky': (45, 49, 53),
    }
    for side, table in (('Left', fingers_left), ('Right', fingers_right)):
        for finger, nums in table.items():
            for k, num in enumerate(nums, start=1):
                m[f'{side}Hand{finger}{k}'] = bn(num)
    return m


# old bone -> main child used for limb direction (child name, fallback child name)
PRIMARY = {
    'Hips': ('Spine', None), 'Spine': ('Spine1', None), 'Spine1': ('Spine2', 'Neck'), 'Spine2': ('Neck', None),
    'Neck': ('Head', None), 'Head': ('HeadTop_End', None),
    'LeftShoulder': ('LeftArm', None), 'LeftArm': ('LeftForeArm', None), 'LeftForeArm': ('LeftHand', None), 'LeftHand': ('LeftHandMiddle1', None),
    'RightShoulder': ('RightArm', None), 'RightArm': ('RightForeArm', None), 'RightForeArm': ('RightHand', None), 'RightHand': ('RightHandMiddle1', None),
    'LeftUpLeg': ('LeftLeg', None), 'LeftLeg': ('LeftFoot', None), 'LeftFoot': ('LeftToeBase', None),
    'RightUpLeg': ('RightLeg', None), 'RightLeg': ('RightFoot', None), 'RightFoot': ('RightToeBase', None),
}
for side in ('Left', 'Right'):
    for finger in ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky'):
        for k in range(1, 3):
            PRIMARY[f'{side}Hand{finger}{k}'] = (f'{side}Hand{finger}{k + 1}', None)


# ----------------------------------------------------------------------------
# Texture helpers
# ----------------------------------------------------------------------------
def jpeg_bytes(im, max_size, quality):
    im = im.convert('RGB')
    if max(im.size) > max_size:
        f = max_size / max(im.size)
        im = im.resize((max(1, round(im.width * f)), max(1, round(im.height * f))), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format='JPEG', quality=quality, optimize=True, progressive=False)
    return buf.getvalue()


def add_image(packer, images, data, name):
    view = packer.add_raw(data)
    images.append({'bufferView': view, 'mimeType': 'image/jpeg', 'name': name})
    return len(images) - 1


def add_texture(textures, samplers, image_index):
    textures.append({'source': image_index, 'sampler': 0})
    return len(textures) - 1


# ----------------------------------------------------------------------------
# Main baker
# ----------------------------------------------------------------------------
def bake(kind, src_dir, out_name, target_height, opts):
    old = B.OldRig()
    path = os.path.join(src_dir, 'scene.gltf')
    j = json.load(open(path))
    b = open(os.path.join(src_dir, j['buffers'][0]['uri']), 'rb').read()
    nodes = j['nodes']
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []):
            parent[c] = i

    world = {}

    def get_world(i):
        if i in world:
            return world[i]
        lm = node_local_matrix(nodes[i])
        if i in parent:
            world[i] = B.mat_mul(get_world(parent[i]), lm)
        else:
            world[i] = lm
        return world[i]

    for i in range(len(nodes)):
        get_world(i)

    skin = j['skins'][0]
    joints = list(skin['joints'])
    joint_set = set(joints)
    skin_mesh_nodes = [i for i, n in enumerate(nodes) if 'mesh' in n and n.get('skin', 0) == 0]
    if not skin_mesh_nodes:
        raise RuntimeError('no skinned mesh node')

    # --- mapping target joint <- old bone name ---
    mapping_old = chunli_map(nodes, joints) if kind == 'chunli' else forest_map(nodes, joints)
    mapped = {}  # target joint -> old joint
    mapped_by_old = {}
    for old_name, tji in mapping_old.items():
        if old_name not in old.idx_by_name:
            print(f'  WARN: old has no bone {old_name}')
            continue
        mapped[tji] = old.idx_by_name[old_name]
        mapped_by_old[old_name] = tji
    print(f'[{kind}] mapped {len(mapped)} bones to old rig')

    # --- bind space -> rendered Y-up world (derived from the hip joint) ---
    ibm_rows = B.accessor_rows(j, b, skin['inverseBindMatrices'])
    hip_ji = mapping_old['Hips']
    hip_k = joints.index(hip_ji)
    hv = ibm_rows[hip_k]
    hip_IBM = [[hv[c * 4 + r] for c in range(4)] for r in range(4)]
    A = B.mat_mul(world[hip_ji], hip_IBM)
    A_rot = [[A[r][c] for c in range(3)] for r in range(3)]
    bind_world_raw = {}
    for k, ji in enumerate(joints):
        vals = ibm_rows[k]
        IBM = [[vals[c * 4 + r] for c in range(4)] for r in range(4)]
        bind_world_raw[ji] = B.mat_mul(A, mat_inv_general(IBM))

    # --- mesh vertex world positions to find height / ground ---
    all_y = []
    for ni in skin_mesh_nodes:
        for prim in j['meshes'][nodes[ni]['mesh']]['primitives']:
            for p in B.accessor_rows(j, b, prim['attributes']['POSITION']):
                all_y.append(mat_point(A, p)[1])
    min_y, max_y = min(all_y), max(all_y)
    S = target_height / (max_y - min_y)
    print(f'[{kind}] raw height {max_y - min_y:.3f} m, minY {min_y:.3f}, scale {S:.4f} -> {target_height} m')

    def G(p):
        return (p[0] * S, (p[1] - min_y) * S, p[2] * S)

    bind_wp, bind_wr = {}, {}
    for ji in joints:
        t, r, _ = mat_decompose(bind_world_raw[ji])
        bind_wp[ji] = G(t)
        bind_wr[ji] = r

    # --- new joint hierarchy: nearest joint ancestor, optional explicit reparent ---
    new_parent = {}
    for ji in joints:
        p = parent.get(ji)
        while p is not None and p not in joint_set:
            p = parent.get(p)
        new_parent[ji] = p
    for child_name, par_name in opts.get('reparent', {}).items():
        cji = mapping_old[child_name]
        pji = mapping_old[par_name]
        new_parent[cji] = pji
        print(f'  reparent {nodes[cji].get("name", "")[:10]} under {nodes[pji].get("name", "")[:10]}')

    children = {ji: [] for ji in joints}
    roots = []
    for ji in joints:
        p = new_parent[ji]
        if p is None:
            roots.append(ji)
        else:
            children[p].append(ji)
    for ji in joints:
        if children[ji]:
            nodes[ji]['children'] = children[ji]
        else:
            nodes[ji].pop('children', None)

    # hierarchy order (parents first)
    order = []

    def walk(ji):
        order.append(ji)
        for c in children[ji]:
            walk(c)

    for r in roots:
        walk(r)
    assert len(order) == len(joints), 'joint hierarchy cycle or missing joint'

    # --- bind local transforms ---
    bind_local_p, bind_local_r = {}, {}
    for ji in order:
        p = new_parent[ji]
        wp, wr = bind_wp[ji], bind_wr[ji]
        if p is None:
            bind_local_p[ji] = wp
            bind_local_r[ji] = wr
        else:
            pr, pp = bind_wr[p], bind_wp[p]
            d = (wp[0] - pp[0], wp[1] - pp[1], wp[2] - pp[2])
            bind_local_p[ji] = B.qrot(B.qconj(pr), d)
            bind_local_r[ji] = B.qmul(B.qconj(pr), wr)

    # --- rest alignment swing for each mapped bone ---
    swing = {}
    for old_name, tji in mapped_by_old.items():
        rel = PRIMARY.get(old_name)
        if rel is None:
            swing[tji] = (0.0, 0.0, 0.0, 1.0)
            continue
        child_name = rel[0]
        if child_name not in mapped_by_old and rel[1] is not None:
            child_name = rel[1]
        if child_name not in mapped_by_old:
            swing[tji] = (0.0, 0.0, 0.0, 1.0)
            continue
        tA, tB = tji, mapped_by_old[child_name]
        ojA, ojB = old.idx_by_name[old_name], old.idx_by_name[child_name]
        td = (bind_wp[tB][0] - bind_wp[tA][0], bind_wp[tB][1] - bind_wp[tA][1], bind_wp[tB][2] - bind_wp[tA][2])
        od = (old.rest_wp[ojB][0] - old.rest_wp[ojA][0], old.rest_wp[ojB][1] - old.rest_wp[ojA][1], old.rest_wp[ojB][2] - old.rest_wp[ojA][2])
        if math.sqrt(sum(v * v for v in td)) < 1e-5 or math.sqrt(sum(v * v for v in od)) < 1e-5:
            swing[tji] = (0.0, 0.0, 0.0, 1.0)
        else:
            swing[tji] = q_between(td, od)
    base_rot = {tji: B.qmul(swing[tji], bind_wr[tji]) for tji in mapped}

    # --- rename mapped joints to canonical names used by the game's rig helper ---
    for old_name, tji in mapped_by_old.items():
        nodes[tji]['name'] = old_name
    hip_target = mapped_by_old['Hips']
    hip_old = old.idx_by_name['Hips']

    # --- packer + meshes ---
    packer = B.Packer(j, b)
    new_meshes = []
    mesh_node_remap = {}
    src_prim_mats = []
    for ni in skin_mesh_nodes:
        mi = nodes[ni]['mesh']
        mesh = j['meshes'][mi]
        prims = []
        for prim in mesh['primitives']:
            attrs_src = prim['attributes']
            pos = B.accessor_rows(j, b, attrs_src['POSITION'])
            nrm = B.accessor_rows(j, b, attrs_src['NORMAL']) if 'NORMAL' in attrs_src else None
            npos = [G(mat_point(A, p)) for p in pos]
            attrs = {'POSITION': packer.add_vec3(npos)}
            if nrm is not None:
                attrs['NORMAL'] = packer.add_vec3([normal_transform(A, n) for n in nrm])
            for k, ai in attrs_src.items():
                if k in ('POSITION', 'NORMAL', 'TANGENT', 'TEXCOORD_1', 'TEXCOORD_2'):
                    continue
                attrs[k] = packer.copy_accessor(ai)
            src_prim_mats.append(prim.get('material', 0))
            np = {'attributes': attrs, 'material': 0}
            if 'indices' in prim:
                np['indices'] = packer.copy_accessor(prim['indices'])
            if 'mode' in prim:
                np['mode'] = prim['mode']
            prims.append(np)
        new_meshes.append({'name': opts.get('mesh_name', kind), 'primitives': prims})
        nodes[ni]['mesh'] = len(new_meshes) - 1
        nodes[ni].pop('children', None)
        nodes[ni].pop('translation', None)
        nodes[ni].pop('rotation', None)
        nodes[ni].pop('scale', None)
        nodes[ni].pop('matrix', None)
    j['meshes'] = new_meshes

    # --- skin: new inverse bind matrices in output world space ---
    ibm_new = []
    for ji in joints:
        wm = mat_from_trs(bind_wp[ji], bind_wr[ji], [1.0, 1.0, 1.0])
        im = mat_inv_general(wm)
        ibm_new.append([im[r][c] for c in range(4) for r in range(4)])
    ibm_acc = packer.add_custom(ibm_new, 5126, 'MAT4')
    j['skins'] = [{'name': skin.get('name', 'Armature'), 'joints': joints, 'inverseBindMatrices': ibm_acc}]

    # --- write bind transforms into joint nodes ---
    for ji in joints:
        n = nodes[ji]
        n['translation'] = [round(x, 6) for x in bind_local_p[ji]]
        n['rotation'] = [round(x, 6) for x in bind_local_r[ji]]
        n.pop('scale', None)
        n.pop('matrix', None)

    # --- textures + materials ---
    images, textures, samplers = [], [], [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]
    src_images = j.get('images', [])
    src_textures = j.get('textures', [])
    src_materials = j.get('materials', [])

    def src_img_file(tex_index):
        src = src_textures[tex_index]['source']
        return os.path.join(src_dir, src_images[src]['uri'])

    if kind == 'chunli':
        materials = []
        for mi, sm in enumerate(src_materials):
            pbr = sm.get('pbrMetallicRoughness', {})
            base_tex = pbr.get('baseColorTexture', {}).get('index')
            mr_tex = pbr.get('metallicRoughnessTexture', {}).get('index')
            mat = {
                'name': sm.get('name', f'ChunLi_{mi}'),
                'doubleSided': True,
                'pbrMetallicRoughness': {
                    'metallicFactor': 1.0,
                    'roughnessFactor': min(1.0, float(pbr.get('roughnessFactor', 1.0))),
                },
            }
            if base_tex is not None:
                fp = src_img_file(base_tex)
                im = Image.open(fp)
                size = 1024 if max(im.size) >= 1024 else 512
                data = jpeg_bytes(im, size, 88)
                ii = add_image(packer, images, data, f'{kind}_{mi}_baseColor')
                mat['pbrMetallicRoughness']['baseColorTexture'] = {'index': add_texture(textures, samplers, ii)}
            if mr_tex is not None:
                fp = src_img_file(mr_tex)
                im = Image.open(fp)
                data = jpeg_bytes(im, 512, 85)
                ii = add_image(packer, images, data, f'{kind}_{mi}_metalRough')
                mat['pbrMetallicRoughness']['metallicRoughnessTexture'] = {'index': add_texture(textures, samplers, ii)}
            materials.append(mat)
        k = 0
        for m in new_meshes:
            for prim in m['primitives']:
                prim['material'] = src_prim_mats[k] if k < len(materials) else 0
                k += 1
    else:
        # single textured material for the whole Forest soldier
        base_tex = mr_tex = nrm_tex = None
        for sm in src_materials:
            pbr = sm.get('pbrMetallicRoughness', {})
            if 'baseColorTexture' in pbr:
                base_tex = pbr['baseColorTexture']['index']
                mr_tex = pbr.get('metallicRoughnessTexture', {}).get('index')
                nrm_tex = sm.get('normalTexture', {}).get('index')
                break
        mat = {
            'name': 'ForestSoldier',
            'doubleSided': True,
            'pbrMetallicRoughness': {'metallicFactor': 0.0, 'roughnessFactor': 1.0},
        }
        if base_tex is not None:
            im = Image.open(src_img_file(base_tex)).convert('RGB')
            # The source camo texture is very dark (mean ~16/255); lift it so the
            # enemy reads at range and on phones.
            lut = [min(255, int(((i / 255.0) ** 0.72) * 1.15 * 255.0)) for i in range(256)]
            im = im.point(lut * 3)
            ii = add_image(packer, images, jpeg_bytes(im, 2048, 88), 'forest_baseColor')
            mat['pbrMetallicRoughness']['baseColorTexture'] = {'index': add_texture(textures, samplers, ii)}
        if mr_tex is not None:
            im = Image.open(src_img_file(mr_tex))
            ii = add_image(packer, images, jpeg_bytes(im, 1024, 85), 'forest_metalRough')
            mat['pbrMetallicRoughness']['metallicRoughnessTexture'] = {'index': add_texture(textures, samplers, ii)}
        if nrm_tex is not None:
            im = Image.open(src_img_file(nrm_tex))
            ii = add_image(packer, images, jpeg_bytes(im, 2048, 90), 'forest_normal')
            mat['normalTexture'] = {'index': add_texture(textures, samplers, ii)}
        mat_dark = {
            'name': 'ForestSoldier_Dark',
            'doubleSided': True,
            'pbrMetallicRoughness': {'baseColorFactor': [0.012, 0.014, 0.012, 1.0], 'metallicFactor': 0.0, 'roughnessFactor': 0.9},
        }
        materials = [mat, mat_dark]
        k = 0
        for m in new_meshes:
            for prim in m['primitives']:
                prim['material'] = 1 if (k < len(src_prim_mats) and src_prim_mats[k] == 0) else 0
                k += 1

    j['materials'] = materials
    j['textures'] = textures
    j['images'] = images
    j['samplers'] = samplers
    for key in ('cameras', 'extensionsUsed', 'extensionsRequired'):
        j.pop(key, None)

    # --- retarget all clips ---
    order_old = old.order
    # target frame world is needed for target joints in order; all joints are in `order`
    tracks_out = []
    total_keys = 0
    for clip_name, (tracks, grid) in old.clips.items():
        nf = len(grid)
        # sample old local transforms
        loc_t, loc_r = {}, {}
        for ji in order_old:
            tr = tracks.get(ji, {})
            ts, rs = [], []
            for t in grid:
                ts.append(old.sample(tr['translation'], t, False) if 'translation' in tr else old.rest_t[ji])
                rs.append(old.sample(tr['rotation'], t, True) if 'rotation' in tr else old.rest_r[ji])
            loc_t[ji], loc_r[ji] = ts, rs
        # old world per frame
        owp = {ji: [None] * nf for ji in order_old}
        owr = {ji: [None] * nf for ji in order_old}
        for fi in range(nf):
            for ji in order_old:
                p = old.parent.get(ji)
                if p is None:
                    owp[ji][fi] = loc_t[ji][fi]
                    owr[ji][fi] = loc_r[ji][fi]
                else:
                    pwr = owr[p][fi]
                    pwp = owp[p][fi]
                    d = B.qrot(pwr, loc_t[ji][fi])
                    owp[ji][fi] = (pwp[0] + d[0], pwp[1] + d[1], pwp[2] + d[2])
                    owr[ji][fi] = B.qmul(pwr, loc_r[ji][fi])
        # target local track arrays
        n_local_r = {tji: [] for tji in mapped}
        n_local_t = {hip_target: []}
        for fi in range(nf):
            frame_r = {}
            frame_p = {}
            for ji in order:
                p = new_parent[ji]
                pr = frame_r[p] if p is not None else (0.0, 0.0, 0.0, 1.0)
                pp = frame_p[p] if p is not None else (0.0, 0.0, 0.0)
                if ji in mapped:
                    oj = mapped[ji]
                    delta = B.qmul(B.qconj(old.rest_wr[oj]), owr[oj][fi])
                    w_rot = B.qmul(delta, base_rot[ji])
                    if ji == hip_target:
                        dw = owp[oj][fi]
                        rw = old.rest_wp[oj]
                        w_pos = (bind_wp[ji][0] + S * POS_SCALE * (dw[0] - rw[0]),
                                 bind_wp[ji][1] + S * POS_SCALE * (dw[1] - rw[1]),
                                 bind_wp[ji][2] + S * POS_SCALE * (dw[2] - rw[2]))
                    else:
                        d = B.qrot(pr, bind_local_p[ji])
                        w_pos = (pp[0] + d[0], pp[1] + d[1], pp[2] + d[2])
                else:
                    w_rot = B.qmul(pr, bind_local_r[ji])
                    d = B.qrot(pr, bind_local_p[ji])
                    w_pos = (pp[0] + d[0], pp[1] + d[1], pp[2] + d[2])
                l_rot = B.qmul(B.qconj(pr), w_rot)
                delta_p = (w_pos[0] - pp[0], w_pos[1] - pp[1], w_pos[2] - pp[2])
                l_t = B.qrot(B.qconj(pr), delta_p)
                frame_r[ji] = w_rot
                frame_p[ji] = w_pos
                if ji in mapped:
                    n_local_r[ji].append(l_rot)
                if ji == hip_target:
                    n_local_t[ji].append(l_t)
        anim_tracks = []
        for ji in order:
            if ji not in mapped:
                continue
            qs = n_local_r[ji]
            keep = B.decimate_rot(grid, qs, ROT_TOL)
            anim_tracks.append(('rotation', ji, [grid[k] for k in keep], [qs[k] for k in keep]))
            total_keys += len(keep)
            if ji == hip_target:
                ts = n_local_t[ji]
                keep = B.decimate_lin(grid, ts, TRANS_TOL)
                anim_tracks.append(('translation', ji, [grid[k] for k in keep], [ts[k] for k in keep]))
                total_keys += len(keep)
        tracks_out.append((clip_name, anim_tracks))

    packer.begin_shared()
    animations = []
    for clip_name, anim_tracks in tracks_out:
        samplers_a, channels = [], []
        for path, ni, times, vals in anim_tracks:
            acc_in = packer.add_floats(times, 'SCALAR')
            acc_out = packer.add_floats(vals, 'VEC4' if path == 'rotation' else 'VEC3')
            samplers_a.append({'input': acc_in, 'output': acc_out, 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers_a) - 1, 'target': {'node': ni, 'path': path}})
        animations.append({'name': clip_name, 'channels': channels, 'samplers': samplers_a})

    j['animations'] = animations
    j['accessors'] = packer.accessors
    j['bufferViews'] = packer.views
    j['scenes'] = [{'nodes': skin_mesh_nodes + roots}]
    j['scene'] = 0
    j['asset'] = {'version': '2.0', 'generator': 'Operation Nightfall bake_sketchfab_chars.py'}
    out_path = os.path.join(OUT, out_name)
    B.write_glb(out_path, j, packer.buf)
    print(f'[{kind}] {out_name}: {os.path.getsize(out_path) / 1024:.0f} KB, clips {len(animations)}, keys {total_keys}, images {len(images)}')


def main():
    # Chun-Li: per mesh materials must follow source mesh order; the source has one prim per mesh.
    bake('chunli', os.path.join(RAW, 'chun-li'), 'chunli.glb', 1.84, {'mesh_name': 'ChunLi'})
    bake('forest', os.path.join(RAW, 'forest-soldier'), 'enemy_soldier.glb', 1.86, {
        'mesh_name': 'ForestSoldier',
        'reparent': {'Spine': 'Hips'},
    })


if __name__ == '__main__':
    main()
