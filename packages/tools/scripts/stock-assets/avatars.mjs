// The avatars of the engine: a cyberpunk courier and three variants, modelled in code (original work).
// VRM 1.0 frame: metres, Y up, facing +Z, the character's left is +X, T-pose, bones without rotation.
import { Mesh, squared, lerp } from "./lib/mesh.mjs";
import { writeGlb } from "./lib/glb.mjs";
import { save, write } from "./lib/image.mjs";
import { render, picture } from "./lib/raster.mjs";

const SIDES = [[1, "left"], [-1, "right"]];

export const BONES = {};
const bone = (name, parent, pos) => (BONES[name] = { parent, pos });
bone("hips", null, [0, 0.95, 0]);
bone("spine", "hips", [0, 1.05, 0]);
bone("chest", "spine", [0, 1.17, 0]);
bone("upperChest", "chest", [0, 1.3, 0]);
bone("neck", "upperChest", [0, 1.45, 0]);
bone("head", "neck", [0, 1.53, 0]);
for (const [s, side] of SIDES) {
  bone(`${side}Shoulder`, "upperChest", [0.04 * s, 1.4, 0]);
  bone(`${side}UpperArm`, `${side}Shoulder`, [0.185 * s, 1.4, 0]);
  bone(`${side}LowerArm`, `${side}UpperArm`, [0.45 * s, 1.4, 0]);
  bone(`${side}Hand`, `${side}LowerArm`, [0.695 * s, 1.4, 0]);
  bone(`${side}UpperLeg`, "hips", [0.095 * s, 0.91, 0]);
  bone(`${side}LowerLeg`, `${side}UpperLeg`, [0.095 * s, 0.5, 0.005]);
  bone(`${side}Foot`, `${side}LowerLeg`, [0.095 * s, 0.09, -0.015]);
  bone(`${side}Toes`, `${side}Foot`, [0.095 * s, 0.03, 0.11]);
}

const boxy = squared(2.7), soft = squared(2.25);
const HEAD = [["head", 1]], CHEST = [["upperChest", 1]], HIPS = [["hips", 1]];
const PACK = [["chest", 0.35], ["upperChest", 0.65]];

/** Weights along the height of the torso; the hem also follows the thighs, so it opens when sitting. */
function torsoSkin([x, y, z]) {
  const stops = [[0.96, "hips"], [1.07, "spine"], [1.2, "chest"], [1.33, "upperChest"]];
  if (y < 0.96) {
    const t = Math.min(0.55, (0.96 - y) * 7) * (z > 0 ? 1 : 0.7), side = 0.5 + Math.max(-0.5, Math.min(0.5, x * 5));
    return [["hips", 1 - t], ["leftUpperLeg", t * side], ["rightUpperLeg", t * (1 - side)]];
  }
  if (y >= 1.33) return CHEST;
  const i = stops.findLastIndex(([h]) => y >= h), [h0, a] = stops[i], [h1, b] = stops[i + 1];
  const t = (y - h0) / (h1 - h0);
  return [[a, 1 - t], [b, t]];
}

