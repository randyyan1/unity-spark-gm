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

# Maple strips: grain along x, 32 strips up the tile, ends staggered. It repeats in both directions.
N, STRIPS = 512, 16
rng = np.random.default_rng(4)
def noise(shape, sx, sy):
    f = np.fft.fft2(rng.normal(size=shape))
    ky, kx = np.meshgrid(np.fft.fftfreq(shape[0]), np.fft.fftfreq(shape[1]), indexing='ij')
    n = np.real(np.fft.ifft2(f * np.exp(-2 * (np.pi ** 2) * ((kx * sx) ** 2 + (ky * sy) ** 2))))
    return (n - n.mean()) / n.std()
fine, broad = noise((N, N), 26, .7), noise((N, N), 60, 3)
tone, gap = np.zeros((N, N)), np.zeros((N, N))
h = N // STRIPS
for s in range(STRIPS):
    cuts = np.sort((rng.uniform(0, N) + np.array([0, .31, .66]) * N) % N).astype(int)
    shade = rng.normal(0, 1, 3)
    which = np.searchsorted(cuts, np.arange(N), side='right') % 3
    tone[s * h:(s + 1) * h] = shade[which]
    gap[s * h] = 1
    for c in cuts:
        gap[s * h:(s + 1) * h, c] = .7
v = .80 + tone * .045 + fine * .022 + broad * .02 - gap * .13
rough = .5 + noise((N, N), 9, 9) * .12
Image.fromarray(np.clip(np.stack([v, rough, .5 + fine * .15], 2) * 255, 0, 255).astype('u1')).save(f'{out}/Textures/wood.png')
