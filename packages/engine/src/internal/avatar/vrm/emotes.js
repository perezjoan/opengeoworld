import { Euler, Quaternion, Vector3 } from "three";

/**
 * Emotes built in code: sitting cross-legged on the floor, two dances, a yoga
 * pose, a wave, clapping, pointing, cheering, a shrug, a bow and an energy blast. Every client builds the same clips, so other
 * players see them too (only the clip name travels over the network).
 *
 * Clips use Mixamo bone names like the packed animations. They are applied
 * straight onto the VRM normalized bones (see load-mixamo-animation), whose
 * rest pose is a T-pose with every bone aligned to the axes: the body faces
 * +Z, its left side is +X, up is +Y. So a pose can be written as the world
 * direction each bone points in, and turned into local rotations here.
 *
 * Only Hips, Spine, Neck, Head, arms and legs are posed; chest, upper chest
 * and shoulders stay at rest, so avatars without those optional bones get the
 * same pose.
 */

/** Hips height of the packed clips when standing (Mixamo units). */
const STAND = 97.3;

// Bone tree: [name, parent, rest direction (towards the child, in the T-pose)].
const BONES = [
  ["Hips", null, [0, 1, 0]],
  ["Spine", "Hips", [0, 1, 0]],
  ["Spine1", "Spine", [0, 1, 0]],
  ["Spine2", "Spine1", [0, 1, 0]],
  ["Neck", "Spine2", [0, 1, 0]],
  ["Head", "Neck", [0, 1, 0]],
  ["LeftShoulder", "Spine2", [1, 0, 0]],
  ["LeftArm", "LeftShoulder", [1, 0, 0]],
  ["LeftForeArm", "LeftArm", [1, 0, 0]],
  ["LeftHand", "LeftForeArm", [1, 0, 0]],
  ["RightShoulder", "Spine2", [-1, 0, 0]],
  ["RightArm", "RightShoulder", [-1, 0, 0]],
  ["RightForeArm", "RightArm", [-1, 0, 0]],
  ["RightHand", "RightForeArm", [-1, 0, 0]],
  ["LeftUpLeg", "Hips", [0, -1, 0]],
  ["LeftLeg", "LeftUpLeg", [0, -1, 0]],
  ["LeftFoot", "LeftLeg", [0, 0, 1]],
  ["RightUpLeg", "Hips", [0, -1, 0]],
  ["RightLeg", "RightUpLeg", [0, -1, 0]],
  ["RightFoot", "RightLeg", [0, 0, 1]],
];

const DEG = Math.PI / 180;
const _a = new Vector3();
const _b = new Vector3();

/** Mirror a direction left <-> right. */
const m = ([x, y, z]) => [-x, y, z];

/**
 * A pose: { hips: [x, y, z] position (Mixamo units), turn: [x, y, z] hips
 * rotation in degrees, dirs: { Bone: [x, y, z] world direction } }. Bones
 * without a direction keep their parent's orientation (local rest).
 * Returns the local quaternion of every bone.
 */
function solve(pose) {
  const world = {};
  const local = {};
  for (const [name, parent, rest] of BONES) {
    const parentWorld = parent ? world[parent] : new Quaternion();
    let w;
    if (name === "Hips") {
      const t = pose.turn || [0, 0, 0];
      w = new Quaternion().setFromEuler(new Euler(t[0] * DEG, t[1] * DEG, t[2] * DEG, "YXZ"));
    } else if (pose.dirs[name]) {
      // Shortest turn from where the parent carries the bone to the wanted direction.
      _a.fromArray(rest).applyQuaternion(parentWorld).normalize();
      _b.fromArray(pose.dirs[name]).normalize();
      w = new Quaternion().setFromUnitVectors(_a, _b).multiply(parentWorld);
    } else {
      w = parentWorld.clone();
    }
    world[name] = w;
    local[name] = parentWorld.clone().invert().multiply(w);
  }
  return local;
}

/** Arms hanging, legs straight: the base every pose starts from. */
const BASE = {
  hips: [0, STAND, 0],
  dirs: {
    LeftArm: [0.18, -1, 0.02],
    LeftForeArm: [0.1, -1, 0.18],
    RightArm: m([0.18, -1, 0.02]),
    RightForeArm: m([0.1, -1, 0.18]),
    LeftUpLeg: [0.03, -1, 0],
    LeftLeg: [0.03, -1, -0.02],
    LeftFoot: [0.05, -0.35, 1],
    RightUpLeg: m([0.03, -1, 0]),
    RightLeg: m([0.03, -1, -0.02]),
    RightFoot: m([0.05, -0.35, 1]),
  },
};

/** BASE with some bones (and hips/turn) replaced. */
function pose(over = {}) {
  return {
    hips: over.hips || BASE.hips,
    turn: over.turn || [0, 0, 0],
    dirs: { ...BASE.dirs, ...(over.dirs || {}) },
  };
}

/**
 * Build a clip from keyframes [[time, pose], ...]. Rotations are slerped
 * between keys by three.js, so a few keys are enough.
 */
function clip(name, duration, keys) {
  const times = keys.map((k) => k[0]);
  const solved = keys.map((k) => solve(k[1]));
  const tracks = [];
  for (const [bone] of BONES) {
    const values = [];
    let prev = null;
    for (const q of solved) {
      const v = q[bone].clone();
      // Keep neighbouring keys in the same hemisphere so nothing spins the long way.
      if (prev && prev.dot(v) < 0) v.set(-v.x, -v.y, -v.z, -v.w);
      values.push(v.x, v.y, v.z, v.w);
      prev = v;
    }
    tracks.push({ name: `mixamorig${bone}.quaternion`, type: "quaternion", times, values });
  }
  tracks.push({
    name: "mixamorigHips.position",
    type: "vector",
    times,
    values: keys.flatMap((k) => k[1].hips),
  });
  return { name, duration, tracks, blendMode: 2500, uuid: `emote-${name}` };
}

