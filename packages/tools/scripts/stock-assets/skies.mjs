// Backgrounds (pictures wrapped round the world) and light maps (HDR), all made by calculation.
import { paint, save, out, sharp } from "./lib/image.mjs";
import { fbm3, noise3, mix, mixc, clamp, step, random } from "./lib/noise.mjs";

const TAU = Math.PI * 2;
const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** fn(direction) -> [r, g, b] 0..1. `stars`: drawn on top where the sky lets them through. */
async function sky(name, W, fn, { quality = 90, stars = 0, veil = () => 1, seed = 1 } = {}) {
  const H = W / 2, px = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    const th = ((y + 0.5) / H) * Math.PI, sy = Math.sin(th), cy = Math.cos(th);
    for (let x = 0; x < W; x++) { const ph = ((x + 0.5) / W) * TAU, i = (y * W + x) * 3, c = fn([Math.cos(ph) * sy, cy, Math.sin(ph) * sy]); px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; }
  }
  const r = random(seed + 500);
  for (let n = 0; n < stars; n++) {
    const up = r() * 2 - 1, ph = r() * TAU, sy = Math.sqrt(1 - up * up), d = [Math.cos(ph) * sy, up, Math.sin(ph) * sy], m = r() ** 9, k = (0.24 + 1.6 * m) * veil(d);
    const tint = r(), warm = tint > 0.8 ? [1, 0.82, 0.64] : tint < 0.3 ? [0.68, 0.8, 1] : [1, 1, 1], size = (0.62 + 0.75 * m) * (W / 4096) ** 0.5;
    if (k < 0.02) continue;
    const cx = (ph / TAU) * W, cyy = (Math.acos(up) / Math.PI) * H, sx = size / Math.max(0.08, sy), R = Math.ceil(size * 3), RX = Math.ceil(sx * 3);
    for (let j = -R; j <= R; j++) for (let i = -RX; i <= RX; i++) {
      const X = Math.floor(cx) + i, Y = Math.floor(cyy) + j;
      if (Y < 0 || Y >= H) continue;
      const g = Math.exp(-(((X + 0.5 - cx) / sx) ** 2 + ((Y + 0.5 - cyy) / size) ** 2)) * k, o = (Y * W + ((X % W) + W) % W) * 3;
      px[o] += g * warm[0]; px[o + 1] += g * warm[1]; px[o + 2] += g * warm[2];
    }
  }
  const dither = random(9), rel = `background/${name}.jpg`;
  await paint(rel, W, H, 3, (x, y) => { const i = (y * W + x) * 3, d = dither() * 1.4 - 0.7; return [px[i] * 255 + d, px[i + 1] * 255 + d, px[i + 2] * 255 + d]; }, { quality });
  await sharp(out(rel)).extract({ left: Math.floor(W * 0.3), top: Math.floor(H * 0.2), width: Math.floor(W * 0.36), height: Math.floor(H * 0.48) }).resize(192, 128).jpeg({ quality: 84 }).toFile(out(`previews/background/${name}.jpg`));
}

/** Band of the galaxy round the direction `pole`: 0..1. */
const galaxy = (pole, wide, seed) => (d) => { const h = dot(d, pole) + (fbm3(d[0] * 2, d[1] * 2, d[2] * 2, 3, seed) - 0.5) * 0.22, band = Math.exp(-((h / wide) ** 2)), n = fbm3(d[0] * 3.4, d[1] * 3.4, d[2] * 3.4, 6, seed + 3), lane = step(0.47, 0.6, fbm3(d[0] * 5, d[1] * 5, d[2] * 5, 5, seed + 9)) * Math.exp(-((h / (wide * 0.45)) ** 2)); return band * clamp(n * 1.7 - 0.35) * (1 - 0.75 * lane); };

