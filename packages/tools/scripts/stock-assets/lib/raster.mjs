// A tiny software renderer (z-buffer, flat shading, one sun and a sky light) for the preview
// pictures of the avatars and props, and to look at animation poses without a browser.
import { Quaternion, Vector3 } from "three";
import { hex } from "./glb.mjs";
import { raw } from "./image.mjs";

/** World matrix (rotation, position) of every bone for local rotations and a hips position. */
export function poseSkeleton(bones, local = {}, hips = null) {
  const w = {};
  for (const [name, b] of Object.entries(bones)) {
    const parent = b.parent && w[b.parent];
    const q = (local[name] ?? new Quaternion()).clone();
    const rest = new Vector3(...b.pos);
    if (!parent) w[name] = { q, p: hips ? new Vector3(...hips) : rest };
    else {
      const off = rest.sub(new Vector3(...bones[b.parent].pos)).applyQuaternion(parent.q);
      w[name] = { q: parent.q.clone().multiply(q), p: parent.p.clone().add(off) };
    }
  }
  return w;
}

export function skinFaces(faces, bones, world) {
  return faces.map((f) => {
    const p = f.v.map(({ p, skin }) => {
      const o = new Vector3();
      let total = 0;
      for (const [bn, wt] of skin) {
        const b = bones[bn], m = world[bn];
        o.addScaledVector(new Vector3(p[0] - b.pos[0], p[1] - b.pos[1], p[2] - b.pos[2]).applyQuaternion(m.q).add(m.p), wt);
        total += wt;
      }
      return o.divideScalar(total).toArray();
    });
    return { slot: f.slot, p };
  });
}

/**
 * faces: [{ slot, p:[3 points] }]. view: { yaw, pitch, center:[x,y,z], height } (orthographic, yaw 0 = seen from +Z).
 * Returns RGBA pixels, w x h.
 */
export function render(faces, { colors, glow = {}, w = 256, h = 256, yaw = 0.5, pitch = 0.15, center, height, bg = null, ground = null }) {
  const S = 2, W = w * S, H = h * S;
  const rgb = new Float32Array(W * H * 4), z = new Float32Array(W * H).fill(-Infinity);
  if (bg) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rgb.set([...bg(x / W, y / H), 255], (y * W + x) * 4);
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const k = H / height;
  const view = ([x, y, zz]) => {
    x -= center[0]; y -= center[1]; zz -= center[2];
    const x1 = x * cy - zz * sy, z1 = x * sy + zz * cy;
    return [W / 2 + x1 * k, H / 2 - (y * cp - z1 * sp) * k, (y * sp + z1 * cp) * k];
  };
  const sun = new Vector3(0.45, 0.75, 0.6).normalize(), rim = new Vector3(-0.8, 0.25, -0.5).normalize();
  const all = ground === null ? faces : [...faces];
  for (const f of all) {
    const [a, b, c] = f.p.map(view);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (area >= 0) continue; // seen from behind
    const e1 = new Vector3(...f.p[1]).sub(new Vector3(...f.p[0])), e2 = new Vector3(...f.p[2]).sub(new Vector3(...f.p[0]));
    const n = e1.cross(e2).normalize();
    // light turns with the camera
    const nv = new Vector3(n.x * cy - n.z * sy, n.y, n.x * sy + n.z * cy);
    const light = 0.42 + 0.2 * (nv.y * 0.5 + 0.5) + 0.75 * Math.max(0, nv.dot(sun)) + 0.18 * Math.max(0, nv.dot(rim));
    const base = f.rgb ?? hex(colors[f.slot] ?? "#ff00ff"), g = glow[f.slot] && hex(glow[f.slot]);
    const col = base.map((v, i) => Math.min(255, ((v / 255) ** 2.2 * light) ** (1 / 2.2) * 255 + (g ? g[i] : 0)));
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area;
      const w1 = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const d = w0 * a[2] + w1 * b[2] + w2 * c[2], i = y * W + x;
      if (d <= z[i]) continue;
      z[i] = d;
      rgb.set([...col, 255], i * 4);
    }
  }
  const outPx = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, al = 0;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const o = ((y * S + j) * W + x * S + i) * 4, t = rgb[o + 3];
      r += rgb[o] * t; g += rgb[o + 1] * t; b += rgb[o + 2] * t; al += t;
    }
    if (al) outPx.set([r / al, g / al, b / al, al / (S * S)], (y * w + x) * 4);
  }
  return outPx;
}
export const picture = (px, w, h) => raw(w, h, 4, px);
