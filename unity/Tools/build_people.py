"""Builds the players' own faces, ages and hair for the match, from the same body the menus use.

    python3 build_people.py <MakeHuman 1.2.0 data folder> <Assets/Match/Resources>

Runs scripts/player-models/build_players.py for the body and its shapes, and ties the kit and the coach's wardrobe to that
body, so everything a person wears follows him. Writes people.bytes, which Assets/Match/Show/People.cs reads, and pictures.
Metres, left-handed, Y up, facing +Z, feet on the floor.
"""
import json
import runpy
import shutil
import struct
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy import sparse
from PIL import Image, ImageFilter
from scipy.spatial import cKDTree

SRC, RES = Path(sys.argv[1]), Path(sys.argv[2])
MODELS = Path(__file__).resolve().parents[2] / 'scripts/player-models/build_players.py'
work = tempfile.mkdtemp()
sys.argv = [str(MODELS), str(SRC), work]
G = runpy.run_path(str(MODELS))
REST, BW, J, FV, FUV, UV, BODY, FIELDS, Part, DM, NV = (G[k] for k in ('REST', 'BW', 'J', 'FV', 'FUV', 'UV', 'BODY', 'FIELDS', 'Part', 'DM', 'NV'))
ix, in_group, split, direct, PLAIN = G['ix'], G['in_group'], G['split'], G['direct'], G['PLAIN']
menu = {p.name: p for p in G['parts']}

# ---- the kit and suit already in the match ------------------------------------------
d = (RES / 'bodies.bytes').read_bytes()
nb, nv, np_ = struct.unpack_from('<HHH', d, 8)
at = 14


def word():
    global at
    n = d[at]
    at += n + 1
    return d[at - n:at].decode()


def take(kind, n):
    global at
    a = np.frombuffer(d, kind, n, at)
    at += a.nbytes
    return a


for _ in range(nb):
    word()
    at += 2
names, hips = [], []
for _ in range(nv):
    names.append(word())
    take('<f4', 1)
    take('<f4', nb * 6)
WING = names.index('wing')
worn = {}
for _ in range(np_):
    name = word()
    n, t = struct.unpack_from('<HI', d, at)
    at += 6
    p = {'uv': take('<f4', n * 2).reshape(-1, 2), 'bones': take('u1', n * 4).reshape(-1, 4), 'weights': take('u1', n * 4).reshape(-1, 4), 'tris': take('<u2', t).reshape(-1, 3)}
    for k in range(nv):
        q = take('<f4', n * 6).reshape(2, -1, 3)
        if k == WING:
            p['pos'] = q[0]
    worn[name] = p

# From the menus' space to the match's: X mirrored, floor under the shoes, hips at the origin.
FLOOR = np.array([0, menu['Shoes'].at(REST)[:, 1].min() - 0, J['Hips'][2]])
# bodies.bytes put its own floor under the shoes as they were fitted there, so line the two up by the shoes themselves.
shoe = worn['Shoes']['pos'] / DM * [-1, 1, 1] + FLOOR
plain = G['proxy']('clothes/shoes05', 'shoes05', None)[0].at(PLAIN)
FLOOR = FLOOR + (plain.mean(0) - shoe.mean(0)) * [0, 1, 1]
flip = np.array([-1, 1, 1])
into = lambda p: (p - FLOOR) * DM * flip
back = lambda p: p / DM * flip + FLOOR
print('kit lines up to', round(np.abs(back(worn['Shoes']['pos']) - plain).max() * 100, 2), 'mm')

body_ids = np.unique(BODY)
tree = cKDTree(PLAIN[body_ids])  # the kit in bodies.bytes was made round open hands and an untrained body


# ---- skin: fine up close, and the light mesh from far away -----------------------------
SKIN = G['SKIN_EXTRA'][:-1]
W, H = 2048, 1024                       # the picture: the head on its side at full size, the whole sheet small beside it
X0, Y0, X1, Y1 = G['CROP']
HEAD_W, HEAD_H = Y1 - Y0, X1 - X0       # 1408 by 752
SIDE = W - HEAD_W


