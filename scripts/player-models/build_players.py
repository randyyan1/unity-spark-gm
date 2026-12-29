"""Builds the 3D players used in the menus from MakeHuman's CC0 body, skins, brows, eyes, hair and shoes.

    pip install numpy scipy pillow trimesh embreex
    python3 build_players.py <MakeHuman 1.2.0 data folder> <out folder, normally ../../data/players>

The data folder is makehuman/data inside the community 1.2.0 release:
https://download.tuxfamily.org/makehuman/releases/ (every asset in it is CC0, see README.md).

players.bin holds one body whose points can be moved by "shapes": five builds, ancestry, age and the face genes in
genes.json. Clothes, eyes, brows, lashes and shoes are tied to that body, so they fit every player it can turn into.
Metres, right-handed, Y up, facing +Z, which is what Three.js expects.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import ConvexHull, cKDTree
from scipy.spatial.transform import Rotation

sys.path.insert(0, str(Path(__file__).parent))
from drape import clip, drape, edges_in, rims  # noqa: E402
from shoes import build as build_shoe  # noqa: E402

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
HERE = Path(__file__).parent
GENES = json.loads((HERE / 'genes.json').read_text())
DM = 0.1
NV = 19158

# ---- source mesh and targets ---------------------------------------------------
raw = np.load(SRC / '3dobjs/base.npz')
BASE, FV, FUV, UV, GROUP = raw['coord'].astype(float), raw['fvert'], raw['fuvs'], raw['texco'].astype(float), raw['group']
text = raw['fgstr'].tobytes().decode()
cuts = list(raw['fgidx']) + [len(text)]
GROUPS = [text[cuts[i]:cuts[i + 1]] for i in range(len(cuts) - 1)]
in_group = lambda name: GROUP == GROUPS.index(name)
NPZ = np.load(SRC / 'targets.npz')
rig = json.load(open(SRC / 'rigs/default.mhskel'))
joint_of = lambda v, name: v[rig['joints'][name]].mean(0)


def one(name):
    out = np.zeros((NV, 3))
    out[NPZ[f'targets/{name}.index']] = NPZ[f'targets/{name}.vector'] * 1e-3
    return out


def target(name):
    return one(name.replace('*', 'l')) + one(name.replace('*', 'r')) if '*' in name else one(name)


def mix(parts, prefix=''):
    out = np.zeros((NV, 3))
    for name, w in parts.items():
        out += target(prefix + name) * w
    return out


MACRO = 'macrodetails/'
U = MACRO + 'universal-male-young-'
ANCESTRY = ['african', 'caucasian', 'asian']


def bodies():
    trained = mix(GENES['athletic']['of'])
    build = {k: mix(m, U) + trained * GENES['athletic']['much'][k] for k, m in GENES['builds'].items()}
    return build, mix(GENES['shared']), {a: target(f'{MACRO}{a}-male-young') for a in ANCESTRY}


# A sculptor's body on top of MakeHuman's: muscles, knees, feet and above all hands. It moves the skin and what is tied to it,
# never the joints of the big bones, so the skeleton and every movement made for it stay as they are (README.md, "The sculpt").
SCULPT = np.load(HERE / 'sculpt.npz')['move'].astype(float)
BASE = BASE + SCULPT

# The rest body everything is fitted on: a wing of mixed ancestry.
rest_of = lambda b, s, a: BASE + s + b['wing'] + a['african'] * .6 + a['caucasian'] * .4


# ---- hands ---------------------------------------------------------------------
# MakeHuman's hands are stretched flat. Nobody stands like that, so the fingers are curled the way they hang.
def curled(rest):
    """Returns a function that curls the fingers of any set of body points. It is linear, so it works on shapes too."""
    weights = {}
    for bone, rows in json.load(open(SRC / 'rigs/default_weights.mhw'))['weights'].items():
        if bone.startswith('finger'):
            weights[bone] = np.array(rows)
    spot = lambda v, bone, end='head': v[rig['joints'][f'{bone}____{end}']].mean(0)
    unit = lambda v: v / np.linalg.norm(v)
    turns = {}
    for s in 'LR':
        knuckle = [spot(rest, f'finger{k}-1.{s}') for k in range(2, 6)]
        along = unit(np.mean(knuckle, 0) - spot(rest, f'wrist.{s}'))
        palm = unit(np.cross(along, knuckle[3] - knuckle[0]))
        bend = np.mean([unit(spot(rest, f'finger{k}-3.{s}', 'tail') - spot(rest, f'finger{k}-3.{s}')) - unit(spot(rest, f'finger{k}-2.{s}') - spot(rest, f'finger{k}-1.{s}')) for k in range(2, 6)], 0)
        palm = palm if bend @ palm > 0 else -palm  # fingers already bend a little towards it
        middle = unit(spot(rest, f'finger3-2.{s}') - spot(rest, f'finger3-1.{s}'))
        for k, curl in zip(range(2, 6), ((9, 17, 9), (13, 21, 11), (16, 24, 12), (19, 26, 13))):
            d = unit(spot(rest, f'finger{k}-2.{s}') - spot(rest, f'finger{k}-1.{s}'))
            flat = unit(d - (d @ palm) * palm)
            aim = unit(middle - (middle @ palm) * palm)
            close = np.arctan2(np.cross(flat, aim) @ palm, flat @ aim) * .75
            total = Rotation.from_rotvec(palm * close)
            hinge = total.apply(unit(np.cross(d, palm)))
            for j, deg in enumerate(curl):
                total = Rotation.from_rotvec(hinge * np.radians(deg)) * total
                turns[f'finger{k}-{j + 1}.{s}'] = total.as_matrix()
        d = unit(spot(rest, f'finger1-3.{s}') - spot(rest, f'finger1-1.{s}'))
        hinge = unit(np.cross(d, unit(along * .8 + palm * .45)))
        total = Rotation.identity()
        for j, deg in enumerate((12, 10, 12)):
            total = Rotation.from_rotvec(hinge * np.radians(deg)) * total
            turns[f'finger1-{j + 1}.{s}'] = total.as_matrix()

    def curl_it(v):
        out = v.copy()
        for s in 'LR':
            for k in range(1, 6):
                place_ = None
                for j in range(1, 4):
                    b = f'finger{k}-{j}.{s}'
                    old = spot(v, b)
                    place_ = old if place_ is None else place_ + turns[f'finger{k}-{j - 1}.{s}'] @ (old - before)
                    before = old
                    ids, w = weights[b][:, 0].astype(int), weights[b][:, 1:2]
                    out[ids] += w * ((v[ids] - old) @ turns[b].T + place_ - v[ids])
        return out

    return curl_it


OPEN = rest_of(*bodies())  # before the fingers are curled
PLAIN = OPEN - SCULPT - mix(GENES['athletic']['of']) * GENES['athletic']['much']['wing']  # and before training, as unity/Tools/build_bodies.py knows him
curl = curled(OPEN)
open_hand = one
one = lambda name: curl(open_hand(name))
BASE = curl(BASE)
builds, shared, ancestry = bodies()
REST = rest_of(builds, shared, ancestry)

# ---- skeleton, the same short one the Unity match uses -------------------------
BONES = [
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
        ('Hand' + s, b + 2, [f'wrist.{s}'] + [f'metacarpal{i}.{s}' for i in range(1, 5)] + [f'finger1-{i}.{s}' for i in range(1, 4)], f'wrist.{s}____head'),
        ('Fingers' + s, b + 3, [f'finger{i}-{k}.{s}' for i in range(2, 6) for k in range(1, 4)], f'finger3-1.{s}____head'),
        ('Thigh' + s, 0, [f'upperleg01.{s}', f'upperleg02.{s}'], f'upperleg01.{s}____head'),
        ('Shin' + s, b + 5, [f'lowerleg01.{s}', f'lowerleg02.{s}'], f'lowerleg01.{s}____head'),
        ('Foot' + s, b + 6, [f'foot.{s}'], f'foot.{s}____head'),
        ('Toe' + s, b + 7, [f'toe{i}-{k}.{s}' for i in range(1, 6) for k in range(1, 4)], f'toe2-1.{s}____head'),
    ]
NAMES = [b[0] for b in BONES]
ix = {n: i for i, n in enumerate(NAMES)}
parent = {k: b['parent'] for k, b in rig['bones'].items()}
owner = {m: i for i, b in enumerate(BONES) for m in b[2]}


def fold(bone):
    while bone not in owner:
        bone = parent[bone]
    return owner[bone]


BW = np.zeros((NV, len(BONES)))
for bone, rows in json.load(open(SRC / 'rigs/default_weights.mhw'))['weights'].items():
    if bone in parent:
        for i, w in rows:
            BW[i, fold(bone)] += w
BW /= np.maximum(BW.sum(1, keepdims=True), 1e-9)
JOINTS = np.array([joint_of(REST, b[3]) for b in BONES])
J = {n: JOINTS[i] for i, n in enumerate(NAMES)}
smoothstep = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

# ---- age ----------------------------------------------------------------------
# Only the head and neck take these: bodies age through the builds instead.
face_mask = smoothstep(J['Neck'][1] - .1, J['Head'][1] - .25, REST[:, 1]) * (np.abs(REST[:, 0]) < 1.6)
universal = {k: target(f'{MACRO}universal-male-{k}-averagemuscle-averageweight') for k in ('young', 'old', 'child')}


def aged(kind, a):
    d = universal[kind] - universal['young'] + target(f'{MACRO}{a}-male-{kind}') - ancestry[a]
    head = np.unique(FV[in_group('body')])
    head = head[REST[head, 1] > J['Head'][1]]
    p, q = REST[head], REST[head] + d[head]
    # Take out size and position, so only the change of features is left.
    s = np.sqrt(((p - p.mean(0)) ** 2).sum() / ((q - q.mean(0)) ** 2).sum())
    keep = .75 if kind == 'child' else 1
    s = 1 + (s - 1) * keep
    moved = (REST + d - q.mean(0)) * s + p.mean(0)
    return (moved - REST) * face_mask[:, None]


# ---- everything that can be dialled -------------------------------------------
shapes = {}
# The body everything is cut on is broader than any player, so each build also takes him back to a real man's measurements.
real, trained = GENES['real'], mix(GENES['athletic']['of'])
for k in builds:
    shapes['build:' + k] = mix(real['builds'][k], U) + trained * real['much'][k] + mix(real['all']) - builds['wing']
shapes['build:plain'] = -mix(GENES['athletic']['of'])  # a man who does not train for a living: coaches, officials
for a in ANCESTRY:
    shapes['ancestry:' + a] = ancestry[a] - (ancestry['african'] * .6 + ancestry['caucasian'] * .4)
    shapes['old:' + a] = aged('old', a)
    shapes['child:' + a] = aged('child', a)
for group in ('frame', 'face', 'aged', 'mood'):
    for gene, sides in GENES[group].items():
        for side, sign in (('plus', '+'), ('minus', '-')):
            if side in sides:
                shapes[gene + sign] = mix(sides[side])


# Cloth hangs from the widest places and spans the hollows between them. If the undersuit it is tied to took on every
# muscle, the uniform would look painted on, so there the shapes are evened out over a hand's width.
_suit = FV[in_group('helper-tights')]
_e = np.unique(np.sort(np.concatenate([_suit[:, [i, (i + 1) % 4]] for i in range(4)]), 1), axis=0)
_e = _e[_e[:, 0] != _e[:, 1]]
_link = coo_matrix((np.ones(len(_e) * 2), (_e.ravel(), _e[:, ::-1].ravel())), (NV, NV)).tocsr()
_on = np.unique(_suit)
_link = _link[_on][:, _on]
_link = _link.multiply(1 / np.asarray(_link.sum(1))).tocsr()
for k in list(shapes):
    if k.startswith(('build:', 'ancestry:', 'frame')):
        d = shapes[k][_on]
        for _ in range(12):
            d = d + (_link @ d - d) * .7
        shapes[k] = shapes[k].copy()
        shapes[k][_on] = d


# ---- parts tied to the body -----------------------------------------------------
class Part:
    """Points given as a weighted mix of up to four body points plus an offset."""

    def __init__(self, name, ref, w, off, uv, tris, extra=None, rigid=None):
        self.name, self.ref, self.w, self.off, self.uv, self.tris = name, ref, w, off, uv, tris
        self.extra = extra or {}
        self.bones = (BW[ref] * w[..., None]).sum(1)
        if rigid:
            self.bones = np.zeros_like(self.bones)
            self.bones[:, ix[rigid]] = 1

    def at(self, v):
        return (v[self.ref] * self.w[..., None]).sum(1) + self.off


def split(fv, fuv, uv):
    pairs = np.stack([fv.ravel(), fuv.ravel()], 1)
    uniq, inv = np.unique(pairs, axis=0, return_inverse=True)
    q = inv.reshape(fv.shape)
    tris = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    tris = tris[(tris[:, 0] != tris[:, 1]) & (tris[:, 1] != tris[:, 2]) & (tris[:, 0] != tris[:, 2])]
    return uniq[:, 0], uv[uniq[:, 1]], tris


def direct(idx):
    ref = np.repeat(idx[:, None], 4, 1)
    w = np.tile([1.0, 0, 0, 0], (len(idx), 1))
    return ref, w


def proxy(folder, name, rigid='Head', extra=None):
    d, n = np.load(SRC / folder / f'{name}.mhpxy'), np.load(SRC / folder / f'{name}.npz')
    ref = d['ref_vIdxs'] if d['ref_vIdxs'].ndim == 2 else np.repeat(d['ref_vIdxs'][:, None], 3, 1)
    has = lambda k: k in d.files and d[k].ndim == 2 and len(d[k])
    w = d['weights'].astype(float) if has('weights') else np.tile([1.0, 0, 0], (len(ref), 1))
    off = d['offsets'].astype(float) if has('offsets') else np.zeros((len(ref), 3))
    idx, scale = d['tmat_scale_idx'], d['tmat_scale']
    size = np.array([abs(REST[idx[2 * a], a] - REST[idx[2 * a + 1], a]) / scale[a] for a in range(3)])
    src, uv, tris = split(n['fvert'], n['fuvs'], n['texco'].astype(float))
    ref = np.concatenate([ref, ref[:, :1]], 1)[src]
    w = np.concatenate([w, np.zeros((len(w), 1))], 1)[src]
    hides = d['deleteVerts'] if 'deleteVerts' in d.files else np.zeros(NV, bool)
    return Part(folder.split('/')[-1] if name == folder.split('/')[-1] else name, ref, w, (off * size)[src], uv, tris, extra, rigid), hides


def normals(p, tris):
    n = np.zeros_like(p)
    f = np.cross(p[tris[:, 1]] - p[tris[:, 0]], p[tris[:, 2]] - p[tris[:, 0]])
    for k in range(3):
        np.add.at(n, tris[:, k], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


quads_to_tris = lambda q: np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])

# ---- uniform: cut from MakeHuman's loose under-suit, refined and hung ------------
suit_q = FV[in_group('helper-tights')]


def refine(quads, ref, w, pos):
    """Splits every quad in four, keeping each new point tied to at most four body points."""
    edge = {}
    ref, w, pos = list(ref), list(w), list(pos)
    out = []

    def blend(ids):
        tally = {}
        for i in ids:
            for r, k in zip(ref[i], w[i]):
                if k > 0:
                    tally[r] = tally.get(r, 0) + k / len(ids)
        best = sorted(tally.items(), key=lambda t: -t[1])[:4]
        total = sum(k for _, k in best)
        best += [(best[0][0], 0)] * (4 - len(best))
        ref.append(np.array([r for r, _ in best]))
        w.append(np.array([k / total for _, k in best]))
        pos.append(np.mean([pos[i] for i in ids], 0))
        return len(ref) - 1

    def mid(a, b):
        key = (min(a, b), max(a, b))
        if key not in edge:
            edge[key] = blend(key)
        return edge[key]

    for a, b, c, d in quads:
        ab, bc, cd, da, m = mid(a, b), mid(b, c), mid(c, d), mid(d, a), blend((a, b, c, d))
        out += [(a, ab, m, da), (ab, b, bc, m), (m, bc, c, cd), (da, m, cd, d)]
    return np.array(out), np.array(ref), np.array(w), np.array(pos)


def edges_of(q):
    e = np.concatenate([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 3]], q[:, [3, 0]]])
    return np.unique(np.sort(e[e[:, 0] != e[:, 1]], 1), axis=0)


def relax(p, e, rounds, k=.5, keep=None):
    deg = np.zeros(len(p))
    np.add.at(deg, e.ravel(), 1)
    for _ in range(rounds):
        s = np.zeros_like(p)
        np.add.at(s, e[:, 0], p[e[:, 1]])
        np.add.at(s, e[:, 1], p[e[:, 0]])
        q = p + (s / np.maximum(deg, 1)[:, None] - p) * k
        p = q if keep is None else p + (q - p) * keep[:, None]
    return p


shoulder, hip, knee, neck = J['ArmL'], J['ThighL'], J['ShinL'], J['Neck']
WAIST = hip[1] + 1.02
HEM = knee[1] + .95  # a hand's width above the knee
TOP = WAIST - .03  # where the shorts begin, just out of sight under the jersey that bags over them
STRAP, PIT_OUT = 1.6, .87  # half the width between the armholes, and how much further out they end under the arm


def jersey_edge(p):
    """How far inside the jersey a point on the body is, in dm. Negative is bare skin."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    front = z > neck[2] + .15
    # Neckline: a scoop in front, shallow at the back.
    drop = np.where(front, 1.02, .3)
    top = neck[1] - .22
    wide = .82 + .16 * smoothstep(top - .1, top + .35, y)
    r = np.sqrt((x / .82) ** 2 + (np.minimum(y - top, 0) / drop) ** 2)
    collar = np.where(y > top, x - wide, (r - 1) * .8)
    # Armholes: straight down from the strap, then out under the arm.
    pit = shoulder[1] - 1.62
    strap = STRAP
    t = np.clip((y - pit) / (shoulder[1] + .3 - pit), 0, 1)
    side = np.where(y > pit, strap + PIT_OUT * (1 - t) ** 2.6, 9)
    arm = np.where(y > pit, (side - x) * .95, 1)
    under = np.hypot(np.maximum(0, strap + PIT_OUT - x), pit - y)
    arm = np.where((y <= pit) & (x > 1.3), np.minimum(1, under), arm)
    return np.minimum(collar, arm)


