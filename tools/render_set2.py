# -*- coding: utf-8 -*-
"""Promo cards for ABU Uninstaller: trace matrix, processes, shred, action, banner."""
import os, sys, random
sys.path.insert(0, r"C:\Users\ibnus\code\uninstaller\tools")
from PIL import Image, ImageDraw, ImageFilter
import promo_lib as P
import ui_mock as M
import promo_content as C
import render_common as RC
from thai_bake import ThaiBaker

OUT = P.OUT
R = chr(92)
D = ImageDraw.Draw

TH = [
    ("t_title", "ร่องรอยที่โปรแกรมทิ้งไว้", 46, True, "#E8F0F8"),
    ("t_sub", "เทียบกับตัวถอนติดตั้งปกติ — เหลือ 12 จุดที่มันลืมลบ", 26, False, "#A9BDCC"),
    ("p_title", "จัดการโปรเซสที่ค้างอยู่", 40, True, "#E8F0F8"),
    ("p_sub", "ดูว่าตอนนี้มีอะไรทำงานอยู่ · กดปิดได้ทันที", 26, False, "#A9BDCC"),
    ("s_title", "เขียนทับข้อมูล 3 รอบ", 40, True, "#E8F0F8"),
    ("s_sub", "กู้คืนไม่ได้ แม้จะใช้โปรแกรมกู้ข้อมูลก็ตาม", 26, False, "#A9BDCC"),
    ("o_title", "กำลังลบ — เขียนทับทันที", 40, True, "#E8F0F8"),
    ("o_sub", "ไฟล์ถูกเขียนทับด้วยข้อมูลสุ่มก่อนถูกถอดออกจากดิสก์", 26, False, "#A9BDCC"),
    ("foot", "ไม่ต้องติดตั้ง · ไฟล์เดียว 3.4 MB · รองรับ Windows 10 / 11", 24, False, "#7E93A4"),
]


def bake_extra():
    b = ThaiBaker()
    K = {}
    for key, s, size, bold, col in TH:
        K[key] = b.add(s, size=size, bold=bold, color=col)
    b.bake()
    return b, K


def put(img, b, key, xy, mark=None):
    im = b.get(key)
    img.alpha_composite(im, (int(xy[0]), int(xy[1])))
    box = (int(xy[0]), int(xy[1]), int(xy[0]) + im.size[0], int(xy[1]) + im.size[1])
    if mark:
        RC.mark(mark, box)
    return box


def head(img, b, K, tk, sk, kicker, x=104, y=56, kcol=(0, 200, 142, 255)):
    P.text(D(img), (x, y), kicker, P.font(P.MONO_B, 14), kcol, 3.2)
    t = put(img, b, K[tk], (x, y + 40), "title")
    s = put(img, b, K[sk], (x, t[3] + 10), "sub")
    return s[3]


def foot(img, b, K, x, y, stat=None):
    d = D(img)
    RC.hairline(img, (x, y), 260, (0, 229, 160, 90))
    yy = y + 16
    if stat:
        P.text(d, (x, yy), stat, P.font(P.MONO_B, 13), (0, 212, 148, 240), 1.8)
        yy += 30
    return put(img, b, K["foot"], (x, yy), "foot")


def trunc(d, s, f, maxw):
    if d.textlength(s, font=f) <= maxw:
        return s
    out = s
    while len(out) > 6 and d.textlength(out + "\u2026", font=f) > maxw:
        out = out[:-2]
    return out + "\u2026"


