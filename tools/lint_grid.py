# -*- coding: utf-8 -*-
"""Grid + text-presence linter for promo canvases."""
import sys
from PIL import Image

def grid(path, cols=16, rows=9):
    im = Image.open(path).convert("L")
    W, H = im.size
    px = im.load()
    print("%s  %dx%d" % (path.split(chr(92))[-1], W, H))
    print("    " + "".join("%3d" % c for c in range(cols)))
    for r in range(rows):
        y0, y1 = int(r * H / rows), int((r + 1) * H / rows)
        line = "%2d  " % r
        for c in range(cols):
            x0, x1 = int(c * W / cols), int((c + 1) * W / cols)
            n = t = 0
            for y in range(y0, y1, 3):
                for x in range(x0, x1, 3):
                    t += 1
                    if px[x, y] > 78:
                        n += 1
            v = int(100.0 * n / max(1, t))
            line += ("%3s" % (v if v else "."))
        print(line)

def edge(path, band=96):
    im = Image.open(path).convert("L")
    W, H = im.size
    px = im.load()
    def cov(x0, y0, x1, y1):
        n = t = 0
        for y in range(y0, y1, 2):
            for x in range(x0, x1, 2):
                t += 1
                if px[x, y] > 78: n += 1
        return 100.0 * n / max(1, t)
    print("margins: top %.1f%% bottom %.1f%% left %.1f%% right %.1f%%" % (
        cov(0, 0, W, band), cov(0, H - band, W, H), cov(0, 0, band, H), cov(W - band, 0, W, H)))

if __name__ == "__main__":
    for p in sys.argv[1:]:
        grid(p)
        edge(p)
