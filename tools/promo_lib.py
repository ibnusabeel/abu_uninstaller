
# -*- coding: utf-8 -*-
"""Shared rendering primitives for the ABU Uninstaller promo set."""
import os, json, math, random, subprocess, tempfile
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = r"C:\Users\ibnus\code\uninstaller"
OUT = os.path.join(ROOT, "promo")
TH_DIR = os.path.join(OUT, "_th")
for p in (OUT, TH_DIR):
    os.makedirs(p, exist_ok=True)

FONTS = r"C:\Windows\Fonts"
MONO = os.path.join(FONTS, "CascadiaMono.ttf")
MONO_B = os.path.join(FONTS, "consolab.ttf")
DISP = os.path.join(FONTS, "bahnschrift.ttf")
UIB = os.path.join(FONTS, "segoeuib.ttf")
UI = os.path.join(FONTS, "segoeui.ttf")
UIL = os.path.join(FONTS, "segoeuil.ttf")

BG      = (5, 7, 11)
INK     = (232, 240, 248)
DIM     = (110, 126, 143)
FAINT   = (62, 76, 90)
GREEN   = (0, 229, 160)
RED     = (255, 84, 56)
CYAN    = (70, 200, 255)
AMBER   = (255, 176, 32)

_fc = {}
def font(path, size):
    key = (path, int(size))
    if key not in _fc:
        _fc[key] = ImageFont.truetype(path, int(size))
    return _fc[key]

def tw(d, s, f, spacing=0.0):
    if not s:
        return 0.0
    if spacing:
        return sum(d.textlength(ch, font=f) + spacing for ch in s) - spacing
    return d.textlength(s, font=f)

def text(d, xy, s, f, fill, spacing=0.0, anchor="la"):
    x, y = xy
    if spacing:
        for ch in s:
            d.text((x, y), ch, font=f, fill=fill, anchor=anchor)
            x += d.textlength(ch, font=f) + spacing
        return x
    d.text((x, y), s, font=f, fill=fill, anchor=anchor)
    return x + d.textlength(s, font=f)

def L(img):
    return Image.new("RGBA", img.size, (0, 0, 0, 0))

def comp(img, lay, blur=0):
    if blur:
        lay = lay.filter(ImageFilter.GaussianBlur(blur))
    img.alpha_composite(lay)
    return img

def glow_text(img, xy, s, f, fill, spacing=0.0, radius=16, strength=0.8, anchor="la"):
    lay = L(img)
    text(ImageDraw.Draw(lay), xy, s, f, tuple(fill) + (255,), spacing, anchor)
    comp(img, lay, blur=radius) if False else None
    bloom = lay.filter(ImageFilter.GaussianBlur(radius))
    bloom.putalpha(bloom.getchannel("A").point(lambda v: int(v * strength)))
    img.alpha_composite(bloom)
    img.alpha_composite(lay)

def rounded(img, box, radius, fill=None, outline=None, width=1):
    lay = L(img)
    d = ImageDraw.Draw(lay)
    d.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)
    img.alpha_composite(lay)

def line(img, pts, fill, width=1):
    lay = L(img)
    ImageDraw.Draw(lay).line(pts, fill=fill, width=width)
    img.alpha_composite(lay)

