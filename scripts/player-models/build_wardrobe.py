"""Builds the clothes the coach can wear from MakeHuman's CC0 suit, shirt, jumper and shoes.

    pip install numpy scipy pillow trimesh embreex
    python3 build_wardrobe.py <MakeHuman 1.2.0 data folder> <out folder, normally ../../data/players>

Writes wardrobe.bin and textures/wear_*.webp. The clothes are saved where they sit on the plain body at rest. The game ties
them to the body when it loads (src/figure/wardrobe.js), so players.bin can be rebuilt without rebuilding these.

Every picture holds: red, how light this spot is against the cloth's own colour (half is the same); green, the tie or
the zip; blue, the shirt under a jacket. The game puts the colours in.
"""
import json
import runpy
import struct
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
MODELS = Path(__file__).with_name('build_players.py')
sys.argv = [str(MODELS), str(SRC), tempfile.mkdtemp()]
G = runpy.run_path(str(MODELS))
REST, BW, J, NAMES, DM = (G[k] for k in ('REST', 'BW', 'J', 'NAMES', 'DM'))
REST = REST + G['shapes']['build:plain']  # a coach is not built like his players, so his clothes are cut for a plain man
proxy, refine, normals, split = (G[k] for k in ('proxy', 'refine', 'normals', 'split'))
to_tris = G['quads_to_tris']


class Cloth:
    """One MakeHuman garment as four-cornered faces, with places on the picture kept apart from places in space."""

    def __init__(self, name):
        part, _ = proxy(f'clothes/{name}', name, None)
        n = np.load(SRC / 'clothes' / name / f'{name}.npz')
        self.quads, self.uvq, self.uv = n['fvert'].astype(int), n['fuvs'].astype(int), n['texco'].astype(float)
        # The fitted part is split along the picture's seams; take one of each point back.
        src = np.unique(np.stack([self.quads.ravel(), self.uvq.ravel()], 1), axis=0)[:, 0]
        at, bones = part.at(REST), part.bones
        self.pos, self.bones = np.zeros((len(n['coord']), 3)), np.zeros((len(n['coord']), len(NAMES)))
        self.pos[src], self.bones[src] = at, bones

    def pieces(self):
        """The number of the loose piece each point belongs to."""
        up = np.arange(len(self.pos))

        def top(i):
            while up[i] != i:
                up[i] = up[up[i]]
                i = up[i]
            return i
        for q in self.quads:
            for k in q[1:]:
                up[top(k)] = top(q[0])
        return np.array([top(i) for i in range(len(up))])

    def keep(self, faces):
        self.quads, self.uvq = self.quads[faces], self.uvq[faces]
        return self

    def finer(self):
        """Four faces for every one, with the new points leaning out along the bend so it stays round."""
        n = len(self.pos)
        nrm = normals(self.pos, to_tris(self.quads))
        dummy = np.zeros((n, 4), int), np.tile([1., 0, 0, 0], (n, 1))
        q, _, _, both = refine(self.quads, *dummy, np.hstack([self.pos, self.bones]))
        pos, bones = both[:, :3].copy(), both[:, 3:]
        near = {}
        for a, ab, m, da in q:
            for new in (ab, m, da):
                near.setdefault(new, set()).add(a)
        for i, corners in near.items():
            old = [c for c in corners if c < n]
            if i >= n and len(old) > 1:
                pos[i] += np.mean([(self.pos[c] - both[i, :3]) @ nrm[c] * nrm[c] for c in old], 0) * .5
        k = len(self.uv)
        uq, _, _, uv = refine(self.uvq, np.zeros((k, 4), int), np.tile([1., 0, 0, 0], (k, 1)), self.uv)
        self.quads, self.uvq, self.pos, self.bones, self.uv = q, uq, pos, bones, uv
        return self

    def done(self, name, region=0):
        src, uv, tris = split(self.quads, self.uvq, self.uv)
        used, inv = np.unique(tris, return_inverse=True)
        return {'name': name, 'pos': self.pos[src][used], 'bones': self.bones[src][used], 'uv': uv[used], 'tris': inv.reshape(-1, 3), 'region': np.full(len(used), region)}


def join(name, *parts):
    out = {'name': name}
    for k in ('pos', 'bones', 'uv', 'region'):
        out[k] = np.concatenate([p[k] for p in parts])
    first = np.cumsum([0] + [len(p['pos']) for p in parts])
    out['tris'] = np.concatenate([p['tris'] + f for p, f in zip(parts, first)])
    return out


