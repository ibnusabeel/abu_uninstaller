# -*- coding: utf-8 -*-
"""Hero + feature renders for the ABU Uninstaller promo set."""
import os, sys
sys.path.insert(0, r"C:\Users\ibnus\code\uninstaller\tools")
from PIL import Image, ImageDraw, ImageFilter
import promo_lib as P
import ui_mock as M
import promo_content as C
import render_common as RC

OUT = P.OUT
R = chr(92)
D = ImageDraw.Draw


def hero(path, b, T):
    RC.BOXES[:] = []
    W, H = 1920, 1080
    img = P.backdrop(W, H, seed=11)
    P.brackets(img, (0, 229, 160, 80), inset=30, corner=30)
    X = 104

    ico = Image.open(M.ICON).convert("RGBA").resize((78, 78), Image.LANCZOS)
    img.alpha_composite(ico, (X, 88))
    lay = P.L(img)
    ImageDraw.Draw(lay).rectangle([X, 88, X + 78, 88 + 78], outline=(0, 229, 160, 55), width=1)
    img.alpha_composite(lay)
    d = D(img)
    P.text(d, (X + 98, 88), "ABU", P.font(P.MONO_B, 40), (236, 250, 244, 255), 9)
    P.text(d, (X + 101, 136), "UNINSTALLER", P.font(P.MONO, 19), (120, 140, 156, 255), 5.4)
    RC.mark("brand", (X, 88, X + 460, 166))
    RC.hairline(img, (X, 196), 590, (0, 229, 160, 110))

    y = 228
    for k, key in enumerate(["h1", "h2"]):
        bx = b.paste(img, (X, y + k * 96), T[key])
        RC.mark("h%d" % (k + 1), (bx[0], bx[1], bx[0] + bx[2], bx[1] + bx[3]))

    y2 = y + 2 * 96 + 24
    lay = P.L(img)
    ImageDraw.Draw(lay).rectangle([X, y2 + 2, X + 5, y2 + 84], fill=(0, 229, 160, 255))
    img.alpha_composite(lay)
    b1 = b.paste(img, (X + 26, y2), T["sub1"])
    b2 = b.paste(img, (X + 26, y2 + 48), T["sub2"])
    RC.mark("sub", (X + 26, y2, X + 26 + max(b1[2], b2[2]), y2 + 48 + b2[3]))

    cy = y2 + 118
    x = X
    for label, col in [("SHRED", P.GREEN), ("REGISTRY", P.GREEN), ("SERVICES", P.GREEN),
                       ("PROCESSES", P.CYAN)]:
        box = RC.chip(img, (x, cy), label, col, 17)
        RC.mark("chip-" + label, box)
        x = box[2] + 10

    ly0 = cy + 76
    box = RC.shred_log(img, (X, ly0), 590, 250, C.CONSOLE, right="TRACE ENGINE  \u00b7  LIVE")
    RC.mark("shredlog", box)

    d = D(img)
    stat = "107 PROGRAMS   \u00b7   16 TRACES EACH   \u00b7   11.4 GB SHREDDED"
    P.text(d, (X, ly0 + 272), stat, P.font(P.MONO_B, 15), (0, 229, 160, 235), 1.6)
    RC.mark("statline", (X, ly0 + 272, X + P.tw(d, stat, P.font(P.MONO_B, 15), 1.6), ly0 + 292))

    tag = "WINDOWS 10 / 11     RUST + TAURI 2     v2.0"
    f = P.font(P.MONO, 14)
    tw = P.tw(d, tag, f, 2.6)
    P.text(d, (W - 104 - tw, 96), tag, f, (82, 98, 112, 255), 2.6)
    RC.mark("tag", (W - 104 - tw, 96, W - 104, 118))

    win = RC.window_apps(0.86)
    wb = RC.place(img, win.img, (735, 262), radius=10)
    RC.mark("window", wb)

    print("canvas", (W, H))
    RC.check_overlaps()
    img.convert("RGB").save(path)
    print("saved", path)


if __name__ == "__main__":
    b, T = RC.bake_thai()
    hero(os.path.join(OUT, "promo-1-hero.png"), b, T)
