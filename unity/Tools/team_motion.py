"""Adds team celebrations, a few more ways to sit, and friendly locker-room moves to motion.bytes.

    python3 team_motion.py <folder of .bvh files> <bodies.bytes> <motion.bytes> <out motion.bytes>

CMU Graphics Lab Motion Capture Database, "Ecstasy Motion" conversion (see show_motion.py). Free to use, also in products that are
sold. Run steady_motion.py afterwards.
"""
import sys
from pathlib import Path

import show_motion as sh
import video_motion as vm

CLIPS = [  # name, file, first and last frame at 30 a second
    # Celebrations.
    ('PartyCharleston', '93_04', 0, 126), ('PartyLindy', '93_03', 0, 110), ('PartyWhirl', '55_01', 20, 300),
    ('PartyHappy', '142_08', 60, 330), ('PartyJoy', '142_09', 40, 300), ('PartyMoves', '131_01', 0, 248),
    ('PartyBreak', '85_01', 0, 249), ('PartyMoonwalk', '90_28', 0, 192),
    # Sitting down and getting up.
    ('SeatDownLow', '75_17', 0, 81), ('SeatDownHigh', '75_18', 0, 75), ('SeatStool', '141_17', 0, 140), ('SeatSitGetUp', '143_18', 0, 188),
    # Friendly moves between team-mates (one of the two people each).
    ('MateShoulder', '22_04', 0, 130), ('MateRub', '22_09', 0, 134), ('MateSoda', '22_13', 0, 229), ('MateChat', '18_12', 0, 313),
    ('MateLinkArms', '20_02', 0, 57),
]


def main():
    folder, _, motion, out = map(Path, sys.argv[1:5])
    files = {f: sh.retarget(folder / (f + '.bvh')) for f in sorted({c[1] for c in CLIPS})}
    vm.add([sh.lay(name, files[file], a, b, sh.SPOT) for name, file, a, b in CLIPS], motion, out)


if __name__ == '__main__':
    main()