HAND_AT, HAND_BY = (HEAD_W + 4, SIDE + 2), .96   # one hand at nearly full size below the body, for both of his
PALM = {i for i in np.where(BW[:, [ix[n + s] for n in ('Hand', 'Fingers') for s in 'LR']].sum(1) > .02)[0]}


def sheet(uv, tris, src):
    """Moves texture places onto the new picture. Corners shared by two parts of it are doubled."""
    px = np.stack([uv[:, 0] * 2048, (1 - uv[:, 1]) * 2048], 1)
    inside = (px[:, 0] >= X0 - .5) & (px[:, 1] >= Y0 - .5) & (px[:, 1] <= Y1 + .5)
    head = inside[tris].all(1)
    grip = (np.isin(src, list(PALM)) & (px[:, 1] > 1610) & (px[:, 0] > 680) & (px[:, 0] < 1600))[tris].all(1)
    head &= ~grip  # the middle of the left palm lies inside the head's part of the sheet
    key = tris + len(uv) * (head + 2 * grip)[:, None]
    uniq, inv = np.unique(key, return_inverse=True)
    src, on_head, on_hand = uniq % len(uv), uniq // len(uv) == 1, uniq // len(uv) == 2
    q = px[src]
    left = np.where(q[:, :1] < 1150, [[2302.8, 0]] + q * [-1, 1], q)
    a = np.where(on_head[:, None], np.stack([q[:, 1] - Y0, HEAD_H - (q[:, 0] - X0)], 1), np.stack([HEAD_W + 2 + q[:, 0] / 2048 * (SIDE - 4), 2 + q[:, 1] / 2048 * (SIDE - 4)], 1))
    a = np.where(on_hand[:, None], (left - G['HAND_FROM'][:2]) * HAND_BY + HAND_AT, a)
    return src, np.stack([a[:, 0] / W, 1 - a[:, 1] / H], 1), inv.reshape(-1, 3)


shoulder, hip, knee, neck, foot = J['ArmL'], J['ThighL'], J['ShinL'], J['Neck'], J['FootL']
of = lambda v, *names_: v[:, [ix[n + s] for n in names_ for s in 'LR']].sum(1)


def skin(name, keep):
    quads = in_group('body') & keep[FV].any(1)
    src, uv, tris = split(FV[quads], FUV[quads], UV)
    more, uv, tris = sheet(uv, tris, src)
    src = src[more]
    ref, w = direct(src)
    off = np.zeros((len(src), 3))
    if name == 'Skin':  # under the uniform he makes room for it
        off = -G['skin_n'][src] * (.14 * G['smoothstep'](-.02, .3, FIELDS['jersey'][src] / DM))[:, None]
    return Part(name, ref, w, off, uv, tris, {k: FIELDS[k][src] for k in SKIN})


# Under a lifted arm the armhole gapes, so there is skin a hand's breadth further in than the menus need.
bare = ~G['covered'] | ((REST[:, 1] > shoulder[1] - 2.6) & (REST[:, 1] < neck[1] + .4) & (np.abs(REST[:, 0]) > .9) & (G['inside'] < 1.2))
suited = ((REST[:, 1] > neck[1] - .75) & (np.abs(REST[:, 0]) < .8)) | (REST[:, 1] > neck[1] + .2) | (of(BW, 'Hand', 'Fingers') > .3)
suited |= (REST[:, 1] > neck[1] - 1.9) & (np.abs(REST[:, 0]) < .75) & (REST[:, 2] > neck[2])  # an open shirt shows the top of the chest
suited &= REST[:, 1] > 0


