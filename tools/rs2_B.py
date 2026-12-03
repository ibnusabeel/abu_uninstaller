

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