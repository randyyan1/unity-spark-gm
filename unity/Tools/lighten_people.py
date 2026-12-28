"""Lighter versions of the clothes, skin and hair in people.bytes, for the wide view, shadows and reflections.

    python3 unity/Tools/lighten_people.py unity/Assets/Match/Resources

Reads people.bytes and writes people_light.bytes: for every piece, a shorter list of triangles between the same corners.
Edges are collapsed cheapest first (Garland and Heckbert's quadrics), always onto a corner that exists, so shapes, bones
and pictures need no second copy. Corners on a texture seam move together, so no gaps open. What the shader paints by
distance (piping, waistband, side stripe) counts as extra dimensions, so those lines stay where they are.
"""
import heapq
import struct
import sys
from pathlib import Path

import numpy as np

# Share of the triangles kept: up close, then people in the wide view, then shadows and reflections.
FULL = {'Jersey': 0.26, 'Shorts': 0.26, 'Shoes': 0.25}
LIGHT = {'Skin': 0.2, 'SkinHands': 0.2, 'Jersey': 0.07, 'Shorts': 0.07, 'Shoes': 0.08, 'DressShoes': 0.2, 'Jacket': 0.25, 'Trousers': 0.4, 'Shirt': 0.22, 'ZipTop': 0.25, 'Eyes': 0.3, 'Scalp': 0.45, 'Chin': 0.45}
FAINT = {'Skin': 0.06, 'SkinHands': 0.06, 'Jersey': 0.0185, 'Shorts': 0.019, 'Shoes': 0.022, 'DressShoes': 0.05, 'Jacket': 0.07, 'Trousers': 0.12, 'Shirt': 0.06, 'ZipTop': 0.07, 'Eyes': 0.02}


TAILORED = 'Trousers', 'Shirt', 'ZipTop'      # their hems show: they stay a clean line
HAIR, BEARD = 0, 4        # Motion/People.cs names what each corner of the skin carries


def pieces(d):
    """The pieces in a people.bytes file, read the way Motion/People.cs reads them."""
    nv, nb, ns, np_ = struct.unpack_from('<4H', d, 8)
    o = 16
    rest = np.frombuffer(d, '<f4', nv * 3, o).reshape(-1, 3)
    o += nv * 12
    for _ in range(nb):
        o += 1 + d[o] * 2
    for _ in range(ns):
        o += 1 + d[o] + 4
        n, = struct.unpack_from('<H', d, o)
        o += 2 + n * 8
    for _ in range(np_):
        name = d[o + 1:o + 1 + d[o]].decode()
        o += 1 + d[o]
        n, t = struct.unpack_from('<Hi', d, o)
        o += 6 + n * 8 + n * 8
        tris = np.frombuffer(d, '<u2', t, o).reshape(-1, 3).astype(int)
        o += t * 2
        ref = np.frombuffer(d, '<u2', n * 4, o).reshape(-1, 4)
        o += n * 8
        mix = np.frombuffer(d, '<f4', n * 4, o).reshape(-1, 4)
        o += n * 16
        at = np.frombuffer(d, '<f4', n * 3, o).reshape(-1, 3) + (rest[ref] * mix[..., None]).sum(1)
        o += n * 12
        extra = []
        kinds = d[o]
        o += 1
        for _ in range(kinds):
            step, = struct.unpack_from('<f', d, o)
            extra.append(np.frombuffer(d, '<i2', n, o + 4) * step)
            o += 4 + n * 2
        yield name, at.astype(float), tris, extra


