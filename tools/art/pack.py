"""Transforme les images brutes en ressources du jeu (public/assets).

Usage :
  python3 tools/art/pack.py units  <brut/units>  <defs.json>   planches de poses -> un atlas par unité + units.json
  python3 tools/art/pack.py assets <brut/assets>                bases, tourelles, décors, icônes, effets + art.json
Une image déjà empaquetée n'est refaite que si le brut est plus récent. Dépend de numpy, scipy et Pillow.

Couleur d'équipe : le modèle peint le tissu en magenta. Ici ce magenta devient gris dans l'image de base, et une
seconde couche « tissu » (gris + transparence, demi-résolution) est ajoutée au même atlas. Le jeu superpose les deux
et teinte la seconde : aucune texture par joueur.
"""
import json
import os
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "assets")
HUMAN = 120.0  # hauteur monde d'un humain standard


# ───────── Outils ─────────
def load(path):
    a = np.asarray(Image.open(path).convert("RGBA")).copy()
    a[a[..., 3] < 16] = 0
    return a


def cloth_mask(a):
    """Zones peintes en magenta, bords adoucis. Les rouges, violets et tons chair sont exclus."""
    rgb = a[..., :3].astype(np.float32) / 255
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = np.maximum(mx - mn, 1e-6)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    hue = np.where(mx == r, (g - b) / d % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    hit = (hue > 284) & (hue < 343) & (d / np.maximum(mx, 1e-6) > 0.38) & (mx > 0.16) & (a[..., 3] > 40)
    hit = ndimage.binary_closing(hit, iterations=1)
    lab, n = ndimage.label(hit)
    if n:
        size = ndimage.sum_labels(hit, lab, np.arange(1, n + 1))
        hit &= ~np.isin(lab, np.nonzero(size < 40)[0] + 1)
    return np.clip(ndimage.gaussian_filter(hit.astype(np.float32), 0.7), 0, 1)


def split_cloth(a):
    """Renvoie (base RGBA avec tissu en gris, tissu RGBA gris)."""
    m = cloth_mask(a)
    v = a[..., :3].max(-1).astype(np.float32)
    base = a.astype(np.float32).copy()
    for c in range(3):
        base[..., c] = base[..., c] * (1 - m) + v * 0.82 * m
    cloth = np.dstack([v, v, v, m * a[..., 3]])
    return base.round().clip(0, 255).astype(np.uint8), cloth.round().clip(0, 255).astype(np.uint8), float(m.sum())


def resize(a, k):
    """Redimensionne en alpha prémultiplié : pas de liseré sombre."""
    h, w = a.shape[:2]
    size = (max(1, round(w * k)), max(1, round(h * k)))
    f = a.astype(np.float32) / 255
    f[..., :3] *= f[..., 3:]
    ch = [np.asarray(Image.fromarray(f[..., c], "F").resize(size, Image.LANCZOS)) for c in range(4)]
    al = np.clip(ch[3], 0, 1)
    out = np.dstack([np.clip(c / np.maximum(al, 1e-4), 0, 1) for c in ch[:3]] + [al])
    out[al < 0.02] = 0
    return (out * 255).round().astype(np.uint8)


def bbox(mask):
    ys, xs = np.nonzero(mask)
    return None if len(xs) == 0 else (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)


def shelf(sizes, width):
    """Rangement simple par étagères. sizes = [(w, h)], renvoie positions et hauteur totale."""
    order = sorted(range(len(sizes)), key=lambda i: -sizes[i][1])
    pos = [None] * len(sizes)
    x = y = row = 0
    for i in order:
        w, h = sizes[i]
        if x + w + 2 > width and x > 0:
            x, y, row = 0, y + row + 2, 0
        pos[i] = (x, y)
        x += w + 2
        row = max(row, h)
    return pos, y + row


def save(img, path, quality=88):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(img).save(path, "WEBP", quality=quality, method=5, alpha_quality=92)


def grid_cells(a, cols, rows):
    """Découpe une planche en cellules sans couper ce qui déborde un peu : chaque tache va à la cellule de son centre."""
    H, W = a.shape[:2]
    cw, ch = W / cols, H / rows
    # Seuil haut : le modèle laisse parfois un quadrillage presque invisible qui relierait toutes les cases.
    lab, n = ndimage.label(a[..., 3] > 56, structure=np.ones((3, 3)))
    if n == 0:
        return [np.zeros((H, W), bool)] * (cols * rows)
    idx = np.arange(1, n + 1)
    area = ndimage.sum_labels(np.ones_like(lab), lab, idx)
    cen = ndimage.center_of_mass(np.ones_like(lab), lab, idx)
    boxes = ndimage.find_objects(lab)
    owner = np.full(n + 1, -1)
    cell_of = lambda x, y: min(rows - 1, max(0, int(y / ch))) * cols + min(cols - 1, max(0, int(x / cw)))
    masks = [np.zeros((H, W), bool) for _ in range(cols * rows)]
    for i in range(n):
        if area[i] < 50:
            continue
        ys, xs = boxes[i]
        if xs.stop - xs.start > cw * 1.35 and area[i] > cw * ch * 0.12:
            # Deux dessins se touchent : on coupe à la colonne la plus vide près de chaque frontière.
            blob = lab[ys, xs] == i + 1
            counts = blob.sum(0)
            cuts = [xs.start]
            for c in range(1, cols):
                f = c * cw
                lo, hi = int(max(xs.start, f - cw * 0.2)), int(min(xs.stop, f + cw * 0.2))
                if xs.start + cw * 0.2 < f < xs.stop - cw * 0.2 and hi > lo:
                    cuts.append(lo + int(np.argmin(counts[lo - xs.start : hi - xs.start])))
            cuts.append(xs.stop)
            for p, q in zip(cuts, cuts[1:]):
                part = np.zeros((H, W), bool)
                part[ys, p:q] = blob[:, p - xs.start : q - xs.start]
                masks[cell_of((p + q) / 2, cen[i][0])] |= part
            continue
        owner[i + 1] = cell_of(cen[i][1], cen[i][0])
    own = owner[lab]
    soft = a[..., 3] > 0
    for k in range(cols * rows):
        masks[k] |= own == k
        # Les bords doux (fumée, lueurs) sont rendus à leur dessin.
        masks[k] = ndimage.binary_dilation(masks[k], iterations=6, mask=soft | masks[k])
    return masks


# ───────── Personnages ─────────
def pack_unit(job):
    path, d, out = job
    uid = d["id"]
    a = load(path)
    H, W = a.shape[:2]
    masks = grid_cells(a, 5, 2)
    boxes = [bbox(m) for m in masks]
    if any(b is None for b in boxes):
        return uid, None, f"{uid}: {sum(b is None for b in boxes)} pose(s) vide(s)"
    ground = [float(np.median([boxes[i][3] for i in rng])) for rng in (range(0, 5), range(5, 9))]
    # Hauteur du corps sur la pose de repos, sans compter lance levée, plume ou drapeau.
    x0, y0, x1, y1 = boxes[0]
    rows = masks[0][y0:y1, x0:x1].sum(1)
    solid = np.nonzero(rows > rows.max() * 0.24)[0]
    top = y0 + int(solid[0])
    body = max(40.0, ground[0] - top)
    s = HUMAN * d["scale"] / body  # px monde par px source
    k = min(2.0, 1.0 / s)  # px d'atlas par px monde
    base, cloth, cloth_px = split_cloth(a)
    frames, imgs, cloths = [], [], []
    for i, m in enumerate(masks):
        bx0, by0, bx1, by1 = boxes[i]
        g = ground[0 if i < 5 else 1] if i != 9 else float(by1)
        # Ancre horizontale : le bassin, estimé par le centre des masses de la moitié basse.
        low = m.copy()
        low[: int(g - body * 0.55)] = False
        xs = np.nonzero(low if i != 9 and low.any() else m)[1]
        ax = float(np.median(xs)) if i != 9 else (bx0 + bx1) / 2
        cut = lambda src: np.where(m[by0:by1, bx0:bx1, None], src[by0:by1, bx0:bx1], 0).astype(np.uint8)
        im = resize(cut(base), s * k)
        cl = cut(cloth)
        has = cl[..., 3].max() > 60
        imgs.append(im)
        cloths.append(resize(cl, s * k / 2) if has else None)
        frames.append({"ax": round((ax - bx0) * s * k, 1), "ay": round((g - by0) * s * k, 1)})
    items = [(im.shape[1], im.shape[0]) for im in imgs] + [(c.shape[1], c.shape[0]) for c in cloths if c is not None]
    width = 1024 if sum(w * h for w, h in items) < 900_000 else 2048
    width = max(width, max(w for w, _ in items) + 2)
    pos, height = shelf(items, width)
    atlas = np.zeros((height, width, 4), np.uint8)
    j = len(imgs)
    for i, im in enumerate(imgs):
        x, y = pos[i]
        atlas[y : y + im.shape[0], x : x + im.shape[1]] = im
        f = frames[i]
        f.update(x=x, y=y, w=im.shape[1], h=im.shape[0])
        if cloths[i] is not None:
            cx, cy = pos[j]
            c = cloths[i]
            atlas[cy : cy + c.shape[0], cx : cx + c.shape[1]] = c
            f["c"] = [cx, cy, c.shape[1], c.shape[0]]
            j += 1
    used = bbox(atlas[..., 3] > 0)
    atlas = atlas[: used[3], : used[2]]
    save(atlas, f"{out}/units/{uid}.webp")
    # Bouche de l'arme : point le plus avancé de la pose de tir, dans les trois quarts hauts du corps.
    fire = imgs[6]
    f6 = frames[6]
    al = fire[: max(8, int(f6["ay"] * 0.8)), :, 3] > 100
    cols = np.nonzero(al.any(0))[0]
    mx = int(cols[-1])
    my = float(np.nonzero(al[:, max(0, mx - max(3, mx // 40)) : mx + 1])[0].mean())
    # Portrait : carré autour de la tête.
    side = body * 0.62
    head = masks[0].copy()
    head[int(top + body * 0.34) :] = False
    hx = float(np.median(np.nonzero(head)[1])) if head.any() else (x0 + x1) / 2
    px = (hx - side / 2 - x0) * s * k
    py = (top - side * 0.12 - y0) * s * k
    entry = {
        "file": f"units/{uid}.webp", "k": round(k, 3), "h": round(HUMAN * d["scale"], 1),
        "frames": [[f["x"], f["y"], f["w"], f["h"], f["ax"], f["ay"], *f.get("c", [])] for f in frames],
        "muzzle": [round((mx - f6["ax"]) / k, 1), round((f6["ay"] - my) / k, 1)],
        "face": [round(px, 1), round(py, 1), round(side * s * k, 1)],
    }
    warn = f"{uid}: peu de couleur d'équipe" if cloth_px / 10 < body * body * 0.004 else ""
    return uid, entry, warn


# ───────── Autres images ─────────
def piece(a, world_h=None, world_w=None, kmax=2.0, cloth=True):
    """Rogne une image isolée et la met à l'échelle. Renvoie (atlas, infos)."""
    b = bbox(a[..., 3] > 16)
    a = a[b[1] : b[3], b[0] : b[2]]
    h, w = a.shape[:2]
    s = world_h / h if world_h else world_w / w
    k = min(kmax, 1.0 / s)
    if not cloth:
        im = resize(a, s * k)
        return im, {"k": round(k, 3), "frames": [[0, 0, im.shape[1], im.shape[0], round(im.shape[1] / 2, 1), im.shape[0]]]}
    base, cl, px = split_cloth(a)
    im = resize(base, s * k)
    fr = [0, 0, im.shape[1], im.shape[0], round(im.shape[1] / 2, 1), im.shape[0]]
    if px < 60:
        return im, {"k": round(k, 3), "frames": [fr]}
    c = resize(cl, s * k / 2)
    atlas = np.zeros((im.shape[0] + 2 + c.shape[0], max(im.shape[1], c.shape[1]), 4), np.uint8)
    atlas[: im.shape[0], : im.shape[1]] = im
    atlas[im.shape[0] + 2 :, : c.shape[1]] = c
    return atlas, {"k": round(k, 3), "frames": [fr + [0, im.shape[0] + 2, c.shape[1], c.shape[0]]]}


def sheet(a, cols, rows, world, by="max", anchor="center", cloth=False):
    """Planche régulière -> atlas. world = taille monde du plus grand élément ; toutes les cases gardent la même échelle."""
    masks = grid_cells(a, cols, rows)
    boxes = [bbox(m) for m in masks]
    dims = [max(b[2] - b[0], b[3] - b[1]) if by == "max" else b[3] - b[1] for b in boxes if b]
    s = world / max(dims)
    k = min(2.0, 1.0 / s)
    base, cl, _ = split_cloth(a) if cloth else (a, None, 0)
    ims, cls = [], []
    for m, b in zip(masks, boxes):
        if b is None:
            ims.append(np.zeros((2, 2, 4), np.uint8))
            cls.append(None)
            continue
        cut = lambda src: np.where(m[b[1] : b[3], b[0] : b[2], None], src[b[1] : b[3], b[0] : b[2]], 0).astype(np.uint8)
        ims.append(resize(cut(base), s * k))
        c = cut(cl) if cloth else None
        cls.append(resize(c, s * k / 2) if c is not None and c[..., 3].max() > 60 else None)
    items = [(i.shape[1], i.shape[0]) for i in ims] + [(c.shape[1], c.shape[0]) for c in cls if c is not None]
    width = max(max(w for w, _ in items) + 2, 1024 if sum(w * h for w, h in items) < 900_000 else 2048)
    pos, height = shelf(items, width)
    atlas = np.zeros((height, width, 4), np.uint8)
    frames = []
    j = len(ims)
    for i, im in enumerate(ims):
        x, y = pos[i]
        h, w = im.shape[:2]
        atlas[y : y + h, x : x + w] = im
        fr = [x, y, w, h, round(w / 2, 1), h if anchor == "bottom" else round(h / 2, 1)]
        if cls[i] is not None:
            cx, cy = pos[j]
            c = cls[i]
            atlas[cy : cy + c.shape[0], cx : cx + c.shape[1]] = c
            fr += [cx, cy, c.shape[1], c.shape[0]]
            j += 1
        frames.append(fr)
    used = bbox(atlas[..., 3] > 0)
    return atlas[: used[3], : used[2]], {"k": round(k, 3), "frames": frames}


ICON_NAMES = {
    "icons_1": "blade fist eye armor pierce crit star hammer bolt brick turret scope socket trap spikes wrench",
    "icons_2": "dome heat pickaxe bounty coins clock sale book xp chest gears formation heart badge bayonet double",
    "icons_3": "flag skull radio poison scales bite tail egg dino acid bolt2 blast recycle factory laser bone",
    "icons_4": "drop breath grave scythe glass strike0 strike1 strike2 strike3 strike4 strike5 supply ambush swamp stampede emp",
    "icons_5": "colossus raise reap melee ranged heavy fast special giant champion gunner mortar breaker control wall mine",
    "icons_6": "gold pop hourglass settings sound music fullscreen chat attack defend lock check cross trophy network refresh",
    "icons_7": "slash thrust blunt explosive energy flesh leather mail plate shield poisoned burn stun slow root sunder",
    "icons_8": "play pause speed search spectate home map mute key mouse ai human wave scroll palette exit",
}
SHEETS = {  # colonnes, lignes, taille monde du plus grand élément, ancre
    "traps": (3, 2, 170, "bottom"), "outposts": (3, 1, 330, "bottom"),
    "fx_explosion": (4, 2, 300, "center"), "fx_smoke": (4, 2, 150, "center"), "fx_impact": (4, 3, 140, "center"),
    "fx_words": (4, 3, 190, "center"), "fx_words2": (3, 3, 230, "center"), "fx_confetti": (4, 3, 150, "center"),
    "fx_debris": (5, 4, 46, "center"), "fx_slash": (4, 2, 170, "center"), "fx_muzzle": (4, 2, 110, "center"),
    "fx_flames": (4, 2, 90, "bottom"), "fx_magic": (4, 4, 120, "center"), "fx_ground": (4, 2, 260, "center"),
    "projectiles": (5, 4, 74, "center"), "power_props": (4, 2, 260, "center"), "power_stampede": (4, 1, 420, "bottom"),
    "ui_bits": (4, 4, 150, "center"),
}


def pack_asset(job):
    path, out = job
    name = os.path.basename(path)[:-4]
    rel = f"art/{name}.webp"
    if name.startswith("map_"):
        layer = name.split("_")[2]
        im = Image.open(path).convert("RGB" if layer == "sky" else "RGBA")
        if layer == "sky":
            im = im.resize((3072, round(im.height * 3072 / im.width)), Image.LANCZOS)
            save(np.asarray(im), f"{out}/{rel}", 82)
            return name, {"file": rel, "w": im.width, "h": im.height}, ""
        a = load(path)
        b = bbox(a[..., 3] > 16)
        a = a[b[1] : b[3]]
        im = resize(a, min(1.0, 4096 / a.shape[1]))
        save(im, f"{out}/{rel}", 84)
        return name, {"file": rel, "w": im.shape[1], "h": im.shape[0]}, ""
    if name.startswith(("era_", "cover_", "stage_curtain", "tex_")):
        im = Image.open(path).convert("RGB")
        w = {"era": 1600, "cov": 2560, "sta": 2560, "tex": 512}[name[:3]]
        if im.width > w:
            im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
        a = np.asarray(im)
        info = {"file": rel, "w": im.width, "h": im.height}
        if name.startswith("era_"):  # affiche : la couche de tissu est rangée en dessous
            rgba = np.dstack([a, np.full(a.shape[:2], 255, np.uint8)])
            base, cl, _ = split_cloth(rgba)
            c = resize(cl, 0.5)
            both = np.zeros((base.shape[0] + 2 + c.shape[0], base.shape[1], 4), np.uint8)
            both[: base.shape[0]] = base
            both[base.shape[0] + 2 :, : c.shape[1]] = c
            save(both, f"{out}/{rel}", 84)
            info["c"] = [0, base.shape[0] + 2, c.shape[1], c.shape[0]]
        else:
            save(a, f"{out}/{rel}", 84)
        return name, info, ""
    a = load(path)
    if name.startswith("icons_"):
        masks = grid_cells(a, 4, 4)
        n = 128
        atlas = np.zeros((n * 2, n * 8, 4), np.uint8)
        for i, m in enumerate(masks):
            b = bbox(m)
            if not b:
                return name, None, f"{name}: icône {i + 1} vide"
            c = np.where(m[b[1] : b[3], b[0] : b[2], None], a[b[1] : b[3], b[0] : b[2]], 0).astype(np.uint8)
            im = resize(c, (n - 6) / max(c.shape[:2]))
            y, x = (i // 8) * n + (n - im.shape[0]) // 2, (i % 8) * n + (n - im.shape[1]) // 2
            atlas[y : y + im.shape[0], x : x + im.shape[1]] = im
        save(atlas, f"{out}/{rel}", 90)
        return name, {"file": rel, "size": n, "cols": 8, "names": ICON_NAMES[name].split()}, ""
    if name in SHEETS:
        cols, rows, world, anchor = SHEETS[name]
        im, info = sheet(a, cols, rows, world, anchor=anchor, cloth=name == "outposts")
    elif name.startswith("wall_"):
        im, info = sheet(a, 3, 1, 190, by="h", anchor="bottom", cloth=True)
    elif name.startswith(("base_", "ruin_")):
        im, info = piece(a, world_w=620, kmax=1.8)
    elif name.startswith("turret_"):
        im, info = piece(a, world_h=128)
    elif name.startswith("logo"):
        im, info = piece(a, world_w=900, kmax=1.8, cloth=False)
    elif name == "app_icon":
        im, info = piece(a, world_w=512, kmax=1, cloth=False)
    elif name == "power_reaper":
        im, info = piece(a, world_h=420, kmax=1.6, cloth=False)
    elif name == "stage_frame":
        im = resize(a, 2560 / a.shape[1])
        info = {"w": im.shape[1], "h": im.shape[0]}
    else:
        return name, None, f"{name}: type inconnu"
    save(im, f"{out}/{rel}", 88)
    return name, {"file": rel, **info}, ""


def run(kind, src, defs=None):
    out = os.path.normpath(ROOT)
    index = f"{out}/{'units/units' if kind == 'units' else 'art/art'}.json"
    known = json.load(open(index)) if os.path.exists(index) else {}
    jobs = []
    for f in sorted(os.listdir(src)):
        if not f.endswith(".png"):
            continue
        path, name = f"{src}/{f}", f[:-4]
        target = f"{out}/{'units' if kind == 'units' else 'art'}/{name}.webp"
        if name in known and os.path.exists(target) and os.path.getmtime(target) > os.path.getmtime(path):
            continue
        if kind == "units":
            if name in defs:
                jobs.append((path, defs[name], out))
        else:
            jobs.append((path, out))
    done = 0
    with Pool(3) as pool:
        for name, entry, warn in pool.imap_unordered(pack_unit if kind == "units" else pack_asset, jobs):
            if warn:
                print("ATTENTION", warn)
            if entry:
                known[name] = entry
                done += 1
    os.makedirs(os.path.dirname(index), exist_ok=True)
    json.dump(dict(sorted(known.items())), open(index, "w"), separators=(",", ":"))
    print(f"{done} empaquetées, {len(known)} au total dans {os.path.relpath(index)}")


if __name__ == "__main__":
    if sys.argv[1] == "units":
        run("units", sys.argv[2], json.load(open(sys.argv[3])))
    else:
        run("assets", sys.argv[2])
