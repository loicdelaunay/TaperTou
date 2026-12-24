"""Prépare la bande-son : coupe la queue qui s'éteint, égalise le volume, encode en Opus et écrit le manifeste.

Usage : python3 tools/art/pack-music.py <dossier des mp3>
"""
import json
import os
import subprocess
import sys

import numpy as np

SRC = sys.argv[1]
OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "assets", "music"))
os.makedirs(OUT, exist_ok=True)
# Les morceaux calmes restent un peu en retrait, les bruitages passent devant.
GAIN = {"menu": 0.95, "lobby": 0.8, "victory": 1.0, "defeat": 0.9, "boss": 1.0}
ONCE = {"victory", "defeat"}

tracks = []
for f in sorted(os.listdir(SRC)):
    if not f.endswith(".mp3"):
        continue
    tid = f[:-4]
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", f"{SRC}/{f}", "-ac", "1", "-ar", "8000", "-f", "f32le", "-"], capture_output=True, check=True
    ).stdout
    x = np.frombuffer(raw, np.float32)
    n = 4000  # fenêtres d'une demi-seconde
    rms = np.sqrt(np.maximum(1e-9, (x[: len(x) // n * n].reshape(-1, n) ** 2).mean(1)))
    db = 20 * np.log10(rms)
    body = float(np.median(db))
    loud = np.nonzero(db > body - 8)[0]
    start = max(0.0, loud[0] * 0.5 - 0.05) if loud[0] > 1 else 0.0
    end = len(x) / 8000 if tid in ONCE else (loud[-1] + 1) * 0.5
    dst = f"{OUT}/{tid}.ogg"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.2f}", "-to", f"{end:.2f}", "-i", f"{SRC}/{f}", "-af", "loudnorm=I=-17:TP=-1.5:LRA=11",
         "-map_metadata", "-1", "-ar", "48000", "-c:a", "libopus", "-b:a", "104k", dst], check=True)
    tracks.append({"id": tid, "file": f"{tid}.ogg", "gain": GAIN.get(tid, 0.9), "fade": 2 if tid not in ONCE else 1.5})
    print(f"{tid}: {start:.1f}s -> {end:.1f}s, {os.path.getsize(dst) / 1e6:.2f} Mo")
json.dump({"tracks": tracks}, open(f"{OUT}/manifest.json", "w"), indent=1)
