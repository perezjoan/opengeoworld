// The movement clips of the engine, keyframed in code (original work, no motion capture): idle, walk,
// run, sprint, jumps, landings, rolls, falling, hovering, sitting, slide. The emotes and the swimming
// clips are made at run time by packages/engine/src/internal/avatar/vrm/emotes.js.
//
// How the engine reads them (internal/avatar/vrm/builder/load-mixamo-animation.js): quaternions are put
// straight onto the VRM's normalized bones (no rotation = T-pose, Y up, facing +Z, left = +X) and the
// hips position is scaled by (hips height of the avatar / 96.7448).
//
// Angles: thigh / arm swing: negative = forward. Knee, elbow: positive = bent. Spine, head: positive
// = lean forward / look down. Yaw: positive = turn left.
import { Matrix4, Quaternion, Vector3 } from "three";
import { BONES } from "./avatars.mjs";
import { poseSkeleton, skinFaces } from "./lib/raster.mjs";
import { save } from "./lib/image.mjs";

const HIPS = 96.7448, FPS = 30, TAU = Math.PI * 2, deg = Math.PI / 180;
const HIPS_Y = BONES.hips.pos[1];
const MIXAMO = {
  hips: "Hips", spine: "Spine", chest: "Spine1", upperChest: "Spine2", neck: "Neck", head: "Head",
  leftShoulder: "LeftShoulder", leftUpperArm: "LeftArm", leftLowerArm: "LeftForeArm", leftHand: "LeftHand",
  rightShoulder: "RightShoulder", rightUpperArm: "RightArm", rightLowerArm: "RightForeArm", rightHand: "RightHand",
  leftUpperLeg: "LeftUpLeg", leftLowerLeg: "LeftLeg", leftFoot: "LeftFoot", leftToes: "LeftToeBase",
  rightUpperLeg: "RightUpLeg", rightLowerLeg: "RightLeg", rightFoot: "RightFoot", rightToes: "RightToeBase",
};

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const qa = (axis, a) => new Quaternion().setFromAxisAngle(axis, a * deg);
/** The rightmost rotation is applied first. */
const mul = (...qs) => qs.reduce((acc, q) => acc.multiply(q), new Quaternion());
const rot = (x = 0, y = 0, z = 0) => mul(qa(Y, y), qa(X, x), qa(Z, z));
const smooth = (t) => t * t * (3 - 2 * t);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const bump = (x, at, width) => { let d = Math.abs(((x - at) % 1 + 1.5) % 1 - 0.5) / width; return d < 1 ? smooth(1 - d) : 0; };

/** down: 0 = arm out as in the T-pose, 90 = hanging. swing: round X. twist: forearm turned inwards. */
function arm(side, { down = 80, swing = 0, out = 0, twist = 0, elbow = 12, wrist = 0, raise = 0 }) {
  const s = side === "left" ? 1 : -1;
  return {
    [`${side}Shoulder`]: qa(Z, raise * s),
    [`${side}UpperArm`]: mul(qa(X, swing), qa(Y, out * s), qa(Z, -(down + raise) * s), qa(X, twist)), // the same turn on both sides: X is the mirror axis
    [`${side}LowerArm`]: qa(Y, -elbow * s),
    [`${side}Hand`]: mul(qa(Y, -8 * s), qa(Z, -wrist * s)),
  };
}
function leg(side, { thigh = 0, knee = 0, foot = 0, splay = 0, toes = 0, turn = 0 }) {
  const s = side === "left" ? 1 : -1;
  return {
    [`${side}UpperLeg`]: mul(qa(Z, splay * s), qa(X, thigh), qa(Y, turn * s)),
    [`${side}LowerLeg`]: qa(X, knee),
    [`${side}Foot`]: qa(X, foot),
    [`${side}Toes`]: qa(X, toes),
  };
}

