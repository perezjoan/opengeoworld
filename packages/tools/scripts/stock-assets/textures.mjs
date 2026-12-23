// Ground tiles, normal maps, noise, sprites, colour lookup tables: all made by calculation.
import { paint, raw, write, save, svg, sharp } from "./lib/image.mjs";
import { tile, cells, mix, mixc, clamp, step, normals, random, fbm3 } from "./lib/noise.mjs";
import { Mesh } from "./lib/mesh.mjs";
import { writeGlb } from "./lib/glb.mjs";

const N = 1024;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** Colour from a list of [stop, colour]. */
const ramp = (stops) => { const s = stops.map(([t, c]) => [t, typeof c === "string" ? hex(c) : c]); return (v) => { for (let i = 1; i < s.length; i++) if (v <= s[i][0]) return mixc(s[i - 1][1], s[i][1], clamp((v - s[i - 1][0]) / (s[i][0] - s[i - 1][0]))); return s.at(-1)[1]; }; };
/** Shade from the slope of a height field: gives a flat tile some relief. */
const relief = (h, k, size = N) => (x, y) => 1 + clamp((h[y * size + ((x + size - 1) % size)] - h[y * size + ((x + 1) % size)] + h[((y + size - 1) % size) * size + x] - h[((y + 1) % size) * size + x]) * k, -0.45, 0.45);

async function ground(name, fn, quality = 82) {
  await paint(`terrain/${name}.jpg`, N, N, 3, fn, { quality });
  await sharp((await import("./lib/image.mjs")).out(`terrain/${name}.jpg`)).resize(128, 128).jpeg({ quality: 82 }).toFile((await import("./lib/image.mjs")).out(`previews/terrain/${name}.jpg`));
}

