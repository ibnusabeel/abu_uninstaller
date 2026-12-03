const fs = require("fs");
const zlib = require("zlib");

const S = 256;
// RGBA raw scanlines
const raw = Buffer.alloc(S * (1 + S * 4));
for (let y = 0; y < S; y++) {
  const rowStart = y * (1 + S * 4);
  raw[rowStart] = 0;
  for (let x = 0; x < S; x++) {
    const i = rowStart + 1 + x * 4;
    const cx = x - 128, cy = y - 128;
    const d = Math.sqrt(cx * cx + cy * cy);
    // dark background circle
    let r = 5, g = 7, b = 11, a = 255;
    if (d < 118) {
      // radial glow
      const t = 1 - d / 118;
      r = Math.round(6 + 0 * t);
      g = Math.round(14 + 190 * t * t);
      b = Math.round(18 + 60 * t * t);
    }
    // ring
    if (d > 104 && d < 112) {
      r = 0; g = 229; b = 160;
    }
    // delete slash
    const dx = Math.abs(cx + cy) / Math.SQRT2;
    if (dx < 8 && d < 92) {
      r = 255; g = 84; b = 56;
    }
    // inner X mark
    const ring = d > 40 && d < 52;
    const diag1 = Math.abs(cx - cy) < 9 && d < 46;
    const diag2 = Math.abs(cx + cy) < 9 && d < 46;
    if ((diag1 || diag2) && d > 18) {
      r = 0; g = 229; b = 160;
    }
    if (ring) { r = 0; g = 229; b = 160; }
    if (d >= 120) { a = 0; }
    raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = a;
  }
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const body = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0, 0);
  return Buffer.concat([len, body, crc]);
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

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8;
ihdr[9] = 6;
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

// PNG-in-ICO
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);
const dir = Buffer.alloc(16);
dir[0] = 0;
dir[1] = 0;
dir[2] = 0;
dir[3] = 0;
dir.writeUInt16LE(1, 4);
dir.writeUInt16LE(32, 6);
dir.writeUInt32LE(png.length, 8);
dir.writeUInt32LE(22, 12);

fs.writeFileSync(process.argv[2], Buffer.concat([header, dir, png]));
fs.writeFileSync(process.argv[2].replace(/\.ico$/, ".png"), png);
console.log("ico bytes", 22 + png.length);
