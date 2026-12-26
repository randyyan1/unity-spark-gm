"""Sculpts one mascot for every club, expansion cities included.

    pip install numpy scikit-image fast-simplification
    python3 build_mascots.py <bodies.bytes> <out folder, normally ../Assets/Match/Resources/Mascots> [club ...]

They are characters of our own: an animal that suits the club or its city, not the club's real mascot, which belongs to
the club. Each file holds a body on the match's skeleton (Show/Costume.cs reads it). Colours of fur are in the file; the uniform,
the shoes and anything else in club colours is dyed when the match starts.
"""
import struct
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

from sculpt import F, arch, ball, both, box, can, chain, cut, egg, fewer, half, limb, meet, melt, mesh, ring, slope, soft_max, soft_min, trim, tube, turned

# What a surface is made of. Plush.hlsl knows the same numbers.
FUR, CLOTH, EYE, SMOOTH, SHOE, FELT, MOUTH, METAL, SHORTS = range(9)
STEP, KEEP = .0085, 13000


def joints(path):
    d = Path(path).read_bytes()
    nb, nv, _ = struct.unpack_from('<HHH', d, 8)
    o = 14
    names = []
    for _ in range(nb):
        names.append(d[o + 1:o + 1 + d[o]].decode())
        o += d[o] + 3
    for _ in range(nv):
        n = d[o + 1:o + 1 + d[o]].decode()
        o += d[o] + 5
        a = np.frombuffer(d, '<f4', nb * 6, o).reshape(2, nb, 3)
        o += nb * 24
        if n == 'wing':
            return names, {k: a[0][i] for i, k in enumerate(names)}, {k: a[1][i] for i, k in enumerate(names)}


NAMES, J, END = joints(sys.argv[1])
C = np.array([0, 2.225, .055])          # the middle of the head


def rgb(h):
    v = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(v < .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4)


def noise(p, scale, seed=0):
    """Smooth noise from 0 to 1."""
    q = p * scale + seed * 17.3
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for c in np.ndindex(2, 2, 2):
        k = i + np.array(c)
        h = np.sin(k @ np.array([127.1, 311.7, 74.7]) + seed) * 43758.5453
        w = np.prod(np.where(np.array(c) == 1, f, 1 - f), 1)
        out = out + (h - np.floor(h)) * w
    return out


def spots(p, size, seed=0):
    """Distance to the nearest of many scattered points, in units of their spacing."""
    q = p / size
    i = np.floor(q).astype(np.int64)
    best = np.full(len(p), 9.0)
    for c in np.ndindex(3, 3, 3):
        k = i + np.array(c) - 1
        h = np.sin(k @ np.array([[127.1, 269.5, 113.5], [311.7, 183.3, 271.9], [74.7, 246.1, 124.6]]) + seed) * 43758.5453
        best = np.minimum(best, np.linalg.norm(q - k - .15 - .7 * (h - np.floor(h)), axis=1))
    return best


step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


class Bit:
    """One part: its shape, how it melts into what is there already, what it is made of and which bones carry it."""

    def __init__(self, f, colour, k=.03, fur=.016, what=FUR, bone=None, loose=0, paint=None):
        self.f, self.colour, self.k, self.fur, self.what, self.bone, self.loose, self.paint = f, colour if isinstance(colour, np.ndarray) else rgb(colour), k, fur, what, bone, loose, paint


class Mascot:
    def __init__(self, d):
        self.d = d
        self.bits, self.holes, self.late, self.eyes = [], [], [], []
        self.fat = d.get('fat', 1.0)
        self.fur = d.get('fur', .016)
        self.a, self.b = d['fur1'], d.get('fur2', d['fur1'])
        self.torso()
        KINDS[d['kind']](self, d)
        for extra in d.get('with', ()):
            WEAR[extra](self, d)

    def add(self, f, colour=None, **k):
        k.setdefault('fur', self.fur)
        self.bits.append(Bit(f, self.a if colour is None else colour, **k))

    def head(self, f, colour=None, **k):
        """Placed round the middle of the head."""
        self.add(lambda p: f(p - C.astype(F)), colour, bone='Head', **k)

    def hole(self, f, colour='#3a0a10', k=.012):
        self.holes.append((lambda p: f(p - C.astype(F)), rgb(colour), k))

    def inside(self, f, colour, what=MOUTH, **k):
        """Goes in after the mouth is cut: tongue, teeth."""
        self.late.append(Bit(lambda p: f(p - C.astype(F)), colour, k.pop('k', 0), 0, what, 'Head'))

    # ---- the body under every suit ---------------------------------------------------
    def torso(self):
        d, fat = self.d, self.fat
        belly = .035 * (fat - 1) * 4
        self.core = [limb([0, 1.18, 0], [0, 1.60, -.005], .205 * fat, .205 * fat), egg([0, 1.34, .045 + belly], [.222 * fat, .25, .215 * fat]),
                     both(limb([.10, 1.70, 0], [.215, 1.765, .01], .13, .112))]
        self.hips = [egg([0, 1.17, -.01], [.245 * fat, .17, .225 * fat]), both(limb(J['ThighR'] + [.0, -.06, 0], J['ShinR'] + [.01, .02, 0], .142 * fat, .112))]
        fur, bare = self.a, d.get('belly', self.b)
        self.add(melt(self.core + [limb([0, 1.75, 0], [0, 2.02, .03], .15, .14)], .10), fur, k=0, paint=lambda p, c: mixed(c, rgb(bare), step(.17, .10, np.hypot(p[:, 0], (p[:, 1] - 1.45) * .5)) * (p[:, 2] > 0)))
        self.add(melt(self.hips, .08), fur, k=.06)
        leg = self.d.get('leg', self.a)
        self.add(both(limb(J['ShinR'] + [.008, 0, 0], J['FootR'] + [.01, .02, .01], .108, .092)), leg, k=.05)
        arm = self.d.get('arm', self.a)
        self.add(both(limb(J['ArmR'], J['ForearmR'], .104, .092)), arm, k=.06)
        self.add(both(limb(J['ForearmR'], J['HandR'], .092, .072)), arm, k=.04)
        self.mitts(d.get('hand', self.a), claws=d.get('claws'))
        self.shoes()

    def mitts(self, colour, claws=None):
        r, k = J['HandR'], J['FingersR']
        along = (k - r) / np.linalg.norm(k - r)
        across = np.array([-.484, .582, .654])
        across -= along * (across @ along)
        across /= np.linalg.norm(across)
        out = np.cross(along, across)
        if out @ np.array([-.819, -.563, -.105]) < 0:
            out = -out
        curl = (END['FingersR'] - k) / np.linalg.norm(END['FingersR'] - k)
        turn = np.stack([across, along, out], 1)
        parts = [egg(r + along * .062, [.066, .082, .043], turn)]
        for s in (-1, 0, 1):
            root = k + across * s * .042 - along * .012
            parts.append(chain([root, root + (along * .7 + curl * .3) * .05, root + along * .04 + curl * (.088 - .012 * abs(s))], [.033, .034, .031]))
        thumb = chain([r + across * .035 + along * .02, r + across * .078 + along * .055, r + across * .092 + along * .10], [.034, .034, .031])
        self.add(both(melt(parts, .022)), colour, k=.03, fur=min(self.fur, .007))
        self.add(both(thumb), colour, k=.02, fur=min(self.fur, .007))
        if claws:
            tips = [k + across * s * .042 + along * .028 + curl * (.105 - .012 * abs(s)) for s in (-1, 0, 1)]
            self.add(both(melt([limb(t, t + curl * .035 - out * -.004, .013, .004) for t in tips], 0)), claws, k=.004, fur=0, what=SMOOTH)

    def shoes(self):
        """Big sneakers, always in club colours: x is the way to the outside, so left and right are mirrored."""
        a, floor = J['FootR'], half([0, .036, 0], [0, -1, 0])
        upper = melt([limb([.243, .13, -.01], [.243, .20, -.005], .083, .086), limb([.243, .085, -.035], [.250, .075, .12], .090, .088), egg([.255, .066, .205], [.108, .078, .135])], .05)
        sole = lambda p: soft_max(egg([.250, .03, .085], [.122, .4, .275])(p), np.abs(p[:, 1] - .022) - .020, .012)
        self.shoe = [Bit(both(meet(upper, floor, .01)), self.d.get('leg', self.a), 0, 0, SHOE), Bit(both(sole), '#e9e9e4', .004, 0, SMOOTH)]
        self.bits += self.shoe

    # ---- features most heads share -----------------------------------------------------
    def skull(self, r=(.255, .25, .235), at=(0, 0, 0), jaw=None, colour=None, paint=None):
        parts = [egg(at, r), limb([0, -.14, -.02], [0, -.25, -.03], .17, .16)]
        if jaw:
            parts.append(both(egg([.12, -.10, .06], jaw)))
        self.head(melt(parts, .08), colour, k=.05, paint=paint)

    def eye(self, x=.098, y=.055, z=.178, r=.064, iris='#5a3413', lid=.42, tilt=10, white='#f6f5f0', out=8, lids=None, tall=1.12, pupil=.42, look=0):
        """A big glossy eye under a lid. tilt lowers the inner corner, for a determined look."""
        self.eyes.append(dict(at=np.array([x, y, z]), r=r, iris=rgb(iris), white=rgb(white), out=out, tall=tall, pupil=pupil, look=look))
        up = np.array([np.sin(np.radians(-tilt)), np.cos(np.radians(tilt)), -.25])
        shell = egg([x, y, z - .004], [r * 1.17, r * 1.17 * tall, r * 1.15])
        plane = half(np.array([x, y + r * (1 - 2 * lid) * tall, z]), -up / np.linalg.norm(up))
        self.head(both(meet(shell, plane, .008)), lids or self.a, k=.014, fur=.004)
        under = half(np.array([x, y - r * .80 * tall, z]), np.array([0, 1, -.35]) / 1.06)
        self.head(both(meet(shell, under, .008)), lids or self.a, k=.014, fur=.004)

    def brow(self, a, b, r=.018, colour=None, mid=None):
        pts = [a, mid, b] if mid is not None else [a, b]
        self.head(both(tube(pts, r, r * .55, 5) if mid is not None else limb(a, b, r, r * .6)), colour or self.b, k=.01, fur=.012)

    def smile(self, y=-.10, z=.20, wide=.115, deep=.045, up=.05, teeth=True, tongue='#d2505c', fangs=False, reach=.075):
        """An open grin that follows the front of the muzzle."""
        def grin(p):
            q = p.copy()
            x = np.abs(q[:, 0]) / wide
            top = y + up * x ** 2
            low = y - deep * np.sqrt(np.clip(1 - x ** 2, 0, 1)) + up * x ** 2
            d = np.maximum(np.maximum(q[:, 1] - top, low - q[:, 1]), (np.abs(q[:, 0]) - wide))
            return np.maximum(d * .7, np.maximum(z - q[:, 2], q[:, 2] - z - .4))
        self.hole(grin)
        if tongue:
            self.inside(egg([0, y - deep * .95, z + .035], [wide * .55, deep * .42, reach]), tongue)
        if teeth:
            def row(p):
                x = np.abs(p[:, 0]) / wide
                top = y + up * x ** 2
                gap = np.abs(((p[:, 0] / .026) % 1) - .5) * .026
                return np.maximum(np.maximum(np.abs(p[:, 1] - top + .004) - .012, np.abs(p[:, 0]) - wide * .86), np.maximum(np.maximum(z + .012 - p[:, 2], p[:, 2] - z - reach + .012), gap - .0125) * .8)
            self.inside(row, '#f4f1e6', SMOOTH)
        if fangs:
            self.inside(both(limb([wide * .55, y + .012, z + reach - .012], [wide * .52, y - .032, z + reach - .010], .012, .003)), '#f4f1e6', SMOOTH)

    def nose(self, at, r, colour='#17110f', nostrils=True):
        self.head(egg(at, r), colour, k=.006, fur=0, what=SMOOTH)
        if nostrils:
            self.holes.append((lambda p, a=np.array(at), r=np.array(r): both(egg(a + [r[0] * .48, -r[1] * .25, r[2] * .86], [r[0] * .20, r[1] * .24, r[2] * .4]))(p - C.astype(F)), rgb('#050303'), .004))

    def ears(self, at, tip, wide=.075, thick=.028, inner='#d79c93', round_=False, k=.03, loose=.0, colour=None, curl=.02, hollow=True):
        """Pointed or round, hollowed out in front."""
        at, tip = np.array(at, float), np.array(tip, float)
        up = tip - at
        n = np.linalg.norm(up)
        up /= n
        front = np.array([.12, 0, 1.0])
        front -= up * (front @ up)
        front /= np.linalg.norm(front)
        turn = np.stack([np.cross(up, front), up, front], 1)
        if round_:
            shape = egg((at + tip) / 2, [wide, n * .62, thick], turn)
            dish = egg((at + tip) / 2 + front * thick * .95 + up * .004, [wide * .72, n * .44, thick * .75], turn)
        else:
            def shape(p):
                q = (p - at.astype(F)) @ turn.astype(F)
                t = np.clip(q[:, 1] / n, -.3, 1)
                w = wide * (1 - np.clip(t, 0, 1) ** 1.6) ** .8 + .004
                return (np.sqrt((q[:, 0] / w) ** 2 + (q[:, 2] / (thick * (1.05 - .7 * np.clip(t, 0, 1)))) ** 2 + np.maximum(q[:, 1] / n - 1, 0) ** 2 * 60) - 1) * np.minimum(w, thick * (1.05 - .7 * np.clip(t, 0, 1))) * .8 + np.maximum(-.3 * n - q[:, 1], 0)

            def dish(p):
                q = (p - at.astype(F)) @ turn.astype(F)
                t = np.clip(q[:, 1] / n, 0, 1)
                w = wide * .68 * (1 - t ** 1.6) ** .8 + .002
                return (np.sqrt((q[:, 0] / w) ** 2 + ((q[:, 2] - thick * 1.0) / (thick * .85)) ** 2 + ((q[:, 1] - n * .42) / (n * .46)) ** 4) - 1) * .02
        if hollow:
            self.head(both(cut(shape, dish, .010)), colour, k=k, loose=loose, fur=min(self.fur, .010), paint=lambda p, c: mixed(c, rgb(inner), step(.007, -.001, both(dish)(p - C.astype(F)))))
        else:
            self.head(both(shape), colour, k=k, loose=loose)

    def tail(self, points, r0, r1, colour=None, k=.03, **kw):
        self.add(tube(points, r0, r1), colour, k=k, bone='Hips', loose=1, **kw)

    def ruff(self, colour, n=9, r=.062, out=.235, y=-.15, long=.10, z=-.03, spread=1.25):
        """A collar of tufts from cheek to cheek under the jaw."""
        parts = []
        for i in range(n):
            a = (i / (n - 1)) * spread
            at = np.array([np.sin(a * np.pi / 2 * 1.15) * out, y + (1 - np.cos(a * np.pi / 2)) * .22, z + .10 * np.cos(a * np.pi / 2)])
            way = np.array([np.sin(a * 1.6) * .8, -.8 + .55 * a, -.05])
            parts.append(limb(at, at + way / np.linalg.norm(way) * long, r, .012))
        self.head(both(melt(parts, .02)), colour, k=.04, fur=self.fur * 1.25)


