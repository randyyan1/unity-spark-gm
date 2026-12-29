"""Turns tracked videos into movement for our skeleton and adds it to motion.bytes.

    python3 video_motion.py <folder of .npz files from video_track.py> <bodies.bytes> <motion.bytes> <out motion.bytes>

A clip that is already in the file under the same name is replaced. Everything here is left-handed, Y up, in metres, and a
body at rest faces +Z with its right hand towards +X.
"""
import struct
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.signal import savgol_filter
from scipy.spatial.transform import Rotation, Slerp

FPS, ACTION, GRAVITY = 30, 16, 9.81
CLIPS = [  # name, track, first and last second (None: to the end), and the moment that lines up with the match if it is not the hands at their highest
    ('VideoJumpShot', 's001', 1.3, 3.2),
    ('VideoHook', 's002', 1.7, 3.5),
    ('VideoLayup', 's003', 1.2, 3.3),
    ('VideoTipIn', 's004', 1.0, 2.5),
    ('VideoDunk', 's005', .3, 2.4),
    ('VideoPowerLayup', 's006', .9, 2.7),
    ('VideoRunningHook', 's007', 1.4, 3.0),
    ('VideoDriveLayup', 's008', .8, 3.2),
    ('VideoPullUp', 's009', 1.0, 3.8),
    # From the pass arriving to squared up. The third number is the second in which the ball reaches his hands.
    ('CatchFace', 's001', .9, 1.75, 1.3),
    ('CatchTurn', 's006', .5, 1.75, .97),
    ('CatchStep', 's007', 1.0, 1.95, 1.45),
    # Pexels free-stock dunk & layup tracks (s010=5192026, s011=35925832, s012=32067896, s013=5274901, s014=5192154).
    ('VideoOneHandDunk', 's010', .55, 2.75),
    ('VideoTomahawk', 's011', 2.80, 5.00),
    ('VideoWindmill', 's012', 6.70, 8.90),
    ('VideoEuroStep', 's013', 6.64, 8.08),
    ('VideoReverseLayup', 's014', .10, 2.35),
    # Pexels free-stock locker room & press interview cutscene tracks (s015=6390163, s016=6764399, s017=6390156, s018=6952251, s019=6952253).
    ('SeatSweat', 's015', .5, 6.0),
    ('SeatLace', 's016', .5, 6.0),
    ('SeatThink', 's017', .5, 6.0),
    ('TalkPress1', 's018', .5, 6.0),
    ('TalkPress2', 's019', .5, 6.0),
]
# MediaPipe's numbers for each side: shoulder, elbow, wrist, little finger, index finger, hip, knee, ankle, heel, toe.
TRUNK = [11, 12, 23, 24]
OTHER = [0, 4, 5, 6, 1, 2, 3] + [i + 1 if i % 2 else i - 1 for i in range(7, 33)]        # the same points, left and right swapped
SIDES = {'L': (11, 13, 15, 17, 19, 23, 25, 27, 29, 31), 'R': (12, 14, 16, 18, 20, 24, 26, 28, 30, 32)}


def read_body(path, build='wing'):
    d = path.read_bytes()
    nb, nv, _ = struct.unpack_from('<HHH', d, 8)
    o, names, parents = 14, [], []
    for _ in range(nb):
        n = d[o]
        names.append(d[o + 1:o + 1 + n].decode())
        parents.append(struct.unpack_from('<h', d, o + 1 + n)[0])
        o += 3 + n
    for _ in range(nv):
        n = d[o]
        name = d[o + 1:o + 1 + n].decode()
        o += 5 + n
        joints, ends = np.frombuffer(d, '<f4', nb * 6, o).reshape(2, nb, 3).astype(float)
        o += nb * 24
        if name == build:
            return names, parents, joints, ends
    raise KeyError(build)


BODY = Path(sys.argv[2])
NAMES, PARENTS, JOINTS, ENDS = read_body(BODY)
IX = {n: i for i, n in enumerate(NAMES)}
LOCAL = np.array([JOINTS[i] - (JOINTS[p] if p >= 0 else 0) for i, p in enumerate(PARENTS)])


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def frame(main, other):
    """Axes whose first is main and whose second is as near other as it can be. Columns are the axes."""
    a = unit(main)
    b = unit(other - (other * a).sum(-1, keepdims=True) * a)
    return np.stack([a, b, np.cross(a, b)], -1)