def reduce(name, at, tris, extra, share):
    """Triangles left once only this share of them may stay."""
    spots, spot = np.unique(np.round(at * 2e5).astype(np.int64), axis=0, return_inverse=True)
    spot = spot.reshape(-1)
    where = np.zeros((len(spots), 3))
    where[spot] = at
    faces = {i: tuple(t) for i, t in enumerate(tris) if len({spot[v] for v in t}) == 3}
    around = [set() for _ in spots]
    for i, t in faces.items():
        for v in t:
            around[spot[v]].add(i)
    # What the shader cuts by distance (a jersey's edge, a hairline) must stay where it is.
    keep = np.ones(len(spots))
    space = where
    if name in ('Jersey', 'Shorts'):
        np.maximum.at(keep, spot, np.where(np.abs(extra[0]) < 0.012, 25, 1))
        painted = np.zeros((len(spots), 3))
        painted[spot] = np.stack([np.clip(e, 0, most) for e, most in zip(extra, (0.02, 0.05, 0.04))], 1)
        space = np.concatenate([where, painted], 1)
    if name.startswith('Skin'):     # the hairline and the beard's edge
        painted = np.zeros((len(spots), 2))
        painted[spot] = np.stack([np.clip(extra[HAIR], -0.008, 0.016), np.clip(extra[BEARD], -0.006, 0.012)], 1)
        space = np.concatenate([where, painted], 1)
    dims = space.shape[1]
    q = np.zeros((len(spots), dims + 1, dims + 1))

    def plane(n, p, weight):
        v = np.zeros(dims + 1)
        v[:3], v[-1] = n, -n @ p
        return np.outer(v, v) * weight

    def sheet(a, b, c, weight):
        """How far a point is from the flat sheet through three others, in all dimensions."""
        e = (b - a) / np.linalg.norm(b - a)
        f = c - a - ((c - a) @ e) * e
        f /= max(np.linalg.norm(f), 1e-12)
        out = np.zeros((dims + 1, dims + 1))
        out[:dims, :dims] = np.eye(dims) - np.outer(e, e) - np.outer(f, f)
        out[:dims, dims] = out[dims, :dims] = (a @ e) * e + (a @ f) * f - a
        out[dims, dims] = a @ a - (a @ e) ** 2 - (a @ f) ** 2
        return out * weight

    edges = {}
    for t in faces.values():
        a, b, c = (where[spot[v]] for v in t)
        n = np.cross(b - a, c - a)
        size = np.linalg.norm(n)
        if size < 1e-12:
            continue
        flat = sheet(*(space[spot[v]] for v in t), size)
        for v in t:
            q[spot[v]] += flat
        for k in range(3):
            edge = tuple(sorted((spot[t[k]], spot[t[(k + 1) % 3]])))
            edges.setdefault(edge, []).append(n / size)
    for (a, b), sides in edges.items():
        if len(sides) == 1:         # an open hem: hold it in place sideways too
            along = where[b] - where[a]
            n = np.cross(along, sides[0])
            size = np.linalg.norm(n)
            if size > 0:
                q[a] += plane(n / size, where[a], along @ along * (60 if name in TAILORED else 10))
                q[b] += plane(n / size, where[a], along @ along * (60 if name in TAILORED else 10))

    def cost(a, b):
        p = np.append(space[b], 1)
        return (p @ (q[a] + q[b]) @ p + 1e-9 * ((where[a] - where[b]) ** 2).sum()) * keep[a]

    alive = np.ones(len(spots), bool)
    stamp = np.zeros(len(spots), int)
    heap = []

    def offer(a, b):
        for u, v in ((a, b), (b, a)):
            heapq.heappush(heap, (cost(u, v), u, v, stamp[u], stamp[v]))

    for a, b in edges:
        offer(a, b)
    goal = int(len(faces) * share)
    while heap and len(faces) > goal:
        _, a, b, sa, sb = heapq.heappop(heap)
        if not (alive[a] and alive[b]) or stamp[a] != sa or stamp[b] != sb:
            continue
        shared = around[a] & around[b]
        # Every corner at the old spot needs its own partner at the new one, or a picture would tear.
        partner = {}
        for i in shared:
            u = next(v for v in faces[i] if spot[v] == a)
            v = next(v for v in faces[i] if spot[v] == b)
            partner.setdefault(u, v)
        moved = around[a] - shared
        if any(v not in partner for i in moved for v in faces[i] if spot[v] == a):
            continue
        ring = {spot[v] for i in around[a] for v in faces[i]} & {spot[v] for i in around[b] for v in faces[i]}
        if len(ring) - 2 > len(shared):
            continue                # would pinch two sheets together
        after = {i: tuple(partner[v] if spot[v] == a else v for v in faces[i]) for i in moved}
        flips = False
        for i, t in after.items():
            old, new = (np.cross(where[spot[s[1]]] - where[spot[s[0]]], where[spot[s[2]]] - where[spot[s[0]]]) for s in (faces[i], t))
            if old @ new <= 0.2 * np.linalg.norm(old) * np.linalg.norm(new):
                flips = True
                break
        if flips:
            continue
        for i in shared:
            for v in faces[i]:
                around[spot[v]].discard(i)
            del faces[i]
        for i, t in after.items():
            faces[i] = t
            around[b].add(i)
        around[a].clear()
        alive[a] = False
        q[b] += q[a]
        keep[b] = max(keep[a], keep[b])
        stamp[b] += 1
        for s in {spot[v] for i in around[b] for v in faces[i]} - {b}:
            offer(b, s)
    return np.array([faces[i] for i in sorted(faces)])


def main(folder):
    out = []
    for name, at, tris, extra in pieces((folder / 'people.bytes').read_bytes()):
        less = tris                 # each level starts from the one before
        for level, shares in enumerate((FULL, LIGHT, FAINT)):
            if name not in shares:
                continue
            less = reduce(name, at, less, extra, shares[name] * len(tris) / len(less))
            print(f'{name} {level}: {len(tris)} to {len(less)}')
            key = f'{name}:{level}'.encode()
            out.append(bytes([len(key)]) + key + struct.pack('<i', less.size) + less.astype('<u2').tobytes())
    (folder / 'people_light.bytes').write_bytes(struct.pack('<i', len(out)) + b''.join(out))


if __name__ == '__main__':
    main(Path(sys.argv[1]))