def term(canvas, xy, w, h, lines, title="SHRED LOG", right="PASS 3 / 3", size=12, pitch=25):
    box = (xy[0], xy[1], xy[0] + w, xy[1] + h)
    lay = P.L(canvas)
    d = ImageDraw.Draw(lay)
    d.rounded_rectangle([box[0], box[1], box[2], box[3]], radius=5,
                        fill=(4, 8, 12, 214), outline=(0, 229, 160, 52), width=1)
    d.rectangle([box[0], box[1], box[2], box[1] + 32], fill=(0, 229, 160, 16))
    d.line([(box[0], box[1] + 32), (box[2], box[1] + 32)], fill=(0, 229, 160, 62), width=1)
    canvas.alpha_composite(lay)
    dd = ImageDraw.Draw(canvas)
    P.text(dd, (box[0] + 16, box[1] + 9), title, P.font(P.MONO_B, 12), (12, 178, 132, 255), 2.6)
    f = P.font(P.MONO, 11)
    tw = P.tw(dd, right, f, 1.8)
    P.text(dd, (box[2] - 16 - tw, box[1] + 10), right, f, (86, 176, 146, 255), 1.8)
    ft = P.font(P.MONO, size)
    ly = box[1] + 42
    for tag, col, txt in lines:
        if ly + size > box[3] - 12:
            break
        P.text(dd, (box[0] + 16, ly), tag, P.font(P.MONO_B, size - 1), tuple(col) + (255,), 1.2)
        P.text(dd, (box[0] + 100, ly), trunc(dd, txt, ft, w - 132), ft, (152, 170, 184, 255), 0.8)
        ly += pitch
    return box


def shot_bg(w, h, seed, col=(0, 229, 160, 80)):
    img = P.backdrop(w, h, seed=seed)
    P.brackets(img, col, inset=28, corner=28)
    return img


def save(img, path, name):
    img.convert("RGB").save(path)
    print("  %-10s %dx%d -> %s" % (name, img.size[0], img.size[1], os.path.basename(path)))


# ------------------------------------------------------------------ 2 trace matrix
TRACE_ROWS = [
    ("INSTALL DIRECTORY", "C:" + R + "Program Files" + R + "Adobe" + R + "Illustrator 2025", "9.8 GB"),
    ("APPDATA  /  ROAMING", "C:" + R + "Users" + R + "ibnus" + R + "AppData" + R + "Roaming" + R + "Adobe", "1.1 GB"),
    ("LOCALAPPDATA  CACHE", "C:" + R + "Users" + R + "ibnus" + R + "AppData" + R + "Local" + R + "Adobe", "318 MB"),
    ("PROGRAMDATA", "C:" + R + "ProgramData" + R + "Adobe" + R + "Illustrator_29", "412 MB"),
    ("REGISTRY  UNINSTALL", "HKLM" + R + "SOFTWARE" + R + "Microsoft" + R + "Windows" + R + "CurrentVersion" + R + "Uninstall" + R + "{F5A1C0E4}", "1 key"),
    ("REGISTRY  PRODUCT", "HKLM" + R + "SOFTWARE" + R + "Adobe" + R + "Illustrator" + R + "29.0", "12 values"),
    ("WINDOWS SERVICE", "AGSService  \u00b7  Adobe Genuine Monitor", "2 services"),
    ("SCHEDULED TASK", R + "Adobe" + R + "Adobe Acrobat Update Task", "1 task"),
    ("START MENU  /  DESKTOP", "C:" + R + "ProgramData" + R + "Microsoft" + R + "Windows" + R + "Start Menu", "18 links"),
    ("RUNNING PROCESS", "Illustrator.exe  \u00b7  CEPHTMLEngine.exe", "2 pids"),
    ("FILE ASSOCIATIONS", ".ai   .ait   .eps   .pdf   \u2192  Illustrator.exe", "9 keys"),
    ("FIREWALL RULES", "Adobe Illustrator 2025  \u00b7  in + out", "2 rules"),
]