async function terrain() {
  const fine = tile(N, { cells: 64, octaves: 4, seed: 5 }), mid = tile(N, { cells: 8, octaves: 6, seed: 9 }), big = tile(N, { cells: 3, octaves: 3, seed: 14 });
  // grid: a grey floor with a line on the edge of the tile, ten squares across and five small ones in each
  const line = (v, parts) => { const p = N / parts, d = v % p; return Math.min(d, p - d); };
  await ground("grid", (x, y) => {
    const near = (parts) => Math.min(line(x + 0.5, parts), line(y + 0.5, parts)), v = near(1) < 3 ? 176 : near(10) < 1.6 ? 134 : near(50) < 0.9 ? 98 : 88;
    return [v, v + 1, v + 4];
  }, 92);
  {
    const blades = tile(N, { cells: [120, 26], octaves: 3, seed: 22 }), blades2 = tile(N, { cells: [30, 110], octaves: 3, seed: 27 });
    const col = ramp([[0, "#2c4a1b"], [0.4, "#44701f"], [0.62, "#62902c"], [1, "#9cb84e"]]);
    await ground("grass", (x, y) => { const i = y * N + x, g = Math.max(blades[i], blades2[i]) * 0.75 + mid[i] * 0.3 - 0.06; const c = col(g); return mixc(c, [128, 122, 62], step(0.58, 0.8, big[i]) * 0.35); });
  }
  {
    const dune = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x; dune[i] = 0.5 + 0.5 * Math.sin((y / N) * Math.PI * 2 * 14 + mid[i] * 9 + big[i] * 6); }
    const s = relief(dune, 1.1), col = ramp([[0, "#bf9a63"], [0.5, "#d9b77c"], [1, "#ecd2a0"]]);
    await ground("sand", (x, y) => { const i = y * N + x; const c = col(dune[i] * 0.45 + fine[i] * 0.55), k = s(x, y); return c.map((v) => v * k); });
  }
  {
    const s = relief(mid, 3.4), col = ramp([[0, "#c9d8ea"], [0.5, "#e9f1f9"], [1, "#ffffff"]]);
    await ground("snow", (x, y) => { const i = y * N + x, k = mix(1, s(x, y), 0.5); return col(mid[i] * 0.7 + fine[i] * 0.4).map((v) => v * k); });
  }
  {
    const a = cells(N, 7, 3), b = cells(N, 19, 8), h = new Float32Array(N * N);
    for (let i = 0; i < h.length; i++) h[i] = clamp((a.d2[i] - a.d1[i]) * 1.6) * 0.5 + clamp((b.d2[i] - b.d1[i]) * 2) * 0.18 + mid[i] * 0.4;
    const s = relief(h, 5), col = ramp([[0, "#33353a"], [0.35, "#5b5e63"], [0.7, "#85878a"], [1, "#aaa9a5"]]);
    await ground("rock", (x, y) => { const i = y * N + x, k = s(x, y), t = 0.86 + 0.28 * a.id[i]; return col(h[i]).map((v, n) => v * k * t * (n === 0 ? 1.02 : n === 2 ? 0.98 : 1)); });
  }
  {
    const flakes = tile(N, { cells: 6, octaves: 7, seed: 41, gain: 0.62 }), s = relief(flakes, 3);
    const col = ramp([[0, "#2c1a14"], [0.4, "#6b3018"], [0.55, "#9c4a1f"], [0.7, "#bb6b2f"], [1, "#d19a5a"]]);
    await ground("rust", (x, y) => { const i = y * N + x, k = s(x, y), metal = step(0.6, 0.66, mid[i]); return mixc(col(flakes[i] * 0.8 + fine[i] * 0.2), [104, 106, 110], metal * 0.7).map((v) => v * k); });
  }
  {
    const warp = tile(N, { cells: 4, octaves: 6, seed: 51 }), w2 = tile(N, { cells: 4, octaves: 6, seed: 57 });
    await ground("marble", (x, y) => {
      const i = y * N + x, v = 1 - Math.abs(Math.sin(((x + y) / N) * Math.PI * 2 + warp[i] * 11)), t = 1 - Math.abs(Math.sin(((x * 2 - y) / N) * Math.PI * 3 + w2[i] * 17));
      return mixc(mixc([240, 238, 234], [214, 212, 210], mid[i] * 0.7), [92, 96, 106], clamp(v ** 14 * 0.75 + t ** 22 * 0.45));
    });
  }
  {
    // planks: 6 across, each cut at two places
    const P = 6, W = N / P, r = random(61), grain = tile(N, { cells: [48, 3], octaves: 4, seed: 63 }), rings = tile(N, { cells: [6, 2], octaves: 3, seed: 66 });
    const planks = Array.from({ length: P }, () => ({ off: Math.floor(r() * N), tone: [r(), r()], shift: Math.floor(r() * N) }));
    const col = ramp([[0, "#4a2c17"], [0.5, "#83542d"], [1, "#b98450"]]);
    await ground("wooden", (x, y) => {
      const p = Math.floor(x / W), pl = planks[p], ex = x % W, yy = (y + pl.off) % N, half = Math.floor(yy / (N / 2)), ey = yy % (N / 2), g = ((y + pl.shift) % N) * N + x;
      const gap = Math.min(ex, W - 1 - ex, ey, N / 2 - 1 - ey), line = Math.abs(Math.sin(rings[g] * 34 + ex * 0.02));
      const c = col(0.22 + grain[g] * 0.45 + line * 0.18 + pl.tone[half] * 0.24), nail = Math.hypot(Math.min(Math.abs(ex - 26), Math.abs(ex - W + 26)), Math.min(ey, N / 2 - ey) - 20) < 4.5;
      return c.map((v) => v * (gap < 3 ? 0.3 : gap < 6 ? 0.75 : 1) * (nail ? 0.45 : 1));
    });
  }
  {
    const { h, id } = brickHeights(N, 4, 8), s = relief(h, 0.9), col = ramp([[0, "#6b2f22"], [0.5, "#974733"], [1, "#b9674a"]]);
    await ground("brick", (x, y) => { const i = y * N + x, m = step(0.25, 0.6, h[i]), k = s(x, y); return mixc([138, 131, 122], col(id[i] * 0.65 + mid[i] * 0.5), m).map((v) => v * k * (0.82 + fine[i] * 0.36)); });
  }
}

/** Heights of a brick wall, `nx` x `ny` bricks, each row shifted by half a brick. */
function brickHeights(S, nx, ny, joint = 0.055) {
  const h = new Float32Array(S * S), id = new Float32Array(S * S), wob = tile(S, { cells: 24, octaves: 4, seed: 71 }), r = random(72), tone = Array.from({ length: nx * ny }, r);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const v = (y / S) * ny, row = Math.floor(v), u = (x / S) * nx + (row % 2) * 0.5, c = Math.floor(u) % nx, i = y * S + x;
    const e = Math.min(Math.min(u % 1, 1 - (u % 1)) * (ny / nx), Math.min(v % 1, 1 - (v % 1))) + (wob[i] - 0.5) * 0.05;
    h[i] = step(joint * 0.6, joint * 1.8, e) * (0.86 + wob[i] * 0.2);
    id[i] = tone[row * nx + c];
  }
  return { h, id };
}

