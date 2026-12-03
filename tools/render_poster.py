# -*- coding: utf-8 -*-
"""ABU Uninstaller - publication posters (feed / story / square)."""
import os, sys
sys.path.insert(0, r"C:\Users\ibnus\code\uninstaller\tools")
from PIL import Image, ImageDraw
import promo_lib as P
import ui_mock as M
import render_common as RC
from thai_bake import ThaiBaker

OUT = P.OUT
GREEN = (0, 229, 160)
INK = (236, 250, 244)
DIM = (150, 170, 186)
FAINT = (86, 104, 120)
S = 2
# crop of the purge overlay, in 1320x860 design units
CX0, CY0, CX1, CY1 = 172, 62, 1148, 576


class Post(object):
    def __init__(self, W, H, seed=11):
        self.W, self.H = W, H
        self.img = P.backdrop(W * S, H * S, seed=seed)
        P.brackets(self.img, (0, 229, 160, 70), inset=26 * S, corner=26 * S)
        self.d = ImageDraw.Draw(self.img)
        self.marks = []
        self.baker = ThaiBaker()

    def px(self, v):
        return int(round(v * S))

    def fnt(self, path, size):
        return P.font(path, size * S)

    def txt(self, x, y, s, size, color=INK, path=None, track=0.0, anchor="la"):
        f = self.fnt(path or P.MONO, size)
        P.text(self.d, (x * S, y * S), s, f, tuple(color) + (255,), track * S, anchor)

    def tw(self, s, size, path=None, track=0.0):
        return P.tw(self.d, s, self.fnt(path or P.MONO, size), track * S) / S

    def txtR(self, xr, y, s, size, color=FAINT, path=None, track=0.0):
        self.txt(xr - self.tw(s, size, path, track), y, s, size, color, path, track)

    def rule(self, y, x0, x1, col=(0, 229, 160, 90), h=1):
        lay = P.L(self.img)
        ImageDraw.Draw(lay).rectangle([x0 * S, y * S, x1 * S, (y + h) * S], fill=col)
        self.img.alpha_composite(lay)

    def box(self, x0, y0, x1, y1, fill=None, outline=None, r=0, w=1):
        lay = P.L(self.img)
        ImageDraw.Draw(lay).rounded_rectangle([x0 * S, y0 * S, x1 * S, y1 * S], radius=r * S,
                                              fill=fill, outline=outline, width=max(1, int(w * S)))
        self.img.alpha_composite(lay)

    def th(self, text, size, bold=False, color="#EAF6F0"):
        return self.baker.add(text, size=int(round(size * S)), bold=bold, color=color)

    def paste(self, key, x, y, anchor="lt"):
        bx, by, w, h = self.baker.paste(self.img, (x * S, y * S), key, anchor=anchor)
        return (bx / S, by / S, w / S, h / S)

    def bake(self):
        self.baker.bake()

    def mark(self, name, b):
        self.marks.append((name, tuple(round(v, 1) for v in b)))

    def save(self, stem):
        path = os.path.join(OUT, stem + ".png")
        self.img.convert("RGB").resize((self.W, self.H), Image.LANCZOS).save(path)
        print("  saved", path, os.path.getsize(path))
        p2 = os.path.join(OUT, stem + "@2x.png")
        self.img.convert("RGB").save(p2)
        print("  saved", p2, os.path.getsize(p2))


def shot(disp_w, console_fs=1.0, console_max=99):
    """Purge-overlay screenshot cropped to its content, sized to disp_w design px.

    The bottom edge is trimmed to the last row that differs from the panel
    background, so shortening the console never leaves dead space below it."""
    s = disp_w / float(CX1 - CX0)
    win = RC.window_overlay(s * S, console_fs=console_fs, console_max=console_max)
    im = win.img.crop((int(CX0 * s * S), int(CY0 * s * S), int(CX1 * s * S), int(CY1 * s * S)))
    rgb = im.convert("RGB")
    w, h = rgb.size
    px = rgb.load()
    bg = px[3, 3]
    bottom = h
    for yy in range(h - 1, 2, -1):
        hit = False
        for xx in range(2, w - 2, 4):
            c = px[xx, yy]
            if abs(c[0] - bg[0]) + abs(c[1] - bg[1]) + abs(c[2] - bg[2]) > 18:
                hit = True
                break
        if hit:
            bottom = min(h, yy + 14)
            break
    return im.crop((0, 0, w, bottom))


