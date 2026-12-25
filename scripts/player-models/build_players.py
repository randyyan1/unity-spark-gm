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
from PIL import Image, ImageFilter
from scipy import ndimage
from scipy.spatial import cKDTree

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
builds = {k: mix(m, U) for k, m in GENES['builds'].items()}
shared = mix(GENES['shared'])
ancestry = {a: target(f'{MACRO}{a}-male-young') for a in ANCESTRY}

# The rest body everything is fitted on: a wing of mixed ancestry.
REST = BASE + shared + builds['wing'] + ancestry['african'] * .6 + ancestry['caucasian'] * .4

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
for k, v in builds.items():
    shapes['build:' + k] = v - builds['wing']
for a in ANCESTRY:
    shapes['ancestry:' + a] = ancestry[a] - (ancestry['african'] * .6 + ancestry['caucasian'] * .4)
    shapes['old:' + a] = aged('old', a)
    shapes['child:' + a] = aged('child', a)
for group in ('face', 'aged', 'mood'):
    for gene, sides in GENES[group].items():
        for side, sign in (('plus', '+'), ('minus', '-')):
            if side in sides:
                shapes[gene + sign] = mix(sides[side])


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
HEM = knee[1] + .62


def jersey_edge(p):
    """How far inside the jersey a point on the body is, in dm. Negative is bare skin."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    front = z > neck[2] + .15
    # Neckline: a scoop in front, shallow at the back.
    drop = np.where(front, 1.02, .3)
    top = neck[1] - .22
    r = np.sqrt((x / .82) ** 2 + (np.minimum(y - top, 0) / drop) ** 2)
    collar = np.where(y > top, x - .82, (r - 1) * .8)
    # Armholes: straight down from the strap, then out under the arm.
    pit = shoulder[1] - 1.55
    strap = 1.34
    t = np.clip((y - pit) / (shoulder[1] + .3 - pit), 0, 1)
    side = np.where(y > pit, strap + .62 * (1 - t) ** 2.6, 9)
    arm = np.where(y > pit, (side - x) * .95, 1)
    under = np.hypot(np.maximum(0, strap + .62 - x), pit - y)
    arm = np.where((y <= pit) & (x > 1.3), np.minimum(1, under), arm)
    return np.minimum(collar, arm)


def garment(name, keep, ease, rounds, hang):
    quads = suit_q[keep(REST)[suit_q].all(1)]
    used, inv = np.unique(quads, return_inverse=True)
    quads = inv.reshape(-1, 4)
    ref, w = direct(used)
    pos = REST[used]
    quads, ref, w, pos = refine(quads, ref, w, pos)
    e = edges_of(quads)
    base = (REST[ref] * w[..., None]).sum(1)
    pos = relax(pos, e, 4)
    n = normals(pos, quads_to_tris(quads))
    pos = pos + n * ease(pos)[:, None]
    pos = relax(pos, e, rounds)
    pos = hang(pos)
    return quads, ref, w, pos - base, pos


BODY = FV[in_group('body')]
body_tris = quads_to_tris(BODY)
import trimesh  # noqa: E402

skin_mesh = trimesh.Trimesh(REST, body_tris, process=False)
skin_n = normals(REST, body_tris)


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


def jersey_hang(p):
    p = p.copy()
    d = np.clip((shoulder[1] - 1.2 - p[:, 1]) / 3.2, 0, 1)
    # Loose at the ribs, then a little blouse over the waistband.
    blouse = np.exp(-((p[:, 1] - (WAIST + .52)) / .3) ** 2)
    tuck = smoothstep(WAIST + .3, WAIST + .08, p[:, 1])
    c = J['Hips'][2] + .1
    grow = 1 + .05 * d + .04 * blouse - .12 * tuck
    p[:, 0] *= grow
    p[:, 2] = c + (p[:, 2] - c) * (grow + .03 * d)
    return clear(p, .06)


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
        q[:, 0] = axis[:, 0] + out[:, 0] * np.where(inner, 1 + .14 * d, 1 + .44 * d)
        q[:, 2] = axis[:, 2] + out[:, 2] * (1 + .46 * d)
        p[mine] = q[mine]
    p[:, 0] = np.where(np.abs(p[:, 0]) < .02, 0, p[:, 0])
    return clear(p, .17)


def cloth_uv(pos, quads):
    """Front on the left half, back on the right, so a number stays flat."""
    fn = np.cross(pos[quads[:, 1]] - pos[quads[:, 0]], pos[quads[:, 3]] - pos[quads[:, 0]])
    mean_n = normals(pos, quads_to_tris(quads))
    back = fn[:, 2] < 0
    lo, hi = pos[:, 1].min(), pos[:, 1].max()
    corner, side = quads.ravel(), np.repeat(back, 4).astype(int)
    pairs, inv = np.unique(np.stack([corner, side], 1), axis=0, return_inverse=True)
    src, s = pairs[:, 0], pairs[:, 1]
    u = pos[src, 0] / 2.2 * .25
    uv = np.stack([np.where(s == 0, .25 + u, .75 - u), (pos[src, 1] - lo) / (hi - lo)], 1)
    return src, uv, inv.reshape(-1, 4), (lo, hi)


parts = []
q, ref, w, off, pos = garment('Jersey', lambda v: (v[:, 1] > WAIST - .9) & (v[:, 1] < neck[1] + .75) & (np.abs(v[:, 0]) < 2.75) & ~((np.abs(v[:, 0]) > 2.1) & (v[:, 1] < shoulder[1] - 2.2)),
                              lambda p: .05 + .16 * np.clip((shoulder[1] - .2 - p[:, 1]) / 2.6, 0, 1), 10, jersey_hang)
src, uv, q, _ = cloth_uv(pos, q)
edge = jersey_edge(pos)[src]
trim = lambda tris, edge: tris[(edge[tris] > -.02).any(1)]
parts.append(Part('Jersey', ref[src], w[src], off[src], uv, trim(quads_to_tris(q), edge), {'edge': edge * DM, 'waist': (pos[:, 1] - WAIST - .05)[src] * DM}))
q, ref, w, off, pos = garment('Shorts', lambda v: (v[:, 1] < WAIST + 1) & (v[:, 1] > HEM - .9) & (np.abs(v[:, 0]) < 3.2),
                              lambda p: .1 + .06 * np.clip((hip[1] - p[:, 1]) / 2, 0, 1), 14, shorts_hang)
src, uv, q, _ = cloth_uv(pos, q)
edge = np.minimum(WAIST + .12 - pos[:, 1], pos[:, 1] - HEM)[src]
parts.append(Part('Shorts', ref[src], w[src], off[src], uv, trim(quads_to_tris(q), edge), {'edge': edge * DM, 'waist': (WAIST + .12 - pos[:, 1])[src] * DM}))

shoes, shoe_hides = proxy('clothes/shoes05', 'shoes05', None)
shoes.name = 'Shoes'
at = shoes.at(REST)
shoes.off = shoes.off + normals(at, shoes.tris) * (.05 * smoothstep(J['FootL'][1] + .2, J['FootL'][1] + .7, at[:, 1]))[:, None]  # socks clear the shin

# ---- skin ---------------------------------------------------------------------
inside = jersey_edge(REST)
covered = (REST[:, 1] < neck[1] + .4) & (REST[:, 1] > WAIST) & (inside > .35) & (np.abs(REST[:, 0]) < 2.4) & (BW[:, [ix['ArmL'], ix['ArmR'], ix['ForearmL'], ix['ForearmR']]].sum(1) < .35)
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


# Outlines in dm from the eye line, seen from the side (Z forward, Y up).
HAIR = [(2.6, .75), (1.56, .73), (1.43, .62), (1.32, .36), (1.25, .1), (1.13, -.12), (1.07, -.38), (.89, -.4), (.8, -.08), (.72, .13), (.5, .2),
        (.28, .1), (.2, -.2), (.2, -.42), (.02, -.6), (-.25, -.72), (-.9, -.76), (-3, -.76), (-3, 4), (2.6, 4)]
BEARD = [(1.1, -.2), (.9, -.2), (.8, -.7), (.76, -1.0), (.98, -1.38), (1.25, -1.58), (1.6, -1.72), (2.6, -1.8), (2.6, -.52), (1.9, -.52), (1.62, -.62), (1.36, -.7), (1.15, -.52)]
hair_edge = polygon(HAIR, Z, Y)
ear = smoothstep(.04, .07, np.linalg.norm(target('ears/*-ear-scale-incr'), axis=1))
ear_skin = ear * smoothstep(.68, .76, X) * smoothstep(.3, .1, Y)  # where the sheets are evened out
ear = ear * smoothstep(.76, .82, X) * smoothstep(.15, .05, Y)  # where no hair may grow
hair_edge = np.where(ear > .05, np.minimum(hair_edge, -.06), hair_edge)
lips = 1 - np.sqrt((X / .36) ** 2 + ((Y + .85) / np.where(Y > -.85, .115, .135)) ** 2)
off_lips = -lips * .15
beard_edge = np.minimum(polygon(BEARD, Z, Y), np.where(Z > 1.2, off_lips, 9))
# A ring round the mouth: the moustache is its top, the goatee the rest.
ring = (1 - ((X / .5) ** 3 + (np.abs(Y + 1.12) / .6) ** 3) ** (1 / 3)) * .5
goatee = np.minimum.reduce([ring, -.74 - Y, (Z - 1.2) * .8, off_lips])
stache = np.minimum.reduce([ring, -.54 - .1 * smoothstep(.15, .45, X) - Y, Y + .98, (Z - 1.25) * .8, off_lips])
recede = smoothstep(.15, .62, X) * .75 + .35
recede = recede * smoothstep(.3, .65, Y) * smoothstep(-.6, .3, Z)
crown = np.exp(-((X / .62) ** 2 + ((Z + .55) / .62) ** 2)) * (Y > .8)
# How far under the uniform a point of skin is, for the soft shade along its edges.
arms = BW[:, [ix[n + s] for n in ('Forearm', 'Hand', 'Fingers', 'Arm') for s in 'LR']].sum(1) > .5
cloth_edge = np.where(REST[:, 1] > WAIST, np.where(arms & (REST[:, 1] < shoulder[1] - 1.2), -1, jersey_edge(REST)), np.where(arms, -1, REST[:, 1] - HEM))
cloth_edge = np.where(REST[:, 1] > J['Head'][1] - .1, -1, cloth_edge)
# Clippers go closer to the skin towards the ears and nape.
fade = smoothstep(.15, 1.25, Y + .12 * smoothstep(0, -1, Z))
# Ears shade themselves less than the rays say, because light passes through them.
ao = np.maximum(ao, .8 * ear)
FIELDS = {'hair': hair_edge * DM, 'recede': recede, 'crown': crown, 'fade': fade, 'beard': beard_edge * DM, 'goatee': goatee * DM, 'stache': stache * DM, 'ao': ao,
          'jersey': cloth_edge * DM}
SKIN_EXTRA = ['hair', 'recede', 'crown', 'fade', 'beard', 'goatee', 'stache', 'ao', 'jersey']


def curve(quads, ref, w, pos, nrm):
    """One round of refining that also rounds the surface off, so a head stays round at the edges."""
    q2, r2, w2, p2 = refine(quads, ref, w, pos)
    flat = p2.copy()
    n2 = np.zeros_like(p2)
    n2[:len(pos)] = nrm
    # New points lean out along the bend between their neighbours.
    link = {}
    for a, ab, m, da in q2:
        link.setdefault(ab, set()).add(a)
        link.setdefault(da, set()).add(a)
        link.setdefault(m, set()).add(a)
    for i in range(len(pos), len(p2)):
        near = [j for j in link.get(i, ()) if j < len(pos)]
        if len(near) > 1:
            bend = np.mean([(pos[j] - flat[i]) @ nrm[j] * nrm[j] for j in near], 0)
            p2[i] = flat[i] + bend * .5
    return q2, r2, w2, p2


def patch(name, select, rounds, extra):
    quads = BODY[select[BODY].all(1)]
    used, inv = np.unique(quads, return_inverse=True)
    quads = inv.reshape(-1, 4)
    ref, w = direct(used)
    pos, nrm = REST[used], skin_n[used]
    fields = np.stack([FIELDS[k] for k in extra], 1)
    uv_of = np.zeros((NV, 2))
    uv_of[FV[in_group('body')].ravel()] = UV[FUV[in_group('body')].ravel()]
    for _ in range(rounds):
        quads, ref, w, pos = curve(quads, ref, w, pos, nrm)
        nrm = normals(pos, quads_to_tris(quads))
    base = (REST[ref] * w[..., None]).sum(1)
    at = lambda f: (f[ref] * w[..., None]).sum(1)
    f = at(fields)
    return Part(name, ref, w, pos - base, at(uv_of), quads_to_tris(quads), {k: f[:, i] for i, k in enumerate(extra)}, 'Head')


# A finer scalp, which also carries the layers that short hair is drawn with. The texture seam runs down the back of the head,
# so points there keep to one side of it.
scalp = patch('Scalp', (hair_edge > -.28) & (Y > -1.2), 1, SKIN_EXTRA)
chin = patch('Chin', (beard_edge > -.12) & (Y < 0), 1, SKIN_EXTRA)

parts = [Part('Skin', ref, w, np.zeros((len(src), 3)), uv, tris, {k: FIELDS[k][src] for k in SKIN_EXTRA}), scalp, chin, *parts, shoes]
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
    head = fill(ratio[spot], hole | ~drawn[spot])
    grain = ndimage.gaussian_filter(np.random.default_rng(3).normal(size=hole.shape), 1.4) * .06
    ratio[spot] = np.where(hole[..., None], head * (1 + grain[..., None]), head)
    ratio = np.where(drawn[..., None], ratio, 1)
    return np.clip(ratio * MID, 0, 1)


def save(img, name, size=None, quality=86):
    im = Image.fromarray(np.round(np.clip(to_srgb(img), 0, 1) * 255).astype('u1'))
    if size:
        im = im.resize(size, Image.LANCZOS)
    im.save(TEX / f'{name}.webp', quality=quality, method=4)


def skin_sheets(job):
    short, when = job
    img = level(f'{when}_{short}skinned_male_diffuse', short == 'dark' or when == 'old')
    x0, y0, x1, y1 = CROP
    save(img[y0:y1, x0:x1], f'head_{short}_{ {"young": "young", "middleage": "mid", "old": "old"}[when] }')
    if when != 'middleage':
        save(img, f'body_{short}_{when}', (1024, 1024))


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
grey = Image.open(SRC / 'clothes/shoes05/shoes05_diffuse.png').convert('L').resize((512, 512), Image.LANCZOS).filter(ImageFilter.MaxFilter(25)).filter(ImageFilter.MinFilter(25)).filter(ImageFilter.MedianFilter(9)).point(lambda v: 255 * min(1, max(0, v / 255 - .12) * 2) ** .8)
grey.convert('RGB').save(TEX / 'shoes.webp', quality=86, method=4)
print('textures', round(sum(f.stat().st_size for f in TEX.iterdir()) / 1e6, 2), 'MB')
