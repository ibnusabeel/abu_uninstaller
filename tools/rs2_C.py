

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