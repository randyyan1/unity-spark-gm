"""Draws the crowd's pictures from MakeHuman's CC0 people, clothes and hair.

    python3 build_crowd.py <makehuman repo data dir> <makehuman release data dir> <targets.npz> <work dir>

Writes posed people to <work dir>/crowd.bin and their pictures beside it. Serve that folder together with crowd.html and a
full three.js build, open crowd.html, and save its two canvases as crowd.png and crowd_mask.png.
Sixteen fans across. Down: sitting back, leaning in, clapping (hands apart, together), arms up, sitting from behind,
standing at ease, and standing from behind. Whole bodies, with their soles at height zero, so nobody looks cut off or sunk.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

SRC, REL, NPZ, OUT = (Path(p) for p in sys.argv[1:5])
OUT.mkdir(parents=True, exist_ok=True)

# sex, how old (0 young, 1 old), ancestry, weight, skin, hair, hair tint, grey, clothes, trousers tint, way of cheering
FANS = [
    ('male', .1, 'caucasian', .2, 'young_lightskinned_male_diffuse', 'short02', (1.1, .95, .8), 0, 'male_casualsuit04', (1, 1, 1), 'both'),
    ('female', .0, 'african', .1, 'young_darkskinned_female_diffuse', 'braid01', (1, 1, 1), 0, 'female_casualsuit01', (.55, .6, .75), 'both'),
    ('male', .3, 'african', .5, 'young_darkskinned_male_diffuse', 'short04', (1, 1, 1), 0, 'male_casualsuit02', (.45, .45, .5), 'fist'),
    ('female', .1, 'caucasian', .2, 'young_lightskinned_female_diffuse', 'long01', (1.5, 1.3, 1), 0, 'female_casualsuit01', (1, 1, 1), 'both'),
    ('male', .8, 'caucasian', .8, 'old_lightskinned_male_diffuse', 'short01', (1, 1, 1), .9, 'male_casualsuit05', (.7, .65, .5), 'fist'),
    ('female', .5, 'african', .7, 'middleage_darkskinned_female_diffuse', 'short03', (.35, .3, .3), 0, 'female_casualsuit02', (.8, .8, .8), 'both'),
    ('male', .0, 'asian', .1, 'young_lightskinned_male_diffuse2', 'short03', (.45, .4, .4), 0, 'male_casualsuit06', (.6, .65, .8), 'phone'),
    ('female', .2, 'asian', .1, 'young_lightskinned_female_diffuse2', 'long01', (.22, .2, .22), 0, 'female_casualsuit01', (.35, .37, .45), 'phone'),
    ('male', .5, 'african', .9, 'middleage_darkskinned_male_diffuse', '', (1, 1, 1), 0, 'male_casualsuit04', (.5, .5, .55), 'both'),
    ('female', .4, 'caucasian', .6, 'middleage_lightskinned_female_diffuse', 'ponytail01', (1.1, 1, .9), 0, 'female_casualsuit01', (.8, .85, 1), 'fist'),
    ('male', .2, 'caucasian', .6, 'young_lightskinned_male_diffuse3', 'short01', (1.8, 1.3, .9), 0, 'male_casualsuit02', (1, 1, 1), 'both'),
    ('male', .1, 'african', .2, 'young_darkskinned_male_diffuse', 'afro01', (1, 1, 1), 0, 'male_casualsuit06', (.4, .42, .5), 'both'),
    ('female', .9, 'caucasian', .5, 'old_lightskinned_female_diffuse', 'short03', (1, 1, 1), .8, 'female_casualsuit02', (1, .95, .9), 'both'),
    ('male', .6, 'asian', .5, 'middleage_lightskinned_male_diffuse', 'short04', (1.2, 1.2, 1.2), .3, 'male_casualsuit01', (.9, .9, .9), 'both'),
    ('female', .1, 'african', .3, 'young_darkskinned_female_diffuse', 'afro01', (1.2, .95, .8), 0, 'female_casualsuit01', (.9, .9, 1), 'fist'),
    ('male', .4, 'caucasian', .9, 'middleage_lightskinned_male_diffuse2', 'short02', (.7, .65, .6), .1, 'male_casualsuit01', (.7, .7, .8), 'both'),
]

SHOES = ['shoes02', 'shoes01', 'shoes02', 'shoes03', 'shoes05', 'shoes04', 'shoes02', 'shoes01', 'shoes05', 'shoes02', 'shoes05', 'shoes02', 'shoes04', 'shoes05', 'shoes01', 'shoes05']

BONES = [('Hips', -1, ['root', 'pelvis.L', 'pelvis.R', 'spine05'], 'spine05____head'), ('Spine', 0, ['spine04', 'spine03'], 'spine04____head'),
         ('Chest', 1, ['spine02', 'spine01', 'breast.L', 'breast.R'], 'spine02____head'), ('Neck', 2, ['neck01', 'neck02'], 'neck01____head'), ('Head', 3, ['neck03', 'head'], 'head____head')]
for s in 'LR':
    b = len(BONES)
    BONES += [(f'Clavicle{s}', 2, [f'clavicle.{s}', f'shoulder01.{s}'], f'clavicle.{s}____head'), (f'Arm{s}', b, [f'upperarm01.{s}', f'upperarm02.{s}'], f'upperarm01.{s}____head'),
              (f'Forearm{s}', b + 1, [f'lowerarm01.{s}', f'lowerarm02.{s}'], f'lowerarm01.{s}____head'), (f'Hand{s}', b + 2, [f'wrist.{s}'], f'wrist.{s}____head'),
              (f'Thigh{s}', 0, [f'upperleg01.{s}', f'upperleg02.{s}'], f'upperleg01.{s}____head'), (f'Shin{s}', b + 4, [f'lowerleg01.{s}', f'lowerleg02.{s}'], f'lowerleg01.{s}____head'),
              (f'Foot{s}', b + 5, [f'foot.{s}'], f'foot.{s}____head')]
NAMES = [b[0] for b in BONES]
rig = json.load(open(SRC / 'rigs/default.mhskel'))
owner = {m: i for i, b in enumerate(BONES) for m in b[2]}


def fold(bone):
    while bone not in owner:
        bone = rig['bones'][bone]['parent']
    return owner[bone]


BASE = np.array([list(map(float, l.split()[1:4])) for l in open(SRC / '3dobjs/base.obj') if l.startswith('v ')])
WEIGHTS = np.zeros((len(BASE), len(BONES)))
for bone, rows in json.load(open(SRC / 'rigs/default_weights.mhw'))['weights'].items():
    if bone in rig['bones']:
        for i, w in rows:
            if i < len(BASE):
                WEIGHTS[i, fold(bone)] += w
targets = np.load(NPZ)


class Proxy:
    def __init__(self, path):
        d, n = np.load(str(path) + '.mhpxy'), np.load(str(path) + '.npz')
        self.ref = d['ref_vIdxs'] if d['ref_vIdxs'].ndim == 2 else np.repeat(d['ref_vIdxs'][:, None], 3, 1)
        has = lambda k: k in d.files and d[k].ndim == 2 and len(d[k])
        self.w = d['weights'] if has('weights') else np.tile([1.0, 0, 0], (len(self.ref), 1))
        self.off = d['offsets'] if has('offsets') else np.zeros((len(self.ref), 3))
        self.scale, self.idx = d['tmat_scale'], d['tmat_scale_idx']
        self.fv, self.fuv, self.uv = n['fvert'], n['fuvs'], n['texco']
        self.hides = d['deleteVerts'] if 'deleteVerts' in d.files and len(d['deleteVerts']) == len(BASE) else np.zeros(len(BASE), bool)

    def fit(self, v):
        s = np.array([abs(v[self.idx[2 * a], a] - v[self.idx[2 * a + 1], a]) / self.scale[a] for a in range(3)])
        return (v[self.ref] * self.w[..., None]).sum(1) + self.off * s

    def weights(self, rigid):
        if rigid:
            return np.tile(np.eye(len(BONES))[NAMES.index('Head')], (len(self.ref), 1))
        w = np.maximum((WEIGHTS[self.ref] * self.w[..., None]).sum(1), 0)
        return w / np.maximum(w.sum(1, keepdims=True), 1e-9)

    def islands(self):
        """Which connected piece of cloth each corner belongs to."""
        up = np.arange(len(self.ref))
        e = np.concatenate([self.fv[:, [0, 1]], self.fv[:, [1, 2]], self.fv[:, [2, 3]]])
        while True:
            low = np.minimum(up[e[:, 0]], up[e[:, 1]])
            new = up.copy()
            np.minimum.at(new, e[:, 0], low)
            np.minimum.at(new, e[:, 1], low)
            if (new == up).all():
                return up
            up = new


def turn(a, b):
    """The shortest turn that takes direction a to direction b."""
    a, b = a / np.linalg.norm(a), np.array(b, float) / np.linalg.norm(b)
    v, c = np.cross(a, b), a @ b
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def euler(x, y, z):
    cx, sx, cy, sy, cz, sz = *(f(t) for t in (x,) for f in (np.cos, np.sin)), *(f(t) for t in (y,) for f in (np.cos, np.sin)), *(f(t) for t in (z,) for f in (np.cos, np.sin))
    return np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]) @ np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])


def pose(row, fan, J, way):
    """A turn for every bone, in the world. Limbs are given as directions, with x pointing outwards."""
    luck = np.random.RandomState(fan * 10 + row)
    r = lambda k: (luck.rand() - .5) * 2 * k
    sit = row in (0, 1, 5)
    habit = fan % 4 if row == 0 else -1          # hands on the knees, arms folded, hands in the lap, leaning on one arm
    lean = {0: -.10 + .10 * (fan % 3), 1: .42 + r(.1), 5: .05}.get(row, .02)
    R = [np.eye(3)] * len(BONES)
    side = r(.05)
    for n, k in (('Hips', .3), ('Spine', .7), ('Chest', 1)):
        R[NAMES.index(n)] = euler(lean * k, side, r(.02))
    look = euler(lean * .15 + (-.18 if row == 4 else -.02) + r(.05), side + r(.2), r(.08))
    R[NAMES.index('Neck')], R[NAMES.index('Head')] = R[2] * .5 + look * .5, look
    R[NAMES.index('Neck')] = np.linalg.qr(R[NAMES.index('Neck')])[0] * np.sign(np.diag(np.linalg.qr(R[NAMES.index('Neck')])[1]))
    for s in 'LR':
        out = 1 if J[NAMES.index('Arm' + s)][0] > 0 else -1
        right = s == 'R'
        arm, fore = {
            0: ((.28 + r(.06), -1, .2), (-.08 + r(.12), -.4, 1)), 1: ((.12, -.75, .75), (-.5, .05 + r(.1), 1)),
            2: ((.34, -.9, .35), (.05, .75, .85)), 3: ((.2, -.9, .45), (-.6, .8, .8)), 5: ((.28, -1, .2), (-.42, -.45, 1)), 6: (None, None), 7: (None, None),
            4: ((.62 + r(.15), .95, .15), (.1 + r(.2), 1, .1)),
        }[row]
        if habit == 1:
            arm, fore = (.30, -1, .28), (-1, .12 if right else -.02, .5)
        elif habit == 2:
            arm, fore = (.2, -1, .22), (-.52, -.12, 1)
        elif habit == 3:
            arm, fore = ((.3, -.95, .5), (-.55, 1, .3)) if right else ((.18, -1, .3), (-.8, -.1, .7))
        if row in (6, 7):
            arm, fore = [((.2, -1, .02), (.02, -1, .25)), ((.3, -1, .2), (-1, .1 if right else -.05, .5)), ((.22, -1, .1), (-.6, -.55, .8))][(fan + row) % 3]
        if row == 7 and fan % 3 == 0:
            arm, fore = (.6, .95, .15), (.1, 1, .1)
        if row == 4 and way == 'fist' and not right:
            arm, fore = (.3, -.9, .3), (-.1, .5, .9)
        if row == 4 and way == 'phone':
            arm, fore = ((.35, -.1, .8), (-.35, 1, .35)) if right else ((.35, -.2, .8), (-.4, 1, .35))
        c = NAMES.index('Clavicle' + s)
        R[c] = euler(0, 0, out * .35) if arm[1] > .5 else R[2]
        for n, d in (('Arm', arm), ('Forearm', fore), ('Hand', fore)):
            i = NAMES.index(n + s)
            tip = J[i + 1] if n != 'Hand' else J[i] * 2 - J[i - 1]
            R[i] = turn(tip - J[i], R[2] @ np.array([d[0] * out, d[1], d[2]]) if row != 1 else (d[0] * out, d[1], d[2]))
        for n, d in (('Thigh', (.16 + abs(r(.12)), -.06, 1) if sit else (.07, -1, .02)), ('Shin', (.02, -1, .05 + r(.18)) if sit else (.02, -1, -.03))):
            i = NAMES.index(n + s)
            R[i] = turn(J[i + 1] - J[i], (d[0] * out, d[1], d[2]))
        R[NAMES.index('Foot' + s)] = np.eye(3)
    return R


def picture(name, path, change=None):
    f = OUT / (name + '.png')
    if not f.exists():
        im = Image.open(path).convert('RGBA')
        im.thumbnail((1024, 1024))
        if change:
            im = change(im)
        im.save(f)
    return f.name


def hair_change(tint, grey):
    def go(im):
        a = np.asarray(im).astype(float)
        lum = a[..., :3].mean(-1, keepdims=True)
        rgb = a[..., :3] * tint
        rgb = rgb * (1 - grey) + (lum * .5 + 118) * grey
        return Image.fromarray(np.dstack([rgb.clip(0, 255), a[..., 3]]).astype('u1'))
    return go


meshes, info = [], []
for f, (sex, age, blood, weight, skin, hair, tint, grey, suit, legs, way) in enumerate(FANS):
    v = BASE.copy()
    mix = {}
    for a, wa in (('young', 1 - age), ('old', age)):
        mix[f'{blood}-{sex}-{a}'] = wa
        for m, wm in (('averageweight', 1 - weight), ('maxweight', weight)):
            mix[f'universal-{sex}-{a}-averagemuscle-{m}'] = wa * wm
    for k, w in mix.items():
        v[targets[f'targets/macrodetails/{k}.index']] += targets[f'targets/macrodetails/{k}.vector'] * 1e-3 * w
    J = np.array([v[rig['joints'][b[3]]].mean(0) for b in BONES])
    body, cloth = Proxy(REL / ('proxymeshes/male1591/male1591' if sex == 'male' else 'proxymeshes/female1605/female1605')), Proxy(REL / f'clothes/{suit}/{suit}')
    shoe = Proxy(REL / f'clothes/{SHOES[f]}/{SHOES[f]}')
    parts = [('skin', body, picture(skin, REL / f'skins/textures/{skin}.png'), False), ('eyes', Proxy(REL / 'eyes/low-poly/low-poly'), picture('eyes', REL / 'eyes/materials/brown_eye.png'), True),
             ('brows', Proxy(REL / 'eyebrows/eyebrow001/eyebrow001'), picture('brows', REL / 'eyebrows/eyebrow001/eyebrow001.png'), True), ('cloth', cloth, picture(suit, REL / f'clothes/{suit}/{suit}_diffuse.png'), False)]
    parts.append(('shoes', shoe, picture(SHOES[f], REL / f'clothes/{SHOES[f]}/{SHOES[f]}_diffuse.png'), False))
    if hair:
        parts.append(('hair', Proxy(REL / f'hair/{hair}/{hair}'), picture(f'hair_{f}', next((REL / f'hair/{hair}').glob('*diffuse.png')), hair_change(tint, grey)), True))
    for row in range(8):
        R = pose(row, f, J, way)
        P = []
        for i, (_, up, *_r) in enumerate(BONES):
            P.append(np.zeros(3) if up < 0 else P[up] + R[up] @ (J[i] - J[up]))
        P = np.array(P)
        soles, wears = shoe.fit(v), shoe.weights(False)
        P[:, 1] -= sum(wears[:, i:i + 1] * ((soles - J[i]) @ R[i].T + P[i]) for i in range(len(BONES)))[:, 1].min()
        for kind, p, tex, rigid in parts:
            at, w = p.fit(v), p.weights(rigid)
            world = sum(w[:, i:i + 1] * ((at - J[i]) @ R[i].T + P[i]) for i in range(len(BONES)))
            fv, fuv = p.fv, p.fuv
            if kind == 'skin':          # nothing shows under the clothes
                gone = (cloth.hides | shoe.hides)[p.ref].all(1)
                ok = ~gone[fv].any(1)
                fv, fuv = fv[ok], fuv[ok]
            top = np.zeros(len(at))
            if kind == 'cloth':
                piece = p.islands()
                belt = J[NAMES.index('Hips')][1]
                for k in np.unique(piece):
                    mine = piece == k
                    top[mine] = at[mine, 1].mean() > belt
            tri = np.concatenate([np.stack([fv, fuv], -1)[:, [0, 1, 2]], np.stack([fv, fuv], -1)[:, [0, 2, 3]]]).reshape(-1, 2)
            corner = tri[:, 0].reshape(-1, 3)
            n = np.zeros_like(world)
            face = np.cross(world[corner[:, 1]] - world[corner[:, 0]], world[corner[:, 2]] - world[corner[:, 0]])
            for k in range(3):
                np.add.at(n, corner[:, k], face)
            n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
            data = np.concatenate([world[tri[:, 0]] * .1, n[tri[:, 0]], p.uv[tri[:, 1]], top[tri[:, 0], None]], 1).astype('<f4')
            if kind == 'cloth':
                picture(suit + '_normal', REL / f'clothes/{suit}/{suit}_normal.png')
            info.append(dict(fan=f, row=row, kind=kind, tex=tex, legs=legs, count=len(data)))
            meshes.append(data.tobytes())
        if row == 4 and way == 'phone':
            info[-1]['phone'] = [round(float(x), 3) for x in (P[NAMES.index('HandL')] + P[NAMES.index('HandR')]) / 2 * .1]
head = json.dumps(info).encode()
head += b' ' * (-len(head) % 4)
(OUT / 'crowd.bin').write_bytes(struct.pack('<i', len(head)) + head + b''.join(meshes))
print(len(info), 'meshes')