function legs(m, o) {
  for (const [s, side] of SIDES) {
    const L = (n) => `${side}${n}`, x = 0.095 * s, U = [[L("UpperLeg"), 1]], D = [[L("LowerLeg"), 1]], F = [[L("Foot"), 1]], T = [[L("Toes"), 1]];
    const K = o.robot ? 0.86 : 1;
    m.loft("pants", "y", [
      { c: [0.088 * s, 0.94, 0], r1: 0.09, r2: 0.1, skin: [["hips", 0.5], [L("UpperLeg"), 0.5]] },
      { c: [x, 0.84, 0.003], r1: 0.09 * K, r2: 0.098 * K, skin: U },
      { c: [x, 0.68, 0.004], r1: 0.078 * K, r2: 0.083 * K, skin: U },
      { c: [x, 0.55, 0.006], r1: 0.068 * K, r2: 0.072 * K, skin: [[L("UpperLeg"), 0.8], [L("LowerLeg"), 0.2]] },
      { c: [x, 0.5, 0.008], r1: 0.064 * K, r2: 0.069 * K, skin: [[L("UpperLeg"), 0.5], [L("LowerLeg"), 0.5]] },
      { c: [x, 0.45, 0.004], r1: 0.066 * K, r2: 0.071 * K, skin: [[L("UpperLeg"), 0.2], [L("LowerLeg"), 0.8]] },
      { c: [x, 0.38, -0.004], r1: 0.07 * K, r2: 0.076 * K, skin: D },
      { c: [x, 0.3, -0.006], r1: 0.064 * K, r2: 0.068 * K, skin: D },
    ], 9, { capStart: false, capEnd: false, phase: 0.2, shape: soft });
    // knee guard
    m.loft("guard", "z", [
      { c: [x, 0.505, 0.055 * K], r1: 0.05 * K, r2: 0.075, skin: [[L("UpperLeg"), 0.35], [L("LowerLeg"), 0.65]], shape: boxy },
      { c: [x, 0.5, 0.087 * K], r1: 0.034 * K, r2: 0.05, skin: [[L("UpperLeg"), 0.35], [L("LowerLeg"), 0.65]], shape: boxy },
    ], 8, { phase: Math.PI / 8, capStart: false });
    // boot: shaft with a folded top, foot, thick sole with a lit heel
    m.loft("boot", "y", [
      { c: [x, 0.325, -0.006], r1: 0.076, r2: 0.082, skin: D },
      { c: [x, 0.285, -0.008], r1: 0.078, r2: 0.084, skin: D },
      { c: [x, 0.275, -0.008], r1: 0.067, r2: 0.073, skin: D },
      { c: [x, 0.16, -0.012], r1: 0.056, r2: 0.064, skin: D },
      { c: [x, 0.1, -0.01], r1: 0.056, r2: 0.068, skin: [[L("LowerLeg"), 0.4], [L("Foot"), 0.6]] },
      { c: [x, 0.05, -0.005], r1: 0.056, r2: 0.07, skin: F },
    ], 9, { phase: 0.2, shape: soft });
    m.band("strap", 0.185, 0.21, [x, -0.011], 0.056, 0.064, 0.012, 9, D);
    const toe = (z, w, h, skin) => ({ c: [x, 0.03 + h / 2, z], r1: w, r2: h / 2, skin, shape: boxy });
    m.loft("boot", "z", [
      toe(-0.075, 0.046, 0.07, F), toe(-0.02, 0.054, 0.1, F), toe(0.05, 0.057, 0.09, [[L("Foot"), 0.8], [L("Toes"), 0.2]]),
      toe(0.11, 0.058, 0.066, [[L("Foot"), 0.4], [L("Toes"), 0.6]]), toe(0.165, 0.052, 0.055, T), toe(0.188, 0.036, 0.036, T),
    ], 8, { phase: Math.PI / 8 });
    const sole = (z, w, skin) => ({ c: [x, 0.0175, z], r1: w, r2: 0.0175, skin, shape: squared(8) });
    m.loft("sole", "z", [sole(-0.088, 0.045, F), sole(-0.03, 0.061, F), sole(0.05, 0.062, F), sole(0.11, 0.064, [[L("Foot"), 0.4], [L("Toes"), 0.6]]), sole(0.175, 0.055, T), sole(0.2, 0.034, T)], 8, { phase: Math.PI / 8 });
    m.box("glowB", [x - 0.026, 0.012, -0.094], [x + 0.026, 0.026, -0.085], F);
    // cargo pocket on both thighs, pouch on the right one
    m.box(o.robot ? "guard" : "pocket", [x + s * 0.062 * K, 0.64, -0.045], [x + s * 0.1 * K, 0.78, 0.05], U, { taperTop: 0.08 });
    if (s < 0 && !o.robot) {
      m.band("strap", 0.69, 0.712, [x, 0.004], 0.08, 0.085, 0.01, 10, U);
      m.box("bag", [x - 0.09, 0.63, -0.04], [x - 0.13, 0.755, 0.035], U, { taperBottom: 0.15 });
    }
  }
}

