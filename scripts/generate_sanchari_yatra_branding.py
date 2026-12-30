"""Generate Sanchari Yatra (Warm Cream & Terracotta) branding PNG/ICO/WebP assets.

Outputs inside frontend/public/:
- favicon.ico (16x16, 32x32, 48x48)
- apple-touch-icon.png (180x180)
- icon-192x192.png (192x192)
- icon-512x512.png (512x512)
- og-image.png (1200x630)
- images/hero/andhra-landscape.webp (1200x440 daylight countryside scene)
"""

from __future__ import annotations

import math
import subprocess
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "pillow"])
    from PIL import Image, ImageDraw, ImageFont

PUBLIC_DIR = Path(__file__).resolve().parent.parent / "frontend" / "public"
LOGO_NAVY = (6, 38, 84, 255)
LOGO_ORANGE = (183, 53, 11, 255)
LOGO_GREEN = (22, 133, 59, 255)
MAROON = (65, 9, 27, 255)
CLEAR_GLASS = (220, 233, 249, 255)
WHITE = (255, 255, 255, 255)
CREAM_BG = (255, 249, 240, 255)
CREAM_CARD = (255, 250, 243, 255)
PEACH_TINT = (252, 225, 214, 255)
BORDER_WARM = (233, 218, 200, 255)


