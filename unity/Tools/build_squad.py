"""Builds the eight dancers of the home side's squad from MakeHuman's CC0 people.

    pip install numpy pillow fast-simplification scikit-image
    python3 -I build_squad.py <makehuman release data dir> <bodies.bytes> <Resources dir>

Writes squad.bytes (Show/Squad.cs reads it) and their skin and hair pictures. Eight grown women of different build, height
and background on the match's own skeleton; each has her own body and face, all wear the club's uniform, which is dyed when
the match starts. Every part is one mesh that fits all eight, stored as eight sets of positions.
"""
import json
import struct
import sys
from pathlib import Path

import fast_simplification
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from sculpt import trim  # noqa: E402

REL, BODIES, OUT = (Path(p) for p in sys.argv[1:4])
# What a surface is made of. Squad.hlsl knows the same numbers.
SKIN, EYE, TOP, SKIRT, SHOE, POM, HAIR, BROW, LASH, SHORTS = range(10)
NAMES = ['Hips', 'Spine', 'Chest', 'Neck', 'Head'] + [n + s for s in 'LR' for n in ('Clavicle', 'Arm', 'Forearm', 'Hand', 'Fingers', 'Thigh', 'Shin', 'Foot', 'Toe')]
FEEDS = {'Hips': ['root', 'pelvis.L', 'pelvis.R', 'spine05'], 'Spine': ['spine04', 'spine03'], 'Chest': ['spine02', 'spine01', 'breast.L', 'breast.R'], 'Neck': ['neck01', 'neck02'], 'Head': ['neck03', 'head']}
PIVOT = {'Hips': 'spine05', 'Spine': 'spine04', 'Chest': 'spine02', 'Neck': 'neck01', 'Head': 'head'}
for s in 'LR':
    for n, feeds, pivot in (('Clavicle', ['clavicle', 'shoulder01'], 'clavicle'), ('Arm', ['upperarm01', 'upperarm02'], 'upperarm01'), ('Forearm', ['lowerarm01', 'lowerarm02'], 'lowerarm01'),
                            ('Hand', ['wrist'] + [f'metacarpal{i}' for i in range(1, 5)] + [f'finger1-{k}' for k in (1, 2, 3)], 'wrist'), ('Fingers', [f'finger{i}-{k}' for i in range(2, 6) for k in (1, 2, 3)], 'finger3-1'),
                            ('Thigh', ['upperleg01', 'upperleg02'], 'upperleg01'), ('Shin', ['lowerleg01', 'lowerleg02'], 'lowerleg01'), ('Foot', ['foot'], 'foot'), ('Toe', [f'toe{i}-{k}' for i in range(1, 6) for k in (1, 2, 3)], 'toe2-1')):
        FEEDS[n + s], PIVOT[n + s] = [f'{f}.{s}' for f in feeds], f'{pivot}.{s}'

d = BODIES.read_bytes()                  # the order of the bones, and the height of the hips everybody is brought to
o, there = 14, []
for _ in range(struct.unpack_from('<H', d, 8)[0]):
    there.append(d[o + 1:o + 1 + d[o]].decode())
    o += d[o] + 3
NAMES = there
for _ in range(2):
    k = d[o]
    o += 1 + k + 4
    hips = np.frombuffer(d, '<f4', 3, o)[1]
    o += len(NAMES) * 24

