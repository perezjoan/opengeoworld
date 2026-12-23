import { BufferAttribute, BufferGeometry, Color, ShapeUtils, Vector2 } from "three";
import type { GeoReference } from "./geo-reference";
import type { GeoTable, LonLat } from "./table";
import { toNumber } from "./table";

export interface LayerGeometryOptions {
  geo: GeoReference;
  colorOf(value: unknown): string;
  property: string;
  /** Column with the height in metres; empty: flat. */
  heightProperty: string;
  heightScale: number;
  /** Column with the altitude of the bottom. */
  baseProperty: string;
  /** Point size and line width, metres. */
  size: number;
  /** Height of the ground, where known. */
  groundAt?(x: number, z: number): number | null;
}

export interface LayerGeometry {
  geometry: BufferGeometry;
  /** Which feature each triangle belongs to. */
  featureOf: Uint32Array;
  /** Edges of the pulled-up shapes, as pairs of points: neighbours of one colour stay apart. */
  edges: Float32Array;
}

/** Flat shapes lie this much over the ground (m), so the two don't flicker. */
const LIFT = 0.12;
/** Lines a little more: they run over kerbs and paths. */
const LINE_LIFT = 0.25;
/** Longest piece of a line laid on the ground (m). */
const STEP = 4;

/** One mesh for a whole layer: outlines pulled up, lines as ribbons, points as pins. */
export function buildLayerGeometry(table: GeoTable, opts: LayerGeometryOptions): LayerGeometry {
  const position: number[] = [];
  const color: number[] = [];
  const featureOf: number[] = [];
  const edges: number[] = [];
  const c = new Color();
  let feature = 0;
  type P = readonly [number, number, number];
  const tri = (a: P, b: P, d: P) => {
    position.push(...a, ...b, ...d);
    for (let i = 0; i < 3; i++) color.push(c.r, c.g, c.b);
    featureOf.push(feature);
  };
  const quad = (a: P, b: P, d: P, e: P) => {
    tri(a, b, d);
    tri(a, d, e);
  };

  table.features.forEach((f, index) => {
    feature = index;
    c.set(opts.colorOf(opts.property ? f.properties[opts.property] : undefined));
    const h = toNumber(f.properties[opts.heightProperty]) * opts.heightScale;
    const height = opts.heightProperty && h > 0 ? h : 0;
    const base = opts.baseProperty ? toNumber(f.properties[opts.baseProperty]) : NaN;
    const place = ([lon, lat, alt]: LonLat): P => {
      const p = opts.geo.toLocal(lon, lat);
      const y =
        alt != null ? alt - opts.geo.altitude : !Number.isNaN(base) ? base - opts.geo.altitude : (opts.groundAt?.(p.x, p.z) ?? 0);
      return [p.x, y, p.z];
    };

    for (const polygon of f.polygons ?? []) {
      const rings = polygon.map((r) => openRing(r).map(place)).filter((r) => r.length >= 3);
      if (!rings.length || polygon[0].length < 3) continue;
      // Pulled up from the lowest corner to a level top.
      const lows = rings[0].map((p) => p[1]);
      const low = Math.min(...lows);
      const top = height ? low + height : NaN;
      const flat = rings.map((r) => r.map((p) => new Vector2(p[0], -p[2])));
      if (ShapeUtils.isClockWise(flat[0])) {
        flat[0].reverse();
        rings[0].reverse();
      }
      for (let i = 1; i < flat.length; i++)
        if (!ShapeUtils.isClockWise(flat[i])) {
          flat[i].reverse();
          rings[i].reverse();
        }
      const all = rings.flat();
      // A flat map hung over the city is also seen from the street under it.
      const ground = opts.groundAt?.(all[0][0], all[0][2]);
      const hangs = !height && ground != null && low - ground > 2;
      const up = (p: P): P => [p[0], height ? top : p[1] + LIFT, p[2]];
      for (const [i, j, k] of ShapeUtils.triangulateShape(flat[0], flat.slice(1))) {
        tri(up(all[i]), up(all[j]), up(all[k]));
        if (hangs) tri(up(all[k]), up(all[j]), up(all[i]));
      }
      if (hangs) for (const ring of rings) ring.forEach((a, i) => edges.push(...up(a), ...up(ring[(i + 1) % ring.length])));
      if (!height) continue;
      for (const ring of rings)
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length];
          quad([a[0], low, a[2]], [b[0], low, b[2]], [b[0], top, b[2]], [a[0], top, a[2]]);
          edges.push(a[0], top, a[2], b[0], top, b[2]);
          const before = ring[(i + ring.length - 1) % ring.length];
          if (isCorner(before, a, b)) edges.push(a[0], low, a[2], a[0], top, a[2]);
        });
    }

    for (const line of f.lines ?? []) {
      const pts = shortSteps(line).map(place).filter((p, i, l) => !i || Math.hypot(p[0] - l[i - 1][0], p[2] - l[i - 1][2]) > 0.01);
      if (pts.length < 2) continue;
      const half = opts.size / 2;
      const laid = line[0][2] === undefined && Number.isNaN(base);
      const side = pts.map((p, i): [P, P] => {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
        const [ox, oz] = [((b[2] - a[2]) / l) * half, (-(b[0] - a[0]) / l) * half];
        // Over the ground at the middle and at its own edge: streets lean sideways too.
        const edge = (x: number, z: number): P => [x, Math.max(p[1], (laid ? opts.groundAt?.(x, z) : null) ?? p[1]) + LINE_LIFT, z];
        return [edge(p[0] + ox, p[2] + oz), edge(p[0] - ox, p[2] - oz)];
      });
      for (let i = 1; i < side.length; i++) {
        const [r0, l0] = side[i - 1];
        const [r1, l1] = side[i];
        quad(r0, l0, l1, r1);
      }
    }

    for (const point of f.points ?? []) {
      const [x, y, z] = place(point);
      const s = opts.size;
      if (height) {
        // A square bar.
        const r = s / 2;
        const at = (sx: number, sz: number, py: number): P => [x + sx * r, py, z + sz * r];
        const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
        corners.forEach(([ax, az], i) => {
          const [bx, bz] = corners[(i + 1) % 4];
          quad(at(ax, az, y), at(bx, bz, y), at(bx, bz, y + height), at(ax, az, y + height));
        });
        quad(at(-1, 1, y + height), at(1, 1, y + height), at(1, -1, y + height), at(-1, -1, y + height));
        continue;
      }
      // A pin: a drop with its tip on the ground.
      const r = s * 0.4;
      const mid = y + s * 1.6;
      const top: P = [x, mid + r, z];
      const tip: P = [x, y, z];
      const N = 8;
      const ring = Array.from({ length: N }, (_, i): P => [x + Math.sin((i / N) * Math.PI * 2) * r, mid, z + Math.cos((i / N) * Math.PI * 2) * r]);
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % N];
        tri(tip, b, a);
        tri(a, b, top);
      });
    }
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(color), 3));
  geometry.computeVertexNormals();
  return { geometry, featureOf: Uint32Array.from(featureOf), edges: Float32Array.from(edges) };
}

function openRing(ring: LonLat[]): LonLat[] {
  const [a, b] = [ring[0], ring[ring.length - 1]];
  return ring.length > 1 && a[0] === b[0] && a[1] === b[1] ? ring.slice(0, -1) : ring;
}

/** A point at least every few metres, so a long line follows the ground between its ends. */
function shortSteps(line: LonLat[]): LonLat[] {
  const out: LonLat[] = line.slice(0, 1);
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const metres = 111320 * Math.hypot((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]);
    // At most 250 pieces: a line across a country is not laid on anything here.
    const n = Math.max(1, Math.min(250, Math.ceil(metres / STEP)));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const p: LonLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (a[2] !== undefined && b[2] !== undefined) p[2] = a[2] + (b[2] - a[2]) * t;
      out.push(p);
    }
  }
  return out;
}

/** Whether the outline turns more than about 15 degrees at `b`. */
function isCorner(a: readonly number[], b: readonly number[], c: readonly number[]): boolean {
  const [ux, uz, vx, vz] = [b[0] - a[0], b[2] - a[2], c[0] - b[0], c[2] - b[2]];
  return ux * vx + uz * vz < 0.966 * Math.hypot(ux, uz) * Math.hypot(vx, vz);
}
