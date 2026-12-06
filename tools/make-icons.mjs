// Generates the PNG app icons (no dependencies). Run: node tools/make-icons.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "icons");
mkdirSync(out, { recursive: true });

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const png = (size, rgba) => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const GOLD1 = [255, 207, 122];
const GOLD2 = [200, 116, 31];

// scale = how much of the canvas the artwork occupies (smaller → maskable safe zone)
function colorAt(u, v, scale) {
  u = 0.5 + (u - 0.5) / scale;
  v = 0.5 + (v - 0.5) / scale;
  let c = mix([46, 29, 16], [16, 10, 6], v);
  const d = Math.hypot(u - 0.5, v - 0.5);
  if (Math.abs(d - 0.418) < 0.006) c = mix(c, [240, 162, 60], 0.35);
  const gold = (t) => mix(GOLD1, GOLD2, t);
  // neck
  if (u > 0.481 && u < 0.52 && v > 0.18 && v < 0.5) c = gold((u + v) / 2);
  // head
  if (Math.hypot(u - 0.5, v - 0.195) < 0.035) c = gold(0.3);
  // gourd
  if (Math.hypot(u - 0.5, v - 0.656) < 0.18) {
    c = gold(((u - 0.32) + (v - 0.476)) / 0.72);
    for (const x of [0.465, 0.488, 0.512, 0.535]) {
      if (Math.abs(u - x) < 0.003 && v > 0.21 && v < 0.78) c = mix(c, [20, 16, 12], 0.45);
    }
  }
  return c;
}

function render(size, scale) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0,
        g = 0,
        b = 0;
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) {
          const c = colorAt((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size, scale);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      const i = (y * size + x) * 4;
      buf[i] = r / (SS * SS);
      buf[i + 1] = g / (SS * SS);
      buf[i + 2] = b / (SS * SS);
      buf[i + 3] = 255;
    }
  }
  return png(size, buf);
}

writeFileSync(join(out, "icon-192.png"), render(192, 1));
writeFileSync(join(out, "icon-512.png"), render(512, 1));
writeFileSync(join(out, "apple-touch-icon.png"), render(180, 1));
writeFileSync(join(out, "icon-maskable-512.png"), render(512, 0.78));
console.log("icons written to", out);
