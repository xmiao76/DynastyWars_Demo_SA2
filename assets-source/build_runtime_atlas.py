"""Build the small runtime video atlas from packed Guan Yu atlases.

Reads accepted packed atlases (uniform 528x560 cells, shared ground-y 551),
selects representative frames, downscales to 264x280, and lays them into one
horizontal strip for the game bundle:

  cells: [idle0, idle1, walk0..3, atk3s, atk3w, atk3, atk3r]

Settings (also recorded in assets-source/provenance-runtime.json):
  idle  -> atlas/idle   frames 1, 7   (1-based sheet numbers)
  walk  -> atlas/walk   frames 3, 9, 15, 21
  attack-> atlas/attack frames 2 (ready), 9 (raise apex), 15 (contact), 22 (recover)

Usage: .venv/Scripts/python.exe assets-source/build_runtime_atlas.py
Output: public/assets/atlas/gy-video.png (2640x280)
"""
import json
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
PICKS = {
    "idle": [1, 7],
    "walk": [3, 9, 15, 21],
    "attack": [2, 9, 15, 22],
}
CELL = (528, 560)
OUT_CELL = (264, 280)
COLS = 6


def cells_per_action(action):
    src = Image.open(os.path.join(HERE, "atlas", action, "atlas.png")).convert("RGBA")
    w, h = CELL
    frames = []
    with open(os.path.join(HERE, "atlas", action, "atlas.json")) as f:
        data = json.load(f)["frames"]
    # Order frames by numeric suffix: frame-0001..frame-NNNN
    keys = sorted(data.keys())
    for k in keys:
        r = data[k]["frame"]
        frames.append(src.crop((r["x"], r["y"], r["x"] + r["w"], r["y"] + r["h"])))
    return frames


def main():
    order = [("idle", i) for i in PICKS["idle"]] + [("walk", i) for i in PICKS["walk"]] \
        + [("attack", i) for i in PICKS["attack"]]
    cache = {}
    strip = Image.new("RGBA", (OUT_CELL[0] * len(order), OUT_CELL[1]), (0, 0, 0, 0))
    for n, (action, num) in enumerate(order):
        if action not in cache:
            cache[action] = cells_per_action(action)
        cell = cache[action][num - 1].resize(OUT_CELL, Image.LANCZOS)
        strip.paste(cell, (n * OUT_CELL[0], 0), cell)
    out = os.path.join(HERE, "..", "public", "assets", "atlas", "gy-video.png")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    strip.save(out)
    print(f"wrote {out} {strip.size} ({len(order)} frames)")
    with open(os.path.join(HERE, "provenance-runtime.json"), "w") as f:
        json.dump({
            "tool": "assets-source/build_runtime_atlas.py (Pillow LANCZOS)",
            "inputs": {a: f"assets-source/atlas/{a}/atlas.png" for a in PICKS},
            "picks_1based": PICKS,
            "cell_in": list(CELL),
            "cell_out": list(OUT_CELL),
            "output": "public/assets/atlas/gy-video.png",
            "strip_order": ["idle0", "idle1", "walk0", "walk1", "walk2", "walk3",
                            "atk3s", "atk3w", "atk3", "atk3r"],
            "geometry_note": "Uniform 528x560 cells, shared ground-y 551 in source; "
                             "game draws at 0.58 scale with feet at canvas ground line.",
        }, f, indent=2)


if __name__ == "__main__":
    main()
