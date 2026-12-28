"""A basketball shoe drawn from scratch: sole, padded collar, tongue, laces and a ribbed sock, with a picture for its panels.

Everything is worked out for the left foot in its own frame: u runs from heel to toe, x to the outside, h up from the
floor, all in decimetres. The picture's red is light and shade, green is how much of the accent colour, blue how white.
"""
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

AROUND = 60
SOLE_ROWS = 8
BODY_ROWS = 18
SHEET = 1024
LONG = 3.62
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def outline():
    """The sole seen from above, from the heel round the outside to the toe and back along the inside."""
    at = np.array([0, .03, .1, .22, .38, .55, .7, .82, .91, .97, 1])
    out = np.array([0, .24, .385, .43, .43, .5, .575, .56, .43, .24, 0])
    inn = np.array([0, .24, .375, .4, .34, .39, .5, .49, .37, .2, 0])
    t = (1 - np.cos(np.linspace(0, np.pi, 200))) / 2
    side = lambda w: np.stack([t * LONG, np.interp(t, at, gaussian_filter(w, 0))], 1)
    loop = np.concatenate([side(out), side(inn)[::-1][1:-1] * [1, -1]])
    for _ in range(12):
        loop = loop * .5 + (np.roll(loop, 1, 0) + np.roll(loop, -1, 0)) * .25
    step = np.linalg.norm(np.roll(loop, -1, 0) - loop, axis=1)
    run = np.concatenate([[0], np.cumsum(step)])
    want = np.linspace(0, run[-1], AROUND, endpoint=False)
    whole = np.concatenate([loop, loop[:1]])
    return np.stack([np.interp(want, run, whole[:, k]) for k in (0, 1)], 1)


