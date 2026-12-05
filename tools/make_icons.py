"""Generate Block Bloom PNG icons (run: python tools/make_icons.py)."""
from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'icons')
COLORS = {
    'red': ('#FF2D55', '#FF8FA6', '#B0002C', '#5C0018'),
    'yellow': ('#FFC800', '#FFF07A', '#D18A00', '#5E3B00'),
    'green': ('#14D35E', '#8CFFB4', '#008F3A', '#00431B'),
    'cyan': ('#00B4FF', '#8CE4FF', '#0070C9', '#00335E'),
    'purple': ('#A63BFF', '#D9A6FF', '#6A12C9', '#31085E'),
}


def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def block(d, x, y, s, col):
    base, light, dark, edge = (hexrgb(c) for c in col)
    d.rounded_rectangle([x, y, x + s, y + s], radius=s * 0.16, fill=edge)
    o = s * 0.05; x += o; y += o; s -= 2 * o
    b = s * 0.15
    d.rounded_rectangle([x, y, x + s, y + s], radius=s * 0.12, fill=dark)
    d.polygon([(x, y), (x + s, y), (x + s - b, y + b), (x + b, y + b)], fill=light)
    d.polygon([(x, y), (x + b, y + b), (x + b, y + s - b), (x, y + s)], fill=light)
    d.polygon([(x + s, y), (x + s, y + s), (x + s - b, y + s - b), (x + s - b, y + b)], fill=base)
    d.rounded_rectangle([x + b, y + b, x + s - b, y + s - b], radius=s * 0.06, fill=base)
    # diagonal facet sheen (no capsule highlight)
    fx, fy, fw = x + b, y + b, s - 2 * b
    hi = tuple(min(255, int(c + (255 - c) * 0.3)) for c in base)
    d.polygon([(fx, fy), (fx + fw, fy), (fx, fy + fw)], fill=hi)
    d.rectangle([fx, fy, fx + fw, fy + fw * 0.06], fill=tuple(min(255, int(c + (255 - c) * 0.55)) for c in base))


def gradient_bg(size, top=(0x3D, 0x7B, 0xFF), bottom=(0x1B, 0x2F, 0xB0)):
    img = Image.new('RGB', (size, size))
    d = ImageDraw.Draw(img)
    for yy in range(size):
        t = yy / (size - 1)
        d.line([(0, yy), (size, yy)], fill=tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    return img


def make(size, maskable=False, rounded=True):
    S = size * 4  # supersample
    img = gradient_bg(S).convert('RGBA')
    d = ImageDraw.Draw(img)
    # 3x3 motif: an L, a square and a bar — content kept inside safe zone
    scale = 0.52 if maskable else 0.66
    cell = S * scale / 3
    ox = (S - cell * 3) / 2
    oy = (S - cell * 3) / 2
    layout = [
        (0, 0, 'red'), (1, 0, 'red'), (2, 0, 'yellow'),
        (0, 1, 'red'), (1, 1, 'cyan'), (2, 1, 'yellow'),
        (0, 2, 'green'), (1, 2, 'green'), (2, 2, 'purple'),
    ]
    gap = cell * 0.06
    for cx, cy, col in layout:
        block(d, ox + cx * cell + gap / 2, oy + cy * cell + gap / 2, cell - gap, COLORS[col])
    img = img.resize((size, size), Image.LANCZOS)
    if rounded and not maskable:
        mask = Image.new('L', (size * 4, size * 4), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size * 4, size * 4], radius=size * 4 * 0.22, fill=255)
        img.putalpha(mask.resize((size, size), Image.LANCZOS))
    return img


os.makedirs(OUT, exist_ok=True)
for s in (48, 72, 96, 144, 192, 256, 384, 512):
    make(s).save(os.path.join(OUT, f'icon-{s}.png'))
make(512, maskable=True).save(os.path.join(OUT, 'maskable-512.png'))
make(192, maskable=True).save(os.path.join(OUT, 'maskable-192.png'))
make(180, rounded=False).save(os.path.join(OUT, 'apple-touch-icon.png'))
make(32).save(os.path.join(OUT, 'favicon-32.png'))
print('icons written to', os.path.abspath(OUT))
