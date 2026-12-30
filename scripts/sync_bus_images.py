"""Download and optimize genuine Wikimedia Commons CC-licensed APSRTC bus photos as WebP.

Queries the official Wikimedia Commons MediaWiki API (imageinfo, iiurlwidth=800) so
exact verified thumb/original URLs resolve reliably with zero 404 guessing.

Usage:
    python scripts/sync_bus_images.py
"""

from __future__ import annotations

import io
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

try:
    from PIL import Image, ImageOps
except ImportError:
    print("Pillow not found. Installing pillow...", file=sys.stderr)
    import subprocess

    subprocess.check_call([sys.executable, "-m", "pip", "install", "pillow"])
    from PIL import Image, ImageOps

OUTPUT_DIR = Path(__file__).resolve().parent.parent / "frontend" / "public" / "images" / "buses"
USER_AGENT = "BusVerse/2.0 (https://bus-verse.vercel.app/; APSRTC ODbL transit tracker)"
MAX_WIDTH = 720
WEBP_QUALITY = 84

# Strictly verified genuine APSRTC photographs from Wikimedia Commons (no stock/AI/private photos).
# Note: Night Rider has 0 verified APSRTC files on Wikimedia Commons and maps to default.webp.
COMMONS_FILES: list[tuple[str, str]] = [
    ("palle-velugu.webp", "File:Srikalahasti_Palle_Velugu_bus_at_Tirupati_bus_station_08.jpg"),
    ("express.webp", "File:Chennai_Express_bus_at_Tirupati_bus_station_03.jpg"),
    ("ultra-deluxe.webp", "File:APSRTC_Ultra_Deluxe_bus.jpg"),
    ("super-luxury.webp", "File:Super_Luxury_bus_at_Tirupati_bus_station_10.jpg"),
    ("indra.webp", "File:APSRTC_INDRA_AC_Service_Kurnool_Depot_to_Tirupati.jpg"),
    ("garuda.webp", "File:Kakinada-Banglore_GARUDA_Bus_at_KR_Puram.jpg"),
    ("garuda-plus.webp", "File:Garuda_Plus_-_Mercedes_Benz_-_A.jpg"),
    ("amaravathi.webp", "File:APSRTC_Amaravati_bus_at_Vijayawada_Bus_Station_1.jpg"),
    ("metro-express.webp", "File:APSRTC'S_JnNURM_2_AL_SLF_MetroExpress.jpg"),
    ("city-ordinary.webp", "File:APSRTC_55T_City_Ordinary_bus.jpg"),
    ("default.webp", "File:Buses_at_the_Anantapuram_APSRTC_Bus_Station.png"),
    ("vennela.webp", "File:APSRTC_Vennela_AC_Service_Tirupati_Depot_to_B_H_E_L.jpg"),
    ("dolphin-cruise.webp", "File:Pulivendula_Depot_DOLPHIN_CRUISE_Service.jpg"),
    ("green-metro.webp", "File:APSRTC_Green_Metro_AC_corner_view.jpg"),
    ("sapthagiri-express.webp", "File:Sapthagiri_Express_bus_at_Tirupati_bus_station_13.jpg"),
]


def resolve_commons_image_url(file_title: str) -> str | None:
    params = urllib.parse.urlencode(
        {
            "action": "query",
            "titles": file_title,
            "prop": "imageinfo",
            "iiprop": "url",
            "iiurlwidth": "800",
            "format": "json",
        }
    )
    api_url = f"https://commons.wikimedia.org/w/api.php?{params}"
    req = urllib.request.Request(api_url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=20) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    pages = payload.get("query", {}).get("pages", {})
    for page in pages.values():
        info = page.get("imageinfo")
        if isinstance(info, list) and info:
            return info[0].get("thumburl") or info[0].get("url")
    return None


def fetch_and_convert(filename: str, file_title: str) -> bool:
    target = OUTPUT_DIR / filename
    try:
        image_url = resolve_commons_image_url(file_title)
        if not image_url:
            print(f"[MISS] {filename}: Could not resolve {file_title}")
            return False

        req = urllib.request.Request(image_url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=25) as resp:
            if resp.status != 200:
                print(f"[WARN] {filename}: HTTP {resp.status} for {image_url}")
                return False
            raw = resp.read()

        with Image.open(io.BytesIO(raw)) as img:
            normalized = ImageOps.exif_transpose(img).convert("RGB")
            w, h = normalized.size
            if w > MAX_WIDTH:
                new_h = max(1, round((h * MAX_WIDTH) / w))
                normalized = normalized.resize((MAX_WIDTH, new_h), Image.Resampling.LANCZOS)
            normalized.save(target, format="WEBP", quality=WEBP_QUALITY, method=6)
            kb = os.path.getsize(target) / 1024.0
            print(f"[OK] {filename:24s} ({normalized.size[0]}x{normalized.size[1]}, {kb:5.1f} KB) <- {file_title}")
        return True
    except Exception as exc:
        print(f"[WARN] {filename}: {exc}")
        return False


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    ok_count = 0
    for filename, file_title in COMMONS_FILES:
        if fetch_and_convert(filename, file_title):
            ok_count += 1
        time.sleep(0.25)
    print(f"\nSynced {ok_count}/{len(COMMONS_FILES)} APSRTC WebP bus photographs into {OUTPUT_DIR}")


if __name__ == "__main__":
    main()
