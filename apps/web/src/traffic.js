// People walking on the sidewalks and cars driving on the roads: low-poly, one InstancedMesh for
// the walkers and one for the cars, everything moved in one loop.
//
// Build time (mesh.js): trafficCollector() gets each road from roads.js (resampled centreline,
// normals and the same height function as the ribbons) and keeps the sidewalk centrelines, paths
// and car lanes, cut where they enter a building or water, in the model frame (x east, y up,
// z = -north). How many walkers and cars: trafficCounts(), from the population density.
//
// Run time (the step-2 preview and the world): createTraffic(THREE, data). No import here: the
// world passes its own three.js. Walkers turn back at the end of their path; cars follow their lane
// and take a connected one at a junction, keeping their distance to the car ahead in the same lane.
// The counts are capped (phones), so the crowd stays around the viewer: one that ends up far from
// the camera is moved to a free spot near it (where people live, more), out of sight.
// Parks, gardens and large lawns get their own crowd on top: small groups standing and talking,
// people sitting on the grass (some reading) and children running about, at free spots found in
// the park areas at build time.

export const MAX_PEOPLE = 1100;
export const MAX_CARS = 400;
const DENSE = 14000;       // residents per km² that get the full counts (central Paris is 15-25 000)
// The counts grow faster than the density (power > 1): a city centre is crowded, a village has a few
// people about and the countryside almost nobody. Walkers fall off faster than cars (people drive
// more where they live farther apart). Residents / km² → walkers / cars (full caps):
//   14 000+: 1100 / 400 · 8 000: 450 / 200 · 3 000: 95 / 60 · 1 000: 16 / 15 · 200: 2 / 2
const WALK_POW = 1.6, DRIVE_POW = 1.25;

/**
 * Walkers and cars for a density (residents / km²), capped by the room they have (a walker per
 * 6 m of path, a car per 25 m of lane) and by max (phones get fewer).
 */
export function trafficCounts(density, { walkLength = Infinity, laneLength = Infinity } = {}, { maxPeople = MAX_PEOPLE, maxCars = MAX_CARS } = {}) {
  const r = Math.max(0, density) / DENSE;
  const people = Math.min(Math.floor(walkLength / 6), Math.max(density > 1 ? 2 : 0, Math.round(maxPeople * Math.min(1, Math.pow(r, WALK_POW)))));
  const cars = Math.min(Math.floor(laneLength / 25), Math.max(density > 1 ? 1 : 0, Math.round(maxCars * Math.min(1, Math.pow(r, DRIVE_POW)))));
  return { people, cars };
}

// ---------------------------------------------------------------- build time: paths and lanes

const MAX_SEG = 20;   // longest segment kept by the simplification (m): sampling looks segments up by their middle
const TOL = 0.12;     // simplification tolerance (m)

/** Douglas-Peucker on [e, h, n] points, never leaving a segment longer than MAX_SEG. */
function simplify(pts) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    const A = pts[a], B = pts[b];
    const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], L2 = dx * dx + dy * dy + dz * dz || 1;
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const P = pts[i];
      const t = Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy + (P[2] - A[2]) * dz) / L2));
      const d = Math.hypot(P[0] - A[0] - dx * t, P[1] - A[1] - dy * t, P[2] - A[2] - dz * t);
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > TOL || L2 > MAX_SEG * MAX_SEG) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Runs of consecutive points that pass ok(point), at least 2 points and 4 m long. */
function runs(pts, ok) {
  const out = [];
  let cur = [], from = 0;
  const flush = (end) => {
    let len = 0;
    for (let i = 1; i < cur.length; i++) len += Math.hypot(cur[i][0] - cur[i - 1][0], cur[i][2] - cur[i - 1][2]);
    if (cur.length >= 2 && len >= 4) out.push({ pts: cur, first: from === 0, last: end === pts.length });
    cur = [];
  };
  for (let i = 0; i < pts.length; i++) {
    if (ok(pts[i])) { if (!cur.length) from = i; cur.push(pts[i]); } else if (cur.length) flush(i);
  }
  if (cur.length) flush(pts.length);
  return out;
}

const toModel = (pts) => { const a = new Float32Array(pts.length * 3); pts.forEach(([e, h, n], i) => { a[i * 3] = e; a[i * 3 + 1] = h; a[i * 3 + 2] = -n; }); return a; };
const lengthOf = (p) => { let s = 0; for (let i = 3; i < p.length; i += 3) s += Math.hypot(p[i] - p[i - 3], p[i + 2] - p[i - 1]); return s; };

/**
 * Collects walk paths and car lanes while roads.js builds the roads (pass onLine to buildRoads),
 * then finish() cuts them where blocked (buildings, water) and outside the terrain square.
 * leftHand: traffic drives on the left (UK, Japan…).
 */
