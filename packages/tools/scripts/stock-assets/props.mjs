// Small models for the studio library, the football example and the tests: modelled in code (original work).
// Metres, Y up, standing on the ground, facing +Z.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Mesh } from "./lib/mesh.mjs";
import { writeGlb } from "./lib/glb.mjs";
import { save, write } from "./lib/image.mjs";
import { render, picture } from "./lib/raster.mjs";
import { cardBg } from "./avatars.mjs";

const TAU = Math.PI * 2;
const pole = (m, slot, x, z, y0, y1, r, n = 8, r1 = r) => m.loft(slot, "y", [{ c: [x, y0, z], r1: r, r2: r }, { c: [x, y1, z], r1, r2: r1 }], n);
const ring = (y, r, slot) => ({ c: [0, y, 0], r1: r, r2: r, slot });

export const PROPS = {
  crate: { name: "Crate", tags: ["box", "street"], colors: { wood: "#a87442", dark: "#6f4826", metal: "#5b6472" }, make(m) {
    m.box("wood", [-0.44, 0.03, -0.44], [0.44, 0.87, 0.44]);
    for (const a of [-1, 1]) for (const b of [-1, 1]) { m.box("dark", [a * 0.36, 0, b * 0.36], [a * 0.47, 0.9, b * 0.47]); m.box("dark", [-0.36, a > 0 ? 0.8 : 0, b * 0.4], [0.36, a > 0 ? 0.9 : 0.1, b * 0.47]); m.box("dark", [b * 0.4, a > 0 ? 0.8 : 0, -0.36], [b * 0.47, a > 0 ? 0.9 : 0.1, 0.36]); m.box("metal", [a * 0.33, 0.77, b * 0.33], [a * 0.485, 0.915, b * 0.485]); }
  } },
  barrel: { name: "Barrel", tags: ["drum", "street"], colors: { body: "#c0532b", rib: "#8f3a1d", top: "#5a5f69", mark: "#e8c34a" }, make(m) {
    m.loft("body", "y", [ring(0, 0.29, "rib"), ring(0.04, 0.3), ring(0.29, 0.3, "rib"), ring(0.31, 0.32, "rib"), ring(0.34, 0.3, "mark"), ring(0.55, 0.3, "rib"), ring(0.57, 0.32, "rib"), ring(0.6, 0.3), ring(0.85, 0.3, "rib"), ring(0.89, 0.3)], 16, { capEnd: false });
    m.loft("top", "y", [ring(0.8, 0.27), ring(0.865, 0.29)], 16);
    m.loft("rib", "y", [{ c: [0.13, 0.86, 0.08], r1: 0.04, r2: 0.04 }, { c: [0.13, 0.885, 0.08], r1: 0.04, r2: 0.04 }], 8);
  } },
  "street-lamp": { name: "Street lamp", tags: ["light", "street"], colors: { pole: "#39404c", trim: "#ff7b2e", light: "#8a7a55" }, glow: { light: "#ffd894" }, make(m) {
    m.loft("pole", "y", [ring(0, 0.16), ring(0.1, 0.16), ring(0.14, 0.09), ring(0.6, 0.075, "trim"), ring(0.66, 0.075), ring(4, 0.045)], 10);
    m.box("pole", [-0.035, 3.94, -0.04], [0.035, 4.02, 1.1]);
    m.box("pole", [-0.13, 3.95, 0.62], [0.13, 4.05, 1.25], undefined, { taperTop: 0.25 });
    m.box("light", [-0.1, 3.93, 0.68], [0.1, 3.951, 1.2]);
  } },
  bench: { name: "Bench", tags: ["seat", "street"], colors: { wood: "#9c6b3c", frame: "#2f3642" }, make(m) {
    for (let i = 0; i < 4; i++) m.box("wood", [-0.9, 0.42, -0.2 + i * 0.115], [0.9, 0.46, -0.1 + i * 0.115]);
    for (let i = 0; i < 3; i++) m.box("wood", [-0.9, 0.56 + i * 0.13, -0.27 - i * 0.03], [0.9, 0.66 + i * 0.13, -0.235 - i * 0.03]);
    for (const s of [-1, 1]) { m.box("frame", [s * 0.66, 0, -0.22], [s * 0.72, 0.42, -0.16]); m.box("frame", [s * 0.66, 0, 0.18], [s * 0.72, 0.42, 0.24]); m.box("frame", [s * 0.66, 0.38, -0.22], [s * 0.72, 0.42, 0.24]); m.box("frame", [s * 0.66, 0.4, -0.3], [s * 0.72, 0.94, -0.26]); }
  } },
  cone: { name: "Traffic cone", tags: ["street"], colors: { body: "#f06a1f", band: "#f2f2ee", foot: "#25282f" }, make(m) {
    m.box("foot", [-0.2, 0, -0.2], [0.2, 0.035, 0.2], undefined, { bevel: 0.05 });
    m.loft("body", "y", [ring(0.035, 0.145), ring(0.2, 0.115, "band"), ring(0.32, 0.09), ring(0.42, 0.07, "band"), ring(0.5, 0.053), ring(0.62, 0.028)], 14);
  } },
  "potted-plant": { name: "Potted plant", tags: ["plant", "home"], colors: { pot: "#b7643f", rim: "#8f4a2d", soil: "#33241b", leaf: "#3f7d3a", leaf2: "#66a34a" }, make(m) {
    m.loft("pot", "y", [ring(0, 0.15), ring(0.24, 0.21, "rim"), ring(0.25, 0.235, "rim"), ring(0.31, 0.235, "rim"), ring(0.31, 0.2, "rim"), ring(0.27, 0.19)], 12, { capEnd: false });
    m.loft("soil", "y", [ring(0.24, 0.19), ring(0.28, 0.2)], 12);
    for (let i = 0; i < 15; i++) {
      const a = i * 2.4, up = 0.5 + ((i * 7) % 5) * 0.1, out = 0.24 + ((i * 3) % 4) * 0.06, w = 0.055, c = Math.cos(a), s = Math.sin(a), at = (r, y, side) => m.vert([c * r - s * side, y, s * r + c * side]);
      const slot = i % 3 ? "leaf" : "leaf2", b = [at(0.03, 0.28, 0), at(out * 0.45, 0.28 + up * 0.7, w), at(out, 0.28 + up, 0), at(out * 0.45, 0.28 + up * 0.7, -w), at(out * 0.42, 0.28 + up * 0.62, 0)];
      const under = [0, -2, 0], over = [c * 0.1, 5, s * 0.1];
      for (const from of [under, over]) { m.tri(slot, b[0], b[1], b[4], from); m.tri(slot, b[0], b[4], b[3], from); m.tri(slot, b[4], b[1], b[2], from); m.tri(slot, b[4], b[2], b[3], from); }
    }
  } },
  table: { name: "Table", tags: ["furniture", "home"], colors: { top: "#b98a58", leg: "#353b47" }, make(m) {
    m.loft("top", "y", [ring(0.7, 0.44), ring(0.715, 0.5), ring(0.75, 0.5)], 18);
    pole(m, "leg", 0, 0, 0.03, 0.71, 0.045); m.loft("leg", "y", [ring(0, 0.28), ring(0.03, 0.27), ring(0.07, 0.06)], 14);
  } },
  stool: { name: "Stool", tags: ["seat", "furniture", "home"], colors: { seat: "#d9572f", leg: "#353b47" }, make(m) {
    m.loft("seat", "y", [ring(0.44, 0.17), ring(0.46, 0.19), ring(0.5, 0.19), ring(0.515, 0.17)], 14);
    for (let i = 0; i < 4; i++) { const a = (i + 0.5) * TAU / 4, c = Math.cos(a), s = Math.sin(a); m.loft("leg", "y", [{ c: [c * 0.2, 0, s * 0.2], r1: 0.018, r2: 0.018 }, { c: [c * 0.12, 0.45, s * 0.12], r1: 0.018, r2: 0.018 }], 6); }
    m.band("leg", 0.17, 0.19, [0, 0], 0.158, 0.158, 0.018, 14);
  } },
  "drink-machine": { name: "Drink machine", tags: ["street", "shop"], colors: { body: "#23566b", dark: "#10161d", glass: "#1c3c4a", light: "#3a7f8f", can: "#e0522f", can2: "#e9b94a", can3: "#4d8f5b", trim: "#ff7b2e" }, glow: { light: "#7deaff", glass: "#10303a" }, make(m) {
    m.box("body", [-0.45, 0.06, -0.38], [0.45, 1.9, 0.36], undefined, { bevel: 0.04 }); m.box("dark", [-0.42, 0, -0.35], [0.42, 0.07, 0.33]);
    m.box("light", [-0.39, 1.66, 0.355], [0.39, 1.82, 0.375]); m.box("glass", [-0.39, 0.62, 0.35], [0.2, 1.6, 0.366]);
    for (let r = 0; r < 4; r++) { m.box("dark", [-0.38, 0.65 + r * 0.24, 0.366], [0.19, 0.665 + r * 0.24, 0.39]); for (let c = 0; c < 5; c++) m.loft(["can", "can2", "can3"][(c + r) % 3], "y", [{ c: [-0.32 + c * 0.115, 0.665 + r * 0.24, 0.39], r1: 0.035, r2: 0.035 }, { c: [-0.32 + c * 0.115, 0.79 + r * 0.24, 0.39], r1: 0.035, r2: 0.035 }], 8); }
    m.box("dark", [0.25, 1.1, 0.35], [0.39, 1.35, 0.37]); m.box("light", [0.27, 1.26, 0.37], [0.37, 1.32, 0.374]); m.box("trim", [0.27, 1.0, 0.35], [0.37, 1.05, 0.372]); m.box("dark", [-0.3, 0.22, 0.35], [0.3, 0.46, 0.37]);
  } },
  "neon-sign": { name: "Neon sign", tags: ["light", "street"], colors: { frame: "#1b1f28", pink: "#8c2a5c", blue: "#1f6f86" }, glow: { pink: "#ff4fa3", blue: "#45e6ff" }, make(m) {
    m.box("frame", [-0.6, 0, -0.05], [0.6, 1.2, 0.02], undefined, { bevel: 0.02 });
    const bar = (slot, x0, y0, x1, y1, r = 0.018) => { const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy), nx = -dy / l * r, ny = dx / l * r; const q = [[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]], f = q.map(([x, y]) => m.vert([x, y, 0.075])), b = q.map(([x, y]) => m.vert([x, y, 0.045])), c = [(x0 + x1) / 2, (y0 + y1) / 2, 0.06]; m.quad(slot, ...f, c); m.quad(slot, ...b, c); for (let i = 0; i < 4; i++) m.quad(slot, f[i], f[(i + 1) % 4], b[(i + 1) % 4], b[i], c); };
    // a location pin with a grid globe in it
    const P = Array.from({ length: 21 }, (_, i) => { const a = -0.62 + (i / 20) * (Math.PI + 1.24); return [Math.cos(a) * 0.36, 0.72 + Math.sin(a) * 0.36]; }); const pin = [[0, 0.12], ...P, [0, 0.12]];
    for (let i = 0; i < pin.length - 1; i++) bar("pink", ...pin[i], ...pin[i + 1]);
    const C = (rx, k = 16) => { for (let i = 0; i < k; i++) { const a = (i / k) * TAU, b = ((i + 1) / k) * TAU; bar("blue", Math.cos(a) * rx, 0.72 + Math.sin(a) * 0.2, Math.cos(b) * rx, 0.72 + Math.sin(b) * 0.2, 0.012); } };
    C(0.2); C(0.085); bar("blue", -0.2, 0.72, 0.2, 0.72, 0.012);
  } },
  dish: { name: "Satellite dish", tags: ["roof"], colors: { dish: "#c9ced6", arm: "#5b6472", tip: "#ff7b2e" }, make(m) {
    m.loft("arm", "y", [ring(0, 0.2), ring(0.04, 0.2), ring(0.05, 0.04), ring(0.75, 0.035)], 10);
    const turn = (p) => { const a = -0.7, c = Math.cos(a), s = Math.sin(a); return [p[0], 0.95 + p[1] * c - p[2] * s, p[1] * s + p[2] * c]; };
    m.with(turn, () => {
      const R = [[0, 0.02], [0.2, 0.05], [0.38, 0.13], [0.5, 0.22]], N = 16, pt = (k, i, o) => m.vert([Math.cos((i / N) * TAU) * R[k][0], Math.sin((i / N) * TAU) * R[k][0], R[k][1] + o]);
      for (let k = 0; k < 3; k++) for (let i = 0; i < N; i++) { const q = (o) => [pt(k, i, o), pt(k, i + 1, o), pt(k + 1, i + 1, o), pt(k + 1, i, o)]; m.quad("dish", ...q(0), [0, 0, -4]); m.quad("dish", ...q(-0.015), [0, 0, 4]); }
      m.box("arm", [-0.012, -0.012, 0.03], [0.012, 0.012, 0.5]); m.box("tip", [-0.035, -0.035, 0.48], [0.035, 0.035, 0.56]); m.box("arm", [-0.05, -0.16, -0.12], [0.05, 0.1, 0.02]);
    });
  } },
  globe: { name: "Map globe", tags: ["map", "light"], colors: { base: "#262d3a", trim: "#ff7b2e", sea: "#174a63", land: "#2f8f74", ring: "#1f6f86" }, glow: { land: "#3cd6a4", ring: "#45e6ff", sea: "#0b2836" }, make(m) {
    m.loft("base", "y", [ring(0, 0.42), ring(0.12, 0.4), ring(0.14, 0.3, "trim"), ring(0.17, 0.3), ring(0.5, 0.16), ring(0.56, 0.2)], 18);
    const c = [0, 1.15, 0];
    m.ellipsoid(([x, y, z]) => { const lon = Math.atan2(z, x), lat = Math.asin(Math.max(-1, Math.min(1, (y - 1.15) / 0.46))), v = Math.sin(lon * 2 + 0.6) * Math.cos(lat * 2.2 + Math.sin(lon) * 0.9) + 0.45 * Math.sin(lon * 5 + lat * 3); return v > 0.28 || Math.abs(lat) > 1.25 ? "land" : "sea"; }, c, [0.46, 0.46, 0.46], 28, 16);
    m.band("ring", 1.14, 1.16, [0, 0], 0.54, 0.54, 0.02, 32);
  } },
  fence: { name: "Fence", tags: ["wall", "street"], colors: { post: "#3b424e", bar: "#59626f" }, make(m) {
    for (const x of [-1, 1]) { m.box("post", [x * 1.0 - 0.04, 0, -0.04], [x * 1.0 + 0.04, 1.2, 0.04]); }
    for (const y of [0.14, 1.04]) m.box("post", [-0.96, y, -0.02], [0.96, y + 0.05, 0.02]);
    for (let i = 0; i < 13; i++) m.box("bar", [-0.876 + i * 0.146 - 0.012, 0.19, -0.012], [-0.876 + i * 0.146 + 0.012, 1.04, 0.012]);
  } },
  ball: { name: "Ball", tags: ["sport"], colors: { white: "#f1f1ec", black: "#1d2027" }, make: ball(0.25) },
};