def kit(name):
    """The menus' kit, whose edges are cut by distance instead of by its triangles. Printed the way the match prints it."""
    p = menu[name]
    q = Part(name, p.ref, p.w, p.off, p.uv.copy(), p.tris, dict(p.extra))
    q.extra = {k: p.extra[k] for k in ('edge', 'waist', 'seam', 'shade')}
    if name == 'Jersey':
        old, pos = worn['Jersey']['pos'], into(p.flat)  # laid flat, so the print creases with the cloth
        wide, lo, hi = np.abs(old[:, 0]).max(), old[:, 1].min(), old[:, 1].max()
        front = p.uv[:, 0] < .5
        # A little narrower than the cloth it is printed on, so long names clear the straps and two figures clear the side stripes.
        across = np.where(front, np.clip(.25 - pos[:, 0] / wide * .27, 0, .5), np.clip(.75 + pos[:, 0] / wide * .32, .5, 1))
        q.uv = np.stack([across, (pos[:, 1] - lo) / (hi - lo)], 1)
        # Under the arm the cloth hangs from the chest. Held by the arm it stood out like a shelf as soon as he reached up.
        ids = [ix[n + s] for n in ('Arm', 'Clavicle') for s in 'LR']
        loose = (np.clip((shoulder[1] - .3 - p.at(REST)[:, 1]) / .6, 0, 1) * .65)[:, None]
        q.bones = p.bones.copy()
        give = q.bones[:, ids] * loose
        q.bones[:, ids] -= give
        q.bones[:, ix['Chest']] += give.sum(1)
    else:
        # The waist stays as it was tied, or the jersey tucked into it would come through.
        below = p.at(REST)[:, 1].max() - p.at(REST)[:, 1]
        print('shorts from', round(float(p.at(REST)[:, 1].min()), 2), 'to', round(float(p.at(REST)[:, 1].max()), 2))
        q.bones = eased(p.at(REST), p.tris, q.bones, np.clip((below - .7) / .8, 0, 1))
        q.off = q.off + opened(p.at(REST), p.tris, np.clip((below - .7) / .8, 0, 1)) - p.at(REST)
    return q


def pressed(p, legs=None):
    """Lets the suit's legs fall straight from the thigh to the shoe, as press() in src/figure/wardrobe.js does in the menus."""
    rest = p.at(REST) * DM
    pos, low = rest.copy(), (rest[:, 1] < .05) & (True if legs is None else legs)
    step = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
    for side in (-1, 1):
        leg = low & (rest[:, 0] * side > 0)
        ring = []
        for y in (-.06, -.7):
            q = rest[leg & (np.abs(rest[:, 1] - y) < .035)]
            ring.append(np.array([(q[:, 0].min() + q[:, 0].max()) / 2, (q[:, 2].min() + q[:, 2].max()) / 2, np.ptp(q[:, 0]) / 2, np.ptp(q[:, 2]) / 2]))
        ring[0][2] *= .94
        ring[1][2] = max(ring[1][2] * 1.06, ring[0][2] * .76)
        ring[1][3] = max(ring[1][3], ring[1][2] * 1.3)
        x, y, z = rest[leg].T
        t = np.minimum(1.06, (-.06 - y) / .64)[:, None]
        cx, cz, hx, hz = (ring[0] * (1 - t) + ring[1] * t).T
        a = np.arctan2((x - cx) / hx, (z - cz) / hz)
        front, behind, instep = np.exp(-(a / .3) ** 2), np.exp(-((np.pi - np.abs(a)) / .3) ** 2), np.maximum(0, np.cos(a))
        fold = instep * (.009 * np.exp(-((y + .635) / .03) ** 2) - .006 * np.exp(-((y + .68) / .018) ** 2))
        free = step(.05, -.17, y)
        pos[leg, 0] = x + (cx + np.sin(a) * hx - x) * free
        pos[leg, 2] = z + (cz + np.cos(a) * hz + .007 * front - .005 * behind + fold - z) * free
    p.off = p.off + (pos - rest) / DM
    print('suit legs moved by up to', round(float(np.abs(pos - rest).max()) * 1000), 'mm')
    return p


