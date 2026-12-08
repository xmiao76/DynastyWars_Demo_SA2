"""Build Ember runtime sprite strip + backdrop crops from generated sources.

Inputs (assets-source/):
  ember-keyed-{idle,walk,attack}/frame-*.png  (pipeline chroma-keyed video frames, 688x432)
  enemy-{sword,spear,archer,brute}-ember.png, boss-yujin-ember.png (magenta masters)
  fleet-backdrop-ember.png (painted fleet panorama)

Outputs (public/assets/atlas/):
  ember-sprites.png  uniform 256x256 cells, feet baseline y=236, feet anchor x=128.
                     Loader scales each cell into the procedural canvas sizes
                     (gy/yj 192x176 ground 162; enemies 160x144 ground 132).
  fleet-bg.png       top crop of the panorama for in-game section backgrounds.
  fleet-title.png    full panorama downscaled for the title backdrop.

Hero cells are video-derived (Grok grok-imagine-video-1.5, attempt 1 per action):
  idle frames 1,7 | walk frames 1,7,13,19 | attack frames 2(ready),10(raise),
  17(contact; frame 16 has a motion smear),22(recover).
Enemy/boss cells are painted stills (gpt-image-2 via image_generate) with baked
pose transforms (rock/bob/lying) around the feet anchor.

Usage: <game-tools python> assets-source/build_runtime_sprites_ember.py
"""
import glob
import json
import math
import os

from PIL import Image, ImageEnhance

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "public", "assets", "atlas")
CELL = 256
BASE_Y = 236
ANCHOR_X = 128

# key -> (source image, fit mode, target size, rock deg, bob px, scaleY)
# fit 'h': bbox height -> target ; fit 'w': bbox width -> target
ENEMIES = {
    "sw": ("enemy-sword-ember.png", 212),
    "sp": ("enemy-spear-ember.png", 185),
    "ar": ("enemy-archer-ember.png", 208),
    "br": ("enemy-brute-ember.png", 222),
}
BOSS = ("boss-yujin-ember.png", 224)

POSE_TRANSFORMS = {
    # enemy poses
    "idle": (0, 0, 1.0),
    "walk0": (-2, 0, 1.0),
    "walk1": (2, 2, 0.99),
    "wind": (-6, 0, 1.0),
    "strike": (7, 0, 1.02),
    "hit": (-9, 0, 1.0),
    "down": (-84, 0, 1.0),
    "dead": (-84, 0, 1.0),
    "aim": (0, 0, 1.0),
    "release": (4, 0, 1.01),
    # boss poses
    "strike1": (6, 0, 1.02),
    "strike2": (9, 0, 1.03),
    "charge": (12, 0, 1.04),
    "leap": (3, -6, 1.0),
    "guard": (-3, 3, 0.94),
    "throw": (10, 0, 1.02),
}


def chroma_key(img: Image.Image) -> Image.Image:
    """Magenta chroma -> alpha with soft edge + despill."""
    img = img.convert("RGBA")
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            # distance from magenta, emphasizing green absence
            d = min(r, b) - g  # high when magenta-ish
            if d > 60:
                alpha = max(0, 1.0 - (d - 60) / 90.0)
                # despill: pull green down toward red/blue average edge
                g2 = int(min(g, (r + b) / 2))
                px[x, y] = (r, g2, b, int(255 * alpha))
    return img


def feet_anchor(img: Image.Image, bbox) -> float:
    """X centroid of opaque pixels in the bottom 6% of the bbox (feet)."""
    x0, y0, x1, y1 = bbox
    strip = img.crop((x0, int(y1 - (y1 - y0) * 0.06), x1, y1))
    alpha = strip.split()[3]
    hist = alpha.histogram()
    # centroid via pixel scan on the small strip
    px = alpha.load()
    sw, sh = strip.size
    total = 0
    sx = 0.0
    for yy in range(sh):
        for xx in range(sw):
            v = px[xx, yy]
            if v > 40:
                total += v
                sx += v * xx
    if total == 0:
        return (x0 + x1) / 2
    return x0 + sx / total


def magenta_pass(img: Image.Image) -> Image.Image:
    """Second-pass key for already-keyed sources: drop opaque magenta fringe."""
    img = img.convert("RGBA")
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and min(r, b) - g > 45:
                px[x, y] = (r, g, b, 0)
    return img