/** A football: twelve five-sided dark patches on a round body. */
function ball(R, up = R) {
  return (m) => {
    const g = (1 + Math.sqrt(5)) / 2, dirs = [];
    for (const a of [-1, 1]) for (const b of [-g, g]) dirs.push([0, a, b], [a, b, 0], [b, 0, a]);
    const L = Math.hypot(1, g);
    // Twenty triangles, split finely so that the ball stays round; the thirds at their corners are the dark patches.
    const N = dirs.map((d) => d.map((v) => v / L)), V = (p) => { const l = Math.hypot(...p); return m.vert([p[0] / l * R, p[1] / l * R + up, p[2] / l * R]); };
    const faces = [];
    for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) { const d = (a, b) => N[a].reduce((s, v, n) => s + v * N[b][n], 0); if (d(i, j) > 0.4 && d(j, k) > 0.4 && d(i, k) > 0.4) faces.push([i, j, k]); }
    const S = 9;
    // The weight of a corner is above 2/3 in its dark patch.
    const inCorner = (t, f) => { const mid = [0, 1, 2].map((n) => (t[0][n] + t[1][n] + t[2][n]) / 3), sum = f.map((k) => N[k][0] * mid[0] + N[k][1] * mid[1] + N[k][2] * mid[2]), c = 1 / Math.sqrt(5), all = (sum[0] + sum[1] + sum[2]) / (1 + 2 * c); return sum.some((v) => (v - c * all) / (1 - c) > 2 / 3); };
    for (const f of faces) {
      const at = (a, b) => { const c = S - a - b; return [0, 1, 2].map((n) => (N[f[0]][n] * a + N[f[1]][n] * b + N[f[2]][n] * c) / S); };
      for (let a = 0; a < S; a++) for (let b = 0; b < S - a; b++) for (const t of [[at(a, b), at(a + 1, b), at(a, b + 1)], a + b < S - 1 ? [at(a + 1, b), at(a + 1, b + 1), at(a, b + 1)] : null]) {
        if (!t) continue;
        const o = inCorner(t, f) ? "black" : "white";
        m.tri(o, ...t.map(V), [0, up, 0]);
      }
    }
  };
}