function entry(name, json, loop) {
  return { name, clip: json, emote: { name, loop, timeScale: 1 } };
}

// ------------------------------------------------------------------ the emotes

/** Cross-legged, hands joined in the lap, slow breathing (4 s loop). */
function sittingFloor() {
  const sit = (breath) =>
    pose({
      hips: [0, STAND * 0.17, -3],
      dirs: {
        Spine: [0, 1, 0.06 - breath * 0.04],
        Head: [0, 1, 0.12],
        // Thighs forward and wide, knees just above the floor; shins crossed
        // in front, the right one over the left.
        LeftUpLeg: [0.6, -0.06, 0.8],
        LeftLeg: [-0.95, 0, -0.3],
        LeftFoot: [-0.4, -0.1, 0.9],
        RightUpLeg: m([0.6, -0.06, 0.8]),
        RightLeg: [0.95, 0.06, -0.25],
        RightFoot: m([-0.4, -0.1, 0.9]),
        // Elbows out, hands joined in the lap.
        LeftArm: [0.18, -0.92, 0.3 + breath * 0.02],
        LeftForeArm: [-0.95, -0.25, 0.22],
        LeftHand: [-0.9, -0.2, 0.4],
        RightArm: m([0.18, -0.92, 0.3 + breath * 0.02]),
        RightForeArm: m([-0.95, -0.25, 0.22]),
        RightHand: m([-0.9, -0.2, 0.4]),
      },
    });
  return entry("SITTINGFLOOR", clip("SITTINGFLOOR", 4, [[0, sit(0)], [2, sit(1)], [4, sit(0)]]), "repeat");
}

/** Bouncing side steps, fists pumping in turn (1 s loop: two beats). */
function dance1() {
  const beat = (side, down) => {
    const s = side; // +1: weight on the left, -1: on the right
    const bend = down ? 1 : 0;
    return pose({
      hips: [4 * s, STAND - 6 * bend, 0],
      turn: [0, 8 * s, -4 * s],
      dirs: {
        Spine: [-0.06 * s, 1, 0.04],
        Head: [0.05 * s, 1, down ? 0.18 : -0.02],
        LeftUpLeg: [0.12, -1, 0.28 * bend],
        LeftLeg: [0.08, -1, -0.2 * bend],
        RightUpLeg: [-0.12, -1, 0.28 * bend],
        RightLeg: [-0.08, -1, -0.2 * bend],
        LeftArm: [0.35, -0.9, 0.25],
        LeftForeArm: s > 0 ? [0.1, 0.75, 0.65] : [0.1, -0.2, 1],
        RightArm: m([0.35, -0.9, 0.25]),
        RightForeArm: s > 0 ? m([0.1, -0.2, 1]) : m([0.1, 0.75, 0.65]),
      },
    });
  };
  return entry(
    "DANCE1",
    clip("DANCE1", 1, [
      [0, beat(1, true)],
      [0.25, beat(1, false)],
      [0.5, beat(-1, true)],
      [0.75, beat(-1, false)],
      [1, beat(1, true)],
    ]),
    "repeat",
  );
}

/** Arms up in the air swaying side to side, hips rolling (2 s loop). */
function dance2() {
  const sway = (s) =>
    pose({
      hips: [6 * s, STAND - 3, 0],
      turn: [0, -12 * s, 6 * s],
      dirs: {
        Spine: [-0.18 * s, 1, 0],
        Head: [-0.12 * s, 1, 0.05],
        LeftArm: s > 0 ? [0.85, 0.55, 0.1] : [0.15, 1, 0.1],
        LeftForeArm: s > 0 ? [0.95, 0.35, 0.1] : [-0.4, 0.92, 0.1],
        RightArm: s > 0 ? [-0.15, 1, 0.1] : [-0.85, 0.55, 0.1],
        RightForeArm: s > 0 ? [0.4, 0.92, 0.1] : [-0.95, 0.35, 0.1],
        LeftUpLeg: s > 0 ? [0.1, -1, 0] : [0.05, -1, 0.3],
        LeftLeg: s > 0 ? [0.1, -1, 0] : [0.05, -1, -0.25],
        RightUpLeg: s > 0 ? [-0.05, -1, 0.3] : [-0.1, -1, 0],
        RightLeg: s > 0 ? [-0.05, -1, -0.25] : [-0.1, -1, 0],
      },
    });
  const mid = pose({
    hips: [0, STAND - 6, 0],
    dirs: {
      Spine: [0, 1, 0.05],
      LeftArm: [0.5, 0.85, 0.15],
      LeftForeArm: [0.25, 1, 0.15],
      RightArm: m([0.5, 0.85, 0.15]),
      RightForeArm: m([0.25, 1, 0.15]),
      LeftUpLeg: [0.08, -1, 0.25],
      LeftLeg: [0.08, -1, -0.2],
      RightUpLeg: m([0.08, -1, 0.25]),
      RightLeg: m([0.08, -1, -0.2]),
    },
  });
  return entry(
    "DANCE2",
    clip("DANCE2", 2, [[0, sway(1)], [0.5, mid], [1, sway(-1)], [1.5, mid], [2, sway(1)]]),
    "repeat",
  );
}