def render_cell(src: Image.Image, fit: str, target: float, rock_deg: float, bob: int, sy: float) -> Image.Image:
    bbox = src.getbbox()
    if bbox is None:
        return Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    x0, y0, x1, y1 = bbox
    w, h = x1 - x0, y1 - y0
    s = (target / h) if fit == "h" else (target / w)
    nw, nh = max(1, round(w * s)), max(1, round(h * s * sy))
    piece = magenta_pass(src.crop(bbox).resize((nw, nh), Image.LANCZOS))
    anchor_x = (feet_anchor(src, bbox) - x0) * s
    canvas = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    ox = round(ANCHOR_X - anchor_x)
    oy = round(BASE_Y - nh + bob)
    if abs(rock_deg) > 80:
        # Lying pose: rotate the piece, then center the fallen body in the cell.
        rot = piece.rotate(-84, resample=Image.BICUBIC, expand=True)
        rb = rot.getbbox()
        if rb:
            rot = rot.crop(rb)
        # Wide masters (e.g. the spearman, whose spear makes the piece wider
        # than tall) rotate taller than the cell and would be clipped by the
        # cell crop, losing most of the body. For those, fall the other way
        # (body horizontal mid-cell) and scale to fit below.
        if rot.height > BASE_Y or rot.width > CELL - 8:
            alt = piece.rotate(84, resample=Image.BICUBIC, expand=True)
            ab = alt.getbbox()
            if ab:
                alt = alt.crop(ab)
            rot = alt
        fit = min(1.0, (CELL - 8) / rot.width, BASE_Y / rot.height)
        if fit < 1.0:
            rot = rot.resize((max(1, round(rot.width * fit)),
                              max(1, round(rot.height * fit))), Image.LANCZOS)
        tmp = Image.new("RGBA", (CELL * 3, CELL * 3), (0, 0, 0, 0))
        tmp.paste(rot, (CELL + (CELL - rot.width) // 2, CELL + BASE_Y - rot.height), rot)
        return tmp.crop((CELL, CELL, CELL * 2, CELL * 2))
    if abs(rock_deg) > 0.5:
        # rotate around feet anchor point mapped into canvas coords
        rot = piece.rotate(rock_deg, resample=Image.BICUBIC, expand=True)
        # anchor in rotated piece: rotate the anchor vector
        rad = math.radians(rock_deg)
        rx = anchor_x * math.cos(rad) + (nh - 0) * math.sin(rad) * 0  # approx below
        # simpler: rotate full canvas with center at anchor
        tmp = Image.new("RGBA", (CELL * 3, CELL * 3), (0, 0, 0, 0))
        tmp.paste(piece, (CELL + ox, CELL + oy), piece)
        ax, ay = CELL + ANCHOR_X, CELL + BASE_Y
        rot = tmp.rotate(rock_deg, resample=Image.BICUBIC, expand=False,
                         center=(ax, ay))
        canvas = rot.crop((CELL, CELL, CELL * 2, CELL * 2))
        return canvas
    tmp = Image.new("RGBA", (CELL * 3, CELL * 3), (0, 0, 0, 0))
    tmp.paste(piece, (CELL + ox, CELL + oy), piece)
    return tmp.crop((CELL, CELL, CELL * 2, CELL * 2))


def hero_frame(action: str, num: int) -> Image.Image:
    path = os.path.join(HERE, f"ember-keyed-{action}", f"frame-{num:04d}.png")
    return Image.open(path).convert("RGBA")


def main():
    cells = []  # (key, image)

    # --- Guan Yu video cells (width-fit: guandao span) ---
    hero_picks = [
        ("gy-idle0", "idle", 1), ("gy-idle1", "idle", 7),
        ("gy-walk0", "walk", 1), ("gy-walk1", "walk", 7),
        ("gy-walk2", "walk", 13), ("gy-walk3", "walk", 19),
        ("gy-atk3s", "attack", 2), ("gy-atk3w", "attack", 10),
        ("gy-atk3", "attack", 15), ("gy-atk3r", "attack", 22),
    ]
    for key, action, num in hero_picks:
        cells.append((key, render_cell(hero_frame(action, num), "w", 242, 0, 0, 1.0)))

    # Remaining hero poses derived from the same video frames with baked
    # transforms, so every state reads as the same realistic Guan Yu instead
    # of switching to crude procedural frames mid-combo.
    hero_derived = [
        # key, action, frame, rock deg, bob px, scaleY
        ("gy-dash", "walk", 13, 10, 0, 1.0),
        ("gy-air", "walk", 1, 3, -8, 1.0),
        ("gy-land", "idle", 1, 4, 5, 0.9),
        ("gy-atk0", "attack", 2, 10, 0, 1.0),    # jab: lunge rock
        ("gy-atk1", "attack", 15, -4, 0, 1.0),   # slash: sweep frame
        ("gy-atk2", "attack", 10, -8, 0, 1.0),   # rising: raise-apex frame
        ("gy-dashAtk", "walk", 7, 12, 0, 1.0),
        ("gy-airAtk0", "attack", 10, -6, -8, 1.0),
        ("gy-airAtk1", "attack", 15, 6, -8, 1.0),
        ("gy-cleave", "attack", 15, 3, 0, 1.04),
        ("gy-hold", "idle", 1, 6, 0, 1.0),
        ("gy-throw", "attack", 22, 10, 0, 1.0),
        ("gy-hit", "idle", 7, -10, 0, 1.0),
        ("gy-wake", "idle", 7, 2, 4, 0.92),
        ("gy-down", "idle", 1, -84, 0, 1.0),
        ("gy-dead", "idle", 1, -84, 0, 1.0),
        ("gy-win", "attack", 10, -14, 0, 1.0),
    ]
    for key, action, num, rock, bob, sy in hero_derived:
        cells.append((key, render_cell(hero_frame(action, num), "w", 242, rock, bob, sy)))

    # --- Enemies ---
    enemy_pose_keys = ["idle", "walk0", "walk1", "wind", "strike", "hit", "down", "dead", "aim", "release"]
    for prefix, (fname, target_h) in ENEMIES.items():
        src = chroma_key(Image.open(os.path.join(HERE, fname)))
        src.save(os.path.join(HERE, f"keyed-{fname}"))
        for pose in enemy_pose_keys:
            rock, bob, sy = POSE_TRANSFORMS[pose]
            cells.append((f"{prefix}-{pose}", render_cell(src, "h", target_h, rock, bob, sy)))

    # --- Boss ---
    bsrc = chroma_key(Image.open(os.path.join(HERE, BOSS[0])))
    bsrc.save(os.path.join(HERE, f"keyed-{BOSS[0]}"))
    boss_poses = ["idle", "walk0", "walk1", "wind", "strike1", "strike2", "charge", "leap", "guard", "hit", "down", "dead"]
    for pose in boss_poses:
        rock, bob, sy = POSE_TRANSFORMS[pose]
        cells.append((f"yj-{pose}", render_cell(bsrc, "h", BOSS[1], rock, bob, sy)))

    cols = len(cells)
    strip = Image.new("RGBA", (CELL * cols, CELL), (0, 0, 0, 0))
    manifest = {}
    for i, (key, cell) in enumerate(cells):
        strip.paste(cell, (i * CELL, 0), cell)
        manifest[key] = i
    os.makedirs(OUT, exist_ok=True)
    strip_path = os.path.join(OUT, "ember-sprites.png")
    strip.save(strip_path)

    # --- Backdrop crops ---
    bg = Image.open(os.path.join(HERE, "fleet-backdrop-ember.png")).convert("RGB")
    bw, bh = bg.size
    top = bg.crop((0, 0, bw, int(bh * 0.60)))
    top.resize((1400, top.height * 1400 // bw), Image.LANCZOS).save(
        os.path.join(OUT, "fleet-bg.jpg"), quality=82)
    bg.resize((960, 540), Image.LANCZOS).save(os.path.join(OUT, "fleet-title.jpg"), quality=82)

    with open(os.path.join(HERE, "provenance-ember-sprites.json"), "w") as f:
        json.dump({
            "builder": "assets-source/build_runtime_sprites_ember.py",
            "strip": "public/assets/atlas/ember-sprites.png",
            "cell": CELL, "baseline_y_in_cell": BASE_Y, "anchor_x_in_cell": ANCHOR_X,
            "cells_in_order": [k for k, _ in cells],
            "manifest": manifest,
            "hero_video": {
                "provider": "Grok subscription", "model": "grok-imagine-video-1.5",
                "master": "assets-source/guan-yu-master-ember.png (gpt-image-2, padded copy used for conditioning)",
                "clips": "assets-source/ember-videos/*.mp4 (attempt 1 per action)",
                "frames": "pipeline extract --fps 6/8 + chroma ff00ff; picks in builder header",
            },
            "enemies_boss": "gpt-image-2 painted stills on magenta, chroma-keyed in builder, baked pose transforms",
            "backdrop": {"provider_api": "image_generate (gpt-image-2)", "source": "assets-source/fleet-backdrop-ember.png"},
            "strip_bytes": os.path.getsize(strip_path),
        }, f, indent=2)
    print(f"wrote {strip_path} {strip.size} cells={cols} bytes={os.path.getsize(strip_path)}")


if __name__ == "__main__":
    main()