BODY = FV[in_group('body')]
body_tris = quads_to_tris(BODY)
import trimesh  # noqa: E402

skin_mesh = trimesh.Trimesh(REST, body_tris, process=False)
skin_n = normals(REST, body_tris)

# The uniform is hung on him as he stands, arms by his sides, then taken back to the rest body.
turn = np.tile(np.eye(3), (len(BONES), 1, 1))


def between(a, b):
    """The smallest turn that takes direction a to direction b."""
    a, b = a / np.linalg.norm(a), np.array(b, float) / np.linalg.norm(b)
    v, c = np.cross(a, b), a @ b
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


for s, side in (('L', 1), ('R', -1)):
    for name, child, to in (('Clavicle', 'Arm', (side * .985, -.1, -.1)), ('Arm', 'Forearm', (side * .16, -1, -.02)), ('Forearm', 'Hand', (side * .1, -1, .2)),
                            ('Thigh', 'Shin', (side * .07, -1, .02)), ('Shin', 'Foot', (side * .04, -1, -.03))):
        turn[ix[name + s]] = between(J[child + s] - J[name + s], to)
    for name, like in (('Hand', 'Forearm'), ('Fingers', 'Forearm'), ('Foot', 'Shin'), ('Toe', 'Shin')):
        turn[ix[name + s]] = turn[ix[like + s]]