const FIELD = { colors: { g1: "#1f4d22", g2: "#265a28", line: "#f3f5f0", post: "#f4f4f4", net: "#c7ccd2", stand: "#5b6472", seat: "#1d4a7a", seat2: "#a53d1c", kerb: "#39404c" }, make(m) {
  const X = 15.9, Z = 27;
  for (let i = 0; i < 12; i++) m.box(i % 2 ? "g1" : "g2", [-X, -0.02, -Z + (i * Z) / 6], [X, 0.02, -Z + ((i + 1) * Z) / 6]);
  const line = (x0, z0, x1, z1) => m.box("line", [Math.min(x0, x1), 0.015, Math.min(z0, z1)], [Math.max(x0, x1), 0.028, Math.max(z0, z1)]), w = 0.07, bx = 14.6, bz = 24.4;
  for (const s of [-1, 1]) {
    line(s * bx - w, -bz, s * bx + w, bz); line(-bx, s * bz - w, bx, s * bz + w);
    for (const [hx, d] of [[7, 5.4], [3.6, 2.2]]) { line(-hx, s * (bz - d) - w, hx, s * (bz - d) + w); for (const k of [-1, 1]) line(k * hx - w, s * bz, k * hx + w, s * (bz - d)); }
  }
  line(-bx, -w, bx, w);
  const arc = (cx, cz, r, a0, a1, n) => { for (let i = 0; i < n; i++) { const p = (k, q) => { const a = a0 + ((a1 - a0) * k) / n; return m.vert([cx + Math.cos(a) * q, 0.028, cz + Math.sin(a) * q]); }; m.quad("line", p(i, r - w), p(i + 1, r - w), p(i + 1, r + w), p(i, r + w), [cx, -5, cz]); } };
  arc(0, 0, 3.6, 0, TAU, 40); arc(0, 0, 0.09, 0, TAU, 10);
  for (const s of [-1, 1]) { arc(0, s * (bz - 4), 0.14, 0, TAU, 8); arc(0, s * (bz - 4), 3, s > 0 ? Math.PI + 0.485 : 0.485, s > 0 ? TAU - 0.485 : Math.PI - 0.485, 16); for (const k of [-1, 1]) arc(k * bx, s * bz, 0.9, s > 0 ? (k > 0 ? Math.PI : 1.5 * Math.PI) : k > 0 ? Math.PI / 2 : 0, s > 0 ? (k > 0 ? 1.5 * Math.PI : TAU) : k > 0 ? Math.PI : Math.PI / 2, 6); }
  for (const s of [-1, 1]) { // goals: posts, bar and a net of thin strings
    const z0 = s * bz, z1 = s * 26.4, H = 2.2;
    const bar = (a, b, r, slot) => m.box(slot, [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r], [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r]);
    for (const k of [-1, 1]) { bar([k * 1.95, 0.05, z0], [k * 1.95, H, z0], 0.06, "post"); bar([k * 1.95, 0.05, z1], [k * 1.95, H, z1], 0.03, "post"); bar([k * 1.95, H, z0], [k * 1.95, H, z1], 0.03, "post"); for (let y = 0.3; y < H; y += 0.3) bar([k * 1.95, y, z0], [k * 1.95, y, z1], 0.008, "net"); for (let i = 1; i < 7; i++) bar([k * 1.95, 0, z0 + (z1 - z0) * i / 7], [k * 1.95, H, z0 + (z1 - z0) * i / 7], 0.008, "net"); }
    bar([-1.95, H, z0], [1.95, H, z0], 0.06, "post"); bar([-1.95, H, z1], [1.95, H, z1], 0.03, "post");
    for (let y = 0.3; y < H; y += 0.3) bar([-1.95, y, z1], [1.95, y, z1], 0.008, "net");
    for (let i = 1; i < 13; i++) { const x = -1.95 + i * 0.3; bar([x, 0, z1], [x, H, z1], 0.008, "net"); bar([x, H, z0], [x, H, z1], 0.008, "net"); }
  }
  for (const s of [-1, 1]) for (let b = -1; b <= 1; b++) for (let r = 0; r < 4; r++) { // stands along both sides
    const x = s * (18.6 + r * 0.95), z = b * 15.5;
    m.box("stand", [x, 0, z - 6.8], [x + s * 0.95, 0.4 + r * 0.45, z + 6.8]);
    for (let i = 0; i < 17; i++) { const q = z - 6.4 + i * 0.8, slot = (i + r + b) % 5 ? "seat" : "seat2", y = 0.4 + r * 0.45; m.box(slot, [x + s * 0.3, y, q - 0.26], [x + s * 0.72, y + 0.09, q + 0.26]); m.box(slot, [x + s * 0.66, y + 0.09, q - 0.26], [x + s * 0.73, y + 0.45, q + 0.26]); }
  }
} };

