// Buildings from Overture Maps (option): OpenStreetMap merged with the machine-learned footprints of
// Google Open Buildings and Microsoft ML Buildings (and a few national datasets), worldwide, with
// OSM's heights, floor counts and roof tags where it has them. Where OSM is incomplete (most of
// Asia, Africa, Latin America) this has several times more buildings.
//
// Read straight from the PMTiles archive Overture publishes with each release (one ~180 GB file on
// its public S3 bucket, CORS open, range requests): the header, a directory or two and the zoom-14
// tiles under the place, a few hundred KB to a few MB. Overture says these tiles are meant for
// looking at the data, with no promise of availability or stable layers: the build falls back to
// the OpenStreetMap vector tiles when they fail. The release is found in Overture's STAC catalog.
import { decodeTile, polygons, clipRing, ringArea } from './vectortiles.js';

const STAC = 'https://stac.overturemaps.org/catalog.json';
const TILES = (release) => `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${release}/buildings.pmtiles`;
const Z = 14;
export const OVERTURE_ATTRIBUTION = 'Overture Maps Foundation buildings (ODbL): © OpenStreetMap contributors, Google Open Buildings, Microsoft ML Buildings and others (docs.overturemaps.org/attribution)';

let archive = null; // { url, header, root } for this visit

async function range(url, offset, length) {
  const r = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, signal: AbortSignal.timeout(30000) });
  if (r.status !== 206) { r.body?.cancel(); throw new Error(r.ok ? 'Overture: no range requests' : `Overture: HTTP ${r.status}`); }
  return new Uint8Array(await r.arrayBuffer());
}
const gunzip = async (b) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

/** PMTiles v3 directory → [{ id, run, off, len }] (varint columns, offsets delta-coded). */
function readDirectory(b) {
  let p = 0;
  const v = () => { let r = 0, s = 0, x; do { x = b[p++]; r += (x & 0x7f) * 2 ** s; s += 7; } while (x & 0x80); return r; };
  const n = v(), e = Array.from({ length: n }, () => ({}));
  let last = 0;
  for (const x of e) { last += v(); x.id = last; }
  for (const x of e) x.run = v();
  for (const x of e) x.len = v();
  for (let i = 0; i < n; i++) { const o = v(); e[i].off = o === 0 && i > 0 ? e[i - 1].off + e[i - 1].len : o - 1; }
  return e;
}

/** Tile id along the Hilbert curve, as PMTiles numbers tiles. */
function tileId(z, x, y) {
  let acc = 0;
  for (let t = 0; t < z; t++) acc += 4 ** t;
  let d = 0;
  for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } [x, y] = [y, x]; }
  }
  return acc + d;
}