stood = JOINTS.copy()
for i, b in enumerate(BONES):
    if b[1] >= 0:
        stood[i] = stood[b[1]] + turn[b[1]] @ (JOINTS[i] - JOINTS[b[1]])
shift = stood - np.einsum('bij,bj->bi', turn, JOINTS)


def stand(p, w):
    m, t = np.einsum('vb,bij->vij', w, turn), w @ shift
    return np.einsum('vij,vj->vi', m, p) + t


def unstand(p, w):
    m, t = np.einsum('vb,bij->vij', w, turn), w @ shift
    return np.linalg.solve(m, (p - t)[..., None])[..., 0]


stand_skin = stand(REST, BW)
limbs = BW[:, [ix[n + s] for n in ('Arm', 'Forearm', 'Hand', 'Fingers') for s in 'LR']].sum(1) > .55
near = body_tris[~limbs[body_tris].any(1)]
near = near[(REST[near][..., 1].min(1) > knee[1] - 1) & (REST[near][..., 1].max(1) < neck[1] + 1)]
solid_n = normals(stand_skin, body_tris)
# The cloth rests on a softened body: it spans the hollows between the muscles instead of being painted into them.
padded = relax(stand_skin, edges_in(body_tris), 14, .5)
padded = padded + solid_n * np.maximum(0, ((stand_skin - padded) * solid_n).sum(1))[:, None]
stand_skin = relax(padded, edges_in(body_tris), 4, .5)
solid_n = normals(stand_skin, body_tris)
solid, solid_n = [stand_skin[near], solid_n[near]]
for _ in range(2):  # enough points on the skin for the cloth to rest on
    split4 = lambda a: np.concatenate([np.stack(t, 1) for m in [[(a[:, i] + a[:, (i + 1) % 3]) / 2 for i in range(3)]]
                                       for t in ((a[:, 0], m[0], m[2]), (m[0], a[:, 1], m[1]), (m[2], m[1], a[:, 2]), tuple(m))])
    solid, solid_n = split4(solid), split4(solid_n)
solid, at_ = np.unique(np.round(solid.reshape(-1, 3), 5), axis=0, return_index=True)
solid_n = solid_n.reshape(-1, 3)[at_]
solid_n /= np.linalg.norm(solid_n, axis=1, keepdims=True)


def around(p, mask, ys, reach=.12):
    """How far it is round the points at each height, with a tape measure."""
    out = []
    for y in ys:
        q = p[mask & (np.abs(p[:, 1] - y) < reach)][:, [0, 2]]
        h = q[ConvexHull(q).vertices]
        out.append(np.linalg.norm(h - np.roll(h, 1, 0), axis=1).sum())
    return np.array(out)


def unknot(p, tris):
    """Evens out the few spots where a fold went through itself, which would show the inside of the cloth."""
    e = edges_in(tris)
    for _ in range(40):
        f = np.cross(p[tris[:, 1]] - p[tris[:, 0]], p[tris[:, 2]] - p[tris[:, 0]])
        f /= np.maximum(np.linalg.norm(f, axis=1, keepdims=True), 1e-9)
        n = normals(p, tris)
        for _ in range(4):
            n = relax(n, e, 1, .7)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        bad = tris[(f[:, None] * n[tris]).sum(2).min(1) < .12]
        if not len(bad):
            break
        near = np.zeros(len(p))
        near[bad] = 1
        near = np.clip(relax(near[:, None], e, 2, .6)[:, 0] * 2, 0, 1)
        p = relax(p, e, 1, .6, near)
    print('knots left', len(bad))
    return p


class Cloth:
    """A garment on its way from a flat idea to something worn."""

    def __init__(self, keep, rounds, ease, smooth, hang):
        quads = suit_q[keep(REST)[suit_q].all(1)]
        used, inv = np.unique(quads, return_inverse=True)
        quads = inv.reshape(-1, 4)
        ref, w = direct(used)
        pos = REST[used]
        for _ in range(rounds):
            quads, ref, w, pos = refine(quads, ref, w, pos)
        e = edges_of(quads)
        pos = relax(pos, e, 4 * rounds)
        pos = relax(pos + normals(pos, quads_to_tris(quads)) * ease(pos)[:, None], e, smooth)
        self.pos, self.ref, self.w = list(hang(pos)), list(ref), list(w)
        # Alternate the diagonals, so the cloth has no favourite direction.
        flip = (np.arange(len(quads)) % 2 == 0)[:, None]
        self.tris = np.concatenate([np.where(flip, quads[:, [0, 1, 2]], quads[:, [0, 1, 3]]), np.where(flip, quads[:, [0, 2, 3]], quads[:, [1, 2, 3]])])
        self.tris = self.tris[[len(set(t)) == 3 for t in self.tris.tolist()]]

    def between(self, i, j, t, into=None):
        tally = {}
        for a, k in ((i, 1 - t), (j, t)):
            for r, v in zip(self.ref[a], self.w[a]):
                if v > 0:
                    tally[r] = tally.get(r, 0) + v * k
        best = sorted(tally.items(), key=lambda t: -t[1])[:4]
        total = sum(k for _, k in best)
        best += [(best[0][0], 0)] * (4 - len(best))
        new = np.array([r for r, _ in best]), np.array([k / total for _, k in best]), self.pos[i] * (1 - t) + self.pos[j] * t
        if into is None:
            self.ref.append(new[0]), self.w.append(new[1]), self.pos.append(new[2])
            return len(self.pos) - 1
        self.ref[into], self.w[into], self.pos[into] = new

    def cut(self, line):
        self.tris, _ = clip(self.tris, line(np.array(self.pos)), self.between)
        used, inv = np.unique(self.tris, return_inverse=True)
        self.tris = inv.reshape(-1, 3)
        self.ref, self.w, self.pos = [[a[i] for i in used] for a in (self.ref, self.w, self.pos)]

    def wear(self, wide, tall, pinned, gap, ripple=.1, **more):
        self.ref, self.w, self.flat = np.array(self.ref), np.array(self.w), np.array(self.pos)
        cb = (BW[self.ref] * self.w[..., None]).sum(1)
        cb /= cb.sum(1, keepdims=True)
        start = stand(self.flat, cb)
        # Cloth with room in it needs a nudge to choose where to fold.
        away = normals(start, self.tris)
        spin = np.arctan2(start[:, 2] - J['Hips'][2], start[:, 0])
        nudge = sum(np.sin(spin * k + start[:, 1] * s + o) for k, s, o in ((9, .8, 0), (14, -1.1, 2), (21, 1.7, 4), (6, 2.6, 1))) / 4
        start = start + away * (ripple * (1 + nudge))[:, None]
        e = edges_in(self.tris)
        d = self.flat[e[:, 1]] - self.flat[e[:, 0]]
        mid = self.flat[e].mean(1)
        level_ = np.hypot(d[:, 0], d[:, 2]) * wide(mid)
        length = np.hypot(level_, d[:, 1] * tall(mid))
        worn = drape(start, self.tris, length, {i: p for i, p in pinned(start, self.flat)}, solid, solid_n, gap, **more)
        self.pos = unstand(unknot(worn, self.tris), cb)
        self.off = self.pos - (REST[self.ref] * self.w[..., None]).sum(1)