function arms(m, o) {
  for (const [s, side] of SIDES) {
    const L = (n) => `${side}${n}`, X = (x) => x * s, U = [[L("UpperArm"), 1]], D = [[L("LowerArm"), 1]], H = [[L("Hand"), 1]];
    const elbow = (t) => [[L("UpperArm"), 1 - t], [L("LowerArm"), t]], K = o.robot ? 0.84 : 1;
    const ring = (x, r, skin, slot, y = 1.4) => ({ c: [X(x), y, 0], r1: r * K, r2: r * 0.98 * K, skin, slot });
    m.loft("jacket", "x", [
      { c: [X(0.095), 1.375, 0], r1: 0.1 * K, r2: 0.09 * K, skin: [["upperChest", 0.8], [L("UpperArm"), 0.2]] },
      { c: [X(0.15), 1.39, 0], r1: 0.084 * K, r2: 0.08 * K, skin: [["upperChest", 0.45], [L("UpperArm"), 0.55]] },
      ring(0.21, 0.077, [["upperChest", 0.1], [L("UpperArm"), 0.9]]),
      ring(0.29, 0.071, U), ring(0.38, 0.064, U), ring(0.43, 0.061, elbow(0.3)), ring(0.47, 0.061, elbow(0.7)),
      ring(0.52, 0.065, D), ring(0.61, 0.058, D),
    ], 9, { capStart: false, phase: 0.1, shape: soft });
    // shoulder patch, arm bands, cuff
    m.with(null, () => {
      m.loft("accent", "x", [ring(0.265, 0.077, U), ring(0.268, 0.082, U), ring(0.292, 0.08, U), ring(0.295, 0.074, U)], 9, { capStart: false, capEnd: false, phase: 0.1, shape: soft });
      if (s > 0 || o.robot) m.loft("glowA", "x", [ring(0.306, 0.071, U), ring(0.308, 0.077, U), ring(0.318, 0.076, U), ring(0.32, 0.07, U)], 9, { capStart: false, capEnd: false, phase: 0.1, shape: soft });
      m.loft("cuff", "x", [ring(0.6, 0.058, D), ring(0.602, 0.065, D), ring(0.645, 0.062, D), ring(0.65, 0.04, D)], 9, { capStart: false, capEnd: false, phase: 0.1, shape: soft });
    });
    // glove
    const palm = (x, h, d, z, skin) => ({ c: [X(x), 1.398, z], r1: h, r2: d, skin, shape: boxy });
    m.loft("glove", "x", [palm(0.635, 0.032, 0.036, 0, D), palm(0.69, 0.03, 0.036, 0, [[L("LowerArm"), 0.4], [L("Hand"), 0.6]]), palm(0.72, 0.025, 0.047, 0.002, H), palm(0.785, 0.023, 0.048, 0.002, H)], 8, { phase: Math.PI / 8 });
    for (const [z, len, w] of [[0.03, 0.068, 0.0105], [0.007, 0.078, 0.0115], [-0.016, 0.072, 0.0105], [-0.036, 0.056, 0.0095]]) {
      m.box("glove", [X(0.78), 1.386, z - w], [X(0.782 + len * 0.55), 1.411, z + w], H);
      m.box("finger", [X(0.782 + len * 0.55), 1.38, z - w * 0.92], [X(0.782 + len), 1.402, z + w * 0.92], H);
    }
    m.box("glove", [X(0.705), 1.375, 0.036], [X(0.745), 1.402, 0.066], H);
    m.box("finger", [X(0.735), 1.375, 0.052], [X(0.785), 1.398, 0.074], H);
    if (s > 0) { // wrist computer
      m.box("guard", [X(0.55), 1.452, -0.03], [X(0.625), 1.474, 0.032], D);
      m.box("glowA", [X(0.558), 1.4735, -0.022], [X(0.617), 1.4765, 0.024], D);
    }
  }
}

function torso(m, o) {
  m.loft("pants", "y", [
    { c: [0, 0.85, 0], r1: 0.115, r2: 0.09, skin: HIPS }, { c: [0, 0.92, 0], r1: 0.158, r2: 0.112, skin: HIPS }, { c: [0, 1.0, 0], r1: 0.15, r2: 0.105, skin: HIPS },
  ], 10, { shape: soft });
  const J = (y, r1, r2, z = 0, slot) => ({ c: [0, y, z], r1, r2, skin: torsoSkin, slot, shape: soft });
  m.loft("jacket", "y", [
    J(0.9, 0.174, 0.13, 0, "hem"), J(0.945, 0.178, 0.133), J(1.03, 0.166, 0.124), J(1.12, 0.168, 0.124, 0.002), J(1.22, 0.18, 0.13, 0.004),
    J(1.31, 0.182, 0.13, 0.002), J(1.385, 0.16, 0.114, -0.002), J(1.44, 0.1, 0.082, -0.006),
  ], 14, { capEnd: false, phase: Math.PI / 14 });
  // front: zip, chest strap, pockets
  const front = (y) => (y < 1.03 ? lerp(0.131, 0.124, (y - 0.94) / 0.09) : y < 1.22 ? lerp(0.124, 0.134, (y - 1.03) / 0.19) : lerp(0.134, 0.112, Math.max(0, y - 1.3) / 0.085));
  for (let y = 0.91; y < 1.38; y += 0.0475) m.box("accent", [-0.007, y, front(y) - 0.02], [0.007, y + 0.0475, front(y + 0.02) + 0.006], torsoSkin([0, y + 0.02, 0.1]));
  for (const s of [1, -1]) {
    m.box(o.robot ? "guard" : "pocket", [s * 0.035, 1.2, 0.09], [s * 0.115, 1.275, 0.139], [["chest", 0.5], ["upperChest", 0.5]], { taperTop: 0.05 });
    m.box("pocket", [s * 0.06, 0.965, 0.085], [s * 0.135, 1.05, 0.133], [["hips", 0.5], ["spine", 0.5]]);
    // backpack straps
    for (const [y0, y1, z0, z1] of [[1.12, 1.2, 0.128, 0.137], [1.2, 1.29, 0.137, 0.14], [1.29, 1.37, 0.139, 0.122], [1.37, 1.43, 0.122, 0.07]]) {
      const v = (x, y, z) => m.vert([s * x, y, z], torsoSkin([0, y, z]));
      m.quad("strap", v(0.082, y0, z0), v(0.114, y0, z0 - 0.012), v(0.114, y1, z1 - 0.012), v(0.082, y1, z1), [s * 0.09, (y0 + y1) / 2, 0]);
    }
  }
  // belt
  m.band("strap", 0.985, 1.015, [0, 0], 0.166, 0.124, 0.012, 14, [["hips", 0.6], ["spine", 0.4]], { shape: soft });
  m.box("accent", [-0.026, 0.982, 0.128], [0.026, 1.018, 0.144], [["hips", 0.6], ["spine", 0.4]]);
}