def smooth(cloth, rounds, k=.5, where=None):
    q = cloth.quads
    e = np.unique(np.sort(np.concatenate([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 3]], q[:, [3, 0]]]), 1), axis=0)
    e = e[e[:, 0] != e[:, 1]]
    cloth.pos = G['relax'](cloth.pos, e, rounds, k, where)


def hemmed(part, near=.45):
    """Cuts the lowest edges of a garment to one clean line. The scans they come from are frayed there, which shows as torn cloth."""
    pos = part['pos']
    _, first, same = np.unique(np.round(pos, 4), axis=0, return_index=True, return_inverse=True)
    same = same.ravel()
    spots = pos[first].copy()
    t = same[part['tris']]
    e, n = np.unique(np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1), axis=0, return_counts=True)
    edge = e[(n == 1) & (e[:, 0] != e[:, 1])]
    up = {v: v for v in np.unique(edge)}

    def top(v):
        while up[v] != v:
            v = up[v]
        return v
    for a, b in edge:
        up[top(a)] = top(b)
    loops = {}
    for v in up:
        loops.setdefault(top(v), []).append(v)
    loops = [np.array(v) for v in loops.values() if len(v) > 11 and np.ptp(spots[v][:, 0]) > .4]
    floor = min(spots[v][:, 1].mean() for v in loops)
    moved = np.zeros_like(spots)
    for v in loops:
        p = spots[v]
        if p[:, 1].mean() > floor + 1:
            continue
        c = p.mean(0)
        a = np.arctan2((p[:, 0] - c[0]) / np.ptp(p[:, 0]), (p[:, 2] - c[2]) / np.ptp(p[:, 2]))
        wave = lambda a, k: np.stack([np.ones_like(a), *(f(i * a) for i in range(1, k + 1) for f in (np.sin, np.cos))], 1)
        fit = lambda y, k: wave(a, k) @ np.linalg.lstsq(wave(a, k), y, rcond=None)[0]
        line = np.stack([fit(p[:, 0], 3), fit(p[:, 1], 1), fit(p[:, 2], 3)], 1)
        print(f"{part['name']}: hem of {len(v)} points straightened by up to {np.abs(line - p).max() * 100:.0f} mm")
        d = np.linalg.norm(spots[:, None] - p[None], axis=2)
        k = d.argmin(1)
        w = np.clip(1 - d.min(1) / near, 0, 1)[:, None]
        w = w * w * (3 - 2 * w)
        moved = np.where(w > 0, (line - p)[k] * w, moved)
    part['pos'] = (spots + moved)[same]
    return part


# ---- jacket, shirt, tie and trousers ------------------------------------------------
neck, hip = J['Neck'], J['ThighL']
suit = Cloth('male_elegantsuit01')
piece = suit.pieces()
legs = piece == piece[np.argmin(np.where(np.isin(piece, np.unique(piece[suit.quads])), suit.pos[:, 1], 99))]
on_legs = legs[suit.quads[:, 0]]
trousers = Cloth('male_elegantsuit01').keep(on_legs).done('Trousers', 1)
jacket = suit.keep(~on_legs).done('Jacket', 0)

# ---- shirt with a belt and plain trousers ---------------------------------------------
shirt = Cloth('male_casualsuit01')
middle = shirt.uv[shirt.uvq].mean(1) * [700, -700] + [0, 700]
denim = (middle[:, 0] > 240) & (middle[:, 0] < 497)
feet = ((middle[:, 0] < 215) & (middle[:, 1] < 212)) | ((middle[:, 0] >= 497) & (middle[:, 1] < 138))
low = Cloth('male_casualsuit01').keep(denim & ~feet).done('', 1)
shirt = join('Shirt', shirt.keep(~denim & ~feet).done('', 0), low)

# ---- zip-neck top ------------------------------------------------------------------------
top = Cloth('male_casualsuit02')
piece = top.pieces()
low_piece = piece[np.argmin(np.where(np.isin(np.arange(len(piece)), top.quads), top.pos[:, 1], 99))]
top.keep(piece[top.quads[:, 0]] != low_piece).finer()
# A standing collar: the rim of the neck hole carried up round the neck.
edge = {}
for a, b in np.concatenate([top.quads[:, [i, (i + 1) % 4]] for i in range(4)]):
    if a != b:
        edge[(min(a, b), max(a, b))] = edge.get((min(a, b), max(a, b)), 0) + 1