/** Yoga flow; starts in the tree pose: standing on the right leg, left foot against the right thigh, palms joined above the head. */
function yoga() {
  const tree = (breath) =>
    pose({
      hips: [-2, STAND - 1, 0],
      turn: [0, 0, breath * 1.5],
      dirs: {
        Spine: [breath * 0.02, 1, 0],
        Head: [0, 1, 0.04],
        RightUpLeg: [-0.02, -1, 0],
        RightLeg: [-0.02, -1, 0],
        // Knee out to the side and forward, the foot against the inside of the right thigh.
        LeftUpLeg: [0.45, -0.5, 0.55],
        LeftLeg: [-0.85, -0.27, -0.45],
        LeftFoot: [-0.4, -0.85, 0.2],
        // Arms leaning in from the shoulders: palms joined above the head.
        LeftArm: [-0.06, 1, 0.05],
        LeftForeArm: [-0.42, 0.9, 0.05],
        LeftHand: [-0.45, 0.9, 0],
        RightArm: m([-0.06, 1, 0.05]),
        RightForeArm: m([-0.42, 0.9, 0.05]),
        RightHand: m([-0.45, 0.9, 0]),
      },
    });
  // Feet together, palms joined above the head: the link between the poses.
  const mountain = pose({
    hips: [0, STAND, 0],
    dirs: {
      Head: [0, 1, 0.04],
      LeftArm: [-0.06, 1, 0.05],
      LeftForeArm: [-0.42, 0.9, 0.05],
      LeftHand: [-0.45, 0.9, 0],
      RightArm: m([-0.06, 1, 0.05]),
      RightForeArm: m([-0.42, 0.9, 0.05]),
      RightHand: m([-0.45, 0.9, 0]),
    },
  });
  // Warrior II to the left: wide stance, left knee bent over the ankle, arms straight out.
  const warrior = pose({
    hips: [2, STAND - 20, 0],
    dirs: {
      Head: [0, 1, 0],
      LeftUpLeg: [0.75, -0.66, 0],
      LeftLeg: [0.04, -1, 0],
      LeftFoot: [1, -0.35, 0.1],
      RightUpLeg: [-0.55, -0.84, 0],
      RightLeg: [-0.55, -0.84, 0],
      RightFoot: [-0.1, -0.35, 1],
      LeftArm: [1, 0.02, 0],
      LeftForeArm: [1, 0.02, 0],
      LeftHand: [1, 0, 0],
      RightArm: m([1, 0.02, 0]),
      RightForeArm: m([1, 0.02, 0]),
      RightHand: m([1, 0, 0]),
    },
  });
  // Chair: knees bent, hips back, chest leaning forward, arms up along the ears.
  const chair = pose({
    hips: [0, STAND - 23, -18],
    dirs: {
      Spine: [0, 1, 0.35],
      Spine1: [0, 1, 0.3],
      Head: [0, 1, 0.25],
      LeftUpLeg: [0.05, -0.6, 0.8],
      LeftLeg: [0.03, -1, -0.25],
      LeftFoot: [0.05, -0.35, 1],
      RightUpLeg: m([0.05, -0.6, 0.8]),
      RightLeg: m([0.03, -1, -0.25]),
      RightFoot: m([0.05, -0.35, 1]),
      LeftArm: [0.12, 0.85, 0.5],
      LeftForeArm: [0.08, 0.85, 0.5],
      LeftHand: [0.05, 0.85, 0.5],
      RightArm: m([0.12, 0.85, 0.5]),
      RightForeArm: m([0.08, 0.85, 0.5]),
      RightHand: m([0.05, 0.85, 0.5]),
    },
  });
  // A flow that loops back to the first pose: tree, warrior left, warrior right, chair.
  return entry(
    "YOGA",
    clip("YOGA", 25, [
      [0, tree(0)],
      [2, tree(1)],
      [4, tree(0)],
      [5.5, mountain],
      [7, warrior],
      [10, warrior],
      [11.5, mountain],
      [13, mirrorPose(warrior)],
      [16, mirrorPose(warrior)],
      [17.5, mountain],
      [19, chair],
      [22, chair],
      [23.5, mountain],
      [25, tree(0)],
    ]),
    "repeat",
  );
}

/** The same pose on the other side: left and right swapped. */
function mirrorPose(p) {
  const dirs = {};
  for (const [name, d] of Object.entries(p.dirs)) {
    const other = name.startsWith("Left") ? "Right" + name.slice(4) : name.startsWith("Right") ? "Left" + name.slice(5) : name;
    dirs[other] = m(d);
  }
  const t = p.turn || [0, 0, 0];
  return { hips: m(p.hips), turn: [t[0], -t[1], -t[2]], dirs };
}

/** Right hand up, waving three times (plays once, 2.8 s). */
function wave() {
  const up = (side) =>
    pose({
      hips: [-1.5, STAND, 0],
      turn: [0, -6, 0],
      dirs: {
        Spine: [0.04, 1, 0],
        Head: [-0.06, 1, 0.02],
        RightArm: [-0.75, 0.5, 0.3],
        RightForeArm: side > 0 ? [-0.55, 0.85, 0.2] : [0.25, 0.95, 0.2],
        RightHand: side > 0 ? [-0.6, 0.8, 0.1] : [0.35, 0.9, 0.1],
      },
    });
  return entry(
    "WAVE",
    clip("WAVE", 2.8, [
      [0, pose()],
      [0.35, up(1)],
      [0.7, up(-1)],
      [1.05, up(1)],
      [1.4, up(-1)],
      [1.75, up(1)],
      [2.1, up(-1)],
      [2.8, pose()],
    ]),
    "once",
  );
}

/** Hands meeting in front of the chest, four times (plays once, 2.4 s). */
function clap() {
  const hands = (open, nod) =>
    pose({
      hips: [0, STAND - nod, 0],
      dirs: {
        Spine: [0, 1, 0.03],
        Head: [0, 1, 0.04 + nod * 0.05],
        LeftArm: [0.12 + open * 0.2, -0.86, 0.5],
        LeftForeArm: [-0.74 + open * 0.56, 0.4, 0.66],
        LeftHand: [-0.3 + open * 0.2, 0.55, 0.8],
        RightArm: m([0.12 + open * 0.2, -0.86, 0.5]),
        RightForeArm: m([-0.74 + open * 0.56, 0.4, 0.66]),
        RightHand: m([-0.3 + open * 0.2, 0.55, 0.8]),
      },
    });
  const keys = [[0, pose()], [0.3, hands(1, 0)]];
  for (let i = 0; i < 6; i++) keys.push([0.44 + i * 0.28, hands(0, 1)], [0.58 + i * 0.28, hands(1, 0)]);
  keys.push([2.5, pose()]);
  return entry("CLAP", clip("CLAP", 2.5, keys), "once");
}