export function trafficCollector({ leftHand = false } = {}) {
  const walks = [], lanes = [];
  let rid = 0;
  function onLine({ r, pts, ns, lift, up, sidewalk }) {
    if (r.tunnel || r.kind === 'rail' || r.kind === 'tram') return;
    const w = r.width / 2, id = rid++;
    const line = (off, h) => pts.map((p, i) => { const q = [p[0] + ns[i][0] * off, p[1] + ns[i][1] * off]; return [q[0], h(q, i), q[1]]; });
    if (r.kind !== 'road') { // pedestrian streets, footways, paths
      walks.push({ pts: line(0, lift(up.walk + 0.03)), weight: r.kind === 'pedestrian' ? 1.5 : r.kind === 'footway' ? 0.8 : 0.35, bridge: !!r.bridge });
      return;
    }
    const traffic = r.traffic ?? 0.3;
    const walk = lift(up.walk);
    if (r.sides?.left) walks.push({ pts: line(w + sidewalk / 2, walk), weight: 1, bridge: !!r.bridge });
    if (r.sides?.right) walks.push({ pts: line(-w - sidewalk / 2, walk), weight: 1, bridge: !!r.bridge });
    const road = lift(up.road);
    if (traffic <= 0) { walks.push({ pts: line(0, road), weight: 1.2, bridge: !!r.bridge, street: true }); return; } // no cars: people walk in the street
    if (!r.sides?.left && !r.sides?.right && traffic < 0.9) // no sidewalk: a few walk along the edge
      for (const s of [1, -1]) walks.push({ pts: line(s * Math.max(0.5, w - 0.6), road), weight: 0.15, bridge: !!r.bridge, street: true });
    // lanes: as many as the road has (its lane count, else one per ~3.3 m of carriageway), each car
    // in the middle of its lane, never on a marking: two-way roads split at the centre line (traffic
    // on the right, or the left), one-way roads share their whole width
    const keep = leftHand ? 1 : -1, speed = r.speed || 9;
    const ends = [pts[0], pts[pts.length - 1]];
    const total = Math.max(1, Math.min(6, r.lanes >= 1 ? Math.round(r.lanes) : Math.round((2 * w) / 3.3)));
    const offsets = [];
    if (r.oneway) for (let i = 0; i < total; i++) offsets.push(-w + ((2 * w) / total) * (i + 0.5));
    else {
      const n = Math.max(1, Math.floor(total / 2)), lw = w / n;
      for (let i = 0; i < n; i++) offsets.push(Math.max(lw < 2 ? Math.min(1, w * 0.5) : 0, lw * (i + 0.5)));
    }
    const push = (off, back) => {
      const p = line(off, road);
      lanes.push(back ? { pts: p.reverse(), traffic, speed, id, ends: [ends[1], ends[0]], bridge: !!r.bridge }
        : { pts: p, traffic, speed, id, ends, bridge: !!r.bridge });
    };
    if (r.oneway === 1) for (const off of offsets) push(off, false);
    else if (r.oneway === -1) for (const off of offsets) push(off, true);
    else for (const off of offsets) { push(keep * off, false); push(-keep * off, true); }
  }

  /**
   * size: half-size of the terrain square; footprints: building outlines ([[e, n]…], local metres);
   * wet(e, n): in water; onCarriageway(e, n): on a road with cars (sidewalks stop at the kerb of
   * the street they meet instead of running across the junction).
   * Returns { walks: [{ p: Float32Array xyz, w }], lanes: [{ p, traffic, speed, id, a, b }], walkLength, laneLength, leftHand }
   * (a, b: the road's centreline ends in the model frame where the lane really ends there, else null).
   */
  function finish({ size, footprints = [], wet = () => false, onCarriageway = () => false, parks = [], heightAt = null, onRoad = onCarriageway }) {
    const inside = ([e, , n]) => Math.abs(e) <= size - 1 && Math.abs(n) <= size - 1;
    const { blocked, area } = footprintIndex(footprints);
    // walkLength / laneLength: weighted metres (room for walkers and cars); coverage: built share of the square
    const out = { walks: [], lanes: [], walkLength: 0, laneLength: 0, coverage: area / (4 * size * size), leftHand };
    for (const k of walks) {
      for (const run of runs(k.pts, (p) => inside(p) && !blocked(p[0], p[2]) && (k.bridge || !wet(p[0], p[2])) && (k.street || !onCarriageway(p[0], p[2])))) {
        const p = toModel(simplify(run.pts));
        out.walkLength += lengthOf(p) * Math.min(1, k.weight);
        out.walks.push({ p, w: k.weight });
      }
    }
    Object.assign(out, parkSpots({ parks, size, blocked, wet, onRoad, heightAt }));
    for (const l of lanes) {
      for (const run of runs(l.pts, (p) => inside(p) && (l.bridge || !wet(p[0], p[2])))) {
        const p = toModel(simplify(run.pts));
        out.laneLength += lengthOf(p) * l.traffic;
        out.lanes.push({ p, traffic: l.traffic, speed: l.speed, id: l.id,
          a: run.first ? [l.ends[0][0], -l.ends[0][1]] : null, b: run.last ? [l.ends[1][0], -l.ends[1][1]] : null });
      }
    }
    return out;
  }
  return { onLine, finish };
}

/** Point-in-building test over a 25 m grid of footprint boxes (thousands of buildings, ~100 000 points). */
function footprintIndex(rings, CELL = 25) {
  const grid = new Map();
  let area = 0;
  rings.forEach((r, k) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [x, y] = r[i];
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      a += (r[j][0] - x) * (r[j][1] + y);
    }
    area += Math.abs(a) / 2;
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) {
      const key = i * 100003 + j;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(k);
    }
  });
  const inRing = (x, y, r) => {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const blocked = (x, y) => (grid.get(Math.floor(x / CELL) * 100003 + Math.floor(y / CELL)) || []).some((k) => inRing(x, y, rings[k]));
  return { blocked, area };
}

/**
 * Residents per km² on a regular grid over the square (model frame), from sampler(e, n) in local
 * metres, so the world can weigh where walkers appear without the population data.
 */
export function densityGrid(sampler, size, cell = 50) {
  const cols = Math.ceil((2 * size) / cell), v = new Float32Array(cols * cols);
  for (let j = 0; j < cols; j++) for (let i = 0; i < cols; i++) v[j * cols + i] = sampler(-size + (i + 0.5) * cell, size - (j + 0.5) * cell);
  return { x0: -size, z0: -size, cell, cols, rows: cols, v }; // row j: z from -size (north) southwards
}

// ---------------------------------------------------------------- run time

// Low-poly shapes as boxes: [x0, y0, z0, x1, y1, z1, colour, part, swing, pivot]. part: 1 = shirt / body
// colour, 2 = trousers; swing: legs and arms swing about pivot (height) when walking (+1 / -1 opposite).
// Both face +z (forward).
const SKIN = [0.80, 0.62, 0.50], HAIR = [0.18, 0.13, 0.10], SHOE = [0.12, 0.12, 0.13];
const PERSON = [
  [-0.17, 0.06, -0.08, -0.02, 0.88, 0.08, null, 2, 1, 0.88],    // left leg
  [0.02, 0.06, -0.08, 0.17, 0.88, 0.08, null, 2, -1, 0.88],     // right leg
  [-0.17, 0, -0.1, -0.02, 0.06, 0.12, SHOE, 0, 1, 0.88],        // shoes
  [0.02, 0, -0.1, 0.17, 0.06, 0.12, SHOE, 0, -1, 0.88],
  [-0.2, 0.86, -0.11, 0.2, 1.44, 0.11, null, 1, 0, 0],          // torso
  [-0.28, 0.9, -0.06, -0.2, 1.42, 0.06, null, 1, -0.7, 1.4],   // arms
  [0.2, 0.9, -0.06, 0.28, 1.42, 0.06, null, 1, 0.7, 1.4],
  [-0.1, 1.46, -0.11, 0.1, 1.72, 0.1, SKIN, 0, 0, 0],           // head
  [-0.11, 1.66, -0.12, 0.11, 1.75, 0.08, HAIR, 0, 0, 0],        // hair
];
const GLASS = [0.16, 0.2, 0.24], TYRE = [0.07, 0.07, 0.08], LIGHT = [0.95, 0.93, 0.85], REAR = [0.6, 0.08, 0.06];
const CAR = [
  [-0.88, 0.32, -2.1, 0.88, 0.95, 2.1, null, 1, 0, 0],          // body
  [-0.8, 0.95, -1.3, 0.8, 1.45, 0.75, GLASS, 0, 0, 0],          // cabin (windows)
  [-0.74, 1.45, -1.2, 0.74, 1.5, 0.65, null, 1, 0, 0],          // roof
  [-0.92, 0.0, 1.05, -0.62, 0.62, 1.65, TYRE, 0, 0, 0],         // wheels
  [0.62, 0.0, 1.05, 0.92, 0.62, 1.65, TYRE, 0, 0, 0],
  [-0.92, 0.0, -1.65, -0.62, 0.62, -1.05, TYRE, 0, 0, 0],
  [0.62, 0.0, -1.65, 0.92, 0.62, -1.05, TYRE, 0, 0, 0],
  [-0.75, 0.62, 2.1, -0.4, 0.8, 2.12, LIGHT, 0, 0, 0],           // headlights
  [0.4, 0.62, 2.1, 0.75, 0.8, 2.12, LIGHT, 0, 0, 0],
  [-0.78, 0.66, -2.12, -0.45, 0.82, -2.1, REAR, 0, 0, 0],       // rear lights
  [0.45, 0.66, -2.12, 0.78, 0.82, -2.1, REAR, 0, 0, 0],
];
// a scooter and its rider (South and South-East Asia, where most vehicles are two-wheelers): part 1 =
// the scooter's paint (and the helmet), part 2 = the rider's shirt
const SEAT = [0.1, 0.1, 0.11], LEGS = [0.16, 0.17, 0.22];
const SCOOTER = [
  [-0.06, 0.0, 0.5, 0.06, 0.46, 0.92, TYRE, 0, 0, 0],            // front wheel
  [-0.07, 0.0, -0.88, 0.07, 0.46, -0.46, TYRE, 0, 0, 0],         // rear wheel
  [-0.19, 0.24, -0.8, 0.19, 0.56, 0.42, null, 1, 0, 0],           // body and footboard
  [-0.21, 0.3, 0.42, 0.21, 0.98, 0.6, null, 1, 0, 0],             // leg shield and steering column
  [-0.36, 0.96, 0.38, 0.36, 1.02, 0.46, SHOE, 0, 0, 0],           // handlebar
  [-0.08, 0.78, 0.6, 0.08, 0.9, 0.62, LIGHT, 0, 0, 0],            // headlight
  [-0.17, 0.56, -0.78, 0.17, 0.7, -0.08, SEAT, 0, 0, 0],          // seat
  [-0.19, 0.6, -0.3, 0.19, 0.76, 0.3, LEGS, 0, 0, 0],             // rider: thighs
  [-0.19, 0.3, 0.2, 0.19, 0.62, 0.34, LEGS, 0, 0, 0],             //        shins, feet on the footboard
  [-0.2, 0.74, -0.42, 0.2, 1.3, -0.14, null, 2, 0, 0],            //        torso
  [-0.28, 1.0, -0.32, -0.2, 1.12, 0.42, null, 2, 0, 0],           //        arms to the handlebar
  [0.2, 1.0, -0.32, 0.28, 1.12, 0.42, null, 2, 0, 0],
  [-0.13, 1.3, -0.42, 0.13, 1.6, -0.14, null, 1, 0, 0],           //        helmet
];
const CAR_LEN = 4.3;
const CAR_W = 0.95;   // half-width (m), with a little room
const LOOK = 14;      // how far ahead a driver watches for any car in front (m)
const CELL = 12;      // grid of car positions (m)
const cellOf = (x, z) => Math.floor(x / CELL) * 65536 + Math.floor(z / CELL);