function planetSky({ center, radius, colors, seed, sun, glow, lights = 0 }) {
  // A ball seen from outside: `center` a direction, `radius` its size as an angle.
  const c = norm(center), R = radius;
  return (d, base) => {
    const a = Math.acos(clamp(dot(d, c), -1, 1)), t = a / R;
    if (t > 1) { const g = Math.exp(-(t - 1) * R * 26); const n = norm(d.map((v, i) => v - c[i] * dot(d, c))); const lit = clamp(dot(n, sun) * 0.9 + 0.45); return base.map((v, i) => v + glow[i] * g * lit * 0.9); }
    const n = norm(d.map((v, i) => v - c[i] * dot(d, c))), s = Math.min(1, t), z = Math.sqrt(1 - s * s), p = d.map((_, i) => n[i] * s - c[i] * z);
    const w = fbm3(p[0] * 2.1, p[1] * 2.1, p[2] * 2.1, 7, seed), cl = fbm3(p[0] * 3.1 + 4, p[1] * 5.2, p[2] * 3.1, 6, seed + 4), light = clamp(dot(p, sun) * 1.25 + 0.12);
    let col = w < 0.5 ? mixc(colors[0], colors[1], step(0.36, 0.5, w)) : mixc(colors[2], colors[3], step(0.5, 0.68, w));
    col = mixc(col, [0.95, 0.96, 1], step(0.52, 0.72, cl) * 0.85);
    const rim = s ** 7;
    const city = lights && light < 0.1 && w > 0.5 ? step(0.66, 0.78, noise3(p[0] * 210, p[1] * 210, p[2] * 210, 8)) * step(0.5, 0.62, noise3(p[0] * 14, p[1] * 14, p[2] * 14, 6)) * (0.1 - light) * 6 : 0;
    return col.map((v, i) => v * light + glow[i] * rim * (light * 0.9 + 0.06) + city * [1, 0.72, 0.36][i]);
  };
}

/** The night sky alone. */
export async function night() {
  const V = (d) => galaxy(norm([0.35, 0.5, 0.75]), 0.27, 21)(d);
  // Night over a city: stars, thin cloud, light of the streets on the haze at the horizon.
  await sky("night", 4096, (d) => {
    const y = d[1], h = Math.max(0, y);
    let c = mixc([0.115, 0.095, 0.175], [0.022, 0.032, 0.078], h ** 0.42);
    const az = Math.atan2(d[2], d[0]), glow = Math.exp(-h * 9);
    c = c.map((v, i) => v + glow * (0.5 + 0.5 * Math.sin(az * 2 + 0.7)) * [0.15, 0.055, 0.1][i] + glow * (0.5 + 0.5 * Math.sin(az * 3 + 2.6)) * [0.0, 0.06, 0.085][i]);
    // Below the horizon the haze goes on and darkens slowly: seen from high up, no edge.
    if (y < 0) return mixc(c, [0.02, 0.022, 0.036], step(0, -0.7, y));
    const m = V(d) * step(0.05, 0.45, y);
    c = c.map((v, i) => v + m * [0.2, 0.2, 0.29][i]);
    const n = fbm3((d[0] / (h + 0.16)) * 0.9, 3.3, (d[2] / (h + 0.16)) * 0.9, 6, 31), k = step(0.5, 0.78, n) * 0.62 * step(0, 0.08, y);
    c = mixc(c, [0.115 + glow * 0.15, 0.1 + glow * 0.06, 0.165 + glow * 0.09], k);
    const moon = norm([-0.55, 0.52, -0.62]), a = Math.acos(clamp(dot(d, moon), -1, 1));
    if (a < 0.019) { const s = 0.86 - 0.24 * step(0.42, 0.62, fbm3(d[0] * 90, d[1] * 90, d[2] * 90, 4, 5)); return mixc(c, [s, s * 0.98, s * 0.92], step(0.019, 0.0175, a) * (1 - k * 0.7)); }
    return c.map((v, i) => v + (Math.exp(-(a - 0.019) * 34) * 0.16 + Math.exp(-a * 7) * 0.035) * [0.85, 0.9, 1][i]);
  }, { stars: 11000, veil: (d) => step(0.03, 0.4, d[1]) * (1 - step(0.5, 0.75, fbm3((d[0] / (Math.max(0, d[1]) + 0.16)) * 0.9, 3.3, (d[2] / (Math.max(0, d[1]) + 0.16)) * 0.9, 6, 31)) * 0.9), seed: 3, quality: 95 });
}

