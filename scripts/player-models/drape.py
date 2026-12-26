"""Hangs cloth on a body: a small cloth simulation, so the uniforms fold the way real ones do.

Projective dynamics (Bouaziz et al. 2014) with springs along every edge. The big linear system never changes, so it is
factored once and each step is quick. All lengths in decimetres, Y up.
"""
import numpy as np
from scipy import sparse
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree


def edges_in(tris):
    e = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    return np.unique(np.sort(e, 1), axis=0)


def clip(tris, value, blend, near=.22):
    """Cuts a triangle mesh along value = 0 and keeps the positive side. `blend(i, j, t)` makes a point between two others
    and returns its number. Points almost on the line are moved onto it by `blend(i, j, t, into=i)`, which avoids slivers."""
    value = list(value)
    e = edges_in(tris)
    v = np.array(value)
    cross = e[(v[e[:, 0]] > 0) != (v[e[:, 1]] > 0)]
    best = {}
    for a, b in cross:
        t = v[a] / (v[a] - v[b])
        for i, j, s in ((a, b, t), (b, a, 1 - t)):
            if s < near and (i not in best or s < best[i][1]):
                best[i] = (j, s)
    moved = {i: (j, s) for i, (j, s) in best.items() if j not in best}
    for i, (j, s) in moved.items():
        blend(i, j, s, i)
        value[i] = 0.0
    made, out = {}, []

    def mid(a, b):
        k = (min(a, b), max(a, b))
        if k not in made:
            t = value[k[0]] / (value[k[0]] - value[k[1]])
            made[k] = blend(k[0], k[1], t, None)
            value.append(0.0)
        return made[k]

    for tri in tris:
        s = [value[i] for i in tri]
        if max(s) <= 0:
            continue
        if min(s) >= 0:
            out.append(tuple(tri))
            continue
        poly = []
        for k in range(3):
            a, b = tri[k], tri[(k + 1) % 3]
            if value[a] >= 0:
                poly.append(a)
            if value[a] * value[b] < 0:
                poly.append(mid(a, b))
        for k in range(1, len(poly) - 1):
            out.append((poly[0], poly[k], poly[k + 1]))
    return np.array(out), np.array(value)


def rims(tris):
    """The open edges of a mesh, each pointing the way its triangle runs."""
    e = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    key = np.sort(e, 1)
    _, inv, n = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    return e[n[inv.ravel()] == 1]


def drape(pos, tris, length, pins, skin, skin_n, gap, *, steps=90, rounds=12, bend=.12, sides=None, grip=.5, stiff=3000., h=1 / 60, say='', irons=3):
    """`length` is the rest length of each edge of edges_in(tris); `pins` maps point numbers to fixed places."""
    n = len(pos)
    e = edges_in(tris)
    area = np.zeros(n)
    f = np.linalg.norm(np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]]), axis=1) / 6
    for k in range(3):
        np.add.at(area, tris[:, k], f)
    mass = area / area.mean()
    m = mass / h ** 2 * 1e-3
    A = sparse.csr_matrix((np.tile([1.0, -1.0], len(e)), (np.repeat(np.arange(len(e)), 2), e.ravel())), (len(e), n))
    deg = np.bincount(e.ravel(), minlength=n)
    L = sparse.identity(n) - sparse.diags(1 / deg) @ (sparse.csr_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)) + sparse.csr_matrix((np.ones(len(e)), (e[:, 1], e[:, 0])), (n, n)))
    pin = np.array(list(pins.keys()), int)
    spot = np.array(list(pins.values()), float).reshape(-1, 3)
    hold = np.zeros(n)
    hold[pin] = 4 * stiff
    goal = np.zeros((n, 3))
    goal[pin] = spot
    solve = splu((sparse.diags(m + hold) + stiff * (A.T @ A) + stiff * bend * (L.T @ L)).tocsc()).solve
    tree = cKDTree(skin)
    fall = np.array([0, -98., 0])
    p, v = pos.copy(), np.zeros_like(pos)
    AT = A.T.tocsr()
    for step in range(steps):
        guess = p + v * h + fall * h * h
        q = guess.copy()
        for _ in range(rounds):
            d = A @ q
            d *= (length / np.maximum(np.linalg.norm(d, axis=1), 1e-9))[:, None]
            q = solve(m[:, None] * guess + hold[:, None] * goal + stiff * (AT @ d))
            _, i = tree.query(q, 3)
            sn = skin_n[i].mean(1)
            sn /= np.maximum(np.linalg.norm(sn, axis=1, keepdims=True), 1e-9)
            deep = gap - ((q - skin[i].mean(1)) * sn).sum(1)
            hit = (deep > 0) & (hold == 0)
            q[hit] += (sn * deep[:, None])[hit]
            if sides is not None:  # each leg of the shorts stays on its own side
                q[:, 0] = np.where(sides > 0, np.maximum(q[:, 0], .03), np.where(sides < 0, np.minimum(q[:, 0], -.03), q[:, 0]))
        v = (q - p) / h
        across = v - (v * sn).sum(1, keepdims=True) * sn
        v = np.where(hit[:, None], across * (1 - grip), v) * .965
        p = q
    # Irons out what is smaller than a fold. An open edge is only evened out along itself.
    r = rims(tris)
    edge = np.zeros(n, bool)
    edge[r] = True
    keep = ~edge[e[:, 0]] & ~edge[e[:, 1]]
    links = np.concatenate([e[keep | (edge[e].sum(1) == 1)], r])
    for _ in range(irons):
        s, k = np.zeros_like(p), np.zeros(n)
        for x, y in ((0, 1), (1, 0)):
            ok = ~edge[links[:, x]] | edge[links[:, y]]
            np.add.at(s, links[ok, x], p[links[ok, y]])
            np.add.at(k, links[ok, x], 1)
        p = np.where((hold[:, None] > 0) & ~edge[:, None], p, p + .4 * (s / np.maximum(k, 1)[:, None] - p))
    d = np.linalg.norm(A @ p, axis=1) / length
    print(f'{say:8s}{n} points, stretch {d.mean():.3f} (worst {np.percentile(d, 99):.3f}), still moving {np.abs(v).mean():.3f}')
    return p
