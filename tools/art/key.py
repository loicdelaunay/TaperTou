"""Retire un fond vert uni (images générées par lots, sans transparence). Usage : key.py <image.png> [...]

Le fond est trouvé par propagation depuis les bords, puis les trous fermés (entre deux jambes, dans une
roue) sont retirés seulement s'ils sont d'un vert vraiment pur : les écailles vertes sont épargnées.
"""
import sys
from collections import deque

import numpy as np
from PIL import Image, ImageFilter


def key(path: str) -> None:
    im = Image.open(path).convert("RGB")
    a = np.asarray(im).astype(np.int16)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    greenness = g - np.maximum(r, b)
    loose = greenness > 70
    h, w = loose.shape
    seen = np.zeros((h, w), bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if loose[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if loose[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= ny < h and 0 <= nx < w and loose[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                q.append((ny, nx))
    pure = (greenness > 150) & (g > 200) & (r < 90) & (b < 90)
    mask = seen | pure
    alpha = Image.fromarray(np.where(mask, 0, 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    out = a.copy()
    # Le reflet vert sur les bords est ramené au niveau des autres couleurs.
    near = np.asarray(Image.fromarray(np.where(mask, 255, 0).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
    spill = near & (g > np.maximum(r, b))
    out[..., 1] = np.where(spill, np.maximum(r, b), g)
    rgba = np.dstack([np.clip(out, 0, 255).astype(np.uint8), np.asarray(alpha)])
    Image.fromarray(rgba, "RGBA").save(path)


for f in sys.argv[1:]:
    key(f)
