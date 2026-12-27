"""Adds what players do in a game to motion.bytes: rebounds, contests, steals, falls, stumbles, complaints, celebrations, starts and stops.

    python3 play_motion.py <folder of .bvh files> <bodies.bytes> <motion.bytes> <out motion.bytes>

The same recordings from mocap.cs.cmu.edu as show_motion.py. Run steady_motion.py afterwards.
"""
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d, minimum_filter1d

import show_motion as show
import video_motion as vm

RUN, IDLE, ACTION = 1, 8, 16
# How thick the body is around each joint, so that a man who lies down rests on the floor and not in it.
THICK = {'Hips': .11, 'Spine': .11, 'Chest': .12, 'Neck': .07, 'Head': .1, 'Arm': .06, 'Forearm': .05, 'Hand': .03, 'Fingers': .02, 'Thigh': .09, 'Shin': .06}

ACTIONS = [  # name, file, first and last frame, the frame that lands on the match's clock, 'down' when he ends up on the floor, 'back' when it is played backwards
    # Up for a ball: the top of the jump. Both start from a gather and land on two feet.
    ('Rebound1', '13_40', 6, 78, 46), ('Rebound2', '13_39', 6, 86, 49), ('Rebound3', '13_42', 14, 92, 53), ('Rebound4', '16_01', 12, 74, 40), ('TipUp', '14_07', 418, 462, 436),
    # A hand in his face, and a hand at the ball.
    ('Contest1', '144_28', 18, 54, 33), ('Contest2', '14_09', 483, 520, 500), ('Contest3', '14_08', 236, 292, 257),
    ('Swipe1', '144_28', 132, 176, 151), ('Swipe2', '144_28', 70, 114, 90), ('SwipeLow', '144_24', 508, 556, 530),
    # Off his feet: when he hits the floor.
    ('FallBack', '90_18', 14, 60, 31, 'down'), ('GetUp', '77_16', 56, 122, 90, 'down'),
    ('StumbleBack', '127_05', 9, 56, 22), ('StumbleAhead', '104_13', 14, 62, 35),
    # A hop back is a hop ahead the other way round.
    ('HopBack', '83_46', 52, 104, 77, 'back'),
    # What he thinks of it.
    ('Upset', '79_74', 97, 140, 121), ('HeadDown', '79_71', 38, 112, 77), ('Argue1', '80_48', 90, 160, 103), ('Argue2', '80_48', 160, 252, 213), ('What', '18_10', 26, 92, 54),
    ('Protest', '18_10', 372, 414, 396), ('Shrug', '141_21', 10, 44, 27), ('Point', '13_27', 528, 576, 556), ('Clap', '80_43', 22, 150, 40), ('ClapFast', '80_43', 126, 226, 150),
]
MOVES = [  # name, file, first and last frame, what it is for
    ('RunHard1', '127_07', 2, 37, RUN), ('RunRight1', '127_09', 2, 48, RUN), ('RunLeft1', '127_11', 2, 50, RUN), ('SideLeft', '127_13', 2, 46, RUN), ('SideRight', '127_14', 2, 37, RUN),
    ('CutLeft', '127_15', 2, 40, RUN), ('CutRight', '127_16', 2, None, RUN), ('StopGo1', '127_17', 2, 95, RUN), ('StopGo2', '127_20', 2, 90, RUN), ('RunBendLeft', '128_02', 2, 41, RUN),
    ('RunBendRight', '128_03', 2, None, RUN), ('StartRun1', '104_53', 24, 74, RUN), ('StartRun2', '104_54', 24, None, RUN), ('StartRun3', '143_03', 28, 59, RUN),
    ('RunStop1', '104_56', 2, 70, RUN), ('RunStop2', '104_57', 2, 70, RUN), ('RunStop3', '143_02', 2, 44, RUN),
]


def grounded(hips, rot):
    """They fell on a mat and got up from a box. Whatever part of the body is lowest is put on the floor, and stays there."""
    thick = np.array([THICK.get(n if n in THICK else n[:-1], vm.JOINTS[i][1] if n[:4] in ('Foot', 'ToeL', 'ToeR') else .03) for i, n in enumerate(vm.NAMES)])
    over = (vm.fk(hips, rot)[..., 1] - thick).min(1)
    hips = hips.copy()
    hips[:, 1] -= gaussian_filter1d(minimum_filter1d(over, 3), 1.2)
    return hips


def facing(hips, rot):
    """Which way he faces: a man on his back has no heading of his own, so there it is where his feet point."""
    pos = vm.fk(hips, rot)
    level = pos[:, vm.IX['Chest'], 1] - pos[:, 0, 1]
    ahead, away = rot[:, 0, :, 2], pos[:, 0] - pos[:, vm.IX['Chest']]
    if level[0] > level[-1]:            # going down: he keeps the heading he had
        return np.full(len(hips), np.arctan2(ahead[:5, 0].mean(), ahead[:5, 2].mean()))
    lay, up = np.arctan2(away[:5, 0].mean(), away[:5, 2].mean()), np.arctan2(ahead[-5:, 0].mean(), ahead[-5:, 2].mean())
    turn = (up - lay + np.pi) % (2 * np.pi) - np.pi
    t = np.linspace(0, 1, len(hips))
    return lay + turn * t * t * (3 - 2 * t)


def main():
    folder, _, motion, out = map(Path, sys.argv[1:5])
    files = {f: show.retarget(folder / (f + '.bvh')) for f in sorted({c[1] for c in ACTIONS + MOVES})}
    clips = []
    for name, file, a, b, event, *how in ACTIONS:
        hips, rot, down = (x[a:b] for x in files[file])
        event -= a
        way = None
        if 'down' in how:
            hips = grounded(hips, rot)
            way = facing(hips, rot)
        if 'back' in how:
            hips, rot, down, event = hips[::-1], rot[::-1], down[::-1], len(hips) - 1 - event
        clips.append(vm.finish(name, ACTION, hips, rot, down, event, way))
    clips += [vm.finish(name, tags, *(x[a:b] for x in files[file]), -1) for name, file, a, b, tags in MOVES]
    vm.add(clips, motion, out)


if __name__ == '__main__':
    main()
