// The app's icons for phones (PWA, D-47 notifications): the logo mark of app/icon.svg drawn as
// PNG, since phones want PNG for the home screen. Run once after the logo changes:
//   node scripts/make-icons.mjs
// Draws the same shapes as app/icon.svg (64×64 units): a gold square, a white ring, three
// strokes and the shield, 4×4 samples a pixel for smooth edges. No dependencies.

import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const GOLD = [0xa8, 0x82, 0x3a];
const WHITE = [0xff, 0xff, 0xff];

function cubic(p0, p1, p2, p3, n = 16) {
  const pts = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}

// The shield: M32 24.5 c… v4.6 c… c… v-4.6 c… Z, in absolute points.
const shield = [
  [32, 24.5],
  ...cubic([32, 24.5], [34.2, 26.1], [36.6, 26.9], [39, 26.9]),
  [39, 31.5],
  ...cubic([39, 31.5], [39, 35.7], [36.2, 38.3], [32, 39.9]),
  ...cubic([32, 39.9], [27.8, 38.3], [25, 35.7], [25, 31.5]),
  [25, 26.9],
  ...cubic([25, 26.9], [27.4, 26.9], [29.8, 26.1], [32, 24.5]),
];
const strokes = [
  [[14, 31], [25, 31]],
  [[39, 31], [50, 31]],
  [[32, 38], [32, 51]],
];

function inPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segDist(x, y, [[ax, ay], [bx, by]]) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
const isWhite = (x, y) =>
  Math.abs(Math.hypot(x - 32, y - 32) - 19) <= 2 || strokes.some((s) => segDist(x, y, s) <= 2) || inPolygon(x, y, shield);

function draw(size, scale) {
  const px = Buffer.alloc(size * size * 3);
  const S = 4;
  for (let py = 0; py < size; py++) {
    for (let pxx = 0; pxx < size; pxx++) {
      let w = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          // Pixel → logo units, the mark scaled about the centre.
          const u = ((pxx + (sx + 0.5) / S) / size) * 64;
          const v = ((py + (sy + 0.5) / S) / size) * 64;
          if (isWhite(32 + (u - 32) / scale, 32 + (v - 32) / scale)) w++;
        }
      }
      const a = w / (S * S);
      for (let c = 0; c < 3; c++) px[(py * size + pxx) * 3 + c] = Math.round(GOLD[c] * (1 - a) + WHITE[c] * a);
    }
  }
  return png(size, px);
}

// A minimal PNG: RGB, 8 bits, no interlace.
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) rgb.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const root = join(import.meta.dirname, "..");
mkdirSync(join(root, "public"), { recursive: true });
writeFileSync(join(root, "public", "icon-192.png"), draw(192, 1));
writeFileSync(join(root, "public", "icon-512.png"), draw(512, 1));
// Android crops "maskable" icons to a circle: the mark smaller, inside the safe zone.
writeFileSync(join(root, "public", "icon-maskable-512.png"), draw(512, 0.78));
// iPhone's home screen.
writeFileSync(join(root, "app", "apple-icon.png"), draw(180, 1));
console.log("icons written");
