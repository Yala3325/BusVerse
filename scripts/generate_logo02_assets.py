"""Generate high-resolution Logo 02 PNG and ICO assets for Sanchari Yatra using Pillow."""

from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_DIR = ROOT / "frontend" / "public"
BRANDING_DIR = PUBLIC_DIR / "branding"

NAVY = (0, 27, 68, 255)          # #001B44
TERRACOTTA = (184, 59, 11, 255)  # #B83B0B
CREAM = (255, 248, 237, 255)     # #FFF8ED
WHITE = (255, 255, 255, 255)     # #FFFFFF
SHADOW_12 = (0, 27, 68, 31)
SHADOW_22 = (0, 27, 68, 56)
GLASS_TINT = (0, 27, 68, 52)


def _sample_cubic(
    p0: tuple[float, float],
    p1: tuple[float, float],
    p2: tuple[float, float],
    p3: tuple[float, float],
    steps: int = 48,
) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = (
            (mt ** 3) * p0[0]
            + 3 * (mt ** 2) * t * p1[0]
            + 3 * mt * (t ** 2) * p2[0]
            + (t ** 3) * p3[0]
        )
        y = (
            (mt ** 3) * p0[1]
            + 3 * (mt ** 2) * t * p1[1]
            + 3 * mt * (t ** 2) * p2[1]
            + (t ** 3) * p3[1]
        )
        pts.append((x, y))
    return pts


def _draw_dashed_polyline(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    dash_len: float,
    gap_len: float,
    width: float,
    fill: tuple[int, int, int, int],
) -> None:
    if len(pts) < 2:
        return
    # Resample uniformly along arc length
    sampled: list[tuple[float, float, float]] = [(pts[0][0], pts[0][1], 0.0)]
    cum = 0.0
    for i in range(1, len(pts)):
        x0, y0 = pts[i - 1]
        x1, y1 = pts[i]
        seg = math.hypot(x1 - x0, y1 - y0)
        if seg < 1e-6:
            continue
        sub = max(1, int(math.ceil(seg / 0.5)))
        for s in range(1, sub + 1):
            frac = s / sub
            nx = x0 + (x1 - x0) * frac
            ny = y0 + (y1 - y0) * frac
            cum += seg / sub
            sampled.append((nx, ny, cum))

    period = dash_len + gap_len
    cur_segment: list[tuple[float, float]] = []
    radius = width / 2.0

    def flush(seg_pts: list[tuple[float, float]]) -> None:
        if len(seg_pts) < 2:
            return
        draw.line(seg_pts, fill=fill, width=max(1, int(round(width))), joint="curve")
        for end_pt in (seg_pts[0], seg_pts[-1]):
            ex, ey = end_pt
            draw.ellipse((ex - radius, ey - radius, ex + radius, ey + radius), fill=fill)

    for x, y, dist in sampled:
        in_dash = (dist % period) <= dash_len
        if in_dash:
            cur_segment.append((x, y))
        else:
            flush(cur_segment)
            cur_segment = []
    flush(cur_segment)