def between(main, other, rest_main, rest_other):
    """The turn that takes a bone from its rest directions to the ones seen."""
    return frame(main, other) @ np.swapaxes(frame(np.asarray(rest_main, float), np.asarray(rest_other, float)), -1, -2)


def mix(a, b, t):
    """Part of the way from rotations a to b."""
    a, b = Rotation.from_matrix(a), Rotation.from_matrix(b)
    return (a * Rotation.from_rotvec((a.inv() * b).as_rotvec() * np.reshape(t, (-1, 1)) if np.ndim(t) else (a.inv() * b).as_rotvec() * t)).as_matrix()


def smooth(x, sigma):
    return gaussian_filter1d(x, sigma, axis=0, mode='nearest')


def despike(p, threshold=0.32):
    """Replace isolated MediaPipe tracking glitches (limb swaps / depth spikes) with linear interpolation."""
    out = p.copy()
    if len(out) < 5:
        return out
    mid = 0.5 * (out[:-2] + out[2:])
    jump = np.linalg.norm(out[1:-1] - mid, axis=-1)
    bad = np.zeros(out.shape[:2], dtype=bool)
    bad[1:-1] = jump > threshold
    t = np.arange(len(out))
    for j in range(out.shape[1]):
        if bad[:, j].any() and (~bad[:, j]).sum() >= 2:
            ok = ~bad[:, j]
            for a in range(3):
                out[:, j, a] = np.interp(t, t[ok], out[ok, j, a])
    return out


def hinge(upper, lower, usual):
    """The way an elbow or knee folds. A straight limb does not show it, so there it follows the frames around it."""
    axis = np.cross(unit(upper), unit(lower))
    bent = np.linalg.norm(axis, axis=1, keepdims=True)
    axis *= np.sign((axis * usual).sum(1, keepdims=True) + 1e-9) * bent       # weighed by how far it is bent
    return unit(smooth(axis, 3) + usual * .02)


def fk(hips, rot):
    pos = np.zeros((len(hips), len(NAMES), 3))
    for i, p in enumerate(PARENTS):
        pos[:, i] = hips if p < 0 else pos[:, p] + np.einsum('nij,j->ni', rot[:, p], LOCAL[i])
    return pos