rim = [e for e, n in edge.items() if n == 1 and top.pos[e[0], 1] > neck[1] - 1.6 and abs(top.pos[e[0], 0]) < 1.4]
link = {}
for a, b in rim:
    link.setdefault(a, []).append(b)
    link.setdefault(b, []).append(a)
ring = [rim[0][0]]
while True:
    ahead = [v for v in link[ring[-1]] if v not in ring[-2:]]
    if not ahead or ahead[0] == ring[0]:
        break
    ring.append(ahead[0])
R = top.pos[ring]
c = np.array([0, 0, R[:, 2].mean()])
front = (R[:, 2] - R[:, 2].min()) / np.ptp(R[:, 2])
turn = np.arctan2(R[:, 0], R[:, 2] - c[2])
rows, STEPS = [], 5
lean = np.array([0, .62, .28]) / np.hypot(.62, .28)
for s in range(STEPS + 1):
    t = s / STEPS
    # Up and in towards the neck, then a soft roll outwards at the top.
    p = R.copy()
    rise = (.36 + .1 * (1 - front)) * t
    squeeze = 1 - (.13 * np.sin(t * 1.5)) + .03 * t ** 4
    p[:, 0] = R[:, 0] * squeeze
    p[:, 2] = c[2] + (R[:, 2] - c[2]) * squeeze + rise * lean[2]
    p[:, 1] = R[:, 1] + rise
    rows.append(p)
k = len(ring)
pos = np.concatenate(rows)
tris = np.array([[s * k + i, s * k + (i + 1) % k, (s + 1) * k + i] for s in range(STEPS) for i in range(k)] + [[s * k + (i + 1) % k, (s + 1) * k + (i + 1) % k, (s + 1) * k + i] for s in range(STEPS) for i in range(k)])
n = normals(pos, tris)
if ((pos - c - [0, 1, 0] * pos) * n * [1, 0, 1]).sum() < 0:
    tris = tris[:, [0, 2, 1]]
# The collar has its own strip of the picture, along the bottom.
COLLAR = (.02, .02, .98, .058)
u = turn / (2 * np.pi) + .5
uv = np.concatenate([np.stack([COLLAR[0] + u * (COLLAR[2] - COLLAR[0]), np.full(k, COLLAR[1] + s / STEPS * (COLLAR[3] - COLLAR[1]))], 1) for s in range(STEPS + 1)])
# The strip ends at the back of the neck, so the face that crosses it needs its own corners there.
extra_pos, extra_uv, add = [], [], {}
for t in tris:
    if np.ptp(uv[t][:, 0]) > .5:
        for i in range(3):
            if uv[t[i], 0] < .5:
                if t[i] not in add:
                    add[t[i]] = len(pos) + len(extra_pos)
                    extra_pos.append(pos[t[i]])
                    extra_uv.append(uv[t[i]] + [COLLAR[2] - COLLAR[0], 0])
                t[i] = add[t[i]]
bones = np.tile(top.bones[ring], (STEPS + 1, 1))
held = np.repeat(np.linspace(0, 1, STEPS + 1), k)[:, None]
stiff = np.zeros_like(bones)
stiff[:, NAMES.index('Neck')], stiff[:, NAMES.index('Chest')] = .55, .45
bones = bones * (1 - held) + stiff * held
collar = {'pos': np.concatenate([pos, extra_pos]) if extra_pos else pos, 'uv': np.concatenate([uv, extra_uv]) if extra_uv else uv,
          'bones': np.concatenate([bones, bones[list(add)]]) if add else bones, 'tris': tris}
collar['region'] = np.zeros(len(collar['pos']))
zip_top = join('ZipTop', top.done('', 0), collar)

shoes, _ = proxy('clothes/shoes03', 'shoes03', None)
shoes = {'name': 'DressShoes', 'pos': shoes.at(REST), 'bones': shoes.bones, 'uv': shoes.uv, 'tris': shoes.tris, 'region': np.zeros(len(shoes.uv))}
parts = [jacket, hemmed(trousers), hemmed(shirt), hemmed(zip_top), shoes]


