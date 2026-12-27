"""Adds the moves of Anderson Rohr's "Free Mocap Pack 09: Basketball" to motion.bytes.

    python3 pack_motion.py <Rokoko_Default folder of the pack> <bodies.bytes> <motion.bytes> <out motion.bytes>

The pack (andersonrohr.gumroad.com/l/mocap_pack9) was recorded in a sensor suit and is free in personal and commercial projects,
but may not be passed on, so keep its files out of the repository. Needs ufbx, numpy and scipy.
"""
import sys
from pathlib import Path

import numpy as np
import ufbx

import style_motion as sm
import video_motion as vm

DEFEND, DRIBBLE = 2, 4
# Clips go in as a right-hander would do them. 'high' lines up on the hands at their highest and
# 'reach' on the arms at their longest, 'behind' on a hand at its furthest behind the back. The first few pictures of every file are the actor with his arms out.
ACTIONS = [
    ('SuitJumpShot', '18_Mid_Range_Jump_Shot', 165, 218, 'high'), ('SuitThree', '22_Three_Point_Shot', 130, 186, 'high'),
    ('SuitSetShot', '17_Mid_Range_Shot', 158, 214, 'high'), ('SuitFreeThrow', '21_Free_Throw', 160, 262, 'high'),
    ('SuitLayup', '16_Layup', 118, 182, 'high'),
    ('SuitDunk1', '19_Slam_Dunk_01', 44, 112, 'high'), ('SuitDunk2', '20_Slam_Dunk_02', 20, 90, 'high'),
    ('SuitBlock1', '13_Defense_And_Block', 88, 143, 'high'), ('SuitBlock2', '14_Shot_Block_01', 40, 95, 'high'), ('SuitBlock3', '15_Shot_Block_02', 16, 70, 'high'),
    ('SuitChestPass', '08_Chest_Pass_01', 146, 192, 'reach'), ('SuitRunPass', '09_Chest_Pass_02', 76, 114, 'reach'),
    ('SuitBackPass', '10_Behind_The_Back_Pass', 156, 200, 'behind'), ('SuitInbound', '11_Inbound_Pass_01', 278, 314, 'reach'),
    ('SuitLeap', '23_Game_Winning_Shot', 180, 228, 'high'), ('SuitCheer', '23_Game_Winning_Shot', 250, 384, 'high'),      # after the last basket
]
MOVES = [
    ('SuitDefend1', '12_Defensive_Stance', 130, 330, DEFEND), ('SuitDefend2', '12_Defensive_Stance', 330, 578, DEFEND),
    ('SuitDribble1', '02_Dribble_01', 10, 282, DRIBBLE), ('SuitDribble2', '03_Dribble_02', 30, 130, DRIBBLE),
    ('SuitDribble3', '04_Dribble_03', 380, 460, DRIBBLE), ('SuitDribble4', '04_Dribble_03', 556, 600, DRIBBLE), ('SuitDribble5', '04_Dribble_03', 640, 700, DRIBBLE),
    ('SuitDribble6', '04_Dribble_03', 770, 850, DRIBBLE), ('SuitDribble7', '05_Dribble_04', 62, 110, DRIBBLE), ('SuitDribble8', '05_Dribble_04', 338, 398, DRIBBLE),
    ('SuitDribble9', '05_Dribble_04', 544, 604, DRIBBLE), ('SuitDribble10', '06_Dribble_05', 120, 260, DRIBBLE), ('SuitDribble11', '07_Dribble_06', 120, 192, DRIBBLE),
    ('SuitDribble12', '07_Dribble_06', 404, 470, DRIBBLE), ('SuitDribble13', '01_Stationary_Dribble', 140, 240, DRIBBLE),
]
# The ball from one hand to the other: when it hits the floor. All go in from right to left, so those that went from left to right ('turned') are mirrored. Spins turn to his right, off a right-hand dribble.
HANDLES = [
    ('SuitCross1', '04_Dribble_03', 90, 130, 109, False), ('SuitCross2', '05_Dribble_04', 46, 86, 64, False), ('SuitCross3', '07_Dribble_06', 44, 82, 63, False),
    ('SuitCross4', '04_Dribble_03', 184, 222, 202, True), ('SuitCross5', '05_Dribble_04', 112, 150, 129, True), ('SuitCross6', '07_Dribble_06', 126, 164, 143, True),
    ('SuitLegs1', '02_Dribble_01', 162, 202, 181, True), ('SuitLegs2', '04_Dribble_03', 284, 322, 302, True), ('SuitLegs3', '05_Dribble_04', 190, 228, 208, True),
    ('SuitLegs4', '06_Dribble_05', 114, 152, 132, True), ('SuitLegs5', '06_Dribble_05', 200, 236, 216, True),
    ('SuitBehind', '04_Dribble_03', 384, 422, 406, True),
    ('SuitSpin1', '05_Dribble_04', 546, 596, 566, True), ('SuitSpin2', '04_Dribble_03', 770, 822, 792, True),
]
SOURCE = {'Hips': 'Hips', 'Spine': 'Spine2', 'Chest': 'Spine4', 'Neck': 'Neck', 'Head': 'Head'}
for s, side in (('L', 'Left'), ('R', 'Right')):
    SOURCE.update({'Clavicle' + s: side + 'Shoulder', 'Arm' + s: side + 'Arm', 'Forearm' + s: side + 'ForeArm', 'Hand' + s: side + 'Hand', 'Fingers' + s: side + 'Hand',
                   'Thigh' + s: side + 'Thigh', 'Shin' + s: side + 'Shin', 'Foot' + s: side + 'Foot', 'Toe' + s: side + 'Toe'})