def mixed(a, b, t):
    return a + (np.asarray(b) - a) * np.asarray(t)[:, None]


# ---- the kinds of animal -------------------------------------------------------------------
def dog(m, d):
    """Wolves, foxes, coyotes, hounds, a raccoon, a bulldog."""
    long = d.get('muzzle', .15)
    light, dark = rgb(m.b), rgb(d.get('mask', m.a))

    def face(p, c):
        q = p - C
        if 'mask' in d:             # dark round the eyes, with a pale line over it
            band = step(.075, .05, np.abs(q[:, 1] - .045 + .25 * np.maximum(np.abs(q[:, 0]) - .06, 0))) * step(.0, .06, q[:, 2]) * step(.015, .035, np.abs(q[:, 0]))
            c = mixed(c, light, step(.115, .09, np.abs(q[:, 1] - .05)) * step(.02, .08, q[:, 2]))
            return mixed(c, dark, band)
        cheek = step(.0, -.07, q[:, 1] + .35 * np.maximum(.15 - np.abs(q[:, 0]), 0)) * step(-.02, .07, q[:, 2])
        return mixed(c, light, cheek)
    m.skull(jaw=d.get('jaw', (.13, .12, .13)), paint=face)
    w = d.get('snout', .085)
    m.head(melt([limb([0, -.055, .13], [0, -.060, .17 + long], w * 1.25, w * .72), both(limb([.045, -.085, .15], [.035, -.082, .16 + long], w * .75, w * .62))], .03), m.b, k=.05, fur=m.fur * .55,
           paint=lambda p, c: mixed(c, rgb(d.get('bridge', m.a)), step(-.045, -.005, p[:, 1] - C[1]) * step(.05, .02, np.abs(p[:, 0]))))
    m.head(melt([limb([0, -.17, .10], [0, -.158, .11 + long * .9], w * .72, w * .52)], .02), m.b, k=.025, fur=m.fur * .5)
    m.smile(y=-.118, z=.13, wide=w * 1.45, deep=.034, up=.07, reach=long + .025, fangs=True)
    m.nose([0, -.022, .195 + long + w * .45], [w * .46, w * .36, w * .34])
    m.eye(lid=d.get('lid', .34), tilt=d.get('tilt', 14), iris=d.get('iris', '#8a5a12'), y=.06, z=.172, lids=d.get('mask'))
    kind = d.get('ears', 'up')
    if kind == 'up':
        m.ears([.135, .165, -.02], [.205, .425, -.03], wide=.082, inner=d.get('inner', '#caa09a'))
    elif kind == 'round':
        m.ears([.155, .15, -.02], [.225, .30, -.03], wide=.075, round_=True, inner=d.get('inner', '#4a4448'))
    elif kind == 'flop':
        m.head(both(tube([[.15, .17, -.02], [.255, .13, -.01], [.295, -.04, .02], [.285, -.16, .04]], .038, .055, 5)), d.get('ear', m.a), k=.03, loose=.7)
    elif kind == 'button':
        m.head(both(melt([limb([.15, .19, .0], [.225, .245, .02], .045, .035), limb([.225, .245, .02], [.255, .165, .08], .035, .018)], .02)), d.get('ear', m.a), k=.025)
    if d.get('ruff', True):
        m.ruff(d.get('collar', m.b))
    if d.get('brows'):
        m.brow([.045, .155, .205], [.165, .175, .165], .022, d['brows'], [.10, .185, .205])
    t = d.get('tail', .085)
    if t:
        tip = d.get('tip')
        m.tail([[0, 1.18, -.20], [0, 1.02, -.36], [.03, .86, -.50], [.05, .84, -.66]], t * .62, t * .95, fur=m.fur * 1.5, paint=None if not tip else tails(tip, d.get('bands')))


def tails(tip, bands=None):
    def paint(p, c):
        s = -p[:, 2]
        if bands:
            return mixed(c, rgb(tip), step(-.2, .2, np.sin(s * 42)))
        return mixed(c, rgb(tip), step(.53, .60, s))
    return paint


def cat(m, d):
    """Lions, leopards, a cheetah, a jaguar."""
    light = rgb(m.b)
    mark = rgb(d.get('marks', '#1a1310'))

    def coat(p, c):
        if d.get('spots'):
            s = spots(p, d['spots'], 3)
            ringed = step(.42, .34, s) * (1 if d['spots'] < .07 else step(.16, .22, s))
            c = mixed(c, mark, ringed * .92)
        return c

    def face(p, c):
        q = p - C
        c = coat(p, c)
        c = mixed(c, light, step(.03, -.05, q[:, 1]) * step(.02, .08, q[:, 2]))
        if d.get('tears'):
            line = np.abs(np.abs(q[:, 0]) - .052 - .25 * np.maximum(-q[:, 1] - .02, 0))
            c = mixed(c, mark, step(.014, .007, line) * step(.06, .03, q[:, 1]) * step(-.14, -.10, q[:, 1]) * (q[:, 2] > .08))
        return c
    m.skull(r=(.25, .245, .235), jaw=(.125, .115, .12), paint=face)
    for b in m.bits[:-1]:
        if b.what == FUR and b.paint is None:
            b.paint = coat
        elif b.what == FUR:
            b.paint = lambda p, c, was=b.paint: was(p, coat(p, c))
    m.head(melt([egg([0, -.01, .20], [.052, .075, .07]), both(egg([.052, -.068, .225], [.068, .056, .062]))], .02), m.b, k=.04, fur=m.fur * .5, paint=lambda p, c: mixed(c, rgb(m.a), step(-.04, 0, p[:, 1] - C[1])))
    m.head(egg([0, -.165, .18], [.075, .045, .062]), m.b, k=.03, fur=m.fur * .5)
    m.smile(y=-.115, z=.14, wide=.115, deep=.042, up=.055, reach=.115, fangs=True)
    m.nose([0, -.018, .278], [.036, .025, .022], d.get('nose', '#8d4a45'))
    m.eye(iris=d.get('iris', '#b98a16'), lid=.36, tilt=d.get('tilt', 12), y=.062, z=.170)
    m.ears([.155, .15, -.01], [.235, .30, -.02], wide=.078, round_=True, inner=d.get('inner', '#cfa9a0'))
    if d.get('mane'):
        parts, back = [], []
        for i in range(17):
            a = np.pi * (i / 16) * .98
            for layer, (r, z, long) in enumerate(((.235, .02, .15), (.245, -.10, .19))):
                x, y = np.sin(a + layer * .1) * r, np.cos(a + layer * .1) * r * 1.02 + .0
                way = np.array([np.sin(a) * 1.0, np.cos(a) * .9 - .25, -.25 - .3 * layer])
                (parts if layer == 0 else back).append(limb([x, y, z], np.array([x, y, z]) + way / np.linalg.norm(way) * long, .07, .012))
        m.head(both(melt(back, .03)), d.get('mane2', d['mane']), k=.03, fur=m.fur * 1.6, loose=.12)
        m.head(both(melt(parts, .03)), d['mane'], k=.03, fur=m.fur * 1.6, loose=.12)
        m.add(egg([0, 1.80, .10], [.19, .16, .12]), d['mane'], k=.04, fur=m.fur * 1.6, bone='Chest')
    m.tail([[0, 1.16, -.20], [0, .95, -.34], [.04, .80, -.52], [.06, .92, -.68], [.05, 1.06, -.72]], .035, .03 if not d.get('thick') else .06, paint=coat)
    if d.get('mane'):
        m.tail([[.055, 1.03, -.715], [.05, 1.16, -.735]], .055, .02, d['mane'], fur=.03)