def ease_elbows(part, reach=1.0):
    """Shares a sleeve out between upper arm and forearm over a long stretch (dm to each side). Skin changes over within a few centimetres,
    and a wide sleeve cut like that breaks into a step when the elbow bends."""
    for s in 'LR':
        arm, fore = NAMES.index('Arm' + s), NAMES.index('Forearm' + s)
        elbow = J['Forearm' + s]
        way = [(v / np.linalg.norm(v)) for v in (elbow - J['Arm' + s], J['Hand' + s] - elbow)]
        way = sum(way) / np.linalg.norm(sum(way))
        both = part['bones'][:, arm] + part['bones'][:, fore]
        along = (part['pos'] - elbow) @ way
        t = np.clip((along + reach) / (2 * reach), 0, 1)
        t = t * t * (3 - 2 * t)
        was = part['bones'][:, fore] / np.maximum(both, 1e-6)
        print(f"{part['name']} {s}: the elbow took {np.ptp(along[(both > .9) & (was > .05) & (was < .95)]) * 10:.0f} cm")
        part['bones'][:, fore], part['bones'][:, arm] = both * t, both * (1 - t)


for part in parts[:1] + parts[2:4]:
    ease_elbows(part)

# ---- pictures ---------------------------------------------------------------------------
SIZE = 1024
TEX = OUT / 'textures'
TEX.mkdir(parents=True, exist_ok=True)
light = lambda name: np.asarray(Image.open(SRC / 'clothes' / name / f'{name}_diffuse.png').convert('RGB').resize((2048, 2048), Image.LANCZOS)).astype(float) / 255


def outline(points, grow=0):
    im = Image.new('L', (2048, 2048))
    ImageDraw.Draw(im).polygon([tuple(p) for p in points], fill=255)
    m = np.asarray(im) > 0
    return ndimage.binary_dilation(m, iterations=grow) if grow else m


def even(lum, wide, hole=None):
    """How light each spot is against its surroundings, so faded cloth comes out even but seams and folds stay."""
    ok = np.ones_like(lum) if hole is None else 1 - hole.astype(float)
    base = ndimage.gaussian_filter(lum * ok, wide) / np.maximum(ndimage.gaussian_filter(ok, wide), 1e-3)
    out = lum / np.maximum(base, 1e-3)
    return out if hole is None else np.where(hole, 1, out)


def save(name, shade, first=None, second=None):
    none = np.zeros_like(shade)
    soft = lambda m: ndimage.gaussian_filter(m.astype(float), 1.2) if m is not None else none
    im = np.stack([np.clip(shade * .5, 0, 1), soft(first), soft(second)], -1)
    Image.fromarray(np.round(im * 255).astype('u1')).resize((SIZE, SIZE), Image.LANCZOS).save(TEX / f'wear_{name}.webp', quality=98, method=6, exact=True)


def save_normal(name, source):
    Image.open(SRC / 'clothes' / source / f'{source}_normal.png').convert('RGB').resize((SIZE, SIZE), Image.LANCZOS).save(TEX / f'wear_{name}_normal.webp', quality=88, method=6)


# Traced on the suit's picture.
trace = lambda pts: [(690 + x * .30574, 30 + y * .30574) for x, y in pts]
TIE = trace([(425, 456), (484, 470), (494, 560), (486, 622), (442, 665), (418, 740), (392, 812), (347, 915), (292, 988), (236, 1062), (165, 1132), (156, 1125), (178, 1010), (198, 920), (213, 772), (245, 752), (275, 690), (318, 602), (298, 592), (300, 545), (340, 490)])
SHIRT = trace([(90, 70), (140, 30), (225, 30), (255, 90), (330, 215), (400, 292), (490, 330), (580, 365), (700, 355), (830, 315), (935, 258), (1000, 285), (1015, 352), (900, 445), (760, 545), (640, 645), (520, 715), (470, 785), (352, 918), (160, 1132), (150, 1125), (213, 772), (208, 600), (165, 350), (105, 110)])
img = light('male_elegantsuit01')
lum = img.mean(-1)
tie, under = outline(TIE), outline(SHIRT, 3)
cuffs = ndimage.binary_dilation(ndimage.binary_opening(lum > .5, iterations=2), iterations=3) & ~under
under |= cuffs
shade = even(lum, 60, under)
shade[under] = np.clip(lum[under] / .84, .72, 1.1)
stripe = lum > .42
shade[tie] = np.where(stripe[tie], 1.75, np.clip(lum[tie] / .26, .8, 1.15))
save('suit', ndimage.gaussian_filter(shade, .6), tie, under)