def solve(p):
    """Bone turns from the 33 points."""
    n = len(p)
    rot = np.zeros((n, len(NAMES), 3, 3))
    hip, chest = (p[:, 23] + p[:, 24]) / 2, (p[:, 11] + p[:, 12]) / 2
    up = np.broadcast_to([0., 1, 0], (n, 3))
    trunk = unit(chest - hip)
    # The pelvis takes about half of the lean, the back bends for the rest.
    pelvis = between(p[:, 24] - p[:, 23], unit(trunk + up), [1, 0, 0], [0, 1, 0])
    ribs = between(p[:, 12] - p[:, 11], trunk, [1, 0, 0], [0, 1, 0])
    # Reaching up with one arm tips the shoulder line further than the ribs go.
    ribs = mix(ribs, between(np.cross(trunk, ribs[:, :, 2]), trunk, [1, 0, 0], [0, 1, 0]), .35)
    rot[:, IX['Hips']] = pelvis
    rot[:, IX['Spine']] = mix(pelvis, ribs, .5)
    rot[:, IX['Chest']] = ribs
    ears, nose = p[:, 8] - p[:, 7], p[:, 0] - (p[:, 7] + p[:, 8]) / 2
    head = between(ears, np.cross(nose, ears), [1, 0, 0], [0, 1, .12])
    rot[:, IX['Head']] = head
    rot[:, IX['Neck']] = mix(ribs, head, .5)
    for s, (sh, el, wr, little, index, hp, kn, an, heel, toe) in SIDES.items():
        sign = -1 if s == 'L' else 1
        c, a, f, h = (IX[b + s] for b in ('Clavicle', 'Arm', 'Forearm', 'Hand'))
        rest = [ENDS[k] - JOINTS[k] for k in (a, f, h)]
        upper, lower = p[:, el] - p[:, sh], p[:, wr] - p[:, el]
        out = ribs[:, :, 0] * sign
        fold = hinge(upper, lower, unit(np.cross(unit(upper), ribs[:, :, 2]) + 1e-6))
        rest_fold = np.cross(unit(rest[0]), unit(rest[1]))
        # The shoulder blade comes up with an arm that goes overhead.
        high = np.clip(((unit(upper) * trunk).sum(1) + .1) / 1.1, 0, 1)
        lift = Rotation.from_rotvec(ribs[:, :, 2] * (sign * high * .45)[:, None]).as_matrix()
        rot[:, c] = lift @ ribs
        rot[:, a] = between(upper, fold, rest[0], rest_fold)
        plain = between(lower, fold, rest[1], rest_fold)
        reach = (p[:, index] + p[:, little]) / 2 - p[:, wr]
        across = p[:, index] - p[:, little]
        # At rest the thumb side is inwards and up.
        rest_across = np.array([-sign * .55, .75, .1])
        hand = between(smooth(unit(reach), .8), smooth(unit(across), 1.5), rest[2], rest_across)
        # A wrist bends 75 degrees at most, and the forearm turns for about half of what the hand is turned.
        bend = Rotation.from_matrix(np.swapaxes(plain, 1, 2) @ hand).as_rotvec()
        along = unit(rest[1])
        turn = np.clip(bend @ along, -1.3, 1.3)
        rot[:, f] = plain @ Rotation.from_rotvec(turn[:, None] * .5 * along).as_matrix()
        bend *= np.minimum(1, 1.3 / np.maximum(np.linalg.norm(bend, axis=1, keepdims=True), 1e-6))
        rot[:, h] = plain @ Rotation.from_rotvec(bend).as_matrix()
        rot[:, IX['Fingers' + s]] = rot[:, h]

        t, k, f, b = (IX[x + s] for x in ('Thigh', 'Shin', 'Foot', 'Toe'))
        thigh, shin, foot = p[:, kn] - p[:, hp], p[:, an] - p[:, kn], p[:, toe] - p[:, heel]
        axis = hinge(thigh, shin, pelvis[:, :, 0])
        # Knees fold one way only, close to square with the hips and the foot.
        axis = unit(axis + pelvis[:, :, 0] * .5 + unit(np.cross(up, foot)) * .5)
        # Prevent MediaPipe depth noise from hyperextending the knee backwards past straight.
        tu, su = unit(thigh), unit(shin)
        hyper = (np.cross(tu, su) * axis).sum(1) < 0
        if hyper.any():
            shin = shin.copy()
            shin[hyper] = tu[hyper] * np.linalg.norm(shin[hyper], axis=1, keepdims=True)
        rot[:, t] = between(thigh, axis, ENDS[t] - JOINTS[t], [1, 0, 0])
        rot[:, k] = between(shin, axis, ENDS[k] - JOINTS[k], [1, 0, 0])
        rot[:, f] = between(foot, np.cross(foot, axis), [0, 0, 1], [0, 1, 0])
        rot[:, b] = rot[:, f]
    return rot


def flights(track, metre):
    """Frames in which he is off the floor. In a jump the trunk falls at one g whatever the feet do, and nowhere else for long."""
    y = track[:, TRUNK, 1].mean(1)
    fall = savgol_filter(y, 9, 2, deriv=2, delta=1 / FPS) / metre
    air, k = np.zeros(len(y), bool), 0
    while k < len(y):
        if not (fall[k] >= 6):
            k += 1
            continue
        e = k
        while e < len(y) and fall[e] >= 6:
            e += 1
        if e - k >= 7:
            # Pushing off and landing show as a sharp rise the other way; the edge is halfway.
            a, b = k, e - 1
            while a > 0 and fall[a - 1] > -3 and k - a < 5:
                a -= 1
            while b < len(y) - 1 and fall[b + 1] > -3 and b - e < 4:
                b += 1
            air[a:b + 1] = True
        k = e
    return air