// ---------------------------------------------------------------- parks

const ringAreaOf = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return Math.abs(a) / 2; };
function inRing(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
}
const PARK_M2 = 40;         // one spot per 40 m² of park
const PARK_SPOTS = 4000;    // at most (spread over all the parks in proportion to their area)

/**
 * Free spots in the parks (local metres; parks: [{ outer, holes }]): off buildings, water and roads,
 * inside the square. Returns { parkSpots: Float32Array xyz (model frame) | null, parkArea (m²) }.
 */
function parkSpots({ parks, size, blocked, wet, onRoad, heightAt }) {
  let rnd = 777;
  const rand = () => ((rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296);
  const areas = parks.map((p) => Math.max(0, ringAreaOf(p.outer) - p.holes.reduce((s, h) => s + ringAreaOf(h), 0)));
  const total = areas.reduce((a, b) => a + b, 0);
  if (total < 200) return { parkSpots: null, parkArea: 0 };
  const scale = Math.min(1, PARK_SPOTS / (total / PARK_M2)), pts = [];
  let free = 0, tried = 0;
  parks.forEach((pk, k) => {
    const want = Math.round((areas[k] / PARK_M2) * scale);
    if (!want) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [e, n] of pk.outer) { x0 = Math.min(x0, e); x1 = Math.max(x1, e); y0 = Math.min(y0, n); y1 = Math.max(y1, n); }
    let got = 0;
    for (let t = 0; t < want * 4 && got < want; t++) {
      const e = x0 + rand() * (x1 - x0), n = y0 + rand() * (y1 - y0);
      if (!inRing(e, n, pk.outer) || pk.holes.some((h) => inRing(e, n, h))) continue;
      tried++;
      if (Math.abs(e) > size - 2 || Math.abs(n) > size - 2 || blocked(e, n) || wet(e, n) || onRoad(e, n)) continue;
      pts.push(e, heightAt ? heightAt(e, n) : 0, -n); got++; free++;
    }
  });
  // the park area that is really open ground (the spots that were free, of those tried)
  return { parkSpots: pts.length ? new Float32Array(pts) : null, parkArea: tried ? total * (free / tried) : 0 };
}

// sitting on the grass, legs out in front, leaning on the hands; READ: holding a book instead
const BOOK = [0.88, 0.85, 0.76];
const SIT_BODY = [
  [-0.17, 0, 0.0, -0.02, 0.15, 0.8, null, 2, 0, 0],             // legs
  [0.02, 0, 0.0, 0.17, 0.15, 0.8, null, 2, 0, 0],
  [-0.17, 0, 0.8, -0.02, 0.2, 0.9, SHOE, 0, 0, 0],               // shoes
  [0.02, 0, 0.8, 0.17, 0.2, 0.9, SHOE, 0, 0, 0],
  [-0.2, 0.05, -0.12, 0.2, 0.66, 0.1, null, 1, 0, 0],            // torso
  [-0.1, 0.68, -0.12, 0.1, 0.94, 0.09, SKIN, 0, 0, 0],           // head
  [-0.11, 0.88, -0.13, 0.11, 0.97, 0.07, HAIR, 0, 0, 0],         // hair
];
const SIT = [...SIT_BODY,
  [-0.29, 0.02, -0.26, -0.2, 0.62, -0.14, null, 1, 0, 0],        // arms back, hands on the grass
  [0.2, 0.02, -0.26, 0.29, 0.62, -0.14, null, 1, 0, 0],
];
const READ = [...SIT_BODY,
  [-0.27, 0.36, -0.04, -0.19, 0.46, 0.34, null, 1, 0, 0],        // arms forward
  [0.19, 0.36, -0.04, 0.27, 0.46, 0.34, null, 1, 0, 0],
  [-0.15, 0.36, 0.32, 0.15, 0.6, 0.36, BOOK, 0, 0, 0],           // the book
];
// what the groups do: [kind, share, smallest, largest]
const PARK_KINDS = [['talk', 0.34, 2, 4], ['sit', 0.26, 1, 3], ['read', 0.14, 1, 1], ['play', 0.26, 2, 4]];
const KID = 0.62; // children: the walker's shape, scaled
const SHIRTS = [[0.15, 0.2, 0.35], [0.55, 0.12, 0.12], [0.9, 0.9, 0.88], [0.12, 0.12, 0.13], [0.3, 0.45, 0.6], [0.75, 0.6, 0.35], [0.3, 0.5, 0.3], [0.85, 0.45, 0.2], [0.55, 0.55, 0.58], [0.6, 0.35, 0.55]];
const TROUSERS = [[0.12, 0.14, 0.22], [0.2, 0.2, 0.22], [0.35, 0.3, 0.25], [0.15, 0.25, 0.4], [0.5, 0.48, 0.42]];
const PAINT = [[0.92, 0.92, 0.92], [0.08, 0.08, 0.09], [0.62, 0.64, 0.66], [0.35, 0.36, 0.38], [0.12, 0.2, 0.42], [0.62, 0.08, 0.08], [0.78, 0.78, 0.8], [0.2, 0.32, 0.25], [0.85, 0.7, 0.2], [0.3, 0.5, 0.75]];