def chrome(p, X, y, tag1, tag2):
    ico = Image.open(M.ICON).convert("RGBA").resize((p.px(54), p.px(54)), Image.LANCZOS)
    p.img.alpha_composite(ico, (p.px(X), p.px(y)))
    p.box(X, y, X + 54, y + 54, outline=(0, 229, 160, 55), w=0.7)
    p.txt(X + 70, y + 4, "ABU", 30, INK, P.MONO_B, 6.0)
    p.txt(X + 72, y + 38, "UNINSTALLER", 12.5, DIM, P.MONO, 4.6)
    p.txtR(p.W - X, y + 6, tag1, 12, FAINT, P.MONO, 2.4)
    p.txtR(p.W - X, y + 26, tag2, 12, (66, 104, 92), P.MONO, 2.4)


def check(p):
    W, H = p.W, p.H
    out = [m for m in p.marks if m[1][0] < -1 or m[1][1] < -1 or m[1][2] > W + 1 or m[1][3] > H + 1]
    print("  bounds-out:", out or "none")
    bad = []
    for i in range(len(p.marks)):
        for j in range(i + 1, len(p.marks)):
            a = p.marks[i][1]
            b = p.marks[j][1]
            if a[0] < b[2] - 1 and b[0] < a[2] - 1 and a[1] < b[3] - 1 and b[1] < a[3] - 1:
                bad.append((p.marks[i][0], p.marks[j][0]))
    print("  overlaps:", bad or "none")
    for name, b in p.marks:
        reg = p.img.crop((p.px(b[0]), p.px(b[1]), p.px(b[2]), p.px(b[3]))).convert("L")
        lo, hi = reg.getextrema()
        if hi - lo < 12:
            print("  EMPTY REGION:", name, b)
    return not out and not bad