async function normalMaps() {
  const S = 512, put = async (name, h, k, file = `normalMaps/${name}.jpg`) => write(file, raw(S, S, 3, normals(S, h, k)), { quality: 90 });
  await put("bump", tile(S, { cells: 12, octaves: 4, seed: 81 }), 7);
  const c = cells(S, 6, 84), crack = tile(S, { cells: 5, octaves: 6, seed: 85, ridge: true }), soft = tile(S, { cells: 4, octaves: 3, seed: 86 });
  await put("ice", crack.map((v, i) => soft[i] * 0.8 + step(0.02, 0.09, c.d2[i] - c.d1[i]) * 0.12 + v * 0.35), 7);
  const holes = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const G = 64, row = Math.floor(y / G), u = ((x + (row % 2) * 32) % G) - 32, v = (y % G) - 32; holes[y * S + x] = step(15, 20, Math.hypot(u, v)); }
  await put("holes", holes, 3);
  const st = cells(S, 5, 90, 0.75), rough = tile(S, { cells: 20, octaves: 4, seed: 91 });
  await put("ancient", st.d1.map((_, i) => step(0.04, 0.16, st.d2[i] - st.d1[i]) * (0.7 + st.id[i] * 0.3) + rough[i] * 0.22), 6);
  await put("bricks", brickHeights(S, 4, 8).h, 4);
  const plate = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { // raised lozenges, turned in turn
    const G = 64, gx = Math.floor(x / G), gy = Math.floor(y / G), u = (x % G) - 32, v = (y % G) - 32, a = (gx + gy) % 2 ? [u + v, u - v] : [u - v, u + v];
    plate[y * S + x] = 1 - step(0.55, 1, Math.hypot(a[0] / 34, a[1] / 10));
  }
  await put("metalsheet", plate, 3);
  await put("water", tile(S, { cells: 5, octaves: 5, seed: 97, gain: 0.55, ridge: true }).map((v, i) => v * 0.6 + soft[i] * 0.5), 9, "textures/water-normals.jpg");
  await put("tunnel", tile(S, { cells: 6, octaves: 5, seed: 98 }), 9, "textures/tunnel-normal.jpg");
}