def build(ankle):
    """`ankle` is (back, front, half width) of the leg where the collar sits. Returns points, triangles, uv and the picture."""
    foot = outline()
    phi = np.arange(AROUND) / AROUND * 2 * np.pi
    u = foot[:, 0]
    spring = .16 * np.clip((u / LONG - .72) / .28, 0, 1) ** 2  # the toe lifts off the floor
    top = .36 - .09 * smooth(.25, .7, u / LONG)
    mid = np.array([LONG * .5, 0])
    scaled = lambda k: mid + (foot - mid) * [1 + (k - 1) * .35, k]
    rows, mark = [], []

    def row(uv_, h, kind):
        rows.append(np.stack([uv_[:, 1], np.broadcast_to(h, AROUND) + 0., uv_[:, 0]], 1))
        mark.append(kind)

    row(scaled(.02) * [.04, 1] + [mid[0] * .96, 0], .02, 0)
    row(scaled(.55), .012 + spring * .8, 0)
    row(scaled(.93), 0 + spring, 0)
    row(scaled(.99), .035 + spring, 0)
    row(scaled(1.03), .1 + spring, 1)
    row(scaled(1.05), .1 + (top - .1) * .45 + spring, 1)
    row(scaled(1.03), top - .035 + spring, 1)
    row(scaled(.99), top + spring, 1)
    feather = np.stack([scaled(.955)[:, 1], top + spring - .012, scaled(.955)[:, 0]], 1)
    # The opening: highest at the tongue and behind the heel, lower under the ankle bones.
    back, front, half = ankle
    c, a = (back + front) / 2, (front - back) / 2
    rim = np.stack([np.sin(phi) * half, np.zeros(AROUND), c - np.cos(phi) * a], 1)
    fore, rear = np.exp(-((phi - np.pi) / .42) ** 2), np.maximum(np.exp(-(phi / .5) ** 2), np.exp(-((phi - 2 * np.pi) / .5) ** 2))
    rim[:, 1] = 1.18 + .36 * fore + .3 * rear
    front_ness = smooth(.35, .95, (1 - np.cos(phi)) / 2)
    out = np.stack([np.sin(phi), np.zeros(AROUND), -np.cos(phi)], 1)
    p0 = feather
    p1 = feather + np.stack([-.05 * np.sin(phi), .34 + .2 * front_ness, -.02 * front_ness * 0], 1)
    p2 = rim + out * [.07, 0, 1] * np.stack([np.ones(AROUND), np.zeros(AROUND), .06 + .74 * front_ness], 1) - np.stack([np.zeros(AROUND), .5 - .1 * front_ness, np.zeros(AROUND)], 1)
    for i in range(BODY_ROWS + 1):
        t = i / BODY_ROWS
        b = (1 - t) ** 3 * p0 + 3 * t * (1 - t) ** 2 * p1 + 3 * t * t * (1 - t) * p2 + t ** 3 * rim
        pad = np.exp(-((t - .9) / .09) ** 2) * .035 * (1 - .4 * fore)  # the collar is padded
        rows.append(b + out * np.reshape(pad, (-1, 1)))
        mark.append(2)
    for d, h in ((-.03, .03), (-.075, .015), (-.1, -.08), (-.1, -.35)):
        rows.append(rim + out * d + [0, h, 0])
        mark.append(3)
    grid = np.array(rows)
    n = len(grid)
    pos = list(grid.reshape(-1, 3))
    # Around is wrapped once more, so the picture does not run backwards over the seam at the heel.
    grid2 = np.concatenate([grid, grid[:, :1]], 1)
    wide = AROUND + 1
    pts = grid2.reshape(-1, 3)
    vs = np.linspace(0, .9, n)
    uv = np.stack([np.tile(np.arange(wide) / AROUND, n), np.repeat(vs, wide)], 1)
    q = []
    for r in range(n - 1):
        for k in range(AROUND):
            i = r * wide + k
            q += [(i, i + 1, i + wide), (i + 1, i + wide + 1, i + wide)]
    # Laces: flat bars across the tongue, over and under.
    surface = lambda f, t: np.array([map_coordinates(np.concatenate([grid2[SOLE_ROWS:SOLE_ROWS + BODY_ROWS + 1, :, k]], 0), [np.atleast_1d(t) * BODY_ROWS, np.atleast_1d(f) * AROUND], order=1) for k in range(3)]).T
    pts, uv = list(pts), list(uv)

    def cord(path, r, normal):
        first = len(pts)
        m = len(path)
        for i, p in enumerate(path):
            d = path[min(i + 1, m - 1)] - path[max(i - 1, 0)]
            d /= np.linalg.norm(d)
            side = np.cross(d, normal[i])
            side /= np.linalg.norm(side)
            for k in range(6):
                w = k / 6 * 2 * np.pi
                pts.append(p + side * np.cos(w) * r * 1.5 + normal[i] * np.sin(w) * r * .75)
                uv.append((.02 + .1 * k / 6, .93 + .06 * i / (m - 1)))
        for i in range(m - 1):
            for k in range(6):
                a_, b_ = first + i * 6 + k, first + i * 6 + (k + 1) % 6
                q.extend([(a_, b_, a_ + 6), (b_, b_ + 6, a_ + 6)])

    def up_at(f, t):
        e = .01
        a_ = surface(f + e, t) - surface(f - e, t)
        b_ = surface(f, t + e) - surface(f, t - e)
        n_ = np.cross(a_, b_)
        n_ /= np.linalg.norm(n_, axis=1, keepdims=True)
        return n_ * np.sign(n_[:, 1:2])

    eyes = np.linspace(.5, .93, 7)
    span = lambda t: .058 + .02 * (1 - t)
    for i, t in enumerate(eyes):
        s = np.linspace(-1, 1, 9)
        f, tt = .5 + s * span(t), np.full(9, t)
        nn = up_at(f, tt)
        cord(surface(f, tt) + nn * (.02 + .03 * (1 - s ** 2))[:, None], .032, nn)
        if i < len(eyes) - 1:
            for sgn in (1, -1):
                f, tt = .5 + sgn * s * span(t), t + (eyes[i + 1] - t) * (s + 1) / 2
                nn = up_at(f, tt)
                cord(surface(f, tt) + nn * (.012 + (.035 if sgn > 0 else .02) * (1 - s ** 2))[:, None], .028, nn)
    return np.array(pts), np.array(q), np.array(uv), [sheet(grid2, vs, b) for b in (None, *range(BRANDS))]


def solid(corners, x, y):
    """How far inside a shape with straight sides each spot is, less than nothing outside."""
    p, far, odd = np.array(corners, float), np.full(x.shape, 1e9), np.zeros(x.shape, bool)
    for a, b in zip(p, np.roll(p, -1, 0)):
        d = b - a
        t = np.clip(((x - a[0]) * d[0] + (y - a[1]) * d[1]) / (d @ d), 0, 1)
        far = np.minimum(far, np.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t))
        with np.errstate(divide='ignore', invalid='ignore'):
            odd ^= ((a[1] > y) != (b[1] > y)) & (x < d[0] * (y - a[1]) / d[1] + a[0])
    return np.where(odd, far, -far)


