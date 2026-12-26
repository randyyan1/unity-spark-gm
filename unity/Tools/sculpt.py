"""Shapes made of soft solids, for the mascots: ellipsoids and tapered limbs that melt into each other, turned into a mesh.

Every shape is a function that gives the distance from points (n, 3) to its surface, below zero inside. Metres, X to the
right hand, Y up, Z forward, the space of the match's skeleton.
"""
import numpy as np
from skimage.measure import marching_cubes
import fast_simplification

F = np.float32


def ball(c, r):
    c = np.array(c, F)
    return lambda p: np.linalg.norm(p - c, axis=1) - F(r)


def egg(c, r, turn=None):
    """An ellipsoid. turn is a 3 by 3 matrix whose columns are its own axes."""
    c, r = np.array(c, F), np.array(r, F)
    m = None if turn is None else np.array(turn, F)

    def f(p):
        q = p - c
        if m is not None:
            q = q @ m
        a = np.linalg.norm(q / r, axis=1)
        b = np.linalg.norm(q / (r * r), axis=1)
        return a * (a - 1) / np.maximum(b, 1e-6)
    return f


def limb(a, b, ra, rb):
    """A cone with round ends."""
    a, b = np.array(a, F), np.array(b, F)
    d = b - a
    n = float(d @ d)

    def f(p):
        q = p - a
        t = np.clip(q @ d / n, 0, 1)
        return np.linalg.norm(q - t[:, None] * d, axis=1) - (ra + (rb - ra) * t)
    return f


def chain(points, radii):
    """A limb with bends: horns, tails, curls."""
    parts = [limb(points[i], points[i + 1], radii[i], radii[i + 1]) for i in range(len(points) - 1)]
    return lambda p: np.min([f(p) for f in parts], axis=0)


def arch(points, steps=8):
    """A smooth curve through points (Catmull and Rom)."""
    q = np.array([points[0]] + list(points) + [points[-1]], float)
    out = []
    for i in range(1, len(q) - 2):
        for t in np.linspace(0, 1, steps, endpoint=False):
            out.append(.5 * (2 * q[i] + (q[i + 1] - q[i - 1]) * t + (2 * q[i - 1] - 5 * q[i] + 4 * q[i + 1] - q[i + 2]) * t ** 2 + (3 * q[i] - q[i - 1] - 3 * q[i + 1] + q[i + 2]) * t ** 3))
    return out + [q[-2]]


def tube(points, r0, r1=None, steps=8):
    pts = arch(points, steps)
    r1 = r0 if r1 is None else r1
    return chain(pts, np.linspace(r0, r1, len(pts)))


def ring(c, axis, big, small):
    c, axis = np.array(c, F), np.array(axis, F) / np.linalg.norm(axis)

    def f(p):
        q = p - c
        h = q @ axis
        flat = np.linalg.norm(q - h[:, None] * axis, axis=1)
        return np.hypot(flat - big, h) - small
    return f


def box(c, half, soft=.01, turn=None):
    c, half = np.array(c, F), np.array(half, F) - F(soft)
    m = None if turn is None else np.array(turn, F)

    def f(p):
        q = p - c
        if m is not None:
            q = q @ m
        q = np.abs(q) - half
        return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - soft
    return f


def can(c, axis, r0, r1, h, soft=.008):
    """An upright drum whose foot and top may differ in width: hats."""
    c, axis = np.array(c, F), np.array(axis, F) / np.linalg.norm(axis)

    def f(p):
        q = p - c
        y = q @ axis
        flat = np.linalg.norm(q - y[:, None] * axis, axis=1)
        r = r0 + (r1 - r0) * np.clip(y / h + .5, 0, 1)
        a, b = flat - r + soft, np.abs(y) - h / 2 + soft
        return np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0) - soft
    return f


def both(f):
    """The same on the left and the right."""
    def g(p):
        q = p.copy()
        q[:, 0] = np.abs(q[:, 0])
        return f(q)
    return g


def cut(f, by, k=.006):
    return lambda p: soft_max(f(p), -by(p), k)


def meet(f, g, k=.006):
    return lambda p: soft_max(f(p), g(p), k)


def half(point, away):
    """Everything behind a plane."""
    point, away = np.array(point, F), np.array(away, F) / np.linalg.norm(away)
    return lambda p: (p - point) @ away


