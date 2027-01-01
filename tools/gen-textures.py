#!/usr/bin/env python3
"""Procedurally generate every texture under public/ (no third-party images).

Usage: python tools/gen-textures.py [out_dir]
Deterministic: fixed seed, so re-running produces identical files.
"""
import os
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "public")
os.makedirs(OUT, exist_ok=True)
RNG = np.random.default_rng(20261217)


def smooth_noise(size, sigma, rng=RNG):
    a = rng.normal(0.0, 1.0, (size, size))
    img = Image.fromarray(((a - a.min()) / (a.max() - a.min()) * 255).astype(np.uint8))
    img = img.filter(ImageFilter.GaussianBlur(sigma))
    arr = np.asarray(img, dtype=np.float32) / 255.0
    return (arr - arr.mean()) / (arr.std() + 1e-6)


def shade(base, n, strength=18.0):
    rgb = np.zeros((n.shape[0], n.shape[1], 3), dtype=np.float32)
    for c in range(3):
        rgb[..., c] = base[c] + n * strength
    return np.clip(rgb, 0, 255).astype(np.uint8)


def save_jpg(name, arr, quality=88):
    Image.fromarray(arr, "RGB").save(os.path.join(OUT, name), quality=quality)


def save_webp(name, arr, quality=86):
    Image.fromarray(arr, "RGB").save(os.path.join(OUT, name), quality=quality)