def build(spec):
    p = Post(spec["W"], spec["H"])
    W, H, X = p.W, p.H, spec["X"]
    hs = spec["hs"]
    k_h1 = p.th("ถอนรากถอนโคน", hs, color="#F4FCF8")
    k_h2 = p.th("ไม่เหลือร่องรอย", hs, color="#00E5A0")
    k_s1 = p.th("ถอนโปรแกรมแบบหมดจด ไม่ใช่แค่ลบ shortcut", spec["s1"], color="#C8D7E3")
    k_s2 = p.th("ไฟล์ · โฟลเดอร์ · รีจิสทรี · บริการ · งานตั้งเวลา · โปรเซสที่ค้างอยู่", spec["s2"], color="#8FA5B6")
    feats = [(p.th(a, spec["fs"], color="#DDE9F3"), b) for (a, b) in spec["feats"]]
    k_cta = p.th("ไฟล์เดียวจบ · ไม่ต้องติดตั้ง", spec["cta"], color="#EAF6F0") if spec.get("cta") else None
    k_tp = p.th(spec["tp_head"], spec["tp_s"], bold=True, color="#9FEBD2") if spec.get("tp_head") else None
    p.bake()

    chrome(p, X, spec["brand"], spec["tag1"], spec["tag2"])
    p.rule(spec["rule"], X, W - X, (0, 229, 160, 80))
    p.txt(X, spec["kicker"], "TRACE   ·   SHRED   ·   GONE", 15, (0, 205, 148), P.MONO_B, 4.2)

    y = spec["head"]
    b = p.paste(k_h1, X, y)
    p.mark("h1", (X, y, X + b[2], y + b[3]))
    y = b[1] + b[3] + spec["lead"]
    b = p.paste(k_h2, X, y)
    p.mark("h2", (X, y, X + b[2], y + b[3]))
    y = b[1] + b[3] + spec["g1"]
    b = p.paste(k_s1, X, y)
    p.mark("s1", (X, y, X + b[2], y + b[3]))
    if not spec.get("nos2"):
        y = b[1] + b[3] + spec["g2"]
        b = p.paste(k_s2, X, y)
        p.mark("s2", (X, y, X + b[2], y + b[3]))
        y = b[1] + b[3] + spec["g3"]
    else:
        y = b[1] + b[3] + spec["g3"]
    print("  window top %.0f" % y)

    win = shot(spec["ww"], spec.get("cfs", 1.0), spec.get("cmax", 99))
    ww, wh = win.size
    wx = (W * S - ww) / 2.0
    wb = RC.place(p.img, win, (int(wx), p.px(y)), pad=p.px(80), radius=p.px(9), blur=p.px(30), opacity=0.9)
    p.mark("window", (wb[0] / S, wb[1] / S, wb[2] / S, wb[3] / S))
    y = wb[3] / S + spec["g4"]
    print("  features top %.0f  (shot %.0fx%.0f)" % (y, ww / S, wh / S))

    n = len(feats)
    if n:
        cols = 3 if n == 3 else 2
        cw = (W - 2 * X) / float(cols)
        for i in range(n):
            cx = X + (i % cols) * cw
            cy = y + (i // cols) * spec["fh"]
            k, en = feats[i]
            p.box(cx, cy + 8, cx + 8, cy + 16, fill=(0, 229, 160, 255), r=1)
            bb = p.paste(k, cx + 20, cy)
            p.mark("feat%d" % i, (cx, cy, cx + 20 + bb[2], cy + bb[3] + 26))
            p.txt(cx + 20, cy + bb[3] + 10, en, 11, (88, 124, 112), P.MONO_B, 3.2)
        y += spec["fh"] * ((n + cols - 1) // cols)
    print("  after features %.0f" % y)

    if spec.get("chips"):
        cy = y + spec.get("chip_gap", 0)
        cx = X
        for label in spec["chips"]:
            w = p.tw(label, 15, P.MONO_B, 2.4) + 40
            p.box(cx, cy, cx + w, cy + 34, fill=(255, 255, 255, 9), outline=(0, 229, 160, 95), r=3)
            p.box(cx + 14, cy + 14, cx + 20, cy + 20, fill=(0, 229, 160, 255), r=2)
            p.txt(cx + 28, cy + 9, label, 15, (0, 222, 155), P.MONO_B, 2.4)
            p.mark("chip-" + label, (cx, cy, cx + w, cy + 34))
            cx += w + 10
        y += 34 + spec.get("chip_gap", 0)
        print("  after chips %.0f" % y)

    if spec.get("tp_rows"):
        y += spec["tp_gap"]
        rows = spec["tp_rows"]
        rh = spec.get("tp_rh", 32)
        ph = 46 + rh * len(rows)
        p.box(X, y, W - X, y + ph, fill=(4, 8, 12, 186), outline=(0, 229, 160, 44), r=6)
        p.paste(k_tp, X + 20, y + 16)
        p.txtR(W - X - 20, y + 17, "PREVIEW  ·  %d OF 16" % len(rows), 10.5, (74, 104, 96), P.MONO_B, 2.6)
        ry = y + 45
        for label, size, path in rows:
            p.txt(X + 20, ry + 3, "\u2713", 14, GREEN, P.MONO_B)
            p.txt(X + 46, ry + 2, label, 11.5, (72, 100, 92), P.MONO_B, 2.6)
            p.txt(X + 200, ry + 3, path, 13, (150, 168, 184), P.MONO)
            if size:
                p.txtR(W - X - 20, ry + 3, size, 12.5, (206, 224, 236), P.MONO_B, 1.4)
            ry += rh
        p.mark("tpanel", (X, y, W - X, y + ph))
        y += ph
        print("  after trace panel %.0f" % y)

    if spec.get("metrics"):
        ym = y + spec["mgap"]
        p.rule(ym, X, W - X, (255, 255, 255, 20))
        p.txt(X, ym + 14, "SAMPLE SCAN   ·   DEMO DATA", 10.5, (78, 100, 94), P.MONO_B, 3.0)
        vals = [("TRACES FOUND", "16"), ("DATA SHREDDED", "11.4 GB"), ("LEFT BEHIND", "0")]
        cw = (W - 2 * X) / 3.0
        ms = spec["ms"]
        for i, (lab, val) in enumerate(vals):
            cx = X + i * cw
            p.txt(cx, ym + 40, val, ms, GREEN if lab == "LEFT BEHIND" else INK, P.MONO_B, 1.4)
            p.txt(cx, ym + 40 + ms + 12, lab, 10.5, (104, 122, 136), P.MONO, 2.8)
            p.mark("metric%d" % i, (cx, ym + 40, cx + 150, ym + 40 + ms + 26))
        y = ym + 40 + ms + 46
    print("  content bottom %.0f  (footer rule %d)" % (y, H - 56))

    if k_cta:
        cy = spec.get("cta_at") or y + 8
        b = p.paste(k_cta, X, cy)
        p.mark("cta", (X, cy, X + b[2], cy + b[3]))

    p.rule(H - 56, X, W - X, (255, 255, 255, 16))
    p.txt(X, H - 44, "ABU UNINSTALLER   v2.0", 11, (98, 118, 134), P.MONO_B, 3.0)
    p.txtR(W - X, H - 44, "RUST + TAURI 2   ·   WINDOWS 10 / 11   ·   x64", 10.5, (74, 94, 110), P.MONO, 2.4)

    if not check(p):
        raise SystemExit("layout check failed")
    p.save(spec["name"])


R = chr(92)
FEATS = [
    ("เขียนทับข้อมูล 3 รอบก่อนลบ", "SHRED 3\u00d7"),
    ("ล้างรีจิสทรีที่โปรแกรมทิ้งไว้", "REGISTRY"),
    ("ฆ่าโปรเซสที่บล็อกการลบ", "PROCESSES"),
    ("ถอนบริการ + งานตั้งเวลา", "SERVICES / TASKS"),
]
ROWS = [
    ("PROGRAM FILES", "9.8 GB", "C:" + R + "Program Files" + R + "Adobe" + R + "Illustrator 2025"),
    ("APPDATA", "1.1 GB", "C:" + R + "Users" + R + "ibnus" + R + "AppData" + R + "Roaming" + R + "Adobe"),
    ("PROGRAMDATA", "412 MB", "C:" + R + "ProgramData" + R + "Adobe" + R + "Illustrator_29"),
    ("REGISTRY", "", "HKLM" + R + "SOFTWARE" + R + "Adobe" + R + "Illustrator" + R + "29.0"),
    ("SERVICE", "", "AdobeGenuine Monitor Service (auto)"),
    ("TASK", "", R + "Adobe" + R + "Adobe Acrobat Update Task"),
]

SPECS = [
    dict(name="poster-feed-1080x1350", W=1080, H=1350, X=58, brand=52, rule=134, kicker=152,
         head=188, hs=88, s1=31, s2=23, lead=6, g1=22, g2=12, g3=32, ww=964, g4=34,
         feats=FEATS[:3], fs=22, fh=80, tp_rows=None, metrics=True, mgap=14, ms=36, cta=None,
         cfs=1.35, cmax=8,
         tag1="v2.0   ·   WINDOWS 10 / 11", tag2="RUST + TAURI 2"),
    dict(name="poster-story-1080x1920", W=1080, H=1920, X=64, brand=64, rule=150, kicker=170,
         head=204, hs=106, s1=33, s2=25, lead=10, g1=26, g2=14, g3=46, ww=952, g4=42,
         feats=FEATS, fs=25, fh=84, tp_rows=ROWS[:5], tp_gap=28, tp_rh=36,
         tp_head="ลบออกแล้ว 16 รายการ", tp_s=23, cfs=1.35, cmax=8,
         metrics=True, mgap=28, ms=36, cta=28, cta_at=1736,
         tag1="v2.0   ·   WINDOWS 10 / 11", tag2="RUST + TAURI 2"),
    dict(name="poster-square-1080x1080", W=1080, H=1080, X=56, brand=48, rule=124, kicker=142,
         head=168, hs=68, s1=25, s2=21, lead=6, g1=16, g2=10, g3=38, ww=880, g4=20,
         nos2=True, feats=[], fs=20, fh=0, tp_rows=None, metrics=True, mgap=14, ms=30, cta=None,
         cfs=1.35, cmax=8,
         tag1="v2.0   ·   RUST + TAURI 2", tag2="WINDOWS 10 / 11"),
]

if __name__ == "__main__":
    only = sys.argv[1] if len(sys.argv) > 1 else ""
    for spec in SPECS:
        if only and only not in spec["name"]:
            continue
        print("==", spec["name"])
        build(spec)