function backpack(m, o) {
  const y0 = o.robot ? 1.12 : 1.06, y1 = o.robot ? 1.36 : 1.39, z = -0.105;
  m.box("bag", [-0.125, y0, z - 0.125], [0.125, y1 - 0.055, z + 0.01], PACK, { bevel: 0.022 });
  m.box("accent", [-0.13, y1 - 0.06, z - 0.133], [0.13, y1, z + 0.012], PACK, { bevel: 0.026, taperTop: 0.06 });
  // lit strip down the middle, pocket below
  m.box("glowA", [-0.0095, y0 + 0.115, z - 0.131], [0.0095, y1 - 0.075, z - 0.12], PACK);
  m.box("strap", [-0.018, y0 + 0.105, z - 0.1275], [0.018, y1 - 0.062, z - 0.12], PACK);
  m.box("pocket", [-0.09, y0 + 0.012, z - 0.15], [0.09, y0 + 0.098, z - 0.12], PACK, { taperTop: 0.05 });
  if (o.robot) {
    for (const s of [1, -1]) m.loft("guard", "y", [{ c: [s * 0.085, y1 - 0.005, z - 0.055], r1: 0.026, r2: 0.026, skin: PACK }, { c: [s * 0.085, y1 + 0.03, z - 0.055], r1: 0.02, r2: 0.02, skin: PACK }], 8);
    return;
  }
  // rolled mat across the top
  m.loft("mat", "x", [-0.155, -0.15, 0.15, 0.155].map((x, i) => ({ c: [x, y1 + 0.036, z - 0.055], r1: i % 3 ? 0.042 : 0.034, r2: i % 3 ? 0.042 : 0.034, skin: PACK })), 10);
  for (const s of [1, -1]) m.loft("strap", "x", [0.082, 0.098].map((x) => ({ c: [s * x, y1 + 0.036, z - 0.055], r1: 0.0455, r2: 0.0455, skin: PACK })), 10);
  // flask on the left, aerial with a lit tip on the right
  m.loft("guard", "y", [{ c: [0.148, y0 + 0.02, z - 0.055], r1: 0.028, r2: 0.028, skin: PACK }, { c: [0.148, y0 + 0.15, z - 0.055], r1: 0.028, r2: 0.028, skin: PACK }, { c: [0.148, y0 + 0.165, z - 0.055], r1: 0.014, r2: 0.014, skin: PACK, slot: "accent" }, { c: [0.148, y0 + 0.185, z - 0.055], r1: 0.014, r2: 0.014, skin: PACK, slot: "accent" }], 8);
  m.box("guard", [-0.125, y0 + 0.08, z - 0.085], [-0.15, y0 + 0.2, z - 0.03], PACK);
  m.box("strap", [-0.141, y0 + 0.2, z - 0.061], [-0.135, y1 + 0.2, z - 0.055], PACK);
  m.box("glowB", [-0.1435, y1 + 0.2, z - 0.0635], [-0.1325, y1 + 0.222, z - 0.0525], PACK);
}

const HC = [0, 1.632, 0.01], HR = [0.09, 0.115, 0.102];
const headShape = ([x, y, z]) => {
  const t = Math.max(0, Math.min(1, (-y - 0.05) / 0.95));
  return [x * (1 - 0.34 * t), y, z * (1 - 0.12 * t) + (y < -0.25 && z > 0 ? 0.05 * z : 0)];
};