def mark(brand, x, y):
    """The brands' marks, about half a decimetre wide: ours alone. x runs to the toe, y up. See src/data/shoeData.js."""
    if brand == 0:  # a slanted bar and the wedge it pushes
        return np.maximum(solid([(-.27, -.2), (-.14, -.2), (-.04, .2), (-.17, .2)], x, y), solid([(-.05, -.2), (.29, .06), (.05, .2)], x, y))
    if brand == 1:  # a bolt
        return solid([(-.28, .02), (.06, .2), (-.01, .05), (.28, .03), (-.1, -.21), (-.02, -.04)], x, y)
    if brand == 2:  # a ring cut in two
        return np.minimum(.05 - np.abs(np.hypot(x, y) - .17), np.abs(x - y * .6) - .035)
    if brand == 3:  # a wave: two crescents
        crescent = lambda a: np.minimum(.17 - np.hypot(x - a, y + .02), np.hypot(x - a - .05, y + .1) - .15)
        return np.maximum(crescent(-.14), crescent(.14))
    if brand == 4:  # a kite, cut across
        return np.minimum(solid([(-.26, 0), (.06, .19), (.26, 0), (.06, -.19)], x, y), np.abs(x - .06) - .018)
    a, r = np.arctan2(y, x), np.hypot(x, y)  # a star with four points
    a = np.abs((a + np.pi / 4) % (np.pi / 2) - np.pi / 4)
    return .22 * .30 / (.30 * np.cos(a) + .75 * np.sin(a) + 1e-6) - r


BRANDS = 6