/** The right arm goes out straight ahead, the body follows, holds and comes back (plays once, 2.2 s). */
function point() {
  const aim = (k) =>
    pose({
      hips: [-1.5, STAND - 1.5, 2 * k],
      turn: [0, 16, 0],
      dirs: {
        Spine: [0, 1, 0.05 * k],
        Head: [-0.02, 1, 0.03],
        RightArm: [-0.22, 0.02, 1],
        RightForeArm: [-0.12, 0.05, 1],
        RightHand: [-0.1, 0.02, 1],
        LeftArm: [0.3, -0.92, -0.18],
        LeftForeArm: [0.1, -0.95, 0.25],
        LeftUpLeg: [0.05, -1, 0.14],
        LeftLeg: [0.04, -1, -0.02],
        RightUpLeg: [-0.1, -1, -0.12],
        RightLeg: [-0.1, -1, -0.16],
      },
    });
  const draw = pose({
    turn: [0, -8, 0],
    dirs: {
      RightArm: [-0.3, -0.85, -0.25],
      RightForeArm: [-0.1, 0.35, 0.95],
      RightHand: [-0.05, 0.4, 0.9],
    },
  });
  return entry(
    "POINT",
    clip("POINT", 2.2, [[0, pose()], [0.25, draw], [0.5, aim(1)], [0.7, aim(0.7)], [1.5, aim(0.8)], [2.2, pose()]]),
    "once",
  );
}

/** Two jumps with both fists in the air (plays once, 2.3 s). */
function cheer() {
  const crouch = pose({
    hips: [0, STAND - 13, -3],
    dirs: {
      Spine: [0, 1, 0.24],
      Head: [0, 1, 0.1],
      LeftUpLeg: [0.1, -0.88, 0.5],
      LeftLeg: [0.05, -0.88, -0.45],
      RightUpLeg: m([0.1, -0.88, 0.5]),
      RightLeg: m([0.05, -0.88, -0.45]),
      LeftArm: [0.35, -0.85, -0.3],
      LeftForeArm: [0.15, -0.35, 0.9],
      RightArm: m([0.35, -0.85, -0.3]),
      RightForeArm: m([0.15, -0.35, 0.9]),
    },
  });
  const up = (height) =>
    pose({
      hips: [0, STAND + height, 0],
      dirs: {
        Spine: [0, 1, -0.05],
        Head: [0, 1, -0.12],
        LeftArm: [0.48, 0.88, 0.1],
        LeftForeArm: [0.12, 1, 0.12],
        LeftHand: [0.05, 1, 0.1],
        RightArm: m([0.48, 0.88, 0.1]),
        RightForeArm: m([0.12, 1, 0.12]),
        RightHand: m([0.05, 1, 0.1]),
        LeftUpLeg: [0.1, -1, height > 8 ? 0.16 : 0],
        LeftLeg: [0.05, -1, height > 8 ? -0.4 : 0],
        LeftFoot: [0.05, height > 8 ? -1 : -0.35, height > 8 ? 0.35 : 1],
        RightUpLeg: [-0.1, -1, 0],
        RightLeg: [-0.05, -1, height > 8 ? -0.22 : 0],
        RightFoot: [-0.05, height > 8 ? -1 : -0.35, height > 8 ? 0.35 : 1],
      },
    });
  return entry(
    "CHEER",
    clip("CHEER", 2.3, [
      [0, pose()], [0.22, crouch], [0.4, up(4)], [0.55, up(20)], [0.72, up(3)],
      [0.86, crouch], [1.04, up(4)], [1.19, up(20)], [1.36, up(0)], [1.8, up(0)], [2.3, pose()],
    ]),
    "once",
  );
}

/** Palms up, head to one side: no idea (plays once, 1.9 s). */
function shrug() {
  const ask = (k) =>
    pose({
      hips: [0, STAND, 0],
      dirs: {
        Spine: [0, 1, -0.02],
        Head: [0.2 * k, 1, 0.02],
        LeftArm: [0.42, -0.86, 0.12],
        LeftForeArm: [0.72, 0.25 + 0.1 * k, 0.62],
        LeftHand: [0.95, 0.05, 0.3],
        RightArm: m([0.42, -0.86, 0.12]),
        RightForeArm: m([0.72, 0.25 + 0.1 * k, 0.62]),
        RightHand: m([0.95, 0.05, 0.3]),
        LeftShoulder: [1, 0.34 * k, 0],
        RightShoulder: m([1, 0.34 * k, 0]),
      },
    });
  return entry("SHRUG", clip("SHRUG", 1.9, [[0, pose()], [0.35, ask(1)], [0.6, ask(0.8)], [1.2, ask(1)], [1.9, pose()]]), "once");
}

/** One hand on the chest, the other arm held back, a bow from the hips (plays once, 2.4 s). */
function bow() {
  const down = pose({
    hips: [0, STAND - 2, -7],
    turn: [22, 0, 0],
    dirs: {
      Spine: [0, 0.8, 0.6],
      Spine1: [0, 0.72, 0.7],
      Neck: [0, 0.6, 0.8],
      Head: [0, 0.5, 0.86],
      LeftUpLeg: [0.05, -1, 0.09],
      LeftLeg: [0.04, -1, 0.07],
      LeftFoot: [0.08, -0.35, 1],
      RightUpLeg: [-0.05, -1, 0.09],
      RightLeg: [-0.04, -1, 0.07],
      RightFoot: [-0.08, -0.35, 1],
      RightArm: [-0.5, -0.75, 0.35],
      RightForeArm: [0.86, 0.2, 0.46],
      RightHand: [0.95, 0.15, 0.2],
      LeftArm: [0.55, -0.45, -0.7],
      LeftForeArm: [0.5, -0.2, -0.8],
      LeftHand: [0.5, 0, -0.85],
    },
  });
  return entry("BOW", clip("BOW", 2.4, [[0, pose()], [0.7, down], [1.4, down], [2.4, pose()]]), "once");
}