def render_logo02_mark(target_px: int, bg_color: tuple[int, int, int, int] | None = None) -> Image.Image:
    """Render crisp 4x supersampled Logo 02 mark."""
    scale_factor = 4
    canvas_px = target_px * scale_factor
    img = Image.new("RGBA", (canvas_px, canvas_px), bg_color or (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Coordinate scale from 128x128 viewBox (keep light safe padding when background is solid)
    pad = canvas_px * (0.08 if bg_color else 0.02)
    s = (canvas_px - 2 * pad) / 128.0

    def tx(pt: tuple[float, float]) -> tuple[float, float]:
        return (pad + pt[0] * s, pad + pt[1] * s)

    # Ground shadow under road
    draw.ellipse(
        (pad + (64 - 34) * s, pad + (115 - 5) * s, pad + (64 + 34) * s, pad + (115 + 5) * s),
        fill=SHADOW_12,
    )

    # S-shaped terracotta road polygon
    road_pts = (
        _sample_cubic((28, 111), (28, 91), (95, 94), (95, 69))
        + _sample_cubic((95, 69), (95, 49), (44, 55), (44, 36))[1:]
        + _sample_cubic((44, 36), (44, 25), (62, 20), (76, 19))[1:]
        + [(86, 24)]
        + _sample_cubic((86, 24), (69, 27), (60, 31), (60, 37))[1:]
        + _sample_cubic((60, 37), (60, 47), (111, 45), (111, 71))[1:]
        + _sample_cubic((111, 71), (111, 101), (49, 101), (51, 114))[1:]
    )
    draw.polygon([tx(p) for p in road_pts], fill=TERRACOTTA)

    # Dashed white center road markings
    center_pts = (
        _sample_cubic((40, 112), (41, 96), (103, 97), (103, 70))
        + _sample_cubic((103, 70), (103, 48), (52, 51), (52, 36))[1:]
        + _sample_cubic((52, 36), (52, 27), (65, 23), (81, 22))[1:]
    )
    _draw_dashed_polyline(
        draw,
        [tx(p) for p in center_pts],
        dash_len=7.0 * s,
        gap_len=6.0 * s,
        width=3.2 * s,
        fill=WHITE,
    )

    # Bus perched at (62, 4) in 128x128 coordinates
    bx, by = 62.0, 4.0

    def b_box(x0: float, y0: float, w: float, h: float) -> tuple[float, float, float, float]:
        return (pad + (bx + x0) * s, pad + (by + y0) * s, pad + (bx + x0 + w) * s, pad + (by + y0 + h) * s)

    # Bus drop shadow
    draw.ellipse(b_box(19 - 14, 30.5 - 2.6, 28, 5.2), fill=SHADOW_22)
    # Side mirrors
    draw.rounded_rectangle(b_box(0.5, 10, 3.0, 6.5), radius=1.5 * s, fill=NAVY)
    draw.rounded_rectangle(b_box(34.5, 10, 3.0, 6.5), radius=1.5 * s, fill=NAVY)
    # Wheels
    draw.rounded_rectangle(b_box(6.5, 26.5, 5.5, 4.0), radius=1.8 * s, fill=NAVY)
    draw.rounded_rectangle(b_box(26.0, 26.5, 5.5, 4.0), radius=1.8 * s, fill=NAVY)
    # Main bus body
    draw.rounded_rectangle(b_box(3.5, 2.0, 31.0, 25.5), radius=6.5 * s, fill=NAVY)
    # Terracotta roof vent bar
    draw.rounded_rectangle(b_box(11.0, 0.5, 16.0, 2.4), radius=1.2 * s, fill=TERRACOTTA)
    # Panoramic windshield
    draw.rounded_rectangle(b_box(6.5, 5.5, 25.0, 10.5), radius=2.8 * s, fill=CREAM)
    # Subtle glass glint
    draw.line(
        [tx((bx + 9.0, by + 8.5)), tx((bx + 22.0, by + 8.5))],
        fill=GLASS_TINT,
        width=max(1, int(round(1.5 * s))),
    )
    # Headlights
    draw.ellipse(b_box(9.5 - 2.2, 21.0 - 2.2, 4.4, 4.4), fill=CREAM)
    draw.ellipse(b_box(28.5 - 2.2, 21.0 - 2.2, 4.4, 4.4), fill=CREAM)
    # Front terracotta grille
    draw.rounded_rectangle(b_box(14.5, 19.5, 9.0, 3.0), radius=1.5 * s, fill=TERRACOTTA)

    return img.resize((target_px, target_px), Image.Resampling.LANCZOS)


def _load_font(candidates: list[str], size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in candidates:
        p = Path(path)
        if p.exists():
            return ImageFont.truetype(str(p), size=size)
    return ImageFont.load_default()


def render_horizontal_logo(width: int = 760, height: int = 200, bg_color: tuple[int, int, int, int] | None = None) -> Image.Image:
    scale = 2
    w, h = width * scale, height * scale
    img = Image.new("RGBA", (w, h), bg_color or (0, 0, 0, 0))
    mark = render_logo02_mark(int(h * 0.78))
    img.alpha_composite(mark, (int(w * 0.03), int((h - mark.height) / 2)))

    draw = ImageDraw.Draw(img)
    serif_font = _load_font(
        [r"C:\Windows\Fonts\georgiab.ttf", r"C:\Windows\Fonts\timesbd.ttf"],
        size=int(h * 0.30),
    )
    sub_font = _load_font(
        [r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arialbd.ttf"],
        size=int(h * 0.115),
    )

    text_x = int(w * 0.03) + mark.width + int(w * 0.025)
    title_y = int(h * 0.25)
    p1 = "Sanchari "
    p2 = "Yatra"
    draw.text((text_x, title_y), p1, font=serif_font, fill=NAVY)
    p1_box = draw.textbbox((text_x, title_y), p1, font=serif_font)
    draw.text((p1_box[2], title_y), p2, font=serif_font, fill=TERRACOTTA)

    tagline = "YOUR TRAVEL COMPANION"
    draw.text((text_x + 4, int(h * 0.62)), tagline, font=sub_font, fill=NAVY)

    return img.resize((width, height), Image.Resampling.LANCZOS)


def render_og_image() -> Image.Image:
    img = Image.new("RGBA", (1200, 630), CREAM)
    logo = render_horizontal_logo(width=980, height=260)
    img.alpha_composite(logo, (110, 130))

    draw = ImageDraw.Draw(img)
    sub_font = _load_font(
        [r"C:\Windows\Fonts\segoeui.ttf", r"C:\Windows\Fonts\arial.ttf"],
        size=30,
    )
    draw.text(
        (225, 420),
        "APSRTC Live Bus Tracking  |  Journey Finder  |  Telugu & English",
        font=sub_font,
        fill=(101, 86, 79, 255),
    )
    # Subtle terracotta bottom accent bar
    draw.rectangle((0, 616, 1200, 630), fill=TERRACOTTA)
    return img.convert("RGB")


def main() -> None:
    BRANDING_DIR.mkdir(parents=True, exist_ok=True)

    render_horizontal_logo().save(BRANDING_DIR / "sanchari-yatra-logo.png")
    render_logo02_mark(192, bg_color=CREAM).save(BRANDING_DIR / "sanchari-yatra-icon-192.png")
    render_logo02_mark(512, bg_color=CREAM).save(BRANDING_DIR / "sanchari-yatra-icon-512.png")
    render_logo02_mark(180, bg_color=CREAM).save(PUBLIC_DIR / "apple-touch-icon.png")
    render_og_image().save(PUBLIC_DIR / "og-image.png")

    # Multi-size favicon.ico with transparent margin around the crisp Logo 02 mark
    fav_base = render_logo02_mark(256, bg_color=CREAM)
    fav_base.save(
        PUBLIC_DIR / "favicon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64)],
    )
    print("Generated Logo 02 PNG and ICO assets successfully.")


if __name__ == "__main__":
    main()