def bear(m, d):
    light = rgb(m.b)
    m.skull(r=(.265, .245, .235), jaw=(.14, .13, .13), paint=(lambda p, c: mixed(c, light, step(.15, .11, np.hypot(p[:, 0], p[:, 1] - C[1] + .06)) * (p[:, 2] > .1))))
    m.head(melt([limb([0, -.045, .14], [0, -.055, .27], .095, .068), both(egg([.045, -.075, .24], [.055, .05, .06]))], .03), m.b, k=.045, fur=m.fur * .5)
    m.head(limb([0, -.16, .11], [0, -.155, .215], .065, .05), m.b, k=.03, fur=m.fur * .5)
    m.smile(y=-.118, z=.14, wide=.115, deep=.036, up=.06, reach=.135, fangs=True)
    m.nose([0, -.012, .325], [.046, .033, .028])
    m.eye(iris=d.get('iris', '#4b2a10'), lid=.32, tilt=d.get('tilt', 10), y=.062, z=.172, r=.057)
    m.ears([.155, .165, -.02], [.235, .305, -.02], wide=.078, thick=.038, round_=True, inner=d.get('inner', m.b))
    m.ruff(d.get('collar', m.a), n=7, r=.07, out=.225, long=.08)
    m.add(ball([0, 1.16, -.235], .065), None, k=.03, bone='Hips')


def bull(m, d):
    """Bulls and bison: a broad muzzle, horns, a curly top."""
    m.skull(r=(.25, .255, .235), jaw=(.12, .13, .13))
    m.head(melt([limb([0, -.02, .12], [0, -.095, .235], .125, .098), both(egg([.05, -.10, .26], [.070, .062, .06]))], .04), m.b, k=.05, fur=m.fur * .35)
    m.head(limb([0, -.195, .10], [0, -.195, .20], .085, .07), m.b, k=.03, fur=m.fur * .35)
    m.smile(y=-.158, z=.13, wide=.13, deep=.03, up=.05, reach=.145)
    m.nose([0, -.078, .305], [.082, .042, .030], d.get('nose', '#2a1a17'))
    m.eye(x=.112, y=.075, z=.160, r=.054, iris=d.get('iris', '#5a2a10'), lid=.40, tilt=18)
    horn = d.get('horn', '#e8dcc0')
    dark = rgb('#2b221c')
    if d.get('bison'):
        pts = [[.17, .14, -.03], [.275, .165, -.02], [.305, .27, .0], [.265, .35, .03]]
    else:
        pts = [[.17, .14, -.02], [.305, .155, .0], [.375, .27, .05], [.345, .385, .10]]
    end = np.array(pts[-1])
    m.head(both(tube(pts, .050, .010)), horn, k=.010, fur=0, what=SMOOTH, paint=lambda p, c: mixed(c, dark, step(.13, .03, np.linalg.norm(np.stack([np.abs(p[:, 0]), p[:, 1] - C[1], p[:, 2] - C[2]], 1) - end, axis=1))))
    m.head(both(egg([.285, .055, -.03], [.095, .042, .03], turned(z=-22))), None, k=.02, fur=m.fur * .8, loose=.15)
    curls = [ball([x, .235 - 1.6 * x * x + .012 * ((i * 7) % 3), .06 + .035 * ((i * 5) % 3) - .03], .055 if d.get('bison') else .042) for i, x in enumerate(np.linspace(-.13, .13, 9))]
    m.head(melt(curls, .02), d.get('mop', m.a), k=.02, fur=m.fur * 1.8)
    if d.get('bison'):
        m.ruff(d.get('mop', m.a), n=9, r=.075, out=.235, long=.13)
        m.head(limb([0, -.24, .10], [0, -.38, .12], .06, .015), d.get('mop', m.a), k=.03, fur=m.fur * 2, loose=.3)
        m.add(melt([egg([0, 1.80, -.08], [.25, .17, .17]), both(egg([.19, 1.78, 0], [.13, .12, .13]))], .05), d.get('mop', m.a), k=.05, fur=m.fur * 1.8, bone='Chest')
    if d.get('ring'):
        m.head(ring([0, -.128, .315], [0, .25, 1], .034, .0075), d['ring'], k=0, fur=0, what=METAL)
    m.tail([[0, 1.14, -.21], [0, .92, -.30], [.02, .74, -.33]], .026, .022)
    m.tail([[.02, .76, -.33], [.025, .62, -.34]], .05, .02, d.get('mop', m.a), fur=.03)


def deer(m, d):
    """Deer, moose, mountain goats: a long face and something on top."""
    light = rgb(m.b)
    long = d.get('long', .15)
    m.skull(r=(.225, .245, .225), jaw=(.10, .12, .12), paint=lambda p, c: mixed(c, light, step(.02, .0, np.abs(np.hypot(np.abs(p[:, 0]) - .098, p[:, 1] - C[1] - .055) - .085)) * .0 + step(-.12, -.18, p[:, 1] - C[1])))
    w = d.get('snout', .075)
    m.head(limb([0, -.02, .12], [0, -.085, .18 + long], w * 1.35, w), None, k=.05, fur=m.fur * .4, paint=lambda p, c: mixed(c, light, step(-.06, -.10, p[:, 1] - C[1] + .3 * (p[:, 2] - C[2] - .2) * 0) + step(.16 + long, .21 + long, p[:, 2] - C[2]) * .8 * (1 - step(-.06, -.10, p[:, 1] - C[1]))))
    m.head(limb([0, -.165, .10], [0, -.172, .14 + long], w * .85, w * .72), m.b, k=.03, fur=m.fur * .4)
    m.smile(y=-.148, z=.13, wide=w * 1.45, deep=.028, up=.06, reach=long + .07)
    m.nose([0, -.062, .175 + long + w], [w * .55, w * .42, w * .3], d.get('nose', '#1d1412'))
    m.eye(x=.118, y=.07, z=.142, r=.058, iris=d.get('iris', '#4a2509'), lid=.30, tilt=8)
    m.ears([.17, .10, -.04], [.38, .20, -.04], wide=.072, inner=d.get('inner', '#dcbba8'), thick=.03)
    top = d.get('top', 'antlers')
    bone = d.get('horn', '#cdb48c')
    if top == 'antlers':
        beam = [[.09, .20, -.04], [.17, .36, -.08], [.27, .50, -.05], [.25, .66, .03]]
        m.head(both(melt([tube(beam, .026, .012), limb([.10, .25, -.05], [.10, .36, .06], .018, .008), limb([.20, .41, -.075], [.14, .53, .0], .017, .008), limb([.265, .52, -.045], [.38, .60, -.02], .016, .007)], .015)), bone, k=.01, fur=.003, what=SMOOTH)
    elif top == 'palms':
        def palm(p):
            q = (p - np.array([.36, .36, -.05], F)) @ turned(z=-38, x=-12).astype(F)
            flat = egg([0, 0, 0], [.10, .17, .022])(q)
            fingers = [limb([.02, y, 0], [.155 - abs(y) * .25, y * 1.35 + .03, .02], .021, .012) for y in (-.09, -.03, .04, .11)]
            return soft_min(flat, melt(fingers, .01)(q), .03)
        m.head(both(melt([limb([.10, .19, -.04], [.27, .28, -.05], .030, .028), palm], .03)), bone, k=.01, fur=.003, what=SMOOTH)
    else:
        m.head(both(tube([[.075, .20, .02], [.095, .34, -.03], [.13, .42, -.13], [.17, .40, -.24]], .042, .010)), bone, k=.01, fur=0, what=SMOOTH)
    if d.get('beard'):
        m.head(tube([[0, -.225, .15], [0, -.32, .17], [0, -.42, .14]], .055, .012), d['beard'], k=.03, fur=m.fur * 1.5, loose=.4)
    if d.get('mop'):
        m.head(melt([limb([x, .22, .03], [x * 1.3, .16, .17 - abs(x)], .05, .015) for x in (-.09, -.03, .035, .09)], .02), d['mop'], k=.03, fur=m.fur * 1.4)
        m.ruff(d['mop'], n=7, long=.12)
    m.tail([[0, 1.17, -.21], [0, 1.20, -.30]], .055, .03, m.b, fur=.022)


def horse(m, d):
    light = rgb(m.b)
    blaze = lambda p, c: mixed(c, light, step(.034, .024, np.abs(p[:, 0]) + .12 * np.maximum(.1 - (p[:, 2] - C[2]), 0)) * step(.18, .15, p[:, 1] - C[1]) * (p[:, 2] > C[2]))
    m.skull(r=(.215, .25, .235), jaw=(.11, .14, .13), paint=blaze)
    m.head(limb([0, -.01, .12], [0, -.115, .335], .118, .082), None, k=.05, fur=m.fur * .4, paint=lambda p, c: mixed(blaze(p, c), rgb(d.get('snout', '#5b4a45')), step(.33, .39, p[:, 2] - C[2])))
    m.head(limb([0, -.18, .10], [0, -.205, .30], .072, .058), d.get('snout', '#5b4a45'), k=.03, fur=m.fur * .4)
    m.smile(y=-.172, z=.14, wide=.115, deep=.028, up=.06, reach=.225)
    for f in [both(egg([.040, -.085, .405], [.017, .013, .025]))]:
        m.holes.append((lambda p, f=f: f(p - C.astype(F)), rgb('#120a08'), .008))
    m.eye(x=.125, y=.07, z=.132, r=.056, iris=d.get('iris', '#4a2509'), lid=.34, tilt=12)
    m.ears([.09, .19, -.04], [.125, .385, -.03], wide=.058, inner='#c59a8c')
    crest = [limb([0, .25 - .012 * i * i * .8, .03 - .055 * i], [(.05 if i % 2 else -.05), .32 - .075 * i, -.06 - .055 * i], .05, .02) for i in range(7)]
    m.head(melt(crest + [limb([0, .25, .05], [.03, .13, .20], .05, .014), limb([0, .25, .05], [-.035, .16, .195], .045, .014)], .025), d.get('mane', '#efe6d2'), k=.02, fur=m.fur * 2.0, loose=.15)
    m.add(melt([limb([0, 2.0 - .1 * i, -.13], [(.04 if i % 2 else -.04), 1.9 - .1 * i, -.22], .055, .02) for i in range(3)], .025), d.get('mane', '#efe6d2'), k=.02, fur=m.fur * 2, bone='Chest')
    m.tail([[0, 1.18, -.21], [0, 1.14, -.36], [.03, .90, -.44], [.04, .64, -.42]], .045, .055, d.get('mane', '#efe6d2'), fur=.034)