def soft_min(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * .25


def soft_max(a, b, k):
    return -soft_min(-a, -b, k)


def melt(parts, k):
    def f(p):
        d = parts[0](p)
        for g in parts[1:]:
            d = soft_min(d, g(p), k)
        return d
    return f


def turned(x=0, y=0, z=0):
    x, y, z = np.radians([x, y, z])
    cx, sx, cy, sy, cz, sz = np.cos(x), np.sin(x), np.cos(y), np.sin(y), np.cos(z), np.sin(z)
    return np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]) @ np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])


def mesh(f, low, high, step, keep=None):
    """The surface of f inside a box. Only blocks near the surface are looked at. keep is how many triangles may stay."""
    low, high = np.array(low, float), np.array(high, float)
    B = 8
    n = (np.ceil((high - low) / step / B).astype(int)) * B + 1
    vol = np.full(n, 1.0, F)
    blocks = np.stack(np.meshgrid(*[np.arange((k - 1) // B) for k in n], indexing='ij'), -1).reshape(-1, 3)
    mid = (low + (blocks * B + B / 2) * step).astype(F)
    d = f(mid)
    near = np.abs(d) < step * B * .87 * 1.7
    vol[tuple((slice(None),) * 3)] = 1.0
    corner = np.stack(np.meshgrid(*[np.arange(B + 1)] * 3, indexing='ij'), -1).reshape(-1, 3)
    for b, dd in zip(blocks[~near], d[~near]):
        if dd < 0:
            x, y, z = b * B
            vol[x:x + B + 1, y:y + B + 1, z:z + B + 1] = -1.0
    ids = (blocks[near][:, None] * B + corner[None]).reshape(-1, 3)
    flat = np.unique(np.ravel_multi_index(ids.T, n))
    at = np.stack(np.unravel_index(flat, n), 1)
    out = np.empty(len(flat), F)
    for i in range(0, len(flat), 200000):
        out[i:i + 200000] = f((low + at[i:i + 200000] * step).astype(F))
    vol.ravel()[flat] = out
    v, t, _, _ = marching_cubes(vol, 0)
    v = v * step + low
    t = t[:, ::-1]
    if keep and len(t) > keep:
        v, t = fast_simplification.simplify(v.astype(F), t.astype(np.int32), 1 - keep / len(t), agg=4)
    # Outward, whatever order they came in.
    e = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    if (np.einsum('ij,ij->i', e, slope(f, v[t].mean(1))) < 0).mean() > .5:
        t = t[:, ::-1]
    return v.astype(F), t


def slope(f, v, h=.002):
    v = v.astype(F)
    g = np.stack([f(v + np.array(e, F) * h) - f(v - np.array(e, F) * h) for e in np.eye(3)], 1)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


def trim(v, t, field):
    """Cuts a mesh along field = 0 and keeps what is above, with a clean edge. Corners may carry more than a position."""
    s = field[t] > 0
    count = s.sum(1)
    out = [t[count == 3]]
    v, more, made = [v], [], {}
    n = len(field)

    def between(a, b):
        nonlocal n
        key = (min(a, b), max(a, b))
        if key not in made:
            u = field[a] / (field[a] - field[b])
            more.append(v[0][a] + (v[0][b] - v[0][a]) * u)
            made[key] = n
            n += 1
        return made[key]
    extra = []
    for tri, on in zip(t[(count == 1) | (count == 2)], s[(count == 1) | (count == 2)]):
        lone = int(np.argmax(on)) if on.sum() == 1 else int(np.argmin(on))
        a, b, c = int(tri[lone]), int(tri[(lone + 1) % 3]), int(tri[(lone + 2) % 3])
        ab, ac = between(a, b), between(a, c)
        if on.sum() == 1:
            extra.append((a, ab, ac))
        else:
            extra += [(ab, b, c), (ab, c, ac)]
    v = np.concatenate([v[0], np.array(more, F).reshape(-1, v[0].shape[1])])
    t = np.concatenate([out[0], np.array(extra, int).reshape(-1, 3)])
    used, back = np.unique(t, return_inverse=True)
    return v[used], back.reshape(-1, 3)


def fewer(v, t, share):
    """The same surface with fewer triangles between corners it already has: every group of corners gives way to the one nearest its middle."""
    v = np.asarray(v, np.float32)
    _, _, folds = fast_simplification.simplify(v, t.astype(np.int32), target_reduction=1 - share, return_collapses=True)
    small, faces, group = fast_simplification.replay_simplification(v, t.astype(np.int32), folds)
    order = np.lexsort((np.linalg.norm(v - small[group], axis=1), group))
    first = order[np.concatenate([[True], np.diff(group[order]) > 0])]
    pick = np.zeros(len(small), int)
    pick[group[first]] = first
    return pick[faces]
