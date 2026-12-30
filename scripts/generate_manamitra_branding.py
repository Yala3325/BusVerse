"""Generate crisp raster ManaMitra branding assets from the brand pin specification.

Outputs inside frontend/public/:
- favicon.ico (16x16, 32x32, 48x48)
- apple-touch-icon.png (180x180)
- icon-192x192.png (192x192)
- icon-512x512.png (512x512)
- og-image.png (1200x630)
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "pillow"])
    from PIL import Image, ImageDraw, ImageFont

PUBLIC_DIR = Path(__file__).resolve().parent.parent / "frontend" / "public"
PRIMARY_BLUE = (0, 69, 238, 255)
DARK_NAVY = (8, 23, 51, 255)
WHITE = (255, 255, 255, 255)
LIGHT_BLUE = (234, 243, 255, 255)
BG_LIGHT = (248, 250, 252, 255)


def draw_pin_icon(size: int, with_backdrop: bool = False) -> Image.Image:
    # Draw at 4x supersampling for clean anti-aliased edges
    ss = 4
    s = size * ss
    bg = BG_LIGHT if with_backdrop else (0, 0, 0, 0)
    img = Image.new("RGBA", (s, s), bg)
    draw = ImageDraw.Draw(img)

    pad = int(s * 0.08)
    cx = s // 2
    circle_r = int(s * 0.34)
    circle_cy = pad + circle_r

    # Pin circular head + tapered pointer tip
    draw.ellipse(
        [cx - circle_r, circle_cy - circle_r, cx + circle_r, circle_cy + circle_r],
        fill=PRIMARY_BLUE,
    )
    tip_y = s - pad
    draw.polygon(
        [
            (cx - int(circle_r * 0.88), circle_cy + int(circle_r * 0.42)),
            (cx + int(circle_r * 0.88), circle_cy + int(circle_r * 0.42)),
            (cx, tip_y),
        ],
        fill=PRIMARY_BLUE,
    )

    # White front-facing bus inside pin
    bw = int(circle_r * 1.1)
    bh = int(circle_r * 1.06)
    bx0 = cx - bw // 2
    by0 = circle_cy - bh // 2 - int(s * 0.015)
    bx1 = bx0 + bw
    by1 = by0 + bh

    # Wing mirrors
    mw = max(4, int(s * 0.036))
    mh = max(8, int(s * 0.09))
    draw.rounded_rectangle([bx0 - mw - 2, by0 + int(bh * 0.25), bx0 - 2, by0 + int(bh * 0.25) + mh], radius=mw // 2, fill=WHITE)
    draw.rounded_rectangle([bx1 + 2, by0 + int(bh * 0.25), bx1 + mw + 2, by0 + int(bh * 0.25) + mh], radius=mw // 2, fill=WHITE)

    # Main bus body
    draw.rounded_rectangle([bx0, by0, bx1, by1], radius=max(6, bw // 5), fill=WHITE)

    # Windshield
    ws_pad = max(4, int(bw * 0.12))
    draw.rounded_rectangle(
        [bx0 + ws_pad, by0 + int(bh * 0.14), bx1 - ws_pad, by0 + int(bh * 0.50)],
        radius=max(3, bw // 11),
        fill=DARK_NAVY,
    )

    # Headlights
    hl_r = max(3, int(bw * 0.095))
    hl_y = by0 + int(bh * 0.72)
    draw.ellipse([bx0 + int(bw * 0.22) - hl_r, hl_y - hl_r, bx0 + int(bw * 0.22) + hl_r, hl_y + hl_r], fill=PRIMARY_BLUE)
    draw.ellipse([bx1 - int(bw * 0.22) - hl_r, hl_y - hl_r, bx1 - int(bw * 0.22) + hl_r, hl_y + hl_r], fill=PRIMARY_BLUE)

    # Wheels
    ww = max(4, int(bw * 0.18))
    wh = max(4, int(bh * 0.14))
    draw.rounded_rectangle([bx0 + int(bw * 0.12), by1 - 2, bx0 + int(bw * 0.12) + ww, by1 + wh], radius=ww // 3, fill=WHITE)
    draw.rounded_rectangle([bx1 - int(bw * 0.12) - ww, by1 - 2, bx1 - int(bw * 0.12), by1 + wh], radius=ww // 3, fill=WHITE)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def create_og_image() -> Image.Image:
    w, h = 1200, 630
    img = Image.new("RGBA", (w, h), BG_LIGHT)
    draw = ImageDraw.Draw(img)

    # Crisp subtle header accent & light-blue bottom wave tint
    draw.rectangle([0, 0, w, 14], fill=PRIMARY_BLUE)
    draw.rounded_rectangle([64, 72, w - 64, h - 72], radius=32, fill=WHITE, outline=(220, 227, 237, 255), width=3)

    pin = draw_pin_icon(220, with_backdrop=False)
    img.paste(pin, (130, 200), pin)

    try:
        font_lg = ImageFont.truetype("arialbd.ttf", 84)
        font_md = ImageFont.truetype("arial.ttf", 34)
        font_sm = ImageFont.truetype("arialbd.ttf", 26)
    except Exception:
        font_lg = ImageFont.load_default()
        font_md = ImageFont.load_default()
        font_sm = ImageFont.load_default()

    draw.text((390, 205), "Mana", font=font_lg, fill=DARK_NAVY)
    mana_box = draw.textbbox((390, 205), "Mana", font=font_lg)
    draw.text((mana_box[2] + 2, 205), "Mitra", font=font_lg, fill=PRIMARY_BLUE)

    draw.text((392, 315), "APSRTC Live Bus Tracking & Journey Finder", font=font_md, fill=(37, 56, 88, 255))
    draw.rounded_rectangle([392, 385, 760, 442], radius=16, fill=LIGHT_BLUE)
    draw.text((418, 399), "Your Travel Companion · Andhra Pradesh", font=font_sm, fill=PRIMARY_BLUE)

    return img.convert("RGB")


def main() -> None:
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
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

    og = create_og_image()
    og.save(PUBLIC_DIR / "og-image.png", format="PNG", optimize=True)
    print(f"[OK] Generated ManaMitra raster branding assets inside {PUBLIC_DIR}")


if __name__ == "__main__":
    main()