function boxesGeometry(THREE, boxes) {
  const pos = [], nor = [], col = [], part = [], swing = [], pivot = [];
  const FACES = [ // normal, then the 4 corners as [x?, y?, z?] picks (0 = min, 1 = max)
    [[1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]], [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
    [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
    [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]],
  ];
  for (const [x0, y0, z0, x1, y1, z1, c, pt, sw, pv] of boxes) {
    const P = (k) => [k[0] ? x1 : x0, k[1] ? y1 : y0, k[2] ? z1 : z0];
    for (const [n, q] of FACES) {
      if (n[1] === -1 && y0 <= 0.001) continue; // bottoms on the ground are never seen
      // thin plates (lights): only their outer face
      const thin = [x1 - x0, y1 - y0, z1 - z0].findIndex((s) => s < 0.03), mid = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
      if (thin >= 0 && n[thin] !== Math.sign(mid[thin])) continue;
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(...P(q[i])); nor.push(...n); col.push(...(c || [1, 1, 1])); part.push(pt); swing.push(sw); pivot.push(pv);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setAttribute('aSwing', new THREE.Float32BufferAttribute(swing, 1));
  g.setAttribute('aPivot', new THREE.Float32BufferAttribute(pivot, 1));
  return g;
}

/** Instanced material: colours per instance (aTint: shirt / body, aTint2: trousers), legs and arms swinging. */
function crowdMaterial(THREE, time, { walk = false, roughness = 0.85, metalness = 0 } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime;
attribute float aPart; attribute float aSwing; attribute float aPivot;
attribute vec3 aTint; attribute vec3 aTint2; attribute float aPhase;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
if (aPart > 1.5) vColor.rgb = aTint2; else if (aPart > 0.5) vColor.rgb *= aTint;`)
      .replace('#include <begin_vertex>', walk ? `#include <begin_vertex>
float stride = sin(uTime * 7.5 + aPhase);
if (aSwing != 0.0) {
  float a = aSwing * stride * 0.45, c = cos(a), sn = sin(a);
  vec3 q = transformed - vec3(0.0, aPivot, 0.0);
  transformed = vec3(q.x, q.y * c - q.z * sn, q.y * sn + q.z * c) + vec3(0.0, aPivot, 0.0);
}
transformed.y += abs(stride) * 0.035;` : '#include <begin_vertex>');
  };
  m.customProgramCacheKey = () => (walk ? 'ogw-walkers' : 'ogw-cars');
  return m;
}

/**
 * data: { walks, lanes, density?, leftHand?, scooters? } from trafficCollector().finish() (+ densityGrid, scooterShare),
 * opts: { people, cars, park }: scooters (data.scooters: their share of the vehicles) count as cars;
 * park: people in the parks (data.parkSpots, weighted by data.parkWeights), on top of the walkers.
 * Returns { object, update(dt, camera, focus?), counts, dispose() }: update moves everything (call it
 * every frame); focus ({ x, z }, optional) is where the viewer looks (default: in front of the camera).
 */
export function createTraffic(THREE, data, { people = 0, cars = 0, park = 0 } = {}) {
  const group = new THREE.Group();
  group.name = 'people-and-traffic';
  const walks = (data?.walks || []).filter((w) => w.p.length >= 6);
  const lanes = (data?.lanes || []).filter((l) => l.p.length >= 6);
  if (!walks.length) people = 0;
  if (!lanes.length) cars = 0;
  const spots = data?.parkSpots, nSpots = spots ? Math.floor(spots.length / 3) : 0;
  if (!nSpots) park = 0;
  const time = { value: 0 };
  let rnd = 12345; // deterministic: the same place looks the same each time
  const rand = () => ((rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296);

  // ---- where things can appear: segments in a grid of 32 m cells, weighted by length (and density)
  const CELL = 32;
  const dens = data?.density;
  const densityAt = (x, z) => {
    if (!dens) return 1;
    const i = Math.floor((x - dens.x0) / dens.cell), j = Math.floor((z - dens.z0) / dens.cell);
    const d = i >= 0 && j >= 0 && i < dens.cols && j < dens.rows ? dens.v[j * dens.cols + i] : 0;
    return 0.2 + Math.sqrt(d / DENSE); // streets with few residents (shops, offices) still get some
  };
  function spatial(paths, weightOf) {
    const cells = new Map();
    paths.forEach((path, k) => {
      const p = path.p, wk = weightOf(path);
      for (let i = 0; i + 5 < p.length; i += 3) {
        const mx = (p[i] + p[i + 3]) / 2, mz = (p[i + 2] + p[i + 5]) / 2;
        const len = Math.hypot(p[i + 3] - p[i], p[i + 5] - p[i + 2]);
        const w = len * wk * densityAt(mx, mz);
        if (!(w > 0)) continue;
        const key = `${Math.floor(mx / CELL)},${Math.floor(mz / CELL)}`;
        let c = cells.get(key);
        if (!c) cells.set(key, (c = { x: (Math.floor(mx / CELL) + 0.5) * CELL, z: (Math.floor(mz / CELL) + 0.5) * CELL, items: [], cum: [], total: 0 }));
        c.total += w; c.items.push(k, i / 3); c.cum.push(c.total);
      }
    });
    return [...cells.values()];
  }
  const walkCells = people ? spatial(walks, (w) => w.w) : [];
  const laneCells = cars ? spatial(lanes, (l) => l.traffic) : [];
  /** The cells within r1 of (x, z), for pick() (built once per frame, when needed). */
  function pool(cells, x, z, r1) {
    const near = [], cum = [];
    let total = 0;
    for (const c of cells) {
      if (Math.hypot(c.x - x, c.z - z) > r1 + CELL) continue;
      total += c.total; near.push(c); cum.push(total);
    }
    return { near, cum, total, x, z, r1 };
  }
  /**
   * A random spot (path index, segment, fraction) within the pool's r1, or null: anywhere out of
   * sight (off screen), only beyond r0 in view, so nobody pops up in front of the viewer.
   */
  function pick({ near, cum, total, x, z, r1 }, paths, r0, inView) {
    if (!total) return null;
    for (let attempt = 0; attempt < 8; attempt++) {
      let u = rand() * total, lo = 0, hi = cum.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < u) lo = m + 1; else hi = m; }
      const c = near[lo];
      u = rand() * c.total; let a = 0, b = c.cum.length - 1;
      while (a < b) { const m = (a + b) >> 1; if (c.cum[m] < u) a = m + 1; else b = m; }
      const k = c.items[a * 2], seg = c.items[a * 2 + 1], t = rand(), p = paths[k].p, i = seg * 3;
      const px = p[i] + (p[i + 3] - p[i]) * t, pz = p[i + 2] + (p[i + 5] - p[i + 2]) * t;
      const d = Math.hypot(px - x, pz - z);
      if (d <= r1 && (d >= r0 || !inView(px, p[i + 1] + 1, pz))) return { k, seg, t };
    }
    return null;
  }

  // ---- per-path segment lengths
  const segLens = (paths) => paths.map(({ p }) => { const s = new Float32Array(p.length / 3 - 1); for (let i = 0; i < s.length; i++) s[i] = Math.hypot(p[i * 3 + 3] - p[i * 3], p[i * 3 + 4] - p[i * 3 + 1], p[i * 3 + 5] - p[i * 3 + 2]) || 0.01; return s; });
  const walkLen = segLens(walks), laneLen = segLens(lanes);
  // lane starts in a 4 m grid: at a lane's end, the lanes that start there (not the same road backwards)
  const next = lanes.map(() => null);
  if (cars) {
    const starts = new Map(), key = (x, z) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
    lanes.forEach((l, k) => { if (l.a) { const s = key(l.a[0], l.a[1]); if (!starts.has(s)) starts.set(s, []); starts.get(s).push(k); } });
    lanes.forEach((l, k) => {
      if (!l.b) return;
      const fx = Math.floor(l.b[0] / 4), fz = Math.floor(l.b[1] / 4), found = [];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const m of starts.get(`${fx + i},${fz + j}`) || []) {
        if (Math.hypot(lanes[m].a[0] - l.b[0], lanes[m].a[1] - l.b[1]) < 2.5) found.push(m);
      }
      const ahead = found.filter((m) => lanes[m].id !== l.id);
      next[k] = ahead.length ? ahead : found.length ? found : null; // only the way back: a dead end, U-turn
    });
  }

  // ---- meshes: only the agents in view are drawn, packed into the first instance slots
  const instanced = (geometry, material, n, agents = n) => { // n slots; per-agent colours for `agents` agents
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, n));
    mesh.count = 0;
    mesh.frustumCulled = false; // instances move every frame (each one is culled in update instead)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const slot = (size) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * size), size); a.setUsage(THREE.DynamicDrawUsage); return a; };
    const S = { mesh, tint: slot(3), tint2: slot(3), phase: slot(1), m: 0,
      // per agent (copied to its slot when drawn)
      aTint: new Float32Array(agents * 3), aTint2: new Float32Array(agents * 3), aPhase: new Float32Array(agents) };
    geometry.setAttribute('aTint', S.tint);
    geometry.setAttribute('aTint2', S.tint2);
    geometry.setAttribute('aPhase', S.phase);
    group.add(mesh);
    return S;
  };
  const P = instanced(boxesGeometry(THREE, PERSON), crowdMaterial(THREE, time, { walk: true }), people);
  P.mesh.name = 'walkers';
  // which vehicles are scooters (drawn with their own mesh, driven like the cars)
  const share = Math.min(1, Math.max(0, data?.scooters || 0)), scooter = new Uint8Array(cars);
  let nScooters = 0;
  if (share) for (let i = 0; i < cars; i++) if (rand() < share) { scooter[i] = 1; nScooters++; }
  const C = instanced(boxesGeometry(THREE, CAR), crowdMaterial(THREE, time, { roughness: 0.45, metalness: 0.25 }), cars - nScooters, cars);
  C.mesh.name = 'cars';
  const S2 = instanced(boxesGeometry(THREE, SCOOTER), crowdMaterial(THREE, time, { roughness: 0.5, metalness: 0.15 }), nScooters, cars);
  S2.mesh.name = 'scooters';
  S2.mesh.visible = nScooters > 0;
  for (let i = 0; i < people; i++) {
    P.aTint.set(SHIRTS[Math.floor(rand() * SHIRTS.length)], i * 3);
    P.aTint2.set(TROUSERS[Math.floor(rand() * TROUSERS.length)], i * 3);
    P.aPhase[i] = rand() * 6.283;
  }
  for (let i = 0; i < cars; i++) {
    const paint = PAINT[Math.floor(rand() * PAINT.length)];
    if (scooter[i]) { S2.aTint.set(paint, i * 3); S2.aTint2.set(SHIRTS[Math.floor(rand() * SHIRTS.length)], i * 3); } else C.aTint.set(paint, i * 3);
  }

  // ---- park life: groups at spots in the parks (the whole group moves to a new spot near the viewer)
  const ST = instanced(boxesGeometry(THREE, PERSON), crowdMaterial(THREE, time, { walk: false }), park);
  const SI = instanced(boxesGeometry(THREE, SIT), crowdMaterial(THREE, time, { walk: false }), park);
  const RD = instanced(boxesGeometry(THREE, READ), crowdMaterial(THREE, time, { walk: false }), park);
  const KD = instanced(boxesGeometry(THREE, PERSON), crowdMaterial(THREE, time, { walk: true }), park);
  ST.mesh.name = 'park-standing'; SI.mesh.name = 'park-sitting'; RD.mesh.name = 'park-reading'; KD.mesh.name = 'park-children';
  for (let i = 0; i < park; i++) {
    const shirt = SHIRTS[Math.floor(rand() * SHIRTS.length)], trousers = TROUSERS[Math.floor(rand() * TROUSERS.length)], ph = rand() * 6.283;
    for (const M of [ST, SI, RD, KD]) { M.aTint.set(shirt, i * 3); M.aTint2.set(trousers, i * 3); M.aPhase[i] = ph; }
  }
  const groups = [];
  for (let m = 0; m < park;) {
    let u = rand(), kind = PARK_KINDS[0];
    for (const k of PARK_KINDS) { if (u < k[1]) { kind = k; break; } u -= k[1]; }
    const n = Math.min(park - m, kind[2] + Math.floor(rand() * (kind[3] - kind[2] + 1)));
    groups.push({ kind: kind[0], n, m0: m, x: 0, y: 0, z: 0, on: false, rot: rand() * 6.283, spin: (rand() < 0.5 ? 1 : -1) * (0.8 + rand() * 0.5), r: 2 + rand() * 2.5 });
    m += n;
  }
  // park spots in a grid of 32 m cells, each weighted by the residents living around it
  // (data.parkWeights, from the population data; all alike without it)
  const parkCells = [], pw = data?.parkWeights;
  if (park) {
    const byKey = new Map();
    for (let i = 0; i < nSpots; i++) {
      const cx = Math.floor(spots[i * 3] / CELL), cz = Math.floor(spots[i * 3 + 2] / CELL), key = cx * 65536 + cz;
      let c = byKey.get(key);
      if (!c) byKey.set(key, (c = { x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL, idx: [], cum: [], total: 0 }));
      c.total += pw ? pw[i] : 1; c.idx.push(i); c.cum.push(c.total);
    }
    parkCells.push(...byKey.values());
  }
  function parkPool(x, z, r1) {
    const near = [], cum = [];
    let total = 0;
    for (const c of parkCells) { if (Math.hypot(c.x - x, c.z - z) > r1 + CELL) continue; total += c.total; near.push(c); cum.push(total); }
    return { near, cum, total, x, z, r1 };
  }
  function parkPick({ near, cum, total, x, z, r1 }, r0) {
    if (!(total > 0)) return -1;
    for (let attempt = 0; attempt < 8; attempt++) {
      let u = rand() * total, lo = 0, hi = cum.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < u) lo = m + 1; else hi = m; }
      const c = near[lo];
      u = rand() * c.total; let a = 0, b = c.cum.length - 1;
      while (a < b) { const m = (a + b) >> 1; if (c.cum[m] < u) a = m + 1; else b = m; }
      const i = c.idx[a];
      const px = spots[i * 3], pz = spots[i * 3 + 2], d = Math.hypot(px - x, pz - z);
      if (d <= r1 && (d >= r0 || !inView(px, spots[i * 3 + 1] + 1, pz))) return i;
    }
    return -1;
  }
  /** Draw one park member in mesh M (agent index i for its colours), scaled by sc. */
  function drawAt(M, i, x, y, z, yaw, sc, cam, maxDist) {
    const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    if (dx * dx + dy * dy + dz * dz > maxDist * maxDist) return;
    sphere.center.set(x, y + 0.5 * sc, z); sphere.radius = sc;
    if (!frustum.intersectsSphere(sphere)) return;
    const m = M.m++, a = M.mesh.instanceMatrix.array, o = m * 16, c = Math.cos(yaw) * sc, s = Math.sin(yaw) * sc;
    a[o] = c; a[o + 1] = 0; a[o + 2] = -s; a[o + 3] = 0; a[o + 4] = 0; a[o + 5] = sc; a[o + 6] = 0; a[o + 7] = 0;
    a[o + 8] = s; a[o + 9] = 0; a[o + 10] = c; a[o + 11] = 0; a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
    M.tint.array.set(M.aTint.subarray(i * 3, i * 3 + 3), m * 3);
    M.tint2.array.set(M.aTint2.subarray(i * 3, i * 3 + 3), m * 3);
    M.phase.array[m] = M.aPhase[i];
  }

  // ---- state (typed arrays: one loop, no garbage)
  const mk = (n) => ({ k: new Int32Array(n).fill(-1), seg: new Int32Array(n), s: new Float32Array(n), dir: new Int8Array(n), v: new Float32Array(n),
    vmax: new Float32Array(n), x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), yaw: new Float32Array(n), off: new Float32Array(n),
    bx: new Float32Array(n), bz: new Float32Array(n), lag: new Float32Array(n), force: new Uint8Array(n), wait: new Float32Array(n), nx: new Int32Array(n).fill(-1) });
  const W = mk(people), V = mk(cars);
  for (let i = 0; i < people; i++) { W.vmax[i] = 1.05 + rand() * 0.5; W.off[i] = 0.15 + rand() * 0.6; W.dir[i] = rand() < 0.5 ? 1 : -1; }
  for (let i = 0; i < cars; i++) V.vmax[i] = 0.8 + rand() * 0.3; // a share of the lane's speed

  const at = new THREE.Vector3();
  const frustum = new THREE.Frustum(), viewProj = new THREE.Matrix4(), sphere = new THREE.Sphere(), point = new THREE.Vector3();
  const inView = (x, y, z) => frustum.containsPoint(point.set(x, y, z));
  const keep = data?.leftHand ? -1 : 1; // walkers keep to the side the traffic drives on

  function place(S, i, spot, paths, lens) {
    S.k[i] = spot.k; S.seg[i] = spot.seg; S.s[i] = spot.t * lens[spot.k][spot.seg]; S.bx[i] = S.bz[i] = 0; S.force[i] = 1;
  }
  /** Position (and heading) of agent i from its path, segment and distance along the segment. */
  function locate(S, i, paths, lens, lateral) {
    const p = paths[S.k[i]].p, j = S.seg[i] * 3, L = lens[S.k[i]][S.seg[i]], t = L > 1e-6 ? Math.min(1, Math.max(0, S.s[i] / L)) : 0;
    const dx = p[j + 3] - p[j], dz = p[j + 5] - p[j + 2], h = Math.sqrt(dx * dx + dz * dz) || 1;
    const side = lateral * S.dir[i] * keep; // keep to their right (left where traffic drives on the left), relative to the way they walk
    S.x[i] = p[j] + dx * t - (dz / h) * side + S.bx[i];
    S.z[i] = p[j + 2] + dz * t + (dx / h) * side + S.bz[i];
    S.y[i] = p[j + 1] + (p[j + 4] - p[j + 1]) * t;
    return Math.atan2(dx * S.dir[i], dz * S.dir[i]);
  }
  const turn = (from, to, k) => { let d = to - from; d -= Math.round(d / 6.2832) * 6.2832; return from + d * k; };
  /** Draw agent i of state S in the next free slot of mesh M, if it is close enough and in view. */
  function draw(M, S, i, cam, maxDist, radius) {
    const x = S.x[i], y = S.y[i], z = S.z[i], dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    if (!Number.isFinite(dx + dy + dz + S.yaw[i])) return;
    if (dx * dx + dy * dy + dz * dz > maxDist * maxDist) return; // too small to see
    sphere.center.set(x, y + radius * 0.5, z); sphere.radius = radius;
    if (!frustum.intersectsSphere(sphere)) return;
    const m = M.m++, a = M.mesh.instanceMatrix.array, o = m * 16, c = Math.cos(S.yaw[i]), s = Math.sin(S.yaw[i]);
    // rotation about y, then the position (column-major, as Matrix4.makeRotationY + setPosition)
    a[o] = c; a[o + 1] = 0; a[o + 2] = -s; a[o + 3] = 0; a[o + 4] = 0; a[o + 5] = 1; a[o + 6] = 0; a[o + 7] = 0;
    a[o + 8] = s; a[o + 9] = 0; a[o + 10] = c; a[o + 11] = 0; a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
    const t = M.tint.array, t2 = M.tint2.array;
    t[m * 3] = M.aTint[i * 3]; t[m * 3 + 1] = M.aTint[i * 3 + 1]; t[m * 3 + 2] = M.aTint[i * 3 + 2];
    t2[m * 3] = M.aTint2[i * 3]; t2[m * 3 + 1] = M.aTint2[i * 3 + 1]; t2[m * 3 + 2] = M.aTint2[i * 3 + 2];
    M.phase.array[m] = M.aPhase[i];
  }
  const flush = (M) => {
    M.mesh.count = M.m;
    if (!M.m) return;
    M.mesh.instanceMatrix.needsUpdate = M.tint.needsUpdate = M.tint2.needsUpdate = M.phase.needsUpdate = true;
  };

  // cars in each lane, sorted by distance along it, to keep the distance to the one ahead
  const laneCum = lanes.map((l, k) => { const c = new Float32Array(laneLen[k].length + 1); for (let i = 0; i < laneLen[k].length; i++) c[i + 1] = c[i] + laneLen[k][i]; return c; });
  const byLane = new Map(), carGrid = new Map();

  let firstFrame = true, lastX = NaN, lastZ = NaN, frame = 0;
  function update(dt, camera, focus) {
    dt = Math.min(0.1, Math.max(0, dt));
    time.value += dt;
    if (!group.visible || (!people && !cars && !park)) return;
    const cam = camera.position;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let fx, fz;
    if (focus) { fx = focus.x; fz = focus.z; } else {
      camera.getWorldDirection(at);
      const h = Math.hypot(at.x, at.z) || 1, ahead = Math.min(150, Math.max(0, cam.y) * 0.8);
      fx = cam.x + (at.x / h) * ahead; fz = cam.z + (at.z / h) * ahead;
    }
    const view = Math.hypot(cam.x - fx, cam.y, cam.z - fz); // how far the viewer is from what they look at
    const nearP = Math.min(450, Math.max(120, 100 + view * 0.9)), nearC = nearP * 1.5;
    // first frame, or the viewer jumped (teleport, drone start): fill the whole circle at once;
    // otherwise newcomers appear in the outer ring, a few per frame
    const fresh = firstFrame || !(Math.hypot(fx - lastX, fz - lastZ) < nearP * 0.5);
    lastX = fx; lastZ = fz;
    const respawnBudget = fresh ? Infinity : 12;
    let respawned = 0, walkPool = null, carPool = null;
    frame++;
    P.m = C.m = S2.m = 0;
    // far ones (small on screen, seen from a drone) move every 4th frame (cars every 2nd), by the time missed
    const lod = (S, i, every, near) => {
      const dx = S.x[i] - cam.x, dz = S.z[i] - cam.z;
      if (fresh || S.force[i] || (frame + i) % every === 0 || dx * dx + dz * dz < near * near) { const step = dt + S.lag[i]; S.lag[i] = 0; S.force[i] = 0; return step || 1e-6; }
      S.lag[i] += dt;
      return 0;
    };

    // ---- walkers
    for (let i = 0; i < people; i++) {
      // far from the viewer (or never placed): move to a free spot near them, out of the way
      const far = W.k[i] < 0 || (W.x[i] - fx) ** 2 + (W.z[i] - fz) ** 2 > (nearP * 1.25) ** 2;
      if (far && respawned < respawnBudget) {
        walkPool ||= pool(walkCells, fx, fz, nearP);
        const spot = pick(walkPool, walks, fresh ? 0 : nearP * 0.6, inView);
        respawned++;
        if (spot) { place(W, i, spot, walks, walkLen); W.yaw[i] = locate(W, i, walks, walkLen, W.off[i]); }
      }
      if (W.k[i] < 0) continue;
      const step = lod(W, i, 4, nearP * 0.7);
      if (step) {
        const lens = walkLen[W.k[i]];
        W.s[i] += W.dir[i] * W.vmax[i] * step;
        while (W.s[i] > lens[W.seg[i]]) {
          if (W.seg[i] + 1 < lens.length) { W.s[i] -= lens[W.seg[i]]; W.seg[i]++; } else { W.s[i] = lens[W.seg[i]]; W.dir[i] = -1; break; }
        }
        while (W.s[i] < 0) {
          if (W.seg[i] > 0) { W.seg[i]--; W.s[i] += lens[W.seg[i]]; } else { W.s[i] = 0; W.dir[i] = 1; break; }
        }
        W.yaw[i] = turn(W.yaw[i], locate(W, i, walks, walkLen, W.off[i]), Math.min(1, step * 6));
      }
      draw(P, W, i, cam, nearP * 2.2, 1);
    }
    flush(P);

    // ---- park life
    if (park) {
      ST.m = SI.m = RD.m = KD.m = 0;
      let parkPoolNow = null;
      const t = time.value, maxD = nearP * 2.2;
      for (const g of groups) {
        const far = !g.on || (g.x - fx) ** 2 + (g.z - fz) ** 2 > (nearP * 1.25) ** 2;
        if (far && respawned < respawnBudget) {
          parkPoolNow ||= parkPool(fx, fz, nearP);
          const i = parkPick(parkPoolNow, fresh ? 0 : nearP * 0.6);
          respawned++;
          if (i >= 0) { g.x = spots[i * 3]; g.y = spots[i * 3 + 1]; g.z = spots[i * 3 + 2]; g.on = true; } else if (!g.on) continue;
        }
        if (!g.on) continue;
        for (let k = 0; k < g.n; k++) {
          const i = g.m0 + k, ph = KD.aPhase[i];
          if (g.kind === 'play') { // children chasing round in a ring, a little out of step
            const th = g.rot + (t * g.spin * 2.2) / g.r + (6.283 * k) / g.n + 0.25 * Math.sin(t * 0.9 + ph);
            const sx = Math.sin(th), cz = Math.cos(th), sg = Math.sign(g.spin);
            drawAt(KD, i, g.x + sx * g.r, g.y, g.z + cz * g.r, Math.atan2(cz * sg, -sx * sg), KID, cam, maxD);
          } else if (g.kind === 'read') {
            drawAt(RD, i, g.x, g.y, g.z, g.rot, 1, cam, maxD);
          } else { // a ring facing in: standing and talking (turning a little now and then), or sitting
            const a = g.rot + (6.283 * k) / g.n, r = g.n === 1 ? 0 : g.kind === 'sit' ? 1.35 : g.n === 2 ? 0.45 : 0.6;
            const yaw = g.n === 1 ? g.rot : a + Math.PI;
            drawAt(g.kind === 'sit' ? SI : ST, i, g.x + Math.sin(a) * r, g.y, g.z + Math.cos(a) * r, yaw + (g.kind === 'talk' ? 0.25 * Math.sin(t * 0.6 + ph) : 0), 1, cam, maxD);
          }
        }
      }
      for (const M of [ST, SI, RD, KD]) flush(M);
    }

    // ---- cars: who is ahead in the same lane
    byLane.clear();
    for (let i = 0; i < cars; i++) if (V.k[i] >= 0) { let a = byLane.get(V.k[i]); if (!a) byLane.set(V.k[i], (a = [])); a.push(i); }
    for (const a of byLane.values()) if (a.length > 1) a.sort((u, w) => (laneCum[V.k[u]][V.seg[u]] + V.s[u]) - (laneCum[V.k[w]][V.seg[w]] + V.s[w]));
    const gapAhead = (i) => {
      const a = byLane.get(V.k[i]);
      if (!a || a.length < 2) return Infinity;
      const j = a.indexOf(i);
      if (j === a.length - 1) return Infinity;
      const c = laneCum[V.k[i]], o = a[j + 1];
      return (c[V.seg[o]] + V.s[o]) - (c[V.seg[i]] + V.s[i]) - CAR_LEN;
    };
    // ---- cars: where they all are (a 12 m grid), to keep clear of any car in front, whatever its
    // lane: crossing streets at junctions, a lane joined at a junction, overlapping roads
    carGrid.clear();
    for (let i = 0; i < cars; i++) if (V.k[i] >= 0) {
      const g = cellOf(V.x[i], V.z[i]);
      let a = carGrid.get(g); if (!a) carGrid.set(g, (a = [])); a.push(i);
    }
    /** Bumper-to-bumper distance to the nearest car in front of car i (Infinity if the way is clear). */
    const clearAhead = (i) => {
      const hx = Math.sin(V.yaw[i]), hz = Math.cos(V.yaw[i]), cx = Math.floor(V.x[i] / CELL), cz = Math.floor(V.z[i] / CELL);
      let best = Infinity;
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
        const a = carGrid.get(gx * 65536 + gz);
        if (a) for (const j of a) {
          if (j === i || Math.abs(V.y[j] - V.y[i]) > 3) continue; // itself, or on a bridge above / road below
          const ox = V.x[j] - V.x[i], oz = V.z[j] - V.z[i];
          const along = ox * hx + oz * hz;
          if (along > LOOK || along < -CAR_LEN) continue;
          const lat = Math.abs(ox * hz - oz * hx);
          const cs = Math.cos(V.yaw[j] - V.yaw[i]), c = Math.abs(cs);
          if (along <= 0) { // side by side or overlapping (two lanes merging into one): the higher number waits
            if (j < i && cs > 0.5 && lat < 2 * CAR_W) best = 0;
            continue;
          }
          // how far across our path the other car reaches: its half-width side on, half-length crossing;
          // oncoming cars in their own lane pass by (only a real head-on overlap counts)
          const reach = cs < -0.5 ? 1.2 : CAR_W + c * CAR_W + (1 - c) * CAR_LEN * 0.5;
          if (lat > reach) continue;
          if (c < 0.7) { // crossing: when both have the other in front, the lower number goes first
            const jx = Math.sin(V.yaw[j]), jz = Math.cos(V.yaw[j]), back = -ox * jx - oz * jz;
            if (j > i && back > 0 && back < LOOK && Math.abs(-ox * jz + oz * jx) < reach) continue;
          }
          best = Math.min(best, along - CAR_LEN * 0.5 - (c * CAR_LEN * 0.5 + (1 - c) * CAR_W));
        }
      }
      return best;
    };
    /** A free spot: no other car within 8 m (so newcomers never appear inside one). */
    const roomAt = (i) => {
      for (let j = 0; j < cars; j++) if (j !== i && V.k[j] >= 0 && (V.x[j] - V.x[i]) ** 2 + (V.z[j] - V.z[i]) ** 2 < 64 && Math.abs(V.y[j] - V.y[i]) < 3) return false;
      return true;
    };
    /** The lane car i takes at the end of its own (picked once, weighted by how busy each road is), or -1. */
    const nextLane = (i) => {
      const opts = next[V.k[i]];
      if (!opts) return -1;
      if (V.nx[i] < 0) {
        let tw = 0, to = opts[0];
        for (const m of opts) tw += lanes[m].traffic;
        let u = rand() * tw;
        for (const m of opts) { u -= lanes[m].traffic; if (u <= 0) { to = m; break; } }
        V.nx[i] = to;
      }
      return V.nx[i];
    };
    /** Is the start of lane k taken (a car within a car length and a bit, or 60 % of a short lane)? */
    const startBusy = (k, i) => {
      const q = byLane.get(k), c = laneCum[k], room = Math.min(CAR_LEN + 2, c[c.length - 1] * 0.6);
      return !!q && q.some((o) => o !== i && c[V.seg[o]] + V.s[o] < room);
    };
    respawned = 0;
    for (let i = 0; i < cars; i++) {
      const far = V.k[i] < 0 || (V.x[i] - fx) ** 2 + (V.z[i] - fz) ** 2 > (nearC * 1.25) ** 2;
      if (far && respawned < respawnBudget) {
        carPool ||= pool(laneCells, fx, fz, nearC);
        const spot = pick(carPool, lanes, fresh ? 0 : nearC * 0.6, inView);
        respawned++;
        V.k[i] = -1;
        if (spot) {
          V.dir[i] = 1; place(V, i, spot, lanes, laneLen); V.v[i] = lanes[spot.k].speed * V.vmax[i]; V.yaw[i] = locate(V, i, lanes, laneLen, 0); V.wait[i] = 0; V.nx[i] = -1;
          if (!roomAt(i)) V.k[i] = -1; // taken: try again next frame
        }
      }
      if (V.k[i] < 0) continue;
      const step = lod(V, i, 2, nearC * 0.6);
      if (step) {
        // speed: the lane's, slowing down behind the car ahead in the lane or any car in front (and
        // stopping 2 m behind it). One stuck for long out of sight goes elsewhere.
        const blocked = clearAhead(i);
        // the next lane taken: stop 2.5 m before the end of this one, out of the junction
        const c = laneCum[V.k[i]], remain = c[c.length - 1] - (c[V.seg[i]] + V.s[i]);
        let endGap = Infinity;
        if (remain < 25) { const to = nextLane(i); if (to >= 0 && startBusy(to, i)) { endGap = remain - 0.5; if (V.wait[i] > 3 && next[V.k[i]].length > 1) V.nx[i] = -1; } }
        const gap = Math.min(gapAhead(i), blocked, endGap), target = lanes[V.k[i]].speed * V.vmax[i] * Math.min(1, Math.max(0, (gap - 2) / 14));
        V.wait[i] = V.v[i] < 0.3 ? V.wait[i] + step : 0;
        V.v[i] += (target - V.v[i]) * Math.min(1, step * (target < V.v[i] ? 4 : 1.2));
        V.s[i] += V.v[i] * step;
        let lens = laneLen[V.k[i]];
        while (V.s[i] > lens[V.seg[i]]) {
          if (V.seg[i] + 1 < lens.length) { V.s[i] -= lens[V.seg[i]]; V.seg[i]++; continue; }
          // end of the lane: on to a connected one (smoothing the jump between lane ends), or away
          const opts = next[V.k[i]];
          if (!opts) { V.k[i] = -1; break; }
          const rest = V.s[i] - lens[V.seg[i]];
          const to = nextLane(i);
          // wait at the end of the lane until the start of the next one is free
          if (startBusy(to, i)) { V.s[i] = lens[V.seg[i]]; V.v[i] = 0; if (V.wait[i] > 3 && opts.length > 1) V.nx[i] = -1; break; } // held: try another way out
          V.nx[i] = -1;
          const ox = V.x[i], oz = V.z[i];
          V.k[i] = to; V.seg[i] = 0; V.s[i] = rest; V.bx[i] = V.bz[i] = 0;
          lens = laneLen[to];
          locate(V, i, lanes, laneLen, 0);
          V.bx[i] = ox - V.x[i]; V.bz[i] = oz - V.z[i];
          if (Math.hypot(V.bx[i], V.bz[i]) > 8) V.bx[i] = V.bz[i] = 0;
        }
        if (V.k[i] < 0) continue;
        if (!Number.isFinite(V.x[i] + V.y[i] + V.z[i] + V.yaw[i])) { V.k[i] = -1; V.bx[i] = V.bz[i] = 0; V.yaw[i] = 0; continue; } // never draw a broken one
        if (V.wait[i] > 15 && !inView(V.x[i], V.y[i] + 1, V.z[i])) { V.k[i] = -1; V.wait[i] = 0; V.nx[i] = -1; continue; } // stuck: elsewhere
        const fade = Math.exp(-step * 3); V.bx[i] *= fade; V.bz[i] *= fade;
        V.yaw[i] = turn(V.yaw[i], locate(V, i, lanes, laneLen, 0), Math.min(1, step * 5));
      }
      if (scooter[i]) draw(S2, V, i, cam, nearC * 1.6, 1.2); else draw(C, V, i, cam, nearC * 2.2, 2.4);
    }
    flush(C);
    flush(S2);
    firstFrame = false;
  }

  return {
    object: group,
    counts: { people, cars, park },
    update,
    dispose() { for (const m of [P.mesh, C.mesh, S2.mesh, ST.mesh, SI.mesh, RD.mesh, KD.mesh]) { m.geometry.dispose(); m.material.dispose(); m.dispose?.(); } },
  };
}