def traces(path, b, K):
    RC.BOXES[:] = []
    W, H = 1920, 1080
    img = shot_bg(W, H, 23)
    d = D(img)
    X = 104
    P.text(d, (X, 58), "TRACE MATRIX", P.font(P.MONO_B, 14), (0, 200, 142, 255), 3.2)
    P.text(d, (X + 176, 59), "\u00b7  EVERY PLACE AN INSTALLER WRITES TO", P.font(P.MONO, 13),
           (96, 112, 126, 255), 2.4)
    tb = put(img, b, K["t_title"], (X, 96), "title")
    sb = put(img, b, K["t_sub"], (X, tb[3] + 10), "sub")

    lx = W - 104
    for i, (lab, col, txt) in enumerate([("VENDOR", P.RED, "12 LEFT"), ("ABU", P.GREEN, "0 LEFT")]):
        yy = 100 + i * 34
        tw = P.tw(d, lab, P.font(P.MONO_B, 13), 2.2)
        P.text(d, (lx - 74 - tw, yy), lab, P.font(P.MONO_B, 13), tuple(col) + (255,), 2.2)
        P.text(d, (lx - 66, yy + 1), txt, P.font(P.MONO, 13), (126, 142, 156, 255), 1.4)

    ty = 250
    colx = [X + 20, X + 480, W - 520, W - 330]
    lay = P.L(img)
    dd = ImageDraw.Draw(lay)
    dd.rectangle([X, ty, W - 104, ty + 34], fill=(255, 255, 255, 8))
    dd.line([(X, ty + 34), (W - 104, ty + 34)], fill=(255, 255, 255, 28), width=1)
    img.alpha_composite(lay)
    for cx, lab in [(colx[0], "TRACE"), (colx[1], "WHERE IT HIDES"),
                    (colx[2], "VENDOR UNINSTALLER"), (colx[3], "ABU")]:
        P.text(d, (cx, ty + 10), lab, P.font(P.MONO, 11), (112, 130, 144, 255), 2.2)

    rh = 58
    for i, (lab, pth, size) in enumerate(TRACE_ROWS):
        ry = ty + 34 + i * rh
        if i % 2:
            lay = P.L(img)
            ImageDraw.Draw(lay).rectangle([X, ry, W - 104, ry + rh], fill=(255, 255, 255, 5))
            img.alpha_composite(lay)
        P.text(d, (colx[0], ry + 20), lab, P.font(P.MONO_B, 14), (0, 190, 134, 255), 1.8)
        P.text(d, (colx[1], ry + 21), pth, P.font(P.MONO, 13), (152, 170, 184, 255), 0.6)
        cx = colx[2] + 12
        lay = P.L(img)
        dl = ImageDraw.Draw(lay)
        dl.line([(cx, ry + 27), (cx + 9, ry + 36)], fill=(255, 84, 56, 255), width=2)
        dl.line([(cx + 9, ry + 27), (cx, ry + 36)], fill=(255, 84, 56, 255), width=2)
        img.alpha_composite(lay)
        P.text(d, (cx + 20, ry + 21), "LEFT", P.font(P.MONO_B, 12), (255, 110, 88, 255), 1.8)
        P.text(d, (cx + 78, ry + 22), size, P.font(P.MONO, 12), (150, 104, 96, 255), 0.8)
        cx2 = colx[3] + 12
        lay = P.L(img)
        dl = ImageDraw.Draw(lay)
        dl.line([(cx2, ry + 32), (cx2 + 4, ry + 36), (cx2 + 11, ry + 25)],
               fill=(0, 229, 160, 255), width=2)
        img.alpha_composite(lay)
        P.text(d, (cx2 + 20, ry + 21), "REMOVED", P.font(P.MONO_B, 12), (0, 229, 160, 255), 1.6)

    fy = ty + 34 + len(TRACE_ROWS) * rh + 22
    RC.hairline(img, (X, fy), W - 208, (255, 255, 255, 28))
    RC.mark("table", (X, ty, W - 104, fy))
    stats = ["1 204 ORPHAN KEYS SWEPT", "31 REGISTRY KEYS DELETED", "11.4 GB OVERWRITTEN", "0 LEFT BEHIND"]
    sx = X
    for i, s in enumerate(stats):
        col = (255, 110, 88, 240) if i == 3 else (0, 206, 144, 240)
        t = "\u25b8  " + s
        P.text(d, (sx, fy + 16), t, P.font(P.MONO_B, 13), col, 2.0)
        sx += P.tw(d, t, P.font(P.MONO_B, 13), 2.0) + 54
        if i < 3:
            RC.vline(img, (sx - 30, fy + 14), 22, (255, 255, 255, 30))
    RC.mark("stats", (X, fy + 16, sx, fy + 34))
    RC.check_overlaps()
    save(img, path, "traces")