def bricks(size, mortar, brick, rows, cols, seed=0):
    rng = np.random.default_rng(100 + seed)
    img = Image.new("RGB", (size, size), mortar)
    d = ImageDraw.Draw(img)
    bh = size // rows
    bw = size // cols
    gap = max(3, size // 180)
    for r in range(rows):
        off = (bw // 2) if r % 2 else 0
        for c in range(-1, cols + 1):
            x0 = c * bw + off + gap
            y0 = r * bh + gap
            x1 = x0 + bw - gap
            y1 = y0 + bh - gap
            k = 0.82 + 0.36 * rng.random()
            col = tuple(int(min(255, v * k)) for v in brick)
            d.rectangle([x0, y0, x1, y1], fill=col)
    arr = np.asarray(img, dtype=np.float32)
    n = smooth_noise(size, 1.2)
    fine = rng.normal(0, 1, (size, size))
    return np.clip(arr + (n * 10 + fine * 6)[..., None], 0, 255).astype(np.uint8)


def flat(size, color, strength=16, sigma=2.0, lines=None, ribbed=0):
    n = smooth_noise(size, sigma) * 0.6 + smooth_noise(size, 8.0) * 0.4
    arr = shade(color, n, strength)
    if lines:
        step, alpha = lines
        for y in range(0, size, step):
            arr[y : y + max(1, size // 256), :, :] = (
                arr[y : y + max(1, size // 256), :, :] * (1 - alpha)
            )
    if ribbed:
        for x in range(0, size, ribbed):
            arr[:, x : x + 2, :] = (arr[:, x : x + 2, :] * 0.78).astype(np.uint8)
    return arr


def blocks(size, base, mortar, rows, cols, jitter=0.25, seed=0):
    rng = np.random.default_rng(300 + seed)
    img = Image.new("RGB", (size, size), mortar)
    d = ImageDraw.Draw(img)
    bh = size // rows
    bw = size // cols
    for r in range(rows):
        off = (bw // 2) if r % 2 else 0
        for c in range(-1, cols + 1):
            jx = int((rng.random() - 0.5) * bw * jitter)
            jy = int((rng.random() - 0.5) * bh * jitter)
            x0 = c * bw + off + jx + 3
            y0 = r * bh + jy + 3
            x1 = x0 + bw - 6
            y1 = y0 + bh - 6
            k = 0.8 + 0.4 * rng.random()
            col = tuple(int(min(255, v * k)) for v in base)
            d.rounded_rectangle([x0, y0, x1, y1], radius=6, fill=col)
    arr = np.asarray(img, dtype=np.float32)
    n = smooth_noise(size, 1.6)
    return np.clip(arr + (n * 12)[..., None], 0, 255).astype(np.uint8)


def speckle(size, base, strength=26, seed=0):
    rng = np.random.default_rng(500 + seed)
    arr = np.zeros((size, size, 3), dtype=np.float32)
    for c in range(3):
        arr[..., c] = base[c]
    n = smooth_noise(size, 1.0) * 0.5 + rng.normal(0, 1, (size, size)) * 0.8
    arr += n[..., None] * strength
    return np.clip(arr, 0, 255).astype(np.uint8)


def facade(size, wall, glass, cols, rows, seed=0, sill=True):
    rng = np.random.default_rng(700 + seed)
    img = Image.new("RGB", (size, size), wall)
    d = ImageDraw.Draw(img)
    cw = size // cols
    ch = size // rows
    wm = max(4, cw // 5)
    hm = max(4, ch // 4)
    for r in range(rows):
        for c in range(cols):
            x0 = c * cw + wm
            y0 = r * ch + hm
            x1 = x0 + cw - 2 * wm
            y1 = y0 + ch - 2 * hm
            k = 0.75 + 0.5 * rng.random()
            col = tuple(int(min(255, v * k)) for v in glass)
            d.rectangle([x0, y0, x1, y1], fill=col)
            if sill:
                d.rectangle([x0 - 2, y1 + 2, x1 + 2, y1 + max(3, hm // 3)], fill=tuple(int(v * 0.9) for v in wall))
            # window mullion
            mx = (x0 + x1) // 2
            d.line([(mx, y0), (mx, y1)], fill=tuple(int(v * 0.7) for v in wall), width=max(1, cw // 40))
    arr = np.asarray(img, dtype=np.float32)
    n = smooth_noise(size, 1.4)
    return np.clip(arr + (n * 9)[..., None], 0, 255).astype(np.uint8)


def sign_atlas(w, h, cols, rows, seed, palette, vertical=False):
    rng = np.random.default_rng(900 + seed)
    img = Image.new("RGB", (w, h), (14, 16, 24))
    d = ImageDraw.Draw(img)
    cw = w / cols
    ch = h / rows
    for r in range(rows):
        for c in range(cols):
            x0, y0 = int(c * cw) + 4, int(r * ch) + 4
            x1, y1 = int((c + 1) * cw) - 4, int((r + 1) * ch) - 4
            if rng.random() < 0.18:
                continue
            bg = palette[int(rng.integers(0, len(palette)))]
            bg = tuple(int(v * (0.25 + 0.2 * rng.random())) for v in bg)
            d.rectangle([x0, y0, x1, y1], fill=bg)
            fg = palette[int(rng.integers(0, len(palette)))]
            fg = tuple(min(255, int(v * (0.9 + 0.3 * rng.random()))) for v in fg)
            # glyph-like blocks
            if vertical:
                n = max(2, (y1 - y0) // 40)
                for i in range(n):
                    gy = y0 + 8 + i * ((y1 - y0 - 16) // n)
                    gh = max(6, ((y1 - y0 - 16) // n) - 6)
                    gx = x0 + 8 + int(rng.random() * 6)
                    d.rectangle([gx, gy, x1 - 8 - int(rng.random() * 6), gy + gh], fill=fg)
            else:
                n = max(2, (y1 - y0) // 34)
                for i in range(n):
                    gy = y0 + 8 + i * ((y1 - y0 - 16) // n)
                    gh = max(6, ((y1 - y0 - 16) // n) - 6)
                    gx = x0 + 8
                    while gx < x1 - 16:
                        gw = int(6 + rng.random() * (x1 - x0) * 0.35)
                        gw = min(gw, x1 - 8 - gx)
                        if gw <= 2:
                            break
                        if rng.random() < 0.8:
                            d.rectangle([gx, gy, gx + gw, gy + gh], fill=fg)
                        gx += gw + 5
    # glow pass
    glow = img.filter(ImageFilter.GaussianBlur(6))
    arr = np.asarray(img, dtype=np.float32) * 0.82 + np.asarray(glow, dtype=np.float32) * 0.35
    return np.clip(arr, 0, 255).astype(np.uint8)


NEON = [(255, 60, 120), (60, 200, 255), (255, 200, 60), (120, 255, 160), (200, 120, 255), (255, 120, 60)]
TOKYO = [(255, 220, 90), (255, 90, 90), (90, 200, 255), (240, 240, 255), (255, 150, 40), (120, 255, 200)]

S = 768
save_jpg("brick.jpg", bricks(S, (176, 168, 156), (156, 86, 62), 12, 6, seed=1))
save_jpg("redbrick.jpg", bricks(S, (150, 140, 130), (132, 62, 48), 16, 8, seed=2))
save_jpg("concrete.jpg", flat(S, (150, 150, 148), strength=20, sigma=2.4, lines=(192, 0.06)))
save_jpg("stucco.jpg", flat(S, (196, 186, 170), strength=18, sigma=1.2))
save_jpg("clay.jpg", flat(S, (170, 110, 78), strength=20, sigma=2.0))
save_jpg("membrane.jpg", flat(S, (86, 90, 98), strength=14, sigma=3.0, lines=(128, 0.18)))
save_jpg("zinc.jpg", flat(S, (140, 150, 162), strength=12, sigma=2.2, ribbed=32))
save_jpg("stone.jpg", blocks(S, (150, 146, 138), (96, 94, 90), 8, 5, jitter=0.3, seed=3))
save_jpg("gravel.jpg", speckle(S, (128, 124, 116), strength=30, seed=4))
save_jpg("paving.jpg", blocks(S, (140, 136, 130), (92, 90, 86), 6, 6, jitter=0.08, seed=5))
save_jpg("tile.jpg", blocks(S, (206, 202, 196), (150, 148, 144), 8, 8, jitter=0.04, seed=6))
save_jpg("ash.jpg", speckle(S, (72, 66, 60), strength=22, seed=7))
save_jpg("apt.jpg", facade(S, (176, 166, 150), (84, 116, 146), 6, 9, seed=8))
save_jpg("loft.jpg", facade(S, (140, 132, 124), (72, 96, 122), 4, 6, seed=9))
save_jpg("tower.jpg", facade(S, (110, 122, 138), (70, 110, 150), 8, 14, seed=10))
save_jpg("seaview.jpg", facade(S, (168, 180, 190), (86, 130, 168), 6, 10, seed=11))
save_jpg("avenue.jpg", facade(1024, (150, 142, 130), (78, 100, 128), 8, 8, seed=12), quality=86)

save_webp("neon-screens.webp", sign_atlas(1254, 1254, 4, 4, seed=13, palette=NEON))
save_webp("neon-type.webp", sign_atlas(2048, 1536, 8, 6, seed=14, palette=NEON))
save_webp("neon-tall.webp", sign_atlas(1774, 887, 8, 2, seed=15, palette=NEON, vertical=True))
save_webp("tokyo-type.webp", sign_atlas(2048, 1024, 8, 4, seed=16, palette=TOKYO))
save_webp("tokyo-banners.webp", sign_atlas(887, 1774, 2, 6, seed=17, palette=TOKYO, vertical=True))
save_webp("tokyo-screens.webp", sign_atlas(1254, 1254, 4, 4, seed=18, palette=TOKYO))

print("generated 23 textures ->", os.path.abspath(OUT))
