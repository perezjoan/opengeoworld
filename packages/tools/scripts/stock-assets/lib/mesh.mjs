// Low-poly mesh building with flat shading. Colours are "slots": one cell each of a small palette
// picture, so a whole model is one mesh with one material (one draw call).

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

/** A point of a ring of a squared circle: k = 2 is a circle, higher is closer to a box. */
export const squared = (k) => (u, w, a, r1, r2) => {
  const c = Math.cos(a), s = Math.sin(a);
  const m = (Math.abs(c) ** k + Math.abs(s) ** k) ** (-1 / k);
  return [c * m * r1, s * m * r2];
};

export class Mesh {
  constructor() {
    /** @type {{slot:string, a:any, b:any, c:any, inside:number[]}[]} */
    this.tris = [];
    this.xf = null;
  }

  vert(p, skin) {
    return { p: this.xf ? this.xf(p) : p, skin };
  }

  /** `inside` is any point behind the face: triangles are turned to look away from it. */
  tri(slot, a, b, c, inside) {
    this.tris.push({ slot, a, b, c, inside: this.xf ? this.xf(inside) : inside });
  }

  quad(slot, a, b, c, d, inside) {
    this.tri(slot, a, b, c, inside);
    this.tri(slot, a, c, d, inside);
  }

  /** Every point made inside `fn` goes through `xf` (move, turn, bend...). */
  with(xf, fn) {
    const before = this.xf;
    this.xf = before ? (p) => before(xf(p)) : xf;
    fn();
    this.xf = before;
  }

  /**
   * Rings of `n` points joined together. axis 'y' (rings lie in XZ), 'x' (in YZ), 'z' (in XY).
   * ring: { c:[x,y,z], r1, r2, skin, shape?, slot? }; skin may be a function of the point.
   */
  loft(slot, axis, rings, n, { capStart = true, capEnd = true, phase = 0, keep = null, shape = null, arc = null } = {}) {
    const pts = rings.map((r) => {
      const out = [];
      const count = arc ? n + 1 : n;
      for (let i = 0; i < count; i++) {
        const a = arc ? lerp(arc[0], arc[1], i / n) : phase + (i / n) * TAU;
        let u = Math.cos(a) * r.r1, w = Math.sin(a) * r.r2;
        const f = r.shape || shape;
        if (f) [u, w] = f(u, w, a, r.r1, r.r2);
        const p = axis === "y" ? [r.c[0] + u, r.c[1] + (r.tilt ? w * r.tilt : 0), r.c[2] + w]
          : axis === "x" ? [r.c[0], r.c[1] + u, r.c[2] + w]
            : [r.c[0] + u, r.c[1] + w, r.c[2]];
        out.push(this.vert(p, typeof r.skin === "function" ? r.skin(p) : r.skin));
      }
      return out;
    });
    for (let k = 0; k < rings.length - 1; k++) {
      const inside = rings[k].c.map((x, i) => (x + rings[k + 1].c[i]) / 2);
      for (let i = 0; i < n; i++) {
        const j = arc ? i + 1 : (i + 1) % n;
        if (keep && !keep(k, i)) continue;
        this.quad(rings[k].slot || slot, pts[k][i], pts[k][j], pts[k + 1][j], pts[k + 1][i], inside);
      }
    }
    const cap = (k, dir) => {
      const r = rings[k], nb = rings[k + dir] || r;
      const center = this.vert(r.c, typeof r.skin === "function" ? r.skin(r.c) : r.skin);
      const inside = r.c.map((x, i) => lerp(x, nb.c[i], 0.5));
      for (let i = 0; i < n; i++) this.tri(r.slot || slot, center, pts[k][i], pts[k][(i + 1) % n], inside);
    };
    if (capStart && !arc) cap(0, 1);
    if (capEnd && !arc) cap(rings.length - 1, -1);
  }

