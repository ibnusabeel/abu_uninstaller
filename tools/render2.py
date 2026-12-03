# -*- coding: utf-8 -*-
"""Render the ABU Uninstaller promo set (layout v2)."""
import os, sys, math
sys.path.insert(0, r"C:\Users\ibnus\code\uninstaller\tools")
from PIL import Image, ImageDraw, ImageFilter
import promo_lib as P
import ui_mock as M
import promo_content as C
from thai_bake import ThaiBaker

OUT = P.OUT
R = chr(92)
BOXES = []


def mark(name, box):
    BOXES.append((name, box))
    return box


def check_overlaps():
    bad = []
    for i in range(len(BOXES)):
        for j in range(i + 1, len(BOXES)):
            a, b = BOXES[i][1], BOXES[j][1]
            if a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]:
                bad.append((BOXES[i][0], BOXES[j][0]))
    for n, b in BOXES:
        print("   %-16s x %4d..%4d   y %4d..%4d" % (n, b[0], b[2], b[1], b[3]))
    print("   OVERLAPS:", bad if bad else "none")
    return bad


def shadow_for(size, radius, opacity, offset):
    lay = Image.new("RGBA", (size[0] + offset[0] * 2, size[1] + offset[1] * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.rectangle([offset[0], offset[1], offset[0] + size[0], offset[1] + size[1]],
                fill=(0, 0, 0, int(255 * opacity)))
    return lay.filter(ImageFilter.GaussianBlur(radius))


def place(canvas, win, xy, pad=130, radius=12, blur=44, opacity=0.9):
    if radius:
        mask = Image.new("L", win.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, win.size[0] - 1, win.size[1] - 1],
                                               radius=radius, fill=255)
        win = win.copy()
        win.putalpha(Image.composite(win.getchannel("A"), Image.new("L", win.size, 0), mask))
    sh = shadow_for(win.size, blur, opacity, (pad, pad))
    canvas.alpha_composite(sh, (int(xy[0] - pad), int(xy[1] - pad + 22)))
    canvas.alpha_composite(win, (int(xy[0]), int(xy[1])))
    return (xy[0], xy[1], xy[0] + win.size[0], xy[1] + win.size[1])


def hairline(canvas, xy, w, col=(0, 229, 160, 150)):
    lay = P.L(canvas)
    ImageDraw.Draw(lay).rectangle([xy[0], xy[1], xy[0] + w, xy[1] + 1], fill=col)
    canvas.alpha_composite(lay)


def chip(canvas, xy, label, col, size=18):
    d = ImageDraw.Draw(canvas)
    f = P.font(P.MONO_B, size)
    w = P.tw(d, label, f, 2.4)
    box = (xy[0], xy[1], xy[0] + w + 42, xy[1] + size + 20)
    lay = P.L(canvas)
    ImageDraw.Draw(lay).rounded_rectangle([box[0], box[1], box[2], box[3]], radius=3,
                                          fill=(255, 255, 255, 9),
                                          outline=tuple(col) + (90,), width=1)
    canvas.alpha_composite(lay)
    dd = ImageDraw.Draw(canvas)
    dd.ellipse([box[0] + 14, box[1] + 11, box[0] + 20, box[1] + 17], fill=tuple(col) + (255,))
    P.text(dd, (box[0] + 29, box[1] + 9), label, P.font(P.MONO_B, size), tuple(col) + (255,), 2.4)
    return box


def bake_thai():
    b = ThaiBaker()
    T = {}
    T["h1"] = b.add("\u0e16\u0e2d\u0e19\u0e23\u0e32\u0e01\u0e16\u0e2d\u0e19\u0e42\u0e04\u0e19", size=84, bold=True)
    T["h2"] = b.add("\u0e44\u0e21\u0e48\u0e40\u0e2b\u0e25\u0e37\u0e2d\u0e23\u0e48\u0e2d\u0e07\u0e23\u0e2d\u0e22", size=84, bold=True)
    T["sub1"] = b.add("\u0e25\u0e1a\u0e42\u0e1b\u0e23\u0e41\u0e01\u0e23\u0e21\u0e2d\u0e2d\u0e01\u0e08\u0e32\u0e01\u0e40\u0e04\u0e23\u0e37\u0e48\u0e2d\u0e07\u0e43\u0e2b\u0e49\u0e2b\u0e21\u0e14\u0e08\u0e14", size=32)
    T["sub2"] = b.add("\u0e44\u0e1f\u0e25\u0e4c \u00b7 \u0e42\u0e1f\u0e25\u0e40\u0e14\u0e2d\u0e23\u0e4c \u00b7 \u0e23\u0e35\u0e08\u0e34\u0e2a\u0e17\u0e23\u0e35 \u00b7 \u0e1a\u0e23\u0e34\u0e01\u0e32\u0e23 \u00b7 \u0e07\u0e32\u0e19\u0e15\u0e31\u0e49\u0e07\u0e40\u0e27\u0e25\u0e32", size=25, color="#8FA3B4")
    b.bake()
    return b, T


def window_apps(scale):
    w = M.Win(scale)
    w.background()
    w.chrome(proc_count=79)
    w.rail(C.APPS, 1, n_total=107)
    w.stage_apps({"scope": C.SCOPE, "name": "Adobe Illustrator 2025", "sub": C.SUBTITLE},
                 C.STATS, C.TARGETS, C.SEL, C.OPTS)
    return w


def render_hero(path):
    BOXES[:] = []
    b, T = bake_thai()
    W, H = 1920, 1080
    img = P.backdrop(W, H, seed=11)
    P.brackets(img, (0, 229, 160, 80), inset=30, corner=30)

    # ---- brand lockup
    X = 104
    ico = Image.open(M.ICON).convert("RGBA").resize((78, 78), Image.LANCZOS)
    img.alpha_composite(ico, (X, 88))
    lay = P.L(img)
    ImageDraw.Draw(lay).rectangle([X, 88, X + 78, 88 + 78], outline=(0, 229, 160, 55), width=1)
    img.alpha_composite(lay)
    d = ImageDraw.Draw(img)
    P.text(d, (X + 98, 88), "ABU", P.font(P.MONO_B, 40), (236, 250, 244, 255), 9)
    P.text(d, (X + 101, 136), "UNINSTALLER", P.font(P.MONO, 19), (120, 140, 156, 255), 5.4)
    mark("brand", (X, 88, X + 460, 166))
    hairline(img, (X, 196), 556, (0, 229, 160, 110))

    # ---- headline
    y = 246
    for k, key in enumerate(["h1", "h2"]):
        box = b.paste(img, (X, y + k * 102), T[key])
        mark("h" + str(k + 1), (box[0], box[1], box[0] + box[2], box[1] + box[3]))

    y2 = y + 2 * 102 + 30
    lay = P.L(img)
    ImageDraw.Draw(lay).rectangle([X, y2, X + 5, y2 + 78], fill=(0, 229, 160, 255))
    img.alpha_composite(lay)
    b1 = b.paste(img, (X + 24, y2 - 2), T["sub1"])
    b2 = b.paste(img, (X + 24, y2 + 46), T["sub2"])
    mark("sub", (X + 24, y2 - 2, X + 24 + max(b1[2], b2[2]), y2 + 46 + b2[3]))

    # ---- chips
    cy = y2 + 122
    x = X
    for label, col in [("SHRED", (0, 229, 160)), ("REGISTRY", (0, 229, 160)),
                       ("SERVICES", (0, 229, 160)), ("PROCESSES", (70, 200, 255))]:
        box = chip(img, (x, cy), label, col, 17)
        mark("chip-" + label, box)
        x = box[2] + 10

    # ---- stat ledger
    d = ImageDraw.Draw(img)
    fy = H - 208
    hairline(img, (X, fy - 30), 470, (255, 255, 255, 34))
    for i, (k, v) in enumerate([("PROGRAMS FOUND", "107"), ("TRACES IN ONE APP", "16"),
                                ("FOOTPRINT REMOVED", "11.4 GB"), ("BINARY SIZE", "3.4 MB")]):
        yy = fy + i * 24
        P.text(d, (X, yy), k, P.font(P.MONO, 14), (86, 102, 116, 255), 2.0)
        P.text(d, (X + 250, yy - 2), v, P.font(P.MONO_B, 15), (0, 229, 160, 255), 1.0)
    mark("ledger", (X, fy - 30, X + 470, fy + 96))

    # ---- top-right build tag
    d = ImageDraw.Draw(img)
    tag = "WINDOWS 10 / 11   \u00b7   RUST + TAURI 2   \u00b7   NO INSTALLER REMAINS"
    f = P.font(P.MONO, 14)
    tw = P.tw(d, tag, f, 2.4)
    P.text(d, (W - 104 - tw, 96), tag, f, (78, 94, 108, 255), 2.4)
    mark("tag", (W - 104 - tw, 96, W - 104, 116))

    # ---- window
    win = window_apps(0.80)
    box = place(img, win.img, (770, 316))
    mark("window", box)

    print("   canvas", (W, H))
    check_overlaps()
    img.convert("RGB").save(path)
    print("saved", path)


if __name__ == "__main__":
    render_hero(os.path.join(OUT, "promo-1-hero.png"))