// The courier that flies through the street of examples/demo-world: a parcel under four fans.
const COURIER = { colors: { body: "#e9e4d8", dark: "#262b36", trim: "#ff7b2e", box: "#a8773f", tape: "#e3c98f", eye: "#134a55", red: "#6b1c18", blade: "#5b6472" }, glow: { eye: "#5ad2ff", red: "#ff4a3a" }, make(m) {
  m.box("body", [-0.2, 0.02, -0.34], [0.2, 0.17, 0.34], undefined, { bevel: 0.05 });
  m.box("trim", [-0.205, 0.075, -0.2], [0.205, 0.105, 0.2]);
  m.box("eye", [-0.13, 0.07, 0.33], [0.13, 0.115, 0.352]);
  m.box("red", [-0.13, 0.08, -0.352], [0.13, 0.105, -0.33]);
  m.box("dark", [-0.14, -0.05, -0.18], [0.14, 0.02, 0.18]);
  m.box("box", [-0.21, -0.36, -0.25], [0.21, -0.05, 0.25]);
  m.box("tape", [-0.03, -0.363, -0.253], [0.03, -0.047, 0.253]);
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const x = a * 0.44, z = b * 0.36;
    m.box("dark", [Math.min(a * 0.18, x), 0.08, z - 0.025], [Math.max(a * 0.18, x), 0.115, z + 0.025]);
    m.band("body", 0.06, 0.15, [x, z], 0.2, 0.2, 0.02, 18);
    m.box("blade", [x - 0.18, 0.11, z - 0.018], [x + 0.18, 0.118, z + 0.018]);
    m.box("blade", [x - 0.018, 0.11, z - 0.18], [x + 0.018, 0.118, z + 0.18]);
    pole(m, "dark", x, z, 0.07, 0.135, 0.03);
  }
} };

