"""Adds everyday footwork to motion.bytes: walking, jogging, stopping, backpedalling and defensive slides.

    python3 style_motion.py <folder of .bvh files> <bodies.bytes> <motion.bytes> <out motion.bytes>

The recordings are from the 100STYLE dataset (Ian Mason, CC BY 4.0), zenodo.org/records/8127870: one actor in a sensor suit, 60
pictures a second. Our players have longer legs, so the same steps carry them about 1.3 times as far.
"""
import sys
from pathlib import Path

import numpy as np

import video_motion as vm
from bvh import Bvh

RUN, DEFEND, IDLE = 1, 2, 8
STEP = 2
CLIPS = [  # name, file, first and last frame of the file, what it is for
    ('Walk1', 'Neutral_FW', 5067, 5427, RUN), ('WalkTurn', 'Neutral_FW', 1407, 1720, RUN), ('WalkStop', 'Neutral_FW', 5787, 5990, RUN | IDLE),
    ('WalkRound', 'Neutral_FW', 6207, 6507, RUN),
    ('Jog1', 'Neutral_FR', 477, 600, RUN), ('JogLeft', 'Neutral_FR', 2937, 3177, RUN), ('JogRight', 'Neutral_FR', 2397, 2600, RUN),
    ('JogCut1', 'Neutral_FR', 957, 1110, RUN), ('JogCut2', 'Neutral_FR', 1797, 1960, RUN), ('JogStop', 'Neutral_FR', 3477, 3660, RUN | IDLE),
    ('JogStopGo', 'Neutral_TR1', 3334, 3700, RUN | IDLE), ('JogSide', 'Neutral_TR1', 1700, 1870, RUN),
    ('Back1', 'Neutral_BR', 3098, 3300, RUN | DEFEND), ('BackLow', 'WideLegs_BR', 2934, 3130, DEFEND),
    ('Slide1', 'BentKnees_SR', 1322, 1480, DEFEND), ('Slide2', 'BentKnees_SR', 1562, 1760, DEFEND), ('SlideCut1', 'BentKnees_SR', 2000, 2300, DEFEND),
    ('SlideWide1', 'WideLegs_SR', 1650, 1860, DEFEND), ('SlideWide2', 'WideLegs_SR', 570, 790, DEFEND), ('SlideCut2', 'WideLegs_SR', 2010, 2200, DEFEND),
    ('SideCut', 'Neutral_SR', 2680, 2940, RUN),
]
SOURCE = {'Hips': 'Hips', 'Spine': 'Chest2', 'Chest': 'Chest4', 'Neck': 'Neck', 'Head': 'Head'}
for s, side in (('L', 'Left'), ('R', 'Right')):
    SOURCE.update({'Clavicle' + s: side + 'Collar', 'Arm' + s: side + 'Shoulder', 'Forearm' + s: side + 'Elbow', 'Hand' + s: side + 'Wrist', 'Fingers' + s: side + 'Wrist',
                   'Thigh' + s: side + 'Hip', 'Shin' + s: side + 'Knee', 'Foot' + s: side + 'Ankle', 'Toe' + s: side + 'Toe'})
TIP = {'Arm': 'Elbow', 'Forearm': 'Wrist', 'Hand': None, 'Fingers': None, 'Thigh': 'Knee', 'Shin': 'Ankle', 'Foot': 'Toe', 'Toe': 'ToeEnd'}
M = np.diag([-1.0, 1, 1])


def arc(a, b):
    """The shortest turn from direction a to direction b."""
    a, b = vm.unit(a), vm.unit(b)
    v = np.cross(a, b)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + a @ b)


def retarget(path):
    """Hips, bone turns and planted feet for a whole file, 30 times a second."""
    b = Bvh(path)
    return fit(b.names, b.offsets, b.rot[::STEP], b.pos[::STEP], SOURCE, TIP)


def fit(names, offsets, turns, places, source, tip):
    """
    Puts a recording on our body. `turns` is how far each joint has turned in the world since standing with the arms out,
    `offsets` where each joint is from its parent in that stance. Right-handed, Y up, facing +Z. `source` names the joint for
    each of our bones and `tip` the next one along the limb.
    """
    at = {n: i for i, n in enumerate(names)}
    turns, places = M @ turns @ M, places @ M
    rot = np.zeros((len(turns), len(vm.NAMES), 3, 3))
    for i, n in enumerate(vm.NAMES):
        rot[:, i] = turns[:, at[source[n]]]
        kind, s = n[:-1], n[-1]
        if kind in tip:
            side = 'Left' if s == 'L' else 'Right'
            rest = offsets[at[side + tip[kind]]] if tip[kind] else np.array([1.0 if s == 'L' else -1, 0, 0])
            rot[:, i] = rot[:, i] @ arc(vm.ENDS[i] - vm.JOINTS[i], M @ rest)
    ours = sum(np.linalg.norm(vm.LOCAL[vm.IX[n]]) for n in ('ShinL', 'FootL'))
    theirs = sum(np.linalg.norm(offsets[at[source[n]]]) for n in ('ShinL', 'FootL'))
    legs = places[:, [at[source['ThighL']], at[source['ThighR']]]].mean(1) * ours / theirs
    hang = (vm.LOCAL[vm.IX['ThighL']] + vm.LOCAL[vm.IX['ThighR']]) / 2
    hips = legs - np.einsum('nij,j->ni', rot[:, 0], hang)
    floor = vm.JOINTS[vm.IX['ToeL'], 1]

    def touching():
        toes = vm.fk(hips, rot)[:, [vm.IX['ToeL'], vm.IX['ToeR']]]
        speed = np.linalg.norm(np.gradient(toes, axis=0), axis=2) * vm.FPS
        return toes, (toes[..., 1] < np.percentile(toes[..., 1], 10) + .05) & (speed < 1)
    toes, down = touching()
    rot = vm.feet_flat(rot, down)
    toes, down = touching()
    # In a sprint no foot ever stands still for long.
    hips[:, 1] += floor - (np.median(toes[..., 1][down]) if down.any() else np.percentile(toes[..., 1], 5))
    hips, rot = vm.pin(hips, rot, down)
    return hips, rot, down


def main():
    folder, _, motion, out = map(Path, sys.argv[1:5])
    files = {f: retarget(folder / (f + '.bvh')) for f in sorted({c[1] for c in CLIPS})}
    clips = [vm.finish(name, tags, *(x[a // STEP:b // STEP] for x in files[file]), -1) for name, file, a, b, tags in CLIPS]
    vm.add(clips, motion, out)


if __name__ == '__main__':
    main()