async function sprites() {
  const S = 512, H = 256;
  const gray = (f, a = 1, b = 0) => (x, y) => { const v = clamp(f[y * S + x] * a + b) * 255; return [v, v, v]; };
  await paint("textures/noise-diffuse.jpg", S, S, 3, gray(tile(S, { cells: 6, octaves: 6, seed: 101 }), 1.5, -0.25));
  await paint("textures/noise-lighting.jpg", S, S, 3, gray(tile(S, { cells: 10, octaves: 5, seed: 102 }), 1.5, -0.25));
  await paint("textures/noise-wind.jpg", S, S, 3, gray(tile(S, { cells: 4, octaves: 4, seed: 103 }), 1.6, -0.3));
  // four clouds, four puffs, four bursts: 2 x 2 pictures with a see-through background
  const quarter = (fn) => (x, y) => { const q = (x >= H ? 1 : 0) + (y >= H ? 2 : 0); return fn(((x % H) / H) * 2 - 1, ((y % H) / H) * 2 - 1, q); };
  await paint("textures/clouds.png", S, S, 4, quarter((u, v, q) => {
    const n = fbm3(u * 1.7 + q * 9, v * 2.4 + q * 5, q * 3.3, 6, 110), base = v > 0.1 ? Math.max(0, 1 - (v - 0.1) * 2.4) : 1;
    const a = step(0.42, 0.75, n + 0.46 * (1 - Math.hypot(u * 1.02, v * 1.75)) - 0.35 * (1 - base) - 0.08) * step(1, 0.8, Math.max(Math.abs(u), Math.abs(v)));
    const light = 255 - 58 * clamp(v * 0.8 + 0.35 + (n - 0.5) * 0.8);
    return [light, light, Math.min(255, light + 6), a * 245];
  }));
  await paint("textures/dust.png", S, S, 4, quarter((u, v, q) => {
    const n = fbm3(u * 2.2 + q * 7, v * 2.2 - q * 4, q * 2.7, 5, 120), a = step(0.38, 0.95, n * 0.75 + 0.62 * (1 - Math.hypot(u, v)));
    return [255, 255, 255, a * step(1, 0.82, Math.hypot(u, v)) * 215];
  }));
  await paint("textures/impact.png", S, S, 4, quarter((u, v, q) => {
    const r = Math.hypot(u, v), an = Math.atan2(v, u), ray = Math.max(0, Math.cos(an * (5 + q * 2) + q)) ** 6 * (0.65 + 0.3 * Math.sin(an * 3 + q * 2));
    const a = clamp(step(0.42, 0.05, r) + step(ray + 0.1, ray * 0.3, r) * 0.9), c = mixc([255, 244, 214], [255, 156, 58], step(0.1, 0.7, r));
    return [...c, a * step(0.98, 0.8, r) * 255];
  }));
  await paint("textures/placeholder.png", S, S, 4, (x, y) => { const e = Math.min(x, y, S - 1 - x, S - 1 - y), d = (Math.floor((x + y) / 32) % 2) * 6; return e < 10 ? [122, 132, 150, 255] : [54 + d, 61 + d, 74 + d, 255]; });
  // stars seen down the tunnel of the loading scene
  const px = new Uint8ClampedArray(S * S * 3), r = random(130);
  for (let i = 0; i < 420; i++) {
    const cx = r() * S, cy = r() * S, big = r() ** 6 * 1.8 + 0.55, tint = r(), c = tint < 0.2 ? [170, 200, 255] : tint > 0.85 ? [255, 214, 170] : [255, 255, 255];
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const X = (Math.floor(cx) + x + S) % S, Y = (Math.floor(cy) + y + S) % S, g = Math.exp(-(x * x + y * y) / (big * big)); for (let k = 0; k < 3; k++) px[(Y * S + X) * 3 + k] += c[k] * g; }
  }
  await write("textures/stars.jpg", raw(S, S, 3, px), { quality: 90 });
  // grass: white blades on black (the shader cuts them out)
  const blades = [], rb = random(140);
  for (let i = 0; i < 34; i++) { const x = 20 + rb() * 472, h = 200 + rb() * 290, lean = (rb() - 0.5) * 130, w = 7 + rb() * 9; blades.push(`<path d="M${x - w} 512 Q${x - w * 0.6 + lean * 0.25} ${512 - h * 0.55} ${x + lean} ${512 - h} Q${x + w * 0.7 + lean * 0.25} ${512 - h * 0.5} ${x + w} 512Z"/>`); }
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#000"/><g fill="#fff">${blades.join("")}</g></svg>`)).jpeg({ quality: 88 }).toFile((await import("./lib/image.mjs")).out("textures/grass-blades.jpg"));
  await svg("textures/camera.png", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect x="14" y="40" width="70" height="56" rx="10" fill="#dfe8f7"/><path d="M88 60l26-15v46L88 76z" fill="#dfe8f7"/><circle cx="34" cy="28" r="14" fill="#dfe8f7"/><circle cx="64" cy="28" r="14" fill="#dfe8f7"/><circle cx="32" cy="68" r="7" fill="#1c2433"/></svg>`, 128);
  // butterfly: the wings meet on the middle line, inside a square standing on its corner
  const wing = `<path d="M126 122C140 60 180 40 206 62c22 20 8 50-24 58 22 8 26 34 8 48-20 16-52 6-64-32z" fill="url(#w)"/><path d="M140 112c14-34 34-46 52-34 10 10 0 26-20 32zM142 134c18 0 36 8 34 20-4 12-24 6-34-20z" fill="#ffe9b0" opacity=".75"/><path d="M126 122C140 60 180 40 206 62c22 20 8 50-24 58 22 8 26 34 8 48-20 16-52 6-64-32z" fill="none" stroke="#2a1a3c" stroke-width="5"/>`;
  await svg("textures/butterfly.png", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><radialGradient id="w" cx=".1" cy=".6" r="1"><stop offset="0" stop-color="#ffb347"/><stop offset=".6" stop-color="#ff6f61"/><stop offset="1" stop-color="#8d3bd1"/></radialGradient></defs>${wing}<g transform="matrix(-1 0 0 1 256 0)">${wing}</g><rect x="123" y="86" width="10" height="92" rx="5" fill="#2a1a3c"/></svg>`, 256);
}

