"""Generate transparent Light and Dark variants of the approved Sanchari Yatra horizontal header logo."""

from __future__ import annotations

from pathlib import Path
import numpy as np
from PIL import Image

SRC = Path(
    r"C:\Users\gurut\.gemini\antigravity\brain\982a55b4-21bc-4079-b793-15b6d696bb83\.user_uploaded\media_1798888652746_a90c9097.jpg"
)
OUT_DIR = Path(r"d:\BusVerse\frontend\public\branding")


def unpremultiply_black(arr_rgb: np.ndarray) -> tuple[np.ndarray, int]:
    """
    Reconstruct clean RGBA from black-matted RGB artwork without black halos inside
    dark navy typography (#00163D), terracotta S-road (#BD3D00), or white bus/dashes.
    Returns (tight_rgba_array, text_start_x_in_tight_coords).
    """
    rgb = arr_rgb.astype(np.float32)
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]

    # Classify pixel hue dominance on the black matte
    is_navy = (b - r > 6.0) & (b >= g)
    is_terra = (r - b > 10.0) & (r >= g)

    # Pure background has all channels near zero (<= 5 after JPEG quantization)
    max_ch = np.maximum(np.maximum(r, g), b)

    # Estimate alpha cleanly per color family so dark navy [0,22,61] gets alpha=1.0!
    alpha_navy = np.clip((b - 3.0) / 56.0, 0.0, 1.0)
    alpha_terra = np.clip((r - 3.0) / 180.0, 0.0, 1.0)
    alpha_neutral = np.clip((max_ch - 6.0) / 210.0, 0.0, 1.0)

    alpha = np.where(is_navy, alpha_navy, np.where(is_terra, alpha_terra, alpha_neutral))
    alpha = np.where(max_ch <= 4.0, 0.0, alpha)

    # Un-premultiply color cleanly on edge pixels (clamp divisor to avoid amplifying JPEG noise)
    safe_a = np.maximum(alpha, 0.22)[..., None]
    out_rgb = np.clip(rgb / safe_a, 0.0, 255.0)

    # Snap deep-navy core to rich original navy [0, 22, 61] so edge anti-aliasing stays crisp
    navy_edge = is_navy & (alpha > 0.05) & (alpha < 0.98)
    out_rgb[navy_edge] = np.array([0.0, 22.0, 61.0], dtype=np.float32)

    terra_edge = is_terra & (alpha > 0.05) & (alpha < 0.98) & (g < 85.0)
    out_rgb[terra_edge] = np.array([189.0, 61.0, 0.0], dtype=np.float32)

    rgba = np.dstack([out_rgb.astype(np.uint8), (np.clip(alpha, 0.0, 1.0) * 255.0).astype(np.uint8)])

    # Tightly trim transparent outer padding with minimal 4px optical safety margin
    mask = rgba[:, :, 3] > 6
    ys, xs = np.where(mask)
    x0 = max(0, int(xs.min()) - 4)
    y0 = max(0, int(ys.min()) - 4)
    x1 = min(rgba.shape[1], int(xs.max()) + 5)
    y1 = min(rgba.shape[0], int(ys.max()) + 5)
    tight = rgba[y0:y1, x0:x1]

    # Locate the gap between the S-road/bus mark (left) and 'Sanchari Yatra' text (right)
    col_has_ink = (tight[:, :, 3] > 24).any(axis=0)
    empty_cols = np.where(~col_has_ink)[0]
    # Look for gap around 15%..35% width
    gap_candidates = [int(c) for c in empty_cols if tight.shape[1] * 0.15 < c < tight.shape[1] * 0.35]
    divider_x = gap_candidates[len(gap_candidates) // 2] if gap_candidates else int(tight.shape[1] * 0.24)
    return tight, divider_x


def build_dark_mode_variant(light_rgba: np.ndarray, divider_x: int) -> np.ndarray:
    """
    Create dark-mode variant: preserve bus, terracotta road, and terracotta 'Yatra'
    unchanged, and shift ONLY navy typography ('Sanchari' & 'YOUR TRAVEL COMPANION') on
    the right half to warm cream (#FFF8ED) for high contrast on dark headers.
    """
    dark = light_rgba.copy()
    sub = dark[:, divider_x:, :]
    r = sub[:, :, 0].astype(int)
    g = sub[:, :, 1].astype(int)
    b = sub[:, :, 2].astype(int)
    a = sub[:, :, 3]

    # Navy text pixels have low red/green compared to blue (unlike terracotta 'Yatra' where r > b)
    is_navy_text = (a > 6) & (b >= r - 6) & (r < 120)
    sub[is_navy_text, 0] = 255
    sub[is_navy_text, 1] = 248
    sub[is_navy_text, 2] = 237
    dark[:, divider_x:, :] = sub
    return dark


def main() -> None:
    if not SRC.exists():
        raise FileNotFoundError(f"Uploaded horizontal logo not found: {SRC}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    im = Image.open(SRC).convert("RGB")
    tight_light, divider_x = unpremultiply_black(np.array(im))
    tight_dark = build_dark_mode_variant(tight_light, divider_x)

    light_img = Image.fromarray(tight_light, mode="RGBA")
    dark_img = Image.fromarray(tight_dark, mode="RGBA")

    light_png = OUT_DIR / "sanchari-yatra-header-logo.png"
    light_webp = OUT_DIR / "sanchari-yatra-header-logo.webp"
    dark_png = OUT_DIR / "sanchari-yatra-header-logo-dark.png"
    dark_webp = OUT_DIR / "sanchari-yatra-header-logo-dark.webp"

    light_img.save(light_png, format="PNG", optimize=True)
    dark_img.save(dark_png, format="PNG", optimize=True)

    # Optimized high-DPI WebP (~1120px wide = 4x Retina for 280px desktop header, ~45 KB)
    webp_w = 1120
    webp_h = int(round(light_img.height * (webp_w / light_img.width)))
    light_webp_img = light_img.resize((webp_w, webp_h), Image.Resampling.LANCZOS)
    dark_webp_img = dark_img.resize((webp_w, webp_h), Image.Resampling.LANCZOS)
    light_webp_img.save(light_webp, format="WEBP", quality=92, method=6)
    dark_webp_img.save(dark_webp, format="WEBP", quality=92, method=6)

    # Generate quick preview composites over cream & dark header colors for visual inspection
    cream_prev = Image.new("RGBA", (light_img.width + 60, light_img.height + 60), (255, 249, 240, 255))
    cream_prev.alpha_composite(light_img, (30, 30))
    cream_prev.save(r"d:\BusVerse\docs\qa\screenshots\pwa\header_logo_light_preview.png")

    dark_prev = Image.new("RGBA", (dark_img.width + 60, dark_img.height + 60), (42, 12, 22, 255))
    dark_prev.alpha_composite(dark_img, (30, 30))
    dark_prev.save(r"d:\BusVerse\docs\qa\screenshots\pwa\header_logo_dark_preview.png")

    print(
        f"Exported header logo dims={light_img.size} divider_x={divider_x} | "
        f"light PNG={light_png.stat().st_size/1024:.1f}KB WebP={light_webp.stat().st_size/1024:.1f}KB | "
        f"dark PNG={dark_png.stat().st_size/1024:.1f}KB WebP={dark_webp.stat().st_size/1024:.1f}KB"
    )


if __name__ == "__main__":
    main()
