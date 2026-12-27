"""Adds how people stand about to motion.bytes, and their first steps from standing.

    python3 stand_motion.py <folder of .bvh files> <bodies.bytes> <motion.bytes> <out motion.bytes>

A man waiting for a bus, one who listens to a friend and one who does the talking, two men throwing a ball to each other (CMU, in the
"Ecstasy Motion" conversion, see show_motion.py), and arms folded, on the hips or hanging (100STYLE, CC BY 4.0, see style_motion.py). The
files of both go into one folder. Run steady_motion.py afterwards.
"""
import sys
from pathlib import Path

import numpy as np

import show_motion as sh
import style_motion as sm
import video_motion as vm

RUN, STAND = 1, 64
CLIPS = [  # name, file, first and last frame at 30 a second, what it is for
    ('StandWait1', '40_10', 12, 196, STAND), ('StandWait2', '40_10', 650, 752, STAND), ('StandWait3', '40_10', 1132, 1314, STAND), ('StandWait4', '40_11', 12, 180, STAND),
    ('StandListen', '18_08', 38, 272, STAND), ('StandEasy1', '77_02', 14, 160, STAND), ('StandEasy2', '82_08', 20, 230, STAND),
    ('StandHips', 'Akimbo_ID', 220, 280, STAND), ('StandFolded', 'ArmsFolded_ID', 240, 300, STAND), ('StandSide', 'ArmsBySide_ID', 250, 310, STAND),
    ('TalkHands', '19_08', 30, 518, STAND), ('StandReady', '34_01', 188, 228, STAND),
    ('WalkStart', '82_08', 236, 420, RUN), ('JogStart1', '104_06', 6, 84, RUN), ('JogStart2', '104_08', 6, 78, RUN), ('JogStop2', '104_09', 3, 87, RUN),
]


def close(rot):
    """The people in the recordings are narrower than our players and wore a suit: hanging arms come in by five degrees, or a team looks like a row of bouncers."""
    rot = rot.copy()
    for s, way in (('L', 1), ('R', -1)):
        ahead = vm.unit(rot[:, 0, :, 2])
        k = np.zeros((len(rot), 3, 3))
        k[:, 0, 1], k[:, 0, 2], k[:, 1, 2] = -ahead[:, 2], ahead[:, 1], -ahead[:, 0]
        k -= np.swapaxes(k, 1, 2)
        a = np.radians(5) * way
        turn = np.eye(3) + np.sin(a) * k + (1 - np.cos(a)) * k @ k
        for b in ('Arm', 'Forearm', 'Hand', 'Fingers'):
            rot[:, vm.IX[b + s]] = turn @ rot[:, vm.IX[b + s]]
    return rot


def main():
    folder, _, motion, out = map(Path, sys.argv[1:5])
    files = {f: (sm if f.endswith('_ID') else sh).retarget(folder / (f + '.bvh')) for f in sorted({c[1] for c in CLIPS})}
    clips = []
    for name, file, a, b, tags in CLIPS:
        hips, rot, down = (x[a:b] for x in files[file])
        hangs = tags == STAND and name not in ('StandHips', 'StandFolded', 'TalkHands')
        clips.append(vm.finish(name, tags, hips, close(rot) if hangs else rot, down, -1))
    vm.add(clips, motion, out)


if __name__ == '__main__':
    main()
