"""Takes the shakes out of recordings in motion.bytes, and leaves the smooth ones as they are.

    python3 steady_motion.py <motion.bytes> <bodies.bytes> <out motion.bytes>

Old recordings have bones that jump for a picture or two where a marker was hidden, and all of them tremble a little. A bone that turns
back on itself within three pictures is put in line with its neighbours; after that every bone is averaged over as many
pictures as it trembles. Planted feet are then put back where they stood. Running it twice changes next to nothing.
"""
import struct
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial.transform import Rotation

JUMP = 9.0          # radians a second there and back again within three pictures: no joint does that
CALM = 1.0          # this much trembling (same unit, on average) is left alone
FPS = 30


def turning(q):
    """How fast each bone turns between pictures, in its own frame, radians a second."""
    n, b = q.shape[:2]
    a = Rotation.from_quat(q[:-1].reshape(-1, 4)).inv() * Rotation.from_quat(q[1:].reshape(-1, 4))
    return a.as_rotvec().reshape(n - 1, b, 3) * FPS


def tremble(q):
    """How hard a bone turns back on itself around each picture."""
    d = np.diff(turning(q), axis=0)
    back = np.sqrt(np.maximum(-(d[1:] * d[:-1]).sum(2), 0))      # between pictures k+1 and k+2
    out = np.zeros(q.shape[:2])
    out[1:-2] = np.maximum(out[1:-2], back)
    out[2:-1] = np.maximum(out[2:-1], back)
    return out


def same_side(q):
    q = q.copy()
    for k in range(1, len(q)):
        q[k] *= np.where((q[k] * q[k - 1]).sum(1, keepdims=True) < 0, -1, 1)
    return q


def unit(q):
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def steady(q, mend=True):
    q = same_side(unit(q))
    n = len(q)
    if n < 8:
        return q
    for _ in range(3 if mend else 0):
        bad = tremble(q) > JUMP
        for b in np.flatnonzero(bad.any(0)):
            good = ~bad[:, b]
            good[[0, -1]] = True
            if good.sum() > 3:
                q[:, b] = np.stack([np.interp(np.arange(n), np.flatnonzero(good), q[good, b, i]) for i in range(4)], 1)
        q = unit(q)
    shake = np.sqrt((tremble(q) ** 2).mean(0))
    for b in np.flatnonzero(shake > CALM):
        q[:, b] = gaussian_filter1d(q[:, b], min(1.6, .6 + .22 * (shake[b] - CALM)), axis=0, mode='nearest')
    return unit(q)


def contacts(c):
    """A foot does not come down or leave for one or two pictures."""
    c = c.copy()
    for bit in (1, 2):
        on = (c & bit) > 0
        k = 0
        while k < len(on):
            e = k
            while e < len(on) and on[e] == on[k]:
                e += 1
            if e - k <= 2 and k > 0 and e < len(on):
                on[k:e] = on[k - 1]
            k = e
        c = np.where(on, c | bit, c & (3 - bit))
    return c.astype(np.uint8)


def model(vm, q):
    """Every bone's turn against the body, from its turn against the bone it hangs from."""
    m = Rotation.from_quat(q.reshape(-1, 4)).as_matrix().reshape(q.shape[:2] + (3, 3))
    for i, p in enumerate(vm.PARENTS):
        if p >= 0:
            m[:, i] = m[:, p] @ m[:, i]
    return m


def together(vm, q):
    """
    Smooths how each bone stands in the body instead of how it bends against the one before it. In some recordings the two shake
    against each other, and taking the shake out of one alone throws the hand about more than before.
    """
    n, b = q.shape[:2]
    m = same_side(Rotation.from_matrix(model(vm, q).reshape(-1, 3, 3)).as_quat().reshape(n, b, 4))
    shake = tremble(m)
    for i in range(b):
        near = np.clip(gaussian_filter1d((shake[:, i] > CALM * 2).astype(float), 2, mode='nearest') * 3, 0, 1)[:, None]
        m[:, i] += near * (gaussian_filter1d(m[:, i], 1.3, axis=0, mode='nearest') - m[:, i])
    m = Rotation.from_quat(unit(m).reshape(-1, 4)).as_matrix().reshape(n, b, 3, 3)
    own = np.stack([m[:, i] if p < 0 else np.swapaxes(m[:, p], 1, 2) @ m[:, i] for i, p in enumerate(vm.PARENTS)], 1)
    return Rotation.from_matrix(own.reshape(-1, 3, 3)).as_quat().reshape(n, b, 4)


