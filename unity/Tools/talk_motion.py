"""Adds how people use their hands when they talk to motion.bytes, for the coaches.

    python3 talk_motion.py <folder of .bvh files> <bodies.bytes> <motion.bytes> <out motion.bytes>

People who tell a story, explain something at a board and quarrel, recorded with sensors: mocap.cs.cmu.edu, in the "Ecstasy Motion"
conversion (see show_motion.py). Performer.Talk only takes the arms and the back from them, so it does not matter that some walk about
meanwhile. Run steady_motion.py afterwards.
"""
import sys
from pathlib import Path

import show_motion as sh
import video_motion as vm

CLIPS = [  # name, file, first and last frame at 30 a second
    ('TalkStory1', '138_33', 12, 262), ('TalkStory2', '138_34', 13, 190), ('TalkStory3', '138_47', 12, 171), ('TalkStory4', '138_52', 12, 215),
    ('TalkStory5', '138_27', 12, 235),
    ('TalkHard1', '19_10', 26, 440), ('TalkHard2', '19_11', 28, 470), ('TalkHard3', '80_48', 40, 262),
    ('TalkWide', '19_10', 45, 125), ('TalkBoard', '80_14', 35, 395),
]


def main():
    folder, _, motion, out = map(Path, sys.argv[1:5])
    files = {f: sh.retarget(folder / (f + '.bvh')) for f in sorted({c[1] for c in CLIPS})}
    vm.add([sh.lay(name, files[file], a, b, sh.SPOT) for name, file, a, b in CLIPS], motion, out)


if __name__ == '__main__':
    main()
