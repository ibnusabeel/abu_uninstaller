import sys
sys.path.insert(0, r"C:\Users\ibnus\code\uninstaller\tools")
from PIL import Image
import glob, os
for p in sorted(glob.glob(r"C:\Users\ibnus\code\uninstaller\promo\poster-*[0-9].png")):
    im = Image.open(p)
    g = im.convert("L")
    hist = g.histogram()
    tot = sum(hist)
    dark = sum(hist[:40]) / tot
    bright = sum(hist[150:]) / tot
    print(os.path.basename(p), im.size, "dark %.3f bright %.3f mean %.1f" % (dark, bright, sum(i*h for i,h in enumerate(hist))/tot))