def bird(m, d):
    """Hawks, eagles, a pelican, a pigeon, a parrot, an owl, a flamingo."""
    face = rgb(d.get('face', m.b))
    beak, long = d.get('beak', '#f0b323'), d.get('bill', .13)

    def mask(p, c):
        q = p - C
        if d.get('disc'):           # the round face of an owl
            r = np.hypot(np.abs(q[:, 0]) - .10, q[:, 1] - .045)
            c = mixed(c, face, step(.150, .135, r) * (q[:, 2] > .02))
            return mixed(c, rgb(d.get('rim', m.a)), step(.018, .008, np.abs(r - .150)) * (q[:, 2] > .02) * .9)
        if d.get('bald'):           # white down to a ragged collar
            c = mixed(c, m.b if isinstance(m.b, np.ndarray) else rgb(m.b), step(-.20, -.16, q[:, 1] + .05 * noise(p, 22)))
        if d.get('sheen'):
            c = mixed(c, rgb(d['sheen']), step(-.05, -.16, q[:, 1]))
        if 'face' in d:
            c = mixed(c, face, step(.16, .12, np.hypot(np.abs(q[:, 0]) - .06, q[:, 1] - .01)) * step(.03, .09, q[:, 2]))
        return c
    m.skull(r=(.245, .25, .235), jaw=(.10, .11, .11), paint=mask)
    m.eye(x=.105, y=.055, z=.165, r=.066 if not d.get('disc') else .080, iris=d.get('iris', '#d98a00'), lid=d.get('lid', .34), tilt=d.get('tilt', 18), lids=d.get('lids'), pupil=.48)
    w = d.get('wide', .068)
    if d.get('pouch'):
        up = melt([limb([0, -.045, .17], [0, -.10, .17 + long], w, w * .55)], .02)
        m.head(cut(up, half([0, -.085, .3], [0, 1, .16]), .01), beak, k=.012, fur=0, what=SMOOTH)
        m.head(cut(melt([limb([0, -.13, .15], [0, -.165, .14 + long], w * 1.05, w * .5), egg([0, -.185, .27], [w * .95, .085, .14])], .05), half([0, -.112, .3], [0, -1, -.16]), .01), d['pouch'], k=.014, fur=0, what=SMOOTH)
    else:
        hook = d.get('hook', .06)
        top = tube([[0, -.012, .16], [0, -.018, .17 + long * .7], [0, -.05, .175 + long], [0, -.055 - hook, .165 + long * .95]], w, .012, 6)
        m.head(cut(top, half([0, -.062 , .2], [0, 1, 0]), .008) if hook < .02 else top, beak, k=.012, fur=0, what=SMOOTH)
        m.head(limb([0, -.108, .15], [0, -.112, .15 + long * .72], w * .72, w * .25), d.get('lower', beak), k=.012, fur=0, what=SMOOTH)
        m.hole(lambda p: np.maximum(np.maximum(np.abs(p[:, 1] + .080 - .5 * p[:, 0] ** 2 * 8) - .0125, np.abs(p[:, 0]) - w * 1.25), .165 - p[:, 2]), '#5a1518', .008)
        m.holes.append((lambda p: both(egg([w * .42, .012, .185 + long * .28], [.008, .007, .014]))(p - C.astype(F)), rgb('#2a1a08'), .004))
    crest = d.get('crest')
    if crest == 'up':
        m.head(melt([limb([x, .21, .03 - abs(x)], [x * 2.1, .345 - 1.5 * abs(x), -.07], .040, .010) for x in (-.09, -.045, 0, .045, .09)], .015), d.get('plume', m.a), k=.025, fur=m.fur * 1.3)
    elif crest == 'back':
        m.head(melt([limb([x, .19 - .05 * i, -.10 - .04 * i], [x * 1.6, .25 - .10 * i, -.29 - .03 * i], .05, .012) for i in range(4) for x in (-.09, 0, .09)], .02), d.get('plume', m.a), k=.03, fur=m.fur * 1.3)
    elif crest == 'tufts':
        m.head(both(melt([limb([.12, .19, .05], [.255, .335, .0], .05, .010), limb([.14, .17, .03], [.29, .27, -.03], .045, .010)], .02)), d.get('plume', m.a), k=.03, fur=m.fur * 1.3)
    # Feathers hang from the arms and fan out behind.
    a, b, c_ = J['ArmR'], J['ForearmR'], J['HandR']
    rows = []
    for i in range(9):
        t = i / 8
        at = a + (b - a) * min(1, t * 2) if t < .5 else b + (c_ - b) * (t * 2 - 1)
        down = np.array([.25 - .3 * t, -1, -.62 + .15 * t])
        rows.append(egg(at + down / np.linalg.norm(down) * (.12 + .04 * np.sin(t * 3)), [.034, .125 + .045 * np.sin(t * 3), .016], np.stack([(lambda x: x / np.linalg.norm(x))(np.cross(down, [.6, .2, -.8])), down / np.linalg.norm(down), (lambda x: x / np.linalg.norm(x))(np.cross(np.cross(down, [.6, .2, -.8]), down))], 1)))
    for i, r in enumerate(rows):
        m.add(both(r), d.get('wing', m.a), k=.008, fur=.005, bone='ArmR' if i < 4 else 'ForearmR', loose=.3, paint=tipped(d.get('wingtip'), a, c_))
    fan = [egg([x, 1.02, -.32 - .04 * np.cos(x * 6)], [.045, .20, .018], turned(x=32, z=x * 130)) for x in (-.15, -.075, 0, .075, .15)]
    m.add(melt(fan, .006), d.get('fan', m.a), k=.02, fur=.005, bone='Hips', loose=.5)


def tipped(colour, a, b):
    if not colour:
        return None
    return lambda p, c: mixed(c, rgb(colour), step(1.44, 1.36, p[:, 1] + .2 * (np.abs(p[:, 0]) - .4)))


def dragon(m, d):
    """Dragons, a dinosaur, a desert lizard: scales, a wide grin, spikes down the back."""
    light = rgb(m.b)
    long = d.get('muzzle', .17)

    def scales(p, c):
        s = spots(p, .03, 5)
        return c * (.86 + .28 * step(.55, .2, s))[:, None]
    for b in m.bits:
        if b.what == FUR:
            b.paint = (lambda p, c, was=b.paint: scales(p, was(p, c) if was else c))
    m.skull(r=(.24, .235, .235), jaw=(.12, .11, .12), paint=scales)
    m.head(melt([limb([0, -.03, .12], [0, -.050, .17 + long], .128, .088), both(egg([.05, -.012, .20 + long], [.045, .036, .05]))], .03), None, k=.05, fur=.004, paint=lambda p, c: mixed(scales(p, c), light, step(-.07, -.11, p[:, 1] - C[1])))
    m.head(limb([0, -.165, .09], [0, -.165, .14 + long], .10, .072), m.b, k=.03, fur=.004)
    m.smile(y=-.118, z=.10, wide=.14, deep=.036, up=.055, reach=long + .10, fangs=True)
    m.holes.append((lambda p: both(egg([.05, .0, .25 + long], [.013, .011, .02]))(p - C.astype(F)), rgb('#120a08'), .006))
    m.eye(x=.112, y=.085, z=.150, r=.062, iris=d.get('iris', '#e0b400'), lid=.36, tilt=16)
    spike = d.get('spike', '#f2c14e')
    row = [([0, .235, .03], [0, .345, -.02]), ([0, .20, -.10], [0, .32, -.18]), ([0, .10, -.20], [0, .20, -.31]), ([0, -.03, -.23], [0, .03, -.35])]
    m.head(melt([limb(a, b, .042, .008) for a, b in row], .01), spike, k=.012, fur=.003, what=SMOOTH)
    m.add(melt([limb([0, y, -.20], [0, y + .05, -.33], .042, .008) for y in (1.88, 1.05)], .01), spike, k=.012, fur=.003, what=SMOOTH)
    if d.get('horns'):
        m.head(both(tube([[.12, .17, -.03], [.19, .28, -.09], [.21, .40, -.19]], .035, .008)), d['horns'], k=.01, fur=0, what=SMOOTH)
    if d.get('frill'):
        m.head(both(melt([limb([.18, .06 - .07 * i, -.06], [.335 - .01 * i, .12 - .10 * i, -.15], .045, .008) for i in range(4)], .02)), d['frill'], k=.02, fur=.004)
    if d.get('wings'):
        def wing(p):
            q = (p - np.array([.13, 1.72, -.24], F)) @ turned(y=28, x=-10).astype(F)
            arm = chain([[0, 0, 0], [.17, .20, -.03], [.40, .16, -.06]], [.024, .02, .008])(q)
            x, y = q[:, 0] / .40, q[:, 1]
            top = .20 * np.sin(np.clip(x, 0, 1) * 2.2)
            low = -.20 + .17 * np.clip(x, 0, 1) + .05 * np.abs(np.sin(np.clip(x, 0, 1) * 9.4))
            skin = np.maximum(np.maximum(y - top, low - y), np.maximum(np.maximum(-x, x - 1) * .40, np.abs(q[:, 2] + .05 * np.clip(x, 0, 1)) - .012))
            return soft_min(arm, skin * .8, .02)
        m.add(both(wing), d['wings'], k=.012, fur=.003, bone='Chest', what=SMOOTH)
    m.tail([[0, 1.14, -.16], [0, .90, -.36], [.03, .62, -.58], [.06, .50, -.86], [.05, .58, -1.08]], .135, .025, fur=.004, k=.06, paint=scales)
    m.tail([[.055, .56, -1.04], [.05, .66, -1.16]], .055, .008, spike, fur=.003, k=.012)


def rabbit(m, d):
    m.skull(r=(.24, .245, .225), jaw=(.13, .115, .12))
    m.head(both(egg([.045, -.062, .215], [.062, .05, .055])), m.b, k=.03, fur=m.fur * .6)
    m.head(egg([0, -.15, .185], [.065, .038, .05]), m.b, k=.03, fur=m.fur * .5)
    m.smile(y=-.105, z=.13, wide=.10, deep=.040, up=.05, reach=.10, teeth=False)
    m.inside(box([0, -.112, .232], [.026, .026, .009], .006), '#f7f4ea', SMOOTH)
    m.nose([0, -.022, .268], [.025, .018, .016], '#d77f88', nostrils=False)
    m.eye(iris=d.get('iris', '#2f6db0'), lid=.24, tilt=2, y=.065, z=.165, r=.066, tall=1.25)
    for s in (0,):
        m.ears([.12, .16, -.03], [.20, .60, -.07], wide=.070, thick=.030, inner='#e2a6a6', loose=.25)
    m.add(ball([0, 1.17, -.25], .085), m.b, k=.02, fur=.034, bone='Hips')


def bee(m, d):
    """A hornet: compound eyes, feelers, stripes and wings."""
    light, dark = rgb(m.b), rgb(d.get('stripe', '#14161c'))
    for b in m.bits:
        if b.what == FUR:
            b.paint = lambda p, c, was=b.paint: mixed(was(p, c) if was else c, dark, step(-.15, .15, np.sin(p[:, 1] * 44)) * (p[:, 1] < 1.9))
    m.skull(r=(.25, .24, .225), jaw=(.11, .11, .11), paint=lambda p, c: mixed(c, light, step(-.02, -.07, p[:, 1] - C[1] - .06) * (p[:, 2] > C[2] + .05)))
    m.head(egg([0, -.09, .17], [.125, .085, .09]), m.b, k=.05, fur=m.fur * .5)
    m.smile(y=-.085, z=.12, wide=.115, deep=.048, up=.055, reach=.10)
    m.eye(x=.125, y=.075, z=.145, r=.088, iris=d.get('iris', '#159a9c'), lid=.27, tilt=20, tall=1.22, pupil=.5)
    m.head(both(tube([[.075, .22, .06], [.12, .36, .12], [.20, .44, .20]], .013, .011)), '#17181d', k=.008, fur=0, what=SMOOTH, loose=.4)
    m.head(both(ball([.20, .445, .205], .034)), d.get('tipcolour', m.b), k=.006, fur=.006, loose=.4)
    for (at, r, turn) in (([.26, 1.78, -.29], [.115, .27, .008], turned(y=20, z=-42, x=-14)), ([.23, 1.52, -.28], [.085, .19, .008], turned(y=20, z=-108, x=-8))):
        m.add(both(egg(at, r, turn)), '#cfe6ee', k=.01, fur=0, what=SMOOTH, bone='Chest')
    m.tail([[0, 1.16, -.15], [0, .98, -.33], [0, .80, -.42], [0, .70, -.43]], .17, .05, k=.07, paint=lambda p, c: mixed(c, dark, step(-.15, .15, np.sin(p[:, 1] * 44))))
    m.tail([[0, .71, -.43], [0, .57, -.41]], .028, .004, '#17181d', fur=0, what=SMOOTH, k=.01)