def ground(pos, rot, track, metre):
    """Where the hips go: planted feet stay put on the floor, and a jump follows gravity. Also which feet are down."""
    n = len(pos)
    feet = [(IX['Foot' + s], IX['Toe' + s]) for s in 'LR']
    floor = JOINTS[IX['ToeL'], 1]
    rel = pos - pos[:, :1]
    # A foot is down while its picture stands still against the wall behind and no foot hangs much lower.
    speed = np.stack([np.minimum.reduce([np.linalg.norm(np.gradient(smooth(track[:, i], .7), axis=0), axis=1) for i in SIDES[s][8:]]) / metre * FPS for s in 'LR'], 1)
    low = np.stack([np.minimum(rel[:, f, 1] - (JOINTS[f, 1] - floor), rel[:, t, 1]) for f, t in feet], 1)
    down = (speed < .7) & (low < low.min(1, keepdims=True) + .09)
    for j in range(2):       # one frame alone is noise
        d = down[:, j].copy()
        d[1:-1] = np.where(d[:-2] == d[2:], d[:-2], d[1:-1])
        down[:, j] = d
    down[flights(track, metre)] = False
    air = ~down.any(1)
    # A step of a frame or two in between two footfalls is a run, not a jump: it goes through the same rule.
    hips = np.zeros((n, 3))
    hips[:, 1] = floor - low.min(1)
    side = np.gradient(smooth(track[:, [23, 24], 0].mean(1), 1)) / metre
    move = np.zeros((n, 2))
    for k in range(1, n):
        both = down[k] & down[k - 1]
        if both.any():
            move[k] = np.mean([rel[k - 1, feet[j][1]][[0, 2]] - rel[k, feet[j][1]][[0, 2]] for j in range(2) if both[j]], 0)
        else:
            move[k] = np.nan
    for a in (0, 1):
        ok = ~np.isnan(move[:, a])
        move[:, a] = np.interp(np.arange(n), np.flatnonzero(ok), move[ok, a]) if ok.any() else 0
    # Off the floor the picture still shows how far he goes sideways.
    move[air, 0] = side[air]
    hips[:, [0, 2]] = np.cumsum(smooth(move, 1), 0)
    k = 0
    while k < n:
        if not air[k]:
            k += 1
            continue
        e = k
        while e < n and air[e]:
            e += 1
        a, b = max(0, k - 1), min(n - 1, e)
        t, whole = np.arange(b - a + 1) / FPS, (b - a) / FPS
        arc = GRAVITY / 2 * t * (whole - t)
        peak_arc = arc.max() if len(arc) else 0
        if peak_arc > 1.05:
            arc = arc * (1.05 / peak_arc)
        hips[a:b + 1, 1] = np.interp(t, [0, whole], hips[[a, b], 1]) + arc
        k = e
    hips[:, 1] = smooth(hips[:, 1], .7)
    return hips, down


def pin(hips, rot, down):
    """Bends the legs so a planted foot does not slide or sink."""
    pos = fk(hips, rot)
    goals, drop = {}, np.zeros(len(hips))
    for j, s in enumerate('LR'):
        t, k, f, b = (IX[x + s] for x in ('Thigh', 'Shin', 'Foot', 'Toe'))
        goal = pos[:, f].copy()
        weight = smooth(down[:, j].astype(float), 1)
        i = 0
        while i < len(hips):
            if not down[i, j]:
                i += 1
                continue
            e = i
            while e < len(hips) and down[e, j]:
                e += 1
            toe = pos[i:e, b]
            spot = np.median(toe, 0)
            shift = np.stack([spot[0] - toe[:, 0], np.full(e - i, JOINTS[b, 1]) - toe[:, 1], spot[2] - toe[:, 2]], 1)
            goal[i:e] = pos[i:e, f] + shift
            i = e
        off = smooth(goal - pos[:, f], .8)
        goal = pos[:, f] + off * np.clip(weight * 1.6, 0, 1)[:, None]
        goal[:, 1] = np.maximum(goal[:, 1], JOINTS[f, 1] - .01)
        goals[s] = goal
        # The hips sink a little where a planted leg could not reach the floor otherwise.
        long = np.linalg.norm(LOCAL[k]) + np.linalg.norm(LOCAL[f]) - .008
        way = goal - pos[:, t]
        flat = np.minimum(np.hypot(way[:, 0], way[:, 2]), long * .95)
        drop = np.maximum(drop, np.where(down[:, j], -way[:, 1] - np.sqrt(long ** 2 - flat ** 2), 0))
    drop = np.maximum(drop, smooth(drop, 1.2))
    hips = hips - drop[:, None] * [0, 1, 0]
    pos = fk(hips, rot)
    for j, s in enumerate('LR'):
        t, k, f = (IX[x + s] for x in ('Thigh', 'Shin', 'Foot'))
        goal = goals[s]
        a, c = np.linalg.norm(LOCAL[k]), np.linalg.norm(LOCAL[f])
        way = goal - pos[:, t]
        far = np.clip(np.linalg.norm(way, axis=1), .3, a + c - .004)
        way = unit(way)
        knee = pos[:, k] - pos[:, t]
        bend = unit(knee - (knee * way).sum(1, keepdims=True) * way)
        cos = np.clip((a * a + far * far - c * c) / (2 * a * far), -1, 1)
        at = pos[:, t] + (way * cos[:, None] + bend * np.sqrt(1 - cos ** 2)[:, None]) * a
        end = pos[:, t] + way * far[:, None]
        axis = rot[:, t] @ np.array([1., 0, 0])
        rot[:, t] = between(at - pos[:, t], axis, ENDS[t] - JOINTS[t], [1, 0, 0])
        rot[:, k] = between(end - at, axis, ENDS[k] - JOINTS[k], [1, 0, 0])
    return hips, rot


