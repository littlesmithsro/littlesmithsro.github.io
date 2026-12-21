#!/usr/bin/env python3
"""Generate Počítajko app icons (192, 512, maskable 512, apple-touch-icon 180).

Uses only Pillow + a system font; re-run after changing the visual style:
    python3 scripts/make_icons.py
"""
from __future__ import annotations

import math
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "icons")

FONT_CANDIDATES = [
    "/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/Library/Fonts/Arial Rounded Bold.ttf",
]

TOP = (103, 210, 255)      # sky blue
BOTTOM = (255, 207, 92)    # sunny yellow
CARD = (255, 255, 255)
INK = (43, 58, 103)
ORANGE = (255, 154, 46)
PINK = (255, 123, 156)


def load_font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size=size)


def gradient(size: int) -> Image.Image:
    img = Image.new("RGB", (size, size), TOP)
    draw = ImageDraw.Draw(img)
    for y in range(size):
        t = y / max(1, size - 1)
        c = tuple(int(TOP[i] * (1 - t) + BOTTOM[i] * t) for i in range(3))
        draw.line([(0, y), (size, y)], fill=c)
    return img


def star(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, fill) -> None:
    pts = []
    for i in range(10):
        ang = -math.pi / 2 + i * math.pi / 5
        rad = r if i % 2 == 0 else r * 0.45
        pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
    draw.polygon(pts, fill=fill)


def make_icon(size: int, path: str, card_scale: float = 0.72, radius_ratio: float = 0.22) -> None:
    img = gradient(size)
    draw = ImageDraw.Draw(img)

    card_w = size * card_scale
    card_h = card_w * 0.78
    cx, cy = size / 2, size / 2
    left, top = cx - card_w / 2, cy - card_h / 2
    radius = card_w * radius_ratio

    # soft drop shadow under the card
    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow)
    off = size * 0.025
    sdraw.rounded_rectangle(
        [left, top + off, left + card_w, top + card_h + off],
        radius=radius,
        fill=(43, 58, 103, 70),
    )
    img = Image.alpha_composite(img.convert("RGBA"), shadow).convert("RGB")
    draw = ImageDraw.Draw(img)

    draw.rounded_rectangle([left, top, left + card_w, top + card_h], radius=radius, fill=CARD)

    # "1+2" big and friendly
    font = load_font(int(card_h * 0.50))
    text = "1+2"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = cx - tw / 2 - bbox[0]
    ty = cy - th / 2 - bbox[1]
    # little orange underline swoosh below the text
    draw.rounded_rectangle(
        [left + card_w * 0.2, top + card_h * 0.78, left + card_w * 0.8, top + card_h * 0.78 + size * 0.022],
        radius=size * 0.02,
        fill=ORANGE,
    )
    draw.text((tx, ty), text, font=font, fill=INK)

    # decorative stars on the gradient corners
    star(draw, size * 0.14, size * 0.16, size * 0.055, (255, 255, 255))
    star(draw, size * 0.87, size * 0.84, size * 0.045, (255, 255, 255))
    star(draw, size * 0.86, size * 0.15, size * 0.03, PINK)

    img.save(path, "PNG")
    print(f"wrote {path} ({size}x{size})")


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    make_icon(512, os.path.join(OUT, "icon-512.png"), card_scale=0.74)
    make_icon(192, os.path.join(OUT, "icon-192.png"), card_scale=0.74)
    make_icon(512, os.path.join(OUT, "icon-maskable-512.png"), card_scale=0.60)
    make_icon(180, os.path.join(OUT, "apple-touch-icon.png"), card_scale=0.74)


if __name__ == "__main__":
    main()