def seal(m, d):
    """Sea lions, an otter, an orca, a beaver: round heads, whiskers, no neck."""
    light = rgb(m.b)

    def face(p, c):
        q = p - C
        if d.get('orca'):
            c = mixed(c, light, step(-.07, -.10, q[:, 1]) * (q[:, 2] > -.05))
            return mixed(c, light, step(1, .85, np.hypot((np.abs(q[:, 0]) - .175) / .055, (q[:, 1] - .13 + .25 * (np.abs(q[:, 0]) - .175)) / .042)) * (q[:, 2] > 0))
        return mixed(c, light, step(.0, -.05, q[:, 1]) * step(.02, .08, q[:, 2]))
    m.skull(r=(.25, .245, .235), jaw=(.12, .115, .12), paint=face)
    if d.get('orca'):
        m.head(limb([0, -.04, .10], [0, -.055, .24], .155, .115), None, k=.06, fur=.003, paint=lambda p, c: mixed(c, light, step(-.09, -.11, p[:, 1] - C[1])))
        m.smile(y=-.095, z=.10, wide=.16, deep=.045, up=.06, reach=.245)
        fin = lambda p: np.maximum(limb([0, .10, -.20], [0, .40, -.36], .12, .012)(p), np.abs(p[:, 0]) - .022)
        m.head(fin, None, k=.03, fur=.003)
        m.tail([[0, 1.14, -.17], [0, .92, -.38], [0, .74, -.58], [0, .72, -.74]], .13, .04, fur=.003, k=.06)
        m.add(both(egg([.12, .72, -.80], [.15, .022, .075], turned(y=28))), None, k=.03, fur=.003, bone='Hips', loose=1)
    else:
        m.head(both(egg([.055, -.062, .215], [.075, .058, .066])), m.b, k=.03, fur=m.fur * .5)
        m.head(egg([0, -.160, .175], [.07, .042, .06]), m.b, k=.03, fur=m.fur * .5)
        m.smile(y=-.112, z=.13, wide=.115, deep=.042, up=.055, reach=.115, teeth=not d.get('buck'))
        if d.get('buck'):
            m.inside(box([0, -.128, .248], [.034, .036, .010], .006), '#f4eeda', SMOOTH)
        m.nose([0, -.008, .272], [.044, .030, .024])
        dots = [np.array([.075 + .022 * i, -.05 - .022 * j, .272 - .012 * i]) for i in range(2) for j in range(2)]
        m.head(both(melt([limb(a, a + np.array([.15, .01 - .035 * j, -.02]), .0045, .002) for j, a in enumerate(dots[:3])], 0)), '#e9e4da', k=.004, fur=0, what=SMOOTH, loose=.1)
        m.ears([.19, .10, -.03], [.255, .175, -.03], wide=.042, thick=.026, round_=True, inner=m.b)
        if d.get('flat'):
            m.tail([[0, 1.16, -.18], [0, 1.05, -.32]], .07, .06, k=.04)
            m.add(egg([0, .84, -.42], [.145, .25, .030], turned(x=22)), d['flat'], k=.03, fur=0, what=SMOOTH, bone='Hips', loose=.6)
        else:
            m.tail([[0, 1.15, -.17], [0, .92, -.34], [.02, .74, -.50], [.04, .70, -.68]], .095, .03, k=.05)
    m.eye(x=.105 if not d.get('orca') else .125, y=.065 if not d.get('orca') else .055, z=.168 if not d.get('orca') else .165, r=.060, iris=d.get('iris', '#3a2210'), lid=.28, tilt=6, pupil=.52)


def ape(m, d):
    skin = d.get('skin', '#c98f6f')
    m.skull(r=(.245, .25, .235), jaw=(.12, .12, .12))
    m.head(melt([both(egg([.085, .058, .135], [.098, .098, .085])), egg([0, -.075, .145], [.135, .105, .10])], .03), skin, k=.02, fur=.002, what=SMOOTH)
    m.head(egg([0, -.09, .19], [.115, .085, .075]), skin, k=.04, fur=.002, what=SMOOTH)
    m.smile(y=-.090, z=.14, wide=.115, deep=.045, up=.05, reach=.105)
    m.nose([0, .0, .235], [.036, .022, .022], skin)
    m.head(both(limb([.03, .130, .205], [.165, .125, .160], .030, .022)), d.get('brow', m.a), k=.02, fur=m.fur * .7)
    m.eye(x=.082, y=.062, z=.185, r=.054, iris='#4a2509', lid=.30, tilt=d.get('tilt', 8), lids=skin)
    m.ears([.20, .0, -.01], [.33, .055, -.02], wide=.085, thick=.03, round_=True, inner=skin, colour=skin)
    m.ruff(m.a, n=7, long=.07)


def boar(m, d):
    m.skull(r=(.25, .245, .235), jaw=(.13, .12, .12))
    m.head(limb([0, -.045, .13], [0, -.055, .30], .108, .076), m.b, k=.05, fur=m.fur * .4)
    m.head(can([0, -.052, .372], [0, .08, 1], .072, .066, .035, .012), d.get('nose', '#b06a63'), k=.012, fur=0, what=SMOOTH)
    m.holes.append((lambda p: both(egg([.026, -.050, .392], [.012, .017, .02]))(p - C.astype(F)), rgb('#2a100e'), .004))
    m.head(limb([0, -.165, .10], [0, -.162, .24], .075, .055), m.b, k=.03, fur=m.fur * .4)
    m.smile(y=-.128, z=.13, wide=.12, deep=.032, up=.055, reach=.175)
    m.head(both(tube([[.085, -.135, .245], [.125, -.115, .275], [.135, -.05, .285]], .018, .005, 5)), '#f2ead6', k=.006, fur=0, what=SMOOTH)
    m.eye(iris='#7a3a10', lid=.40, tilt=18, y=.07, z=.165, r=.055)
    m.ears([.15, .16, .0], [.27, .335, .04], wide=.075, inner='#c98f86')
    m.head(melt([limb([0, .24 - .02 * i * i, .03 - .07 * i], [0, .34 - .06 * i, -.06 - .08 * i], .045, .01) for i in range(5)], .02), d.get('mop', '#2a1c17'), k=.02, fur=m.fur * 2)
    m.tail([[0, 1.18, -.21], [.05, 1.22, -.27], [0, 1.27, -.30], [-.04, 1.22, -.33]], .018, .012)


KINDS = dict(dog=dog, cat=cat, bear=bear, bull=bull, deer=deer, horse=horse, bird=bird, dragon=dragon, rabbit=rabbit, bee=bee, seal=seal, ape=ape, boar=boar)

# ---- hats and other things they wear --------------------------------------------------------
CLUB1, CLUB2 = np.array([-1.0, 0, 0]), np.array([-2.0, 0, 0])   # dyed in the club's colours in the match


def tilt(f, at, x=0, z=0):
    m = turned(x=x, z=z).astype(F)
    a = np.array(at, F)
    return lambda p: f((p - a) @ m)


def crown(m, d):
    def f(p):
        a = np.arctan2(p[:, 0], p[:, 2])
        y = .055 + .05 * np.abs(((a / np.pi * 4) % 1) * 2 - 1) ** 1
        r = np.hypot(p[:, 0], p[:, 2])
        return np.maximum(np.abs(r - .155 - .12 * p[:, 1]) - .010, np.maximum(-.05 - p[:, 1], p[:, 1] - y) * .75)
    m.head(tilt(f, [0, .285, -.01], x=-6), '#e2b03a', k=0, fur=0, what=METAL)
    m.head(tilt(ring([0, -.045, 0], [0, 1, 0], .152, .016), [0, .285, -.01], x=-6), '#e2b03a', k=.004, fur=0, what=METAL)
    m.head(tilt(both(melt([ball([.16 * np.sin(a), -.002, .16 * np.cos(a)], .017) for a in (0, .8, 1.6, 2.4)], 0)), [0, .285, -.01], x=-6), CLUB1, k=0, fur=0, what=SMOOTH)


def tophat(m, d):
    at = [.03, .37, -.03]
    m.head(tilt(can([0, 0, 0], [0, 1, 0], .135, .155, .26, .01), at, x=-7, z=-9), '#101114', k=.0, fur=.001, what=FELT)
    m.head(tilt(can([0, -.125, 0], [0, 1, 0], .225, .23, .022, .009), at, x=-7, z=-9), '#101114', k=.004, fur=.001, what=FELT)
    m.head(tilt(can([0, -.085, 0], [0, 1, 0], .142, .144, .055, .004), at, x=-7, z=-9), CLUB1, k=.0, fur=.001, what=FELT)


def wizard(m, d):
    at = [0, .20, -.02]
    m.head(tilt(tube([[0, .02, 0], [0, .20, -.01], [.02, .36, -.05], [.07, .47, -.13]], .205, .012, 6), at, x=-6), CLUB1, k=0, fur=.001, what=FELT)
    m.head(tilt(can([0, .005, 0], [0, 1, 0], .335, .32, .022, .01), at, x=-6), CLUB1, k=.03, fur=.001, what=FELT)
    m.head(tilt(can([0, .045, 0], [0, 1, 0], .212, .205, .055, .006), at, x=-6), CLUB2, k=.0, fur=.001, what=FELT)


def tricorn(m, d):
    at = [0, .215, -.01]

    def brim(p):
        a = np.arctan2(p[:, 0], p[:, 2])
        r = np.hypot(p[:, 0], p[:, 2])
        wide = .30 - .055 * np.cos(3 * a + np.pi)
        lift = .11 * np.clip((r - .15) / .13, 0, 1) ** 1.3 * (.75 + .25 * np.cos(3 * a + np.pi))
        return np.maximum(np.abs(p[:, 1] - lift) - .011, r - wide) * .65
    m.head(tilt(melt([egg([0, .04, 0], [.185, .12, .185]), brim], .02), at, x=-4), CLUB1, k=0, fur=.001, what=FELT)


def captain(m, d):
    at = [0, .225, -.02]
    m.head(tilt(can([0, .055, 0], [0, 1, 0], .20, .245, .085, .025), at, x=-10), '#f4f4f1', k=0, fur=.001, what=FELT)
    m.head(tilt(can([0, 0, 0], [0, 1, 0], .195, .197, .06, .006), at, x=-10), CLUB1, k=0, fur=.001, what=FELT)
    m.head(tilt(meet(egg([0, -.02, .15], [.17, .022, .13], turned(x=16)), half([0, 0, .10], [0, 0, -1]), .005), at, x=-10), '#0f1115', k=0, fur=0, what=SMOOTH)
    m.head(tilt(egg([0, .03, .215], [.036, .032, .012]), at, x=-10), '#e2b03a', k=0, fur=0, what=METAL)


def plume(m, d):
    """A musketeer's hat, one side pinned up."""
    at = [0, .205, -.02]

    def brim(p):
        r = np.hypot(p[:, 0], p[:, 2])
        lift = .17 * np.clip((r - .16) / .16, 0, 1) ** 1.4 * step(.02, .14, p[:, 0]) - .035 * np.clip((r - .2) / .1, 0, 1)
        return np.maximum(np.abs(p[:, 1] - lift) - .011, r - .335) * .62
    m.head(tilt(melt([can([0, .075, 0], [0, 1, 0], .19, .165, .15, .03), brim], .025), at, x=-6, z=4), CLUB1, k=0, fur=.001, what=FELT)
    m.head(tilt(can([0, .035, 0], [0, 1, 0], .196, .192, .045, .005), at, x=-6, z=4), CLUB2, k=0, fur=.001, what=FELT)
    m.head(tilt(tube([[.18, .07, .04], [.25, .24, -.02], [.17, .33, -.17], [.02, .29, -.31]], .032, .040, 7), at, x=-6), CLUB2, k=0, fur=.022, loose=.35)


def cowboy(m, d):
    at = [0, .215, -.02]

    def brim(p):
        lift = 1.7 * p[:, 0] ** 2 - .35 * p[:, 2] ** 2
        return np.maximum(np.abs(p[:, 1] - lift) - .011, np.hypot(p[:, 0] / .30, p[:, 2] / .345) * .3 - .3) * .6
    top = cut(egg([0, .10, 0], [.165, .165, .19]), egg([0, .30, 0], [.045, .085, .20]), .03)
    m.head(tilt(melt([top, brim], .03), at, x=-6), d.get('hat', '#e9dcc3'), k=0, fur=.001, what=FELT)
    m.head(tilt(can([0, .035, 0], [0, 1, 0], .176, .172, .035, .005), at, x=-6), CLUB1, k=0, fur=.001, what=FELT)