def feet_flat(rot, down):
    """A planted foot lies flat, or stands on its toes with the toes flat."""
    for j, s in enumerate('LR'):
        f, b = IX['Foot' + s], IX['Toe' + s]
        ahead = rot[:, f, :, 2]
        flat = between(unit(ahead * [1, 0, 1]), np.broadcast_to([0., 1, 0], ahead.shape), [0, 0, 1], [0, 1, 0])
        pitch = np.arcsin(np.clip(-ahead[:, 1], -1, 1))       # heel up is positive
        w = smooth(down[:, j].astype(float), 1)
        keep = np.clip((pitch - .25) / .3, 0, 1)              # clearly up on the toes: leave it
        rot[:, f] = mix(rot[:, f], flat, w * (1 - keep))
        rot[:, b] = mix(rot[:, f], flat, w * np.clip(pitch / .3, 0, 1))
    return rot


def clip(name, file, first, last, moment=None):
    d = np.load(file)
    p = d['world'] * [1, -1, 1]
    n = len(p)
    p = np.stack([np.interp(np.arange(n), np.flatnonzero(~np.isnan(c)), c[~np.isnan(c)]) for c in p.reshape(n, -1).T], 1).reshape(n, 33, 3)
    track = np.stack([np.interp(np.arange(n), np.flatnonzero(~np.isnan(c)), c[~np.isnan(c)]) for c in d['still'].reshape(n, -1).T], 1).reshape(n, 33, 2)
    if abs(d['fps'] - FPS) > .5:
        when = np.arange(0, n / d['fps'], 1 / FPS) * d['fps']
        p, track = (np.stack([np.interp(when, np.arange(n), c) for c in x.reshape(n, -1).T], 1).reshape((len(when),) + x.shape[1:]) for x in (p, track))
        n = len(p)
    p = smooth(despike(p), .8)
    # The game wants every shot right-handed and turns it round itself for a left-hander.
    a, b = int(first * FPS), n if last is None else min(n, int(last * FPS))
    left, right = ((p[a:b, SIDES[s][2]] - p[a:b, SIDES[s][0]])[:, 1] for s in 'LR')
    top = int(np.maximum(left, right).argmax())
    if left[top] > right[top] + .12:
        p, track = p[:, OTHER] * [-1, 1, 1], track[:, OTHER] * [-1, 1]
    # Pixels in a metre, from how tall his trunk and legs are in the picture.
    long = np.linalg.norm(p[:, [25, 26]] - p[:, [23, 24]], axis=2) + np.linalg.norm(p[:, [27, 28]] - p[:, [25, 26]], axis=2)
    reach = np.linalg.norm((p[:, [27, 28]] - p[:, [11, 12]])[..., :2], axis=2).mean(1)
    seen = np.linalg.norm(track[:, [27, 28]] - track[:, [11, 12]], axis=2).mean(1)
    size = (np.linalg.norm(LOCAL[IX['ShinL']]) + np.linalg.norm(LOCAL[IX['FootL']])) / np.median(long)
    metre = smooth(seen / np.maximum(reach, .3), 4) / size
    rot = solve(p)
    q = Rotation.from_matrix(rot.reshape(-1, 3, 3)).as_quat().reshape(n, len(NAMES), 4)
    for k in range(1, n):
        q[k] *= np.where((q[k] * q[k - 1]).sum(1, keepdims=True) < 0, -1, 1)
    rot = Rotation.from_quat(smooth(q, .7).reshape(-1, 4)).as_matrix().reshape(n, len(NAMES), 3, 3)
    hips, down = ground(fk(np.zeros((n, 3)), rot), rot, track, metre)
    rot = feet_flat(rot, down)
    hips, down = ground(fk(np.zeros((n, 3)), rot), rot, track, metre)
    hips, rot = pin(hips, rot, down)
    return finish(name, ACTION, hips[a:b], rot[a:b], down[a:b], moment and int(moment * FPS) - a)


