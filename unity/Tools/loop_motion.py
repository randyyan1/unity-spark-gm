"""Adds runs that go on for ever to motion.bytes: one stride of a recording, closed into a circle.

    python3 loop_motion.py <folder of .bvh files> <bodies.bytes> <motion.bytes> <out motion.bytes>

The recordings of running are a second long, and a body that has to start another one at every stride looks like it. Here the two
pictures of a run that are most alike, one stride apart, are made one, and what little they differ is spread over the stride.
Three strides are stored, the event is the length of one, and the game goes round in them. From the CMU database (see show_motion.py).
"""
import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

import show_motion as sh
import video_motion as vm

RUN = 1
CLIPS = [('LoopJog', '113_07'), ('LoopRun1', '16_35'), ('LoopRun2', '35_17'), ('LoopRun3', '09_08'), ('LoopRun4', '35_21'), ('LoopFast1', '16_45'), ('LoopFast2', '127_07')]


def heading(rot):
    return np.unwrap(np.arctan2(rot[:, 0, 0, 2], rot[:, 0, 2, 2]))


def stride(hips, rot):
    """First picture and length of the stride that comes back best to where it began."""
    yaw = heading(rot)
    own = np.einsum('nij,nbjk->nbik', Rotation.from_rotvec(-yaw[:, None] * [0, 1, 0]).as_matrix(), rot)
    best = (9, 0, 0)
    for n in range(15, min(30, len(hips) - 8)):
        for a in range(4, len(hips) - n - 3):
            if np.linalg.norm((hips[a + n] - hips[a])[[0, 2]]) / n * vm.FPS < 2.2:
                continue
            gap = np.linalg.norm(own[a:a + 3] - own[a + n:a + n + 3], axis=(2, 3)).mean() + 2 * abs(hips[a:a + 3, 1] - hips[a + n:a + n + 3, 1]).mean() + abs(yaw[a + n] - yaw[a]) / 2
            best = min(best, (gap, a, n))
    return best


def close(name, hips, rot, down):
    gap, a, n = stride(hips, rot)
    hips, rot, down = hips[a:a + n + 1].copy(), rot[a:a + n + 1], down[a:a + n]
    # Straight ahead, along +Z.
    way = hips[-1] - hips[0]
    turn = Rotation.from_rotvec([0, -np.arctan2(way[0], way[2]), 0]).as_matrix()
    hips, rot = (hips - hips[0] * [1, 0, 1]) @ turn.T, turn @ rot
    part = np.linspace(0, 1, n + 1)[:-1]
    ends = Rotation.from_matrix(rot[-1]).inv() * Rotation.from_matrix(rot[0])
    out = np.stack([rot[k] @ Rotation.from_rotvec(ends.as_rotvec() * part[k]).as_matrix() for k in range(n)])
    hips = hips[:-1] + (hips[0] - hips[-1]) * [1, 1, 0] * part[:, None]
    on = np.linalg.norm(way[[0, 2]])
    hips = np.concatenate([hips + [0, 0, on * k] for k in range(3)] + [hips[:1] + [0, 0, on * 3]])
    print(f'{name}: {n} pictures, {on / n * vm.FPS:.1f} m/s, ends {gap:.2f} apart')
    rot = np.concatenate([out] * 3 + [out[:1]])
    # Three equal strides, so the middle one is as smooth at both ends as in between.
    return vm.finish(name, RUN, hips, rot, np.concatenate([down] * 3 + [down[:1]]), n, facing=np.zeros(len(hips)))


def main():
    folder, _, motion, out = map(Path, sys.argv[1:5])
    vm.add([close(name, *sh.retarget(folder / (f + '.bvh'))) for name, f in CLIPS], motion, out)


if __name__ == '__main__':
    main()