function neck(m, o) {
  const N = [["upperChest", 0.5], ["neck", 0.5]];
  m.loft(o.robot ? "joint" : "skin", "y", [{ c: [0, 1.42, -0.004], r1: 0.05, r2: 0.053, skin: N }, { c: [0, 1.5, 0], r1: 0.047, r2: 0.05, skin: [["neck", 1]] }, { c: [0, 1.57, 0.006], r1: 0.05, r2: 0.052, skin: HEAD }], 8, { capStart: false, capEnd: false });
  // high collar, open at the front
  const arc = [Math.PI / 2 + 0.5, Math.PI * 2.5 - 0.5];
  const collar = (y, r, z, slot) => ({ c: [0, y, z], r1: r, r2: r * 0.9, skin: N, slot });
  m.loft("jacket", "y", [collar(1.425, 0.098, -0.008), collar(1.475, 0.092, -0.012), collar(1.52, 0.095, -0.017, "collar"), collar(1.535, 0.092, -0.018, "collar")], 12, { arc });
  // the inner side, turned the other way
  const inner = [[1.535, 0.092, -0.018], [1.44, 0.074, -0.008]].map(([y, r, z]) => Array.from({ length: 13 }, (_, i) => { const a = lerp(arc[0], arc[1], i / 12); return m.vert([Math.cos(a) * r, y, z + Math.sin(a) * r * 0.9], N); }));
  for (let i = 0; i < 12; i++) {
    const p = inner[0][i].p, away = [p[0] * 3, p[1] - 0.2, p[2] * 3];
    m.quad("collar", inner[0][i], inner[0][i + 1], inner[1][i + 1], inner[1][i], away);
  }
}

function face(m, { bare = true } = {}) {
  m.ellipsoid("skin", HC, HR, 14, 10, HEAD, { shape: headShape });
  m.loft("skin", "z", [{ c: [0, 1.622, 0.1], r1: 0.013, r2: 0.018, skin: HEAD }, { c: [0, 1.612, 0.127], r1: 0.006, r2: 0.007, skin: HEAD }], 4, { capStart: false, phase: Math.PI / 4 });
  m.box("lips", [-0.02, 1.573, 0.095], [0.02, 1.579, 0.1035], HEAD);
  if (bare) for (const s of [1, -1]) m.box("skin", [s * 0.082, 1.6, -0.006], [s * 0.1, 1.645, 0.02], HEAD);
}

/** Goggles: a strap round the head and a dark lens with a lit line. */
function goggles(m, y = 1.647, lift = 0) {
  const c = [0, HC[2]];
  m.band("strap", y - 0.013 + lift, y + 0.013 + lift, c, 0.0935, 0.106, 0.008, 18, HEAD);
  const arc = [Math.PI / 2 - 1.15, Math.PI / 2 + 1.15];
  m.band("lens", y - 0.024 + lift, y + 0.024 + lift, c, 0.094, 0.108, 0.02, 10, HEAD, { arc });
  m.band("glowA", y - 0.0055 + lift, y + 0.0055 + lift, c, 0.094, 0.108, 0.0225, 10, HEAD, { arc: [Math.PI / 2 - 1.0, Math.PI / 2 + 1.0] });
  m.box("glowB", [-0.012, y - 0.007 + lift, c[1] - 0.12], [0.012, y + 0.007 + lift, c[1] - 0.108], HEAD);
}

function headset(m) {
  for (const s of [1, -1]) m.loft("guard", "x", [[0.086, 0.036], [0.108, 0.036], [0.114, 0.028]].map(([x, r]) => ({ c: [s * x, 1.622, 0.002], r1: r, r2: r, skin: HEAD, slot: x > 0.1 ? "accent" : "guard" })), 10, { capStart: false });
}