def cap(m, d):
    """A racing cap, peak to the front."""
    at = [0, .13, -.02]
    m.head(tilt(meet(egg([0, 0, 0], [.268, .185, .255]), half([0, .015, 0], [0, -1, 0]), .006), at, x=-8), CLUB1, k=0, fur=.001, what=FELT)
    m.head(tilt(meet(egg([0, .03, .24], [.155, .016, .15], turned(x=14)), half([0, 0, .17], [0, 0, -1]), .004), at, x=-8), CLUB2, k=0, fur=.001, what=FELT)
    m.head(tilt(ball([0, .186, 0], .018), at, x=-8), CLUB2, k=0, fur=.001, what=FELT)


def helmet(m, d):
    """An astronaut's helmet with the visor up."""
    shell = cut(cut(egg([0, .015, -.02], [.315, .315, .30]), egg([0, .015, -.02], [.292, .292, .278]), .004), egg([0, .0, .235], [.235, .225, .24]), .012)
    m.head(shell, '#f1f2f3', k=0, fur=0, what=SMOOTH)
    m.head(lambda p: np.maximum(np.abs(egg([0, .0, .235], [.235, .225, .24])(p)) - .013, np.abs(egg([0, .015, -.02], [.318, .318, .303])(p)) - .014), CLUB1, k=.004, fur=0, what=SMOOTH)
    m.head(both(can([.312, .0, -.02], [1, 0, 0], .062, .055, .035, .01)), CLUB1, k=.004, fur=0, what=SMOOTH)


def shades(m, d):
    e = m.eyes[0]
    x, y, z = e['at']
    lens = both(meet(egg([x, y - .004, z + .028], [e['r'] * 1.38, e['r'] * 1.16, .05]), half([0, y + .052, 0], [0, 1, 0]), .008))
    m.head(lens, '#0b0c10', k=0, fur=0, what=METAL)
    m.head(melt([limb([-.06, y + .03, z + .068], [.06, y + .03, z + .068], .010, .010), both(limb([x + e['r'] * 1.2, y + .03, z + .01], [.262, y + .02, -.06], .009, .009))], .004), '#0b0c10', k=0, fur=0, what=METAL)


def goggles(m, d):
    m.head(both(can([.088, .205, .138], [.25, .62, .75], .066, .062, .05, .014)), CLUB1, k=0, fur=0, what=SMOOTH)
    m.head(both(egg(np.array([.088, .205, .138]) + np.array([.25, .62, .75]) * .024, [.05, .05, .016], None)), '#1c2a38', k=0, fur=0, what=METAL)
    m.head(meet(ring([0, .165, -.01], [0, 1, .30], .236, .020), half([0, 0, .11], [0, 0, 1]), .004), '#17181c', k=0, fur=.001, what=FELT)


def bandana(m, d):
    m.add(lambda p: np.maximum(np.abs(limb([0, 1.80, 0], [0, 2.0, .03], .215, .19)(p)) - .014, np.abs(p[:, 1] - 1.905 - .25 * p[:, 2] * -1) - .042), CLUB1, k=0, fur=.001, what=FELT, bone='Chest')
    m.add(egg([0, 1.79, .20], [.13, .115, .02], turned(x=-14)), CLUB1, k=.02, fur=.001, what=FELT, bone='Chest')


def flatcap(m, d):
    at = [0, .19, .0]
    m.head(tilt(melt([meet(egg([0, 0, -.01], [.255, .115, .255]), half([0, -.01, 0], [0, -1, 0]), .01), meet(egg([0, .0, .20], [.18, .03, .13], turned(x=16)), half([0, 0, .15], [0, 0, -1]), .004)], .03), at, x=-6), CLUB1, k=0, fur=.002, what=FELT)


def hardhat(m, d):
    at = [0, .15, -.02]
    m.head(tilt(meet(melt([egg([0, 0, 0], [.268, .20, .262]), box([0, .15, 0], [.026, .06, .19], .02)], .03), half([0, .01, 0], [0, -1, 0]), .006), at, x=-6), CLUB2, k=0, fur=0, what=SMOOTH)
    m.head(tilt(can([0, .012, .025], [0, 1, 0], .30, .29, .018, .007), at, x=-6), CLUB2, k=.01, fur=0, what=SMOOTH)


def toque(m, d):
    at = [0, .13, -.03]
    m.head(tilt(meet(egg([0, 0, 0], [.272, .22, .262]), half([0, .03, 0], [0, -1, 0]), .01), at, x=-10), CLUB1, k=0, fur=.004, what=FELT)
    m.head(tilt(can([0, .045, 0], [0, 1, 0], .279, .272, .075, .02), at, x=-10), CLUB2, k=.005, fur=.004, what=FELT)
    m.head(tilt(ball([0, .245, -.02], .058), at, x=-10), CLUB2, k=.005, fur=.03)


WEAR = {f.__name__: f for f in (crown, tophat, wizard, tricorn, captain, plume, cowboy, cap, helmet, shades, goggles, bandana, flatcap, hardhat, toque)}

# ---- the cast -------------------------------------------------------------------------------
CAST = {
    'ATL': dict(name='Talon', kind='bird', fur1='#7a2a22', fur2='#ead9bd', face='#ead9bd', belly='#ead9bd', wing='#6a221c', wingtip='#2a1512', beak='#f2b52a', crest='back', hand='#f2b52a', fan='#5a1d18'),
    'BOS': dict(name='Finnegan', kind='dog', fur1='#8d8a83', fur2='#c9c5ba', fur=.030, muzzle=.17, ears='flop', ear='#6d6a65', tilt=2, lid=.28, ruff=True, brows='#c9c5ba', iris='#6b4a1e', **{'with': ('flatcap',)}),
    'BKN': dict(name='Stoop', kind='dog', fur1='#7d7f84', fur2='#e6e4de', mask='#1b1c20', muzzle=.10, snout=.07, ears='round', tip='#1b1c20', bands=True, tail=.11, hand='#26272b', leg='#5a5c61', belly='#d5d3cd', tilt=8),
    'CHA': dict(name='Zinger', kind='bee', fur1='#17a0ab', fur2='#f3e9d0', stripe='#2c2058', iris='#7a5cc4', tipcolour='#7a5cc4', hand='#f3e9d0', fur=.009),
    'CHI': dict(name='Stampede', kind='bull', fur1='#a3121c', fur2='#d9a58c', mop='#4a0a0f', ring='#d9ae44', fur=.013, fat=1.08, hand='#2a1614', belly='#a3121c'),
    'CLE': dict(name='Gascon', kind='dog', fur1='#c25a1d', fur2='#f4ead8', muzzle=.15, snout=.07, tip='#f4ead8', tail=.12, hand='#2a1714', iris='#4d7a2a', **{'with': ('plume',)}),
    'DAL': dict(name='Dusty', kind='horse', fur1='#5d7fb0', fur2='#f3f1ea', mane='#e9ecef', snout='#46546b', fur=.008, hand='#33415a', **{'with': ('bandana',)}),
    'DEN': dict(name='Summit', kind='deer', top='horns', horn='#3a332d', fur1='#eeeae0', fur2='#ffffff', nose='#4a3a36', beard='#f6f3ea', mop='#f6f3ea', fur=.034, long=.13, hand='#5a5048', iris='#c08a1a', inner='#d9b3a6'),
    'DET': dict(name='Diesel', kind='dog', fur1='#b98a5a', fur2='#f2ead9', muzzle=.055, snout=.115, jaw=(.15, .14, .14), ears='button', tail=.05, ruff=False, lid=.42, tilt=18, fur=.008, fat=1.12, iris='#4b2a10', **{'with': ('goggles',)}),
    'GSW': dict(name='Sierra', kind='bear', fur1='#c08a35', fur2='#ecd8ad', fur=.020, claws='#3a2d22', iris='#3f6fa8'),
    'HOU': dict(name='Apollo', kind='ape', fur1='#4a2c1c', skin='#d8a27f', hand='#d8a27f', belly='#6a4430', fur=.018, **{'with': ('helmet',)}),
    'IND': dict(name='Turbo', kind='cat', fur1='#dba34a', fur2='#f6ecd6', spots=.055, tears=True, iris='#c77a10', fur=.009, fat=.94, **{'with': ('goggles',)}),
    'LAC': dict(name='Skipper', kind='bird', fur1='#c1272d', fur2='#f2efe6', face='#f2efe6', wing='#1b4f9c', wingtip='#f2c12e', beak='#26262a', lower='#26262a', bill=.09, hook=.085, wide=.085, tilt=4, lid=.22, iris='#e0c020', fan='#1b4f9c', hand='#33343a', belly='#c1272d', **{'with': ('captain',)}),
    'LAL': dict(name='Splash', kind='seal', fur1='#6a4a34', fur2='#c29a74', fur=.006, iris='#2a180c', fat=1.08, hand='#4a3323', **{'with': ('shades',)}),
    'MEM': dict(name='Beale', kind='bear', fur1='#5b3a24', fur2='#b38a5e', fur=.026, claws='#1d1713', fat=1.08, tilt=16, iris='#b5722a'),
    'MIA': dict(name='Ember', kind='dragon', fur1='#c4291c', fur2='#f6c35a', spike='#f59b1e', horns='#2a1a17', wings='#f59b1e', fur=.004, iris='#f0c020', hand='#8d1b14', claws='#2a1a17'),
    'MIL': dict(name='Timber', kind='deer', fur1='#9a6a3c', fur2='#f0e3c8', fur=.012, hand='#3a2719', belly='#f0e3c8'),
    'MIN': dict(name='Frost', kind='dog', fur1='#6f7a87', fur2='#eef1f3', muzzle=.17, fur=.026, tip='#3d4651', iris='#4fa3d1', brows='#eef1f3', claws='#23272c', tail=.12),
    'NOP': dict(name='Bayou', kind='bird', fur1='#e9e4d6', fur2='#f7f4ea', wing='#cfc6b0', wingtip='#4a4032', beak='#e9a23a', pouch='#d8762a', bill=.26, wide=.075, crest='back', plume='#d9b25a', hand='#e9a23a', fan='#cfc6b0', tilt=6, iris='#2f6db0'),
    'NYK': dict(name='Broadway', kind='bird', fur1='#7f8894', fur2='#a9b1ba', sheen='#3f7a63', wing='#6d7682', wingtip='#2b2f36', beak='#d9c9b4', bill=.105, hook=.03, wide=.048, tilt=8, lid=.30, iris='#e0561c', hand='#d86a5a', fan='#4a515b', **{'with': ('cap',)}),
    'OKC': dict(name='Rumbleweed', kind='bull', bison=True, fur1='#7a4c2b', fur2='#5d3c27', mop='#2e1c12', horn='#cfc4ae', iris='#c9862a', fur=.026, fat=1.12, hand='#2a1c14'),
    'ORL': dict(name='Presto', kind='rabbit', fur1='#eef0f4', fur2='#ffffff', fur=.018, **{'with': ('tophat',)}),
    'PHI': dict(name='Liberty', kind='bird', fur1='#4a3222', fur2='#f7f5ef', wing='#4a3222', wingtip='#2a1b12', beak='#f2b52a', hand='#f2b52a', fan='#f7f5ef', iris='#e5b820', belly='#4a3222', bald=True, **{'with': ('tricorn',)}),
    'PHX': dict(name='Scorch', kind='dragon', fur1='#d9772b', fur2='#f4dcae', spike='#5a2a7a', frill='#8b3fa0', fur=.004, muzzle=.13, iris='#7ec242', hand='#a9551b', claws='#3a1d12'),
    'POR': dict(name='Chips', kind='seal', buck=True, flat='#3a2a22', fur1='#7a4a28', fur2='#c89a6a', fur=.020, fat=1.10, hand='#3a2a22', **{'with': ('hardhat',)}),
    'SAC': dict(name='Regal', kind='cat', fur1='#d39a45', fur2='#f3e4c4', mane='#5e3315', mane2='#3e210e', fur=.014, fat=1.04, **{'with': ('crown',)}),
    'SAS': dict(name='Dusk', kind='dog', fur1='#a78a63', fur2='#eadcc0', muzzle=.18, snout=.068, fur=.020, tip='#2a221b', iris='#5f8f2f', tilt=6, lid=.44, **{'with': ('bandana',)}),
    'TOR': dict(name='Clawson', kind='dragon', fur1='#a8202c', fur2='#e9d9b8', spike='#2b2b30', fur=.004, muzzle=.21, iris='#e6b422', hand='#7d1620', claws='#f0e6cc'),
    'UTA': dict(name='Bebop', kind='cat', fur1='#d5d9de', fur2='#fbfbf8', spots=.085, marks='#3b3f49', thick=True, fur=.024, iris='#4aa0c8', **{'with': ('shades',)}),
    'WAS': dict(name='Hoot', kind='bird', fur1='#8a6a48', fur2='#efe2c6', face='#efe2c6', disc=True, rim='#3a291b', wing='#6d5236', wingtip='#33241a', beak='#d9a43a', bill=.045, hook=.05, wide=.040, tilt=8, lid=.22, iris='#f0b91e', crest='tufts', hand='#d9a43a', **{'with': ('wizard',)}),
    'LVG': dict(name='Flash', kind='bird', fur1='#ee5f8e', fur2='#fbb7cb', wing='#e0447a', wingtip='#1d1a20', beak='#f6e3d6', lower='#1d1a20', bill=.12, hook=.075, wide=.062, crest='up', plume='#ffd23f', hand='#f6a1bb', tilt=0, lid=.36, fan='#e0447a', iris='#ffd23f', fat=.9, **{'with': ('shades',)}),
    'SEA': dict(name='Sonny', kind='ape', fur1='#5b4130', skin='#a88a72', hand='#a88a72', belly='#6f523e', fur=.038, fat=1.12, tilt=2),
    'KCK': dict(name='Hickory', kind='boar', fur1='#6a4a3c', fur2='#b98a78', fur=.018, fat=1.12, hand='#33241f'),
    'SDG': dict(name='Drift', kind='seal', fur1='#8a5f3c', fur2='#ecd9b8', fur=.016, iris='#2a180c', **{'with': ('captain',)}),
    'VAN': dict(name='Breaker', kind='seal', orca=True, fur1='#15181d', fur2='#f2f4f5', belly='#f2f4f5', fur=.003, fat=1.08, iris='#2f6db0'),
    'MEX': dict(name='Balam', kind='cat', fur1='#e0922f', fur2='#f8ecd2', spots=.080, fur=.010, iris='#6f9a24', tilt=18, fat=1.03),
    'STL': dict(name='Archie', kind='bear', fur1='#2d2a2b', fur2='#b99b78', fur=.020, inner='#5a4a44', **{'with': ('bandana',)}),
    'LOU': dict(name='Derby', kind='horse', fur1='#6b3a20', fur2='#f3ece0', mane='#1e1512', snout='#2e1d16', fur=.007, hand='#2e1d16', **{'with': ('cap',)}),
    'PIT': dict(name='Ingot', kind='ape', fur1='#2c2e33', skin='#5a5450', hand='#4a4643', belly='#45484f', fur=.024, fat=1.14, tilt=18, **{'with': ('hardhat',)}),
    'NSH': dict(name='Twang', kind='dog', fur1='#c08a4a', fur2='#f3e7d0', ears='flop', ear='#6a4120', muzzle=.15, snout=.095, ruff=False, fur=.008, tilt=-4, lid=.38, iris='#4b2a10', tail=.045, **{'with': ('cowboy',)}),
    'MTL': dict(name='Laurent', kind='deer', top='palms', fur1='#5a3d2a', fur2='#9a7a5c', snout=.105, long=.17, beard='#3f2a1c', horn='#c9ab7c', fur=.020, hand='#2e2018', fat=1.08, **{'with': ('toque',)}),
}


