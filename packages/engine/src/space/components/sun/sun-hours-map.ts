import { BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial, type Raycaster } from "three";
import type { GeoReference } from "../../../geo/geo-reference";
import type { Heights } from "../../../geo/heights";
import { groundSunHours, sunDay, wallSunHours, type WallSample } from "../../../geo/sun-hours";
import { toNumber, type GeoTable, type LonLat } from "../../../geo/table";
import type { LegendEntry } from "../../../geo/classes";

/** Hours of sun: from none to a full day. */
const CLASSES: [from: number, color: string][] = [
  [0, "#27325f"], [1, "#3a5fa0"], [2, "#5a9bc4"], [4, "#a9d3c0"], [6, "#f4e39a"], [8, "#f6b04c"], [10, "#e8662e"], [12, "#c22b26"],
];
/** About the size (m) of one piece of wall. */
const PIECE = { width: 3, height: 3 };

export interface SunHoursPick {
  hours: number;
  kind: "ground" | "wall";
  point: { x: number; y: number; z: number };
  distance: number;
}

export interface SunHoursInput {
  geo: GeoReference;
  heights: Heights;
  date: string;
  timeZone: string;
  /** Outlines of the buildings and their columns, for the walls. */
  buildings?: { table: GeoTable; heightProperty: string; heightScale: number; baseProperty: string } | null;
  signal?: AbortSignal;
}

/** The hours of direct sun of one day, painted on the ground and on the walls. */
export class SunHoursMap extends Mesh<BufferGeometry, MeshBasicMaterial> {
  readonly date: string;
  /** Length of the day: the most a place can get. */
  readonly dayHours: number;
  private hours: Float32Array;
  private groundTriangles: number;

  static readonly legend: LegendEntry[] = CLASSES.map(([from, color], i) => ({
    color,
    label: i + 1 < CLASSES.length ? `${from} – ${CLASSES[i + 1][0]} h` : `over ${from} h`,
  }));

  static async create(input: SunHoursInput): Promise<SunHoursMap> {
    const { geo, heights, date, timeZone, signal } = input;
    const day = sunDay(geo, date, timeZone);
    const walls = input.buildings ? splitWalls(geo, heights, input.buildings) : { samples: [], quads: [] };
    const ground = await groundSunHours(heights, day, signal);
    const wall = await wallSunHours(walls.samples, heights, day, signal);
    return new SunHoursMap(heights, ground, walls.quads, wall, date, day.directions.length * day.step);
  }

