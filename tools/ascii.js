
"use strict";
// ASCII look at a PNG (no deps): decode our own zlib PNG and print a coarse map.
const fs = require("fs"), zlib = require("zlib");
function decode(file) {
  const buf = fs.readFileSync(file);
  let off = 8, w = 0, h = 0, idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); }
    if (type === "IDAT") idat.push(data);
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(w * 4);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (w * 4 + 1)];
    const line = raw.subarray(y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1));
    const cur = Buffer.alloc(w * 4);
    for (let x = 0; x < w * 4; x++) {
      const a = x >= 4 ? cur[x - 4] : 0, b = prev[x], c = x >= 4 ? prev[x - 4] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : (pb <= pc ? b : c); }
      cur[x] = v & 255;
    }
    cur.copy(out, y * w * 4); prev = cur;
  }
  return { w, h, data: out };
}
const { w, h, data } = decode(process.argv[2]);
const COLS = Number(process.argv[3] || 56);
const rows = Math.round((COLS * h / w) * 0.5);
const ramp = " .:-=+*#%@";
let out = [];
for (let ry = 0; ry < rows; ry++) {
  let line = "";
  for (let rx = 0; rx < COLS; rx++) {
    let lum = 0, alpha = 0, n = 0;
    const x0 = Math.floor(rx * w / COLS), x1 = Math.max(x0 + 1, Math.floor((rx + 1) * w / COLS));
    const y0 = Math.floor(ry * h / rows), y1 = Math.max(y0 + 1, Math.floor((ry + 1) * h / rows));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      const a = data[i + 3] / 255;
      lum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255 * a;
      alpha += a; n++;
    }
    const L = lum / n;
    const idx = Math.min(ramp.length - 1, Math.round(L * (ramp.length - 1) * 1.9));
    line += alpha / n < 0.12 ? " " : ramp[idx];
  }
  out.push(line);
}
console.log(out.join("\n"));