# ---- from shapes to a file -------------------------------------------------------------------
def solid(m, bits=None):
    bits = bits or m.bits

    def f(p):
        d = bits[0].f(p)
        for b in bits[1:]:
            d = soft_min(d, b.f(p), b.k)
        for h, _, k in m.holes:
            d = soft_max(d, -h(p), k)
        for b in m.late:
            d = np.minimum(d, b.f(p))
        return d
    return f


SEGMENTS = [('Hips', 'Hips', 'Spine'), ('Spine', 'Spine', 'Chest'), ('Chest', 'Chest', 'Neck'), ('Neck', 'Neck', 'Head')]


def weights(p, own):
    """Two bones for every corner. Parts that ride on one bone say so in own."""
    n = len(NAMES)
    d = np.full((len(p), n), 9.0)
    def seg(a, b):
        ab = b - a
        t = np.clip((p - a) @ ab / max(ab @ ab, 1e-6), 0, 1)
        return np.linalg.norm(p - a - t[:, None] * ab, axis=1)
    ix = {k: i for i, k in enumerate(NAMES)}
    d[:, ix['Hips']] = seg(J['Hips'] + [0, -.10, 0], J['Hips'] + [0, .03, 0]) - .20
    d[:, ix['Spine']] = seg(J['Spine'] + [0, .03, .03], J['Chest'] + [0, -.03, .03]) - .20
    d[:, ix['Chest']] = seg(J['Chest'] + [0, .05, .03], np.array([0, 1.80, 0])) - .20
    d[:, ix['Head']] = seg(np.array([0, 2.13, .04]), np.array([0, 2.4, .04])) - .20
    for s in 'LR':
        side = np.where((p[:, 0] < 0) == (s == 'L'), 0, 9.0)
        d[:, ix['Arm' + s]] = seg(J['Arm' + s] + (J['Forearm' + s] - J['Arm' + s]) * .18, J['Forearm' + s]) - .09 + side
        d[:, ix['Forearm' + s]] = seg(J['Forearm' + s], J['Hand' + s]) - .075 + side
        d[:, ix['Hand' + s]] = seg(J['Hand' + s], J['Fingers' + s]) - .06 + side
        d[:, ix['Fingers' + s]] = seg(J['Fingers' + s] + (END['Fingers' + s] - J['Fingers' + s]) * .25, END['Fingers' + s]) - .05 + side
        d[:, ix['Thigh' + s]] = seg(J['Thigh' + s] + [0, -.10, 0], J['Shin' + s]) - .115 + side
        d[:, ix['Shin' + s]] = seg(J['Shin' + s], J['Foot' + s] + [0, .06, 0]) - .09 + side
        d[:, ix['Foot' + s]] = seg(J['Foot' + s] + [0, -.02, 0], J['Toe' + s]) - .075 + side
        d[:, ix['Toe' + s]] = seg(J['Toe' + s] + [0, 0, .03], END['Toe' + s] + [0, 0, .04]) - .075 + side
    w = np.exp(-np.maximum(d - d.min(1, keepdims=True), 0) / .028)
    for i, name in enumerate(own):
        if name:
            k = name[:-1] + ('L' if p[i, 0] < 0 else 'R') if name[-1] in 'LR' else name
            w[i] = 0
            w[i, ix[k]] = 1
    top = np.argsort(-w, 1)[:, :2]
    pair = np.take_along_axis(w, top, 1)
    return top, pair[:, 0] / pair.sum(1)


def spread(q, bones, w, angle=13):
    """A suit is wider than the man in it, so its arms hang a little further out than his."""
    share = np.zeros(len(w))
    for side in 'LR':
        arm = [NAMES.index(k + side) for k in ('Arm', 'Forearm', 'Hand', 'Fingers')]
        share += np.isin(bones[:, 0], arm) * w + np.isin(bones[:, 1], arm) * (1 - w)
    right = np.where(q['v'][:, 0] < 0, -1.0, 1.0)
    a = np.radians(angle) * share * right
    root = np.stack([J['ArmR'][0] * right, np.full(len(a), J['ArmR'][1])], 1)
    for k, o in (('v', root), ('n', 0)):
        x, y = (q[k][:, :2] - o).T
        q[k] = np.array(q[k], float)
        q[k][:, 0], q[k][:, 1] = x * np.cos(a) - y * np.sin(a), x * np.sin(a) + y * np.cos(a)
        q[k][:, :2] += o