# height in metres, ancestry (african, asian, caucasian), how strong, how broad, skin picture, its brightness, hair, its colour, eyes, face
DANCERS = [
    (1.70, (.9, 0, .1), .5, .35, 'dark', 1.25, 'braid01', '#201713', 'brown', {'nose/nose-scale-horiz-decr': .4, 'cheek/{}-cheek-bones-incr': .5}),
    (1.68, (.05, 0, .95), .35, .25, 'light', 1.0, 'ponytail01', '#6a4526', 'green', {'chin/chin-width-decr': .4, 'nose/nose-hump-decr': .5}),
    (1.73, (0, .85, .15), .35, .25, 'light2', .92, 'long01', '#241a16', 'brown', {'mouth/mouth-upperlip-volume-incr': .4}),
    (1.66, (.6, 0, .4), .45, .45, 'dark', 2.3, 'afro01', '#2a1a12', 'brownlight', {'cheek/{}-cheek-volume-incr': .4, 'mouth/mouth-scale-horiz-incr': .4}),
    (1.75, (.1, .1, .8), .55, .3, 'light', .82, 'ponytail01', '#1d1512', 'brown', {'nose/nose-scale-vert-decr': .4, 'cheek/{}-cheek-bones-incr': .6}),
    (1.69, (1, 0, 0), .45, .3, 'dark', .85, 'ponytail01', '#1c1512', 'brown', {'chin/chin-height-decr': .4, 'mouth/mouth-lowerlip-volume-incr': .4}),
    (1.71, (0, .1, .9), .4, .3, 'light2', 1.05, 'long01', '#a68a68', 'blue', {'head/head-oval': .5, 'nose/nose-width3-decr': .4}),
    (1.67, (.35, .3, .35), .5, .4, 'light', .58, 'long01', '#2b1a12', 'brown', {'mouth/mouth-upperlip-volume-incr': .3, 'eyes/{}-eye-scale-incr': .3}),
]

base = np.load(REL / '3dobjs/base.npz')
targets = np.load(REL / 'targets.npz')
rig = json.load(open(REL / 'rigs/default.mhskel'))
owner = {m: NAMES.index(n) for n, f in FEEDS.items() for m in f}


def fold(bone):
    while bone not in owner:
        bone = rig['bones'][bone]['parent']
    return owner[bone]


BW = np.zeros((len(base['coord']), len(NAMES)))
for bone, rows in json.load(open(REL / 'rigs/default_weights.mhw'))['weights'].items():
    if bone in rig['bones']:
        for i, w in rows:
            BW[i, fold(bone)] += w


def body(who):
    height, blood, strong, broad, *_, face = DANCERS[who]
    mix = {f'macrodetails/{b}-female-young': w for b, w in zip(('african', 'asian', 'caucasian'), blood)}
    U = 'macrodetails/universal-female-young-'
    mix |= {U + 'averagemuscle-averageweight': (1 - strong) * (.4 + .6 * broad), U + 'averagemuscle-minweight': (1 - strong) * .6 * (1 - broad),
            U + 'maxmuscle-averageweight': strong * (.4 + .6 * broad), U + 'maxmuscle-minweight': strong * .6 * (1 - broad)}
    mix['macrodetails/proportions/female-young-averagemuscle-averageweight-idealproportions'] = .8
    mix['breast/female-young-averagemuscle-averageweight-mincup-averagefirmness'] = .6      # athletes in a firm top
    mix |= {'breast/nipple-point-decr': 1, 'breast/nipple-size-decr': 1, 'breast/breast-point-decr': .6}
    for k, w in face.items():
        mix |= {k.format(s): w for s in 'lr'} if '{}' in k else {k: w}
    kin = ('african', 'asian', 'caucasian')[int(np.argmax(blood))]
    mix |= {f'expression/units/{kin}/{k}': w for k, w in (('mouth-corner-puller', .75), ('mouth-elevation', .25), ('eye-left-slit', .15), ('eye-right-slit', .15))}
    v = base['coord'].astype(float).copy()
    for k, w in mix.items():
        if f'targets/{k}.index' not in targets.files:
            print('no target', k)
            continue
        np.add.at(v, targets[f'targets/{k}.index'], targets[f'targets/{k}.vector'] * 1e-3 * w)
    return v


V = [body(k) for k in range(len(DANCERS))]
BODY = base['fvert'][base['group'] == 0]
BODY = BODY if BODY.max() < 14000 else BODY[(BODY < 13380).all(1)]
JOINTS, S, FLOOR = [], [], []
for v in V:
    j = np.array([v[rig['joints'][PIVOT[n] + '____head']].mean(0) for n in NAMES])
    floor = v[:13380, 1].min() - .12                        # the sole of the shoe
    s = hips / (j[NAMES.index('Hips'), 1] - floor)
    JOINTS.append((j - [0, floor, 0]) * s * [-1, 1, 1])
    S.append(s)
    FLOOR.append(floor)
