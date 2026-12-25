"""Retargets CMU basketball motion capture onto our body and packs it for the animation system.

    python3 build_motion.py <folder of .bvh files> <bodies.bytes> <out dir>

The capture data comes from mocap.cs.cmu.edu (free for any use), in Bruce Hahne's BVH conversion.
"""
import struct
import sys
from pathlib import Path

import numpy as np

from bvh import Bvh

SRC, BODY, OUT = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
FPS = 30
STEP = 4  # the capture runs at 120 a second

RUN, DEFEND, DRIBBLE, IDLE, ACTION = 1, 2, 4, 8, 16
LOCOMOTION = [(f'78_{i:02d}', 0, None, RUN) for i in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12)]
LOCOMOTION += [(f'78_{i}', 0, None, RUN | IDLE) for i in (18, 19)] + [('16_31', 0, None, RUN | IDLE), ('16_35', 0, None, RUN), ('16_36', 0, None, RUN)]
LOCOMOTION += [('118_01', 540, 713, IDLE), ('13_39', 280, 350, IDLE), ('86_14', 0, 420, IDLE | RUN), ('86_14', 2400, 3300, IDLE | RUN), ('86_14', 3900, 4900, IDLE | RUN)]
LOCOMOTION += [(f'78_{i}', a, None, DEFEND) for i, a in ((24, 90), (25, 60), (26, 60), (27, 60), (28, 20), (29, 0))] + [('102_28', 20, None, DEFEND)]
LOCOMOTION += [(f'06_{i:02d}', 0, None, DRIBBLE) for i in (2, 3, 4, 5, 6, 8, 9, 10, 11, 12)]
LOCOMOTION += [('06_13', 0, 2400, DRIBBLE), ('78_15', 0, None, DRIBBLE | RUN), ('78_16', 0, None, DRIBBLE | RUN), ('78_20', 40, None, DRIBBLE), ('78_21', 40, None, DRIBBLE)]
LOCOMOTION += [(f'102_{i}', 0, None, DRIBBLE | RUN) for i in (30, 31, 32)]
ACTIONS = [  # name, file, first, last, how to find the moment that has to line up with the match
    ('JumpShot', '124_05', 300, 520, 'high'), ('SetShot', '124_03', 400, 640, 'high'), ('FreeThrow', '124_04', 280, 660, 'high'),
    ('Layup', '124_06', 250, 480, 'high'), ('Jump', '16_03', 120, 300, 'hips'), ('LongJump', '75_01', 90, 210, 'hips'),
    ('ChestPass', '15_12', 2120, 2300, 'reach'), ('OverheadPass', '15_12', 1520, 1690, 'reach'),
    ('SpinLeft', '78_13', 10, 172, 70), ('SpinRight', '78_17', 10, 176, 70), ('CrossLeft', '78_16', 0, 150, 40), ('CrossRight', '78_15', 0, 130, 40),
    ('Fake', '102_20', 200, 420, 'high'),
]
SOURCE = {'Hips': 'Hips', 'Spine': 'LowerBack', 'Chest': 'Spine1', 'Neck': 'Neck', 'Head': 'Head'}
for s, side in (('L', 'Left'), ('R', 'Right')):
    SOURCE.update({'Clavicle' + s: side + 'Shoulder', 'Arm' + s: side + 'Arm', 'Forearm' + s: side + 'ForeArm', 'Hand' + s: side + 'Hand', 'Fingers' + s: side + 'Hand',
                   'Thigh' + s: side + 'UpLeg', 'Shin' + s: side + 'Leg', 'Foot' + s: side + 'Foot', 'Toe' + s: side + 'ToeBase'})
TIP = {'Arm': 'ForeArm', 'Forearm': 'Hand', 'Hand': 'FingerBaseX', 'Fingers': 'FingerBaseX', 'Thigh': 'Leg', 'Shin': 'Foot', 'Foot': 'ToeBase', 'Toe': 'ToeBaseEnd'}
M = np.diag([-1.0, 1, 1])


def read_body(path, build='wing'):
    d = path.read_bytes()
    nb, nv, _ = struct.unpack_from('<HHH', d, 8)
    o = 14

    def text():
        nonlocal o
        n = d[o]
        o += 1 + n
        return d[o - n:o].decode()
    names, parents = [], []
    for _ in range(nb):
        names.append(text())
        parents.append(struct.unpack_from('<h', d, o)[0])
        o += 2
    for _ in range(nv):
        name = text()
        o += 4
        J = np.frombuffer(d, '<f4', nb * 3, o).reshape(-1, 3).astype(float)
        E = np.frombuffer(d, '<f4', nb * 3, o + nb * 12).reshape(-1, 3).astype(float)
        o += nb * 24
        if name == build:
            return names, parents, J, E
    raise KeyError(build)