/**
 * energy blast (plays once, 3.8 s): crouch and charge with cupped hands at the
 * right hip (0.4 - 1.6 s), then push both hands forward and hold the beam
 * (1.8 - 3.3 s). ENERGY_BLAST_TIMING lets the game time its glow and beam.
 */
export const ENERGY_BLAST_TIMING = { chargeFrom: 0.4, fireAt: 1.8, fireUntil: 3.3, duration: 3.8 };

function energyBlast() {
  const charge = (shake) =>
    pose({
      hips: [0, STAND - 14 + shake, -2],
      turn: [0, -35, 0],
      dirs: {
        Spine: [0.12, 1, -0.12],
        Head: [-0.35, 1, 0.55],
        LeftUpLeg: [0.45, -0.88, 0.2],
        LeftLeg: [0.3, -1, -0.12],
        RightUpLeg: [-0.45, -0.88, -0.05],
        RightLeg: [-0.3, -1, -0.15],
        // Both hands cupped together behind the right hip.
        RightArm: [-0.45, -0.75, -0.5],
        RightForeArm: [0.25, -0.15, 0.95],
        RightHand: [0.2, 0.1, 1],
        LeftArm: [-0.25, -0.75, 0.6],
        LeftForeArm: [-0.95, -0.15, -0.25],
        LeftHand: [-0.6, 0.1, -0.8],
      },
    });
  const fire = pose({
    hips: [0, STAND - 12, 4],
    turn: [0, 0, 0],
    dirs: {
      Spine: [0, 1, 0.18],
      Head: [0, 1, 0.1],
      LeftUpLeg: [0.25, -0.9, 0.4],
      LeftLeg: [0.1, -1, -0.15],
      RightUpLeg: [-0.2, -0.95, -0.35],
      RightLeg: [-0.05, -1, -0.15],
      // Arms straight ahead, wrists bent back: palms facing forward.
      LeftArm: [0.1, 0.05, 1],
      LeftForeArm: [0.02, 0.05, 1],
      LeftHand: [0.1, 1, 0.25],
      RightArm: [-0.1, 0.05, 1],
      RightForeArm: [-0.02, 0.05, 1],
      RightHand: [-0.1, 1, 0.25],
    },
  });
  const T = ENERGY_BLAST_TIMING;
  return entry(
    "ENERGY_BLAST",
    clip("ENERGY_BLAST", T.duration, [
      [0, pose()],
      [T.chargeFrom, charge(0)],
      [0.8, charge(-1.2)],
      [1.1, charge(0.8)],
      [1.4, charge(-1.2)],
      [1.6, charge(0)],
      [T.fireAt, fire],
      [T.fireUntil, fire],
      [T.duration, pose()],
    ]),
    "once",
  );
}

/** All the built-in emotes, keyed by clip name (upper case, like the packed animations). */
// --- Hoverboard -------------------------------------------------------------
// Legs are placed with a small two-bone solve so the feet land exactly on the
// board (or on the ground for the push). Mixamo units, measured on the default
// avatar: hips 97.3 above the ground.
const HIP_DROP = 5.2; // hip joints below the hips
const HIP_SIDE = 11; // hip joints to each side
const THIGH = 45;
const SHIN = 37.4;
const ANKLE = 10.5; // ankle joint above the sole
/** Board top above the ground (~0.31 m). The board itself is drawn by the game at this height. */
const BOARD_TOP = 23;
const ON_BOARD = BOARD_TOP + ANKLE;
const ON_GROUND = ANKLE;

const _v = (a) => new Vector3().fromArray(a);

/** World position of one hip joint (side +1 = left, -1 = right) for hips at `hips`, turned `yaw` degrees. */
function hipJoint(hips, yaw, side) {
  const t = yaw * DEG;
  const x = side * HIP_SIDE;
  return [hips[0] + x * Math.cos(t), hips[1] - HIP_DROP, hips[2] - x * Math.sin(t)];
}

/**
 * Thigh and shin directions that put the ankle at `ankle` from the hip joint
 * `hip`, the knee bending towards `knee` (a direction).
 */
function legIK(hip, ankle, knee) {
  const h = _v(hip);
  const a = _v(ankle);
  const d = a.clone().sub(h);
  let len = d.length();
  len = Math.min(len, (THIGH + SHIN) * 0.999);
  d.normalize();
  const x = (THIGH * THIGH - SHIN * SHIN + len * len) / (2 * len);
  const y = Math.sqrt(Math.max(0, THIGH * THIGH - x * x));
  const pole = _v(knee);
  pole.addScaledVector(d, -pole.dot(d)).normalize();
  const kneeAt = h.clone().addScaledVector(d, x).addScaledVector(pole, y);
  const thigh = kneeAt.clone().sub(h).normalize();
  const shin = h.clone().addScaledVector(d, len).sub(kneeAt).normalize();
  return [thigh.toArray(), shin.toArray()];
}

/**
 * Coasting: fully side-on like on a skateboard, body facing +X (the board
 * runs along Z), both feet on the board, knees soft, arms relaxed.
 * tuck 0..1 pulls the feet up (kickflip). crouch 0..1 bends down to load an
 * ollie (knees deep, chest forward, arms ready). armsUp 0..1 throws the arms
 * up and tilt -1..1 sways the body along the board (losing balance).
 */