TALL = [(v[:13380, 1].max() - f) * s for v, f, s in zip(V, FLOOR, S)]
place = lambda p, k: (p - [0, FLOOR[k], 0]) * S[k] * [-1, 1, 1]
SKINS = [place(v, k) for k, v in enumerate(V)]
Jm = np.mean(JOINTS, 0)
J = {n: Jm[i] for i, n in enumerate(NAMES)}


class Proxy:
    def __init__(self, path):
        d, n = np.load(REL / (path + '.mhpxy')), np.load(REL / (path + '.npz'))
        self.ref = d['ref_vIdxs'] if d['ref_vIdxs'].ndim == 2 else np.repeat(d['ref_vIdxs'][:, None], 3, 1)
        has = lambda k: k in d.files and d[k].ndim == 2 and len(d[k])
        self.w = d['weights'] if has('weights') else np.tile([1.0, 0, 0], (len(self.ref), 1))
        self.off = d['offsets'] if has('offsets') else np.zeros((len(self.ref), 3))
        self.scale, self.idx = d['tmat_scale'], d['tmat_scale_idx']
        self.fv, self.fuv, self.uv = n['fvert'], n['fuvs'], n['texco']

    def fit(self, k):
        v = V[k]
        s = np.array([abs(v[self.idx[2 * a], a] - v[self.idx[2 * a + 1], a]) / self.scale[a] for a in range(3)])
        return place((v[self.ref] * self.w[..., None]).sum(1) + self.off * s, k)

    def bones(self, one=None):
        if one:
            return np.tile(np.eye(len(NAMES))[NAMES.index(one)], (len(self.ref), 1))
        return np.maximum((BW[self.ref] * self.w[..., None]).sum(1), 0)


def split(fv, fuv, uv):
    pairs, inv = np.unique(np.stack([fv.ravel(), fuv.ravel()], 1), axis=0, return_inverse=True)
    q = inv.reshape(fv.shape)
    t = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    return pairs[:, 0], uv[pairs[:, 1]], t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]


def normal(p, t):
    _, same = np.unique(np.round(p, 5), axis=0, return_inverse=True)
    n = np.zeros((same.max() + 1, 3))
    f = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    for k in range(3):
        np.add.at(n, same.ravel()[t[:, k]], f)
    n = n[same.ravel()]
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def smooth(p, t, rounds, k=.5):
    e = np.unique(np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1), axis=0)
    many = np.bincount(e.ravel(), minlength=len(p))[:, None]
    for _ in range(rounds):
        s = np.zeros_like(p)
        np.add.at(s, e[:, 0], p[e[:, 1]])
        np.add.at(s, e[:, 1], p[e[:, 0]])
        p = p + (s / np.maximum(many, 1) - p) * k
    return p


PARTS = []


def part(name, what, pos, uv, w, t, loose=0, extra=0):
    """pos has one set of corners for every dancer. loose is how freely it swings, extra is for the shader."""
    n = len(uv)
    used, t = np.unique(t, return_inverse=True)
    t = t.reshape(-1, 3)
    top = np.argsort(-w[used], 1)[:, :4]
    hold = np.take_along_axis(w[used], top, 1)
    hold = np.round(hold / np.maximum(hold.sum(1, keepdims=True), 1e-9) * 255).astype(int)
    hold[:, 0] += 255 - hold.sum(1)
    full = lambda x: np.broadcast_to(x, n)[used]
    each = np.stack([np.broadcast_to(x, n)[used] for x in (extra if isinstance(extra, list) else [extra] * len(pos))])
    PARTS.append(dict(name=name, what=what, pos=[p[used] for p in pos], uv=uv[used], top=top, hold=hold, t=t, loose=full(loose), extra=each))
    print(f'{name:12s}{len(used):6d} corners{len(t):6d} triangles')


def lighter(name, share):
    """The same part with fewer corners, for when she is far away: each group of corners becomes the one nearest its middle."""
    p = next(q for q in PARTS if q['name'] == name)
    m = np.mean(p['pos'], 0).astype('f4')
    small, _, folds = fast_simplification.simplify(m, p['t'].astype('i4'), target_reduction=1 - share, return_collapses=True)
    small, faces, group = fast_simplification.replay_simplification(m, p['t'].astype('i4'), folds)
    off = np.linalg.norm(m - small[group], axis=1)
    order = np.lexsort((off, group))
    first = order[np.concatenate([[True], np.diff(group[order]) > 0])]
    pick = np.zeros(len(small), int)
    pick[group[first]] = first
    used, t = np.unique(pick[faces], return_inverse=True)
    PARTS.append(dict(name=name + 'Light', what=p['what'], pos=[q[used] for q in p['pos']], uv=p['uv'][used], top=p['top'][used], hold=p['hold'][used], t=t.reshape(-1, 3), loose=p['loose'][used], extra=p['extra'][:, used]))
    print(f'{name + "Light":12s}{len(used):6d} corners{len(faces):6d} triangles')


