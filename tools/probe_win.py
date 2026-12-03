import sys, os
sys.path.insert(0, r"C:\Users\ibnus\code\uninstaller\tools")
from PIL import Image
import render_common as RC

w = RC.window_apps(1.0)
im = w.img.convert("RGB")
W, H = im.size
px = im.load()
for x in [1300, 1310, 1318, 1319]:
    hits = []
    for y in range(H):
        r, g, b = px[x, y]
        if r + g + b > 150:
            hits.append((y, (r, g, b)))
    print("x=%d  n=%d" % (x, len(hits)), hits[:6])