export async function skies() {
  await night();
  const V = (d) => galaxy(norm([0.35, 0.5, 0.75]), 0.27, 21)(d);
  await sky("space", 4096, (d) => {
    const m = V(d), a = fbm3(d[0] * 1.7 + 3, d[1] * 1.7, d[2] * 1.7, 6, 41), b = fbm3(d[0] * 2.3, d[1] * 2.3 + 7, d[2] * 2.3, 6, 47);
    const n1 = step(0.52, 0.82, a), n2 = step(0.54, 0.84, b);
    return [0.012 + m * 0.24 + n1 * 0.2 + n2 * 0.02, 0.014 + m * 0.21 + n1 * 0.055 + n2 * 0.12, 0.03 + m * 0.28 + n1 * 0.2 + n2 * 0.2];
  }, { stars: 14000, seed: 7, quality: 93 });

  const sun = norm([0.75, 0.42, 0.5]);
  const home = planetSky({ center: [0, -1, 0.12], radius: 1.18, colors: [[0.02, 0.07, 0.2], [0.03, 0.2, 0.36], [0.2, 0.3, 0.14], [0.46, 0.38, 0.24]], seed: 53, sun, glow: [0.25, 0.55, 1], lights: 1 });
  await sky("orbit", 2048, (d) => { const a = Math.acos(clamp(dot(d, sun), -1, 1)), s = Math.exp(-a * 60) * 3 + Math.exp(-a * 9) * 0.35, m = V(d); return home(d, [0.006 + m * 0.1 + s, 0.008 + m * 0.1 + s * 0.95, 0.018 + m * 0.14 + s * 0.85]); }, { stars: 4500, veil: (d) => (Math.acos(clamp(dot(d, norm([0, -1, 0.12])), -1, 1)) < 1.24 ? 0 : 1), seed: 11 });

  const far = planetSky({ center: [-0.7, 0.12, -0.7], radius: 0.42, colors: [[0.3, 0.13, 0.1], [0.5, 0.24, 0.15], [0.66, 0.38, 0.22], [0.8, 0.6, 0.42]], seed: 61, sun: norm([0.4, 0.5, -0.1]), glow: [1, 0.55, 0.32] });
  const small = planetSky({ center: [-0.15, 0.36, -0.9], radius: 0.07, colors: [[0.35, 0.36, 0.4], [0.45, 0.46, 0.5], [0.55, 0.56, 0.58], [0.7, 0.7, 0.7]], seed: 67, sun: norm([0.4, 0.5, -0.1]), glow: [0.2, 0.24, 0.3] });
  await sky("orbit2", 2048, (d) => { const m = V(d), a = step(0.5, 0.8, fbm3(d[0] * 1.9, d[1] * 1.9, d[2] * 1.9, 5, 71)); return small(d, far(d, [0.014 + m * 0.14 + a * 0.05, 0.012 + m * 0.12 + a * 0.08, 0.03 + m * 0.2 + a * 0.16])); }, { stars: 5000, veil: (d) => (Math.acos(clamp(dot(d, norm([-0.7, 0.12, -0.7])), -1, 1)) < 0.44 || Math.acos(clamp(dot(d, norm([-0.15, 0.36, -0.9])), -1, 1)) < 0.075 ? 0 : 1), seed: 13 });

  const day = ({ top, low, sunAt, sunTint, cloud, shade, cover, seed, ground }) => {
    const s = norm(sunAt);
    return (d) => {
      const y = d[1], h = Math.max(0, y);
      let c = mixc(low, top, h ** 0.5);
      const a = Math.acos(clamp(dot(d, s), -1, 1));
      c = c.map((v, i) => v + (Math.exp(-a * 5) * 0.35 + Math.exp(-a * 90) * 2) * sunTint[i]);
      if (y > 0) { const u = d[0] / (h + 0.13), w = d[2] / (h + 0.13), n = fbm3(u * 0.62, seed, w * 0.62, 7, seed), n2 = fbm3(u * 0.62 + s[0] * 0.13, seed, w * 0.62 + s[2] * 0.13, 5, seed), k = step(cover, cover + 0.2, n) * step(0.0, 0.09, y); c = mixc(c, mixc(cloud, shade, clamp((n2 - cover) * 2.6)), k * 0.94); }
      return y < 0 ? mixc(low, ground, step(0, -0.12, y)) : c;
    };
  };
  await sky("day", 2048, day({ top: [0.13, 0.36, 0.74], low: [0.68, 0.82, 0.93], sunAt: [0.5, 0.62, 0.3], sunTint: [1, 0.96, 0.86], cloud: [1, 1, 1], shade: [0.7, 0.75, 0.83], cover: 0.53, seed: 81, ground: [0.42, 0.47, 0.44] }));
  await sky("day2", 2048, day({ top: [0.17, 0.25, 0.5], low: [0.98, 0.66, 0.42], sunAt: [-0.8, 0.13, 0.35], sunTint: [1, 0.62, 0.34], cloud: [1, 0.76, 0.6], shade: [0.46, 0.36, 0.5], cover: 0.5, seed: 87, ground: [0.24, 0.2, 0.24] }));

  const morning = day({ top: [0.3, 0.5, 0.78], low: [0.93, 0.9, 0.85], sunAt: [0.7, 0.3, -0.5], sunTint: [1, 0.9, 0.74], cloud: [1, 0.99, 0.97], shade: [0.78, 0.8, 0.86], cover: 0.58, seed: 91, ground: [0.3, 0.38, 0.3] });
  const ridge = (d, f, seed) => { const l = Math.hypot(d[0], d[2]), u = d[0] / l, w = d[2] / l; let v = 0, a = 1, t = 0; for (let o = 0, k = f; o < 6; o++, k *= 2.1, a *= 0.5) { v += (1 - Math.abs(noise3(u * k + 9, seed, w * k + 9, seed) * 2 - 1)) * a; t += a; } return v / t; };
  await sky("mountains", 2048, (d) => {
    let c = morning(d);
    const haze = [0.8, 0.84, 0.88];
    for (const [f, tall, base, rock, far, seed] of [[1.6, 0.42, -0.02, [0.36, 0.42, 0.54], 0.62, 5], [2.2, 0.3, -0.05, [0.26, 0.33, 0.42], 0.36, 6], [3, 0.2, -0.08, [0.16, 0.26, 0.22], 0.14, 7]]) {
      const top = base + ridge(d, f, seed) ** 2 * tall, y = d[1];
      if (y > top) continue;
      const depth = (top - y) / tall, snow = far > 0.3 ? step(0.1, 0.3, top - base) * step(0.34, 0.08, depth + noise3(d[0] * 40, y * 60, d[2] * 40, 4) * 0.16) : 0;
      const facet = 0.72 + 0.5 * noise3(d[0] * 22 + y * 30, y * 34, d[2] * 22, 3);
      c = mixc(mixc(rock.map((v) => v * facet), [0.94, 0.96, 1], snow), haze, clamp(far + depth * 0.35 * (far > 0.2 ? 1 : 0)));
    }
    return d[1] < -0.1 ? mixc(c, [0.2, 0.3, 0.2], step(-0.1, -0.3, d[1])) : c;
  });

  const grey = day({ top: [0.42, 0.5, 0.6], low: [0.84, 0.85, 0.83], sunAt: [0.3, 0.4, 0.8], sunTint: [0.5, 0.48, 0.42], cloud: [0.93, 0.93, 0.93], shade: [0.62, 0.65, 0.7], cover: 0.44, seed: 97, ground: [0.4, 0.4, 0.3] });
  await sky("mud_road", 2048, (d) => {
    const tree = 0.012 + 0.05 * fbm3(d[0] * 9, 1, d[2] * 9, 5, 99) + 0.018 * noise3(d[0] * 60, 2, d[2] * 60, 3);
    if (d[1] > 0) return d[1] < tree ? mixc([0.13, 0.17, 0.11], [0.3, 0.34, 0.27], d[1] / tree * 0.7).map((v) => v * (0.8 + 0.4 * noise3(d[0] * 130, d[1] * 130, d[2] * 130, 2))) : grey(d);
    const k = 1.7 / Math.max(0.004, -d[1]), x = d[0] * k, z = d[2] * k, bend = Math.sin(z * 0.035) * 3, q = Math.abs(x - bend), far = step(8, 160, k);
    const g = fbm3(x * 1.4, 0, z * 1.4, 5, 102), fine = noise3(x * 9, 0, z * 9, 104) * (1 - far);
    const field = mixc([0.24, 0.31, 0.13], [0.46, 0.46, 0.22], g + fine * 0.2 - 0.1), mud = mixc([0.24, 0.17, 0.11], [0.47, 0.37, 0.26], g * 0.8 + fine * 0.3), wet = step(0.55, 0.3, Math.abs(q - 1.1)) * step(0.5, 0.42, g);
    const c = mixc(mixc(mud, [0.6, 0.62, 0.64], wet * 0.8), field, step(2.1, 2.9, q + (g - 0.5) * 1.6));
    return mixc(c, [0.62, 0.64, 0.6], far * 0.75);
  });
}

