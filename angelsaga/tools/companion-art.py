"""Turns one AI painting of a companion into the game's two files.

    python3 tools/companion-art.py <painting.png|jpg> <class>

<class> is brawler, herbalist, scholar, bard, mystic, warden, knight or envoy. It writes
public/companions/<class>.webp (the portrait, 512 px tall) and <class>.png (the battle
sprite, 48 px tall plus a 1 px outline). The painting needs a plain, flat background
(grey works best): it is removed by filling in from the edges. Needs Pillow and NumPy.
"""

import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

HEIGHT = 48  # the battle sprite's height, outline not counted
INK = (0x1B, 0x14, 0x24, 255)  # the game's outline colour


def cut_out(path):
    im = Image.open(path).convert("RGB")
    a = np.asarray(im).astype(int)
    h, w, _ = a.shape
    edge = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
    ref = np.median(edge, 0)
    flat = (np.abs(a - ref).sum(2) < 60) & ((a.max(2) - a.min(2)) < 22)
    bg = np.zeros((h, w), bool)
    q = deque([(0, x) for x in range(w)] + [(h - 1, x) for x in range(w)])
    q.extend([(y, 0) for y in range(h)] + [(y, w - 1) for y in range(h)])
    while q:
        y, x = q.popleft()
        if bg[y, x] or not flat[y, x]:
            continue
        bg[y, x] = True
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx] and flat[ny, nx]:
                q.append((ny, nx))
    alpha = Image.fromarray(((~bg) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3))
    im.putalpha(alpha)
    return im.crop(alpha.getbbox())


def sprite(c):
    w = max(1, round(c.width * HEIGHT / c.height))
    rgb = ImageEnhance.Contrast(c).enhance(1.15).convert("RGB").resize((w, HEIGHT), Image.LANCZOS)
    rgb = rgb.filter(ImageFilter.UnsharpMask(1, 60, 2))
    solid = np.asarray(c.getchannel("A").resize((w, HEIGHT), Image.BOX)) > 70
    q = rgb.quantize(28, method=Image.Quantize.MEDIANCUT).convert("RGB")
    px = np.dstack([np.asarray(q), solid * 255]).astype(np.uint8)
    pad = np.zeros((HEIGHT + 2, w + 2, 4), np.uint8)
    pad[1:-1, 1:-1] = px
    filled = pad[..., 3] > 0
    ring = np.zeros_like(filled)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ring |= np.roll(np.roll(filled, dy, 0), dx, 1)
    pad[ring & ~filled] = INK
    return Image.fromarray(pad)


if __name__ == "__main__":
    src, cls = sys.argv[1], sys.argv[2].lower()
    out = Path(__file__).resolve().parent.parent / "public" / "companions"
    c = cut_out(src)
    c.resize((round(c.width * 512 / c.height), 512), Image.LANCZOS).save(out / f"{cls}.webp", quality=85, method=6)
    sprite(c).save(out / f"{cls}.png", optimize=True)