def sheet(grid, vs, brand=None):
    """Paints the panels, working from where each spot of the picture sits on the shoe. Each brand cuts and marks its own."""
    n = len(vs)
    y, x = np.mgrid[0:SHEET, 0:SHEET] / (SHEET - 1)
    r, k = np.interp(y.ravel(), vs, np.arange(n)), x.ravel() * AROUND
    at = [map_coordinates(grid[..., i], [r, k], order=1).reshape(SHEET, SHEET) for i in range(3)]
    side, h, u = at
    r = r.reshape(SHEET, SHEET)
    t = (r - SOLE_ROWS) / BODY_ROWS  # 0 at the sole, 1 at the opening
    f = x - .5
    rng = np.random.default_rng(5)
    grain = gaussian_filter(rng.normal(size=(SHEET, SHEET)), 1.2)
    grain /= grain.std()
    shade, accent, white = np.full((SHEET, SHEET), .92), np.zeros((SHEET, SHEET)), np.zeros((SHEET, SHEET))
    line = lambda d, w: np.exp(-(d / w) ** 2)
    upper = (t >= 0) & (t <= 1)
    # Knitted upper with rows of small holes.
    knit = np.sin(u * 62) * np.sin(h * 62 + side * 40)
    shade += np.where(upper, .05 * knit + .012 * grain, 0)

    def panel(inside, tint, light=0., width=.022):
        """A piece sewn on top: solid, with a raised edge and a row of stitches just inside it. `inside` is in decimetres."""
        nonlocal shade, accent
        on = smooth(-.006, .006, inside) * upper
        shade = shade * (1 - on) + on * (.95 + light + .01 * grain)
        shade = shade - upper * .42 * line(inside + .012, .013)
        shade = shade + on * .06 * line(inside - .02, .015)
        stitch = line(inside - .055, .009) * (np.sin((u + h * .7) * 95) > -.2)
        shade = shade - on * .2 * stitch
        accent = accent * (1 - on) + on * tint

    toe = u - (LONG * .845 - .2 * smooth(.1, .5, np.abs(side)))
    counter = np.minimum((.98 - .25 * h) - u, 1.12 - h - .22 * (u - .3))
    if brand in (None, 0):
        panel(np.minimum(toe, .62 - h), 0, -.03)
        panel(counter, 1)                                                                          # heel counter
    elif brand == 1:                                                                               # a guard all round, cut like flames
        panel(.47 + .09 * np.abs((u * 1.6) % 1 - .5) * 2 - h, 1)
        panel(np.minimum(.42 - u, 1.4 - h), 1)
    elif brand == 2:                                                                               # a clean upper: toe cap and heel tab
        panel(np.minimum(toe + .12, .75 - h), 1)
        panel(np.minimum(.34 - u + .1 * h, 1.45 - h), 1)
    elif brand == 3:                                                                               # the whole back half, swept forward
        panel(np.minimum(toe, .58 - h), 0, -.03)
        panel(np.minimum(1.12 + .55 * np.sin(h * 2.2) - u, 1.2 - h), 1)
    elif brand == 4:                                                                               # a saddle across the middle
        panel(np.minimum(toe, .62 - h), 0, -.03)
        panel(np.minimum(.46 - np.abs(u - 1.62 - .35 * (h - .7)), 1.02 - h), 1)
        panel(np.minimum(.4 - u, 1.4 - h), 0)
    else:                                                                                          # as shoes were cut long ago
        panel(np.minimum(toe + .3, .66 - h), 1)
        panel(counter, 1)
        panel(np.minimum(.52 - h, np.minimum(u - .7, 2.6 - u)), 0)
    lace = (.088 + .05 * (1 - t)) - np.abs(f)
    throat = np.minimum(lace * 4.2, (t - .4) * 1.9)
    panel(np.where(np.abs(f) < .3, np.minimum(throat + .17, 1.45 - h), -1), 0, -.05)                # eyestay
    # Tongue, seen between the eyestays.
    on = smooth(-.01, .01, throat) * upper
    shade = shade * (1 - on) + on * (.62 + .05 * knit)
    accent = np.maximum(accent * (1 - on), on * .55)
    # The mark on both sides. The plain pair has two slanted bars.
    if brand is not None:
        middle = {3: 1.15, 5: 1.45}.get(brand, 1.62)
        tint = 0 if brand in (3, 4) else 1
        panel(np.where(np.abs(f) > .12, mark(brand, (u - middle) / 1.15, (h - .72) / 1.15), -1), tint, .02)
    for shift_, wide in ((0, .085), (.27, .05)) if brand is None else ():
        d = wide - np.abs((u - 1.62 - shift_) - .62 * (h - .7)) / 1.18
        panel(np.where(np.abs(f) > .12, np.minimum(np.minimum(d, h - .47), .98 - h), -1), 1, .02)
    for e in np.linspace(.5, .93, 7):  # eyelets
        for s in (1, -1):
            d = np.hypot((f - s * (.058 + .02 * (1 - e) + .006)) * 7.2, (t - e) * 1.9)
            shade = np.where(upper, shade - .7 * smooth(.034, .022, d), shade)
    # Lining and collar.
    collar = smooth(.93, .97, t)
    shade = shade * (1 - collar) + collar * (.7 + .02 * grain)
    accent = accent * (1 - collar) + collar * .8
    # Sole: foam with fine grooves over a dark tread.
    sole = r < 7.5
    foam = np.where(sole, .97 - .22 * line(np.mod(h + .02 * np.sin(u * 9), .09) - .045, .007) * (r > 4) - .3 * line(r - 7.4, .35), 0)
    shade = np.where(sole, foam, shade)
    white = np.where(sole, 1., white)
    tread = r < 3.6
    shade = np.where(tread, .3 + .1 * (np.sin(u * 40 + np.abs(side) * 25) > 0), shade)
    accent = np.where(sole, 0, accent)
    band = sole & (np.abs(r - 4.1) < .32)
    accent, white = np.where(band, 1, accent), np.where(band, 0, white)
    # Shade where the upper meets the sole.
    shade = shade * (1 - .45 * line(np.minimum(t, 9), .035) * upper)
    # Laces and socks have a corner of their own.
    v = y
    small = v > .915
    shade = np.where(small, .93 + .07 * np.sin(y * SHEET * 1.1), shade)
    accent, white = np.where(small, 0, accent), np.where(small, 1, white)
    return Image.fromarray(np.round(np.clip(np.stack([shade, accent, white], -1), 0, 1) * 255).astype('u1'))


if __name__ == '__main__':
    # Paints only the pictures, for the menus and the match: python3 shoes.py ../../data/players/textures ../../unity/Assets/Match/Resources/Textures
    import hashlib
    import re
    import sys
    from pathlib import Path
    menus, match = map(Path, sys.argv[1:3])
    meta = (match / 'people_shoe.png.meta').read_text()
    for name, im in zip(('', *(f'_{b}' for b in range(BRANDS))), build((.3138, 1.7401, .5393))[3]):
        im.save(menus / f'shoes{name}.webp', quality=88, method=4)
        im.transpose(Image.FLIP_TOP_BOTTOM).save(match / f'people_shoe{name}.png', optimize=True)
        if name:
            (match / f'people_shoe{name}.png.meta').write_text(re.sub('guid: .*', 'guid: ' + hashlib.md5(f'people_shoe{name}'.encode()).hexdigest(), meta, count=1))