def backdrop(w, h, seed=7, grid=True, glow=True):
    col = Image.new("RGBA", (1, h))
    cp = col.load()
    for y in range(h):
        t = y / max(1, h - 1)
        cp[0, y] = (int(6 + 9 * (1 - t) ** 2), int(8 + 14 * (1 - t) ** 2),
                    int(13 + 24 * (1 - t) ** 2), 255)
    img = col.resize((w, h), Image.NEAREST)
    if grid:
        lay = L(img); d = ImageDraw.Draw(lay)
        step = 48
        for x in range(0, w, step):
            d.line([(x, 0), (x, h)], fill=(28, 46, 58, 34), width=1)
        for y in range(0, h, step):
            d.line([(0, y), (w, y)], fill=(28, 46, 58, 46 if y % (step * 4) == 0 else 24), width=1)
        img.alpha_composite(lay)
    if glow:
        for (cx, cy, rad, col) in [(int(w * 0.86), int(h * 0.10), int(w * 0.46), (0, 229, 160, 44)),
                                   (int(w * 0.02), int(h * 1.00), int(w * 0.42), (70, 200, 255, 26))]:
            lay = L(img); d = ImageDraw.Draw(lay)
            d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=col)
            img.alpha_composite(lay.filter(ImageFilter.GaussianBlur(rad * 0.55)))
    vig = Image.new("L", (w, h), 0)
    ImageDraw.Draw(vig).ellipse([-int(w * 0.22), -int(h * 0.32), int(w * 1.22), int(h * 1.32)], fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(int(min(w, h) * 0.15)))
    dark = Image.new("RGBA", (w, h), (0, 0, 0, 255))
    img = Image.composite(img, dark, vig)
    lay = L(img); d = ImageDraw.Draw(lay)
    for y in range(0, h, 3):
        d.line([(0, y), (w, y)], fill=(0, 0, 0, 24), width=1)
    img.alpha_composite(lay)
    rnd = random.Random(seed)
    nw, nh = max(1, w // 3), max(1, h // 3)
    noise = Image.new("L", (nw, nh))
    noise.putdata([rnd.randint(0, 255) for _ in range(nw * nh)])
    noise = noise.resize((w, h), Image.BILINEAR).filter(ImageFilter.GaussianBlur(0.4))
    grain = Image.new("RGBA", (w, h), (255, 255, 255, 0))
    grain.putalpha(noise.point(lambda v: int(v * 0.04)))
    img.alpha_composite(grain)
    return img

def brackets(img, color=(0, 229, 160, 90), inset=28, corner=26, box_line=(255, 255, 255, 14)):
    w, h = img.size
    x0, y0, x1, y1 = inset, inset, w - inset, h - inset
    lay = L(img); d = ImageDraw.Draw(lay)
    d.rectangle([x0, y0, x1, y1], outline=box_line, width=1)
    for (cx, cy, dx, dy) in [(x0, y0, 1, 1), (x1, y0, -1, 1), (x0, y1, 1, -1), (x1, y1, -1, -1)]:
        d.line([(cx, cy), (cx + dx * corner, cy)], fill=color, width=2)
        d.line([(cx, cy), (cx, cy + dy * corner)], fill=color, width=2)
    img.alpha_composite(lay)

def kicker(img, xy, label, col=GREEN, size=18, sp=3.4):
    lay = L(img); d = ImageDraw.Draw(lay)
    x, y = xy
    d.rectangle([x, y + 7, x + 26, y + 9], fill=tuple(col) + (255,))
    f = font(MONO_B, size)
    text(d, (x + 38, y), label, f, tuple(col) + (255,), spacing=sp)
    img.alpha_composite(lay)
    return x + 38 + tw(d, label, f, sp)

def quad_warp(im, dst_quad, size, resample=Image.BICUBIC):
    """Map im onto dst_quad (TL,TR,BR,BL) with a projective transform."""
    import numpy as np
    w, h = im.size
    src = [(0, 0), (w, 0), (w, h), (0, h)]
    A = []
    B = []
    for (sx, sy), (dx, dy) in zip(src, dst_quad):
        A.append([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy])
        B.append(dx)
        A.append([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy])
        B.append(dy)
    coef = np.linalg.solve(np.array(A, float), np.array(B, float))
    return im.transform(size, Image.PERSPECTIVE, tuple(coef), resample)


def drop_shadow(size, radius=48, opacity=0.6, inset=8):
    lay = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.rectangle([inset, inset, size[0] - inset, size[1] - inset], fill=(0, 0, 0, int(255 * opacity)))
    return lay.filter(ImageFilter.GaussianBlur(radius))