def wardrobe():
    """The coach's clothes from the menus (scripts/player-models/build_wardrobe.py): jacket, trousers, shirt with slacks, club top."""
    d = (MODELS.parents[2] / 'data/players/wardrobe.bin').read_bytes()
    size, = struct.unpack_from('<I', d, 8)
    head, base = json.loads(d[12:12 + size]), 12 + size
    assert head['bones'] == list(G['NAMES'])
    out = {}
    for p in head['parts']:
        read = lambda key, kind, wide: np.frombuffer(d, kind, p[key][1], base + p[key][0]).reshape(-1, wide)
        pos = read('pos', '<f4', 3) / DM
        far, i = tree.query(pos, 4)
        w = 1 / (far + .02) ** 2
        w /= w.sum(1, keepdims=True)
        ref = body_ids[i]
        q = Part(p['name'], ref, w, pos - (PLAIN[ref] * w[..., None]).sum(1), read('uv', '<f4', 2), read('tris', '<u2', 3).astype(int), {'region': read('region', 'u1', 1)[:, 0].astype(float)})
        q.packed = (read('bones', 'u1', 4), read('weights', 'u1', 4))
        out[p['name']] = q
    return out


def eased(pos, tris, bones, free):
    """Shares the pull of the two legs across the middle of the shorts, or the cloth crumples there in a deep crouch."""
    _, same = np.unique(np.round(pos, 4), axis=0, return_inverse=True)
    same = same.ravel()
    n = same.max() + 1
    a, b = same[tris].ravel(), same[np.roll(tris, 1, 1)].ravel()
    link = sparse.coo_matrix((np.ones(len(a) * 2), (np.r_[a, b], np.r_[b, a])), (n, n)).tocsr()
    link = sparse.diags(1 / np.asarray(link.sum(1)).ravel()) @ link
    first = np.unique(same, return_index=True)[1]
    out, near = bones[first], (np.exp(-(pos[first, 0] / .9) ** 2) * free[first])[:, None]
    for _ in range(200):
        out = out + (link @ out - out) * near * .8
    left, right = (G['NAMES'].index(n) for n in ('ThighL', 'ThighR'))
    share = np.clip(pos[first, 0] / 1.0 + .5, 0, 1)
    both = out[:, left] + out[:, right]
    out[:, left], out[:, right] = both * share, both * (1 - share)
    return out[same]


def opened(pos, tris, free):
    """Takes the crumple out from between the legs, which shows as soon as a leg is lifted."""
    spots, first, same = np.unique(np.round(pos, 4), axis=0, return_index=True, return_inverse=True)
    same = same.ravel()
    a, b = same[tris].ravel(), same[np.roll(tris, 1, 1)].ravel()
    link = sparse.coo_matrix((np.ones(len(a) * 2), (np.r_[a, b], np.r_[b, a])), (len(spots),) * 2).tocsr()
    link = sparse.diags(1 / np.asarray(link.sum(1)).ravel()) @ link
    fork = spots[np.abs(spots[:, 0]) < .12][:, 1].min()
    rise = spots[:, 1] - fork
    near = (np.exp(-(spots[:, 0] / .4) ** 2) * np.clip((rise + .9) / .9, 0, 1) * free[first])[:, None]
    out = spots
    for _ in range(150):
        out = out + (link @ out - out) * near
    print('shorts opened by', round(float(np.linalg.norm(out - spots, axis=1).max()) * 100), 'mm at', round(float(fork), 2))
    return out[same]


def coarse(name, select):
    """The body's own points under the hair or the beard. Many layers are grown from them, so they stay few."""
    used, inv = np.unique(BODY[select[BODY].all(1)], return_inverse=True)
    ref, w = direct(used)
    q = inv.reshape(-1, 4)
    return Part(name, ref, w, np.zeros((len(used), 3)), np.zeros((len(used), 2)), np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]), {k: FIELDS[k][used] for k in SKIN})


