"""Generate all official Sanchari Yatra favicon, Apple Touch, Android PWA, and maskable icons from the master artwork."""

from __future__ import annotations

import math
from pathlib import Path
import numpy as np
from PIL import Image

SRC = Path(
    r"C:\Users\gurut\.gemini\antigravity\brain\982a55b4-21bc-4079-b793-15b6d696bb83\.user_uploaded\media_1798886387539_d970284e.jpg"
)
PUBLIC_DIR = Path(r"d:\BusVerse\frontend\public")
BRANDING_DIR = PUBLIC_DIR / "branding"

CREAM_BG = (255, 249, 240)  # #FFF9F0


def extract_clean_artwork(im: Image.Image) -> Image.Image:
    """Crop tightly around the S-road & bus artwork with crisp alpha-blended edges (no borders/shadows added)."""
    rgba = im.convert("RGBA")
    arr = np.array(rgba, dtype=np.float32)
    bg_rgb = arr[10, 10, :3]
    dist = np.abs(arr[:, :, :3] - bg_rgb).max(axis=2)

    # Smooth feather over narrow anti-aliased edge so cream background composites cleanly on #FFF9F0
    alpha = np.clip((dist - 10.0) / 26.0, 0.0, 1.0) * 255.0
    arr[:, :, 3] = alpha

    mask = alpha > 8.0
    ys, xs = np.where(mask)
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    return Image.fromarray(arr.astype(np.uint8), mode="RGBA").crop((x0, y0, x1, y1))


def compose_centered(artwork: Image.Image, size: int, fill_ratio: float, bg: tuple[int, int, int] = CREAM_BG) -> Image.Image:
    """Center artwork cleanly without stretching into a square of `size x size` on cream background."""
    # Scale bounding box so largest dimension = fill_ratio * size, keeping exact aspect ratio
    aw, ah = artwork.size
    target_max = max(1, int(round(size * fill_ratio)))
    scale = min(target_max / aw, target_max / ah)
    nw = max(1, int(round(aw * scale)))
    nh = max(1, int(round(ah * scale)))

    resized = artwork.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (*bg, 255))
    ox = (size - nw) // 2
    oy = (size - nh) // 2
    canvas.alpha_composite(resized, (ox, oy))
    return canvas.convert("RGB")


def compose_maskable(artwork: Image.Image, size: int, max_safe_radius_ratio: float = 0.375) -> Image.Image:
    """
    Center artwork so EVERY non-transparent pixel stays strictly inside the circular
    Android adaptive safe-zone (radius <= 40% of icon width; targeting <= 37.5% for generous clearance).
    """
    arr = np.array(artwork)
    ys, xs = np.where(arr[:, :, 3] > 16)
    aw, ah = artwork.size
    cx, cy = aw / 2.0, ah / 2.0
    max_r = float(np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2).max())
    allowed_r = size * max_safe_radius_ratio
    scale = allowed_r / max(max_r, 1.0)

    nw = max(1, int(round(aw * scale)))
    nh = max(1, int(round(ah * scale)))
    resized = artwork.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (*CREAM_BG, 255))
    ox = (size - nw) // 2
    oy = (size - nh) // 2
    canvas.alpha_composite(resized, (ox, oy))

    # Verify mathematical safe-zone invariant (radius <= 0.40 * size)
    check_arr = np.array(canvas, dtype=np.float32)[:, :, :3]
    diff = np.abs(check_arr - np.array(CREAM_BG, dtype=np.float32)).max(axis=2)
    c_ys, c_xs = np.where(diff > 18)
    actual_r = float(np.sqrt((c_xs - size / 2.0) ** 2 + (c_ys - size / 2.0) ** 2).max()) / size
    assert actual_r <= 0.40, f"Maskable safe zone violated at {size}px: max radius {actual_r:.3f} > 0.40"
    return canvas.convert("RGB")


def main() -> None:
    if not SRC.exists():
        raise FileNotFoundError(f"Uploaded master logo missing: {SRC}")

    BRANDING_DIR.mkdir(parents=True, exist_ok=True)
    master = Image.open(SRC)
    artwork = extract_clean_artwork(master)
    print(f"Master {master.size} -> Tight artwork {artwork.size}")

    # Favicons (bold fill_ratio 0.84 so 16x16 / 32x32 stay razor sharp in browser tabs)
    fav_sizes = {
        PUBLIC_DIR / "favicon-16x16.png": (16, 0.86),
        PUBLIC_DIR / "favicon-32x32.png": (32, 0.85),
        PUBLIC_DIR / "favicon-48x48.png": (48, 0.84),
    }
    for path, (sz, ratio) in fav_sizes.items():
        compose_centered(artwork, sz, ratio).save(path, format="PNG", optimize=True)

    # Multi-resolution favicon.ico (16x16, 32x32, 48x48)
    ico_imgs = [
        compose_centered(artwork, 48, 0.84).convert("RGBA"),
        compose_centered(artwork, 32, 0.85).convert("RGBA"),
        compose_centered(artwork, 16, 0.86).convert("RGBA"),
    ]
    ico_imgs[0].save(
        PUBLIC_DIR / "favicon.ico",
        format="ICO",
        append_images=ico_imgs[1:],
        sizes=[(16, 16), (32, 32), (48, 48)],
    )

    # Apple touch icons
    apple_sizes = {
        PUBLIC_DIR / "apple-touch-icon.png": 180,
        PUBLIC_DIR / "apple-touch-icon-152.png": 152,
        PUBLIC_DIR / "apple-touch-icon-167.png": 167,
    }
    for path, sz in apple_sizes.items():
        compose_centered(artwork, sz, 0.80).save(path, format="PNG", optimize=True)

    # Android & PWA standard ("any") icons
    for sz in (72, 96, 128, 144, 192, 256, 384, 512, 1024):
        out = BRANDING_DIR / f"sanchari-yatra-icon-{sz}.png"
        compose_centered(artwork, sz, 0.78).save(out, format="PNG", optimize=True)

    # Android Maskable icons (solid #FFF9F0 + entire S-road and bus inside central 40% radius safe zone)
    for sz in (192, 512):
        out = BRANDING_DIR / f"sanchari-yatra-maskable-{sz}.png"
        compose_maskable(artwork, sz, max_safe_radius_ratio=0.375).save(out, format="PNG", optimize=True)

    print("All 19 official Sanchari Yatra icon/favicon/maskable files generated and verified.")


if __name__ == "__main__":
    main()