def hug(p, gap):
    """Moves points to `gap` above the skin."""
    _, i = cKDTree(solid).query(p, 6)
    n = solid_n[i].mean(1)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    return p + n * (gap - ((p - solid[i].mean(1)) * n).sum(1))[:, None]


def clear(pos, gap):
    """Pushes cloth out until it clears the skin by `gap`."""
    tree = cKDTree(REST[np.unique(BODY)])
    ids = np.unique(BODY)
    for _ in range(3):
        d, i = tree.query(pos, 4)
        near = ids[i]
        n = skin_n[near].mean(1)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        depth = ((pos - REST[near].mean(1)) * n).sum(1)
        pos = pos + n * np.maximum(0, gap - depth)[:, None]
    return pos


def shorts_hang(p):
    p = p.copy()
    top = hip[1]
    d = np.clip((top + .1 - p[:, 1]) / (top - HEM), 0, 1.1)
    for s in 'LR':
        a, b = J['Thigh' + s], J['Shin' + s]
        mine = (p[:, 0] > 0) == (a[0] > 0)
        axis = a + (b - a) * np.clip((a[1] - p[:, 1]) / (a[1] - b[1]), 0, 1)[:, None]
        out = p - axis
        inner = np.sign(out[:, 0]) != np.sign(a[0])
        q = p.copy()
        q[:, 0] = axis[:, 0] + out[:, 0] * np.where(inner, 1 + .14 * d, 1 + .3 * d)
        q[:, 2] = axis[:, 2] + out[:, 2] * (1 + .3 * d)
        p[mine] = q[mine]
    p[:, 0] = np.where(np.abs(p[:, 0]) < .02, 0, p[:, 0])
    return clear(p, .12)


def cloth_uv(pos, tris):
    """Front on the left half, back on the right, so a number stays flat."""
    fn = np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]])
    lo, hi = pos[:, 1].min(), pos[:, 1].max()
    corner, side = tris.ravel(), np.repeat(fn[:, 2] < 0, 3).astype(int)
    pairs, inv = np.unique(np.stack([corner, side], 1), axis=0, return_inverse=True)
    src, s = pairs[:, 0], pairs[:, 1]
    u = pos[src, 0] / 3 * .25
    return src, np.stack([np.where(s == 0, .25 + u, .75 - u), (pos[src, 1] - lo) / (hi - lo)], 1), inv.reshape(-1, 3)


def hem(cloth, fields, deep=.09, thick=.028):
    """Folds every open edge under, so cloth has a rounded edge instead of ending like paper."""
    e = rims(cloth.tris)
    n = normals(cloth.pos, cloth.tris)
    ids = np.unique(e)
    inward = np.zeros((len(cloth.pos), 3))
    for a, b, c in np.concatenate([cloth.tris, cloth.tris[:, [1, 2, 0]], cloth.tris[:, [2, 0, 1]]]):
        inward[a] += cloth.pos[b] + cloth.pos[c] - 2 * cloth.pos[a]
    inward -= (inward * n).sum(1, keepdims=True) * n
    inward /= np.maximum(np.linalg.norm(inward, axis=1, keepdims=True), 1e-9)
    base = len(cloth.pos)
    spot = {v: base + k for k, v in enumerate(ids)}
    k = len(ids)
    ring1 = -n[ids] * thick + inward[ids] * .012
    ring2 = -n[ids] * thick + inward[ids] * deep
    cloth.ref = np.concatenate([cloth.ref, cloth.ref[ids], cloth.ref[ids]])
    cloth.w = np.concatenate([cloth.w, cloth.w[ids], cloth.w[ids]])
    cloth.off = np.concatenate([cloth.off, cloth.off[ids] + ring1, cloth.off[ids] + ring2])
    cloth.pos = np.concatenate([cloth.pos, cloth.pos[ids] + ring1, cloth.pos[ids] + ring2])
    cloth.flat = np.concatenate([cloth.flat, cloth.flat[ids], cloth.flat[ids]])
    more = []
    for a, b in e:
        p, q = spot[a], spot[b]
        more += [(b, a, p), (b, p, q), (q, p, p + k), (q, p + k, q + k)]
    cloth.tris = np.concatenate([cloth.tris, np.array(more)])
    return {name: np.concatenate([v, v[ids], v[ids]]) for name, v in fields.items()}


# ---- jersey: a straight tube, cut long so that it bags over the waistband ------------
JERSEY_END = WAIST - .45
pit = shoulder[1] - 1.62
CHEST = 12.8  # 128 cm round, an extra large, on a chest of about 108


def make_jersey():
    c = Cloth(lambda v: (v[:, 1] > WAIST - 1.3) & (v[:, 1] < neck[1] + .75) & (np.abs(v[:, 0]) < 3.1) & ~((np.abs(v[:, 0]) > 2.6) & (v[:, 1] < shoulder[1] - 2.2)), 2,
              lambda p: .06 + .04 * np.clip((shoulder[1] - .2 - p[:, 1]) / 2.6, 0, 1), 10, lambda p: clear(p, .06))
    c.cut(lambda p: np.minimum(jersey_edge(p), p[:, 1] - JERSEY_END))
    flat = np.array(c.pos)
    levels = np.linspace(JERSEY_END, pit - .1, 24)
    girth = around(flat, np.ones(len(flat), bool), levels)
    print('jersey', girth.round(2))

    def tucked(now, was):
        """Held by the shorts below, and by the top of the shoulders."""
        ids = np.where((was[:, 1] < WAIST - .02) | (was[:, 1] > shoulder[1] + .1))[0]
        return zip(ids, hug(now[ids], .05))

    c.wear(lambda p: 1 + ((CHEST - .5 * smoothstep(pit - 1.2, pit, p[:, 1])) / np.interp(p[:, 1], levels, girth) - 1) * smoothstep(pit + .25, pit - .1, p[:, 1]) * smoothstep(WAIST - .1, WAIST + .5, p[:, 1]),
           lambda p: 1 + .06 * smoothstep(pit, pit - 1, p[:, 1]), tucked, .05 + .08 * smoothstep(WAIST + .8, WAIST + .1, flat[:, 1]), say='Jersey', bend=.04, steps=110, irons=1)
    return c


vest = make_jersey()

# ---- shorts: gathered under an elastic band, then straight and wide down to an open hem --
band = WAIST - .3
LEG_TOP, LEG_HEM = 7.5, 6.9  # round one leg, at the fork and at the hem


def make_shorts():
    c = Cloth(lambda v: (v[:, 1] < WAIST + 1) & (v[:, 1] > HEM - 1.3) & (np.abs(v[:, 0]) < 3.2), 2, lambda p: .1 + .06 * np.clip((hip[1] - p[:, 1]) / 2, 0, 1), 14, shorts_hang)
    c.cut(lambda p: np.minimum(TOP - p[:, 1], p[:, 1] - HEM))
    flat = np.array(c.pos)
    crotch = flat[np.abs(flat[:, 0]) < .06][:, 1].min()
    low, high = np.linspace(HEM, crotch - .15, 12), np.linspace(crotch + .5, TOP - .1, 12)
    leg, seat = around(flat, flat[:, 0] > 0, low), around(flat, np.ones(len(flat), bool), high)
    print('leg', leg.round(2), 'seat', seat.round(2))
    legs_at = np.interp(low, [HEM, crotch], [LEG_HEM, LEG_TOP])

    def room(p):
        legs, hips = np.interp(p[:, 1], low, legs_at / leg), np.interp(p[:, 1], high, seat.max() * 1.03 / seat)
        between_ = np.interp(p[:, 1], [low[-1], high[0]], [legs_at[-1] / leg[-1], seat.max() * 1.03 / seat[0]])
        return np.where(p[:, 1] > band, 1, np.where(p[:, 1] > high[0], hips, np.where(p[:, 1] < low[-1], legs, between_)))

    def waistband(now, was):
        ids = np.where(was[:, 1] > band)[0]
        return zip(ids, hug(now[ids], .1))

    c.wear(room, lambda p: 1 + .06 * smoothstep(crotch - .1, crotch + .3, p[:, 1]) * (p[:, 1] < band), waistband, .1, sides=np.where(flat[:, 1] < crotch - .25, np.sign(flat[:, 0]), 0), say='Shorts', bend=.03, steps=110, irons=1)
    return c


trunks = make_shorts()
crotch = trunks.flat[np.abs(trunks.flat[:, 0]) < .06][:, 1].min()


def seam(p):
    """How far round from the side seam a point is, in dm: where the stripe down the side goes."""
    low_ = smoothstep(hip[1] + .6, crotch, p[:, 1])
    centre = J['Hips'][2] + .1 + (np.interp(p[:, 1], [knee[1], hip[1]], [knee[2], hip[2]]) - J['Hips'][2] - .1) * low_
    x = np.abs(p[:, 0]) - low_ * np.interp(p[:, 1], [knee[1], hip[1]], [knee[0], hip[0]])
    away = np.abs(np.arctan2(p[:, 2] - centre, x)) * np.hypot(p[:, 2] - centre, x)
    return np.where(p[:, 1] > pit + .1, 9, away)  # none on the shoulders