/** 64 levels of each colour as 8 x 8 squares of 64 x 64: red to the right, green down, blue from square to square. */
async function lut() {
  const luma = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  const curve = (v, k) => mix(v, v * v * (3 - 2 * v), k);
  const sat = (c, k) => c.map((v) => mix(luma(c), v, k));
  const looks = {
    // cool shadows, soft contrast
    hudson: (c) => { const l = luma(c); return sat(c.map((v) => curve(v, 0.35)), 0.94).map((v, i) => v * [0.98, 1.0, 1.02][i] + (1 - l) * [-0.012, 0.008, 0.035][i] + l * [0.012, 0.004, -0.012][i]); },
    // warm film: lifted blacks, rolled-off whites
    kodak: (c) => { const l = luma(c); return sat(c.map((v) => curve(v, 0.55) * 0.95 + 0.025), 1.12).map((v, i) => v + l * [0.03, 0.01, -0.035][i] + (1 - l) * [0.0, 0.008, 0.012][i]); },
    // low sun: orange light, purple shade
    sunset: (c) => { const l = luma(c); return sat(c.map((v) => curve(v, 0.3)), 1.06).map((v, i) => v * [1.08, 0.97, 0.88][i] + l * [0.05, 0.01, -0.04][i] + (1 - l) * [0.03, -0.012, 0.05][i]); },
  };
  // the preview: the same small landscape in every look
  const scene = (x, y) => { const h = 0.52 + 0.1 * Math.sin(x * 7) + 0.05 * Math.sin(x * 17 + 1); if (y > h + 0.14) return mixc([0.2, 0.36, 0.16], [0.42, 0.55, 0.22], (y - h) * 1.6); if (y > h) return mixc([0.34, 0.37, 0.46], [0.24, 0.3, 0.32], (y - h) * 6); return Math.hypot(x - 0.7, (y - 0.24)) < 0.07 ? [1, 0.95, 0.8] : mixc([0.28, 0.52, 0.86], [0.86, 0.86, 0.84], y / h); };
  for (const [name, look] of Object.entries(looks)) {
    const to = (c) => look(c).map((v) => clamp(v) * 255);
    await paint(`lutmaps/${name}.png`, 512, 512, 3, (x, y) => to([(x % 64) / 63, (y % 64) / 63, (Math.floor(y / 64) * 8 + Math.floor(x / 64)) / 63]));
    await paint(`previews/lutmaps/${name}.jpg`, 192, 128, 3, (x, y) => to(scene(x / 192, y / 128)));
  }
}

/** Clumps of crossed cards for the grass, three levels of detail; v = 0 is the tip, as the shader wants it. */
async function grass() {
  const parts = [];
  for (const [name, cards] of [["GrassLOD00", 6], ["GrassLOD01", 3], ["GrassLOD02", 2]]) {
    const pos = [], nor = [], uv = [], idx = [], r = random(150);
    for (let i = 0; i < cards; i++) {
      const a = (i / cards) * Math.PI + r() * 0.3, c = Math.cos(a), s = Math.sin(a), ox = (r() - 0.5) * 0.5, oz = (r() - 0.5) * 0.5, b = pos.length / 3;
      for (const [u, v] of [[0, 1], [1, 1], [1, 0], [0, 0]]) { pos.push((u - 0.5) * 1.5 * c + ox, 1 - v, (u - 0.5) * 1.5 * s + oz); nor.push(0, 1, 0); uv.push(u, v); }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    parts.push({ name, pos, nor, uv, idx });
  }
  const bin = [], bufferViews = [], accessors = [], meshes = [];
  let len = 0;
  const add = (t, type, componentType, extra) => { let b = Buffer.from(t.buffer); if (b.length % 4) b = Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]); bufferViews.push({ buffer: 0, byteOffset: len, byteLength: b.length }); bin.push(b); len += b.length; accessors.push({ bufferView: bufferViews.length - 1, componentType, count: t.length / { SCALAR: 1, VEC2: 2, VEC3: 3 }[type], type, ...extra }); return accessors.length - 1; };
  for (const p of parts) {
    const ax = (k, f) => f(...p.pos.filter((_, i) => i % 3 === k).map(Math.fround));
    meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: add(new Float32Array(p.pos), "VEC3", 5126, { min: [0, 1, 2].map((k) => ax(k, Math.min)), max: [0, 1, 2].map((k) => ax(k, Math.max)) }), NORMAL: add(new Float32Array(p.nor), "VEC3", 5126), TEXCOORD_0: add(new Float32Array(p.uv), "VEC2", 5126) }, indices: add(new Uint16Array(p.idx), "SCALAR", 5123) }] });
  }
  let json = Buffer.from(JSON.stringify({ asset: { version: "2.0", generator: "stock-assets" }, scene: 0, scenes: [{ nodes: [0, 1, 2] }], nodes: parts.map((p, mesh) => ({ name: p.name, mesh })), meshes, accessors, bufferViews, buffers: [{ byteLength: len }] }));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
  const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeUInt32LE(v, i * 4)); return b; };
  save("models/grass.glb", Buffer.concat([u32(0x46546c67, 2, 28 + json.length + len, json.length, 0x4e4f534a), json, u32(len, 0x004e4942), ...bin]));
}

export async function textures() { await terrain(); await normalMaps(); await sprites(); await lut(); await grass(); return "tiles, normal maps, sprites, lookup tables, grass"; }