# ---- the uniform's lines, the same for all ------------------------------------------------
WAIST, HEM = J['Hips'][1] + .030, J['ThighR'][1] - .185
mean = np.mean([s[:13380] for s in SKINS], 0)
tris = np.concatenate([BODY[:, [0, 1, 2]], BODY[:, [0, 2, 3]]])
tris = tris[(tris[:, 0] != tris[:, 2]) & (tris[:, 1] != tris[:, 2]) & (tris[:, 0] != tris[:, 1])]


def neckline(p):
    """How far inside the edge of the top: a scoop neck, open shoulders, down over the waistband."""
    x, front = np.abs(p[:, 0]), np.clip((p[:, 2] - J['Neck'][2] + .03) / .06, 0, 1)
    neck = np.hypot(p[:, 0] * 1.05, np.maximum(J['Neck'][1] + .02 - p[:, 1], 0) * (1.6 - .88 * front)) - .098
    neck = np.where(p[:, 1] > J['Neck'][1] + .02, x - .098, neck)
    arm = (J['ArmR'][0] - .012 - x) + np.clip((J['ArmR'][1] - .060 - p[:, 1]) * .55, 0, .2)
    return np.minimum(np.minimum(neck, arm), p[:, 1] - (WAIST - .035))


def legs(p):
    return np.minimum(p[:, 1] - (J['ThighR'][1] - .115), WAIST + .02 - p[:, 1])


arm_share = BW[:13380][:, [NAMES.index(k + s) for s in 'LR' for k in ('Forearm', 'Hand', 'Fingers')]].sum(1)


def even(p, t, wide=.045):
    """The surface seen through a soft lens: every corner becomes the middle of all the surface around it."""
    area = np.linalg.norm(np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]), axis=1)
    m = np.zeros(len(p))
    for k in range(3):
        np.add.at(m, t[:, k], area)
    w = np.exp(-((p[:, None] - p[None]) ** 2).sum(-1) / (2 * wide ** 2)) * m
    return w @ p / w.sum(1, keepdims=True)


firm = np.zeros((13380, 1))
for bone, rows in json.load(open(REL / 'rigs/default_weights.mhw'))['weights'].items():
    if bone.startswith('breast'):
        for i, w in rows:
            if i < 13380:
                firm[i] += w
firm = np.clip(smooth(np.clip(firm * 3, 0, 1), tris, 3), 0, 1)


def garment(name, what, field, ease, rounds):
    near = (field(mean) > -.05) & (mean[:, 1] < J['Neck'][1] + .07) & (arm_share < .02) & (np.abs(mean[:, 0]) < J['ArmR'][0] + .10)
    t = tris[near[tris].all(1)]
    used, t = np.unique(t, return_inverse=True)
    t = t.reshape(-1, 3)
    wide = []
    for s in SKINS:
        skin = s[used]
        # A firm sports top: under it the chest is one even shape.
        skin = skin + (even(skin, t) - skin) * firm[used]
        whole = s[:13380].copy()
        whole[used] = skin
        n = -normal(whole, tris)[used]           # left and right were swapped, so the faces wind the other way
        p = skin + n * ease
        p = smooth(p, t, rounds)
        p = skin + n * ((p - skin) * n).sum(1, keepdims=True)      # only in or out, so its edges stay where the skin's are
        for _ in range(4):               # hangs smoothly, but never through her
            gap = ((p - skin) * n).sum(1)
            p = p + n * np.maximum(ease * .7 - gap, 0)[:, None]
            p = smooth(p, t, 1, .3)
            p = skin + n * ((p - skin) * n).sum(1, keepdims=True)
        gap = ((p - skin) * n).sum(1)
        wide.append(p + n * np.maximum(ease * .55 - gap, 0)[:, None])
    m = np.mean(wide, 0)
    f = field(m)
    q, t = trim(np.concatenate(wide + [BW[used], f[:, None]], 1), t, f)
    k = len(SKINS) * 3
    pos = [q[:, i * 3:i * 3 + 3].astype(float) for i in range(len(SKINS))]
    m = np.mean(pos, 0)
    front = normal(m, t)[:, 2] < 0
    uv = np.stack([np.where(front, .25 - m[:, 0] / 1.10, .75 + m[:, 0] / 1.10), (m[:, 1] - 1.12) / .80], 1)
    part(name, what, pos, uv, np.maximum(q[:, k:k + len(NAMES)], 0), t, loose=0, extra=np.clip(q[:, -1] / .25, 0, 1))