export async function courier() {
  const { glb, triangles } = await model(COURIER, "courier");
  const p = fileURLToPath(new URL("../../../../examples/demo-world/public/assets/courier.glb", import.meta.url));
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, glb);
  return `${triangles} triangles`;
}

async function model(def, name) { const m = new Mesh(); def.make(m); return { mesh: m, ...(await writeGlb(m, { name, colors: def.colors, glow: def.glow, rough: 0.8 })) }; }

export async function props() {
  let most = 0;
  for (const [id, def] of Object.entries(PROPS)) {
    const { mesh, glb, triangles } = await model(def, id);
    most = Math.max(most, triangles);
    save(`props/${id}.glb`, glb);
    const faces = mesh.faces().map((f) => ({ slot: f.slot, p: f.v.map((v) => v.p) })), all = faces.flatMap((f) => f.p), lo = [0, 1, 2].map((i) => Math.min(...all.map((p) => p[i]))), hi = [0, 1, 2].map((i) => Math.max(...all.map((p) => p[i])));
    const size = Math.hypot(...hi.map((v, i) => v - lo[i])) * 0.95;
    await write(`previews/props/${id}.jpg`, picture(render(faces, { colors: def.colors, glow: def.glow, w: 320, h: 320, yaw: 0.6, pitch: 0.35, center: lo.map((v, i) => (v + hi[i]) / 2), height: Math.max(size, 0.5), bg: cardBg }), 320, 320));
  }
  await courier();
  // the football example: a ball of radius 1 round its middle, and the field
  const put = (rel, data) => { const p = fileURLToPath(new URL(rel, import.meta.url)); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); };
  put("../../../../examples/football-demo/public/assets/football.glb", (await model({ ...PROPS.ball, make: ball(1.05, 0) }, "football")).glb);
  const field = await model(FIELD, "field");
  put("../../../../examples/football-demo/public/assets/football-field.glb", field.glb);
  return `${Object.keys(PROPS).length} props, at most ${most} triangles; football field ${field.triangles} triangles`;
}
