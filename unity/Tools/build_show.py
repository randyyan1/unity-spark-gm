"""Bakes the lettering, wood grain and noise the arena uses. Run: python3 build_show.py <Inter-ExtraBold.otf> <Resources folder>
Inter is under the SIL Open Font License."""
import struct, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
font_path, out = sys.argv[1], sys.argv[2]

# Letters: one 8-bit atlas with the metrics in front of it.
CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.'-&:!%+,/#"
W, H, PAD = 1024, 512, 6
font = ImageFont.truetype(font_path, 104)
cap = -font.getbbox('H', anchor='ls')[1]
atlas = Image.new('L', (W, H), 0)
draw = ImageDraw.Draw(atlas)
x = y = PAD
rows, line = [], 0
for c in CHARS:
    l, t, r, b = font.getbbox(c, anchor='ls')
    w, h = r - l, b - t
    if x + w + PAD > W:
        x, y, line = PAD, y + line + PAD * 2, 0
    draw.text((x - l, y - t), c, font=font, fill=255, anchor='ls')
    rows.append((ord(c), x, y, w, h, l / cap, -b / cap, font.getlength(c) / cap))
    x += w + PAD * 2
    line = max(line, h)
assert y + line < H, 'letters do not fit'
with open(f'{out}/letters.bytes', 'wb') as f:
    f.write(struct.pack('<HHHH', W, H, len(rows), cap))
    for r in rows:
        f.write(struct.pack('<HHHHHfff', *r))
    f.write(np.asarray(atlas)[::-1].tobytes())      # bottom row first, as textures expect

# Maple strips as laid in an arena: 57 mm wide, 0.3 to 1.6 m long, ends staggered. Grain runs along x. One tile is 3.65 m
# and repeats in both directions. Red: how light. Green: how rough. Blue: how red the strip is, with the fine grain on top.
N, STRIPS = 2048, 64
rng = np.random.default_rng(4)
def noise(shape, sx, sy):
    f = np.fft.fft2(rng.normal(size=shape))
    ky, kx = np.meshgrid(np.fft.fftfreq(shape[0]), np.fft.fftfreq(shape[1]), indexing='ij')
    n = np.real(np.fft.ifft2(f * np.exp(-2 * (np.pi ** 2) * ((kx * sx) ** 2 + (ky * sy) ** 2))))
    return (n - n.mean()) / n.std()
fine, broad, rings = noise((N, N), 70, .8), noise((N, N), 260, 5), noise((N, N), 190, 9)
tone, hue, gap, slide = np.zeros((N, N)), np.zeros((N, N)), np.zeros((N, N)), np.zeros((N, N))
h = N // STRIPS
for s in range(STRIPS):
    n = rng.integers(3, 6)
    cuts = np.sort((rng.uniform(0, N) + (np.arange(n) + rng.uniform(-.28, .28, n)) * N / n) % N).astype(int)
    which = np.searchsorted(cuts, np.arange(N), side='right') % n
    row = slice(s * h, (s + 1) * h)
    # Most strips are pale; a few are darker heartwood.
    tone[row] = (rng.normal(0, .7, n) - 1.6 * (rng.random(n) < .12))[which]
    hue[row], slide[row] = rng.normal(0, 1, n)[which], (rng.uniform(0, 30, n))[which]
    gap[s * h] = 1
    for c in cuts:
        gap[row, c] = .8
grain = np.sin((rings * 2.2 + slide) * 5) * .5 + .5             # the arches a saw leaves in flat-cut maple
v = .82 + tone * .042 + fine * .018 + broad * .012 - grain ** 4 * .035 - gap * .22
rough = .5 + noise((N, N), 24, 24) * .10 + tone * .03 + gap * .2
Image.fromarray(np.clip(np.stack([v, rough, .5 + hue * .09 + fine * .05], 2) * 255, 0, 255).astype('u1')).save(f'{out}/Textures/wood.png')
