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