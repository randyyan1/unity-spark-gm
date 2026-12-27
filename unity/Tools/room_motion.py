"""Adds the locker room and the players' own rituals to motion.bytes: loosening up on their feet, a sip of water, a knee on the floor,
and the ways men sit when they wait, pray, rest or have lost.

    python3 room_motion.py <folder of .bvh files> <bodies.bytes> <motion.bytes> <out motion.bytes>

People from other sports and from daily life, recorded with sensors: mocap.cs.cmu.edu, in the "Ecstasy Motion" conversion (see
show_motion.py). Free to use, also in products that are sold; footage of real locker rooms and broadcasts is not. Run steady_motion.py
afterwards.

Clips named Seat... are for Performer.Sit, which only takes the body above the hips from them: the chair and the floor place the legs.
"""
import sys
from pathlib import Path

import show_motion as sh
import video_motion as vm

CLIPS = [  # name, file, first and last frame at 30 a second
    # Loosening up by the locker.
    ('PrepShoulders', '83_22', 195, 430), ('PrepArms', '114_12', 52, 278), ('PrepReach', '113_23', 4, 221), ('PrepSides', '14_06', 592, 792),
    ('PrepKnees', '14_20', 228, 436), ('PrepToes', '14_20', 440, 600), ('PrepLegs', '83_22', 745, 1075), ('PrepHop', '14_06', 118, 262),
    ('PrepSwing', '13_29', 480, 690), ('PrepDrink', '80_40', 55, 205), ('PrepDrink2', '79_38', 26, 130),
    # Before the tip.
    ('ChestBeat', '80_49', 215, 455), ('KneelDown', '23_03', 6, 165),
    # On a chair.
    ('SeatPray', '13_05', 130, 305), ('SeatRest', '13_05', 545, 728), ('SeatChin', '13_06', 185, 355), ('SeatChinLap', '14_30', 515, 615),
    ('SeatLegs', '13_04', 130, 240), ('SeatSad', '22_03', 4, 204), ('SeatEasy', '82_05', 40, 380), ('SeatLean', '82_05', 400, 545),
    ('SeatTalk', '86_15', 470, 900),
]


def main():
    folder, _, motion, out = map(Path, sys.argv[1:5])
    files = {f: sh.retarget(folder / (f + '.bvh')) for f in sorted({c[1] for c in CLIPS})}
    vm.add([sh.lay(name, files[file], a, b, sh.SPOT) for name, file, a, b in CLIPS], motion, out)


if __name__ == '__main__':
    main()
