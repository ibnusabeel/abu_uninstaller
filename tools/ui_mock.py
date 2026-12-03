# -*- coding: utf-8 -*-
"""Vector mock of the Abu Uninstaller window, drawn entirely with Pillow."""
import os
from PIL import Image, ImageDraw, ImageFilter
import promo_lib as P

ICON = r"C:\Users\ibnus\code\uninstaller\final\preview-256.png"

FG      = (201, 214, 226)
FGDIM   = (107, 124, 140)
FAINT   = (69, 82, 94)
LINE    = (255, 255, 255, 15)
LINE_G  = (86, 255, 189, 36)
PANEL   = (12, 17, 25, 199)
PANEL_2 = (8, 12, 18, 235)


def _rgba(c, a=255):
    return (c[0], c[1], c[2], a)


class Win:
    def __init__(self, s=1.0, w=1320, h=860, procs=False):
        self.s = float(s)
        self.w = int(w * s)
        self.h = int(h * s)
        self.procs = procs
        self.img = Image.new("RGBA", (self.w, self.h), (5, 7, 11, 255))
        self.d = ImageDraw.Draw(self.img)

    # -- primitives -------------------------------------------------
    def u(self, v):
        return v * self.s

    def fnt(self, path, size):
        return P.font(path, size * self.s)

    def t(self, xy, s, size, path=None, fill=FG, track=0.0, anchor="la"):
        f = self.fnt(path or P.MONO, size)
        P.text(self.d, (xy[0] * self.s, xy[1] * self.s), s, f, _rgba(fill), track * self.s, anchor)
        return P.tw(self.d, s, f, track * self.s) / self.s

    def tw(self, s, size, path=None, track=0.0):
        f = self.fnt(path or P.MONO, size)
        return P.tw(self.d, s, f, track * self.s) / self.s

    def tR(self, x_right, y, s, size, path=None, fill=FG, track=0.0):
        w = self.tw(s, size, path, track)
        self.t((x_right - w, y), s, size, path, fill, track)
        return w

    def rect(self, box, fill=None, outline=None, width=1, r=0):
        b = [box[0] * self.s, box[1] * self.s, box[2] * self.s, box[3] * self.s]
        f = _rgba(fill) if fill else None
        o = tuple(outline) if outline else None
        if o and len(o) == 3:
            o = o + (255,)
        if r:
            self.d.rounded_rectangle(b, radius=r * self.s, fill=f, outline=o, width=max(1, int(width * self.s)))
        else:
            self.d.rectangle(b, fill=f, outline=o, width=max(1, int(width * self.s)))

    def line(self, pts, fill, width=1):
        self.d.line([(x * self.s, y * self.s) for (x, y) in pts], fill=_rgba(fill), width=max(1, int(width * self.s)))

    def glow_rect(self, box, color, blur=14, strength=1.0, r=0):
        lay = Image.new("RGBA", self.img.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(lay)
        b = [box[0] * self.s, box[1] * self.s, box[2] * self.s, box[3] * self.s]
        col = _rgba(color)
        if r:
            d.rounded_rectangle(b, radius=r * self.s, fill=col)
        else:
            d.rectangle(b, fill=col)
        lay = lay.filter(ImageFilter.GaussianBlur(blur * self.s))
        if strength < 1.0:
            lay.putalpha(lay.getchannel("A").point(lambda v: int(v * strength)))
        self.img.alpha_composite(lay)

    def dot(self, xy, rad, color):
        c = (xy[0] * self.s, xy[1] * self.s, xy[0] * self.s + rad * self.s, xy[1] * self.s + rad * self.s)
        self.d.ellipse(c, fill=_rgba(color))

    # -- chrome -----------------------------------------------------
    def background(self):
        d = self.d
        W, H = self.w, self.h
        for y in range(H):
            t = y / max(1, H - 1)
            v = (int(6 - 2 * t), int(8 - 2 * t), int(13 - 3 * t))
            d.line([(0, y), (W, y)], fill=v + (255,))
        for (cx, cy, rx, ry, col) in [(0.78, -0.12, 0.55, 0.42, (0, 229, 160, 26)),
                                      (0.04, 1.08, 0.42, 0.4, (70, 200, 255, 18))]:
            lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            dd = ImageDraw.Draw(lay)
            ex, ey = cx * W, cy * H
            dd.ellipse([ex - rx * W, ey - ry * H, ex + rx * W, ey + ry * H], fill=col)
            self.img.alpha_composite(lay.filter(ImageFilter.GaussianBlur(W * 0.09)))

    def chrome(self, proc_count=64, host="DESKTOP-7QK2", user="ibnus", free="212.4 GB", elevated=False):
        S = self.s
        # titlebar
        self.rect((0, 0, self.w / S, 46), fill=(9, 13, 19, 245))
        self.line([(0, 46), (self.w / S, 46)], LINE)
        self.line([(0, 45.4), (self.w / S, 45.4)], (0, 229, 160, 60), 1)
        try:
            ico = Image.open(ICON).convert("RGBA").resize((int(26 * S), int(26 * S)), Image.LANCZOS)
            self.img.alpha_composite(ico, (int(16 * S), int(10 * S)))
        except Exception:
            self.rect((16, 10, 42, 36), outline=(0, 229, 160, 90), r=4)
        self.t((52, 15), "ABU", 15, P.MONO_B, (234, 246, 241), 6.0)
        x = 52 + self.tw("ABU", 15, P.MONO_B, 6.0) + 12
        self.line([(x - 8, 17), (x - 8, 31)], LINE)
        self.t((x, 19), "UNINSTALLER", 9.5, P.MONO, FGDIM, 1.6)
        # elevation badge
        bw = 54
        bxr = self.w / S - 132 - 14
        self.rect((bxr - bw, 13, bxr, 33), fill=(255, 176, 32, 18) if elevated else (255, 255, 255, 12),
                  outline=(255, 176, 32, 80) if elevated else (255, 255, 255, 25), r=3)
        self.dot((bxr - bw + 10, 20), 5, P.AMBER if elevated else FGDIM)
        self.t((bxr - bw + 19, 18), "ADMIN" if elevated else "USER", 9, P.MONO_B,
               P.AMBER if elevated else FGDIM, 1.2)
        # window controls
        x0 = self.w / S - 132
        for i, gl in enumerate(["\u2013", "\u25a1", "\u2715"]):
            cx = x0 + i * 44
            self.t((cx + 14, 13), gl, 13, P.MONO, FAINT if i < 2 else (140, 90, 84))
        # tabs
        self.rect((0, 46, self.w / S, 82), fill=(7, 10, 15, 250))
        self.line([(0, 82), (self.w / S, 82)], LINE)
        tx = 0
        for label, count, active in [("UNINSTALL", None, not self.procs), ("PROCESSES", str(proc_count), self.procs)]:
            w = self.tw(label, 10, P.MONO_B, 1.8)
            pad = 26
            self.rect((tx, 46, tx + w + pad * 2 - 8, 82), fill=(0, 229, 160, 13) if active else None)
            if active:
                self.line([(tx, 81.4), (tx + w + pad * 2 - 8, 81.4)], (0, 229, 160, 255), 2)
                self.glow_rect((tx, 78, tx + w + pad * 2 - 8, 82), (0, 229, 160, 120), 10, 0.9)
            col = P.GREEN if active else FGDIM
            self.dot((tx + pad - 6, 61), 5, col)
            self.t((tx + pad + 6, 57), label, 10, P.MONO_B, col, 1.8)
            if count:
                cw = self.tw(count, 9, P.MONO_B, 0.6) + 14
                cx = tx + pad + 12 + w
                self.rect((cx, 57, cx + cw, 71), fill=(0, 229, 160, 18) if active else (255, 255, 255, 10),
                          outline=(0, 229, 160, 70) if active else (255, 255, 255, 24), r=8)
                self.t((cx + 7, 58.5), count, 9, P.MONO_B, col if active else FGDIM, 0.6)
            tx += pad * 2 + w + 20
        return 82

    def rail(self, apps, sel_index, top=82, n_total=106, foot=True,
             host="DESKTOP-7QK2", user="ibnus", free="212.4 GB"):
        S = self.s
        bot = self.h / S
        self.rect((0, top, 340, bot), fill=(7, 10, 15, 240))
        self.line([(340, top), (340, bot)], LINE)
        # search
        self.rect((14, top + 14, 326, top + 48), fill=(255, 255, 255, 8), outline=(255, 255, 255, 18), r=4)
        self.d.ellipse([24 * S, (top + 24) * S, 32 * S, (top + 32) * S], outline=_rgba(FGDIM), width=int(1.2 * S))
        self.line([(31.5, top + 31.5), (35, top + 35)], FGDIM, 1.2)
        self.t((36, top + 22), "search installed programs", 11.5, P.MONO, (67, 80, 92))
        self.tR(316, top + 21, "/", 9, P.MONO, (61, 74, 86))
        # meta row
        my = top + 58
        self.t((16, my), n_total.__str__() + " targets", 9, P.MONO, FGDIM, 1.4)
        self.tR(326, my, "RESCAN", 9, P.MONO_B, (10, 127, 92), 1.4)
        rw = self.tw("RESCAN", 9, P.MONO_B, 1.4)
        self.tR(326 - rw - 16, my, "GHOSTS", 9, P.MONO_B, (10, 127, 92), 1.4)
        rw2 = self.tw("GHOSTS", 9, P.MONO_B, 1.4)
        self.rect((326 - rw - 16 - rw2 - 56, my - 3, 326 - rw - 16 - rw2 - 8, my + 12),
                  fill=(255, 255, 255, 7), outline=(255, 255, 255, 20), r=3)
        self.t((326 - rw - 16 - rw2 - 50, my), "NAME", 9, P.MONO, FGDIM, 1.2)
        # list
        y = top + 80
        row_h = 40
        for i, a in enumerate(apps):
            active = (i == sel_index)
            if active:
                self.rect((8, y, 332, y + row_h - 1), fill=(0, 229, 160, 18))
                self.rect((8, y, 10, y + row_h - 1), fill=(0, 229, 160, 255))
            name_col = (234, 255, 247) if active else (185, 200, 212)
            self.t((28, y + 7), a["name"], 12.5, P.UI, name_col)
            self.tR(322, y + 8, a.get("ver", ""), 9.5, P.MONO, (78, 93, 106))
            self.t((28, y + 25), a.get("pub", ""), 9.5, P.MONO, (79, 143, 121) if active else (74, 87, 100))
            y += row_h
        # footer
        if foot:
            fy = bot - 76
            self.rect((0, fy, 340, bot), fill=(0, 0, 0, 56))
            self.line([(0, fy), (340, fy)], LINE)
            rows = [("HOST", host), ("USER", user), ("DISK FREE", free), ("ENGINE", "v2.0.0 / rust")]
            yy = fy + 11
            for k, v in rows:
                self.t((16, yy), k, 9, P.MONO, (63, 76, 88), 1.0)
                self.tR(326, yy, v, 9, P.MONO, (111, 139, 153), 1.0)
                yy += 14
        return top + 80 + row_h * len(apps)

    # -- stage: uninstall view --------------------------------------
    def stage_apps(self, app, stats, targets, sel_bytes, opts, top=82, busy=False):
        S = self.s
        right = self.w / S
        x0 = 340 + 22
        y = top + 20
        # head
        self.t((x0, y), app["scope"], 9.5, P.MONO_B, (0, 168, 121), 2.2)
        self.t((x0, y + 16), app["name"], 21, P.MONO_B, (232, 244, 239))
        self.t((x0, y + 46), app["sub"], 10, P.MONO, (85, 99, 111), 0.6)
        # action buttons
        bx = right - 22
        btns = [("SCAN TRACES", (4, 10, 9), (0, 229, 160, 235), None),
                ("FORCED UNINSTALL", (255, 176, 32), (255, 176, 32, 16), (255, 176, 32, 110)),
                ("OPEN FOLDER", (140, 156, 170), (255, 255, 255, 10), (255, 255, 255, 34))]
        for label, tcol, fillc, linec in btns:
            w = self.tw(label, 9.5, P.MONO_B, 1.9) + 34
            bx -= w
            if fillc and fillc[3] > 200:
                self.glow_rect((bx, y + 4, bx + w, y + 34), (0, 229, 160, 130), 16, 0.8, r=3)
            self.rect((bx, y + 4, bx + w, y + 34), fill=fillc, outline=linec, r=3)
            self.t((bx + 17, y + 13), label, 9.5, P.MONO_B, tcol, 1.9)
            bx -= 8
        # stats strip
        sy = y + 70
        self.rect((x0, sy, right - 22, sy + 54), outline=(255, 255, 255, 15), r=5)
        cells = [(k, v, hot) for (k, v, hot) in stats]
        cw = (right - 22 - x0) / len(cells)
        for i, (k, v, hot) in enumerate(cells):
            cx = x0 + cw * i
            if i:
                self.line([(cx, sy + 1), (cx, sy + 53)], (255, 255, 255, 15))
            self.t((cx + 13, sy + 9), k, 8.5, P.MONO, (69, 82, 94), 1.8)
            self.t((cx + 13, sy + 22), v, 16, P.MONO_B, (255, 84, 56) if hot else (215, 230, 224))
        # panel head
        py = sy + 70
        self.t((x0, py), "DISCOVERED TRACES", 9.5, P.MONO_B, (116, 134, 148), 2.0)
        self.tR(right - 24, py, "NONE", 9.5, P.MONO_B, (0, 168, 121), 1.4)
        self.tR(right - 84, py, "ALL", 9.5, P.MONO_B, (0, 168, 121), 1.4)
        self.line([(x0 - 2, py + 16), (right - 22, py + 16)], LINE)
        # target rows
        ty = py + 26
        trows = targets
        avail = (self.h / S) - 190 - ty
        rh = min(41, avail / max(1, len(trows)))
        self.target_y = []
        for i, tr in enumerate(trows):
            on = tr.get("on", True)
            ry = ty + rh * i
            self.target_y.append(ry + rh / 2)
            if tr.get("hot"):
                self.rect((x0 - 2, ry, right - 22, ry + rh - 2), fill=(255, 84, 56, 10))
                self.rect((x0 - 2, ry, x0 - 1.2, ry + rh - 2), fill=(255, 84, 56, 200))
            if not on:
                pass
            self.rect((x0 + 4, ry + rh / 2 - 7, x0 + 18, ry + rh / 2 + 7), fill=(0, 229, 160, 40) if on else None,
                      outline=(0, 229, 160, 90) if on else (255, 255, 255, 40), r=2)
            if on:
                self.line([(x0 + 7.5, ry + rh / 2), (x0 + 9.5, ry + rh / 2 + 3), (x0 + 14.5, ry + rh / 2 - 4)],
                          P.GREEN, 1.8)
            self.t((x0 + 30, ry + 4), tr["label"], 9, P.MONO, (185, 139, 42) if tr.get("risk") else (10, 145, 105), 1.5)
            self.t((x0 + 30, ry + 18), tr["path"], 11, P.MONO, (147, 164, 177))
            self.tR(right - 24, ry + 8, tr["size"], 10.5, P.MONO, (126, 147, 160))
            self.tR(right - 24, ry + 21, tr.get("meta", ""), 8.5, P.MONO, (63, 76, 88))
            if i:
                self.line([(x0 + 30, ry), (right - 24, ry)], (255, 255, 255, 10))
        # options grid
        oy = self.h / S - 116
        self.line([(x0 - 2, oy - 8), (right - 22, oy - 8)], LINE)
        cols = 3
        cw2 = (right - 22 - x0) / cols
        for i, (label, on) in enumerate(opts):
            cx = x0 + cw2 * (i % cols)
            cy = oy + 6 + 20 * (i // cols)
            self.rect((cx + 2, cy + 2, cx + 14, cy + 14), fill=(0, 229, 160, 40) if on else None,
                      outline=(0, 229, 160, 90) if on else (255, 255, 255, 40), r=2)
            if on:
                self.line([(cx + 5, cy + 8), (cx + 7, cy + 10.5), (cx + 12, cy + 3.5)], P.GREEN, 1.6)
            self.t((cx + 22, cy + 1), label, 10.5, P.UI, (125, 142, 156) if on else (90, 104, 116))
        # action bar
        by = self.h / S - 52
        self.rect((0, by, self.w / S, self.h / S), fill=(6, 9, 14, 250))
        self.line([(0, by), (self.w / S, by)], LINE)
        self.t((x0, by + 15), sel_bytes[0], 10.5, P.MONO, (126, 147, 160), 0.8)
        self.t((x0 + self.tw(sel_bytes[0], 10.5, P.MONO, 0.8) + 12, by + 15), "/", 10.5, P.MONO, (51, 61, 71))
        self.t((x0 + self.tw(sel_bytes[0], 10.5, P.MONO, 0.8) + 26, by + 15), sel_bytes[1], 10.5, P.MONO_B, (215, 230, 224))
        w = self.tw("REMOVE", 10, P.MONO_B, 2.0) + 62
        self.glow_rect((right - 22 - w, by + 10, right - 22, by + 42), (255, 84, 56, 90), 16, 0.75, r=3)
        self.rect((right - 22 - w, by + 10, right - 22, by + 42), fill=(255, 84, 56, 40),
                  outline=(255, 84, 56, 120), r=3)
        self.rect((right - 22 - w + 14, by + 19, right - 22 - w + 26, by + 33), outline=None, fill=None)
        # trash glyph
        gx = right - 22 - w + 16
        self.line([(gx, by + 22), (gx + 12, by + 22)], (255, 143, 123), 1.6)
        self.line([(gx + 4, by + 22), (gx + 4, by + 19), (gx + 8, by + 19), (gx + 8, by + 22)], (255, 143, 123), 1.6)
        self.line([(gx + 2, by + 22), (gx + 3, by + 32)], (255, 143, 123), 1.4)
        self.line([(gx + 3, by + 32), (gx + 9, by + 32)], (255, 143, 123), 1.4)
        self.line([(gx + 9, by + 32), (gx + 10, by + 22)], (255, 143, 123), 1.4)
        self.t((right - 22 - w + 34, by + 19), "REMOVE", 10, P.MONO_B, (255, 143, 123), 2.0)
        return by

    # -- stage: process manager -------------------------------------
    def stage_procs(self, rows, top=82, filt="ALL", note=("64 processes / 3.9% cpu / 61.2 GB ram", True)):
        S = self.s
        right = self.w / S
        x0 = 340 + 18
        y = top + 16
        self.t((x0, y), "PROCESS MANAGER", 9, P.MONO, (10, 127, 92), 2.4)
        self.t((x0, y + 16), "LIVE PROCESS TREE", 15, P.MONO_B, (232, 244, 239))
        self.tR(right - 22, y + 6, "FREEZE / THAW \u00b7 END TASK \u00b7 REVEAL", 9, P.MONO, FGDIM, 1.4)
        # filter pills
        py = y + 44
        px = x0
        for label in ["ALL", "APPS", "SYSTEM", "FROZEN"]:
            w = self.tw(label, 9, P.MONO_B, 1.6) + 26
            on = (label == filt)
            self.rect((px, py, px + w, py + 22), fill=(0, 229, 160, 26) if on else (255, 255, 255, 7),
                      outline=(0, 229, 160, 90) if on else (255, 255, 255, 18), r=11)
            self.t((px + 13, py + 7), label, 9, P.MONO_B, P.GREEN if on else FGDIM, 1.6)
            px += w + 8
        self.tR(right - 22, py + 7, rows[0].get("count", "64 SHOWN"), 9, P.MONO, (75, 88, 100), 1.6)
        # table
        ty = py + 34
        cols = [(x0 + 6, "PID"), (x0 + 74, "NAME"), (x0 + 268, "CPU"), (x0 + 322, "MEM"), (x0 + 400, "THR"),
                (x0 + 442, "IMAGE PATH"), (right - 22, "ACT")]
        self.rect((x0 - 2, ty, right - 22, ty + 20), fill=(255, 255, 255, 8))
        for cx, lab in cols:
            if lab == "ACT":
                self.tR(cx, ty + 6, lab, 8.5, P.MONO, (75, 88, 100), 1.8)
            else:
                self.t((cx, ty + 6), lab, 8.5, P.MONO, (75, 88, 100), 1.8)
        rh = 26
        ry = ty + 22
        for i, r in enumerate(rows):
            if r.get("sel"):
                self.rect((x0 - 2, ry, right - 22, ry + rh - 1), fill=(0, 229, 160, 22))
                self.rect((x0 - 2, ry, x0 - 1, ry + rh - 1), fill=(0, 229, 160, 255))
            self.t((x0 + 6, ry + 8), r["pid"], 10, P.MONO, (126, 147, 160))
            self.t((x0 + 74, ry + 8), r["name"], 10.5, P.MONO, (215, 230, 224) if r.get("sel") else (170, 188, 200))
            if r.get("badge"):
                bw = self.tw(r["badge"], 8, P.MONO_B, 1.2) + 12
                bx = x0 + 74 + self.tw(r["name"], 10.5, P.MONO) + 10
                col = r.get("badge_color", P.RED)
                self.rect((bx, ry + 7, bx + bw, ry + 19), fill=col + (30,), outline=col + (90,), r=2)
                self.t((bx + 6, ry + 9), r["badge"], 8, P.MONO_B, col, 1.2)
            cpu = float(r["cpu"].strip("%"))
            col = P.RED if cpu > 20 else (P.AMBER if cpu > 5 else (126, 147, 160))
            if cpu > 20:
                self.glow_rect((x0 + 268, ry + 9, x0 + 268 + min(30, cpu), ry + 16), (255, 84, 56, 120), 8, 0.9)
            self.t((x0 + 268, ry + 8), r["cpu"], 10, P.MONO_B if cpu > 5 else P.MONO, col)
            self.t((x0 + 322, ry + 8), r["mem"], 10, P.MONO, (170, 188, 200))
            self.t((x0 + 400, ry + 8), r["thr"], 10, P.MONO, (100, 118, 132))
            self.t((x0 + 442, ry + 8), r.get("path", ""), 9.5, P.MONO, (88, 104, 118))
            # action buttons
            for j, (lab, col2) in enumerate([("END", P.RED), ("FRZ", (70, 200, 255)), ("DIR", FGDIM)]):
                bx2 = right - 22 - (3 - j) * 40
                self.rect((bx2, ry + 5, bx2 + 34, ry + 21), fill=(255, 255, 255, 8),
                          outline=(255, 255, 255, 22), r=2)
                self.t((bx2 + 9, ry + 8), lab, 8, P.MONO_B, col2, 1.0)
            if i:
                self.line([(x0 + 6, ry), (right - 24, ry)], (255, 255, 255, 8))
            ry += rh
        # note bar
        ny = self.h / S - 46
        self.rect((0, ny, self.w / S, self.h / S), fill=(6, 9, 14, 250))
        self.line([(0, ny), (self.w / S, ny)], LINE)
        self.dot((x0 + 4, ny + 18), 6, P.GREEN if note[1] else P.RED)
        self.t((x0 + 16, ny + 14), note[0], 10, P.MONO, P.GREEN if note[1] else P.RED, 0.6)
        return ny

    # -- overlay: purge in progress --------------------------------
    def overlay(self, app_name, pct, step, console, metrics, bar_label="ERASING FILE 18 402 / 26 477",
                console_fs=1.0, console_max=99):
        S = self.s
        W, H = self.w / S, self.h / S
        self.rect((0, 0, W, H), fill=(3, 5, 9, 246))
        # halo
        self.glow_rect((W * 0.5 - 380, H * 0.42, W * 0.5 + 380, H * 0.42 + 200), (0, 229, 160, 26), 120, 1.0)
        cx = W / 2
        self.t((cx, 84), "PURGE SEQUENCE", 9.5, P.MONO_B, (10, 127, 92), 5.0, anchor="ma")
        self.t((cx, 104), app_name, 30, P.MONO_B, (234, 250, 245), 0, anchor="ma")
        self.t((cx, 146), step, 10, P.MONO, (90, 122, 116), 1.6, anchor="ma")
        # progress bar
        bw = W * 0.56
        bx = cx - bw / 2
        by = 186
        self.rect((bx, by, bx + bw, by + 10), fill=(255, 255, 255, 16))
        fw = bw * pct
        self.glow_rect((bx, by - 2, bx + fw, by + 12), (0, 229, 160, 200), 14, 1.0)
        self.rect((bx, by, bx + fw, by + 10), fill=(0, 229, 160, 255))
        # tick marks
        for i in range(1, 10):
            tx = bx + bw * i / 10
            self.line([(tx, by - 4), (tx, by + 14)], (255, 255, 255, 20), 1)
        self.t((bx, by + 18), bar_label, 9, P.MONO, (90, 108, 120), 1.4)
        pctxt = "%d.0%%" % int(pct * 100)
        self.tR(bx + bw, by + 18, pctxt, 12, P.MONO_B, P.GREEN, 1.0)
        # metric cells
        my = by + 56
        n = len(metrics)
        cw = (bw * 1.25) / n
        mx = cx - (cw * n) / 2
        for i, (k, v, hot) in enumerate(metrics):
            self.rect((mx + i * cw + 2, my, mx + (i + 1) * cw - 2, my + 46), fill=(255, 255, 255, 6),
                      outline=(255, 255, 255, 16), r=3)
            self.t((mx + i * cw + 14, my + 8), k, 8, P.MONO, (69, 82, 94), 1.6)
            self.t((mx + i * cw + 14, my + 20), v, 14, P.MONO_B, (255, 84, 56) if hot else (226, 240, 234))
        # console
        cy0 = my + 62
        cstep = 17 * console_fs
        csize = 9.5 * console_fs
        rows = min(len(console), console_max)
        ch = min(H - cy0 - 40, 22 + rows * cstep + 26)
        self.rect((cx - (bw * 1.25) / 2, cy0, cx + (bw * 1.25) / 2, cy0 + ch), fill=(4, 7, 11, 240),
                  outline=(0, 229, 160, 40), r=4)
        self.rect((cx - (bw * 1.25) / 2, cy0, cx + (bw * 1.25) / 2, cy0 + 22), fill=(0, 229, 160, 14))
        self.t((cx - (bw * 1.25) / 2 + 12, cy0 + 6), "TRACE ENGINE \u00b7 STREAMING", 8.5, P.MONO, (10, 145, 105), 2.0)
        ly = cy0 + 32
        for i, (tag, col, txt_) in enumerate(console[:rows]):
            if ly > cy0 + ch - 16:
                break
            self.t((cx - (bw * 1.25) / 2 + 14, ly), tag, csize, P.MONO_B, col, 0.8)
            self.t((cx - (bw * 1.25) / 2 + 14 + self.tw(tag, csize, P.MONO_B, 0.8) + 10, ly), txt_, csize, P.MONO,
                   (168, 186, 198))
            ly += cstep
        # caret
        self.t((cx, cy0 + ch + 14), "\u25b8 ESC to abort \u00b7 every write is overwritten with random bytes before unlink",
               8.5, P.MONO, (58, 72, 84), 0, anchor="ma")