def hardest(vm, hips, q):
    """The hardest any joint is thrown about in the clip."""
    return np.linalg.norm(np.diff(vm.fk(hips, model(vm, q)), 2, axis=0), axis=2).max() if len(q) > 2 else 0


def main():
    import video_motion as vm
    motion, _, out = map(Path, sys.argv[1:4])
    d = motion.read_bytes()
    bones, _, count = struct.unpack_from('<HHH', d, 8)
    o, blob = 14, bytearray(d[:14])
    for _ in range(count):
        n = d[o]
        name = d[o + 1:o + 1 + n].decode()
        length = struct.unpack_from('<H', d, o + 3 + n)[0]
        blob += d[o:o + 7 + n]
        o += 7 + n
        path = np.frombuffer(d, '<f4', length * 6, o).reshape(length, 6).astype(float)
        o += length * 24
        q = unit(np.frombuffer(d, '<i2', length * bones * 4, o).reshape(length, bones, 4) / 32767.)
        o += length * bones * 8
        down = contacts(np.frombuffer(d, 'u1', length, o))
        o += length
        before = tremble(q)
        rough = hardest(vm, path[:, 3:6], q)
        new = steady(q)
        if hardest(vm, path[:, 3:6], new) > rough:      # what looked like jumps was a quick move
            new = steady(q, False)
        if hardest(vm, path[:, 3:6], new) > rough * 1.1:
            new = together(vm, q) if length >= 8 else same_side(q)
        if hardest(vm, path[:, 3:6], new) > rough * 1.1:
            new = same_side(q)
        if length >= 8:
            hips = path[:, 3:6]
            path[:, 3:6] = hips + np.clip(gaussian_filter1d(hips, .8, axis=0, mode='nearest') - hips, -.03, .03) * (before.mean() > CALM)
            # Legs reach for where the feet were, or a softened knee would let them slide.
            old, rot = model(vm, q), model(vm, new)
            was, pos = vm.fk(path[:, 3:6], old), vm.fk(path[:, 3:6], rot)
            for s in 'LR':
                t, k, f = (vm.IX[x + s] for x in ('Thigh', 'Shin', 'Foot'))
                goal = np.stack([gaussian_filter1d(was[:, f, a], .7, mode='nearest') for a in range(3)], 1)
                a, c = np.linalg.norm(vm.LOCAL[k]), np.linalg.norm(vm.LOCAL[f])
                way = goal - pos[:, t]
                far = np.clip(np.linalg.norm(way, axis=1), .3, a + c - .004)
                way = vm.unit(way)
                knee = pos[:, k] - pos[:, t]
                bend = vm.unit(knee - (knee * way).sum(1, keepdims=True) * way + rot[:, t] @ np.array([0, 0, .03]))
                cos = np.clip((a * a + far * far - c * c) / (2 * a * far), -1, 1)
                at = pos[:, t] + (way * cos[:, None] + bend * np.sqrt(1 - cos ** 2)[:, None]) * a
                end = pos[:, t] + way * far[:, None]
                for i, (x, y) in ((t, (pos[:, t], at)), (k, (at, end))):
                    tip = {t: k, k: f}[i]
                    now = vm.unit(rot[:, i] @ vm.LOCAL[tip])
                    want = vm.unit(y - x)
                    axis = np.cross(now, want)
                    size = np.linalg.norm(axis, axis=1, keepdims=True)
                    angle = np.arctan2(size[:, 0], (now * want).sum(1))
                    turn = Rotation.from_rotvec(axis / np.maximum(size, 1e-9) * angle[:, None]).as_matrix()
                    rot[:, i] = turn @ rot[:, i]
                own = {i: rot[:, i] if vm.PARENTS[i] < 0 else np.swapaxes(rot[:, vm.PARENTS[i]], 1, 2) @ rot[:, i] for i in (t, k, f)}
                for i, m in own.items():
                    new[:, i] = Rotation.from_matrix(m).as_quat()
        blob += path.astype('<f4').tobytes() + np.round(same_side(unit(new)) * 32767).astype('<i2').tobytes() + down.tobytes()
        after = tremble(new)
        if before.max() > JUMP or before.mean() > CALM:
            print(f'{name:18s} worst jump {before.max():5.1f} to {after.max():4.1f}, trembling {np.sqrt((before ** 2).mean()):4.2f} to {np.sqrt((after ** 2).mean()):4.2f}')
    out.write_bytes(bytes(blob) + d[o:])


if __name__ == '__main__':
    main()