def shade_of(garments, rays=96, reach=1.6):
    """How much light reaches each point of the uniform as it is worn: creases, and the overlap at the waist, hold shade."""
    worn = []
    for c in garments:
        cb = (BW[c.ref] * c.w[..., None]).sum(1)
        worn.append(stand(c.pos, cb / cb.sum(1, keepdims=True)))
    start = np.cumsum([0] + [len(p) for p in worn])
    all_ = np.concatenate([c.tris + b for c, b in zip(garments, start)])
    p = np.concatenate(worn)
    n, mesh = normals(p, all_), trimesh.Trimesh(p, all_, process=False)
    way = np.random.default_rng(5).normal(size=(rays, 3))
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    hit, total = np.zeros(len(p)), np.zeros(len(p))
    for d in way:
        cos = n @ d
        go = np.where(cos > .08)[0]
        o = p[go] + n[go] * .03
        loc, ray, _ = mesh.ray.intersects_location(o, np.tile(d, (len(o), 1)), multiple_hits=False)
        # The legs touch as the body stands here, but not in play, so one leg of the shorts does not shade the other.
        near = o[ray]
        own = (loc[:, 0] * near[:, 0] > 0) | (near[:, 1] > crotch) | (loc[:, 1] > crotch)
        loc, ray = loc[own], ray[own]
        total[go] += cos[go]
        hit[go[ray]] += cos[go[ray]] * np.clip(1 - np.linalg.norm(loc - o[ray], axis=1) / reach, 0, 1)
    light = np.clip(1 - 1.5 * hit / np.maximum(total, 1e-6), .15, 1)
    # Between the legs cloth folds on itself here but hangs open in play, and dark streaks on white shorts look like a stain.
    apart = np.hypot(p[:, 0], (p[:, 1] - crotch) * .7) / 2
    light = 1 - (1 - light) * (.12 + .88 * np.clip(apart, 0, 1) ** 2)
    return [light[a:b] for a, b in zip(start, start[1:])]


shades = shade_of((vest, trunks))
parts = []
for name, cloth, fields in (('Jersey', vest, lambda p: {'edge': jersey_edge(p) * DM, 'waist': (p[:, 1] - WAIST + .2) * DM, 'seam': seam(p) * DM}),
                            ('Shorts', trunks, lambda p: {'edge': np.minimum(TOP - p[:, 1], p[:, 1] - HEM) * DM, 'waist': (TOP + .014 / DM * 1 - p[:, 1]) * DM, 'seam': seam(p) * DM})):
    f_ = hem(cloth, {**fields(cloth.flat), 'shade': shades.pop(0)})
    src, uv, tris = cloth_uv(cloth.flat, cloth.tris)
    parts.append(Part(name, cloth.ref[src], cloth.w[src], cloth.off[src], uv, tris, {k: v[src] for k, v in f_.items()}))
    parts[-1].flat = cloth.flat[src]

# ---- shoes and socks ---------------------------------------------------------------
old_shoes, shoe_hides = proxy('clothes/shoes05', 'shoes05', None)
at = old_shoes.at(REST)
same = np.unique(at.round(4), axis=0, return_inverse=True)[1].ravel()
_, piece = connected_components(coo_matrix((np.ones(old_shoes.tris.size), (same[old_shoes.tris].ravel(), same[np.roll(old_shoes.tris, 1, 1)].ravel())), (same.max() + 1,) * 2), directed=False)
is_sock = np.isin(piece[same], np.unique(piece[same[at[:, 1] > at[:, 1].max() - .15]]))
feet = np.unique(BODY[(BW[BODY][..., [ix['FootL'], ix['ToeL']]].sum(-1) > .5).all(1)])
heel, tip = REST[feet][REST[feet][:, 2].argmin()], REST[feet][REST[feet][:, 2].argmax()]
line_up = np.array([(J['ToeL'][0] - J['FootL'][0]) * .5, 0, J['ToeL'][2] - J['FootL'][2]])
line_up /= np.linalg.norm(line_up)
across = np.array([line_up[2], 0, -line_up[0]])
floor_y = REST[feet][:, 1].min() - .1
middle = (REST[feet] @ across).min() / 2 + (REST[feet] @ across).max() / 2
start = across * middle + line_up * ((REST[feet] @ line_up).min() - .16) + [0, floor_y, 0]
sock = at[is_sock & (at[:, 0] > 0)]
ring = (sock - start)[(sock[:, 1] - floor_y > 1.1) & (sock[:, 1] - floor_y < 1.45)]
collar_at = ((ring @ line_up).min() - .02, (ring @ line_up).max() + .06, np.abs(ring @ across - (ring @ across).mean()).max() + .06)
print('shoe collar', np.round(collar_at, 2), 'foot length', round(float(np.ptp(REST[feet] @ line_up)), 2))
shoe_pos, shoe_tris, shoe_uv, shoe_sheets = build_shoe(collar_at)
off_centre = (ring @ across).mean()
shoe_pos[:, 0] += off_centre * smoothstep(.3, 1.1, shoe_pos[:, 1])


def fixed_to(pos, corners):
    """Ties points to four points of the body so that they stretch and shrink with it exactly."""
    m = np.concatenate([REST[corners].T, np.ones((1, 4))])
    return np.tile(corners, (len(pos), 1)), np.linalg.solve(m, np.concatenate([pos.T, np.ones((1, len(pos)))])).T


shoe_parts = []
for s, side in (('L', 1), ('R', -1)):
    flip = np.array([side, 1, 1])
    world = (shoe_pos[:, :1] * across + shoe_pos[:, 1:2] * [0, 1, 0] + shoe_pos[:, 2:] * line_up + start) * flip
    mine = np.unique(BODY[(BW[BODY][..., [ix['Foot' + s], ix['Toe' + s]]].sum(-1) > .5).all(1)])
    q = REST[mine] * flip
    pick = [q[:, 2].argmin(), q[:, 2].argmax(), (q @ across + q[:, 1] * .4).argmax(), (-(q @ across) + q[:, 1] * .4).argmax()]
    ref, w = fixed_to(world, mine[pick])
    part = Part('Shoes', ref, w, np.zeros_like(world), shoe_uv, shoe_tris if side > 0 else shoe_tris[:, ::-1])
    toe = smoothstep(2.0, 2.5, shoe_pos[:, 2]) * smoothstep(1.1, .5, shoe_pos[:, 1])
    part.bones = np.zeros((len(world), len(BONES)))
    part.bones[:, ix['Foot' + s]], part.bones[:, ix['Toe' + s]] = 1 - toe, toe
    shoe_parts.append(part)
whole = same[old_shoes.tris]
socks_n = normals(np.array([at[same == k][0] for k in range(same.max() + 1)]), whole)[same]
keep = is_sock[old_shoes.tris].all(1) & (at[old_shoes.tris][..., 1].min(1) > floor_y + .9)
ids, inv = np.unique(old_shoes.tris[keep], return_inverse=True)
sock_uv = np.stack([.2 + .7 * (at[ids, 0] % .5), .92 + .07 * np.clip((at[ids, 1] - floor_y) / 3.2, 0, 1)], 1)
sock = Part('Shoes', old_shoes.ref[ids], old_shoes.w[ids], old_shoes.off[ids] + socks_n[ids] * (.05 * smoothstep(J['FootL'][1] + .2, J['FootL'][1] + .7, at[ids, 1]) - .17 * smoothstep(1.55, 1.15, at[ids, 1] - floor_y))[:, None], sock_uv, inv.reshape(-1, 3))
base = 0
for p in shoe_parts + [sock]:
    p.tris = p.tris + base
    base += len(p.uv)
shoes = Part('Shoes', *[np.concatenate([getattr(p, k) for p in shoe_parts + [sock]]) for k in ('ref', 'w', 'off', 'uv', 'tris')])
shoes.bones = np.concatenate([p.bones for p in shoe_parts + [sock]])
print('sock', len(ids), 'height', np.ptp(at[ids, 1]).round(2))

# ---- skin ---------------------------------------------------------------------
inside = jersey_edge(REST)
covered = (REST[:, 1] < neck[1] + .4) & (REST[:, 1] > WAIST) & (inside > .35) & (np.abs(REST[:, 0]) < 2.8) & (BW[:, [ix['ArmL'], ix['ArmR'], ix['ForearmL'], ix['ForearmR']]].sum(1) < .35)
covered |= (REST[:, 1] <= WAIST) & (REST[:, 1] > HEM + .7) & (np.abs(REST[:, 0]) < 2.6) & (BW[:, [ix[n + s] for n in ('Forearm', 'Hand', 'Fingers', 'Arm') for s in 'LR']].sum(1) < .05)
covered |= shoe_hides
skin_q = in_group('body') & ~covered[FV].all(1)
src, uv, tris = split(FV[skin_q], FUV[skin_q], UV)
ref, w = direct(src)