  private constructor(heights: Heights, ground: Float32Array, quads: number[][], wall: Float32Array, date: string, dayHours: number) {
    const position: number[] = [];
    const color: number[] = [];
    const hours: number[] = [];
    const colors = CLASSES.map(([, c]) => new Color(c));
    const quad = (c: ArrayLike<number>, h: number) => {
      for (const i of [0, 1, 2, 0, 2, 3]) position.push(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]);
      let k = 0;
      while (k + 1 < CLASSES.length && h >= CLASSES[k + 1][0]) k++;
      for (let i = 0; i < 6; i++) color.push(colors[k].r, colors[k].g, colors[k].b);
      hours.push(h, h);
    };
    const { nx, nz, cell, x0, z0 } = heights;
    const at = (x: number, z: number) => (heights.groundAt(x, z) ?? 0) + 0.15;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const h = ground[j * nx + i];
        if (Number.isNaN(h)) continue;
        const [w, e, n, s] = [x0 + (i - 0.5) * cell, x0 + (i + 0.5) * cell, z0 + (j - 0.5) * cell, z0 + (j + 0.5) * cell];
        quad([w, at(w, s), s, e, at(e, s), s, e, at(e, n), n, w, at(w, n), n], h);
      }
    const groundTriangles = hours.length;
    quads.forEach((q, i) => quad(q, wall[i]));
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute("color", new BufferAttribute(new Float32Array(color), 3));
    super(geometry, new MeshBasicMaterial({ vertexColors: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.name = "sun-hours";
    this.date = date;
    this.dayHours = dayHours;
    this.hours = Float32Array.from(hours);
    this.groundTriangles = groundTriangles;
  }

  pick(raycaster: Raycaster): SunHoursPick | null {
    this.updateWorldMatrix(true, false);
    const hit = raycaster.intersectObject(this, false)[0];
    if (!hit || hit.faceIndex == null) return null;
    const { x, y, z } = hit.point;
    return { hours: this.hours[hit.faceIndex], kind: hit.faceIndex < this.groundTriangles ? "ground" : "wall", point: { x, y, z }, distance: hit.distance };
  }

  dispose() {
    this.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** Cuts the outside walls into pieces, one sample in the middle of each. */
function splitWalls(geo: GeoReference, heights: Heights, b: NonNullable<SunHoursInput["buildings"]>) {
  const samples: WallSample[] = [];
  const quads: number[][] = [];
  for (const f of b.table.features) {
    const height = toNumber(f.properties[b.heightProperty]) * b.heightScale;
    if (!(height > 1)) continue;
    const base = b.baseProperty ? toNumber(f.properties[b.baseProperty]) : NaN;
    for (const polygon of f.polygons ?? [])
      polygon.forEach((ring, r) => {
        const pts = ring.map((p: LonLat) => geo.toLocal(p[0], p[1]));
        // Area seen from above: the outer ring turns one way, holes the other.
        let area = 0;
        pts.forEach((p, i) => {
          const q = pts[(i + 1) % pts.length];
          area += p.x * -q.z - q.x * -p.z;
        });
        const turn = area > 0 === (r === 0) ? 1 : -1;
        const low = !Number.isNaN(base)
          ? base - geo.altitude
          : ring[0]?.[2] !== undefined
            ? ring[0][2]! - geo.altitude
            : Math.min(...pts.map((p) => heights.groundAt(p.x, p.z) ?? 0));
        pts.forEach((a, i) => {
          const c = pts[(i + 1) % pts.length];
          const length = Math.hypot(c.x - a.x, c.z - a.z);
          if (length < 0.3) return;
          const [dx, dz] = [(c.x - a.x) / length, (c.z - a.z) / length];
          const [nx, nz] = [-dz * turn, dx * turn];
          const cols = Math.max(1, Math.round(length / PIECE.width));
          const rows = Math.max(1, Math.round(height / PIECE.height));
          const [w, h] = [length / cols, height / rows];
          const out = 0.2;
          for (let u = 0; u < cols; u++)
            for (let v = 0; v < rows; v++) {
              const [x, z, y] = [a.x + dx * (u + 0.5) * w, a.z + dz * (u + 0.5) * w, low + (v + 0.5) * h];
              if (hidden(heights, x + nx * 1.2, y, z + nz * 1.2)) continue;
              samples.push({ x, y, z, nx, nz });
              const corner = (s: number, t: number) => [a.x + dx * s * w + nx * out, low + t * h, a.z + dz * s * w + nz * out];
              const [p, q] = turn > 0 ? [u, u + 1] : [u + 1, u];
              quads.push([...corner(p, v), ...corner(q, v), ...corner(q, v + 1), ...corner(p, v + 1)]);
            }
        });
      });
  }
  return { samples, quads };
}

/** A wall shared with a neighbour, or under the ground: nobody sees it. */
function hidden(heights: Heights, x: number, y: number, z: number): boolean {
  const i = Math.round((x - heights.x0) / heights.cell);
  const j = Math.round((z - heights.z0) / heights.cell);
  if (i < 0 || j < 0 || i >= heights.nx || j >= heights.nz) return false;
  const k = j * heights.nx + i;
  const built = heights.top[k] - heights.ground[k] > 2;
  // The raster is coarse: a cell at the wall can belong to the building itself, so look a bit further.
  if (!built) return y < heights.ground[k] - 1;
  return heights.top[k] > y + 1 && farther(heights, x, z, k) > y + 1;
}

function farther(heights: Heights, x: number, z: number, k: number): number {
  let low = Infinity;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const i = Math.round((x - heights.x0) / heights.cell) + dx;
    const j = Math.round((z - heights.z0) / heights.cell) + dz;
    if (i >= 0 && j >= 0 && i < heights.nx && j < heights.nz) low = Math.min(low, heights.top[j * heights.nx + i]);
  }
  return Math.min(low, heights.top[k]);
}