# ---- skin, without what the uniform and the shoes hide ----------------------------------------
covered = ((neckline(mean) > .004) & (arm_share < .02)) | (legs(mean) > .015) | (mean[:, 1] < .075)
fuv = base['fuvs'][(base['fvert'] < 13380).all(1)] if len(BODY) == ((base['fvert'] < 13380).all(1)).sum() else base['fuvs'][base['group'] == 0]
keep = ~covered[BODY].all(1)
src, uv, t = split(BODY[keep], fuv[keep], base['texco'])


def hairline(k, p):
    """How close to the roots of her hair, so that the skin there can carry the first short ones."""
    hair = Proxy(f'hair/{DANCERS[k][6]}/{DANCERS[k][6]}').fit(k)
    up = np.flatnonzero(p[:, 1] > J['Neck'][1] + .06)
    away = np.ones(len(p))
    for part_of in np.array_split(up, max(1, len(up) // 500)):
        away[part_of] = np.sqrt(((p[part_of, None] - hair[None]) ** 2).sum(-1).min(1))
    return np.clip(1 - away / .05, 0, 1)


part('Skin', SKIN, [s[src] for s in SKINS], uv, BW[src], t, extra=[hairline(k, s[src]) for k, s in enumerate(SKINS)])
light = Proxy('proxymeshes/female1605/female1605')
fits = [light.fit(k) for k in range(len(V))]
m = np.mean(fits, 0)
lw = light.bones()
la = lw[:, [NAMES.index(k + s) for s in 'LR' for k in ('Forearm', 'Hand', 'Fingers')]].sum(1)
covered = ((neckline(m) > .008) & (la < .02)) | (legs(m) > .03) | (m[:, 1] < .06)
keep = ~covered[light.fv].all(1)
src, uv, t = split(light.fv[keep], light.fuv[keep], light.uv)
part('SkinLight', SKIN, [f[src] for f in fits], uv, lw[src], t, extra=[hairline(k, f[src]) for k, f in enumerate(fits)])


# Where each picture lies on the sheet of hair: from the left, from the top, how wide.
SHEET = {'hair/ponytail01/ponytail01': (0, 0, 1024), 'hair/long01/long01': (1024, 0, 1024), 'hair/braid01/braid01': (0, 1024, 1024), 'hair/afro01/afro01': (1024, 1024, 512),
         'eyebrows/eyebrow006/eyebrow006': (1536, 1024, 512), 'eyelashes/eyelashes02/eyelashes02': (1024, 1536, 512)}


def worn(name, what, path, one=None, loose=None, extra=0, room=0):
    p = Proxy(path)
    fits = [p.fit(k) for k in range(len(V))]
    src, uv, t = split(p.fv, p.fuv, p.uv)
    if path in SHEET:
        x, y, size = SHEET[path]
        uv = np.stack([x + uv[:, 0] * size, 2048 - y - size + uv[:, 1] * size], 1) / 2048
    m = np.mean(fits, 0)[src]
    part(name, what, [f[src] for f in fits], uv, p.bones(one)[src], t, loose(m) if loose else 0, extra(m) if callable(extra) else extra)


worn('Eyes', EYE, 'eyes/low-poly/low-poly', 'Head')
worn('Brows', BROW, 'eyebrows/eyebrow006/eyebrow006', 'Head')
worn('Lashes', LASH, 'eyelashes/eyelashes02/eyelashes02', 'Head')
garment('Top', TOP, neckline, .0095, 6)
garment('Shorts', SHORTS, legs, .0045, 1)


def shoes():
    p = Proxy('clothes/shoes05/shoes05')
    fits = [p.fit(k) for k in range(len(V))]
    src, uv, t = split(p.fv, p.fuv, p.uv)
    pos = [f[src] for f in fits]
    part('Shoes', SHOE, pos, uv, p.bones()[src], t)


shoes()


def skirt():
    """A pleated skirt from the waist to the middle of the thigh. It follows the legs a little, so a kick lifts it."""
    around, down = 144, 7
    pleats = 24
    a = np.arange(around + 1) * 2 * np.pi / around
    pos = []
    for s in SKINS:
        # How far she reaches in every direction, waist to hem: cloth hangs from the widest place on the way.
        reach = np.zeros((down, around))
        for r in range(down):
            y = WAIST - (WAIST - HEM) * r / (down - 1)
            ring = s[:13380][(np.abs(s[:13380, 1] - y) < .02) & (arm_share < .02) & (np.abs(s[:13380, 0]) < J['ArmR'][0] + .05)]
            c = np.array([0, J['Hips'][2]])
            for i in range(around):
                w = np.array([np.sin(a[i]), np.cos(a[i])])
                reach[r, i] = ((ring[:, [0, 2]] - c) @ w).max()         # the hull, not the hollow between the legs
        reach = np.maximum.accumulate(reach, 0)
        rows = []
        for r in range(down):
            f = r / (down - 1)
            fold = np.abs(((np.arange(around) * pleats / around) % 1) - .5) * 2
            out = reach[r] + .010 + .050 * f ** 1.3 + (fold - .5) * .026 * f ** .8
            rows.append(np.stack([np.sin(a[:-1]) * out, np.full(around, WAIST + .006 - (WAIST + .006 - HEM) * f), J['Hips'][2] + np.cos(a[:-1]) * out], 1))
        rows = np.array(rows)
        pos.append(np.concatenate([rows, rows[:, :1]], 1).reshape(-1, 3))
    n = around + 1
    idx = np.arange(down * n).reshape(down, n)
    q = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    t = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    f = np.repeat(np.arange(down) / (down - 1), n)
    u = np.tile(np.arange(n) * pleats / around, down)
    m = np.mean(pos, 0)
    w = np.zeros((len(f), len(NAMES)))
    side = np.clip(m[:, 0] / .10, -1, 1)
    grip = .62 * f * np.clip((m[:, 2] - J['Hips'][2]) / .16 + .55, .15, 1)
    w[:, NAMES.index('ThighR')] = grip * (side + 1) / 2
    w[:, NAMES.index('ThighL')] = grip * (1 - side) / 2
    w[:, NAMES.index('Hips')] = 1 - grip
    part('Skirt', SKIRT, pos, np.stack([u, f], 1), w, t, loose=f ** 1.4)


skirt()

for style in ('ponytail01', 'long01', 'braid01', 'afro01'):
    head = J['Head'][1]
    swing = {'ponytail01': lambda m: np.clip((-.02 - m[:, 2]) / .12, 0, 1) * np.clip((head + .06 - m[:, 1]) / .25, 0, 1), 'long01': lambda m: np.clip((head - .02 - m[:, 1]) / .28, 0, 1) * .8}.get(style)
    worn('Hair_' + style, HAIR, f'hair/{style}/{style}', 'Head', swing)


def poms():
    """Two balls of foil strips, each strip two bends long."""
    luck = np.random.RandomState(4)
    p, uv, w, t, loose, tone = [], [], [], [], [], []
    for side in 'RL':
        out = 1 if side == 'R' else -1
        palm = (J['Fingers' + side] * .6 + J['Hand' + side] * .4) + np.array([0, -.035, .01])
        for i in range(230):
            z = 1 - 2 * (i + .5) / 230
            a = i * 2.39996 + luck.rand() * .4
            way = np.array([np.sqrt(1 - z * z) * np.cos(a), z, np.sqrt(1 - z * z) * np.sin(a)])
            bend = luck.normal(size=3) * .55
            across = np.cross(way, bend)
            across /= np.linalg.norm(across)
            long, thick = .150 + luck.rand() * .045, .0062 + luck.rand() * .003
            first, at = len(p), palm + way * .02
            for k in range(4):
                turned = way + bend * (k / 3) ** 1.5 * .8 + np.array([0, -.28 * (k / 3) ** 2, 0])
                at = at + turned / np.linalg.norm(turned) * long / 3 * (k > 0)
                twist = np.cos(k * .9 + i) * across + np.sin(k * .9 + i) * np.cross(across, way)
                for e in (-1, 1):
                    p.append(at + twist * e * thick)
                    uv.append([(e + 1) / 2, k / 3])
                    b = np.zeros(len(NAMES))
                    b[NAMES.index('Hand' + side)] = 1
                    w.append(b)
                    loose.append(k / 3 * .35)
                    tone.append((i % 3) / 2 if luck.rand() > .05 else 1)
                if k:
                    a0 = first + k * 2
                    t += [(a0 - 2, a0 - 1, a0 + 1), (a0 - 2, a0 + 1, a0)]
    p, w = np.array(p), np.array(w)
    pos = []
    for j in JOINTS:
        q = p.copy()
        for side in 'RL':
            i = NAMES.index('Hand' + side)
            q[w[:, i] > 0] += j[i] - Jm[i]
        pos.append(q)
    part('Poms', POM, pos, np.array(uv), w, np.array(t), np.array(loose), np.array(tone))


poms()

for name, share in (('Top', .4), ('Shoes', .3), ('Hair_ponytail01', .35), ('Hair_long01', .4), ('Hair_braid01', .35), ('Hair_afro01', .7)):
    lighter(name, share)

out = [b'BMSQAD1\0', struct.pack('<HHH', len(DANCERS), len(NAMES), len(PARTS))]
text = lambda s: struct.pack('<B', len(s)) + s.encode()
hexed = lambda h: bytes(int(h[i:i + 2], 16) for i in (1, 3, 5))
for k, (height, _, _, _, skin, shade, hair, colour, eyes, _) in enumerate(DANCERS):
    out += [struct.pack('<fff', height, TALL[k], shade), text(skin), text(hair), hexed(colour), text(eyes), JOINTS[k].astype('<f4').tobytes()]
for p in PARTS:
    n = len(p['uv'])
    assert n < 65536
    out += [text(p['name']), struct.pack('<BHI', p['what'], n, p['t'].size), p['uv'].astype('<f4').tobytes(), p['top'].astype('u1').tobytes(), p['hold'].astype('u1').tobytes(),
            np.round(p['loose'] * 255).astype('u1').tobytes(), np.round(p['extra'] * 255).astype('u1').tobytes(), p['t'].astype('<u2').tobytes()]
    out += [np.round(q * 10000).astype('<i2').tobytes() for q in p['pos']]
data = b''.join(out)
(OUT / 'squad.bytes').write_bytes(data)
print(f'squad.bytes {len(data) / 1e6:.2f} MB, heights {[round(t, 2) for t in TALL]}')

for name, file in (('dark', 'young_darkskinned_female_diffuse'), ('light', 'young_lightskinned_female_diffuse'), ('light2', 'young_lightskinned_female_diffuse2')):
    im = Image.open(REL / f'skins/textures/{file}.png').convert('RGB').resize((1024, 1024), Image.LANCZOS)
    im.save(OUT / f'Textures/squad_{name}.jpg', quality=88)
# Four heads of hair, brows and lashes on one sheet, in grey: the colour is hers.
sheet = Image.new('LA', (2048, 2048))
for name, (x, y, size) in SHEET.items():
    f = sorted((REL / name).parent.glob('*diffuse*.png')) or sorted((REL / name).parent.glob('*.png'))
    im = Image.open(f[0]).convert('RGBA')
    a = im.getchannel('A').resize((size, size), Image.LANCZOS)
    g = np.asarray(im.convert('L').resize((size, size), Image.LANCZOS)).astype(float)
    on = np.asarray(a) > 100
    g = np.clip(g / max(g[on].mean(), 1) * 110, 0, 255)
    g[~on] = 110
    sheet.paste(Image.merge('LA', (Image.fromarray(g.astype('u1')), a)), (x, y))
sheet.save(OUT / 'Textures/squad_hair.png')