img = light('male_casualsuit01')
lum = img.mean(-1)
px = np.mgrid[0:2048, 0:2048][::-1] * 700 / 2048
legs_ = (px[0] > 238) & (px[0] < 498)
buttons = np.zeros_like(legs_)
belt = even(lum, 45)
save('shirt', np.where(legs_, 1 + (np.clip(belt, .25, 1.5) - 1) * np.where(belt < .55, 1, .35), 1 + (np.clip(even(lum, 40), .5, 1.5) - 1) * .8))
save_normal('shirt', 'male_casualsuit01')

img = light('male_casualsuit02')
lum = img.mean(-1)
blue = np.median(img[300:600, 1000:1060].reshape(-1, 3), 0)
print_ = ndimage.binary_dilation(ndimage.binary_opening(np.abs(img - blue).max(-1) > .2, iterations=1), iterations=5)
shade = 1 + (np.clip(even(lum, 30, print_), .6, 1.4) - 1) * .9
shade += np.where(print_, ndimage.gaussian_filter(np.random.default_rng(2).normal(size=lum.shape), (1, 4)) * .12, 0)
# The zip: teeth in a fold of cloth, from the collar down.
x0, y0, y1 = 1147, 150, 392
gx, gy = np.meshgrid(np.arange(2048), np.arange(2048))
flap = (np.abs(gx - x0) < 21) & (gy > y0) & (gy < y1 + 14)
seam = flap & ((np.abs(np.abs(gx - x0) - 18) < 1.6) | (np.abs(gy - y1 - 10) < 1.6))
teeth = (np.abs(gx - x0) < 5) & (gy > y0) & (gy < y1)
shade = np.where(seam, .62, np.where(flap, 1.04, shade))
shade = np.where(teeth, np.where((gy // 5) % 2 == 0, 1.25, .75), shade)
pull = (np.abs(gx - x0) < 7) & (gy > y0 + 62) & (gy < y0 + 96)
shade = np.where(pull, 1.5, shade)
# The collar strip, with the zip running up its middle.
strip = gy > 2048 * (1 - COLLAR[3] - .012)
middle = 2048 * (COLLAR[0] + (COLLAR[2] - COLLAR[0]) / 2)
shade = np.where(strip, 1.0, shade)
teeth |= strip & (np.abs(gx - middle) < 11)
shade = np.where(strip & (np.abs(gx - middle) < 11), np.where((gy // 6) % 2 == 0, 1.25, .75), shade)
top_edge = strip & (np.abs(gy - 2048 * (1 - COLLAR[3] + .006)) < 1.6)
shade = np.where(top_edge, .7, shade)
save('zip', shade, teeth | pull, strip)

img = light('shoes03')
lum = img.mean(-1)
save('shoes', np.clip(.55 + lum * 3.4, .5, 1.9), None, None)

# ---- write ---------------------------------------------------------------------------------
blobs, at_byte = [], 0


def put(a, kind):
    global at_byte
    b = np.ascontiguousarray(a).astype(kind).tobytes()
    b += b'\0' * (-len(b) % 4)
    spot = [at_byte, a.size]
    blobs.append(b)
    at_byte += len(b)
    return spot


head = {'bones': NAMES, 'parts': []}
for p in parts:
    order = np.argsort(-p['bones'], 1)[:, :4]
    w = np.take_along_axis(p['bones'], order, 1)
    w = np.round(w / np.maximum(w.sum(1, keepdims=True), 1e-9) * 255).astype(int)
    w[:, 0] += 255 - w.sum(1)
    assert len(p['pos']) < 65536
    head['parts'].append({'name': p['name'], 'n': len(p['pos']), 'pos': put(p['pos'] * DM, '<f4'), 'uv': put(p['uv'], '<f4'), 'tris': put(p['tris'], '<u2'),
                          'bones': put(order, 'u1'), 'weights': put(w, 'u1'), 'region': put(p['region'], 'u1')})
    print(f"{p['name']:12s}{len(p['pos']):6d} points{len(p['tris']):6d} triangles")
j = json.dumps(head, separators=(',', ':')).encode()
j += b' ' * (-len(j) % 4)
(OUT / 'wardrobe.bin').write_bytes(b'BMWEAR1\0' + struct.pack('<I', len(j)) + j + b''.join(blobs))
print('wardrobe.bin', round((OUT / 'wardrobe.bin').stat().st_size / 1e6, 2), 'MB; pictures', round(sum(f.stat().st_size for f in TEX.glob('wear_*')) / 1e6, 2), 'MB')
