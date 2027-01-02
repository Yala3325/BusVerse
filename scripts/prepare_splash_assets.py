"""Extract and optimize Sanchari Yatra official splash screen artwork & layers."""

from __future__ import annotations

from pathlib import Path
import numpy as np
from PIL import Image

SRC = Path(
    r"C:\Users\gurut\.gemini\antigravity\brain\982a55b4-21bc-4079-b793-15b6d696bb83\.user_uploaded\media_1798885624257_3b01e525.jpg"
)
OUT_DIR = Path(r"d:\BusVerse\frontend\public\branding")


def make_cream_transparent(rgba: Image.Image, bg_rgb: np.ndarray, soft_range: float = 28.0) -> Image.Image:
    """Convert uniform #FFF8EE cream sky pixels smoothly to alpha while preserving saturated artwork."""
    arr = np.array(rgba, dtype=np.float32)
    dist = np.abs(arr[:, :, :3] - bg_rgb).max(axis=2)
    alpha = np.clip((dist - 8.0) / soft_range, 0.0, 1.0) * 255.0
    # Un-premultiply RGB lightly away from bg only isn't needed on #FFF8EE background, keep crisp colors
    arr[:, :, 3] = np.minimum(arr[:, :, 3], alpha)
    return Image.fromarray(arr.astype(np.uint8), mode="RGBA")


def main() -> None:
    if not SRC.exists():
        raise FileNotFoundError(f"Reference splash image not found: {SRC}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    im = Image.open(SRC).convert("RGBA")
    arr = np.array(im)
    bg_rgb = arr[10, 10, :3].astype(np.float32)
    w, h = im.size
    print(f"Loaded reference splash {w}x{h}, bg=#{int(bg_rgb[0]):02X}{int(bg_rgb[1]):02X}{int(bg_rgb[2]):02X}")

    # 1. Full flattened splash artwork as crisp WebP (<160 KB)
    im.convert("RGB").save(OUT_DIR / "sanchari-yatra-splash.webp", format="WEBP", quality=88, method=6)

    # 2. Emblem layer: S-shaped terracotta road + Navy blue bus (y=440..816, x=230..605)
    emblem = make_cream_transparent(im.crop((230, 440, 605, 816)), bg_rgb, soft_range=22.0)
    emblem.save(OUT_DIR / "sanchari-yatra-splash-emblem.webp", format="WEBP", quality=92, method=6)

    # 3. Wordmark + Tagline layer (y=822..1005, x=60..815)
    wordmark = make_cream_transparent(im.crop((60, 822, 815, 1005)), bg_rgb, soft_range=20.0)
    wordmark.save(OUT_DIR / "sanchari-yatra-splash-wordmark.webp", format="WEBP", quality=92, method=6)

    # 4. Powered by G3 Solutions branding (x=350..515, y=1160..1342)
    g3_crop = im.crop((350, 1160, 515, 1342))
    g3_rgba = make_cream_transparent(g3_crop, bg_rgb, soft_range=24.0)
    # Trim blank padding neatly
    bbox = g3_rgba.getbbox()
    if bbox:
        g3_rgba = g3_rgba.crop((max(0, bbox[0] - 4), max(0, bbox[1] - 4), min(g3_rgba.width, bbox[2] + 4), min(g3_rgba.height, bbox[3] + 4)))
    g3_rgba.save(OUT_DIR / "g3-solutions-logo.png", format="PNG", optimize=True)
    g3_rgba.save(OUT_DIR / "g3-solutions-logo.webp", format="WEBP", quality=92, method=6)

    # 5. Andhra Pradesh countryside bottom layer (y=1265..1823, full width 0..863)
    # Mask out the small central 'SOLUTIONS' text gap if any overlaps above y=1340, and feather sky gently to transparent
    cs_crop = im.crop((0, 1265, w, h)).copy()
    cs_arr = np.array(cs_crop, dtype=np.float32)
    # Keep G3 column clean above y_local=75 (global y=1340) just in case
    cs_arr[0:76, 345:520, :3] = bg_rgb
    dist = np.abs(cs_arr[:, :, :3] - bg_rgb).max(axis=2)
    # Smooth sky blend: pure sky becomes transparent in upper 140px; solid opaque everywhere in countryside lower band
    row_y = np.arange(cs_arr.shape[0], dtype=np.float32)[:, None]
    sky_alpha = np.clip((dist - 6.0) / 26.0, 0.0, 1.0)
    solid_ground = np.clip((row_y - 115.0) / 70.0, 0.0, 1.0)
    cs_arr[:, :, 3] = np.maximum(sky_alpha, solid_ground) * 255.0
    # Soft side vignette for desktop horizontal seamless blending against #FFF8EE
    col_x = np.arange(cs_arr.shape[1], dtype=np.float32)[None, :]
    left_fade = np.clip(col_x / 36.0, 0.0, 1.0)
    right_fade = np.clip((cs_arr.shape[1] - 1 - col_x) / 36.0, 0.0, 1.0)
    # Only fade side sky edges lightly; keep bottom edge strong
    edge_fade = np.minimum(left_fade, right_fade)
    upper_mask = 1.0 - np.clip((row_y - 260.0) / 140.0, 0.0, 1.0)
    cs_arr[:, :, 3] *= np.where(upper_mask > 0, (1.0 - upper_mask * (1.0 - edge_fade)), 1.0)

    countryside = Image.fromarray(cs_arr.astype(np.uint8), mode="RGBA")
    countryside.save(OUT_DIR / "sanchari-yatra-splash-countryside.webp", format="WEBP", quality=88, method=6)

    for p in sorted(OUT_DIR.glob("*splash*")) + sorted(OUT_DIR.glob("g3-solutions-logo*")):
        print(f"  {p.name}: {p.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
