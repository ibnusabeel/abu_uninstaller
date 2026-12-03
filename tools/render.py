# -*- coding: utf-8 -*-
"""Render the ABU Uninstaller promo set."""
import os, sys, math
sys.path.insert(0, r"C:\Users\ibnus\code\uninstaller\tools")
from PIL import Image, ImageDraw, ImageFilter
import promo_lib as P
import ui_mock as M
import promo_content as C
from thai_bake import ThaiBaker

OUT = P.OUT
R = chr(92)


def shadow_for(size, radius, opacity, offset):
    lay = Image.new("RGBA", (size[0] + offset[0] * 2, size[1] + offset[1] * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.rectangle([offset[0], offset[1], offset[0] + size[0], offset[1] + size[1]],
                fill=(0, 0, 0, int(255 * opacity)))
    return lay.filter(ImageFilter.GaussianBlur(radius))


def place(canvas, win, xy, pad=120):
    sh = shadow_for(win.size, 46, 0.85, (pad, pad))
    canvas.alpha_composite(sh, (int(xy[0] - pad), int(xy[1] - pad + 26)))
    canvas.alpha_composite(win, (int(xy[0]), int(xy[1])))


def hairline(canvas, xy, w, col=(0, 229, 160, 160)):
    lay = P.L(canvas)
    ImageDraw.Draw(lay).rectangle([xy[0], xy[1], xy[0] + w, xy[1] + 1], fill=col)
    canvas.alpha_composite(lay)


def chip(canvas, xy, label, col, size=20):
    d = ImageDraw.Draw(canvas)
    f = P.font(P.MONO_B, size)
    w = P.tw(d, label, f, 2.6)
    lay = P.L(canvas)
    dd = ImageDraw.Draw(lay)
    dd.rounded_rectangle([xy[0], xy[1], xy[0] + w + 44, xy[1] + size + 22], radius=3,
                         fill=(255, 255, 255, 8), outline=tuple(col) + (70,), width=1)
    canvas.alpha_composite(lay)
    dd2 = ImageDraw.Draw(canvas)
    dd2.ellipse([xy[0] + 15, xy[1] + size / 2 + 5, xy[0] + 21, xy[1] + size / 2 + 11],
                fill=tuple(col) + (255,))
    P.text(dd2, (xy[0] + 30, xy[1] + 11), label, f, tuple(col) + (255,), 2.6)
    return xy[0] + w + 44


def thai_and_window(prep_only=False):
    b = ThaiBaker()
    T = {}
    T["h1"] = b.add("\u0e16\u0e2d\u0e19\u0e23\u0e32\u0e01\u0e16\u0e2d\u0e19\u0e42\u0e04\u0e19", size=92, bold=True)
    T["h2"] = b.add("\u0e44\u0e21\u0e48\u0e40\u0e2b\u0e25\u0e37\u0e2d\u0e23\u0e48\u0e2d\u0e07\u0e23\u0e2d\u0e22", size=92, bold=True)
    T["sub1"] = b.add("\u0e25\u0e1a\u0e42\u0e1b\u0e23\u0e41\u0e01\u0e23\u0e21\u0e2d\u0e2d\u0e01\u0e08\u0e32\u0e01\u0e40\u0e04\u0e23\u0e37\u0e48\u0e2d\u0e07\u0e43\u0e2b\u0e49\u0e2b\u0e21\u0e14\u0e08\u0e14", size=34)
    T["sub2"] = b.add("\u0e44\u0e1f\u0e25\u0e4c \u00b7 \u0e42\u0e1f\u0e25\u0e40\u0e14\u0e2d\u0e23\u0e4c \u00b7 \u0e23\u0e35\u0e08\u0e34\u0e2a\u0e17\u0e23\u0e35 \u00b7 \u0e1a\u0e23\u0e34\u0e01\u0e32\u0e23 \u00b7 \u0e07\u0e32\u0e19\u0e15\u0e31\u0e49\u0e07\u0e40\u0e27\u0e25\u0e32", size=26, color="#93A6B6")
    b.bake()
    return b, T


def render_hero(path):
    b, T = thai_and_window()
    W, H = 1920, 1080
    img = P.backdrop(W, H, seed=11)
    P.brackets(img, (0, 229, 160, 90), inset=30, corner=30)

    # icon + brand lockup
    ico = Image.open(M.ICON).convert("RGBA").resize((92, 92), Image.LANCZOS)
    img.alpha_composite(ico, (104, 92))
    lay = P.L(img)
    ImageDraw.Draw(lay).rectangle([104, 92, 196, 184], outline=(0, 229, 160, 60), width=1)
    img.alpha_composite(lay)
    d = ImageDraw.Draw(img)
    P.text(d, (216, 96), "ABU", P.font(P.MONO_B, 46), (236, 250, 244, 255), 10)
    P.text(d, (220, 150), "UNINSTALLER", P.font(P.MONO, 21), (126, 146, 162, 255), 6)
    hairline(img, (104, 206), 560, (0, 229, 160, 120))

    # headline
    y = 250
    for k, key in enumerate(["h1", "h2"]):
        bb = b.paste(img, (104, y + k * 106), T[key])
    y2 = 250 + 2 * 106 + 26
    lay = P.L(img)
    ImageDraw.Draw(lay).rectangle([104, y2, 104 + 6, y2 + 60], fill=(0, 229, 160, 255))
    img.alpha_composite(lay)
    b.paste(img, (128, y2 - 2), T["sub1"])
    b.paste(img, (128, y2 + 48), T["sub2"])

    # feature chips
    cy = y2 + 122
    x = 104
    for label, col in [("SHRED", (0, 229, 160)), ("REGISTRY", (0, 229, 160)),
                       ("SERVICES", (0, 229, 160)), ("PROCESSES", (70, 200, 255))]:
        x = chip(img, (x, cy), label, col, 18) + 12

    # footer stat line
    d = ImageDraw.Draw(img)
    fy = H - 104
    hairline(img, (104, fy - 26), 620, (255, 255, 255, 30))
    for i, (k, v) in enumerate([("PROGRAMS FOUND", "107"), ("TRACES IN ONE APP", "16"),
                                ("FOOTPRINT REMOVED", "11.4 GB"), ("BINARY SIZE", "3.4 MB")]):
        yy = fy + i * 22
        P.text(d, (104, yy), k, P.font(P.MONO, 15), (86, 102, 116, 255), 2.2)
        P.text(d, (330, yy - 2), v, P.font(P.MONO_B, 16), (0, 229, 160, 255), 1.2)

    # window
    win = M.Win(0.92)
    win.background()
    win.chrome(proc_count=79, elevated=False)
    win.rail(C.APPS, 1, n_total=107)
    win.stage_apps({"scope": C.SCOPE, "name": "Adobe Illustrator 2025", "sub": C.SUBTITLE},
                   C.STATS, C.TARGETS, C.SEL, C.OPTS)
    place(img, win.img, (760, 232))

    img.convert("RGB").save(path, quality=95)
    print("hero", img.size, path)


if __name__ == "__main__":
    render_hero(os.path.join(OUT, "promo-1-hero.png"))