// ------------------------------------------------------------------ HDR light maps

/** Radiance picture with run-length coded lines. */
function hdr(rel, W, H, fn) {
  const rows = [Buffer.from(`#?RADIANCE\n# made by stock-assets\nFORMAT=32-bit_rle_rgbe\n\n-Y ${H} +X ${W}\n`, "ascii")];
  for (let y = 0; y < H; y++) {
    const line = new Uint8Array(W * 4);
    for (let x = 0; x < W; x++) {
      const [r, g, b] = fn((x + 0.5) / W, (y + 0.5) / H), m = Math.max(r, g, b);
      if (m < 1e-9) continue;
      const e = Math.floor(Math.log2(m)) + 1, f = 256 / 2 ** e;
      line[x] = Math.min(255, r * f); line[W + x] = Math.min(255, g * f); line[W * 2 + x] = Math.min(255, b * f); line[W * 3 + x] = e + 128;
    }
    const o = [2, 2, W >> 8, W & 255];
    for (let c = 0; c < 4; c++) {
      const s = line.subarray(c * W, c * W + W), run = (i) => { let n = 1; while (i + n < W && n < 127 && s[i + n] === s[i]) n++; return n; };
      for (let i = 0; i < W;) {
        const n = run(i);
        if (n >= 4) { o.push(128 + n, s[i]); i += n; continue; }
        let j = i;
        while (j < W && j - i < 128 && run(j) < 4) j++;
        o.push(j - i, ...s.subarray(i, j)); i = j;
      }
    }
    rows.push(Buffer.from(o));
  }
  save(rel, Buffer.concat(rows));
}