# ------------------------------------------------------------------ 3 processes
def processes(path, b, K):
    RC.BOXES[:] = []
    W = H = 1200
    img = shot_bg(W, H, 31)
    end = head(img, b, K, "p_title", "p_sub", "TAB 02  /  PROCESS MANAGER", x=78, y=56)
    win = RC.window_procs(0.79)
    wb = RC.place(img, win.img, (78, end + 34), radius=8, blur=34, pad=90)
    RC.mark("window", wb)
    d = D(img)
    fy = wb[3] + 34
    items = [("79", "PROCESSES SEEN"), ("CPU / MEM", "PER PROCESS"), ("KILL TREE", "ONE CLICK")]
    cw = (W - 156) / 3.0
    for i, (v, k) in enumerate(items):
        x = 78 + cw * i
        P.text(d, (x, fy), v, P.font(P.MONO_B, 21), (0, 229, 160, 255), 1.4)
        P.text(d, (x, fy + 30), k, P.font(P.MONO, 12), (100, 116, 130, 255), 2.2)
        if i:
            RC.vline(img, (x - 26, fy - 2), 50, (255, 255, 255, 26))
    RC.mark("stats", (78, fy, W - 78, fy + 52))
    foot(img, b, K, 78, fy + 74)
    RC.check_overlaps()
    save(img, path, "processes")


# ------------------------------------------------------------------ 4 shred
def shred(path, b, K):
    RC.BOXES[:] = []
    W = H = 1200
    img = shot_bg(W, H, 41, col=(255, 84, 56, 90))
    d = D(img)
    end = head(img, b, K, "s_title", "s_sub", "SECURE ERASE  /  3-PASS OVERWRITE", x=78, y=56,
                kcol=(255, 110, 88, 255))
    py = end + 32
    pw = (W - 156 - 2 * 18) / 3.0
    passes = [("PASS 1", "0x00  \u00b7  zero fill", (0, 229, 160)),
              ("PASS 2", "0xFF  \u00b7  one fill", (0, 229, 160)),
              ("PASS 3", "CSPRNG  \u00b7  random bytes", (70, 200, 255))]
    for i, (lab, sub, col) in enumerate(passes):
        x = 78 + i * (pw + 18)
        lay = P.L(img)
        dd = ImageDraw.Draw(lay)
        dd.rounded_rectangle([x, py, x + pw, py + 150], radius=5, fill=(255, 255, 255, 8),
                             outline=tuple(col) + (72,), width=1)
        for gy in range(7):
            for gx in range(22):
                if (gx * 7 + gy * 13 + i * 5) % 5 < 2:
                    dd.rectangle([x + 20 + gx * 13, py + 72 + gy * 11,
                                  x + 20 + gx * 13 + 9, py + 72 + gy * 11 + 6],
                                 fill=tuple(col) + (18 + 34 * ((gx + gy) % 3),))
        img.alpha_composite(lay)
        P.text(d, (x + 20, py + 18), lab, P.font(P.MONO_B, 16), tuple(col) + (255,), 2.6)
        P.text(d, (x + 20, py + 44), sub, P.font(P.MONO, 12), (130, 148, 162, 255), 1.4)
        RC.mark("pass%d" % i, (x, py, x + pw, py + 150))

    lines = [("TRACE", (0, 229, 160), "C:" + R + "Program Files" + R + "Adobe" + R + "Illustrator 2025"),
             ("FILE", (0, 229, 160), "model_assets.bin  \u00b7  412.7 MB"),
             ("PASS", (255, 176, 32), "1 / 2 / 3  \u00b7  overwritten and flushed"),
             ("UNLINK", (0, 229, 160), "handle closed, directory entry removed"),
             ("VERIFY", (70, 200, 255), "0 bytes recoverable  \u00b7  0 name remnants"),
             ("NEXT", (120, 136, 150), "1 204 orphan keys \u2192 HKCU installer cache")]
    tb = term(img, (78, py + 174), W - 156, 262, lines, title="SHRED LOG", right="3 / 3 PASSES")
    RC.mark("log", tb)

    ry = tb[3] + 22
    lay = P.L(img)
    dd = ImageDraw.Draw(lay)
    dd.rounded_rectangle([78, ry, W - 78, ry + 96], radius=5, fill=(255, 255, 255, 6),
                         outline=(255, 84, 56, 70), width=1)
    dd.rectangle([98, ry + 58, W - 98, ry + 64], fill=(255, 255, 255, 16))
    dd.rectangle([98, ry + 58, 138, ry + 64], fill=(255, 84, 56, 235))
    img.alpha_composite(lay)
    P.text(d, (98, ry + 18), "RECOVERY SCAN AFTER WIPE", P.font(P.MONO_B, 13), (255, 120, 96, 235), 2.2)
    P.text(d, (98, ry + 70), "0 FILES FOUND  \u00b7  SIGNATURE CARVE: 0 MATCHES", P.font(P.MONO, 12),
           (128, 146, 160, 255), 1.6)
    tw = P.tw(d, "0%", P.font(P.MONO_B, 13), 0)
    P.text(d, (W - 98 - tw, ry + 18), "0%", P.font(P.MONO_B, 13), (255, 84, 56, 240), 0)
    RC.mark("recovery", (78, ry, W - 78, ry + 96))

    foot(img, b, K, 78, ry + 128, "11.4 GB OVERWRITTEN  \u00b7  26 477 FILES  \u00b7  0 RECOVERABLE")
    RC.check_overlaps()
    save(img, path, "shred")


