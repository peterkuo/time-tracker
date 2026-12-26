// Minimalist stopwatch & ledger icon generator (pure Node zlib, 2x2 supersampling).
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

const BG = [0x24, 0x5c, 0x4c];     // Deep forest-pine
const FG = [0xf6, 0xf4, 0xee];     // Warm paper
const ACCENT = [0xd9, 0x6f, 0x4e]; // Subtle stopwatch hand accent

function distToSegment(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1, vy = y2 - y1;
  const wx = px - x1, wy = py - y1;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2));
  const dx = px - (x1 + t * vx), dy = py - (y1 + t * vy);
  return Math.hypot(dx, dy);
}

function sample(u, v) {
  // Normalized coordinates [-1, 1] x [-1, 1]
  const cx = 0, cy = 0.08;
  const r = Math.hypot(u - cx, v - cy);
  const ringOuter = 0.56, ringInner = 0.45;
  // Main dial ring
  if (r <= ringOuter && r >= ringInner) return FG;
  // Top crown stem & cap
  if (Math.abs(u) <= 0.075 && v >= -0.60 && v <= -0.44) return FG;
  if (Math.abs(u) <= 0.20 && v >= -0.71 && v <= -0.585) return FG;
  // Subtle angled side pusher
  if (distToSegment(u, v, 0.36, -0.28, 0.48, -0.40) <= 0.065) return FG;
  // 4 cardinal ticks inside dial
  if (distToSegment(u, v, 0, -0.32, 0, -0.24) <= 0.032) return FG;
  if (distToSegment(u, v, 0, 0.40, 0, 0.48) <= 0.032) return FG;
  if (distToSegment(u, v, -0.40, 0.08, -0.32, 0.08) <= 0.032) return FG;
  if (distToSegment(u, v, 0.32, 0.08, 0.40, 0.08) <= 0.032) return FG;
  // Minute hand (pointing ~10:10-ish -> 12 / 2 o'clock energetic angle)
  if (distToSegment(u, v, 0, 0.08, 0.21, -0.15) <= 0.044) return ACCENT;
  // Vertical start hand (subtle contrast)
  if (distToSegment(u, v, 0, 0.08, 0, -0.22) <= 0.042) return FG;
  // Center pivot dot
  if (r <= 0.072) return FG;
  return BG;
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  const sub = [0.25, 0.75];
  for (let y = 0; y < n; y++) {
    const rowOff = y * (n * 3 + 1);
    data[rowOff] = 0;
    for (let x = 0; x < n; x++) {
      let rr = 0, gg = 0, bb = 0;
      for (const sy of sub) {
        for (const sx of sub) {
          const u = ((x + sx) / n) * 2 - 1;
          const v = ((y + sy) / n) * 2 - 1;
          const c = sample(u, v);
          rr += c[0]; gg += c[1]; bb += c[2];
        }
      }
      const off = rowOff + 1 + x * 3;
      data[off] = Math.round(rr / 4);
      data[off + 1] = Math.round(gg / 4);
      data[off + 2] = Math.round(bb / 4);
    }
  }
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(n), u32(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
console.log('Generated icons/app-{180,192,512}.png');
