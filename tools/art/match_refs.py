"""Range les images d'un lot dont les demandes ont le même texte et ne diffèrent que par l'image jointe (les ruines).

Usage : match_refs.py <dossier brut> <lignes.jsonl> <préfixe des références> <préfixe des sorties>
L'image jointe renvoyée avec chaque réponse est comparée, en vignette, à toutes les références du dossier :
la plus ressemblante donne son nom. Écrit les fichiers et affiche leurs chemins, un par ligne.
"""
import base64
import glob
import io
import json
import os
import sys

import numpy as np
from PIL import Image

root, lines, ref_prefix, out_prefix = sys.argv[1:5]
N = 48


def thumb(im):
    if im.mode == "RGBA":
        bg = Image.new("RGB", im.size, (0, 255, 0))
        bg.paste(im, (0, 0), im)
        im = bg
    return np.asarray(im.convert("RGB").resize((N, N), Image.BOX)).astype(np.float32)


refs = {os.path.basename(f)[len(ref_prefix) : -4]: thumb(Image.open(f)) for f in sorted(glob.glob(f"{root}/assets/{ref_prefix}*.png"))}
for line in open(lines, encoding="utf-8"):
    d = json.loads(line)
    parts = d["request"]["contents"][0]["parts"]
    joined = next(p["inlineData"]["data"] for p in parts if "inlineData" in p)
    out = next((p["inlineData"]["data"] for p in d["response"]["candidates"][0]["content"]["parts"] if "inlineData" in p), None)
    if out is None:
        continue
    t = thumb(Image.open(io.BytesIO(base64.b64decode(joined))))
    score = {k: float(((v - t) ** 2).mean()) for k, v in refs.items()}
    best, second = sorted(score, key=score.get)[:2]
    if score[best] > 0.35 * score[second]:
        print(f"doute : {best} ({score[best]:.0f}) ou {second} ({score[second]:.0f})", file=sys.stderr)
        continue
    path = f"{root}/assets/{out_prefix}{best}.png"
    if not os.path.exists(path):
        with open(path, "wb") as f:
            f.write(base64.b64decode(out))
        print(path)
