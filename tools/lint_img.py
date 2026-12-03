# -*- coding: utf-8 -*-
"""Structural linter for rendered promo images: ink coverage per region."""
import sys
from PIL import Image

def stats(path, regions):
    im = Image.open(path).convert("RGB")
    W, H = im.size
    px = im.load()
    print("%-28s %dx%d" % (path.split(chr(92))[-1], W, H))
    for name, (x0, y0, x1, y1) in regions:
        x0, y0, x1, y1 = int(x0*W), int(y0*H), int(x1*W), int(y1*H)
        tot = 0; lit = 0; maxl = 0
        for y in range(y0, min(y1, H), 2):
            for x in range(x0, min(x1, W), 2):
                r, g, b = px[x, y]
                l = (r + g + b) / 3
                tot += 1
                if l > 70:
                    lit += 1
                if l > maxl: maxl = l
        print("   %-22s ink %.2f%%  maxluma %d" % (name, 100.0*lit/max(1,tot), maxl))

if __name__ == "__main__":
    stats(sys.argv[1], [
      ("titlebar",  (0, 0, 1, 0.055)),
      ("tabs",      (0, 0.055, 1, 0.095)),
      ("rail",      (0, 0.095, 0.257, 1.0)),
      ("stage-head",(0.26, 0.10, 1.0, 0.19)),
      ("stats",     (0.26, 0.18, 1.0, 0.25)),
      ("targets",   (0.26, 0.26, 1.0, 0.84)),
      ("opts",      (0.26, 0.85, 1.0, 0.93)),
      ("actionbar", (0.26, 0.94, 1.0, 1.0)),
    ])