/** Puts an ankle at a point (metres) with the foot at a pitch (positive = toes down), knee forward. */
function legTo(side, bones, hips, ankle, pitch, toes = 0, splay = 4) {
  const s = side === "left" ? 1 : -1;
  const body = bones.hips ?? new Quaternion();
  const at = (n) => new Vector3(...BONES[n].pos);
  const hip = at(`${side}UpperLeg`).sub(at("hips")).applyQuaternion(body).add(hips);
  const a = at(`${side}LowerLeg`).distanceTo(at(`${side}UpperLeg`)), b = at(`${side}Foot`).distanceTo(at(`${side}LowerLeg`));
  const to = ankle.clone().sub(hip), full = a + b;
  const d = Math.min(to.length(), full * 0.9985);
  to.normalize();
  const pole = new Vector3(Math.sin(splay * deg) * s, 0, Math.cos(splay * deg)).applyQuaternion(qa(Y, 0));
  const side3 = pole.clone().cross(to).normalize(), fwd = to.clone().cross(side3).normalize();
  if (fwd.dot(pole) < 0) fwd.negate();
  const ca = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
  const kneeAt = to.clone().multiplyScalar(a * ca).addScaledVector(fwd, a * sa);
  const shin = to.clone().multiplyScalar(d).sub(kneeAt).normalize();
  const face = (dir) => {
    const y = dir.clone().negate(), z = side3.clone().cross(y).normalize();
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z), y, z));
  };
  const up = face(kneeAt.clone().normalize()), low = face(shin), foot = mul(qa(Y, splay * s), qa(X, pitch));
  return {
    [`${side}UpperLeg`]: body.clone().invert().multiply(up),
    [`${side}LowerLeg`]: up.clone().invert().multiply(low),
    [`${side}Foot`]: low.clone().invert().multiply(foot),
    [`${side}Toes`]: qa(X, toes),
  };
}

