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
BOXES = []


def mark(name, box):
    BOXES.append((name, tuple(int(v) for v in box)))
    return box


def check_overlaps(verbose=True):
    bad = []
    for i in range(len(BOXES)):
        for j in range(i + 1, len(BOXES)):
            a, b = BOXES[i][1], BOXES[j][1]
            if a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]:
                bad.append((BOXES[i][0], BOXES[j][0]))
    if verbose:
        for n, b in BOXES:
            print("   %-18s x %4d..%4d  y %4d..%4d" % (n, b[0], b[2], b[1], b[3]))
        print("   OVERLAPS:", bad if bad else "none")
    return bad


def shadow_for(size, radius, opacity, offset):
    lay = Image.new("RGBA", (size[0] + offset[0] * 2, size[1] + offset[1] * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.rectangle([offset[0], offset[1], offset[0] + size[0], offset[1] + size[1]],
                fill=(0, 0, 0, int(255 * opacity)))
    return lay.filter(ImageFilter.GaussianBlur(radius))


def place(canvas, win, xy, pad=130, radius=10, blur=46, opacity=0.92):
    if radius:
        mask = Image.new("L", win.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, win.size[0] - 1, win.size[1] - 1],
                                               radius=radius, fill=255)
        win = win.copy()
        win.putalpha(Image.composite(win.getchannel("A"), Image.new("L", win.size, 0), mask))
    sh = shadow_for(win.size, blur, opacity, (pad, pad))
    canvas.alpha_composite(sh, (int(xy[0] - pad), int(xy[1] - pad + 20)))
    canvas.alpha_composite(win, (int(xy[0]), int(xy[1])))
    return (xy[0], xy[1], xy[0] + win.size[0], xy[1] + win.size[1])


def hairline(canvas, xy, w, col=(0, 229, 160, 150), h=1):
    lay = P.L(canvas)
    ImageDraw.Draw(lay).rectangle([xy[0], xy[1], xy[0] + w, xy[1] + h - 1], fill=col)
    canvas.alpha_composite(lay)


def vline(canvas, xy, h, col=(255, 255, 255, 24)):
    lay = P.L(canvas)
    ImageDraw.Draw(lay).rectangle([xy[0], xy[1], xy[0], xy[1] + h], fill=col)
    canvas.alpha_composite(lay)


def chip(canvas, xy, label, col, size=17):
    d = ImageDraw.Draw(canvas)
    f = P.font(P.MONO_B, size)
    w = P.tw(d, label, f, 2.4)
    box = (xy[0], xy[1], xy[0] + w + 42, xy[1] + size + 20)
    lay = P.L(canvas)
    ImageDraw.Draw(lay).rounded_rectangle([box[0], box[1], box[2], box[3]], radius=3,
                                          fill=(255, 255, 255, 9),
                                          outline=tuple(col) + (95,), width=1)
    canvas.alpha_composite(lay)
    dd = ImageDraw.Draw(canvas)
    dd.ellipse([box[0] + 14, box[1] + 10, box[0] + 20, box[1] + 16], fill=tuple(col) + (255,))
    P.text(dd, (box[0] + 29, box[1] + 8), label, P.font(P.MONO_B, size), tuple(col) + (255,), 2.4)
    return box


def bake_thai():
    b = ThaiBaker()
    T = {}
    T["h1"] = b.add("\u0e16\u0e2d\u0e19\u0e23\u0e32\u0e01\u0e16\u0e2d\u0e19\u0e42\u0e04\u0e19", size=84, bold=True)
    T["h2"] = b.add("\u0e44\u0e21\u0e48\u0e40\u0e2b\u0e25\u0e37\u0e2d\u0e23\u0e48\u0e2d\u0e07\u0e23\u0e2d\u0e22", size=84, bold=True)
    T["sub1"] = b.add("\u0e25\u0e1a\u0e42\u0e1b\u0e23\u0e41\u0e01\u0e23\u0e21\u0e2d\u0e2d\u0e01\u0e08\u0e32\u0e01\u0e40\u0e04\u0e23\u0e37\u0e48\u0e2d\u0e07\u0e43\u0e2b\u0e49\u0e2b\u0e21\u0e14\u0e08\u0e14", size=32)
    T["sub2"] = b.add("\u0e44\u0e1f\u0e25\u0e4c \u00b7 \u0e42\u0e1f\u0e25\u0e40\u0e14\u0e2d\u0e23\u0e4c \u00b7 \u0e23\u0e35\u0e08\u0e34\u0e2a\u0e17\u0e23\u0e35 \u00b7 \u0e1a\u0e23\u0e34\u0e01\u0e32\u0e23 \u00b7 \u0e07\u0e32\u0e19\u0e15\u0e31\u0e49\u0e07\u0e40\u0e27\u0e25\u0e32", size=26, color="#A9BDCC")
    T["cap"] = b.add("\u0e23\u0e35\u0e08\u0e34\u0e2a\u0e17\u0e23\u0e35\u0e17\u0e35\u0e48\u0e42\u0e1b\u0e23\u0e41\u0e01\u0e23\u0e21\u0e17\u0e34\u0e49\u0e07\u0e44\u0e27\u0e49", size=26, color="#A9BDCC")
    T["cap2"] = b.add("\u0e2a\u0e41\u0e01\u0e19\u0e2b\u0e32\u0e23\u0e2d\u0e07\u0e23\u0e2d\u0e22\u0e17\u0e31\u0e49\u0e07\u0e2b\u0e21\u0e14", size=26, color="#A9BDCC")
    T["cap3"] = b.add("\u0e40\u0e02\u0e35\u0e22\u0e19\u0e17\u0e31\u0e1a\u0e01\u0e48\u0e2d\u0e19\u0e25\u0e1a", size=26, color="#A9BDCC")
    T["cap4"] = b.add("\u0e08\u0e31\u0e14\u0e01\u0e32\u0e23\u0e42\u0e1b\u0e23\u0e40\u0e0b\u0e2a\u0e17\u0e35\u0e48\u0e04\u0e49\u0e32\u0e07\u0e2d\u0e22\u0e39\u0e48", size=26, color="#A9BDCC")
    T["h1s"] = b.add("\u0e16\u0e2d\u0e19\u0e23\u0e32\u0e01\u0e16\u0e2d\u0e19\u0e42\u0e04\u0e19", size=64, bold=True)
    T["h2s"] = b.add("\u0e44\u0e21\u0e48\u0e40\u0e2b\u0e25\u0e37\u0e2d\u0e23\u0e48\u0e2d\u0e07\u0e23\u0e2d\u0e22", size=64, bold=True)
    T["body"] = b.add("\u0e17\u0e38\u0e01\u0e44\u0e1f\u0e25\u0e4c\u0e16\u0e39\u0e01\u0e40\u0e02\u0e35\u0e22\u0e19\u0e17\u0e31\u0e1a\u0e14\u0e49\u0e27\u0e22\u0e02\u0e49\u0e2d\u0e21\u0e39\u0e25\u0e2a\u0e38\u0e48\u0e21 3 \u0e23\u0e2d\u0e1a \u0e01\u0e48\u0e2d\u0e19\u0e25\u0e1a\u0e2d\u0e2d\u0e01\u0e08\u0e32\u0e01\u0e14\u0e34\u0e2a\u0e01\u0e4c", size=28, color="#B7C8D5")
    T["small"] = b.add("\u0e17\u0e33\u0e07\u0e32\u0e19\u0e1a\u0e19 Windows 10 / 11 \u00b7 \u0e44\u0e21\u0e48\u0e15\u0e49\u0e2d\u0e07\u0e15\u0e34\u0e14\u0e15\u0e31\u0e49\u0e07", size=24, color="#8DA2B2")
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


def window_procs(scale):
    w = M.Win(scale, procs=True)
    w.background()
    w.chrome(proc_count=79)
    w.stage_procs(C.PROCS, filt="ALL")
    return w


def window_overlay(scale, console_fs=1.0, console_max=99):
    w = M.Win(scale)
    w.background()
    w.chrome(proc_count=79)
    w.rail(C.APPS, 1, n_total=107)
    w.stage_apps({"scope": C.SCOPE, "name": "Adobe Illustrator 2025", "sub": C.SUBTITLE},
                 C.STATS, C.TARGETS, C.SEL, C.OPTS)
    w.overlay("Adobe Illustrator 2025", 0.68,
              "wiping  C:" + R + "Program Files" + R + "Adobe" + R + "Adobe Illustrator 2025" + R + "Plug-ins",
              C.CONSOLE, C.METRICS, "ERASING FILE 18 402 / 26 477",
              console_fs=console_fs, console_max=console_max)
    return w


def shred_log(canvas, xy, w, h, lines, title="SHRED LOG", right="PASS 3 / 3"):
    box = (xy[0], xy[1], xy[0] + w, xy[1] + h)
    lay = P.L(canvas)
    d = ImageDraw.Draw(lay)
    d.rounded_rectangle([box[0], box[1], box[2], box[3]], radius=5,
                        fill=(4, 8, 12, 205), outline=(0, 229, 160, 48), width=1)
    d.rectangle([box[0], box[1], box[2], box[1] + 30], fill=(0, 229, 160, 16))
    d.line([(box[0], box[1] + 30), (box[2], box[1] + 30)], fill=(0, 229, 160, 60), width=1)
    canvas.alpha_composite(lay)
    dd = ImageDraw.Draw(canvas)
    P.text(dd, (box[0] + 14, box[1] + 9), title, P.font(P.MONO_B, 12), (12, 170, 126, 255), 2.6)
    f = P.font(P.MONO, 11)
    tw = P.tw(dd, right, f, 1.8)
    P.text(dd, (box[2] - 14 - tw, box[1] + 10), right, f, (86, 168, 140, 255), 1.8)
    ly = box[1] + 44
    for tag, col, txt in lines:
        if ly > box[3] - 22:
            break
        P.text(dd, (box[0] + 14, ly), tag, P.font(P.MONO_B, 11), tuple(col) + (255,), 1.2)
        P.text(dd, (box[0] + 74, ly), txt, f, (150, 168, 182, 255), 0.8)
        ly += 19
    return box