def draw_pin_icon(size: int, with_backdrop: bool = False) -> Image.Image:
    ss = 4
    s = size * ss
    bg = CREAM_BG if with_backdrop else (0, 0, 0, 0)
    img = Image.new("RGBA", (s, s), bg)
    draw = ImageDraw.Draw(img)

    pad = int(s * 0.07)
    cx = s // 2
    circle_r = int(s * 0.34)
    circle_cy = pad + circle_r

    draw.ellipse(
        [cx - circle_r, circle_cy - circle_r, cx + circle_r, circle_cy + circle_r],
        fill=LOGO_NAVY,
    )
    tip_y = s - pad
    draw.polygon(
        [
            (cx - int(circle_r * 0.88), circle_cy + int(circle_r * 0.42)),
            (cx + int(circle_r * 0.88), circle_cy + int(circle_r * 0.42)),
            (cx, tip_y),
        ],
        fill=LOGO_NAVY,
    )

    bw = int(circle_r * 1.08)
    bh = int(circle_r * 1.02)
    bx0 = cx - bw // 2
    by0 = circle_cy - bh // 2 - int(s * 0.03)
    bx1 = bx0 + bw
    by1 = by0 + bh

    mw = max(4, int(s * 0.035))
    mh = max(8, int(s * 0.085))
    draw.rounded_rectangle(
        [bx0 - mw - 2, by0 + int(bh * 0.25), bx0 - 2, by0 + int(bh * 0.25) + mh],
        radius=mw // 2,
        fill=WHITE,
    )
    draw.rounded_rectangle(
        [bx1 + 2, by0 + int(bh * 0.25), bx1 + mw + 2, by0 + int(bh * 0.25) + mh],
        radius=mw // 2,
        fill=WHITE,
    )

    draw.rounded_rectangle([bx0, by0, bx1, by1], radius=max(6, bw // 5), fill=WHITE)

    ws_pad = max(4, int(bw * 0.12))
    draw.rounded_rectangle(
        [bx0 + ws_pad, by0 + int(bh * 0.13), bx1 - ws_pad, by0 + int(bh * 0.49)],
        radius=max(3, bw // 11),
        fill=CLEAR_GLASS,
        outline=LOGO_NAVY,
        width=max(2, int(s * 0.012)),
    )

    hl_r = max(3, int(bw * 0.09))
    hl_y = by0 + int(bh * 0.72)
    draw.ellipse([bx0 + int(bw * 0.22) - hl_r, hl_y - hl_r, bx0 + int(bw * 0.22) + hl_r, hl_y + hl_r], fill=LOGO_ORANGE)
    draw.ellipse([bx1 - int(bw * 0.22) - hl_r, hl_y - hl_r, bx1 - int(bw * 0.22) + hl_r, hl_y + hl_r], fill=LOGO_ORANGE)

    ww = max(4, int(bw * 0.18))
    wh = max(4, int(bh * 0.13))
    draw.rounded_rectangle([bx0 + int(bw * 0.12), by1 - 2, bx0 + int(bw * 0.12) + ww, by1 + wh], radius=ww // 3, fill=WHITE)
    draw.rounded_rectangle([bx1 - int(bw * 0.12) - ww, by1 - 2, bx1 - int(bw * 0.12), by1 + wh], radius=ww // 3, fill=WHITE)

    arc_pts = []
    for i in range(18):
        t_val = i / 17.0
        px = int(cx - circle_r * 0.44 + circle_r * 0.90 * t_val)
        py = int(by1 + int(s * 0.075) + math.sin(t_val * math.pi) * int(s * 0.036) - t_val * int(s * 0.025))
        arc_pts.append((px, py))
    draw.line(arc_pts, fill=LOGO_GREEN, width=max(3, int(s * 0.036)), joint="curve")
    dx, dy = arc_pts[-1]
    dr = max(4, int(s * 0.045))
    draw.ellipse([dx - dr, dy - dr, dx + dr, dy + dr], fill=LOGO_GREEN, outline=WHITE, width=max(2, int(s * 0.015)))

    return img.resize((size, size), Image.Resampling.LANCZOS)


def create_og_image() -> Image.Image:
    w, h = 1200, 630
    img = Image.new("RGBA", (w, h), CREAM_BG)
    draw = ImageDraw.Draw(img)

    draw.rectangle([0, 0, w, 14], fill=LOGO_ORANGE)
    draw.rounded_rectangle([64, 72, w - 64, h - 72], radius=32, fill=CREAM_CARD, outline=BORDER_WARM, width=3)

    pin = draw_pin_icon(220, with_backdrop=False)
    img.paste(pin, (120, 200), pin)

    try:
        font_lg = ImageFont.truetype("georgiab.ttf", 74)
        font_md = ImageFont.truetype("arial.ttf", 34)
        font_sm = ImageFont.truetype("arialbd.ttf", 26)
    except Exception:
        font_lg = ImageFont.load_default()
        font_md = ImageFont.load_default()
        font_sm = ImageFont.load_default()

    draw.text((370, 205), "Sanchari ", font=font_lg, fill=LOGO_NAVY)
    s_box = draw.textbbox((370, 205), "Sanchari ", font=font_lg)
    draw.text((s_box[2], 205), "Yatra", font=font_lg, fill=LOGO_ORANGE)

    draw.text((372, 310), "APSRTC Live Bus Tracking & Journey Finder", font=font_md, fill=MAROON)
    draw.rounded_rectangle([372, 382, 815, 442], radius=16, fill=PEACH_TINT)
    draw.text((398, 398), "Your Travel Companion · Andhra Pradesh", font=font_sm, fill=LOGO_ORANGE)

    return img.convert("RGB")


def create_andhra_hero_webp() -> Image.Image:
    w, h = 1200, 440
    img = Image.new("RGBA", (w, h), (252, 233, 210, 255))
    draw = ImageDraw.Draw(img)

    # Warm sunlit Andhra sky fading into light cream
    for y in range(h):
        frac = y / h
        r = int(252 + (255 - 252) * frac)
        g = int(234 + (249 - 234) * frac)
        b = int(208 + (240 - 208) * frac)
        draw.line([(0, y), (w, y)], fill=(r, g, b, 255))

    # Distant green-tinted Eastern Ghats hills
    hill1 = [(0, 295), (140, 225), (320, 260), (540, 208), (780, 240), (990, 195), (1200, 245), (1200, 440), (0, 440)]
    draw.polygon(hill1, fill=(199, 223, 184, 255))
    hill2 = [(0, 325), (220, 265), (470, 298), (750, 258), (1040, 288), (1200, 268), (1200, 440), (0, 440)]
    draw.polygon(hill2, fill=(220, 232, 200, 255))

    # Agricultural green paddy fields
    draw.rectangle([0, 315, w, h], fill=(196, 222, 160, 255))
    draw.polygon([(0, 355), (390, 330), (840, 358), (1200, 335), (1200, h), (0, h)], fill=(176, 210, 144, 255))

    # Countryside highway
    draw.polygon([(0, 405), (480, 362), (1200, 320), (1200, 378), (520, 405), (0, 440)], fill=(87, 78, 74, 255))
    for i in range(18):
        x0 = i * 72
        y0 = int(418 - x0 * 0.058)
        draw.line([(x0, y0), (x0 + 36, y0 - 2)], fill=CREAM_BG, width=4)

    # Coconut palms on right leaving upper-left open for maroon serif headline
    draw.line([(1060, 335), (1070, 195)], fill=(120, 53, 15, 255), width=9)
    for ang in (-2.5, -1.6, -0.7, 0.2):
        fx = int(1070 + math.cos(ang) * 58)
        fy = int(195 + math.sin(ang) * 34)
        draw.line([(1070, 195), (fx, fy)], fill=LOGO_GREEN, width=7)

    # Green and yellow APSRTC Palle Velugu bus travelling on road
    bx, by = 760, 282
    draw.rounded_rectangle([bx, by, bx + 165, by + 62], radius=10, fill=WHITE, outline=(21, 128, 61, 255), width=3)
    draw.rounded_rectangle([bx, by + 29, bx + 165, by + 59], radius=6, fill=LOGO_GREEN)
    draw.rectangle([bx + 4, by + 33, bx + 161, by + 40], fill=(250, 204, 21, 255))
    for idx in range(4):
        wx = bx + 13 + idx * 36
        draw.rounded_rectangle([wx, by + 7, wx + 27, by + 24], radius=4, fill=LOGO_NAVY)
    draw.ellipse([bx + 26, by + 51, bx + 48, by + 73], fill=MAROON, outline=WHITE, width=3)
    draw.ellipse([bx + 116, by + 51, bx + 138, by + 73], fill=MAROON, outline=WHITE, width=3)

    return img.convert("RGB")


def main() -> None:
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    hero_dir = PUBLIC_DIR / "images" / "hero"
    hero_dir.mkdir(parents=True, exist_ok=True)

    icon_180 = draw_pin_icon(180, with_backdrop=True)
    icon_192 = draw_pin_icon(192, with_backdrop=True)
    icon_512 = draw_pin_icon(512, with_backdrop=True)
    icon_48 = draw_pin_icon(48, with_backdrop=False)
    icon_32 = draw_pin_icon(32, with_backdrop=False)
    icon_16 = draw_pin_icon(16, with_backdrop=False)

    icon_180.save(PUBLIC_DIR / "apple-touch-icon.png", format="PNG")
    icon_192.save(PUBLIC_DIR / "icon-192x192.png", format="PNG")
    icon_512.save(PUBLIC_DIR / "icon-512x512.png", format="PNG")
    icon_48.save(
        PUBLIC_DIR / "favicon.ico",
        format="ICO",
        append_images=[icon_32, icon_16],
        sizes=[(48, 48), (32, 32), (16, 16)],
    )

    create_og_image().save(PUBLIC_DIR / "og-image.png", format="PNG")
    create_andhra_hero_webp().save(hero_dir / "andhra-landscape.webp", format="WEBP", quality=90)
    print(f"Generated Sanchari Yatra cream/terracotta branding inside {PUBLIC_DIR}")


if __name__ == "__main__":
    main()
