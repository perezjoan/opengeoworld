/**
 * Heights of a place on a grid (`heights.json`): the ground, and the top of
 * whatever stands on it. Written in centimetres over y = 0, row by row.
 */
export interface HeightsFile {
  cell: number;
  /** World position of the first cell's centre. */
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  ground: number[];
  top: number[];
  topTrees?: number[];
}

export class Heights {
  readonly cell: number;
  readonly nx: number;
  readonly nz: number;
  readonly x0: number;
  readonly z0: number;
  /** Metres. */
  readonly ground: Float32Array;
  readonly top: Float32Array;
  readonly topTrees: Float32Array;
  /** The highest point of all. */
  readonly highest: number;

  constructor(file: HeightsFile) {
    const n = file.nx * file.nz;
    if (!(file.cell > 0) || !(n > 0) || file.ground?.length !== n || file.top?.length !== n)
      throw new Error("Not a heights file: cell, nx, nz, ground and top have to fit together.");
    this.cell = file.cell;
    this.nx = file.nx;
    this.nz = file.nz;
    this.x0 = file.x0;
    this.z0 = file.z0;
    const metres = (list: number[]) => Float32Array.from(list, (v) => v / 100);
    this.ground = metres(file.ground);
    this.top = metres(file.top);
    this.topTrees = file.topTrees?.length === n ? metres(file.topTrees) : this.top;
    let highest = -Infinity;
    for (const v of this.topTrees) highest = Math.max(highest, v);
    for (const v of this.top) highest = Math.max(highest, v);
    this.highest = highest;
  }

  /** Height of the ground (m over y = 0), smooth between the cells; null outside the grid. */
  groundAt(x: number, z: number): number | null {
    const fx = (x - this.x0) / this.cell;
    const fz = (z - this.z0) / this.cell;
    if (!(fx >= -0.5 && fz >= -0.5 && fx <= this.nx - 0.5 && fz <= this.nz - 0.5)) return null;
    const cx = Math.max(0, Math.min(this.nx - 1, fx));
    const cz = Math.max(0, Math.min(this.nz - 1, fz));
    const i = Math.min(this.nx - 2, Math.floor(cx)) || 0;
    const j = Math.min(this.nz - 2, Math.floor(cz)) || 0;
    const [i0, j0] = [Math.max(0, i), Math.max(0, j)];
    const [i1, j1] = [Math.min(this.nx - 1, i0 + 1), Math.min(this.nz - 1, j0 + 1)];
    const [tx, tz] = [cx - i0, cz - j0];
    const g = (a: number, b: number) => this.ground[b * this.nx + a];
    return (g(i0, j0) * (1 - tx) + g(i1, j0) * tx) * (1 - tz) + (g(i0, j1) * (1 - tx) + g(i1, j1) * tx) * tz;
  }

  /** Whether the sun reaches a point. `to` is the unit vector towards the sun. */
  isLit(x: number, y: number, z: number, to: { x: number; y: number; z: number }, trees = true): boolean {
    if (to.y <= 0) return false;
    const top = trees ? this.topTrees : this.top;
    const flat = Math.hypot(to.x, to.z);
    if (flat < 1e-6) return true;
    const step = this.cell * 0.75;
    const dx = (to.x / flat) * step;
    const dz = (to.z / flat) * step;
    const dy = (to.y / flat) * step;
    let px = (x - this.x0) / this.cell + 0.5;
    let pz = (z - this.z0) / this.cell + 0.5;
    const sx = dx / this.cell;
    const sz = dz / this.cell;
    let py = y;
    for (;;) {
      px += sx;
      pz += sz;
      py += dy;
      if (py > this.highest || px < 0 || pz < 0 || px >= this.nx || pz >= this.nz) return true;
      if (top[Math.floor(pz) * this.nx + Math.floor(px)] > py) return false;
    }
  }
}
