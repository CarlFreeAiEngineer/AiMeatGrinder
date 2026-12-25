#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "opencv-python-headless"]
# ///
"""Turn the painted pictures in raw/ into the game's tiling materials in game/view/tex/.

Two pictures per material: <name>.c.webp is the colour, <name>.n.webp holds the slope across (red),
the slope down (green) and the height (blue). Usage: uv run make_textures.py [name ...]
The word `sheets` as the only name redoes just the small sheets.
"""
import sys
from pathlib import Path
import cv2, numpy as np

HERE = Path(__file__).parent
OUT = HERE.parents[1] / "game/view/tex"
SIZE = 1024
# name: (slope strength, fine/middle/broad share of the height, evening out of the light, brightness, saturation, turn dark=high?)
M = {
  "iron": (2.6, .35, .5, .5, .75, .85, 1.0), "rust": (2.4, .5, .5, .3, .5, .62, .9), "flesh": (3.4, .3, .6, .8, .5, .8, 1.0),
  "membrane": (2.6, .4, .7, .6, .5, .62, 1.05), "bone": (3.8, .3, .7, .8, .6, .72, .8), "tread": (3.0, .3, .9, .3, .9, .8, .8),
  "brick": (3.6, .5, .6, .7, .4, .75, .95), "tile": (2.4, .4, .8, .4, .7, .62, .9), "copper": (2.6, .5, .6, .3, .5, .62, .85),
  "machine": (4.0, .3, .7, .9, .5, 1.0, .9), "slab": (2.2, .7, .6, .3, .9, .62, .8), "mince": (4.0, .4, .8, .6, .5, .75, 1.0),
  "muscle": (2.6, .5, .8, .5, .7, .85, .95), "hide": (3.2, .5, .8, .4, .8, .85, .8), "chitin": (3.0, .3, .8, .5, .7, .85, .8),
}


def seam(a: np.ndarray, over: int) -> np.ndarray:
    """Join the right edge to the left one along the path where the two differ least."""
    h, w = a.shape[:2]
    left, right = a[:, :over], a[:, w - over:]
    cost = ((left - right) ** 2).sum(2)
    cost = cv2.GaussianBlur(cost, (0, 0), 2)
    total = cost.copy()
    for y in range(1, h):
        up = np.pad(total[y - 1], 1, constant_values=1e9)
        total[y] += np.minimum(np.minimum(up[:-2], up[1:-1]), up[2:])
    # The path should also end where it starts, so the picture still tiles the other way.
    x = int(np.argmin(total[-1])); path = np.zeros(h, int)
    for y in range(h - 1, -1, -1):
        path[y] = x
        if y:
            lo, hi = max(0, x - 1), min(over, x + 2)
            x = lo + int(np.argmin(total[y - 1, lo:hi]))
    mask = (np.arange(over)[None] > path[:, None]).astype(np.float32)  # 1: the left copy
    mask = cv2.GaussianBlur(mask, (0, 0), 5)[..., None]
    ramp = np.clip((np.arange(over) / over)[None, :, None] * 8, 0, 1) * np.clip((1 - np.arange(over) / over)[None, :, None] * 8, 0, 1)
    soft = (np.arange(over) / over)[None, :, None]
    mask = mask * ramp + soft * (1 - ramp)
    out = a[:, :w - over].copy()
    out[:, :over] = left * mask + right * (1 - mask)
    return out


def blur(a, s):
    p = int(s * 3) + 1
    p = min(p, a.shape[0] - 1)
    return cv2.GaussianBlur(cv2.copyMakeBorder(a, p, p, p, p, cv2.BORDER_WRAP), (0, 0), s)[p:-p, p:-p]


def make(name: str) -> None:
    strength, fine, mid, broad, even, bright, sat = M[name]
    a = cv2.imread(str(HERE / f"raw/{name}.png")).astype(np.float32) / 255
    if name in ("flesh", "muscle"):  # painted veins come out bright blue: make them the purple of real ones
        blue = np.clip((a[..., 0] - a[..., 2] * .8) * 5, 0, 1)[..., None]
        g = a.mean(2, keepdims=True)
        a = a * (1 - blue) + g * np.array([.72, .42, .95], np.float32) * blue
    a = seam(a, 300)
    a = seam(a.transpose(1, 0, 2), 300).transpose(1, 0, 2)
    a = cv2.resize(a, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    lum = a @ np.array([.114, .587, .299], np.float32)
    # Even out painted light and shade, and pull down painted highlights: the game adds its own.
    wide = blur(lum, 150)
    a *= ((wide.mean() / np.maximum(wide, .02)) ** even)[..., None]
    lum = a @ np.array([.114, .587, .299], np.float32)
    top = np.percentile(lum, 96)
    a *= np.where(lum > top, (top + (lum - top) * .35) / np.maximum(lum, 1e-3), 1)[..., None]
    lum = a @ np.array([.114, .587, .299], np.float32)
    l = np.log(lum + .05)
    bands = [l - blur(l, 2.5), blur(l, 2.5) - blur(l, 12), blur(l, 12) - blur(l, 60)]
    h = sum(b / (b.std() + 1e-4) * k for b, k in zip(bands, (fine * .5, mid, broad)))
    h = blur(h, .8)
    lo, hi = np.percentile(h, [.5, 99.5])
    h = np.clip((h - lo) / (hi - lo), 0, 1).astype(np.float32)
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength * 6
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength * 6
    ln = np.sqrt(dx * dx + dy * dy + 1)
    n = np.stack([h, -dy / ln * .5 + .5, -dx / ln * .5 + .5], 2)  # blue, green, red
    # Hollows are dirtier.
    a *= (.62 + .5 * h)[..., None]
    grey = a.mean(2, keepdims=True)
    a = np.clip((grey + (a - grey) * sat) * bright, 0, 1)
    OUT.mkdir(exist_ok=True)
    cv2.imwrite(str(OUT / f"{name}.c.webp"), (a * 255 + .5).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 82])
    cv2.imwrite(str(OUT / f"{name}.n.webp"), (n * 255 + .5).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 86])
    print(name, (OUT / f"{name}.c.webp").stat().st_size // 1024, (OUT / f"{name}.n.webp").stat().st_size // 1024, "KB", flush=True)


# In the order of LAYERS in game/view/mesh.js
ORDER = ["iron", "rust", "flesh", "membrane", "bone", "tread", "brick", "tile", "copper", "machine", "slab", "mince", "muscle", "hide", "chitin"]


def sheets():
    """All materials small on one sheet, five across: soon there on a slow line. 256 for the first picture, 512 for phones."""
    for size, qc, qn in ((256, 72, 76), (512, 74, 76)):
        for kind, q in (("c", qc), ("n", qn)):
            sheet = np.zeros((size * 3, size * 5, 3), np.uint8)
            for k, name in enumerate(ORDER):
                y, x = k // 5 * size, k % 5 * size
                sheet[y:y + size, x:x + size] = cv2.resize(cv2.imread(str(OUT / f"{name}.{kind}.webp")), (size, size), interpolation=cv2.INTER_AREA)
            f = OUT / f"all{size}.{kind}.webp"
            cv2.imwrite(str(f), sheet, [cv2.IMWRITE_WEBP_QUALITY, q]), print(f.name, f.stat().st_size // 1024, "KB")


for name in [a for a in sys.argv[1:] if a != "sheets"] or ([] if sys.argv[1:] else M):
    make(name)
sheets()
