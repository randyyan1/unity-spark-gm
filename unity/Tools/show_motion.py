"""Adds what players do before a game to motion.bytes: run-ups, handshakes, dances, celebrations and standing for the anthem.

    python3 show_motion.py <folder of .bvh files> <bodies.bytes> <motion.bytes> <out motion.bytes>

The recordings are from mocap.cs.cmu.edu (free to use, also in products that are sold), in the "Ecstasy Motion" conversion of 2012,
archive.org/details/cmu-ecstasy-motion-bvh-poser-friendly-2012, 30 pictures a second.
"""
import sys
from pathlib import Path

import numpy as np

import style_motion as sm
import video_motion as vm
from bvh import Bvh

SOURCE = {'Hips': 'hip', 'Spine': 'abdomen', 'Chest': 'chest', 'Neck': 'neck', 'Head': 'head'}
for s, side in (('L', 'Left'), ('R', 'Right')):
    SOURCE.update({'Clavicle' + s: side + 'Collar', 'Arm' + s: side + 'Shldr', 'Forearm' + s: side + 'ForeArm', 'Hand' + s: side + 'Hand', 'Fingers' + s: side + 'Hand',
                   'Thigh' + s: side + 'Thigh', 'Shin' + s: side + 'Shin', 'Foot' + s: side + 'Foot', 'Toe' + s: side + 'Foot'})
TIP = {'Arm': 'ForeArm', 'Forearm': 'Hand', 'Hand': None, 'Fingers': None, 'Thigh': 'Shin', 'Shin': 'Foot'}


def retarget(path):
    b = Bvh(path)
    names = [{'l': 'Left', 'r': 'Right'}[n[0]] + n[1:] if n[0] in 'lr' and n[1].isupper() else n for n in b.names]
    return sm.fit(names, b.offsets, b.rot, b.pos, SOURCE, TIP)


ACTION = 16
RUN, SPOT, MEET = 'run', 'spot', 'meet'
CLIPS = [  # name, file, first and last frame, how it is laid on the floor, the file of the man he meets
    # Coming out: starts at (0, 0) and ends straight ahead.
    ('RunCool', '142_04', 53, 236, RUN), ('RunProud', '142_10', 62, 284, RUN), ('RunElated', '142_06', 68, 180, RUN), ('RunElated2', '142_06', 346, 456, RUN),
    ('RunHappy', '142_08', 78, 202, RUN), ('RunJoy', '142_09', 62, 192, RUN), ('RunJoy2', '142_09', 345, 478, RUN), ('RunSkip', '142_20', 44, 150, RUN),
    ('RunSprint', '143_42', 24, 76, RUN), ('RunLeap', '127_21', 2, 62, RUN),
    # On the spot, facing ahead.
    ('DanceTwist', '141_12', 18, 128, SPOT), ('DanceMacarena', '143_35', 20, 150, SPOT), ('DanceChicken', '143_34', 14, 190, SPOT),
    ('DanceCharleston', '93_03', 8, 94, SPOT),
    ('Flex', '79_94', 54, 214, SPOT), ('ArmsWide', '79_69', 32, 188, SPOT), ('JumpTwist', '143_08', 8, 80, SPOT), ('Archer', '79_86', 22, 152, SPOT),
    ('Shadowbox', '80_10', 26, 180, SPOT), ('RubHands', '79_90', 12, 92, SPOT), ('StretchDown', '80_08', 42, 172, SPOT),
    # Two men: hands meet above (0, 0) at the event, and the other man faces the other way.
    ('HighFiveA', '20_11', 5, 57, MEET, '21_11'), ('HighFiveB', '21_11', 5, 57, MEET, '20_11'), ('LowFiveA', '20_12', 5, 60, MEET, '21_12'), ('LowFiveB', '21_12', 5, 60, MEET, '20_12'),
    ('ShakeA', '18_01', 5, 62, MEET, '19_01'), ('ShakeB', '19_01', 5, 62, MEET, '18_01'),
    # Both men play the same one.
    ('FiveRunning', '141_22', 12, 46, MEET), ('ShakeWalkUp', '141_23', 4, 62, MEET), ('FiveAround', '141_24', 5, 62, MEET), ('SlapBack', '141_28', 5, 87, MEET),
]


def turned(clip, turn, spot):
    """The clip with its path moved so that `spot` is (0, 0) and turned by `turn`."""
    name, tags, event, root, yaw, *rest = clip
    c, s = np.cos(turn), np.sin(turn)
    x, z = (root - spot).T
    yaw = yaw + turn
    return name, tags, event, np.stack([x * c + z * s, z * c - x * s], 1), yaw - 2 * np.pi * np.round(np.median(yaw) / 2 / np.pi), *rest


def lay(name, file, a, b, how, other=None):
    hips, rot, down = file
    pos = vm.fk(hips, rot)[a:b]
    hand = pos[:, vm.IX['FingersR']]
    if how == MEET and other:
        gap = np.linalg.norm(hand - vm.fk(*other[:2])[a:b, vm.IX['FingersR']], axis=1)
        event = int(gap.argmin())
        print(f'{name}: hands {gap.min():.2f} m apart at {event}, within 25 cm {np.flatnonzero(gap < .25)[[0, -1]] if (gap < .25).any() else None}')
    elif how == MEET:
        trunk = pos[:, 0]
        ahead = vm.unit(np.median(rot[a:b, 0, :, 2], axis=0) * [1, 0, 1])
        event = int(((hand - trunk) @ ahead).argmax())      # the hand furthest out in front
    else:
        event = 0
    clip = vm.finish(name, ACTION, hips[a:b], rot[a:b], down[a:b], event)
    root, yaw = clip[3:5]
    if how == RUN:
        way = root[-1] - root[0]
        return turned(clip, -np.arctan2(*way), root[0])
    if how == SPOT:
        return turned(clip, -np.median(yaw), np.median(root, axis=0))
    spot = hand[event][[0, 2]]
    if other:
        there = vm.fk(*other[:2])[a:b]
        spot = (spot + there[event, vm.IX['FingersR']][[0, 2]]) / 2
        way = (there[event, 0] - pos[event, 0])[[0, 2]]
        # Both files share one room: turned by the same half circle, the two stay as they were.
    else:
        way = ((spot - root[event]) * 2)
    return turned(clip, -np.arctan2(*way), spot)


def main():
    folder, _, motion, out = map(Path, sys.argv[1:5])
    files = {f: retarget(folder / (f + '.bvh')) for f in sorted({c[1] for c in CLIPS} | {c[5] for c in CLIPS if len(c) > 5})}
    vm.add([lay(c[0], files[c[1]], *c[2:5], files[c[5]] if len(c) > 5 else None) for c in CLIPS], motion, out)


if __name__ == '__main__':
    main()