const heads = {
  /** Short sides, hair swept up and back. */
  hair(m) {
    face(m);
    m.ellipsoid("hair", [0, HC[1] + 0.004, HC[2] - 0.004], [HR[0] * 1.06, HR[1] * 1.05, HR[2] * 1.06], 14, 10, HEAD, { shape: headShape, keep: ([, y, z]) => y > HC[1] + 0.05 || (z < HC[2] - 0.01 && y > HC[1] - 0.075) });
    m.ellipsoid("hairTop", [0, HC[1] + 0.052, HC[2] - 0.012], [0.079, 0.088, 0.108], 12, 8, HEAD, { shape: ([x, y, z]) => [x * (1 - 0.12 * Math.abs(z)), Math.max(-0.25, y * (1 + 0.16 * z)), z < 0 ? z * 1.16 : z], keep: ([, y]) => y > HC[1] + 0.035 });
    goggles(m);
    headset(m);
  },
  /** Hood up, a deep shadowed opening. */
  hood(m) {
    face(m, { bare: false });
    goggles(m);
    const N = [["head", 0.75], ["neck", 0.25]];
    const o = (z, y, r1, r2, slot) => ({ c: [0, y, z], r1, r2, skin: HEAD, slot, shape: (u, w, a, p, q) => [u * (w < 0 ? 1 - 0.12 * (w / q) ** 2 : 1), w * (w > 0 ? 1.06 : 1.0)] });
    m.loft("jacket", "z", [o(0.105, 1.64, 0.112, 0.14, "accent"), o(0.09, 1.64, 0.122, 0.15), o(0.02, 1.637, 0.128, 0.155), o(-0.055, 1.63, 0.12, 0.148), o(-0.11, 1.62, 0.092, 0.12), o(-0.15, 1.605, 0.045, 0.065)], 14, { capStart: false });
    // inside of the hood
    const rim = [[0.105, 0.112, 0.14], [0.03, 0.098, 0.128]].map(([z, r1, r2]) => Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * Math.PI * 2; return m.vert([Math.cos(a) * r1, 1.64 + Math.sin(a) * r2, z], HEAD); }));
    for (let i = 0; i < 14; i++) { const p = rim[0][i].p; m.quad("collar", rim[0][i], rim[0][i + 1], rim[1][i + 1], rim[1][i], [p[0] * 4, 1.64 + (p[1] - 1.64) * 4, 0.07]); }
    m.loft("jacket", "y", [{ c: [0, 1.41, -0.004], r1: 0.13, r2: 0.112, skin: CHEST }, { c: [0, 1.46, -0.012], r1: 0.118, r2: 0.11, skin: N }, { c: [0, 1.53, -0.02], r1: 0.1, r2: 0.1, skin: HEAD }], 12, { capStart: false, capEnd: false });
  },
  /** Hard hat with a lamp, goggles below it. */
  helmet(m) {
    face(m);
    m.ellipsoid("hair", HC, [HR[0] * 1.05, HR[1] * 1.03, HR[2] * 1.05], 14, 10, HEAD, { shape: headShape, keep: ([, y, z]) => z < HC[2] - 0.015 && y > HC[1] - 0.08 });
    goggles(m, 1.64);
    m.loft("hat", "y", [[1.672, 0.112, 0.128], [1.7, 0.111, 0.127], [1.745, 0.098, 0.112], [1.775, 0.068, 0.08], [1.788, 0.03, 0.036]].map(([y, r1, r2]) => ({ c: [0, y, HC[2] - 0.004], r1, r2, skin: HEAD })), 14, { capStart: false });
    m.loft("hat", "y", [{ c: [0, 1.668, HC[2] + 0.012], r1: 0.121, r2: 0.152, skin: HEAD }, { c: [0, 1.68, HC[2] + 0.006], r1: 0.114, r2: 0.136, skin: HEAD }], 14);
    m.box("accent", [-0.014, 1.69, -0.112], [0.014, 1.796, 0.115], HEAD, { taperTop: 0.35 });
    m.box("guard", [-0.026, 1.7, 0.118], [0.026, 1.742, 0.15], HEAD);
    m.box("glowB", [-0.019, 1.707, 0.149], [0.019, 1.735, 0.154], HEAD);
    headset(m);
  },
  /** A machine: rounded casing, dark glass face, two lit eyes. */
  machine(m) {
    const h = (y, r1, r2, z = HC[2], slot) => ({ c: [0, y, z], r1, r2, skin: HEAD, slot, shape: squared(3) });
    m.loft("jacket", "y", [h(1.535, 0.062, 0.07, 0.012, "joint"), h(1.55, 0.085, 0.095), h(1.6, 0.102, 0.112), h(1.7, 0.104, 0.114), h(1.74, 0.09, 0.1), h(1.757, 0.05, 0.06)], 14, { phase: Math.PI / 14 });
    m.loft("lens", "z", [{ c: [0, 1.648, 0.1], r1: 0.09, r2: 0.066, skin: HEAD, shape: boxy }, { c: [0, 1.648, 0.13], r1: 0.078, r2: 0.055, skin: HEAD, shape: boxy }], 14, { phase: Math.PI / 14 });
    for (const s of [1, -1]) {
      m.box("glowA", [s * 0.022, 1.64, 0.128], [s * 0.05, 1.668, 0.133], HEAD);
      m.loft("guard", "x", [[0.098, 0.03], [0.118, 0.03], [0.124, 0.02]].map(([x, r]) => ({ c: [s * x, 1.65, 0.005], r1: r, r2: r, skin: HEAD, slot: x > 0.12 ? "accent" : "guard" })), 10, { capStart: false });
    }
    m.box("glowA", [-0.055, 1.612, 0.1285], [0.055, 1.6155, 0.1325], HEAD);
    m.box("guard", [0.116, 1.66, -0.002], [0.122, 1.8, 0.006], HEAD);
    m.box("glowB", [0.114, 1.8, -0.004], [0.124, 1.818, 0.008], HEAD);
    m.box("glowB", [-0.03, 1.66, -0.108], [0.03, 1.668, -0.1], HEAD);
  },
};