export async function envmaps() {
  const box = (u, v, [cu, cv, w, h]) => { const du = Math.min(Math.abs(u - cu), 1 - Math.abs(u - cu)); return step(w, w * 0.8, du) * step(h, h * 0.8, Math.abs(v - cv)); };
  const maps = {
    // soft boxes in a light room
    studio: (u, v) => { const t = v < 0.5 ? 0.62 + 0.5 * v : 0.5 - 0.62 * (v - 0.5); const l = box(u, v, [0.24, 0.27, 0.075, 0.13]) * 9 + box(u, v, [0.7, 0.3, 0.1, 0.09]) * 4.5 + step(0.16, 0.05, v) * 2.6; return [t * 0.97 + l, t + l * 0.985, t * 1.05 + l * 0.96]; },
    // dark room, one key light, a dim edge
    vig: (u, v) => { const t = 0.035 + 0.12 * Math.exp(-(((v - 0.55) / 0.16) ** 2)); const l = box(u, v, [0.3, 0.24, 0.05, 0.1]) * 14, m = box(u, v, [0.78, 0.45, 0.02, 0.24]) * 5; return [t + l + m * 0.55, t * 1.02 + l * 0.95 + m * 0.75, t * 1.12 + l * 0.88 + m]; },
    // open field under a summer sky
    fields: (u, v) => { const n = fbm3(Math.cos(u * TAU) * 2, v * 7, Math.sin(u * TAU) * 2, 5, 111); if (v > 0.5) return mixc([0.4, 0.46, 0.3], [0.16, 0.21, 0.08], clamp((v - 0.5) * 3)).map((x) => x * (0.8 + n * 0.4)); const k = step(0.5, 0.68, n), a = Math.hypot(Math.min(Math.abs(u - 0.38), 1 - Math.abs(u - 0.38)) * 2, v - 0.24), s = Math.exp(-((a / 0.02) ** 2)) * 90 + Math.exp(-a * 9) * 1.1; return mixc(mixc([0.2, 0.42, 0.95], [0.82, 0.94, 1.1], (v * 2) ** 2), [1.3, 1.3, 1.32], k).map((x, i) => x + s * [1, 0.93, 0.8][i]); },
  };
  for (const [name, fn] of Object.entries(maps)) {
    hdr(`envmap/${name}.hdr`, 512, 256, fn);
    // the preview: the map on a mirror ball
    await paint(`previews/envmap/${name}.jpg`, 160, 160, 3, (x, y) => {
      const a = (x - 79.5) / 68, b = (79.5 - y) / 68, r = Math.hypot(a, b);
      if (r > 1) return [26, 30, 40];
      const z = Math.sqrt(1 - r * r), d = [2 * z * a, 2 * z * b, 2 * z * z - 1];
      return fn((Math.atan2(d[2], d[0]) / TAU + 1) % 1, Math.acos(clamp(d[1], -1, 1)) / Math.PI).map((v) => (v / (v + 0.55)) ** (1 / 2.2) * 300 - 20);
    });
  }
  return "3 light maps";
}