clothes = wardrobe()
for name in ('Trousers', 'Shirt'):
    pressed(clothes[name], clothes[name].extra['region'] > 0)
hair_edge, beard_edge, X, Y = G['hair_edge'], G['beard_edge'], G['X'], G['Y']
parts = [skin('Skin', bare), skin('SkinHands', suited),
         coarse('Scalp', (hair_edge > -.28) & (Y > -1.2)), coarse('Chin', (beard_edge > -.16) & (Y < .4)), menu['Eyes'],
         kit('Jersey'), kit('Shorts'), menu['Shoes'], *clothes.values()]

# ---- brows, lashes and longer hair, on one picture -----------------------------------
TEX = Path(work) / 'textures'
card = Image.new('RGBA', (1024, 1024))
spots = {'Hair_short01': (0, 0, 512, 512), 'Hair_short04': (512, 0, 1024, 512), 'Lashes': (768, 896, 1024, 1024)}
for i in range(6):
    spots[f'Brows{i + 1}'] = (i % 3 * 256, 512 + i // 3 * 256, i % 3 * 256 + 256, 768 + i // 3 * 256)
for name, box in spots.items():
    p = menu[name]
    size = (box[2] - box[0], box[3] - box[1])
    im = Image.open(TEX / {'Lashes': 'lashes.webp'}.get(name, name.lower() + '.webp')).convert('RGBA')
    u0, v0 = p.uv.min(0)
    u1, v1 = p.uv.max(0)
    whole = name.startswith('Hair')
    if whole:
        u0, v0, u1, v1 = 0, 0, 1, 1
    crop = im.crop((int(u0 * im.width), int((1 - v1) * im.height), int(np.ceil(u1 * im.width)), int(np.ceil((1 - v0) * im.height))))
    inner = crop.resize((size[0] - 8, size[1] - 8), Image.LANCZOS)
    a = inner.getchannel('A')
    if name.startswith('Brows'):
        a = Image.fromarray(np.maximum(np.asarray(a), np.asarray(a.filter(ImageFilter.MaxFilter(5))) * .9).astype('u1'))
    inner = Image.merge('RGB', inner.split()[:3])
    # Colour runs on past the strands, so their edges do not darken with distance.
    solid = np.asarray(inner).astype(float)[np.asarray(a) > 128].mean(0)
    paper = Image.new('RGB', inner.size, tuple(int(c) for c in solid))
    paper.paste(inner, mask=a)
    paper.putalpha(a)
    blank = Image.new('RGBA', size, tuple(int(c) for c in solid) + (0,))
    blank.paste(paper, (4, 4))
    card.paste(blank, box[:2])
    uv = np.stack([(p.uv[:, 0] - u0) / (u1 - u0), (p.uv[:, 1] - v0) / (v1 - v0)], 1)
    px = np.stack([box[0] + 4 + uv[:, 0] * (size[0] - 8), box[1] + 4 + (1 - uv[:, 1]) * (size[1] - 8)], 1)
    parts.append(Part(name, p.ref, p.w, p.off, np.stack([px[:, 0] / 1024, 1 - px[:, 1] / 1024], 1), p.tris, None, 'Head'))

# ---- write ---------------------------------------------------------------------------
joint_ids = [np.array(G['rig']['joints'][b[3]]) for b in G['BONES']]
need = np.unique(np.concatenate([p.ref[p.w != 0] for p in parts] + joint_ids))
place = np.zeros(NV, int)
place[need] = np.arange(len(need))
text = lambda s: struct.pack('<B', len(s)) + s.encode()
shapes = {}
for k, v in G['shapes'].items():
    v = v[need] * DM * flip
    ids = np.where(np.abs(v).max(1) > 6e-5)[0]
    if len(ids):
        shapes[k] = (ids, v[ids])
out = [b'BMPEOP1\0', struct.pack('<HHHH', len(need), len(joint_ids), len(shapes), len(parts)), into(REST[need]).astype('<f4').tobytes()]
for ids in joint_ids:
    out += [struct.pack('<B', len(ids)), place[ids].astype('<u2').tobytes()]
for k, (ids, v) in shapes.items():
    step = np.abs(v).max() / 32767
    out += [text(k), struct.pack('<fH', step, len(ids)), ids.astype('<u2').tobytes(), np.round(v / step).astype('<i2').tobytes()]
for p in parts:
    if hasattr(p, 'packed'):
        bones, weights = p.packed
    else:
        bones = np.argsort(-p.bones, 1)[:, :4]
        weights = np.take_along_axis(p.bones, bones, 1)
        weights = np.round(weights / np.maximum(weights.sum(1, keepdims=True), 1e-9) * 255).astype(int)
        weights[:, 0] += 255 - weights.sum(1)
    n = len(p.uv)
    assert n < 65536
    ref = np.where(p.w != 0, place[p.ref], place[p.ref[:, :1]])
    out += [text(p.name), struct.pack('<HI', n, p.tris.size), p.uv.astype('<f4').tobytes(), bones.astype('u1').tobytes(), weights.astype('u1').tobytes(),
            p.tris[:, [0, 2, 1]].astype('<u2').tobytes(), ref.astype('<u2').tobytes(), p.w.astype('<f4').tobytes(), (p.off * DM * flip).astype('<f4').tobytes(), struct.pack('<B', len(p.extra))]
    for k in p.extra:
        v = p.extra[k]
        step = max(np.abs(v).max(), 1e-6) / 32767
        out += [struct.pack('<f', step), np.round(v / step).astype('<i2').tobytes()]
    print(f'{p.name:14s}{n:6d} points{len(p.tris):6d} triangles')
(RES / 'people.bytes').write_bytes(b''.join(out))
print('people.bytes', round(sum(map(len, out)) / 1e6, 2), 'MB,', len(shapes), 'shapes,', len(need), 'body points')

PIC = RES / 'Textures'
# Amounts, not colours: shade, how much of the second colour, how much of the white sole.
Image.open(TEX / 'shoes.webp').convert('RGB').transpose(Image.FLIP_TOP_BOTTOM).save(PIC / 'people_shoe.png')
card.save(PIC / 'people_hair.png')


def faces():
    """Where each spot of the head's picture lies on the face at rest, in metres."""
    from scipy.interpolate import LinearNDInterpolator
    p = parts[0]
    px = np.stack([p.uv[:, 0] * W, (1 - p.uv[:, 1]) * H], 1)
    on = px[:, 0] < HEAD_W
    gx, gy = np.meshgrid(np.arange(HEAD_W) + .5, np.arange(HEAD_H) + .5)
    pos = p.at(REST)
    return np.nan_to_num(LinearNDInterpolator(px[on], np.hstack([pos * DM, G['normals'](pos, p.tris)[:, 1:2]])[on])(gx, gy), nan=-9)


def zones(page, at, pale):
    """Every face has its own regions: blood in the cheeks, nose and ears, a yellower brow, darker lids, and lips. The
    same places and colours as skin() in src/figure/figureMaterials.js. Painted here, so they cost the match nothing."""
    f = np.stack([np.abs(at[..., 0]), at[..., 1], at[..., 2]], -1)
    spot = lambda c, r: np.exp(-(((f - c) / r) ** 2).sum(-1))
    step = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
    much = np.minimum(1, spot([.05, 1.194, .155], [.022, .018, .03]) + spot([0, 1.19, .2], [.019, .013, .02]) + .9 * step(.08, .092, f[..., 0]) * step(1.15, 1.17, f[..., 1]) * step(1.27, 1.25, f[..., 1]))
    brow = step(1.25, 1.275, f[..., 1]) * step(.07, .03, f[..., 0]) * step(.1, .15, f[..., 2])
    lids = spot([.034, 1.237, .165], [.021, .014, .03])
    mix = lambda colour, k: 1 + (np.array(colour) - 1) * k[..., None]
    tint = mix([1.03, .86, .84], much) * mix([1.05, 1.035, .97], brow) * mix([.88, .78, .78] if pale else [.74, .70, .72], lids)
    lips = .75 * step(1.25, .7, np.hypot(f[..., 0] / .0265, (f[..., 1] - 1.1525 - .002 * np.cos(f[..., 0] * 180)) / .0115)) * (f[..., 2] > .15)
    mouth = np.array([.80, .56, .55] if pale else [.62, .46, .46]) * (1 + (np.array([1.35, 1.2, 1.2]) - 1) * step(1.1545, 1.149, f[..., 1])[..., None])
    power = 1 / (1.3 if pale else .85)          # the shader raises the picture to this contrast
    a = np.asarray(page).astype(float) / 255
    lin = np.where(a < .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)
    head = lin[:HEAD_H, :HEAD_W] * tint ** power
    lin[:HEAD_H, :HEAD_W] = head + (.4 * mouth ** power * (.8 + .2 * head / .4) - head) * lips[..., None]
    # The top of the lower lip lies in the shade of the upper one; lit like open skin it showed as a white line.
    lin[:HEAD_H, :HEAD_W] *= 1 - .85 * (step(.2, .5, at[..., 3]) * (lips > 0) * step(1.16, 1.157, f[..., 1]))[..., None]
    a = np.where(lin < .0031308, lin * 12.92, 1.055 * np.maximum(lin, 1e-6) ** (1 / 2.4) - .055)
    return Image.fromarray(np.round(np.clip(a, 0, 1) * 255).astype('u1'))


where = faces()
for tone in ('dark', 'light'):
    for age in ('young', 'old'):
        page = Image.new('RGB', (W, H), (170, 170, 170))
        head = Image.open(TEX / f'head_{tone}_{age}.webp').convert('RGB').resize((X1 - X0, Y1 - Y0), Image.LANCZOS)
        page.paste(head.transpose(Image.ROTATE_90), (0, 0))
        page.paste(Image.open(TEX / f'body_{tone}_{age}.webp').convert('RGB').resize((SIDE, SIDE), Image.LANCZOS), (HEAD_W, 0))
        hand = Image.open(TEX / f'body_{tone}_{age}.webp').convert('RGB')
        (hx, hy), by, (x0, y0, x1, y1) = G['HAND_TO'], G['HAND_BY'], G['HAND_FROM']
        spot = (hx, hy, hx + (x1 - x0) * by, hy + (y1 - y0) * by)
        page.paste(hand.resize((round((x1 - x0) * HAND_BY), round((y1 - y0) * HAND_BY)), Image.LANCZOS, box=spot), HAND_AT)
        zones(page, where, tone == 'light').save(PIC / f'people_{tone}_{age}.jpg', quality=90)
shutil.copyfile(MODELS.parent / 'sculpt_relief.png', PIC / 'people_relief.png')
shutil.copyfile(MODELS.parent / 'head_relief.png', PIC / 'people_head_relief.png')
for name in ('suit', 'shirt', 'zip'):  # amounts, not colours: shade, tie, shirt
    Image.open(MODELS.parents[2] / f'data/players/textures/wear_{name}.webp').convert('RGB').save(PIC / f'people_wear_{name}.png')
for iris in ('brown', 'brownlight', 'blue', 'green', 'grey'):
    Image.open(TEX / f'eye_{iris}.webp').convert('RGB').resize((256, 256), Image.LANCZOS).save(PIC / f'people_eye_{iris}.jpg', quality=92)
