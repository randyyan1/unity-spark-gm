"""Builds the players and coaches from MakeHuman's CC0 base mesh, clothes and hair.

    python3 build_bodies.py <makehuman repo data dir> <makehuman release data dir> <out dir>

Writes bodies.bytes (meshes, bones, weights for three builds) and the skin, hair, suit and shoe textures.
Everything is in metres, left-handed, Y up, facing +Z, the way Unity wants it.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SRC, REL, OUT = (Path(p) for p in sys.argv[1:4])
DM = 0.1

BONES = [  # name, parent, MakeHuman bones that feed it, joint used as its pivot
    ('Hips', -1, ['root', 'pelvis.L', 'pelvis.R', 'spine05'], 'spine05____head'),
    ('Spine', 0, ['spine04', 'spine03'], 'spine04____head'),
    ('Chest', 1, ['spine02', 'spine01', 'breast.L', 'breast.R'], 'spine02____head'),
    ('Neck', 2, ['neck01', 'neck02'], 'neck01____head'),
    ('Head', 3, ['neck03', 'head'], 'head____head'),
]
for s in 'LR':
    b = len(BONES)
    BONES += [
        ('Clavicle' + s, 2, [f'clavicle.{s}', f'shoulder01.{s}'], f'clavicle.{s}____head'),
        ('Arm' + s, b, [f'upperarm01.{s}', f'upperarm02.{s}'], f'upperarm01.{s}____head'),
        ('Forearm' + s, b + 1, [f'lowerarm01.{s}', f'lowerarm02.{s}'], f'lowerarm01.{s}____head'),
        ('Hand' + s, b + 2, [f'wrist.{s}'] + [f'metacarpal{i}.{s}' for i in range(1, 5)] + [f'finger1-1.{s}', f'finger1-2.{s}', f'finger1-3.{s}'], f'wrist.{s}____head'),
        ('Fingers' + s, b + 3, [f'finger{i}-{k}.{s}' for i in range(2, 6) for k in range(1, 4)], f'finger3-1.{s}____head'),
        ('Thigh' + s, 0, [f'upperleg01.{s}', f'upperleg02.{s}'], f'upperleg01.{s}____head'),
        ('Shin' + s, b + 5, [f'lowerleg01.{s}', f'lowerleg02.{s}'], f'lowerleg01.{s}____head'),
        ('Foot' + s, b + 6, [f'foot.{s}'], f'foot.{s}____head'),
        ('Toe' + s, b + 7, [f'toe{i}-{k}.{s}' for i in range(1, 6) for k in range(1, 4)], f'toe2-1.{s}____head'),
    ]
NAMES = [b[0] for b in BONES]


def load_base():
    verts = [list(map(float, l.split()[1:4])) for l in open(SRC / '3dobjs/base.obj') if l.startswith('v ')]
    return np.array(verts)


def target(name):
    out = np.zeros((19158, 3))
    for line in open(SRC / 'targets/macrodetails' / (name + '.target')):
        w = line.split()
        if len(w) == 4 and w[0].isdigit():
            out[int(w[0])] = [float(x) for x in w[1:]]
    return out


BASE = load_base()
T = {k: target(k) for k in [
    'universal-male-young-averagemuscle-averageweight', 'universal-male-young-maxmuscle-averageweight', 'universal-male-young-maxmuscle-maxweight',
    'universal-male-young-averagemuscle-minweight', 'universal-male-young-maxmuscle-minweight', 'african-male-young', 'caucasian-male-young',
    'height/male-young-maxmuscle-averageweight-maxheight', 'proportions/male-young-maxmuscle-averageweight-idealproportions']}
U = 'universal-male-young-'
BUILDS = {
    'guard': {U + 'averagemuscle-averageweight': .3, U + 'maxmuscle-averageweight': .3, U + 'maxmuscle-minweight': .4},
    'wing': {U + 'averagemuscle-averageweight': .1, U + 'maxmuscle-averageweight': .7, U + 'maxmuscle-minweight': .2},
    'big': {U + 'maxmuscle-averageweight': .72, U + 'maxmuscle-maxweight': .28},
}
SHARED = {'african-male-young': .6, 'caucasian-male-young': .4, 'height/male-young-maxmuscle-averageweight-maxheight': .55,
          'proportions/male-young-maxmuscle-averageweight-idealproportions': .6}


def build(mix):
    v = BASE.copy()
    for k, w in {**mix, **SHARED}.items():
        v += T[k] * w
    return v


bodies = {k: build(m) for k, m in BUILDS.items()}

# ---- bone weights on the base mesh, folded onto our short skeleton -------------
mh = json.load(open(SRC / 'rigs/default_weights.mhw'))['weights']
rig = json.load(open(SRC / 'rigs/default.mhskel'))
parent = {k: b['parent'] for k, b in rig['bones'].items()}
owner = {m: i for i, b in enumerate(BONES) for m in b[2]}


def fold(bone):
    while bone not in owner:
        bone = parent[bone]
    return owner[bone]


BW = np.zeros((19158, len(BONES)))
for bone, rows in mh.items():
    if bone not in parent:
        continue
    for i, w in rows:
        BW[i, fold(bone)] += w


def joints(v):
    j = {}
    for i, (_, _, _, name) in enumerate(BONES):
        j[i] = v[rig['joints'][name]].mean(0)
    return np.array([j[i] for i in range(len(BONES))])


def ends(v):
    """Where each bone points, for lining motion capture up with this body."""
    J = joints(v)
    e = J + np.array([0, 1, 0])
    pick = lambda n: v[rig['joints'][n]].mean(0)
    for i, (n, *_rest) in enumerate(BONES):
        s = n[-1]
        if n.startswith('Clavicle'): e[i] = J[i + 1]
        elif n.startswith('Arm') or n.startswith('Forearm') or n.startswith('Thigh') or n.startswith('Shin') or n.startswith('Foot') or n.startswith('Hand'): e[i] = J[i + 1]
        elif n.startswith('Fingers'): e[i] = pick(f'finger3-3.{s}____tail')
        elif n.startswith('Toe'): e[i] = pick(f'toe2-3.{s}____tail')
    return e


# ---- parts --------------------------------------------------------------------
class Part:
    def __init__(self, name, tris, uv, weights, positions):
        self.name, self.tris, self.uv, self.weights, self.positions = name, tris, uv, weights, positions


def normals(p, tris, weld=True):
    key = p
    n = np.zeros_like(p)
    f = np.cross(p[tris[:, 1]] - p[tris[:, 0]], p[tris[:, 2]] - p[tris[:, 0]])
    for k in range(3):
        np.add.at(n, tris[:, k], f)
    if weld:  # share normals across texture seams
        _, inv = np.unique(np.round(key, 5), axis=0, return_inverse=True)
        inv = inv.ravel()
        s = np.zeros((inv.max() + 1, 3))
        np.add.at(s, inv, n)
        n = s[inv]
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


def split(fv, fuv, uv):
    """Turns quads with separate texture indices into triangles over unique vertices. Returns source vertex, uv, tris."""
    pairs = np.stack([fv.ravel(), fuv.ravel()], 1)
    uniq, inv = np.unique(pairs, axis=0, return_inverse=True)
    q = inv.reshape(fv.shape)
    tris = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    tris = tris[(tris[:, 0] != tris[:, 1]) & (tris[:, 1] != tris[:, 2]) & (tris[:, 0] != tris[:, 2])]
    return uniq[:, 0], uv[uniq[:, 1]], tris


class Proxy:
    def __init__(self, path):
        d, n = np.load(str(path) + '.mhpxy'), np.load(str(path) + '.npz')
        self.ref = d['ref_vIdxs'] if d['ref_vIdxs'].ndim == 2 else np.repeat(d['ref_vIdxs'][:, None], 3, 1)
        has = lambda k: k in d.files and d[k].ndim == 2 and len(d[k])
        self.w = d['weights'] if has('weights') else np.tile([1.0, 0, 0], (len(self.ref), 1))
        self.off = d['offsets'] if has('offsets') else np.zeros((len(self.ref), 3))
        self.scale, self.idx = d['tmat_scale'], d['tmat_scale_idx']
        self.fv, self.fuv, self.uv = n['fvert'], n['fuvs'], n['texco']
        self.hides = d['deleteVerts'] if 'deleteVerts' in d.files else np.zeros(19158, bool)

    def fit(self, v):
        s = np.array([abs(v[self.idx[2 * a], a] - v[self.idx[2 * a + 1], a]) / self.scale[a] for a in range(3)])
        return (v[self.ref] * self.w[..., None]).sum(1) + self.off * s

    def bone_weights(self):
        return (BW[self.ref] * self.w[..., None]).sum(1)

    def part(self, name, keep=None, rigid=None):
        fv, fuv = self.fv, self.fuv
        if keep is not None:
            ok = keep[fv].all(1)
            fv, fuv = fv[ok], fuv[ok]
        src, uv, tris = split(fv, fuv, self.uv)
        w = self.bone_weights()[src]
        if rigid is not None:
            w = np.zeros_like(w)
            w[:, NAMES.index(rigid)] = 1
        return Part(name, tris, uv, w, {k: self.fit(v)[src] for k, v in bodies.items()})


# ---- uniform: cut from the body, loosened, then smoothed so it hangs ------------
generic = Proxy(REL / 'proxymeshes/male_generic/male_generic')


def region(select):
    """Faces of the full body mesh whose corners all pass, as welded quads."""
    fv = generic.fv[select[generic.fv].all(1)]
    used = np.unique(fv)
    remap = -np.ones(len(generic.ref), int)
    remap[used] = np.arange(len(used))
    return used, remap[fv]


def edges_of(q):
    e = np.concatenate([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 3]], q[:, [3, 0]]])
    e = np.sort(e, 1)
    e = e[e[:, 0] != e[:, 1]]
    u, c = np.unique(e, axis=0, return_counts=True)
    return u, u[c == 1]


def smooth(p, e, rounds, k=0.5, fixed=None):
    n = len(p)
    deg = np.zeros(n)
    np.add.at(deg, e.ravel(), 1)
    for _ in range(rounds):
        s = np.zeros_like(p)
        np.add.at(s, e[:, 0], p[e[:, 1]])
        np.add.at(s, e[:, 1], p[e[:, 0]])
        q = p + (s / np.maximum(deg, 1)[:, None] - p) * k
        if fixed is not None:
            q[fixed] = p[fixed]
        p = q
    return p


GW = generic.bone_weights()
ref = generic.fit(bodies['wing'])
JW = joints(bodies['wing'])
ix = {n: i for i, n in enumerate(NAMES)}
arm = GW[:, [ix['ArmL'], ix['ArmR'], ix['ForearmL'], ix['ForearmR'], ix['HandL'], ix['HandR'], ix['FingersL'], ix['FingersR']]].sum(1)
leg = GW[:, [ix['ThighL'], ix['ThighR'], ix['ShinL'], ix['ShinR'], ix['FootL'], ix['FootR']]].sum(1)
head = GW[:, [ix['Neck'], ix['Head']]].sum(1)
shoulder_y, hip_y, knee_y = JW[ix['ArmL'], 1], JW[ix['ThighL'], 1], JW[ix['ShinL'], 1]
body_x = np.abs(ref[:, 0])

neck_drop = np.where(ref[:, 2] > JW[ix['Neck'], 2] + .3, 1.05, .35)  # scooped in front, high at the back
near_neck = (body_x < 1.02) & (ref[:, 1] > JW[ix['Neck'], 1] - neck_drop + (body_x / 1.02) ** 2 * neck_drop)
JERSEY = (arm < .42) & (head < .35) & ~near_neck & (ref[:, 1] > hip_y - .55) & (body_x < JW[ix['ArmL'], 0] * 1.02)
SHORTS = (ref[:, 1] < hip_y + 1.05) & (ref[:, 1] > knee_y + .55) & (arm < .1) & (body_x < 3.2)


def garment(name, select, ease, rounds, flare):
    used, quads = region(select)
    e, border = edges_of(quads)
    rim = np.unique(border)
    rimset = set(rim.tolist())
    inland = e[~np.isin(e, rim).all(1)]
    inland = inland[np.isin(inland, rim).any(1)]
    pos = {}
    for k, v in bodies.items():
        skin = generic.fit(v)
        tri = np.concatenate([generic.fv[:, [0, 1, 2]], generic.fv[:, [0, 2, 3]]])
        nrm = normals(skin, tri, False)[used]
        base = skin[used]
        p = base + nrm * ease(base, nrm)[:, None]
        p = smooth(p, e, rounds)
        p = flare(p, joints(v), nrm)
        # The cut follows the mesh, so even out the edges into clean curves and straight hems.
        for _ in range(3):
            q = p
            for _ in range(10):  # in, then out again, so loops do not shrink
                q = smooth(smooth(q, border, 1, .5), border, 1, -.52)
            p[rim] = q[rim]
            low = rim[p[rim, 1] < p[:, 1].min() + .9]
            p[low, 1] += (np.median(p[low, 1]) - p[low, 1]) * .8
        # Never let the cloth sink into the body.
        gap = ((p - base) * nrm).sum(1)
        p = p + nrm * np.maximum(0, .09 - gap)[:, None]
        pos[k] = p
    p = pos['wing']
    # Front and back print areas side by side, so numbers stay flat.
    centre = p[quads].mean(1)
    fn = np.cross(p[quads[:, 1]] - p[quads[:, 0]], p[quads[:, 3]] - p[quads[:, 0]])
    back = fn[:, 2] < 0
    lo, hi = p[:, 1].min(), p[:, 1].max()
    wide = np.abs(p[:, 0]).max()
    corner = quads.ravel()
    side = np.repeat(back, 4).astype(int)
    pairs, inv = np.unique(np.stack([corner, side], 1), axis=0, return_inverse=True)
    q = inv.reshape(-1, 4)
    src, s = pairs[:, 0], pairs[:, 1]
    u = p[src, 0] / wide * .25
    uv = np.stack([np.where(s == 0, .25 - u, .75 + u), (p[src, 1] - lo) / (hi - lo)], 1)
    w = GW[used][src]
    tris = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    parts = [Part(name, tris, uv, w, {k: v[src] for k, v in pos.items()})]
    # Piping: a band of even width along every edge.
    m = len(border)
    band = {}
    for k, v in bodies.items():
        p = pos[k]
        n = normals(p, np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]), False)
        inward = np.zeros_like(p)
        for i, j in inland:
            if i in rimset: inward[i] += p[j] - p[i]
            if j in rimset: inward[j] += p[i] - p[j]
        inward = smooth(inward, border, 6)
        inward /= np.maximum(np.linalg.norm(inward, axis=1, keepdims=True), 1e-9)
        outer, inner = p + n * .035 - inward * .03, p + n * .045 + inward * .2
        band[k] = np.concatenate([outer[border[:, 0]], outer[border[:, 1]], inner[border[:, 1]], inner[border[:, 0]]])
    i = np.arange(m)
    t = np.concatenate([np.stack([i, i + m, i + 2 * m], 1), np.stack([i, i + 2 * m, i + 3 * m], 1)])
    # Edges come in no particular order, so face each one outwards.
    c = band['wing']
    fn = np.cross(c[t[:, 1]] - c[t[:, 0]], c[t[:, 2]] - c[t[:, 0]])
    want = normals(pos['wing'], np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]), False)[np.concatenate([border[:, 0], border[:, 0]])]
    wrong = (fn * want).sum(1) < 0
    t[wrong] = t[wrong][:, [0, 2, 1]]
    bw = GW[used]
    bw = np.concatenate([bw[border[:, 0]], bw[border[:, 1]], bw[border[:, 1]], bw[border[:, 0]]])
    parts.append(Part(name + 'Trim', t, np.zeros((4 * m, 2)), bw, band))
    return parts, used


def jersey_ease(p, n):
    low = np.clip((shoulder_y - .6 - p[:, 1]) / 3.5, 0, 1)
    return .16 + .3 * low


def jersey_flare(p, J, n):
    p = p.copy()
    d = np.clip((J[ix['Chest'], 1] + .5 - p[:, 1]) / 3, 0, 1)
    p[:, 0] *= 1 + .05 * d
    p[:, 2] = J[ix['Hips'], 2] + (p[:, 2] - J[ix['Hips'], 2]) * (1 + .1 * d)
    return p


def shorts_ease(p, n):
    return np.where(p[:, 1] > hip_y + .4, .14, .3)


def shorts_flare(p, J, n):
    p = p.copy()
    top, knee = J[ix['ThighL'], 1], J[ix['ShinL'], 1]
    d = np.clip((top + .1 - p[:, 1]) / (top - knee), 0, 1)
    for s in 'LR':
        a, b = J[ix['Thigh' + s]], J[ix['Shin' + s]]
        mine = (p[:, 0] > 0) == (a[0] > 0)
        axis = a + (b - a) * d[:, None]
        out = p - axis
        out[:, 1] = 0
        grow = 1 + .42 * d[:, None]
        # The inside of the leg has a neighbour, so it loosens less.
        inner = np.sign(out[:, 0]) != np.sign(a[0])
        out[:, 0] *= np.where(inner, 1 + .12 * d, grow[:, 0])
        out[:, 2] *= grow[:, 0]
        q = axis + out
        q[:, 1] = p[:, 1]
        p[mine] = q[mine]
    return p


jersey, jersey_used = garment('Jersey', JERSEY, jersey_ease, 5, jersey_flare)
shorts, shorts_used = garment('Shorts', SHORTS, shorts_ease, 6, shorts_flare)

# ---- skin, minus what the uniform and shoes cover ------------------------------
slim = Proxy(REL / 'proxymeshes/male1591/male1591')
shoes = Proxy(REL / 'clothes/shoes05/shoes05')
SW = slim.bone_weights()
sp = slim.fit(bodies['wing'])
s_arm = SW[:, [ix['ArmL'], ix['ArmR'], ix['ForearmL'], ix['ForearmR'], ix['HandL'], ix['HandR'], ix['FingersL'], ix['FingersR']]].sum(1)
hidden = (sp[:, 1] < shoulder_y - 1.35) & (sp[:, 1] > knee_y + 1.35) & (s_arm < .02)
hidden |= sp[:, 1] < JW[ix['FootL'], 1] - .1
skin = slim.part('Skin', keep=~hidden)
suit_proxy = Proxy(REL / 'clothes/male_elegantsuit01/male_elegantsuit01')
suit_hidden = (sp[:, 1] < JW[ix['Neck'], 1] - .1) & (SW[:, [ix['HandL'], ix['HandR'], ix['FingersL'], ix['FingersR']]].sum(1) < .3)
parts = [skin, slim.part('SkinHands', keep=~suit_hidden), Proxy(REL / 'eyes/low-poly/low-poly').part('Eyes', rigid='Head'),
         Proxy(REL / 'eyebrows/eyebrow001/eyebrow001').part('Brows', rigid='Head'),
         *jersey, *shorts, shoes.part('Shoes'), suit_proxy.part('Suit'),
         Proxy(REL / 'clothes/shoes03/shoes03').part('DressShoes')]
for h in ('afro01', 'short01', 'short02', 'short03', 'short04', 'braid01'):
    parts.append(Proxy(REL / f'hair/{h}/{h}').part('Hair_' + h, rigid='Head'))

# ---- write ---------------------------------------------------------------------
OUT.mkdir(parents=True, exist_ok=True)
FLIP = np.array([-1, 1, 1])


def text(s):
    b = s.encode()
    return struct.pack('<B', len(b)) + b


out = [b'BMBODY1\0', struct.pack('<HHH', len(BONES), len(bodies), len(parts))]
for name, up, *_ in BONES:
    out += [text(name), struct.pack('<h', up)]
ground = {k: min(p.positions[k][:, 1].min() for p in parts if p.name == 'Shoes') for k in bodies}
floor = {k: np.array([0, ground[k], joints(v)[0, 2]]) for k, v in bodies.items()}
for k, v in bodies.items():
    J, E = (joints(v) - floor[k]) * DM * FLIP, (ends(v) - floor[k]) * DM * FLIP
    tall = (skin.positions[k][:, 1].max() - ground[k]) * DM
    out += [text(k), struct.pack('<f', tall), J.astype('<f4').tobytes(), E.astype('<f4').tobytes()]
    print(k, 'height', round(tall, 3), 'hip', J[0].round(3), 'shoulder', J[ix['ArmL']].round(3))
for p in parts:
    order = np.argsort(-p.weights, 1)[:, :4]
    w = np.take_along_axis(p.weights, order, 1)
    w = w / np.maximum(w.sum(1, keepdims=True), 1e-9)
    b = np.round(w * 255).astype(int)
    b[:, 0] += 255 - b.sum(1)
    tris = p.tris[:, [0, 2, 1]]  # mirrored X flips the winding
    out += [text(p.name), struct.pack('<HI', len(p.uv), tris.size), p.uv.astype('<f4').tobytes(), order.astype('u1').tobytes(), b.astype('u1').tobytes(), tris.astype('<u2').tobytes()]
    for k in bodies:
        pos = (p.positions[k] - floor[k]) * DM * FLIP
        out += [pos.astype('<f4').tobytes(), (normals(pos, tris)).astype('<f4').tobytes()]
    print(f'{p.name:14s}{len(p.uv):6d} verts{len(tris):6d} tris')
(OUT / 'bodies.bytes').write_bytes(b''.join(out))

TEX = OUT / 'Textures'
TEX.mkdir(exist_ok=True)
for name, src, size in [
    ('skin_dark', 'skins/textures/young_darkskinned_male_diffuse.png', 1024), ('skin_light', 'skins/textures/young_lightskinned_male_diffuse2.png', 1024),
    ('skin_mid', 'skins/textures/middleage_darkskinned_male_diffuse.png', 1024), ('eyes', 'eyes/materials/brown_eye.png', 256), ('brows', 'eyebrows/eyebrow001/eyebrow001.png', 256),
    ('shoes', 'clothes/shoes05/shoes05_diffuse.png', 512), ('suit', 'clothes/male_elegantsuit01/male_elegantsuit01_diffuse.png', 512),
    ('dress_shoes', 'clothes/shoes03/shoes03_diffuse.png', 256), *[(f'hair_{h}', next((REL / f'hair/{h}').glob('*diffuse.png')).relative_to(REL), 512) for h in ('afro01', 'short01', 'short02', 'short03', 'short04', 'braid01')]]:
    im = Image.open(REL / src)
    im = im.convert('RGBA' if im.mode in ('RGBA', 'LA', 'P') and name.startswith(('hair', 'brows')) else 'RGB')
    if name == 'shoes':
        # Plain team shoes: keep the shading, lose the maker's marks, and let the game tint them.
        grey = im.convert('L').resize((size, size), Image.LANCZOS).filter(ImageFilter.MedianFilter(21))
        im = Image.merge('RGB', [grey.point(lambda x: int(70 + x * .72))] * 3)
    im.resize((size, size), Image.LANCZOS).save(TEX / (name + '.png'))