# Light that reaches each point of the bare body, by casting rays from it.
rng = np.random.default_rng(7)
RAYS = 160
ao = np.ones(NV)
ids = np.unique(src)
dirs = rng.normal(size=(RAYS, 3))
dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
hits = np.zeros(len(ids))
seen = np.zeros(len(ids))
for d in dirs:
    cos = skin_n[ids] @ d
    go = cos > .05
    o = REST[ids[go]] + skin_n[ids[go]] * .02 + d * .01
    loc, ray, _ = skin_mesh.ray.intersects_location(o, np.tile(d, (len(o), 1)), multiple_hits=False)
    far = np.linalg.norm(loc - o[ray], axis=1)
    blocked = np.zeros(len(o))
    blocked[ray] = np.clip(1.2 - far / 3.5, 0, 1)
    hits[go] += blocked * cos[go]
    seen[go] += cos[go]
ao[ids] = 1 - hits / np.maximum(seen, 1e-6)
ao = np.clip(ao, 0, 1)

# ---- where hair and beards grow ---------------------------------------------------
EYE = joint_of(REST, 'eye.L____head')
X, Y, Z = np.abs(REST[:, 0]), REST[:, 1] - EYE[1], REST[:, 2]


def polygon(points, a, b):
    """Signed distance to a closed outline drawn in two of the axes. Positive inside."""
    pts = np.array(points, float)
    p = np.stack([a, b], 1)
    best, inside_ = np.full(len(p), 1e9), np.zeros(len(p), bool)
    for q, r in zip(pts, np.roll(pts, -1, 0)):
        e, d = r - q, p - q
        t = np.clip((d @ e) / (e @ e), 0, 1)
        best = np.minimum(best, np.linalg.norm(d - e * t[:, None], axis=1))
        cross = (q[1] > p[:, 1]) != (r[1] > p[:, 1])
        with np.errstate(divide='ignore', invalid='ignore'):
            inside_ ^= cross & (p[:, 0] < (r[0] - q[0]) * (p[:, 1] - q[1]) / (r[1] - q[1]) + q[0])
    return np.where(inside_, best, -best)


# Outlines in dm from the eye line, seen from the side (Z forward, Y up). The hairline dips back at the temples and comes
# forward again above the ears, as a real one does.
HAIR = [(2.6, .74), (1.62, .74), (1.5, .775), (1.4, .8), (1.31, .765), (1.255, .66), (1.235, .52), (1.22, .38), (1.19, .25), (1.14, .12), (1.105, -.03), (1.085, -.22), (1.06, -.42),
        (.89, -.42), (.8, -.1), (.74, .07), (.5, .13), (.28, .04), (.2, -.2), (.2, -.42), (.02, -.6), (-.25, -.72), (-.9, -.76), (-3, -.76), (-3, 4), (2.6, 4)]
BEARD = [(1.13, .3), (.93, .3), (.89, .05), (.8, -.7), (.76, -1.0), (.98, -1.38), (1.25, -1.58), (1.6, -1.72), (2.6, -1.8), (2.6, -.52), (1.9, -.52), (1.64, -.6), (1.44, -.69), (1.26, -.63), (1.15, -.45)]
ear = smoothstep(.04, .07, np.linalg.norm(target('ears/*-ear-scale-incr'), axis=1))
ear_skin = ear * smoothstep(.68, .76, X) * smoothstep(.3, .1, Y)  # where the sheets are evened out
ear = ear * smoothstep(.76, .82, X) * smoothstep(.15, .05, Y)  # where no hair may grow


def growth(p, on_ear):
    """Everything about hair that depends on the place alone, for any points near the head."""
    x, y, z = np.abs(p[:, 0]), p[:, 1] - EYE[1], p[:, 2]
    hair = polygon(HAIR, z, y)
    hair = np.where(hair > 0, hair * (1 + 1.1 * smoothstep(.3, .05, y) * (z > .5)), hair)  # sideburns are narrow but full
    hair = np.where(on_ear > .05, np.minimum(hair, -.06), hair)
    # Distance to the lips: hair starts close under the lower one, a little further out at the corners.
    lips = np.sqrt((x / .36) ** 2 + ((y + .85) / np.where(y > -.85, .115, .15)) ** 2) - 1
    off_lips = lips * np.where(y > -.85, .13, .2)
    beard = np.minimum(polygon(BEARD, z, y), np.where(z > 1.2, off_lips, 9))
    beard = np.where(beard > 0, beard * (1 + .8 * smoothstep(-.7, -.3, y)), beard) - .12 * smoothstep(-.02, .28, y)
    # A ring round the mouth: the moustache is its top, the goatee the rest.
    ring = (1 - ((x / .5) ** 3 + (np.abs(y + 1.12) / .6) ** 3) ** (1 / 3)) * .5
    # Under the lip it is only full in the middle.
    bare = .035 * np.exp(-((x - .22) / .07) ** 2 - ((y + 1.03) / .06) ** 2)
    goatee = np.minimum.reduce([ring, -.74 - y, (z - 1.2) * .8, off_lips]) - bare
    stache = np.minimum.reduce([ring, -.54 - .1 * smoothstep(.15, .45, x) - y, y + .98, (z - 1.25) * .8, off_lips])
    recede = (smoothstep(.15, .62, x) * .75 + .35) * smoothstep(.3, .65, y) * smoothstep(-.6, .3, z)
    crown = np.exp(-((x / .62) ** 2 + ((z + .55) / .62) ** 2)) * (y > .8)
    # Clippers go closer to the skin towards the ears and nape.
    fade = smoothstep(.15, 1.25, y + .12 * smoothstep(0, -1, z))
    return {'hair': hair * DM, 'recede': recede, 'crown': crown, 'fade': fade, 'beard': (beard - bare) * DM, 'goatee': goatee * DM, 'stache': stache * DM}


GROWTH = growth(REST, ear)
hair_edge, beard_edge = GROWTH['hair'] / DM, GROWTH['beard'] / DM
# How far under the uniform a point of skin is, for the soft shade along its edges.
arms = BW[:, [ix[n + s] for n in ('Forearm', 'Hand', 'Fingers', 'Arm') for s in 'LR']].sum(1) > .5
cloth_edge = np.where(REST[:, 1] > WAIST, np.where(arms & (REST[:, 1] < shoulder[1] - 1.2), -1, jersey_edge(REST)), np.where(arms, -1, REST[:, 1] - HEM))
cloth_edge = np.where(REST[:, 1] > J['Head'][1] - .1, -1, cloth_edge)
# Ears shade themselves less than the rays say, because light passes through them.
ao = np.maximum(ao, .8 * ear)
FIELDS = {**GROWTH, 'ao': ao, 'jersey': cloth_edge * DM}
SKIN_EXTRA = ['hair', 'recede', 'crown', 'fade', 'beard', 'goatee', 'stache', 'ao', 'jersey']


def curve(quads, ref, w, pos, nrm):
    """One round of refining that also rounds the surface off, so a head stays round at the edges."""
    q2, r2, w2, p2 = refine(quads, ref, w, pos)
    flat = p2.copy()
    n2 = np.zeros_like(p2)
    n2[:len(pos)] = nrm
    # New points lean out along the bend between the corners they came from.
    link = {}
    for i, quad in enumerate(q2):
        corner = quad[i % 4]
        for k in range(1, 4):
            link.setdefault(quad[(i + k) % 4], set()).add(corner)
    for i, near in link.items():
        if i >= len(pos):
            p2[i] = flat[i] + np.mean([(pos[j] - flat[i]) @ nrm[j] * nrm[j] for j in near], 0) * .5
    return q2, r2, w2, p2


def finer_where(tris, ref, w, pos, nrm, most):
    """Splits every edge longer than `most`. Neighbours split a shared edge alike, so no gaps open. Also returns which
    triangle each new one came from."""
    ref, w, pos, nrm = list(ref), list(w), list(pos), list(nrm)
    made, out, came = {}, [], []

    def mid(a, b):
        k = (min(a, b), max(a, b))
        if k not in made:
            half = (pos[b] - pos[a]) / 2
            made[k] = len(pos)
            tally = {}
            for i in (a, b):
                for q, v in zip(ref[i], w[i]):
                    if v > 0:
                        tally[q] = tally.get(q, 0) + v / 2
            best = sorted(tally.items(), key=lambda t: -t[1])[:4]
            total = sum(v for _, v in best)
            best += [(best[0][0], 0)] * (4 - len(best))
            ref.append(np.array([q for q, _ in best]))
            w.append(np.array([v / total for _, v in best]))
            pos.append(pos[a] + half + ((half @ nrm[b]) * nrm[b] - (half @ nrm[a]) * nrm[a]) / 4)
            n = nrm[a] + nrm[b]
            nrm.append(n / np.linalg.norm(n))
        return made[k]

    for t, (a, b, c) in enumerate(tris):
        cut = [np.linalg.norm(pos[p] - pos[q]) > most for p, q in ((a, b), (b, c), (c, a))]
        while sum(cut) in (1, 2) and not (cut[0] and not cut[2]):  # turn it until a-b is cut and c-a is not
            a, b, c, cut = b, c, a, cut[1:] + cut[:1]
        if not any(cut):
            new = [(a, b, c)]
        elif all(cut):
            x, y, z = mid(a, b), mid(b, c), mid(c, a)
            new = [(a, x, z), (x, b, y), (z, y, c), (x, y, z)]
        elif cut[1]:
            x, y = mid(a, b), mid(b, c)
            new = [(x, b, y), (a, x, y), (a, y, c)]
        else:
            x = mid(a, b)
            new = [(a, x, c), (x, b, c)]
        out += new
        came += [t] * len(new)
    return np.array(out), np.array(ref), np.array(w), np.array(pos), np.array(nrm), np.array(came)