function coastStance({ bob = 0, tuck = 0, crouch = 0, armsUp = 0, tilt = 0 } = {}) {
  const yaw = 90;
  const hips = [0, ON_BOARD + 78 + bob - crouch * 17, 0];
  const lift = tuck * 20;
  const [lu, ll] = legIK(hipJoint(hips, yaw, 1), [2, ON_BOARD + lift, -27], [1, 0, -0.15]);
  const [ru, rl] = legIK(hipJoint(hips, yaw, -1), [2, ON_BOARD + lift, 27], [1, 0, 0.15]);
  return pose({
    hips,
    turn: [0, yaw, 0],
    dirs: {
      Spine: [0.1 + crouch * 0.45, 1, tilt * 0.18],
      Spine1: [0.06 + crouch * 0.2, 1, tilt * 0.12],
      // Head stays up, eyes ahead.
      Head: [0.04 - crouch * 0.3, 1, -tilt * 0.1],
      LeftUpLeg: lu,
      LeftLeg: ll,
      LeftFoot: [1, -0.3, -0.1],
      RightUpLeg: ru,
      RightLeg: rl,
      RightFoot: [1, -0.3, 0.1],
      // Arms loose, a little out along the board for balance.
      RightArm: [0.12 + crouch * 0.35, -0.9 + tuck * 0.4 + armsUp * (1.2 + tilt * 0.6), 0.35 + tuck * 0.3],
      RightForeArm: [0.35 + crouch * 0.2, -0.85 + tuck * 0.4 + armsUp * (1.5 + tilt * 0.5), 0.3],
      LeftArm: [0.12 + crouch * 0.35, -0.9 + tuck * 0.4 + armsUp * (1.2 - tilt * 0.6), -0.35 - tuck * 0.3],
      LeftForeArm: [0.35 + crouch * 0.2, -0.85 + tuck * 0.4 + armsUp * (1.5 - tilt * 0.5), -0.3],
    },
  });
}

/**
 * Pushing: facing the way the board goes (+Z), left foot on the board, the
 * right foot kicks the ground beside it; the board knee bends so the other
 * foot reaches the ground. The body rides the push: hips drop and lean into
 * the kick, the torso counter-twists and the arms swing.
 */
function pushStance(foot, { hipsY, swing, lean, twist }) {
  const yaw = 20 + twist;
  const hips = [-2 + swing * 2, hipsY, -3 - lean * 4];
  const [lu, ll] = legIK(hipJoint(hips, yaw, 1), [4, ON_BOARD, 14], [0.25, 0, 1]);
  const [ru, rl] = legIK(hipJoint(hips, yaw, -1), foot, [-0.1, 0, 1]);
  return pose({
    hips,
    turn: [0, yaw, -swing * 3],
    dirs: {
      Spine: [swing * 0.06, 1, 0.22 + lean * 0.22],
      Spine1: [swing * 0.05, 1, 0.16 + lean * 0.14],
      Spine2: [-swing * 0.04, 1, 0.1 + lean * 0.06],
      // Head stays up, looking ahead.
      Head: [0, 1, 0.08 - lean * 0.12],
      LeftUpLeg: lu,
      LeftLeg: ll,
      LeftFoot: [0.3, -0.3, 1],
      RightUpLeg: ru,
      RightLeg: rl,
      RightFoot: [-0.05, -0.35 - lean * 0.3, 1],
      // Arms swing against the pushing leg, elbows soft.
      LeftArm: [0.22, -0.9, 0.12 - swing * 0.55],
      LeftForeArm: [0.25, -0.55, 0.5 - swing * 0.45],
      RightArm: m([0.22, -0.9, 0.12 + swing * 0.55]),
      RightForeArm: m([0.25, -0.55, 0.5 + swing * 0.45]),
    },
  });
}

function hoverboard() {
  return entry(
    "HOVERBOARD",
    clip("HOVERBOARD", 2.4, [
      [0, coastStance({ bob: 0 })],
      [1.2, coastStance({ bob: -1.5 })],
      [2.4, coastStance({ bob: 0 })],
    ]),
    "repeat",
  );
}

/** One push: foot down in front, drives far back along the ground, lifts high and swings forward. */
function hoverPush() {
  const x = -20; // beside the board, on the right
  const planted = pushStance([x, ON_GROUND, 14], { hipsY: 90, swing: -1, lean: 0.2, twist: -6 });
  return entry(
    "HOVERPUSH",
    clip("HOVERPUSH", 1.1, [
      [0, planted],
      [0.5, pushStance([x, ON_GROUND, -44], { hipsY: 83.5, swing: 1, lean: 1, twist: 8 })],
      [0.7, pushStance([x + 2, ON_GROUND + 22, -38], { hipsY: 89, swing: 0.7, lean: 0.5, twist: 4 })],
      [0.92, pushStance([x + 2, ON_GROUND + 18, -4], { hipsY: 92, swing: -0.5, lean: 0.1, twist: -3 })],
      [1.1, planted],
    ]),
    "repeat",
  );
}

/**
 * Board tricks: feet pulled up while the board spins under them, then back to
 * the stance. The game spins the board by the clip name: HOVERKICK kickflip,
 * HOVERSHOVE shove-it, HOVERVARIAL both at once.
 */
function hoverKick(name = "HOVERKICK") {
  return entry(
    name,
    clip(name, 0.6, [
      [0, coastStance()],
      [0.12, coastStance({ tuck: 1 })],
      [0.42, coastStance({ tuck: 1 })],
      [0.6, coastStance()],
    ]),
    "once",
  );
}

/** Space held on the board: bend down to load the ollie, then hold it, quivering a little. */
function hoverCharge() {
  return entry(
    "HOVERCHARGE",
    clip("HOVERCHARGE", 0.9, [
      [0, coastStance()],
      [0.4, coastStance({ crouch: 1 })],
      [0.65, coastStance({ crouch: 0.93 })],
      [0.9, coastStance({ crouch: 1 })],
    ]),
    "once",
  );
}

/**
 * Ollie: the rider springs out of the crouch into a full stretch (legs long,
 * chest up, arms thrown up), then pulls the feet up with the board and lands
 * back in the stance.
 */
function hoverOllie() {
  return entry(
    "HOVEROLLIE",
    clip("HOVEROLLIE", 0.6, [
      [0, coastStance({ crouch: 1 })],
      [0.1, coastStance({ bob: 13, armsUp: 0.75 })],
      [0.18, coastStance({ bob: 11, armsUp: 0.6 })],
      [0.35, coastStance({ tuck: 0.8, armsUp: 0.2 })],
      [0.6, coastStance()],
    ]),
    "once",
  );
}