NAMES, PARENTS, JOINTS, ENDS = read_body(BODY)
IX = {n: i for i, n in enumerate(NAMES)}
LOCAL = np.array([JOINTS[i] - (JOINTS[p] if p >= 0 else 0) for i, p in enumerate(PARENTS)])
LEG = np.linalg.norm(LOCAL[IX['ShinL']]) + np.linalg.norm(LOCAL[IX['FootL']])


def arc(a, b):
    """Shortest rotation taking direction a to direction b."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), a @ b
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def quats(r):
    """Rotation matrices to x, y, z, w."""
    q = np.empty(r.shape[:-2] + (4,))
    t = np.trace(r, axis1=-2, axis2=-1)
    q[..., 3] = np.sqrt(np.maximum(0, 1 + t)) / 2
    q[..., 0] = np.sqrt(np.maximum(0, 1 + r[..., 0, 0] - r[..., 1, 1] - r[..., 2, 2])) / 2 * np.where(r[..., 2, 1] - r[..., 1, 2] < 0, -1, 1)
    q[..., 1] = np.sqrt(np.maximum(0, 1 - r[..., 0, 0] + r[..., 1, 1] - r[..., 2, 2])) / 2 * np.where(r[..., 0, 2] - r[..., 2, 0] < 0, -1, 1)
    q[..., 2] = np.sqrt(np.maximum(0, 1 - r[..., 0, 0] - r[..., 1, 1] + r[..., 2, 2])) / 2 * np.where(r[..., 1, 0] - r[..., 0, 1] < 0, -1, 1)
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def blur(x, sigma):
    r = int(sigma * 3) + 1
    k = np.exp(-.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    pad = np.concatenate([np.repeat(x[:1], r, 0), x, np.repeat(x[-1:], r, 0)])
    return np.stack([np.convolve(pad[:, i], k, 'valid') for i in range(x.shape[1])], 1)


cache = {}


def retarget(file):
    if file in cache:
        return cache[file]
    b = Bvh(SRC / (file + '.bvh'))
    name = {n: i for i, n in enumerate(b.names)}
    G = b.rot[1:][::STEP]  # the first frame is a T-pose
    P = b.pos[1:][::STEP]
    G = M @ G @ M
    rot = np.zeros((len(G), len(NAMES), 3, 3))
    for i, n in enumerate(NAMES):
        j = name[SOURCE[n]]
        rot[:, i] = G[:, j]
        kind, s = n[:-1], n[-1]
        if kind in TIP:
            side = 'Left' if s == 'L' else 'Right'
            if TIP[kind] == 'FingerBaseX':
                rest = np.array([1.0 if s == 'L' else -1, 0, 0])
            else:
                rest = b.offsets[name[side + TIP[kind]]]
            rot[:, i] = rot[:, i] @ arc(ENDS[i] - JOINTS[i], M @ rest)
    mocap_leg = np.linalg.norm(b.offsets[name['LeftLeg']]) + np.linalg.norm(b.offsets[name['LeftFoot']])
    scale = LEG / mocap_leg
    # Our hip joint sits higher in the pelvis than theirs, so place the pelvis by where the legs hang from.
    legs = P[:, [name['LeftUpLeg'], name['RightUpLeg']]].mean(1) @ M * scale
    hang = (LOCAL[IX['ThighL']] + LOCAL[IX['ThighR']]) / 2
    hips = legs - np.einsum('nij,j->ni', rot[:, 0], hang)
    pos = fk(hips, rot)
    feet = pos[:, [IX['FootL'], IX['FootR']], 1].min(1)
    hips[:, 1] -= np.percentile(feet, 12) - JOINTS[IX['FootL'], 1]
    # Feet should be flat when they are planted.
    pos = fk(hips, rot)
    for s in 'LR':
        f, t = IX['Foot' + s], IX['Toe' + s]
        planted = pos[:, f, 1] < JOINTS[f, 1] + .025
        if planted.sum() > 4:
            d = pos[planted, t] - pos[planted, f]
            want = JOINTS[t] - JOINTS[f]
            have, need = np.median(np.arctan2(d[:, 1], np.hypot(d[:, 0], d[:, 2]))), np.arctan2(want[1], np.hypot(want[0], want[2]))
            a = have - need
            c, q = np.cos(a), np.sin(a)
            fix = np.array([[1, 0, 0], [0, c, -q], [0, q, c]])
            for k in (f, t):
                rot[:, k] = rot[:, k] @ fix
    cache[file] = hips, rot
    return cache[file]


def fk(hips, rot):
    pos = np.zeros((len(hips), len(NAMES), 3))
    for i, p in enumerate(PARENTS):
        pos[:, i] = hips if p < 0 else pos[:, p] + np.einsum('nij,j->ni', rot[:, p], LOCAL[i])
    return pos


def clip(name, file, a, b, tags, event=None):
    hips, rot = retarget(file)
    a //= STEP
    b = len(hips) if b is None else min(len(hips), b // STEP)
    hips, rot = hips[a:b], rot[a:b]
    pos = fk(hips, rot)
    f = rot[:, IX['Hips'], :, 2] * .6 + rot[:, IX['Chest'], :, 2] * .4
    f = blur(np.stack([f[:, 0], f[:, 2]], 1) / np.maximum(np.hypot(f[:, 0], f[:, 2]), 1e-6)[:, None], 3.5)
    yaw = np.unwrap(np.arctan2(f[:, 0], f[:, 1]))
    root = blur(hips[:, [0, 2]], 2.5)
    c, s = np.cos(yaw), np.sin(yaw)
    turn = np.zeros((len(yaw), 3, 3))
    turn[:, 0, 0], turn[:, 0, 2], turn[:, 2, 0], turn[:, 2, 2], turn[:, 1, 1] = c, s, -s, c, 1
    inv = np.swapaxes(turn, 1, 2)
    flat = np.stack([root[:, 0], np.zeros(len(root)), root[:, 1]], 1)
    local_hips = np.einsum('nij,nj->ni', inv, hips - flat)
    model = np.einsum('nij,nkjl->nkil', inv, rot)
    local = np.zeros_like(model)
    for i, p in enumerate(PARENTS):
        local[:, i] = model[:, i] if p < 0 else np.swapaxes(model[:, p], 1, 2) @ model[:, i]
    contact = np.zeros(len(hips), int)
    for bit, s in ((1, 'L'), (2, 'R')):
        toe = pos[:, IX['Toe' + s]]
        speed = np.linalg.norm(np.gradient(toe, axis=0), axis=1) * FPS
        contact |= np.where((toe[:, 1] < JOINTS[IX['ToeL'], 1] + .05) & (speed < 1.1), bit, 0)
    hands = pos[:, [IX['HandL'], IX['HandR']]]
    if event == 'high':
        event = int(hands[:, :, 1].max(1).argmax())
    elif event == 'hips':
        event = int(hips[:, 1].argmax())
    elif event == 'reach':
        out = np.linalg.norm(hands.mean(1)[:, [0, 2]] - pos[:, IX['Chest']][:, [0, 2]], axis=1)
        event = int(out.argmax())
    elif event is None:
        event = -1
    else:
        event = event // STEP
    print(f'{name:14s} {len(hips):4d} frames  event {event:3d}  hips {hips[:, 1].min():.2f}-{hips[:, 1].max():.2f}  speed {np.linalg.norm(np.gradient(root, axis=0), axis=1).max() * FPS:.1f} m/s  planted {np.mean(contact > 0):.0%}')
    return name, tags, event, root, yaw, local_hips, quats(local), contact


clips = [clip(f'{f}@{a}', f, a, b, tags) for f, a, b, tags in LOCOMOTION]
clips += [clip(n, f, a, b, ACTION, e) for n, f, a, b, e in ACTIONS]
out = [b'BMMOVE1\0', struct.pack('<HHH', len(NAMES), FPS, len(clips))]
for name, tags, event, root, yaw, hips, q, contact in clips:
    n = name.encode()
    out += [struct.pack('<B', len(n)), n, struct.pack('<HHh', tags, len(root), event)]
    body = np.concatenate([root, yaw[:, None], hips], 1).astype('<f4')
    out += [body.tobytes(), np.round(q * 32767).astype('<i2').tobytes(), contact.astype('u1').tobytes()]
OUT.mkdir(parents=True, exist_ok=True)
data = b''.join(out)
(OUT / 'motion.bytes').write_bytes(data)
print(f'{sum(len(c[3]) for c in clips) / FPS:.0f} seconds, {len(data) / 1e6:.2f} MB')