# The skin sheet is cut along the jaw. A refined patch has one place on the sheet per point, so points on the cut take the
# head's, and the neck's faces along it stay with the coarser skin, which knows both.
sheet_of = np.zeros((NV, 2))
body_v, body_t = FV[in_group('body')], UV[FUV[in_group('body')]]
on_head = (body_t.mean(1)[:, 0] * 2048 > 1296) & (np.abs((1 - body_t.mean(1)[:, 1]) * 2048 - 1056) < 704)
for go in (~on_head, on_head):
    sheet_of[body_v[go].ravel()] = body_t[go].reshape(-1, 2)
torn = np.abs(sheet_of[body_v] - body_t).max((1, 2)) > 1e-6


def patch(name, select, extra, others=None, most=None):
    """Finer skin over the chosen points. What `others` already covers goes last, after `shown` triangles, because it is
    needed for the hair but must not be drawn as skin twice."""
    quads = body_v[select[body_v].all(1)]
    twice = torn[select[body_v].all(1)]
    if others is not None:
        twice = twice | others[quads].all(1)
    used, inv = np.unique(quads, return_inverse=True)
    quads = inv.reshape(-1, 4)
    ref, w = direct(used)
    pos, nrm = REST[used], skin_n[used]
    quads, ref, w, pos = curve(quads, ref, w, pos, nrm)
    tris, twice = quads_to_tris(quads), np.tile(np.repeat(twice, 4), 2)
    if most:
        tris, ref, w, pos, _, came = finer_where(tris, ref, w, pos, normals(pos, tris), most)
        twice = twice[came]
    tris = np.concatenate([tris[~twice], tris[twice]])
    base = (REST[ref] * w[..., None]).sum(1)
    at = lambda f: (f[ref] * w[..., None]).sum(1)
    f = at(np.stack([FIELDS[k] for k in extra], 1))
    exact = growth(pos, (ear[ref] * w).sum(1))  # worked out afresh, so the edges are curves rather than the corners of the body's mesh
    f = np.stack([exact.get(k, f[:, i]) for i, k in enumerate(extra)], 1)
    part = Part(name, ref, w, pos - base, at(sheet_of), tris, {k: f[:, i] for i, k in enumerate(extra)})
    part.shown = int((~twice).sum())
    return part


# A finer scalp, which also carries the layers that short hair is drawn with. The texture seam runs down the back of the head,
# so points there keep to one side of it.
on_scalp, on_chin = (hair_edge > -.28) & (Y > -1.2), (beard_edge > -.16) & (Y < .4)
scalp = patch('Scalp', on_scalp, SKIN_EXTRA, most=.17)
chin = patch('Chin', on_chin, SKIN_EXTRA, others=on_scalp)
# The coarser skin is not drawn where these two take over.
covered_ = np.tile((on_scalp[FV[skin_q]].all(1) | on_chin[FV[skin_q]].all(1)) & ~torn[skin_q[in_group('body')]], 2)
skin_tris = split(FV[skin_q], FUV[skin_q], UV)[2]
assert len(covered_) == len(skin_tris) == len(tris)
tris = np.concatenate([tris[~covered_], tris[covered_]])
parts = [Part('Skin', ref, w, np.zeros((len(src), 3)), uv, tris, {k: FIELDS[k][src] for k in SKIN_EXTRA}), scalp, chin, *parts, shoes]
parts[0].shown = int((~covered_).sum())
eyes, _ = proxy('eyes/high-poly', 'high-poly')
eyes.name = 'Eyes'
glass = ((eyes.uv[eyes.tris][..., 0] > .84) & (eyes.uv[eyes.tris][..., 1] < .17)).all(1)
eyes.tris = eyes.tris[~glass]  # the clear shell over the eye; the game gives the eye a wet coat instead
lashes, _ = proxy('eyelashes/eyelashes01', 'eyelashes01')
lashes.name = 'Lashes'
parts += [eyes, lashes]
BROWS = ['eyebrow002', 'eyebrow004', 'eyebrow008', 'eyebrow009', 'eyebrow010', 'eyebrow012']
HAIRS = ['short01', 'short04']
for i, b in enumerate(BROWS):
    p, _ = proxy(f'eyebrows/{b}', b)
    p.name = f'Brows{i + 1}'
    parts.append(p)
for h in HAIRS:
    p, _ = proxy(f'hair/{h}', h)
    p.name = 'Hair_' + h
    parts.append(p)

# ---- write players.bin ------------------------------------------------------------
OUT.mkdir(parents=True, exist_ok=True)
joint_ids = [np.array(rig['joints'][b[3]]) for b in BONES]
need = np.unique(np.concatenate([p.ref[p.w != 0] for p in parts] + joint_ids))
back = np.zeros(NV, int)
back[need] = np.arange(len(need))
blobs, at_byte = [], 0


def put(a, kind):
    global at_byte
    b = np.ascontiguousarray(a).astype(kind).tobytes()
    b += b'\0' * (-len(b) % 4)
    spot = [at_byte, a.size]
    blobs.append(b)
    at_byte += len(b)
    return spot


head = {'verts': len(need), 'rest': put(REST[need] * DM, '<f4'), 'bones': [], 'shapes': {}, 'parts': []}
for (name, up, *_), ids_ in zip(BONES, joint_ids):
    head['bones'].append({'name': name, 'parent': up, 'at': back[ids_].tolist()})
for k, d in shapes.items():
    d = d[need] * DM
    ids_ = np.where(np.abs(d).max(1) > 4e-5)[0]
    if not len(ids_):
        print('empty shape', k)
        continue
    step = np.abs(d).max() / 32767
    head['shapes'][k] = {'step': step, 'at': put(ids_, '<u2'), 'by': put(np.round(d[ids_] / step), '<i2')}
for p in parts:
    order = np.argsort(-p.bones, 1)[:, :4]
    bw = np.take_along_axis(p.bones, order, 1)
    bw = np.round(bw / np.maximum(bw.sum(1, keepdims=True), 1e-9) * 255).astype(int)
    bw[:, 0] += 255 - bw.sum(1)
    one_to_one = np.allclose(p.w[:, 0], 1) and np.abs(p.off).max() == 0
    row = {'name': p.name, 'n': len(p.uv), 'uv': put(p.uv, '<f4'), 'tris': put(p.tris, '<u2'), 'bones': put(order, 'u1'), 'weights': put(bw, 'u1')}
    if one_to_one:
        row['point'] = put(back[p.ref[:, 0]], '<u2')
    else:
        row.update(ref=put(np.where(p.w != 0, back[p.ref], back[p.ref[:, :1]]), '<u2'), mix=put(p.w, '<f4'), off=put(p.off * DM, '<f4'))
    if hasattr(p, 'shown'):
        row['shown'] = p.shown
    row['extra'] = {k: put(v, '<f4') for k, v in p.extra.items()}
    head['parts'].append(row)
    print(f'{p.name:14s}{len(p.uv):6d} points{len(p.tris):6d} triangles')
j = json.dumps(head, separators=(',', ':')).encode()
j += b' ' * (-len(j) % 4)
(OUT / 'players.bin').write_bytes(b'BMPLAY1\0' + struct.pack('<I', len(j)) + j + b''.join(blobs))
print('players.bin', round((OUT / 'players.bin').stat().st_size / 1e6, 2), 'MB,', len(head['shapes']), 'shapes,', len(need), 'body points')

# ---- textures ---------------------------------------------------------------------
# Skins are stored as "how this spot differs from the man's own skin tone", so one set fits every tone.
MID = .4
CROP = (1296, 352, 2048, 1760)  # the head, cut from the 2048 sheet
TEX = OUT / 'textures'
TEX.mkdir(exist_ok=True)
to_lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
to_srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)