/** Space tapped without charging: a quick weak hop that goes wrong (0.3 s), arms flung out, then the stance. */
function hoverFail() {
  return entry(
    "HOVERFAIL",
    clip("HOVERFAIL", 0.3, [
      [0, coastStance()],
      [0.06, coastStance({ bob: 3, tuck: 0.2, armsUp: 0.5 })],
      [0.14, coastStance({ bob: -5, crouch: 0.3, armsUp: 0.9, tilt: 1 })],
      [0.22, coastStance({ bob: -2, crouch: 0.15, armsUp: 0.6, tilt: -0.8 })],
      [0.3, coastStance()],
    ]),
    "once",
  );
}

/**
 * Coming down slowly (low gravity): chest open, arms out like wings that sink
 * and rise, knees soft, one leg ahead of the other and trading places (3.2 s loop).
 */
function floatDown() {
  const drift = (wing, leg) =>
    pose({
      hips: [0, STAND + 3 + wing * 2, 0],
      turn: [9, leg * 5, leg * 2.5],
      dirs: {
        Spine: [leg * 0.03, 1, 0.1],
        Spine1: [0, 1, 0.02],
        // Looking where it will land.
        Head: [-leg * 0.05, 1, 0.34],
        LeftArm: [1, 0.12 + wing * 0.3, -0.12],
        LeftForeArm: [0.92, 0.38 + wing * 0.12, 0.22],
        LeftHand: [0.95, 0.12 - wing * 0.35, 0.2],
        RightArm: m([1, 0.12 + wing * 0.3, -0.12]),
        RightForeArm: m([0.92, 0.38 + wing * 0.12, 0.22]),
        RightHand: m([0.95, 0.12 - wing * 0.35, 0.2]),
        LeftUpLeg: [0.14, -1, 0.28 + leg * 0.34],
        LeftLeg: [0.07, -1, -0.52 + leg * 0.14],
        LeftFoot: [0.08, -0.85, 0.6],
        RightUpLeg: [-0.14, -1, 0.28 - leg * 0.34],
        RightLeg: [-0.07, -1, -0.52 - leg * 0.14],
        RightFoot: [-0.08, -0.85, 0.6],
      },
    });
  return entry(
    "FLOATDOWN",
    clip("FLOATDOWN", 3.2, [
      [0, drift(0, 1)],
      [0.8, drift(1, 0.35)],
      [1.6, drift(0, -1)],
      [2.4, drift(1, -0.35)],
      [3.2, drift(0, 1)],
    ]),
    "repeat",
  );
}

// ------------------------------------------------------------------ in the water

/** Swimming sits this far back and up from standing: the back just under the surface, the head not in the wall ahead. */
const SWIM_BACK = -34;
const SWIM_UP = 24;

/**
 * Crawl, lying on the front, towards +Z (1.5 s loop): the arms take turns
 * reaching ahead over the water and pulling back under it, the body rolls
 * along, three leg kicks per arm stroke. The game pitches the whole body up
 * and down to where the swimmer goes (swimming-avatars.ts).
 */
function swim() {
  const KEYS = 12;
  /** One arm, `t` from 0 to 1: reach, pull under the body, push to the hip, back over the water with a high elbow. */
  const STROKE = [
    [0, [0.12, 0.1, 1], [0.04, 0.02, 1]],
    [0.17, [0.3, -0.45, 0.85], [-0.12, -0.75, 0.65]],
    [0.33, [0.4, -0.85, 0.25], [-0.35, -0.9, 0.05]],
    [0.5, [0.35, -0.45, -0.8], [0.1, -0.5, -0.85]],
    [0.67, [0.75, 0.45, -0.5], [0.3, -0.45, -0.1]],
    [0.83, [0.7, 0.65, 0.35], [0.15, -0.2, 0.95]],
    [1, [0.12, 0.1, 1], [0.04, 0.02, 1]],
  ];
  const arm = (t) => {
    t -= Math.floor(t);
    let i = 0;
    while (STROKE[i + 1][0] < t) i++;
    const [t0, up0, low0] = STROKE[i];
    const [t1, up1, low1] = STROKE[i + 1];
    const k = (t - t0) / (t1 - t0);
    const mix = (a, b) => a.map((v, n) => v + (b[n] - v) * k);
    return [mix(up0, up1), mix(low0, low1)];
  };
  const keys = [];
  for (let i = 0; i <= KEYS; i++) {
    const t = (i % KEYS) / KEYS;
    const a = t * Math.PI * 2;
    const roll = Math.sin(a);
    const kick = Math.sin(a * 3);
    const [leftUp, leftLow] = arm(t);
    const [rightUp, rightLow] = arm(t + 0.5);
    const leg = (s) => [0.05, -0.05 + s * 0.2, -1];
    const shin = (s) => [0.03, 0.1 + s * 0.3, -1];
    keys.push([
      (i / KEYS) * 1.5,
      pose({
        hips: [0, STAND + SWIM_UP + Math.sin(a * 2) * 1.2, SWIM_BACK],
        turn: [84, 0, roll * 9],
        dirs: {
          Spine: [0, 0.05, 1],
          Spine1: [0, 0.12, 1],
          Neck: [0, 0.35, 1],
          Head: [0, 0.75, 0.75],
          LeftArm: leftUp,
          LeftForeArm: leftLow,
          LeftHand: leftLow,
          RightArm: m(rightUp),
          RightForeArm: m(rightLow),
          RightHand: m(rightLow),
          LeftUpLeg: leg(kick),
          LeftLeg: shin(-kick),
          LeftFoot: [0.05, -0.25 - kick * 0.15, -1],
          RightUpLeg: m(leg(-kick)),
          RightLeg: m(shin(kick)),
          RightFoot: m([0.05, -0.25 + kick * 0.15, -1]),
        },
      }),
    ]);
  }
  return entry("SWIM", clip("SWIM", 1.5, keys), "repeat");
}

