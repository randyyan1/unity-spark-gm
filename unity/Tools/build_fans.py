"""The solid fans who sit near the floor on the high setting, from the same people build_crowd.py poses for the sheet.

    python3 build_fans.py <work dir of build_crowd.py> <Resources folder>

Writes crowd_people.bytes and Textures/crowd_people.png. Every corner is stored once for each of six poses (sitting back,
leaning in, hands apart, hands together, arms up, standing); the shader mixes them. Two levels of detail share the corners.

crowd_people.bytes, little endian: 'FANS', fans, poses, corners, then for every fan and level the first triangle corner and
how many; all triangle corners (u16 within the fan); for every fan its first corner and how many; for every corner its place
in the picture (2 x u16) and kind (0 skin, 1 dyed cloth, 2 other cloth, 3 hair); then for every corner and pose a position
and a normal as 4 halves each.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lighten_people import reduce  # noqa: E402

WORK, OUT = Path(sys.argv[1]), Path(sys.argv[2])
POSES = (0, 1, 2, 3, 4, 6)
TILE = 1024
# Where each part's picture goes in its fan's tile: left, top, size.
SPOTS = {'skin': (0, 0, 512), 'cloth': (512, 0, 512), 'hair': (0, 512, 512), 'shoes': (512, 512, 256), 'eyes': (768, 512, 128), 'brows': (896, 512, 128)}
# Share of the triangles kept at the two levels.
# The face keeps nearly everything near the lens, because that is what people look at.
SHARE = {'skin': (.22, .07), 'face': (.9, .28), 'cloth': (.26, .07), 'hair': (.13, .035), 'shoes': (.06, .015), 'eyes': (.35, .1), 'brows': (.6, 0)}

raw = open(WORK / 'crowd.bin', 'rb')
size, = struct.unpack('<i', raw.read(4))
info = json.loads(raw.read(size))
parts = {}
for p in info:
    data = np.frombuffer(raw.read(p['count'] * 36), '<f4').reshape(-1, 9)
    parts[p['fan'], p['kind'], p['row']] = p, data

fans = 1 + max(k[0] for k in parts)
atlas = Image.new('RGBA', (TILE * 4, TILE * 4))
corners, places, kinds, tris, spans, owns = [], [], [], [], [], []


def folds(name):
    """How cloth's own creases catch light from above, as a brightness."""
    n = np.asarray(Image.open(WORK / name.replace('.png', '_normal.png')).convert('RGB')).astype(float) / 127.5 - 1
    return np.clip(1 + n[..., 1] * .55 + n[..., 0] * .25, .55, 1.4)[..., None]


for f in range(fans):
    tx, ty = f % 4 * TILE, f // 4 * TILE
    P, U, K, levels, base = [], [], [], ([], []), 0
    for kind, (sx, sy, side) in SPOTS.items():
        if (f, kind, 0) not in parts:
            continue
        head, first = parts[f, kind, 0]
        rows = [parts[f, kind, r][1] for r in POSES]
        top = first[:, 8] > .5
        # Corners that agree in place, picture and side of the belt are one corner.
        key = np.concatenate([np.round(rows[5][:, :3] * 2e4), np.round(first[:, 6:8] * 4096), top[:, None]], 1).astype(np.int64)
        _, one, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
        t = back.reshape(-1, 3)
        t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
        at = rows[5][one, :3].astype(float)
        head_part = (at[t, 1].mean(1) > np.percentile(at[:, 1], 99.9) - .235) if kind == 'skin' else np.zeros(len(t), bool)
        for name, some in ((kind, t[~head_part]), ('face', t[head_part])):
            if not len(some):
                continue
            less = some
            for level in (0, 1):
                if SHARE[name][level] == 0:
                    continue
                less = reduce('fan', at, less, [], SHARE[name][level] * len(some) / len(less))
                levels[level].append(less + base)
        P.append(np.stack([r[one, :6] for r in rows], 1))
        uv = np.clip(first[one, 6:8], 0, 1)
        U.append(np.stack([(tx + sx + 1 + uv[:, 0] * (side - 2)) / atlas.width, 1 - (ty + sy + 1 + (1 - uv[:, 1]) * (side - 2)) / atlas.height], 1))
        K.append(np.where(top[one], 1, 2) if kind == 'cloth' else np.full(len(one), {'skin': 0, 'hair': 3, 'brows': 3}.get(kind, 2)))
        base += len(one)
        im = Image.open(WORK / head['tex']).convert('RGBA')
        if kind == 'cloth':
            a = np.asarray(im).astype(float)[..., :3]
            im = Image.fromarray(np.dstack([np.clip(a * folds(head['tex']), 0, 255), np.full(a.shape[:2], 255.)]).astype('u1'))
        elif kind not in ('hair', 'brows'):
            im.putalpha(255)
        atlas.paste(im.resize((side, side), Image.LANCZOS), (tx + sx, ty + sy))
    P, U, K = np.concatenate(P), np.concatenate(U), np.concatenate(K)
    lv = [np.concatenate(l) for l in levels]
    # Only corners that are still in use are kept.
    used = np.unique(np.concatenate([l.ravel() for l in lv]))
    to = np.zeros(len(P), int)
    to[used] = np.arange(len(used))
    owns.append((sum(map(len, corners)), len(used)))
    for l in lv:
        spans.append((sum(t.size for t in tris), l.size))
        tris.append(to[l].ravel())
    corners.append(P[used])
    places.append(U[used])
    kinds.append(K[used])
    print(f, [len(l) for l in lv], len(used), 'corners', flush=True)

P, U, K = np.concatenate(corners), np.concatenate(places), np.concatenate(kinds)
T = np.concatenate(tris)
out = b'FANS' + struct.pack('<iii', fans, len(POSES), len(P))
out += np.array(spans, '<i4').tobytes() + struct.pack('<i', len(T)) + T.astype('<u2').tobytes() + b'\0' * (T.size % 2 * 2)
out += np.array(owns, '<i4').tobytes()
out += np.concatenate([np.round(U * 65535), K[:, None], np.zeros((len(K), 1))], 1).astype('<u2').tobytes()
moves = np.zeros((len(P), len(POSES), 2, 4), '<f2')
moves[:, :, 0, :3], moves[:, :, 1, :3] = P[..., :3], P[..., 3:]
out += moves.tobytes()
(OUT / 'crowd_people.bytes').write_bytes(out)
atlas.save(OUT / 'Textures/crowd_people.png')
print(len(P), 'corners', T.size // 3, 'triangles', len(out), 'bytes')