/** The hood lying on the back, for bare heads. */
function hoodDown(m) {
  m.ellipsoid("jacket", [0, 1.452, -0.088], [0.105, 0.062, 0.062], 10, 6, [["upperChest", 0.8], ["neck", 0.2]], { shape: ([x, y, z]) => [x, y * (1 - 0.35 * Math.abs(x)), z] });
}

/** Trainable shared parts: joints of the machine showing between the shells. */
function joints(m) {
  for (const [s, side] of SIDES) {
    m.ellipsoid("joint", [s * 0.45, 1.4, 0], [0.056, 0.056, 0.056], 9, 6, [[`${side}UpperArm`, 0.5], [`${side}LowerArm`, 0.5]]);
    m.loft("guard", "x", [[0.115, 0.088], [0.2, 0.1], [0.232, 0.084], [0.24, 0.06]].map(([x, r]) => ({ c: [s * x, 1.405, 0], r1: r, r2: r, skin: x < 0.15 ? [["upperChest", 0.6], [`${side}UpperArm`, 0.4]] : [["upperChest", 0.2], [`${side}UpperArm`, 0.8]] })), 10);
  }
}

const COMMON = { lens: "#10161d", sole: "#15171b", joint: "#22262d", lips: "#8a4f43" };
export const AVATARS = {
  courier: {
    name: "Courier", description: "Night courier: hooded jacket, goggles and a small pack.", head: "hair", hood: true,
    colors: { jacket: "#1f5560", hem: "#17323b", collar: "#122a31", accent: "#ff7b2e", pocket: "#25666f", cuff: "#17323b", pants: "#343a47", guard: "#5b6472", boot: "#2a2523", strap: "#171a20", bag: "#3d4552", mat: "#c9803f", glove: "#1c1f26", finger: "#c98f6c", skin: "#c98f6c", hair: "#1c1a20", hairTop: "#2c2833", glowA: "#0e5f68", glowB: "#7a2a08" },
    glow: { glowA: "#46f3ff", glowB: "#ff8a3c" },
  },
  nomad: {
    name: "Nomad", description: "Hood up, sand coat and amber goggles.", head: "hood",
    colors: { jacket: "#8a7350", hem: "#5d4c36", collar: "#2c241b", accent: "#b03a2e", pocket: "#77623f", cuff: "#5d4c36", pants: "#3c3a34", guard: "#6d675b", boot: "#3a2a1f", strap: "#241d17", bag: "#4f5a45", mat: "#7f8f8a", glove: "#2a221c", finger: "#2a221c", skin: "#8d5b3f", hair: "#1a1512", glowA: "#6b3a05", glowB: "#6b3a05" },
    glow: { glowA: "#ffb13d", glowB: "#ff5a36" },
  },
  surveyor: {
    name: "Surveyor", description: "Hard hat with a lamp and a high-visibility jacket.", head: "helmet", hood: true,
    colors: { jacket: "#e2782a", hem: "#c9c6ba", collar: "#7b3d12", accent: "#dfe3e0", pocket: "#c4621c", cuff: "#c9c6ba", pants: "#2c3a52", guard: "#77808c", boot: "#5c4326", strap: "#20242b", bag: "#2f3e57", mat: "#dfb64a", glove: "#3a3d42", finger: "#3a3d42", skin: "#e0b08d", hair: "#6a3d22", hat: "#f0c23a", glowA: "#1b6a45", glowB: "#8a8455" },
    glow: { glowA: "#5dffb0", glowB: "#fff3c4" },
  },
  unit: {
    name: "Unit 7", description: "A service machine with a glass face.", head: "machine", robot: true,
    colors: { jacket: "#d9dde2", hem: "#aeb5bf", collar: "#2b3038", accent: "#7a4bff", pocket: "#b9c0ca", cuff: "#aeb5bf", pants: "#3a404b", guard: "#8b94a1", boot: "#c2c8d0", strap: "#262b33", bag: "#9aa3b0", mat: "#262b33", glove: "#2b3038", finger: "#4a515d", glowA: "#4a1f8f", glowB: "#4a1f8f" },
    glow: { glowA: "#c08bff", glowB: "#ff5fd2" },
  },
};

export function buildAvatar(id) {
  const o = AVATARS[id], m = new Mesh();
  legs(m, o); arms(m, o); torso(m, o); backpack(m, o); neck(m, o);
  if (o.hood) hoodDown(m);
  if (o.robot) joints(m);
  heads[o.head](m);
  return { mesh: m, colors: { ...COMMON, ...o.colors }, glow: o.glow };
}

