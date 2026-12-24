"""Retire un fond vert uni (images générées par lots, sans transparence). Usage : key.py [--tout] <image.png ou .webp> [...]
--tout retire aussi les grands trous : à réserver aux images où rien n'est vert vif.

Le fond est l'ensemble des zones vertes reliées au bord, plus les petits trous fermés (entre deux jambes, dans une
roue) du même vert d'incrustation. Les écailles, la mousse et l'acide, d'un vert plus terne ou plus jaune, sont
épargnés. La commande peut être relancée sans risque : une image déjà détourée ne perd que d'éventuels trous oubliés.
"""
import os
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image
from scipy import ndimage


WIDE = "--tout" in sys.argv


def key(path: str) -> int:
    if not os.path.exists(path):
        return 0
    im = Image.open(path)
    old = np.asarray(im)[..., 3] if im.mode == "RGBA" else None
    a = np.asarray(im.convert("RGB")).astype(np.int16)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    other = np.maximum(r, b)
    green = g - other
    seen = green > 70 if old is None else (green > (30 if WIDE else 70)) & (old > 60)
    lab, n = ndimage.label(seen)
    bg = np.zeros(lab.shape, bool)
    if old is None:
        edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
        bg = np.isin(lab, edge[edge > 0])
    if n:
        idx = np.arange(1, n + 1)
        mean = [ndimage.mean(c, lab, idx) for c in (green, r, b)]
        size = ndimage.sum_labels(np.ones_like(lab), lab, idx)
        small = a.shape[0] * a.shape[1] * (1 if WIDE else 0.0016)
        spill = mean[0] > 60 if WIDE else (mean[0] > 105) & (mean[1] < 82) & (mean[2] < 115)
        # Exactement la couleur du fond : un trou, même grand (gréement d'un navire, anneau, drapeau troué).
        exact = (mean[0] > 165) & (mean[1] < 48) & (mean[2] < 60)
        bg |= np.isin(lab, idx[(spill & (size > 5) & (size < small)) | (exact & (size > 5))])
    if old is not None and not bg.any():
        return 0
    alpha = 1 - ndimage.gaussian_filter(ndimage.binary_dilation(bg, iterations=1).astype(np.float32), 0.7)
    # Le reflet vert sur les bords est ramené au niveau des autres couleurs.
    near = ndimage.binary_dilation(bg, iterations=4)
    out = a.copy()
    out[..., 1] = np.where(near & (g > other), other, g)
    al = (alpha.clip(0, 1) * 255).astype(np.uint8)
    rgba = np.dstack([out.clip(0, 255).astype(np.uint8), al if old is None else np.minimum(al, old)])
    # Une image déjà empaquetée garde les réglages de pack.py.
    keep = {"quality": 90, "method": 5, "alpha_quality": 92} if path.endswith(".webp") else {"compress_level": 1}
    Image.fromarray(rgba, "RGBA").save(path, **keep)
    return 1


if __name__ == "__main__":
    with Pool(2) as pool:
        print(sum(pool.imap_unordered(key, [f for f in sys.argv[1:] if f != "--tout"])), "images détourées")