# ------------------------------------------------------------------ 5 action shot
def action(path, b, K):
    RC.BOXES[:] = []
    W = H = 1200
    img = shot_bg(W, H, 47, col=(255, 84, 56, 95))
    end = head(img, b, K, "o_title", "o_sub", "LIVE REMOVAL  /  68%", x=78, y=56,
                kcol=(255, 110, 88, 255))
    win = RC.window_overlay(0.795)
    wb = RC.place(img, win.img, (72, end + 26), radius=8, blur=40, pad=90)
    RC.mark("window", wb)
    foot(img, b, K, 78, wb[3] + 26)
    RC.check_overlaps()
    save(img, path, "action")


# ------------------------------------------------------------------ 6 banner
def banner(path, b, T):
    RC.BOXES[:] = []
    W, H = 1920, 640
    img = shot_bg(W, H, 53)
    d = D(img)
    X = 84
    ico = Image.open(M.ICON).convert("RGBA").resize((104, 104), Image.LANCZOS)
    img.alpha_composite(ico, (X, 84))
    lay = P.L(img)
    ImageDraw.Draw(lay).rectangle([X, 84, X + 104, 188], outline=(0, 229, 160, 55), width=1)
    img.alpha_composite(lay)
    P.text(d, (X + 126, 88), "ABU", P.font(P.MONO_B, 46), (236, 250, 244, 255), 10)
    P.text(d, (X + 130, 150), "UNINSTALLER", P.font(P.MONO, 20), (120, 140, 156, 255), 5.6)
    b1 = put(img, b, T["h1"], (X, 232), "h1")
    b2 = put(img, b, T["h2"], (X, b1[3] + 6), "h2")
    b3 = put(img, b, T["sub1"], (X, b2[3] + 20), "sub1")
    y = 186
    x = X
    for label, col in [("SHRED", P.GREEN), ("REGISTRY", P.GREEN), ("SERVICES", P.GREEN),
                       ("PROCESSES", P.CYAN)]:
        bx = RC.chip(img, (x, y), label, col, 15)
        x = bx[2] + 10
    rx = W - 90
    for i, (v, k) in enumerate([("107", "PROGRAMS DETECTED"), ("16", "TRACES PER APP"),
                                ("0", "LEFTOVERS")]):
        yy = 122 + i * 134
        tw = P.tw(d, v, P.font(P.MONO_B, 56), 0)
        P.text(d, (rx - tw, yy), v, P.font(P.MONO_B, 56), (0, 229, 160, 255), 0)
        kw = P.tw(d, k, P.font(P.MONO, 13), 2.4)
        P.text(d, (rx - kw, yy + 70), k, P.font(P.MONO, 13), (104, 120, 134, 255), 2.4)
        RC.mark("stat%d" % i, (rx - max(tw, kw), yy, rx, yy + 92))
    RC.vline(img, (W - 520, 110), 440, (255, 255, 255, 26))
    RC.check_overlaps()
    save(img, path, "banner")

if __name__ == "__main__":
    b, K = bake_extra()
    _, T = RC.bake_thai()
    traces(os.path.join(OUT, "promo-2-traces.png"), b, K)
    processes(os.path.join(OUT, "promo-3-processes.png"), b, K)
    shred(os.path.join(OUT, "promo-4-shred.png"), b, K)
    action(os.path.join(OUT, "promo-5-action.png"), b, K)
    banner(os.path.join(OUT, "promo-6-banner.png"), b, T)
    print("done")