/** Treading water, upright: the arms scull out and in under the surface, the legs pedal (2 s loop). */
function tread() {
  const KEYS = 8;
  const keys = [];
  for (let i = 0; i <= KEYS; i++) {
    const a = ((i % KEYS) / KEYS) * Math.PI * 2;
    const scull = Math.sin(a);
    const flip = Math.cos(a);
    const s = Math.sin(a);
    const leg = (p) => [0.16, -1, 0.45 + p * 0.38];
    const shin = (p) => [0.08, -1, -0.45 + p * 0.3];
    keys.push([
      (i / KEYS) * 2,
      pose({
        hips: [0, STAND + Math.sin(a * 2) * 1.6, 0],
        turn: [8, s * 3, 0],
        dirs: {
          Spine: [0, 1, 0.08],
          Head: [0, 1, 0.02],
          LeftArm: [0.8 + scull * 0.12, -0.5, 0.45 - scull * 0.2],
          LeftForeArm: [0.45 + scull * 0.5, -0.12 + flip * 0.12, 0.85],
          LeftHand: [0.45 + scull * 0.5, -0.1 - flip * 0.25, 0.85],
          RightArm: m([0.8 + scull * 0.12, -0.5, 0.45 - scull * 0.2]),
          RightForeArm: m([0.45 + scull * 0.5, -0.12 + flip * 0.12, 0.85]),
          RightHand: m([0.45 + scull * 0.5, -0.1 - flip * 0.25, 0.85]),
          LeftUpLeg: leg(s),
          LeftLeg: shin(flip),
          LeftFoot: [0.08, -0.8, 0.6],
          RightUpLeg: m(leg(-s)),
          RightLeg: m(shin(-flip)),
          RightFoot: m([0.08, -0.8, 0.6]),
        },
      }),
    ]);
  }
  return entry("TREAD", clip("TREAD", 2, keys), "repeat");
}

// ------------------------------------------------------------------ at home

/** Asleep on the back, head towards -Z and a little raised (pillow), one hand on the belly, slow breathing (5 s loop). */
function sleeping() {
  const lie = (breath) =>
    pose({
      hips: [0, 13, 0],
      turn: [-90, 0, 0],
      dirs: {
        Spine: [0, 0.02 + breath * 0.03, -1],
        Neck: [0, 0.22, -1],
        Head: [0.12, 0.2, -1],
        LeftUpLeg: [0.1, 0.02, 1],
        LeftLeg: [0.06, -0.03, 1],
        LeftFoot: [0.35, 0.95, 0.45],
        RightUpLeg: [-0.16, 0.04, 1],
        RightLeg: [0.02, -0.05, 1],
        RightFoot: [-0.4, 0.95, 0.45],
        LeftArm: [0.42, -0.05, 0.9],
        LeftForeArm: [0.2, 0.02, 1],
        LeftHand: [0.1, 0, 1],
        // The right hand rests on the belly.
        RightArm: [-0.5, 0.02, 0.86],
        RightForeArm: [0.8, 0.36 + breath * 0.05, 0.42],
        RightHand: [0.95, -0.05, 0.25],
      },
    });
  return entry("SLEEPING", clip("SLEEPING", 5, [[0, lie(0)], [2.2, lie(1)], [5, lie(0)]]), "repeat");
}

/** At the stove: the right hand shakes the pan, the left one stirs (1.6 s loop). */
function cooking() {
  const stir = (a, shake) =>
    pose({
      hips: [0, STAND, 0],
      turn: [0, shake * 2, 0],
      dirs: {
        Spine: [0, 1, 0.08],
        Head: [-0.04, 1, 0.3],
        RightArm: [-0.2, -0.9, 0.3 + shake * 0.08],
        RightForeArm: [0.08, 0.02, 1],
        RightHand: [0.1, 0, 1],
        LeftArm: [0.25, -0.85, 0.42 + Math.sin(a) * 0.08],
        LeftForeArm: [-0.32 + Math.cos(a) * 0.14, 0.16, 0.95],
        LeftHand: [-0.3 + Math.cos(a) * 0.15, -0.25, 0.9],
      },
    });
  const keys = [0, 1, 2, 3, 4].map((i) => [i * 0.4, stir((i * Math.PI) / 2, i % 2 ? 1 : -1)]);
  keys[4][1] = keys[0][1];
  return entry("COOKING", clip("COOKING", 1.6, keys), "repeat");
}

/** Standing with a plate in the left hand, the right one brings each bite to the mouth (1.2 s loop). */
function eating() {
  const bite = (up) =>
    pose({
      dirs: {
        Head: [0, 1, up ? 0.12 : 0.24],
        LeftArm: [0.2, -0.95, 0.15],
        LeftForeArm: [-0.45, 0.12, 0.9],
        LeftHand: [-0.5, 0.05, 0.85],
        RightArm: up ? [-0.32, -0.8, 0.5] : [-0.25, -0.92, 0.3],
        RightForeArm: up ? [0.42, 0.85, 0.4] : [0.4, 0.15, 0.9],
        RightHand: up ? [0.75, 0.5, 0.1] : [0.5, -0.1, 0.85],
      },
    });
  return entry(
    "EATING",
    clip("EATING", 1.2, [[0, bite(false)], [0.25, bite(false)], [0.6, bite(true)], [0.85, bite(true)], [1.2, bite(false)]]),
    "repeat",
  );
}

export function makeEmotes() {
  const out = {};
  const hoverShove = () => hoverKick("HOVERSHOVE");
  const hoverVarial = () => hoverKick("HOVERVARIAL");
  for (const make of [
    sittingFloor,
    dance1,
    dance2,
    yoga,
    wave,
    clap,
    point,
    cheer,
    shrug,
    bow,
    energyBlast,
    hoverboard,
    hoverPush,
    hoverKick,
    hoverShove,
    hoverVarial,
    hoverCharge,
    hoverOllie,
    hoverFail,
    floatDown,
    swim,
    tread,
    sleeping,
    cooking,
    eating,
  ]) {
    try {
      const e = make();
      out[e.name] = e;
    } catch (err) {
      console.warn("emote", make.name, err);
    }
  }
  return out;
}
