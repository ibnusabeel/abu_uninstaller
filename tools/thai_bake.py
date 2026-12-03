# -*- coding: utf-8 -*-
"""Bake text with Thai shaping through GDI (Pillow here lacks libraqm)."""
import os, json, subprocess, hashlib
from PIL import Image

ROOT = r"C:\Users\ibnus\code\uninstaller"
TOOLS = os.path.join(ROOT, "tools")
CACHE = os.path.join(ROOT, "promo", "_th")
PS1 = os.path.join(TOOLS, "thai_render.ps1")


class ThaiBaker:
    def __init__(self):
        os.makedirs(CACHE, exist_ok=True)
        self.items = {}
        self.specs = []

    def add(self, text, family="Leelawadee UI", size=48, bold=False, color="#E8F0F8"):
        key = hashlib.sha1(("%s|%s|%s|%s|%s" % (text, family, size, bold, color)).encode("utf-8")).hexdigest()[:16]
        if key not in self.items:
            self.items[key] = None
            self.specs.append({"id": key, "text": text, "family": family, "size": size,
                               "bold": bool(bold), "color": color})
        return key

    def bake(self):
        if not self.specs:
            return
        sp = os.path.join(CACHE, "_spec.json")
        with open(sp, "w", encoding="utf-8") as f:
            json.dump(self.specs, f, ensure_ascii=False)
        cmd = ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
               "-File", PS1, "-SpecPath", sp, "-OutDir", CACHE]
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0:
            raise RuntimeError("GDI bake failed: %s %s" % (r.stdout, r.stderr))
        for s in self.specs:
            p = os.path.join(CACHE, s["id"] + ".png")
            im = Image.open(p).convert("RGBA")
            bb = im.getbbox()
            if bb:
                im = im.crop(bb)
            self.items[s["id"]] = im
        self.specs = []

    def get(self, key):
        im = self.items.get(key)
        if im is None:
            raise KeyError("bake() was not called before get(%r)" % key)
        return im

    def size(self, key):
        return self.get(key).size

    def paste(self, img, xy, key, anchor="lt", opacity=1.0):
        im = self.get(key)
        if opacity < 1.0:
            im = im.copy()
            im.putalpha(im.getchannel("A").point(lambda v: int(v * opacity)))
        w, h = im.size
        x, y = xy
        if anchor[0] == "m":
            x -= w // 2
        elif anchor[0] == "r":
            x -= w
        if anchor[1] == "m":
            y -= h // 2
        elif anchor[1] == "b":
            y -= h
        img.alpha_composite(im, (int(x), int(y)))
        return (int(x), int(y), w, h)
