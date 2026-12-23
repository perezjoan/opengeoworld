// Value noise: 2D that repeats at the edges (for tiles) and 3D (for pictures wrapped round a sphere).
const smooth = (t) => t * t * (3 - 2 * t);
export const mix = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const step = (a, b, v) => smooth(clamp((v - a) / (b - a)));
export const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

function hash(x, y, z) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440670441) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** Random numbers 0..1, always the same ones for a seed. */
export const random = (seed) => { let i = 0; return () => hash(i++, seed, 77); };

/** Field of size x size values 0..1 that repeats. cells: [x, y] at the first octave. */
export function tile(size, { octaves = 5, cells = 8, seed = 1, gain = 0.5, ridge = false } = {}) {
  const [cx, cy] = [].concat(cells, cells), f = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++, amp *= gain) {
    const nx = cx << o, ny = cy << o;
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * ny, y0 = Math.floor(fy), ty = smooth(fy - y0), y1 = (y0 + 1) % ny;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * nx, x0 = Math.floor(fx), tx = smooth(fx - x0), x1 = (x0 + 1) % nx, s = seed + o * 31;
        let v = mix(mix(hash(x0, y0, s), hash(x1, y0, s), tx), mix(hash(x0, y1, s), hash(x1, y1, s), tx), ty);
        if (ridge) v = 1 - Math.abs(v * 2 - 1);
        f[y * size + x] += v * amp;
      }
    }
    total += amp;
  }
  for (let i = 0; i < f.length; i++) f[i] /= total;
  return f;
}
/** Repeating cell pattern: for every pixel [distance to the nearest point, to the second, id of the nearest]. */
export function cells(size, n, seed = 1, jitter = 0.9) {
  const d1 = new Float32Array(size * size), d2 = new Float32Array(size * size), id = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x / size) * n, v = (y / size) * n, cx = Math.floor(u), cy = Math.floor(v);
    let a = 9, b = 9, who = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const gx = (cx + i + n) % n, gy = (cy + j + n) % n;
      const d = Math.hypot(cx + i + 0.5 + (hash(gx, gy, seed) - 0.5) * jitter - u, cy + j + 0.5 + (hash(gx, gy, seed + 9) - 0.5) * jitter - v);
      if (d < a) { b = a; a = d; who = hash(gx, gy, seed + 20); } else if (d < b) b = d;
    }
    const k = y * size + x;
    d1[k] = a; d2[k] = b; id[k] = who;
  }
  return { d1, d2, id };
}
export function noise3(x, y, z, seed = 1) {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z), tx = smooth(x - x0), ty = smooth(y - y0), tz = smooth(z - z0);
  const p = (k) => mix(mix(hash(x0, y0, z0 + k + seed * 57), hash(x0 + 1, y0, z0 + k + seed * 57), tx), mix(hash(x0, y0 + 1, z0 + k + seed * 57), hash(x0 + 1, y0 + 1, z0 + k + seed * 57), tx), ty);
  return mix(p(0), p(1), tz);
}
export function fbm3(x, y, z, octaves = 5, seed = 1, gain = 0.5) {
  let v = 0, a = 1, t = 0;
  for (let o = 0; o < octaves; o++) { v += noise3(x, y, z, seed + o) * a; t += a; a *= gain; x = x * 2.03 + 11.3; y = y * 2.03 + 5.7; z = z * 2.03 + 3.1; }
  return v / t;
}
/** Heights (0..1, repeating) to a normal map picture. */
export function normals(size, h, strength) {
  const d = new Uint8Array(size * size * 3), at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * strength, ny = (at(x, y + 1) - at(x, y - 1)) * strength, l = Math.hypot(nx, ny, 1);
    d.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255], (y * size + x) * 3);
  }
  return d;
}
