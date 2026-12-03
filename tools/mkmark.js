
"use strict";
// Abu Uninstaller mark: rounded-square badge, gradient ring, bold gradient "A".
const fs = require("fs");
const zlib = require("zlib");

const C = {
  bgTop:   [0x0d, 0x16, 0x2b],
  bgBot:   [0x04, 0x06, 0x0d],
  v:       [0xa7, 0x8b, 0xfa],   // violet 400
  c:       [0x22, 0xd3, 0xee],   // cyan 400
};

// ---- signed distance helpers (design space = 1000x1000) ----
function sdRoundRect(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - (halfW - r);
  const qy = Math.abs(py - cy) - (halfH - r);
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
  return Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(qx, qy), 0) - r;
}
function sdSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const wx = px - ax, wy = py - ay;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (vx * vx + vy * vy)));
  const dx = wx - vx * t, dy = wy - vy * t;
  return Math.sqrt(dx * dx + dy * dy);
}

const BG_INSET = 46, BG_R = 196;
const RING_C = 66, RING_W = 17;
const APEX = [500, 250], FOOT_L = [292, 778], FOOT_R = [708, 778], LEG_W = 58;
const BAR_Y = 602, BAR_W = 41;
// crossbar endpoints (between the legs, slightly inside)
const BAR_L = [366, BAR_Y], BAR_R = [634, BAR_Y];

function mix(a, b, t) { return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t]; }

function sampleColor(x, y) {
  const dBadge = sdRoundRect(x, y, 500, 500, 500 - BG_INSET, 500 - BG_INSET, BG_R);
  if (dBadge > 0) return null;

  let col, alpha = 1;

  // badge background: vertical gradient + diagonal shine
  const bg = mix(C.bgTop, C.bgBot, Math.min(1, Math.max(0, (y - BG_INSET) / (1000 - 2 * BG_INSET))));
  col = bg.slice();
  const shine = ((x * 0.62 + y * 0.78) / 1000);
  const s = Math.max(0, 1 - Math.abs(shine - 0.30) * 7) * 0.10;
  if (s > 0) col = mix(col, [255, 255, 255], s);

  // gradient used by ring + glyph, on the diagonal
  const gt = Math.min(1, Math.max(0, ((x - 140) * 0.55 + (y - 140) * 0.72) / 720));
  const grad = mix(C.v, C.c, gt);

  // faint inner vignette so the glyph reads
  const dGlyph = Math.min(
    sdSegment(x, y, APEX[0], APEX[1], FOOT_L[0], FOOT_L[1]),
    sdSegment(x, y, APEX[0], APEX[1], FOOT_R[0], FOOT_R[1]),
    sdSegment(x, y, BAR_L[0], BAR_L[1], BAR_R[0], BAR_R[1])
  ) - LEG_W;

  // soft glow around the glyph
  if (dGlyph < 150 && dGlyph > -1) {
    const g = Math.exp(-(dGlyph + 2) / 78) * 0.30;
    col = mix(col, grad, g);
  }

  // glyph
  if (dGlyph < 0) {
    col = grad.slice();
    // vertical sheen on the letter
    const sheen = Math.max(0, 1 - Math.abs((y - 300) / 260)) * 0.16;
    if (sheen > 0) col = mix(col, [255, 255, 255], sheen);
  }

  // ring
  const dRing = Math.abs(sdRoundRect(x, y, 500, 500, 500 - RING_C, 500 - RING_C, BG_R - RING_C + BG_INSET)) - RING_W;
  if (dRing < 0) col = grad.slice();

  // edge softness on the badge outline
  if (dBadge > -3) alpha = 1 + dBadge / 3;
  return [col[0], col[1], col[2], alpha];
}

function render(size) {
  const SS = 4;
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = ((x + (sx + 0.5) / SS) / size) * 1000;
          const py = ((y + (sy + 0.5) / SS) / size) * 1000;
          const s = sampleColor(px, py);
          if (!s) continue;
          r += s[0] * s[3]; g += s[1] * s[3]; b += s[2] * s[3]; a += s[3];
        }
      }
      const n = SS * SS;
      const i = (y * size + x) * 4;
      if (a <= 0) { out[i] = out[i+1] = out[i+2] = out[i+3] = 0; continue; }
      out[i]     = Math.round(Math.min(255, r / a));
      out[i + 1] = Math.round(Math.min(255, g / a));
      out[i + 2] = Math.round(Math.min(255, b / a));
      out[i + 3] = Math.round(Math.min(255, (a / n) * 255));
    }
  }
  return out;
}

function png(w, h, rgba) {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0;
    rgba.copy(raw, y * (1 + w * 4) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

let table = null;
function crc32(buf) {
  if (!table) {
    table = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0, 0);
  return Buffer.concat([len, body, crc]);
}

function ico(sizes) {
  const imgs = sizes.map((s) => ({ s, png: png(s, s, render(s)) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(imgs.length, 4);
  const dirs = [];
  let offset = 6 + 16 * imgs.length;
  for (const im of imgs) {
    const d = Buffer.alloc(16);
    d[0] = im.s >= 256 ? 0 : im.s;
    d[1] = im.s >= 256 ? 0 : im.s;
    d[2] = 0; d[3] = 0;
    d.writeUInt16LE(1, 4); d.writeUInt16LE(32, 6);
    d.writeUInt32LE(im.png.length, 8); d.writeUInt32LE(offset, 12);
    offset += im.png.length;
    dirs.push(d);
  }
  return Buffer.concat([header, ...dirs, ...imgs.map((i) => i.png)]);
}

const target = process.argv[2] || ".";
fs.mkdirSync(target, { recursive: true });
const write = (p, buf) => { fs.writeFileSync(p, buf); console.log(p, buf.length); };

const r128 = render(128);
write(require("path").join(target, "preview-256.png"), png(256, 256, render(256)));
write(require("path").join(target, "preview-128.png"), png(128, 128, r128));
write(require("path").join(target, "preview-32.png"), png(32, 32, render(32)));
write(require("path").join(target, "preview-48.png"), png(48, 48, render(48)));
write(require("path").join(target, "icon-128.rgba"), r128);
write(require("path").join(target, "icon.ico"), ico([16, 24, 32, 48, 64, 128, 256]));

// ------------- final asset emission -------------
if (process.argv[2] === "final") {
  const path = require("path");
  const w = (p, b) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); console.log(p, b.length); };
  const r128 = render(128);
  w("icons/icon-128.rgba", r128);
  w("icons/icon.ico", ico([16, 24, 32, 48, 64, 128, 256]));
  w("icons/icon.png", png(256, 256, render(256)));
  w("icons/128x128.png", png(128, 128, r128));
  w("icons/128x128@2x.png", png(256, 256, render(256)));
  w("icons/32x32.png", png(32, 32, render(32)));
  w("ui/logo.png", png(128, 128, r128));
  w("ui/logo-lg.png", png(256, 256, render(256)));
}