async function openArchive() {
  if (archive) return archive;
  const cat = await fetch(STAC, { signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Overture catalog: HTTP ${r.status}`))));
  if (!cat.latest) throw new Error('Overture catalog: no latest release');
  const url = TILES(cat.latest);
  const h = await range(url, 0, 16384), dv = new DataView(h.buffer);
  const u64 = (o) => Number(dv.getBigUint64(o, true));
  if (h[7] !== 3 || String.fromCharCode(...h.subarray(0, 7)) !== 'PMTiles') throw new Error('Overture: not a PMTiles v3 archive');
  const header = { rootOff: u64(8), rootLen: u64(16), leafOff: u64(40), dataOff: u64(56), internalGzip: h[97] === 2, tileGzip: h[98] === 2, maxZoom: h[101] };
  const rootBytes = header.rootOff + header.rootLen <= h.length ? h.subarray(header.rootOff, header.rootOff + header.rootLen) : await range(url, header.rootOff, header.rootLen);
  const root = readDirectory(header.internalGzip ? await gunzip(rootBytes) : rootBytes);
  archive = { url, release: cat.latest, header, root, leaves: new Map() };
  return archive;
}

async function tileBytes(a, z, x, y) {
  const id = tileId(z, x, y);
  let dir = a.root;
  for (let depth = 0; depth < 4; depth++) {
    let lo = 0, hi = dir.length - 1, f = null;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (dir[m].id <= id) { f = dir[m]; lo = m + 1; } else hi = m - 1; }
    if (!f) return null;
    if (f.run === 0) { // a leaf directory
      const key = f.off;
      if (!a.leaves.has(key)) a.leaves.set(key, range(a.url, a.header.leafOff + f.off, f.len).then((b) => (a.header.internalGzip ? gunzip(b) : b)).then(readDirectory));
      dir = await a.leaves.get(key);
      continue;
    }
    if (id - f.id >= f.run) return null;
    let b = await range(a.url, a.header.dataOff + f.off, f.len);
    if (a.header.tileGzip || (b[0] === 0x1f && b[1] === 0x8b)) b = await gunzip(b);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  }
  return null;
}

const lon2x = (lon) => ((lon + 180) / 360) * 2 ** Z;
const lat2y = (lat) => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** Z;
const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

/**
 * Buildings around (lat, lon) in the shape the other fetchers use ({ outer, holes, height,
 * minHeight, floors, roofShape, roofRise, heightIsTotal, heightSource, heightDefault, tags }),
 * plus .sources: how many outlines each dataset drew, and .release.
 */
export async function fetchBuildingsOverture(lat, lon, radius) {
  const a = await openArchive();
  const d = (radius * 1.15) / 111320, dl = d / Math.cos((lat * Math.PI) / 180);
  const x0 = Math.floor(lon2x(lon - dl)), x1 = Math.floor(lon2x(lon + dl));
  const y0 = Math.floor(lat2y(lat + d)), y1 = Math.floor(lat2y(lat - d));
  const out = [], sources = {};
  const jobs = [];
  for (let tx = x0; tx <= x1; tx++) for (let ty = y0; ty <= y1; ty++) jobs.push(tileBytes(a, Z, tx, ty).then((buf) => ({ tx, ty, buf })));
  for (const { tx, ty, buf } of await Promise.all(jobs)) {
    if (!buf) continue;
    const layers = decodeTile(buf, ['building', 'building_part']);
    for (const name of ['building', 'building_part']) {
      const L = layers[name];
      if (!L) continue;
      const E = L.extent;
      const ll = (p) => {
        const q = [(Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + p[1] / E)) / 2 ** Z))) * 180) / Math.PI, ((tx + p[0] / E) / 2 ** Z) * 360 - 180];
        if (p.seam) q.seam = true;
        return q;
      };
      for (const f of L.features) {
        const pr = f.props;
        if (f.type !== 3 || pr.is_underground || (name === 'building' && pr.has_parts)) continue; // the parts stand for it
        const h = num(pr.height), floors = num(pr.num_floors), min = num(pr.min_height) || (num(pr.min_floor) ? num(pr.min_floor) * 3 : 0);
        const height = h || (floors ? floors * 3 + 1 : 5);
        if (height - min < 0.5) continue;
        const shape = String(pr.roof_shape || '').toLowerCase(), rh = num(pr.roof_height);
        const tags = { building: pr.class || (pr.subtype && pr.subtype !== 'residential' ? pr.subtype : 'yes') };
        if (pr.roof_material) tags['roof:material'] = pr.roof_material;
        if (pr.roof_color) tags['roof:colour'] = pr.roof_color;
        if (pr.facade_color) tags['building:colour'] = pr.facade_color;
        if (pr.facade_material) tags['building:material'] = pr.facade_material;
        if (pr.roof_orientation) tags['roof:orientation'] = pr.roof_orientation;
        if (shape) tags['roof:shape'] = shape;
        const src = pr['@geometry_source'] || 'Overture';
        for (const p of polygons(f.geom)) {
          const ring = clipRing(p.outer, E);
          if (ring.length < 3 || Math.abs(ringArea(ring)) < 1) continue;
          const holes = p.holes.map((r) => clipRing(r, E)).filter((r) => r.length >= 3).map((r) => r.map(ll));
          sources[src] = (sources[src] || 0) + 1;
          out.push({
            outer: ring.map(ll), holes, height: height - min, minHeight: min, floors,
            roofShape: shape || 'flat', roofRise: rh || (shape && shape !== 'flat' ? -1 : 0), heightIsTotal: h > 0,
            heightSource: h || floors ? 'mapped' : 'estimated', heightDefault: !h && !floors, outlineFrom: src, tags,
          });
        }
      }
    }
  }
  return Object.assign(out, { sources, release: a.release });
}