TIP = {'Arm': 'ForeArm', 'Forearm': 'Hand', 'Hand': None, 'Fingers': None, 'Thigh': 'Shin', 'Shin': 'Foot', 'Foot': 'Toe', 'Toe': 'ToeTip'}


def matrix(m):
    return np.array([[c.x, c.y, c.z] for c in (m.c0, m.c1, m.c2)]).T, np.array([m.c3.x, m.c3.y, m.c3.z])


def load(path):
    """Every joint's turn since the stance with the arms out, and its place, 30 times a second."""
    scene = ufbx.load_file(str(path))
    ids = [i for i, n in enumerate(scene.nodes) if n.name in set(SOURCE.values()) | {'LeftToeTip', 'RightToeTip'}]
    names = [scene.nodes[i].name for i in ids]
    rest = [matrix(scene.nodes[i].node_to_world) for i in ids]
    offsets = np.array([p - next((rest[names.index(u.name)][1] for u in above(scene.nodes[i]) if u.name in names), p) for i, (_, p) in zip(ids, rest)])
    stack = scene.anim_stacks[0]
    turns, places = [], []
    for t in np.arange(stack.time_begin, stack.time_end, 1 / vm.FPS):
        now = scene.evaluate(stack.anim, t)
        frame = [matrix(now.nodes[i].node_to_world) for i in ids]
        turns.append([straight(r) @ straight(q).T for (r, _), (q, _) in zip(frame, rest)])
        places.append([p for _, p in frame])
    return names, offsets, np.array(turns), np.array(places)


def above(node):
    while node.parent:
        node = node.parent
        yield node


def straight(m):
    return m / np.linalg.norm(m, axis=0)


TWIN = [vm.IX[n[:-1] + {'L': 'R', 'R': 'L'}[n[-1]]] if n[-1] in 'LR' and n[:-1] + 'L' in vm.IX else i for i, n in enumerate(vm.NAMES)]


def mirror(hips, rot, down):
    flip = np.diag([-1.0, 1, 1])
    return hips * [-1, 1, 1], flip @ rot[:, TWIN] @ flip, down[:, ::-1]


def action(name, hips, rot, down, moment):
    hands = vm.fk(hips, rot)[:, [vm.IX['HandL'], vm.IX['HandR']]]
    chest = vm.fk(hips, rot)[:, vm.IX['Chest']]
    ahead = np.einsum('nki,ni->nk', hands - chest[:, None], rot[:, vm.IX['Chest'], :, 2])
    if moment == 'high':
        event = int(hands[..., 1].max(1).argmax())
        left, right = hands[event, :, 1]
    elif moment == 'behind':
        event = int(ahead.min(1).argmin())
        right, left = ahead[event]
    else:
        far = np.linalg.norm((hands - chest[:, None])[..., [0, 2]], axis=2)
        event = int(far.mean(1).argmax())
        left, right = far[event]
    if left > right + .15:
        hips, rot, down = mirror(hips, rot, down)
    return vm.finish(name, vm.ACTION, hips, rot, down, event)


def handle(name, clip, floor, turned):
    return vm.finish(name, vm.ACTION, *(mirror(*clip) if turned else clip), floor)


def main():
    folder, _, motion, out = map(Path, sys.argv[1:5])
    files = {f: sm.fit(*load(folder / (f + '.fbx')), SOURCE, TIP) for f in sorted({c[1] for c in ACTIONS + MOVES + HANDLES})}
    clips = [action(name, *(x[a:b] for x in files[file]), moment) for name, file, a, b, moment in ACTIONS]
    clips += [vm.finish(name, tags, *(x[a:b] for x in files[file]), -1) for name, file, a, b, tags in MOVES]
    clips += [handle(name, [x[a:b] for x in files[file]], floor - a, turned) for name, file, a, b, floor, turned in HANDLES]
    vm.add(clips, motion, out)


if __name__ == '__main__':
    main()