/** Samples pose(phase) -> { hips:[x, y, z] in metres (y from the floor), bones }. */
function clip(name, duration, pose) {
  const n = Math.max(2, Math.round(duration * FPS));
  const times = [], tracks = {}, prev = {};
  for (let i = 0; i <= n; i++) {
    times.push(+((i / n) * duration).toFixed(4));
    const p = pose(i / n);
    (tracks["Hips.position"] ||= []).push(...p.hips.map((v) => +((v / HIPS_Y) * HIPS).toFixed(2)));
    for (const [bone, mixamo] of Object.entries(MIXAMO)) {
      const q = (p.bones[bone] ?? new Quaternion()).clone().normalize();
      if (prev[bone] && prev[bone].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      prev[bone] = q;
      (tracks[`${mixamo}.quaternion`] ||= []).push(...q.toArray().map((x) => +x.toFixed(4)));
    }
  }
  return {
    name, duration, blendMode: 2500, uuid: `stock-${name}`,
    tracks: Object.entries(tracks).map(([k, values]) => ({ name: `mixamorig${k}`, times, values, type: k.endsWith("position") ? "vector" : "quaternion" })),
  };
}

// ------------------------------------------------------------------ steps on the ground

/**
 * One cycle (two steps). `speed` in m/s: while a foot is down it moves back at exactly that speed, so it
 * does not slide. `down` is the part of the cycle a foot stays on the ground.
 */
function gait({ time, speed, down, lift, crouch, bob, lean, arms, elbow, twist, sway, kick, heel, push }) {
  const reach = speed * time * down;
  const foot = (ph) => {
    ph -= Math.floor(ph);
    const front = reach * 0.46, back = front - reach;
    if (ph < down) {
      const k = ph / down;
      const roll = smooth(clamp((k - 0.55) / 0.45));
      const pitch = k < 0.22 ? -heel * (1 - smooth(k / 0.22)) : push * roll;
      // The ankle rises as the foot rolls over the toes.
      return { z: front - reach * k + 0.03 * roll, y: 0.09 + 0.125 * Math.sin(Math.max(0, pitch) * deg) + 0.03 * Math.sin(Math.max(0, -pitch) * deg), pitch, toes: -push * 0.72 * roll };
    }
    const k = (ph - down) / (1 - down), e = smooth(k);
    const y0 = 0.09 + 0.125 * Math.sin(push * deg), y1 = 0.09 + 0.03 * Math.sin(heel * deg);
    const over = Math.sin(Math.PI * Math.min(1, k * 1.05) ** 0.72);
    return {
      z: back + 0.03 + (front - back - 0.03) * (0.35 * k + 0.65 * e) - kick * Math.sin(Math.PI * k) ** 2 * (1 - k),
      y: y0 + (y1 - y0) * e + lift * over,
      pitch: push + (-heel - push) * smooth(clamp(k * 1.15)) + kick * 90 * Math.sin(Math.PI * k) * (1 - k),
      toes: -push * 0.72 * (1 - smooth(clamp(k * 3))),
    };
  };
  return (ph) => {
    const a = ph * TAU, s = Math.cos(a - 0.25), left = foot(ph), right = foot(ph + 0.5); // s = 1: left foot ahead
    const mid = down / 2; // left foot under the body
    const y = HIPS_Y - crouch - bob * Math.cos(2 * TAU * (ph - mid)) * (down > 0.5 ? -1 : 1);
    const x = sway * Math.cos(TAU * (ph - mid));
    const turn = -twist * s, tilt = -(sway * 90) * Math.cos(TAU * (ph - mid - 0.04));
    const hips = [x, y, 0];
    const bones = {
      hips: rot(lean * 0.4, turn, tilt),
      spine: rot(lean * 0.35, -turn * 0.7, -tilt * 0.6),
      chest: rot(lean * 0.25, -turn * 0.7, -tilt * 0.4),
      upperChest: rot(0, -turn * 0.55, 0),
      neck: rot(-lean * 0.35, turn * 0.4, 0),
      head: rot(-lean * 0.45 + 1.5 * Math.cos(2 * a), turn * 0.45, 0),
    };
    const v = new Vector3(...hips);
    const arm1 = (side, k) => arm(side, { down: 80 - elbow * 0.07, swing: -arms * 0.16 + arms * k, twist: 8 + elbow * 0.2, elbow: elbow - (elbow > 40 ? 20 : 11) * k, wrist: 4, raise: elbow > 40 ? 3 : 0 });
    const w = down > 0.5 ? 0.075 : 0.05; // running feet land closer to the middle
    return {
      hips,
      bones: {
        ...bones,
        ...legTo("left", bones, v, new Vector3(w, left.y, left.z - 0.015), left.pitch, left.toes),
        ...legTo("right", bones, v, new Vector3(-w, right.y, right.z - 0.015), right.pitch, right.toes),
        ...arm1("left", s), ...arm1("right", -s),
      },
    };
  };
}

function idle(ph) {
  const a = ph * TAU, br = Math.sin(a * 2 - 0.4), s = Math.sin(a); // two breaths while the weight shifts once
  const hips = [0.014 + 0.008 * s, HIPS_Y - 0.013 - 0.002 * br, -0.004];
  const bones = {
    hips: rot(0, -4, 1.6 + 0.8 * s),
    spine: rot(1.5 + 0.5 * br, 2, -1.4 - 0.5 * s),
    chest: rot(-1.2 * br, 1, -0.6),
    upperChest: rot(-0.8 * br, 1, 0),
    neck: rot(2, 0, 0.4),
    head: rot(-2 + 0.8 * Math.sin(a * 2 + 0.8), 3 + 6 * Math.sin(a + 0.7) ** 3, 0.5),
  };
  const v = new Vector3(...hips);
  return {
    hips,
    bones: {
      ...bones,
      ...legTo("left", bones, v, new Vector3(0.105, 0.09, -0.035), 0, 0, 9),
      ...legTo("right", bones, v, new Vector3(-0.125, 0.09, 0.055), 0, 0, 16),
      ...arm("left", { down: 80 - 0.8 * br, swing: 1 - 1.5 * br, elbow: 15 + 1.5 * br, twist: 22, wrist: 4, raise: 0.8 * br }),
      ...arm("right", { down: 79 - 0.8 * br, swing: -4 - 1.5 * br, elbow: 20 + 2 * br, twist: 26, wrist: 5, raise: 0.8 * br }),
    },
  };
}

// ------------------------------------------------------------------ poses by hand

const STAND = {
  x: 0, y: HIPS_Y - 0.01, z: 0, pitch: 0, yaw: 0, roll: 0, spine: 1, spineYaw: 0, spineRoll: 0, chest: 0, head: 0, headYaw: 0,
  lThigh: -3, lKnee: 6, lFoot: -3, lSplay: 2, lToes: 0, rThigh: -1, rKnee: 5, rFoot: -4, rSplay: 3, rToes: 0,
  lDown: 79, lSwing: -2, lOut: 0, lTwist: 20, lElbow: 16, lWrist: 3, rDown: 79, rSwing: -2, rOut: 0, rTwist: 20, rElbow: 16, rWrist: 3,
};
/** Names without l / r set both sides. */
function P(over = {}) {
  const p = { ...STAND };
  for (const [k, v] of Object.entries(over)) {
    if (k in p) p[k] = v;
    else for (const s of ["l", "r"]) { const n = s + k[0].toUpperCase() + k.slice(1); if (!(n in p)) throw new Error(k); if (!(n in over)) p[n] = v; }
  }
  return p;
}
const flip = (p) => {
  const q = { ...p };
  for (const k of Object.keys(p)) if (/^l[A-Z]/.test(k)) { q[k] = p[`r${k.slice(1)}`]; q[`r${k.slice(1)}`] = p[k]; }
  for (const k of ["x", "yaw", "roll", "spineYaw", "spineRoll", "headYaw"]) q[k] = -p[k];
  return q;
};
function build(p) {
  const L = (s) => ({ thigh: p[`${s}Thigh`], knee: p[`${s}Knee`], foot: p[`${s}Foot`], splay: p[`${s}Splay`], toes: p[`${s}Toes`] });
  const A = (s) => ({ down: p[`${s}Down`], swing: p[`${s}Swing`], out: p[`${s}Out`], twist: p[`${s}Twist`], elbow: p[`${s}Elbow`], wrist: p[`${s}Wrist`] });
  return {
    hips: [p.x, p.y, p.z],
    bones: {
      hips: rot(p.pitch, p.yaw, p.roll), spine: rot(p.spine, p.spineYaw, p.spineRoll), chest: rot(p.chest, p.spineYaw * 0.6, p.spineRoll * 0.5),
      upperChest: rot(p.chest * 0.6, 0, 0), neck: rot(p.head * 0.35, p.headYaw * 0.4, 0), head: rot(p.head * 0.65, p.headYaw * 0.6, 0),
      ...leg("left", L("l")), ...leg("right", L("r")), ...arm("left", A("l")), ...arm("right", A("r")),
    },
  };
}
/** Smooth curve through [[time 0..1, pose], ...]; `loop` when the last pose is the first one. */
function through(keys, loop = false) {
  const n = keys.length;
  const slope = (i, k) => {
    let a = i - 1, b = i + 1, ta = 0, tb = 0;
    if (a < 0) { if (!loop) return 0; a = n - 2; ta = -1; }
    if (b >= n) { if (!loop) return 0; b = 1; tb = 1; }
    const d0 = keys[i][1][k] - keys[a][1][k], d1 = keys[b][1][k] - keys[i][1][k];
    if (d0 * d1 <= 0) return 0; // no overshoot
    return (d0 + d1) / (keys[b][0] + tb - keys[a][0] - ta);
  };
  return (ph) => {
    let i = 0;
    while (i < n - 2 && ph > keys[i + 1][0]) i++;
    const [t0, p0] = keys[i], [t1, p1] = keys[i + 1], h = t1 - t0, t = clamp((ph - t0) / h);
    const p = {};
    for (const k in p0) {
      const t2 = t * t, t3 = t2 * t;
      p[k] = p0[k] * (2 * t3 - 3 * t2 + 1) + slope(i, k) * h * (t3 - 2 * t2 + t) + p1[k] * (3 * t2 - 2 * t3) + slope(i + 1, k) * h * (t3 - t2);
    }
    return build(p);
  };
}

const FALL = P({ y: HIPS_Y, pitch: 4, spine: 3, chest: -4, head: 12, lThigh: -34, lKnee: 52, rThigh: -8, rKnee: 34, foot: 24, splay: 6, lDown: 38, rDown: 44, swing: -14, out: 8, elbow: 34, twist: 10, wrist: -10 });

const falling = through([
  [0, FALL],
  [0.25, { ...FALL, lThigh: -27, lKnee: 46, rThigh: -14, rKnee: 40, lDown: 32, rDown: 50, lSwing: -20, roll: 2 }],
  [0.5, { ...FALL, lThigh: -22, lKnee: 42, rThigh: -19, rKnee: 45, lDown: 42, rDown: 38, rSwing: -20 }],
  [0.75, { ...FALL, lThigh: -29, lKnee: 48, rThigh: -12, rKnee: 38, lDown: 48, rDown: 34, roll: -2 }],
  [1, FALL],
], true);

/** Straight up: push off, arms thrown up, knees drawn in a little. */
const jumpIdle = through([
  [0, P({ y: HIPS_Y - 0.1, spine: 14, chest: 6, head: -12, thigh: -38, knee: 62, foot: -24, down: 74, swing: 34, elbow: 18, twist: 0 })],
  [0.2, P({ y: HIPS_Y, pitch: -2, spine: -4, head: -10, lThigh: 2, lKnee: 4, rThigh: 6, rKnee: 8, foot: 48, toes: -10, down: 52, swing: -86, elbow: 40, twist: 0 })],
  [0.55, P({ y: HIPS_Y, spine: 4, head: 0, lThigh: -48, lKnee: 72, rThigh: -26, rKnee: 58, foot: 30, down: 40, swing: -48, elbow: 44, twist: 4 })],
  [1, FALL],
]);

/** Off one foot, `r` = 0 a hop from a walk, 1 a long leap from a sprint. */
const leap = (r) => {
  const mix = (a, b) => a + (b - a) * r;
  return through([
    [0, P({ y: HIPS_Y - 0.03, pitch: mix(6, 14), spine: 5, head: -8, lThigh: mix(-46, -70), lKnee: mix(66, 92), rThigh: mix(12, 24), rKnee: 10, rFoot: 34, rToes: -22, lFoot: 4, lDown: 76, lSwing: mix(24, 48), rDown: 74, rSwing: mix(-34, -64), elbow: mix(40, 78), twist: 14 })],
    [0.3, P({ y: HIPS_Y, pitch: mix(4, 9), spine: 3, head: -6, lThigh: mix(-52, -82), lKnee: mix(52, 58), rThigh: mix(18, 40), rKnee: mix(24, 34), rFoot: 40, lFoot: 6, lDown: mix(66, 58), lSwing: mix(26, 40), rDown: mix(62, 56), rSwing: mix(-46, -80), elbow: mix(40, 62), twist: 12, yaw: mix(-4, -10), spineYaw: mix(4, 10) })],
    [0.68, P({ y: HIPS_Y, pitch: mix(4, 8), spine: 4, head: 0, lThigh: mix(-42, -62), lKnee: mix(44, 40), rThigh: mix(6, 18), rKnee: mix(40, 54), rFoot: 34, lFoot: 8, lDown: 50, lSwing: 6, rDown: 48, rSwing: mix(-32, -50), elbow: 46, twist: 8 })],
    [1, FALL],
  ]);
};

const TUCK = { spine: 34, chest: 20, head: 34, lThigh: -112, rThigh: -106, knee: 128, foot: 18, splay: 5, down: 62, swing: -48, elbow: 70, twist: 34 };
/** The second jump: a tucked somersault. The body turns round its middle, a little above the hips. */
const somersault = (() => {
  const run = through([
    [0, P({ y: HIPS_Y, spine: 6, lThigh: -40, rThigh: -22, knee: 56, foot: 24, down: 44, swing: -70, elbow: 40, twist: 6 })],
    [0.28, P({ y: HIPS_Y, ...TUCK })],
    [0.66, P({ y: HIPS_Y, ...TUCK })],
    [1, FALL],
  ]);
  return (ph) => spin(run(ph), 360 * smooth(clamp((ph - 0.04) / 0.86)), 0.12);
})();
/** Turns a pose forwards round a point `above` the hips. */
function spin(p, angle, above) {
  const c = Math.cos(angle * deg), s = Math.sin(angle * deg);
  p.hips = [p.hips[0], p.hips[1] + above - above * c, p.hips[2] - above * s];
  p.bones.hips = qa(X, angle).multiply(p.bones.hips);
  return p;
}

/** Feet flat, knees giving way by `d` (metres), then up again. `ahead`: one foot further forward. */
function landing(d, ahead = 0, lean = 1) {
  return (ph) => {
    const k = ph < 0.3 ? 0.45 + 0.55 * smooth(ph / 0.3) : 1 - smooth((ph - 0.3) / 0.7);
    const st = 1 - smooth(clamp((ph - 0.55) / 0.45)); // the feet come together at the end
    const hips = [0.01, HIPS_Y - 0.012 - d * k, -0.12 * d * k];
    const bones = {
      hips: rot(46 * d * k * lean + 2 * k, -4 * st * ahead * 4, 0), spine: rot(1 + 52 * d * k * lean), chest: rot(24 * d * k * lean),
      upperChest: rot(0), neck: rot(-22 * d * k), head: rot(-44 * d * k),
    };
    const v = new Vector3(...hips);
    return {
      hips,
      bones: {
        ...bones,
        ...legTo("left", bones, v, new Vector3(0.105, 0.09, -0.03 + ahead * st), 0, 0, 10),
        ...legTo("right", bones, v, new Vector3(-0.12, 0.09 + 0.05 * st * (ahead ? 1 : 0), 0.04 - ahead * st), 24 * st * (ahead ? 1 : 0), -20 * st * (ahead ? 1 : 0), 14),
        ...arm("left", { down: 79 - 34 * k, swing: -2 + 22 * k, out: 6 * k, elbow: 16 + 26 * k, twist: 20 - 8 * k, wrist: 3 }),
        ...arm("right", { down: 79 - 30 * k, swing: -2 - 20 * k, out: 6 * k, elbow: 16 + 34 * k, twist: 20 - 8 * k, wrist: 3 }),
      },
    };
  };
}

/** Shoulder roll: down, over the back, up on the feet. */
const roll = (() => {
  const run = through([
    [0, P({ y: 0.72, spine: 24, chest: 10, head: 14, lThigh: -64, lKnee: 92, rThigh: -50, rKnee: 84, foot: -18, down: 58, swing: -62, elbow: 24, twist: 10 })],
    [0.2, P({ y: 0.54, ...TUCK, down: 58, swing: -76, elbow: 44 })],
    [0.45, P({ y: 0.37, ...TUCK })],
    [0.66, P({ y: 0.35, ...TUCK, foot: -10 })],
    [0.82, P({ y: 0.5, spine: 26, chest: 8, head: -10, lThigh: -84, lKnee: 112, rThigh: -62, rKnee: 104, foot: -26, down: 62, swing: -34, elbow: 40 })],
    [1, P()],
  ]);
  return (ph) => spin(run(ph), 360 * smooth(clamp((ph - 0.02) / 0.8)), 0.06);
})();

const hover = (ph) => {
  const s = Math.sin(ph * TAU), c = Math.cos(ph * TAU);
  return build(P({ y: HIPS_Y + 0.015 * s, pitch: 6, spine: -2, chest: -4, head: -4, lThigh: -16 + 3 * s, lKnee: 34 + 4 * c, rThigh: 2 - 3 * s, rKnee: 22 - 4 * c, foot: 34, lDown: 54 + 4 * s, rDown: 54 + 4 * c, swing: 6, elbow: 24, twist: 6, wrist: -8 }));
};

const sitting = (ph) => {
  const br = Math.sin(ph * TAU * 2), s = Math.sin(ph * TAU);
  return build(P({ y: 0.535, z: 0.04, pitch: -5, spine: 4 + 0.7 * br, chest: 3 - br, head: 2, headYaw: 7 * s, lThigh: -84, lKnee: 88, lFoot: 1, rThigh: -87, rKnee: 82, rFoot: 10, lSplay: 7, rSplay: 9, lDown: 76, rDown: 75, swing: -30, twist: 18, elbow: 46, wrist: 6 }));
};

/** On one hip, one leg out in front, the other folded under, a hand trailing on the ground. */
const slide = (ph) => {
  const w = Math.sin(ph * TAU * 2);
  return build(P({ y: 0.335, z: -0.05, pitch: -34, roll: 5, yaw: -10, spine: 12 + w, chest: 10, head: 24, headYaw: 8, lThigh: -66 + w, lKnee: 14 + 2 * w, lFoot: -12, rThigh: -62, rKnee: 118, rFoot: 30, rSplay: 16, lSplay: 2, lDown: 40 + 2 * w, lSwing: -52, lElbow: 34, rDown: 58, rSwing: 34 + w, rElbow: 12, rTwist: 0, rWrist: -24 }));
};

// ------------------------------------------------------------------ all of them

// Speeds match a 1.75 m body in a world where avatars are 2.7 units tall and run at 9 units a second.
const WALK = { time: 1.0, speed: 1.5, down: 0.6, lift: 0.05, crouch: 0.022, bob: 0.014, lean: 3, arms: 20, elbow: 18, twist: 6, sway: 0.016, kick: 0.05, heel: 20, push: 30 };
const RUN = { time: 0.66, speed: 5.2, down: 0.27, lift: 0.2, crouch: 0.065, bob: 0.03, lean: 13, arms: 40, elbow: 82, twist: 9, sway: 0.008, kick: 0.24, heel: 8, push: 48 };
const SPRINT = { time: 0.52, speed: 8.2, down: 0.235, lift: 0.27, crouch: 0.075, bob: 0.032, lean: 20, arms: 54, elbow: 90, twist: 11, sway: 0.005, kick: 0.28, heel: 2, push: 54 };

const cache = {};
export const CLIPS = {
  idle: [6, idle], walk: [WALK.time, gait(WALK)], run: [RUN.time, gait(RUN)], sprint: [SPRINT.time, gait(SPRINT)],
  jump: [0.6, jumpIdle, 1], fly: [3, hover], sitting: [6, sitting], falling: [1.6, falling], slide: [1.2, slide],
  jump_idle: [0.6, jumpIdle, 1], jump_walking: [0.6, leap(0), 1], jump_running: [0.65, leap(0.6), 1], jump_sprinting: [0.7, leap(1), 1], jump_double: [0.62, somersault, 1],
  drop_idle: [0.42, landing(0.2), 1], drop_walking: [0.36, landing(0.14, 0.16), 1], drop_running: [0.32, landing(0.16, 0.24, 1.2), 1], drop_sprinting: [0.3, landing(0.18, 0.3, 1.3), 1],
  drop_walking_roll: [0.8, roll, 1], drop_running_roll: [0.72, roll, 1], drop_sprinting_roll: [0.64, roll, 1],
};
export const make = (name) => (cache[name] ??= clip(name, CLIPS[name][0], CLIPS[name][1]));

/** Local rotations and hips position (metres) of a clip at a phase from 0 to 1. */
export function sample(json, phase) {
  const back = Object.fromEntries(Object.entries(MIXAMO).map(([k, v]) => [v, k]));
  const t = phase * json.duration, local = {};
  let hips = null;
  for (const tr of json.tracks) {
    const [bone, prop] = tr.name.replace("mixamorig", "").split(".");
    let i = 0;
    while (i < tr.times.length - 2 && t > tr.times[i + 1]) i++;
    const k = clamp((t - tr.times[i]) / (tr.times[i + 1] - tr.times[i] || 1));
    if (prop === "position") hips = [0, 1, 2].map((n) => ((tr.values[i * 3 + n] * (1 - k) + tr.values[i * 3 + 3 + n] * k) / HIPS) * HIPS_Y);
    else if (back[bone]) local[back[bone]] = new Quaternion().fromArray(tr.values, i * 4).slerp(new Quaternion().fromArray(tr.values, i * 4 + 4), k).normalize();
  }
  return { local, hips };
}
export function posed(faces, clipOrName, phase) {
  const { local, hips } = sample(typeof clipOrName === "string" ? make(clipOrName) : clipOrName, phase);
  return skinFaces(faces, BONES, poseSkeleton(BONES, local, hips));
}

export async function anims() {
  const pack = {};
  const plain = ["idle", "walk", "run", "jump", "fly", "sitting"]; // the six the engine always needs
  for (const name of Object.keys(CLIPS)) {
    const json = make(name);
    pack[plain.includes(name) ? name : name.toUpperCase()] = plain.includes(name) ? json
      : { name: name.toUpperCase(), clip: json, emote: { name: name.toUpperCase(), loop: CLIPS[name][2] ? "once" : "repeat", timeScale: 1 } };
  }
  const text = JSON.stringify(pack);
  save("jsons/anims.json", text);
  return `${Object.keys(pack).length} clips, ${(text.length / 1024).toFixed(0)} KB`;
}
