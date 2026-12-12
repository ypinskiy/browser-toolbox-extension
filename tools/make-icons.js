// Generates icons/icon-{16,48,128}.png — a toolbox "grid" glyph on a rounded square.
// Dependency-free PNG encoder using node:zlib.
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  // raw scanlines with filter byte 0
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawIcon(size) {
  const rgba = Buffer.alloc(size * size * 4); // transparent
  const s = size;
  const radius = s * 0.22;
  const bg = [30, 110, 205];     // blue
  const fg = [255, 255, 255];    // white glyph

  // Glyph: 2x2 grid of rounded "tab" rectangles with a handle bar on top
  const pad = s * 0.18;
  const handleH = Math.max(1, s * 0.08);
  const cellGap = Math.max(1, s * 0.06);
  const gridTop = pad + handleH + cellGap;
  const gridArea = s - 2 * pad - handleH - cellGap;
  const cellW = (gridArea - cellGap) / 2;
  const cellH = (gridArea - cellGap) / 2;

  const insideRoundedRect = (x, y, rx, ry, rw, rh, r) => {
    if (x < rx || x >= rx + rw || y < ry || y >= ry + rh) return false;
    const dx = Math.max(rx + r - x, x - (rx + rw - 1 - r), 0);
    const dy = Math.max(ry + r - y, y - (ry + rh - 1 - r), 0);
    return dx * dx + dy * dy <= r * r || (dx === 0 || dy === 0);
  };

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const inShape = insideRoundedRect(x, y, 0, 0, s, s, radius);
      if (!inShape) continue;
      let color = bg;
      // handle
      const hx0 = s * 0.36, hx1 = s * 0.64;
      if (x >= hx0 && x < hx1 && y >= pad && y < pad + handleH) color = fg;
      // grid cells
      for (let cy = 0; cy < 2; cy++) {
        for (let cx = 0; cx < 2; cx++) {
          const rx = pad + cx * (cellW + cellGap);
          const ry = gridTop + cy * (cellH + cellGap);
          const r = Math.max(1, s * 0.04);
          if (insideRoundedRect(x, y, rx, ry, cellW, cellH, r)) color = fg;
        }
      }
      rgba[i] = color[0];
      rgba[i + 1] = color[1];
      rgba[i + 2] = color[2];
      rgba[i + 3] = 255;
    }
  }
  return encodePNG(s, s, rgba);
}

const outDir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  const file = path.join(outDir, `icon-${size}.png`);
  fs.writeFileSync(file, drawIcon(size));
  console.log('wrote', file);
}