  /** A band standing off a body: outer wall, top and bottom edges, seen from outside. `arc` in radians (0 = +X, PI/2 = +Z). */
  band(slot, y0, y1, c, r1, r2, thick, n, skin, { arc = null, shape = null } = {}) {
    const range = arc || [0, TAU];
    const at = (i, r, y) => {
      const a = lerp(range[0], range[1], i / n);
      let u = Math.cos(a) * (r1 + r), w = Math.sin(a) * (r2 + r);
      if (shape) [u, w] = shape(u, w, a, r1 + r, r2 + r);
      return this.vert([c[0] + u, y, c[1] + w], skin);
    };
    const mid = [c[0], (y0 + y1) / 2, c[1]];
    for (let i = 0; i < n; i++) {
      const o = [at(i, thick, y0), at(i + 1, thick, y0), at(i + 1, thick, y1), at(i, thick, y1)];
      const s = [at(i, 0, y0), at(i + 1, 0, y0), at(i + 1, 0, y1), at(i, 0, y1)];
      this.quad(slot, ...o, mid);
      this.quad(slot, o[0], o[1], s[1], s[0], [mid[0], y1, mid[2]]);
      this.quad(slot, o[3], o[2], s[2], s[3], [mid[0], y0, mid[2]]);
      if (arc && i === 0) this.quad(slot, o[0], o[3], s[3], s[0], at(1, thick / 2, mid[1]).p);
      if (arc && i === n - 1) this.quad(slot, o[1], o[2], s[2], s[1], at(n - 1, thick / 2, mid[1]).p);
    }
  }

  /** Low-poly ellipsoid, with optional shaping and face filter. */
  ellipsoid(slot, c, r, seg, rows, skin, { shape, keep } = {}) {
    const grid = [];
    for (let j = 0; j <= rows; j++) {
      const th = (j / rows) * Math.PI;
      const row = [];
      for (let i = 0; i < seg; i++) {
        const ph = (i / seg) * TAU;
        let p = [Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph)];
        if (shape) p = shape(p);
        row.push([c[0] + p[0] * r[0], c[1] + p[1] * r[1], c[2] + p[2] * r[2]]);
      }
      grid.push(row);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
      const q = [grid[j][i], grid[j][(i + 1) % seg], grid[j + 1][(i + 1) % seg], grid[j + 1][i]];
      const cen = [0, 1, 2].map((k) => (q[0][k] + q[2][k]) / 2);
      const s = typeof slot === "function" ? slot(cen) : slot;
      if (!s || (keep && !keep(cen))) continue;
      const v = q.map((p) => this.vert(p, skin));
      if (j !== 0) this.tri(s, v[0], v[1], v[2], c);
      if (j !== rows - 1) this.tri(s, v[0], v[2], v[3], c);
    }
  }

  /** A box from two corners; `taper` pulls the far end in (x and z) towards the middle, 0 = none. */
  box(slot, min, max, skin, { taperTop = 0, taperBottom = 0, bevel = 0 } = {}) {
    const lo = min.map((v, i) => Math.min(v, max[i])), hi = min.map((v, i) => Math.max(v, max[i]));
    const c = lo.map((v, i) => (v + hi[i]) / 2);
    const P = (x, y, z) => {
      const t = y ? taperTop : taperBottom;
      return [lerp(x ? hi[0] : lo[0], c[0], t), y ? hi[1] : lo[1], lerp(z ? hi[2] : lo[2], c[2], t)];
    };
    if (bevel) {
      // Eight-sided outline: a box with cut vertical edges.
      const ring = (y) => {
        const a = P(0, y, 0), b = P(1, y, 1);
        return [[a[0] + bevel, a[2]], [b[0] - bevel, a[2]], [b[0], a[2] + bevel], [b[0], b[2] - bevel], [b[0] - bevel, b[2]], [a[0] + bevel, b[2]], [a[0], b[2] - bevel], [a[0], a[2] + bevel]]
          .map(([x, z]) => this.vert([x, y ? hi[1] : lo[1], z], skin));
      };
      const b = ring(0), t = ring(1);
      for (let i = 0; i < 8; i++) this.quad(slot, b[i], b[(i + 1) % 8], t[(i + 1) % 8], t[i], c);
      for (const r of [b, t]) for (let i = 1; i < 7; i++) this.tri(slot, r[0], r[i], r[i + 1], c);
      return;
    }
    const p = [P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0), P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)].map((q) => this.vert(q, skin));
    for (const f of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 4, 7, 3], [1, 5, 6, 2], [3, 2, 6, 7], [0, 1, 5, 4]]) this.quad(slot, ...f.map((i) => p[i]), c);
  }

  /** Flat-shaded, oriented triangles: { slot, p:[3 points], n, skins }. */
  faces() {
    const out = [];
    for (const t of this.tris) {
      let { a, b, c } = t;
      let n = cross(sub(b.p, a.p), sub(c.p, a.p));
      const cen = [0, 1, 2].map((k) => (a.p[k] + b.p[k] + c.p[k]) / 3);
      if (dot(n, sub(cen, t.inside)) < 0) { [b, c] = [c, b]; n = n.map((x) => -x); }
      const len = Math.hypot(...n);
      if (len < 1e-10) continue;
      out.push({ slot: t.slot, v: [a, b, c], n: n.map((x) => x / len) });
    }
    return out;
  }
}