def finish(name, tags, hips, rot, down, event=None, facing=None):
    """A clip the way the game keeps it: a path on the floor, a heading, and each bone against the one it hangs from."""
    pos = fk(hips, rot)

    ahead = rot[:, IX['Hips'], :, 2] * .6 + rot[:, IX['Chest'], :, 2] * .4
    ahead = smooth(unit(ahead[:, [0, 2]]), 3.5)
    yaw = np.unwrap(np.arctan2(ahead[:, 0], ahead[:, 1])) if facing is None else facing
    root = smooth(hips[:, [0, 2]], 2.5)
    back = Rotation.from_rotvec(-yaw[:, None] * [0, 1, 0]).as_matrix()
    local_hips = np.einsum('nij,nj->ni', back, hips - np.stack([root[:, 0], np.zeros(len(root)), root[:, 1]], 1))
    model = np.einsum('nij,nkjl->nkil', back, rot)
    local = np.stack([model[:, i] if o < 0 else np.swapaxes(model[:, o], 1, 2) @ model[:, i] for i, o in enumerate(PARENTS)], 1)
    q = Rotation.from_matrix(local.reshape(-1, 3, 3)).as_quat().reshape(len(hips), len(NAMES), 4)
    hands = pos[:, [IX['HandL'], IX['HandR']], 1].max(1)
    if event is None:
        event = int(hands.argmax())       # hands highest: the moment that lines up with the match
    toes = pos[:, [IX['ToeL'], IX['ToeR']]]
    slide = np.linalg.norm(np.diff(toes, axis=0), axis=2)[down[1:] & down[:-1]]
    jerk = np.linalg.norm(np.diff(pos, 3, axis=0), axis=2).mean() * 1000
    print(f'{name:18s} {len(hips):4d} frames  event {event:3d}  hips {hips[:, 1].min():.2f}-{hips[:, 1].max():.2f}  toes off the floor {toes[:, :, 1].min(1).max():.2f} m  '
          f'speed {np.linalg.norm(np.gradient(root, axis=0), axis=1).max() * FPS:.1f} m/s  slide {slide.mean() * 1000 if len(slide) else 0:.1f} mm a frame  shake {jerk:.1f}')
    return name, tags, event, root, yaw, local_hips, q, down[:, 0] * 1 | down[:, 1] * 2


def read_clips(path):
    """Clips in the file as (name, bytes)."""
    d = path.read_bytes()
    bones, _, count = struct.unpack_from('<HHH', d, 8)
    o, out = 14, []
    for _ in range(count):
        start, n = o, d[o]
        length = struct.unpack_from('<H', d, o + 3 + n)[0]
        o += 7 + n + length * (24 + bones * 8 + 1)
        out.append((d[start + 1:start + 1 + n].decode(), d[start:o]))
    return out


def pack(name, tags, event, root, yaw, hips, q, contact):
    n = name.encode()
    body = np.concatenate([root, yaw[:, None], hips], 1).astype('<f4').tobytes()
    return struct.pack('<B', len(n)) + n + struct.pack('<HHh', tags, len(root), event) + body + np.round(q * 32767).astype('<i2').tobytes() + contact.astype('u1').tobytes()


def main():
    folder, _, motion, out = map(Path, sys.argv[1:5])
    add([clip(c[0], folder / (c[1] + '.npz'), *c[2:]) for c in CLIPS if (folder / (c[1] + '.npz')).exists()], motion, out)


def add(clips, motion, out):
    new = {c[0]: pack(*c) for c in clips}
    kept = [(n, b) for n, b in read_clips(motion) if n not in new] + list(new.items())
    data = b'BMMOVE1\0' + struct.pack('<HHH', len(NAMES), FPS, len(kept)) + b''.join(b for _, b in kept)
    out.write_bytes(data)
    print(f'{len(kept)} clips, {len(data) / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