/** Seen from far away: the same shape with hardly any detail. */
function buildFar() {
  const m = new Mesh(), o = AVATARS.courier;
  m.loft("jacket", "y", [[0.9, 0.17, 0.12], [1.22, 0.175, 0.125], [1.4, 0.14, 0.1], [1.5, 0.07, 0.07]].map(([y, r1, r2]) => ({ c: [0, y, 0], r1, r2, skin: torsoSkin })), 6);
  m.box("bag", [-0.12, 1.08, -0.22], [0.12, 1.4, -0.1], PACK);
  m.ellipsoid("hair", HC, [0.095, 0.12, 0.11], 6, 4, HEAD);
  m.box("glowA", [-0.08, 1.635, 0.08], [0.08, 1.66, 0.125], HEAD);
  m.box("glowA", [-0.012, 1.17, -0.225], [0.012, 1.32, -0.215], PACK);
  for (const [s, side] of SIDES) {
    const L = (n) => `${side}${n}`, x = 0.095 * s;
    m.loft("pants", "y", [{ c: [x, 0.93, 0], r1: 0.09, r2: 0.095, skin: [["hips", 0.4], [L("UpperLeg"), 0.6]] }, { c: [x, 0.5, 0], r1: 0.066, r2: 0.07, skin: [[L("UpperLeg"), 0.5], [L("LowerLeg"), 0.5]] }, { c: [x, 0.06, -0.01], r1: 0.06, r2: 0.066, skin: [[L("LowerLeg"), 1]] }], 5);
    m.box("boot", [x - 0.055, 0, -0.08], [x + 0.055, 0.09, 0.18], [[L("Foot"), 1]]);
    m.loft("jacket", "x", [{ c: [s * 0.12, 1.4, 0], r1: 0.08, r2: 0.08, skin: [["upperChest", 0.6], [L("UpperArm"), 0.4]] }, { c: [s * 0.45, 1.4, 0], r1: 0.06, r2: 0.06, skin: [[L("UpperArm"), 0.5], [L("LowerArm"), 0.5]] }, { c: [s * 0.68, 1.4, 0], r1: 0.045, r2: 0.045, skin: [[L("LowerArm"), 1]] }, { c: [s * 0.86, 1.4, 0], r1: 0.03, r2: 0.045, skin: [[L("Hand"), 1]], slot: "glove" }], 5, { capStart: false });
  }
  return { mesh: m, colors: { ...COMMON, ...o.colors }, glow: o.glow };
}

const meta = (name) => ({
  name, version: "1", authors: ["stock-assets"], copyrightInformation: "MIT",
  licenseUrl: "https://vrm.dev/licenses/1.0/", otherLicenseUrl: "https://opensource.org/license/mit",
  avatarPermission: "everyone", allowExcessivelyViolentUsage: true, allowExcessivelySexualUsage: false,
  commercialUsage: "corporation", allowPoliticalOrReligiousUsage: true, allowAntisocialOrHateUsage: false,
  creditNotation: "unnecessary", allowRedistribution: true, modification: "allowModificationRedistribution",
});

/** Background of the preview cards. */
export const cardBg = (x, y) => { const d = Math.hypot(x - 0.5, y - 0.42) * 1.5, t = Math.max(0, 1 - d); return [24 + 34 * t, 28 + 42 * t, 38 + 56 * t]; };

export async function avatars() {
  const { posed } = await import("./anims.mjs");
  const lines = [];
  for (const id of Object.keys(AVATARS)) {
    const { mesh, colors, glow } = buildAvatar(id);
    const r = await writeGlb(mesh, { name: id, colors, glow, bones: BONES, vrm: meta(AVATARS[id].name) });
    save(`vrms/${id}.vrm`, r.glb);
    lines.push(`${id} ${r.triangles} triangles, ${(r.glb.length / 1024).toFixed(0)} KB`);
    const faces = posed(mesh.faces(), "idle", 0.3);
    const px = render(faces, { colors, glow, w: 320, h: 320, yaw: 0.55, pitch: 0.08, center: [0, 1.36, 0], height: 1.05, bg: cardBg });
    await write(`previews/avatars/${id}.jpg`, picture(px, 320, 320));
    if (id === "courier") {
      const S = 128, p = render(faces, { colors, glow, w: S, h: S, yaw: 0.35, pitch: 0.05, center: [0.01, 1.62, 0], height: 0.48, bg: cardBg });
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) p[(y * S + x) * 4 + 3] = Math.max(0, Math.min(255, (62 - Math.hypot(x - 63.5, y - 63.5)) * 255));
      await write("images/avatar-pic.png", picture(p, S, S));
    }
  }
  const far = buildFar(), r = await writeGlb(far.mesh, { name: "far", colors: far.colors, glow: far.glow, bones: BONES, vrm: meta("Far away") });
  save("vrms/far.vrm", r.glb);
  lines.push(`far ${r.triangles} triangles`);
  return lines.join("; ");
}
