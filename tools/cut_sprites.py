"""Cut the generated theme sheets in art/raw into 128x128 block sprites.

Output: assets/themes/<theme>/1.png .. 7.png, in game color order
(1 red, 2 orange, 3 yellow, 4 green, 5 sky, 6 blue, 7 purple).
Each sheet has 8 items in a 4x2 grid; the 8th (pink) is a spare.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'art' / 'raw'
OUT = ROOT / 'assets' / 'themes'
SIZE = 128
SS = 4  # supersampling for smooth mask edges


def round_mask(size, radius):
    big = Image.new('L', (size * SS, size * SS), 0)
    ImageDraw.Draw(big).rounded_rectangle((0, 0, size * SS - 1, size * SS - 1), radius * SS, fill=255)
    return big.resize((size, size), Image.LANCZOS)


def tile(img, box, radius=0.2):
    """Crop box, scale to SIZE, clip to a rounded square."""
    t = img.crop(box).resize((SIZE, SIZE), Image.LANCZOS).convert('RGBA')
    t.putalpha(round_mask(SIZE, int(SIZE * radius)))
    return t


def keyed(img, box, bg, tol=48):
    """Crop box, remove the flat background reachable from the border, fit into SIZE."""
    t = img.crop(box).convert('RGB')
    a = np.asarray(t).astype(float)
    d = np.sqrt(((a - np.array(bg, float)) ** 2).sum(2))
    # flood from the border through background-like pixels only, so light
    # details inside the art (white sprinkles, highlights) are kept
    m = Image.fromarray(np.where(d < tol, 255, 0).astype(np.uint8)).copy()
    for xy in ((0, 0), (m.width - 1, 0), (0, m.height - 1), (m.width - 1, m.height - 1)):
        if m.getpixel(xy) == 255:
            ImageDraw.floodfill(m, xy, 128)
    bgmask = np.asarray(m) == 128
    alpha = Image.fromarray(np.where(bgmask, 0, 255).astype(np.uint8))
    alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.7))  # eat the fringe, anti-alias
    out = t.convert('RGBA'); out.putalpha(alpha)
    bb = out.getbbox()
    out = out.crop(bb)
    w, h = out.size
    s = max(w, h)
    sq = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    sq.paste(out, ((s - w) // 2, (s - h) // 2))
    pad = int(SIZE * 0.02)
    return sq.resize((SIZE - 2 * pad, SIZE - 2 * pad), Image.LANCZOS).crop((-pad, -pad, SIZE - pad, SIZE - pad))


def save(theme, sprites):
    d = OUT / theme
    d.mkdir(parents=True, exist_ok=True)
    for i, s in enumerate(sprites[:7], 1):
        s.save(d / f'{i}.png', optimize=True)
    print(theme, 'ok', len(sprites[:7]))


def fruit():
    im = Image.open(RAW / 'fruit.png').convert('RGB')
    cx, cy, half = [75, 224, 371, 520], [80, 248], 70
    save('fruit', [tile(im, (x - half, y - half, x + half, y + half), 0.21) for y in cy for x in cx])


def jelly():
    # preview was stretched 1.5x wide; squeezing each cell back to square undoes it
    im = Image.open(RAW / 'jelly.png').convert('RGB')
    cw, ch = im.width / 4, im.height / 2
    boxes = [(int(c * cw) + 7, int(r * ch) + 4, int((c + 1) * cw) - 7, int((r + 1) * ch) - 4) for r in range(2) for c in range(4)]
    save('jelly', [tile(im, b, 0.24) for b in boxes])


def chocolate():
    im = Image.open(RAW / 'chocolate.png').convert('RGB')
    cx, cy, half = [76, 222, 371, 517], [84, 249], 72
    bg = im.getpixel((2, 2))
    save('chocolate', [keyed(im, (x - half, y - half, x + half, y + half), bg) for y in cy for x in cx])


if __name__ == '__main__':
    fruit(); jelly(); chocolate()