def paint(field, faces, size=2048):
    """Draws a value held at the body points into the skin sheet."""
    out = np.full((size, size), np.nan)
    for tri, tuv in ((faces[0][:, [0, 1, 2]], faces[1][:, [0, 1, 2]]), (faces[0][:, [0, 2, 3]], faces[1][:, [0, 2, 3]])):
        for a, b in zip(tri, tuv):
            q = UV[b] * [size, -size] + [0, size]
            lo, hi = np.floor(q.min(0) - 1).astype(int), np.ceil(q.max(0) + 1).astype(int)
            lo, hi = np.maximum(lo, 0), np.minimum(hi, size)
            gx, gy = np.meshgrid(np.arange(lo[0], hi[0]) + .5, np.arange(lo[1], hi[1]) + .5)
            d = (q[1, 0] - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * (q[1, 1] - q[0, 1])
            if abs(d) < 1e-9 or gx.size == 0:
                continue
            u = ((gx - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * (gy - q[0, 1])) / d
            v = ((q[1, 0] - q[0, 0]) * (gy - q[0, 1]) - (gx - q[0, 0]) * (q[1, 1] - q[0, 1])) / d
            ok = (u > -.03) & (v > -.03) & (u + v < 1.03)
            val = field[a[0]] * (1 - u - v) + field[a[1]] * u + field[a[2]] * v
            view = out[lo[1]:hi[1], lo[0]:hi[0]]
            view[ok] = val[ok]
    return out


body_faces = in_group('body')
near_head = body_faces & (REST[FV][..., 1].min(1) > neck[1] - .5)
hair_map = paint(hair_edge, (FV[near_head], FUV[near_head]))
far, (ny, nx) = ndimage.distance_transform_edt(np.isnan(hair_map), return_indices=True)
hair_map = np.where(far < 14, hair_map[ny, nx], -9)
ear_map = ndimage.gaussian_filter(np.nan_to_num(paint(ear_skin, (FV[near_head], FUV[near_head]))), 5)
drawn = np.isfinite(paint(np.ones(NV), (FV[skin_q], FUV[skin_q])))
solid = ndimage.binary_erosion(ndimage.binary_fill_holes(drawn), iterations=22)  # the paint gets thin and pale at the rim of the head
drawn |= hair_map > -8
drawn = ndimage.binary_dilation(drawn, iterations=10)
neck_ring = np.nan_to_num(paint(np.where((REST[:, 1] > neck[1] - .2) & (REST[:, 1] < neck[1] + .5), 1.0, 0.0), (FV[near_head], FUV[near_head]))) > .5


def fill(img, hole, sizes=(4, 12, 40)):
    """Paints over a hole with the colours around it."""
    out = img.copy()
    known = ~hole
    left = hole.copy()
    for s in sizes:
        k = ndimage.gaussian_filter(known.astype(float), s)
        soft = np.stack([ndimage.gaussian_filter(np.where(known, img[..., c], 0), s) for c in range(3)], -1) / np.maximum(k, 1e-6)[..., None]
        go = left & (k > .12)
        out[go] = soft[go]
        left &= ~go
    out[left] = img[known].mean(0)
    return np.stack([np.where(hole, ndimage.gaussian_filter(out[..., c], 5), out[..., c]) for c in range(3)], -1)


def level(name, painted_hair):
    """The skin sheet as ratios to the man's own tone, with any painted hair taken off the scalp."""
    img = to_lin(np.asarray(Image.open(SRC / f'skins/textures/{name}.png').convert('RGB')).astype(np.float32) / 255)
    ratio = img / np.median(img[neck_ring], 0)
    ratio += (np.median(ratio[neck_ring], 0) * .97 - ratio) * ear_map[..., None] * .8
    x0, y0, x1, y1 = CROP
    spot = np.s_[y0:y1, x0:x1]
    hole = hair_map[spot] > (-.42 if painted_hair else -.2)
    head = fill(ratio[spot], hole | ~solid[spot])
    grain = ndimage.gaussian_filter(np.random.default_rng(3).normal(size=hole.shape), 1.4) * .06
    soft = ndimage.gaussian_filter(np.where(hole, 1.0, 0.0), 26)[..., None]
    soft = np.where(hole[..., None], 1, smoothstep(0, .5, soft))  # no line where the painted-over scalp meets the face
    wide = np.stack([ndimage.gaussian_filter(head[..., c], 30) for c in range(3)], -1)
    head = head + (wide - head) * soft * .8
    ratio[spot] = head * (1 + grain[..., None] * soft)
    ratio = np.where(drawn[..., None], ratio, 1)
    return np.clip(ratio * MID, 0, 1)


def save(img, name, size=None, quality=86):
    im = Image.fromarray(np.round(np.clip(to_srgb(img), 0, 1) * 255).astype('u1'))
    if size:
        im = im.resize(size, Image.LANCZOS)
    im.save(TEX / f'{name}.webp', quality=quality, method=4)


# ---- the sculpt's fine shape: slopes (red, green) and how open each spot is (blue). One hand, larger, stands for both.
RELIEF = np.asarray(Image.open(HERE / 'sculpt_relief.png').convert('RGB'))
HEAD_RELIEF = np.asarray(Image.open(HERE / 'head_relief.png').convert('RGB'))
HAND_FROM, HAND_TO, HAND_BY = (1160, 1636, 1574, 2032), (1351, 600), 1.68
ARM_AT = 1340, 255
OPENNESS = np.clip(1 + (RELIEF[..., 2:] / 255. - .75) * .8, .6, 1.08) ** np.array([.94, 1.02, 1.05])  # shade in the creases is warm
HEAD_OPENNESS = np.clip(1 + (HEAD_RELIEF[..., 2:] / 255. - .75) * .8, .65, 1.08) ** np.array([.94, 1.02, 1.05])
Image.fromarray(np.dstack([RELIEF[..., :2], np.full((2048, 2048), 255, 'u1')])).save(TEX / 'relief.webp', lossless=True, method=4)
Image.fromarray(np.dstack([HEAD_RELIEF[..., :2], np.full(HEAD_RELIEF.shape[:2], 255, 'u1')])).save(TEX / 'head_relief.webp', lossless=True, method=4)


def scanned(name):
    """Skin of a real man (README, "The scan"), as ratios to his own tone: for light skin on the left, for dark on the right."""
    a = np.asarray(Image.open(HERE / f'{name}.png')).astype(float) / 255
    a[..., :3] = a[..., :3] ** 2.2 * 3
    return np.split(a, 2, 1)


def with_head(crop_img, dark, when):
    """Blends Ten24's 16K facial skin chromophore ratios and AO hollows onto the head crop while preserving age wrinkles."""
    hs = scanned('head_skin')[dark]
    strength = .85 if when == 'old' else .92
    out = crop_img * (1.0 + (hs[..., :3] - 1.0) * hs[..., 3:] * strength)
    return np.clip(out * HEAD_OPENNESS, 0, 1)


def with_hand(img, dark):
    """Puts the scanned hand and forearms on the body sheet, and lays the sculpt's shade over all of it."""
    img, (x, y) = img.copy(), HAND_TO
    hand, arm = scanned('hand_skin')[dark] * MID, scanned('arm_skin')[dark]
    img[y:y + hand.shape[0], x:x + hand.shape[1]] = hand
    (h, w), (ax, ay) = arm.shape[:2], ARM_AT
    for x, a in ((ax, arm), (1574 - ax - w, arm[:, ::-1])):  # the other arm lies mirrored on the sheet
        img[ay:ay + h, x:x + w] += (a[..., :3] * MID - img[ay:ay + h, x:x + w]) * a[..., 3:]
    return np.clip(img * OPENNESS, 0, 1)


def skin_sheets(job):
    short, when = job
    img = level(f'{when}_{short}skinned_male_diffuse', short == 'dark' or when == 'old')
    x0, y0, x1, y1 = CROP
    save(with_head(img[y0:y1, x0:x1], short == 'dark', when), f'head_{short}_{ {"young": "young", "middleage": "mid", "old": "old"}[when] }')
    if when != 'middleage':
        save(with_hand(img, short == 'dark'), f'body_{short}_{when}')


from concurrent.futures import ThreadPoolExecutor  # noqa: E402

with ThreadPoolExecutor(4) as pool:
    list(pool.map(skin_sheets, [(a, b) for a in ('dark', 'light') for b in ('young', 'middleage', 'old')]))

for iris in ('brown', 'brownlight', 'blue', 'green', 'grey'):
    Image.open(SRC / f'eyes/materials/{iris}_eye.png').convert('RGB').resize((512, 512), Image.LANCZOS).save(TEX / f'eye_{iris}.webp', quality=88, method=4)
for i, b in enumerate(BROWS):
    Image.open(SRC / f'eyebrows/{b}/{b}.png').convert('RGBA').save(TEX / f'brows{i + 1}.webp', quality=88, method=4)
Image.open(SRC / 'eyelashes/eyelashes01/eyelashes01.png').convert('RGBA').resize((256, 256), Image.LANCZOS).save(TEX / 'lashes.webp', quality=88, method=4)
for h in HAIRS:
    im = Image.open(next((SRC / f'hair/{h}').glob('*diffuse.png'))).convert('RGBA').resize((1024, 1024), Image.LANCZOS)
    im.save(TEX / f'hair_{h}.webp', quality=84, method=4)
for name, im in zip(('', *(f'_{b}' for b in range(6))), shoe_sheets):
    im.save(TEX / f'shoes{name}.webp', quality=88, method=4)
print('textures', round(sum(f.stat().st_size for f in TEX.iterdir()) / 1e6, 2), 'MB')