def finish(m):
    """Every corner's colour, fur, material and bones, for body, uniform and eyes."""
    f = solid(m)
    v, t = mesh(f, [-.95, -.02, -1.25], [.95, 2.95, .72], STEP, KEEP)
    n = slope(f, v)
    away = np.stack([b.f(v) for b in m.bits], 1)
    own = away.argmin(1)
    colours = np.empty((len(m.bits), len(v), 3), F)
    for i, b in enumerate(m.bits):
        c = np.repeat(b.colour[None], len(v), 0)
        colours[i] = b.paint(v.astype(float), c) if b.paint else c
    # Colours run into each other over a few millimetres, except where a part is dyed or hard.
    share = np.exp(-(away - away.min(1, keepdims=True)) / .005) * np.array([b.what == FUR and b.colour[0] >= 0 for b in m.bits])
    hard = np.array([b.what != FUR or b.colour[0] < 0 for b in m.bits])[own]
    share[hard] = 0
    share[np.arange(len(v)), own] += 1e-6
    share /= share.sum(1, keepdims=True)
    col = np.einsum('vb,bvc->vc', share, colours)
    fur = (share * np.array([b.fur for b in m.bits])).sum(1)
    what = np.array([b.what for b in m.bits])[own]
    loose = np.array([b.loose for b in m.bits], float)[own]
    bones = [m.bits[i].bone for i in own]
    for h, c, k in m.holes:
        on = h(v) < k * .35 + .002
        # Only what faces into the hole is the hole; the lip round it stays fur.
        col[on], what[on], fur[on] = c, MOUTH, 0
        for i in np.flatnonzero(on):
            bones[i] = 'Head'
    if m.late:
        inner = np.stack([b.f(v) for b in m.late], 1)
        pick = inner.argmin(1)
        on = inner.min(1) < .0025
        for i in np.flatnonzero(on):
            b = m.late[pick[i]]
            col[i], what[i], fur[i], bones[i] = b.colour, b.what, 0, 'Head'
    # Ambient light: how open the space in front of each corner is.
    open_ = np.ones(len(v))
    for r in (.02, .05, .11):
        open_ -= np.clip((r - f((v + n * r).astype(F))) / r, 0, 1) * .30
    # A part's looseness starts at nothing where it is fixed.
    for i, b in enumerate(m.bits):
        if b.loose and b.bone:
            mine = own == i
            root = {'Hips': J['Hips'] + [0, -.08, -.18], 'Head': C, 'ArmR': J['ArmR'], 'ForearmR': J['ForearmR'], 'Chest': J['Chest']}[b.bone]
            q = v[mine].copy()
            if b.bone != 'Hips' and b.bone != 'Head':
                q[:, 0] = np.abs(q[:, 0])
            far = np.linalg.norm(q - root, axis=1)
            loose[mine] *= np.clip((far - (.22 if b.bone == 'Head' else .05)) / .45, 0, 1)
    # ---- the uniform: a tank top and shorts hung over the body
    out = [dict(v=v, n=n, t=t, col=col, fur=fur, what=what, loose=loose, open=open_, uv=np.zeros((len(v), 2)), bones=bones)]
    top = melt(m.core, .16)
    def folds(p, deep):
        # Hanging cloth falls in long soft folds that start at the shoulders and the waist and never run twice alike.
        a = np.arctan2(p[:, 0], p[:, 2] + .01)
        return deep * (np.sin(a * 9 + 2.2 * np.sin(p[:, 1] * 5 + 1) + 1.3) * .6 + np.sin(a * 17 + 3 * np.sin(p[:, 1] * 7)) * .4)

    # He is as wide as his belly down there: cloth hangs from the widest place and does not follow him in again.
    shirt = lambda p: top(p) - .030 - .014 * np.clip((1.45 - p[:, 1]) / .3, 0, 1) - folds(p, .011 * np.clip((1.55 - p[:, 1]) / .3, .12, 1))
    a, b = mesh(shirt, [-.5, 1.0, -.45], [.5, 2.1, .5], .012, 3400)

    def shirt_edge(p):
        x = np.abs(p[:, 0])
        neck = np.hypot(p[:, 0], (p[:, 1] - 2.02) * .82, (p[:, 2] - .05) * 0) - .185 + .05 * step(.0, -.1, p[:, 2])
        arm = .232 - x + np.where(p[:, 1] > 1.70, (p[:, 1] - 1.70) * -.12, 0) + np.clip((1.62 - p[:, 1]) / .10, 0, 1) * .4
        hem = p[:, 1] - 1.105
        return np.minimum(np.minimum(neck, arm), hem)
    a, b = trim(a, b, shirt_edge(a))
    out.append(cloth(a, b, shirt, shirt_edge, CLOTH, f))
    if m.d.get('shorts', True):
        def flare(p):
            # A seat, and two wide legs that keep apart.
            down = np.clip((1.10 - p[:, 1]) / .36, 0, 1)
            q = p.copy()
            q[:, 0] = np.abs(q[:, 0])
            seat = egg([0, 1.14, -.005], [.262 * m.fat, .15, .240 * m.fat])(p)
            hip = J['ThighR'] + [.010 + .022 * (m.fat - 1) * 4, 0, 0]
            leg = np.hypot((q[:, 0] - hip[0] - .012 * down) / 1.0, (q[:, 2] - hip[2] - .012) / 1.12) - .132 * m.fat - .026 * down
            leg = np.maximum(leg, p[:, 1] - 1.16) - folds(p, .010 * down)
            between = np.maximum(q[:, 0] - .012 * down, p[:, 1] - 1.0)
            return soft_max(soft_min(seat, leg, .05), -between, .012)
        a, b = mesh(flare, [-.5, .55, -.45], [.5, 1.35, .5], .012, 3400)
        edge = lambda p: np.minimum(p[:, 1] - .735, 1.16 - p[:, 1])
        a, b = trim(a, b, edge(a))
        out.append(cloth(a, b, flare, edge, SHORTS, f))
    covered = np.zeros(len(v), bool)
    for field, edge in ((shirt, shirt_edge),) + (((flare, edge),) if m.d.get('shorts', True) else ()):
        covered |= (edge(v) > .018) & (field(v) < (.012 if field is shirt else .035)) & np.isin(what, (FUR,))
    if m.d.get('shorts', True):     # the hips, where the shirt ends and the shorts begin
        covered |= (np.abs(v[:, 1] - 1.10) < .09) & (v[:, 2] > -.2) & np.isin(what, (FUR,))
    keep = ~covered[t].all(1)
    under = covered & np.isin(what, (FUR,))
    out[0]['fur'][under] = 0
    out[0]['v'] = v - n * (under * .012)[:, None]
    used, back = np.unique(t[keep], return_inverse=True)
    body = out[0]
    for k in ('v', 'n', 'col', 'fur', 'what', 'loose', 'open', 'uv'):
        body[k] = body[k][used]
    body['bones'] = [bones[i] for i in used]
    body['t'] = back.reshape(-1, 3)
    for e in m.eyes:
        for s in (1, -1):
            out.append(eyeball(e, s))
    return out


def cloth(v, t, field, edge, what, body):
    n = slope(field, v, .006)
    p = v.astype(float)
    inside = np.clip(edge(v), 0, .25)
    front = n[:, 2] > 0
    # The print's picture: the chest is its left half, the back its right half.
    uv = np.stack([np.where(front, .25 - p[:, 0] / 1.10, .75 + p[:, 0] / 1.10), (p[:, 1] - 1.12) / .80], 1) if what == CLOTH else np.stack([np.abs(p[:, 0]), p[:, 1]], 1)
    # Metres from the side seam in red, how far inside the hem in green.
    side = np.abs(p[:, 2] - .005)
    col = np.stack([np.clip(side, 0, .25) * 4, inside * 4, np.zeros(len(p))], 1)
    if what == CLOTH:
        # Corners whose triangle spans both halves would smear the print; it is empty there, so push it off the sheet.
        uv[np.abs(n[:, 2]) < .12] = [.5, .02]
    # Under the arms and between the legs, not the body it lies on: that is always close.
    open_ = np.ones(len(v))
    for r in (.05, .11, .2):
        open_ -= np.clip((r - body((v + n * r).astype(F))) / r, 0, 1) * .28
    return dict(v=v, n=n, t=t, col=col, fur=np.zeros(len(v)), what=np.full(len(v), what), loose=np.where(what == CLOTH, np.clip((1.45 - p[:, 1]) / .35, 0, 1) * .35, np.clip((1.12 - p[:, 1]) / .27, 0, 1) * .55), open=np.clip(open_, 0, 1), uv=uv, bones=[None] * len(v))


def eyeball(e, s):
    """White, iris and pupil as rings that end exactly where the colour does."""
    around = 26
    pupil, iris = e['pupil'] * 34, 34
    rings = [(0, 'p'), (pupil * .6, 'p'), (pupil, 'p'), (pupil, 'i'), ((pupil + iris) / 2, 'i'), (iris - 3, 'i'), (iris - 2.6, 'd'), (iris, 'd'), (iris, 'w'), (48, 'w'), (62, 'w'), (78, 'w'), (96, 'w')]
    way = np.array([np.sin(np.radians(e['out'])), np.sin(np.radians(e['look'])), 1.0])
    way /= np.linalg.norm(way)
    side = np.cross([0, 1, 0], way)
    side /= np.linalg.norm(side)
    up = np.cross(way, side)
    v, n, c, t = [], [], [], []
    shades = dict(p=np.array([.004] * 3), i=e['iris'], d=e['iris'] * .22, w=e['white'])
    for deg, k in rings:
        for j in range(around):
            a = 2 * np.pi * j / around
            d = way * np.cos(np.radians(deg)) + (side * np.cos(a) + up * np.sin(a)) * np.sin(np.radians(deg))
            q = d * [1, e['tall'], 1] * e['r']
            v.append(q + e['at'])
            n.append(d / [1, e['tall'], 1])
            c.append(shades[k] * (1.5 - .8 * (deg - pupil) / (iris - pupil) if k == 'i' else 1))
    for i in range(len(rings) - 1):
        if rings[i][0] == rings[i + 1][0]:
            continue
        for j in range(around):
            a, b = i * around + j, i * around + (j + 1) % around
            t += [(a, a + around, b), (b, a + around, b + around)]
    v, n, t = np.array(v), np.array(n), np.array(t)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    v[:, 0] *= s
    n[:, 0] *= s
    if np.einsum('ij,ij->i', np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), n[t[:, 0]]).mean() < 0:
        t = t[:, ::-1]
    m = len(v)
    # Shade from the lid above.
    shade = np.clip(1 - .55 * np.clip((v[:, 1] - e['at'][1]) / e['r'], 0, 1) ** 2, 0, 1)
    return dict(v=v + C, n=n, t=t, col=np.array(c), fur=np.zeros(m), what=np.full(m, EYE), loose=np.zeros(m), open=shade, uv=np.zeros((m, 2)), bones=['Head'] * m)


def faint(v, t, what):
    """Every material on its own, so that no shoe is drawn up a leg. The rest keeps more than the fur: the corners of cloth know how far the hem is, and shoes are small."""
    made_of = what[t[:, 2]]         # the graphics card takes a triangle's material from its last corner
    out = []
    for k in np.unique(made_of):
        part = t[made_of == k]
        if len(part) > 300:
            used, own = np.unique(part, return_inverse=True)
            part = used[fewer(v[used], own.reshape(-1, 3), .2 if k == FUR else .55)]
        right = what[part] == k     # so the last corner has to be one of this material
        turn = np.where(right[:, 2], 0, np.where(right[:, 0], 1, 2))
        part = np.where((turn == 0)[:, None], part, np.where((turn == 1)[:, None], part[:, [1, 2, 0]], part[:, [2, 0, 1]]))
        out.append(part[right.any(1)])
    return np.concatenate(out)


def write(club, d, parts, folder):
    q = {k: np.concatenate([p[k] for p in parts]) for k in ('v', 'n', 'col', 'fur', 'what', 'loose', 'open', 'uv')}
    first = np.cumsum([0] + [len(p['v']) for p in parts])
    t = np.concatenate([p['t'] + o for p, o in zip(parts, first)])
    own = sum((p['bones'] for p in parts), [])
    bones, w = weights(q['v'].astype(float), own)
    # A tank top hangs from the chest: only its straps give a little with the arms, or raised arms would pull it out into wings.
    arms = [NAMES.index(k + s) for k in ('Arm', 'Forearm') for s in 'LR']
    share = np.isin(bones[:, 0], arms) * w + np.isin(bones[:, 1], arms) * (1 - w)
    top = np.flatnonzero((q['what'] == CLOTH) & (share > 0))
    side = np.where(q['v'][top, 0] < 0, NAMES.index('ArmL'), NAMES.index('ArmR'))
    body = np.where(np.isin(bones[top, 0], arms), bones[top, 1], bones[top, 0])
    bones[top, 0] = np.where(np.isin(body, arms), NAMES.index('Chest'), body)
    bones[top, 1] = side
    w[top] = 1 - np.minimum(share[top], .35) * np.clip((q['v'][top, 1] - 1.62) / .12, 0, 1)
    spread(q, bones, w)
    dyed = q['col'][:, 0] < -.5
    club_ink = np.where(dyed, np.round(-q['col'][:, 0]), 0).astype(int)     # 1 and 2: the club's own colours
    col = np.clip(q['col'], 0, 1) ** (1 / 2.2)
    u8 = lambda x: np.round(np.clip(x, 0, 1) * 255).astype('u1')
    n = len(q['v'])
    assert n < 65536
    # Triangles in an order the graphics card's cache likes would help little here; kept as they come.
    name = d['name'].encode()
    out = [b'BMMASC2\0', struct.pack('<B', len(name)), name, struct.pack('<HI', n, t.size)]
    out += [np.round(q['v'] * 10000).astype('<i2').tobytes()]
    out += [np.round(np.clip(q['n'], -1, 1) * 127).astype('i1').tobytes(), u8(col).tobytes(), u8(q['fur'] / .06).tobytes(), (q['what'] + club_ink * 16).astype('u1').tobytes(),
            u8(q['loose']).tobytes(), u8(q['open']).tobytes(), bones.astype('u1').tobytes(), u8(w).tobytes(), np.round(np.clip(q['uv'], 0, 2) * 32000).astype('<u2').tobytes(), t.astype('<u2').tobytes()]
    # The same corners again with a quarter of the triangles, for the far side of the arena.
    few = faint(q['v'], t, q['what'])
    out += [struct.pack('<I', few.size), few.astype('<u2').tobytes()]
    data = b''.join(out)
    (Path(folder) / f'{club}.bytes').write_bytes(data)
    return f'{club} {d["name"]:12s}{n:6d} corners{len(t):6d} triangles{len(data) / 1000:7.0f} kB'


def one(club):
    return write(club, CAST[club], finish(Mascot(CAST[club])), sys.argv[2])


if __name__ == '__main__':
    Path(sys.argv[2]).mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(4) as pool:
        for line in pool.map(one, sys.argv[3:] or list(CAST)):
            print(line, flush=True)
