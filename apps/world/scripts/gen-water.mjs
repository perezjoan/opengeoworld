// Generates the normal map of the world's animated water (src/lib/water.ts): tileable noise,
// original work.
//
//   node apps/world/scripts/gen-water.mjs     → apps/world/public/assets/textures/waterNormals.jpg
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../public/assets/textures/', import.meta.url));
// sharp (JPEG encoder) is a dependency of packages/tools.
const sharp = createRequire(new URL('../../../packages/tools/package.json', import.meta.url))('sharp');

function hash(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** Periodic value noise, fbm over octaves; returns 0..1, tiles every `size` pixels. */
function fbm(size, { octaves = 5, base = 8, seed = 1, gain = 0.5 } = {}) {
  const out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = base << o;
    const s = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cells, y0 = Math.floor(fy), ty = s(fy - y0);
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, x0 = Math.floor(fx), tx = s(fx - x0);
        const h = (i, j) => hash(((x0 + i) % cells + cells) % cells, ((y0 + j) % cells + cells) % cells, seed + o * 31);
        const a = h(0, 0) + (h(1, 0) - h(0, 0)) * tx;
        const b = h(0, 1) + (h(1, 1) - h(0, 1)) * tx;
        out[y * size + x] += (a + (b - a) * ty) * amp;
      }
    }
    total += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function normalMap(size, opts, strength = 3) {
  const h = fbm(size, opts);
  const d = new Uint8Array(size * size * 3);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 3;
    d[i] = Math.round((-dx / l * 0.5 + 0.5) * 255); d[i + 1] = Math.round((-dy / l * 0.5 + 0.5) * 255); d[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
  }
  return d;
}


mkdirSync(OUT, { recursive: true });
await sharp(Buffer.from(normalMap(512, { seed: 13, base: 4, octaves: 6 }, 5)), { raw: { width: 512, height: 512, channels: 3 } })
  .jpeg({ quality: 90 }).toFile(OUT + 'waterNormals.jpg');
console.log('waterNormals.jpg ready');
