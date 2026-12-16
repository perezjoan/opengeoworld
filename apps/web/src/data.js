// Data fetching: OSM buildings (Overpass) and elevation (AWS Terrain Tiles, Terrarium encoding).
import { inFrance, inSpain } from './geo.js';
// Everything is converted to a local metric frame centred on the picked point:
// east (m), north (m). Good enough for areas of a few km.

const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LON_EQ = 111320;

export function makeProjection(lat0, lon0) {
  const kx = M_PER_DEG_LON_EQ * Math.cos((lat0 * Math.PI) / 180);
  const ky = M_PER_DEG_LAT;
  return {
    lat0, lon0,
    toLocal: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky],
    toLatLon: (e, n) => [lat0 + n / ky, lon0 + e / kx],
  };
}

// ---------- Buildings ----------

// Public Overpass servers are often overloaded: query several at once, keep the first good
// answer and cancel the others.
// Public Overpass servers (all with worldwide data). They are raced with a staggered start (a new one
// every OVERPASS_STAGGER ms while nobody has answered), and a second, longer round is tried before
// giving up: busy servers often answer on the second try.
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
];
const OVERPASS_STAGGER = 1200;
const OVERPASS_ROUNDS = 2;
const OVERPASS_TIMEOUT_MS = 90000;

export async function fetchBuildings(lat, lon, radius, log) {
  const q = `[out:json][timeout:90];
(
  way["building"](around:${radius},${lat},${lon});
  relation["building"]["type"="multipolygon"](around:${radius},${lat},${lon});
  way["barrier"="city_wall"](around:${radius},${lat},${lon});
  way["historic"="city_walls"](around:${radius},${lat},${lon});
);
out geom;`;
  return parseBuildings(await overpass(q, log));
}

/**
 * Run an Overpass query: servers raced with a staggered start, first good answer wins; if none
 * answers within timeoutMs, a second round with 1.5× the time. Returns the elements (with .host).
 */
async function overpass(q, log, timeoutMs = OVERPASS_TIMEOUT_MS) {
  const why = [];
  for (let round = 1; round <= OVERPASS_ROUNDS; round++) {
    try {
      return await overpassRound(q, log, round === 1 ? timeoutMs : timeoutMs * 1.5, round);
    } catch (e) {
      why.push(e.message);
      if (round < OVERPASS_ROUNDS) await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw new Error(`No Overpass server answered (${OVERPASS.length} servers, ${OVERPASS_ROUNDS} rounds): ${why.join(' / ')}`);
}

async function overpassRound(q, log, timeoutMs, round) {
  const ctrl = OVERPASS.map(() => new AbortController());
  const timers = [setTimeout(() => ctrl.forEach((c) => c.abort()), timeoutMs)];
  let done = false;
  log(`Overpass: asking ${OVERPASS.length} servers${round > 1 ? ` (round ${round})` : ''}…`);
  try {
    const { elements, host } = await Promise.any(OVERPASS.map((url, i) => new Promise((resolve, reject) => {
      timers.push(setTimeout(async () => { // staggered start; skipped once someone answered
        if (done) return reject(new Error('not needed'));
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'data=' + encodeURIComponent(q),
            signal: ctrl[i].signal,
          });
          if (!res.ok) throw new Error(`${new URL(url).host}: HTTP ${res.status}`);
          const json = await res.json();
          if (json.remark && /error|timed out/i.test(json.remark)) throw new Error(`${new URL(url).host}: ${json.remark}`);
          done = true;
          ctrl.forEach((c, j) => j !== i && c.abort()); // winner: cancel the rest
          resolve({ elements: json.elements || [], host: new URL(url).host });
        } catch (e) { reject(e); }
      }, i * OVERPASS_STAGGER));
    })));
    log(`Overpass: answer from ${host}`);
    return Object.assign(elements, { host });
  } catch (e) {
    const list = e instanceof AggregateError ? e.errors.map((x) => x.name === 'AbortError' ? 'timeout' : x.message).filter((m) => m !== 'not needed') : [e.message];
    throw new Error(`round ${round}: ${[...new Set(list)].join('; ')}`);
  } finally {
    timers.forEach(clearTimeout);
  }
}

// IGN BD TOPO buildings (France only): measured heights, free, no key, fast.
// WFS 2.0 on the Géoplateforme, paged 5000 features at a time.
export async function fetchBuildingsIGN(lat, lon, radius, log) {
  const proj = makeProjection(lat, lon);
  const [latS, lonW] = proj.toLatLon(-radius, -radius);
  const [latN, lonE] = proj.toLatLon(radius, radius);
  const PAGE = 5000;
  const out = [];
  for (let start = 0; start < PAGE * 10; start += PAGE) {
    const url = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature'
      + '&TYPENAMES=BDTOPO_V3:batiment&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326'
      + `&BBOX=${latS},${lonW},${latN},${lonE},urn:ogc:def:crs:EPSG::4326&COUNT=${PAGE}&STARTINDEX=${start}`;
    log(`IGN BD TOPO: loading buildings${start ? ` (page ${start / PAGE + 1})` : ''}…`);
    const json = await fetchJson(url, { timeout: 60000 });
    for (const f of json.features || []) {
      const p = f.properties || {};
      const h = p.hauteur > 0 ? p.hauteur : p.nombre_d_etages > 0 ? p.nombre_d_etages * 3 + 1 : 7;
      const polys = f.geometry?.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry?.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      for (const poly of polys) {
        const [outer, ...holes] = poly.map((ring) => closeRing(ring.map(([x, y]) => [y, x])));
        // hauteur = eaves height; roof rise = highest - lowest roof point (> 15 m = data error)
        const rise = p.altitude_maximale_toit - p.altitude_minimale_toit;
        if (outer.length >= 4) out.push({
          outer, holes: holes.filter((r) => r.length >= 4), height: h, floors: p.nombre_d_etages > 0 ? p.nombre_d_etages : 0,
          heightSource: p.hauteur > 0 ? 'measured' : p.nombre_d_etages > 0 ? 'mapped' : 'estimated',
          roofShape: 'auto', roofRise: Number.isFinite(rise) && rise > 0 && rise < 15 ? rise : 0,
          tags: { usage: `${p.usage_1 || ''} ${p.usage_2 || ''}`.trim(), nature: p.nature, wallMat: p.materiaux_des_murs || '', roofMat: p.materiaux_de_la_toiture || '' },
        });
      }
    }
    if ((json.features || []).length < PAGE) break;
  }
  return out;
}

/**
 * GET JSON with retries: public services occasionally answer with an error page or, for IGN,
 * an unrelated monitoring page with a 200 status, which the browser then caches. Retries bypass
 * (and overwrite) the HTTP cache so one bad answer doesn't stick.
 */
async function fetchJson(url, { timeout = 45000, retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeout), cache: attempt ? 'reload' : 'default' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      return JSON.parse(text);
    } catch (e) {
      lastErr = e;
      if (e.name === 'TimeoutError' || attempt === retries) break;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw lastErr;
}

function closeRing(r) {
  const a = r[0], b = r[r.length - 1];
  return a && b && (a[0] !== b[0] || a[1] !== b[1]) ? [...r, a] : r;
}

// ---------- Nature: water and vegetation ----------
// Polygons come back as { outer: [[lat,lon]…], holes: [[[lat,lon]…]], kind }.

/** IGN BD TOPO (France): water surfaces and vegetation zones. */
export async function fetchNatureIGN(lat, lon, radius, log) {
  const proj = makeProjection(lat, lon);
  const [latS, lonW] = proj.toLatLon(-radius * 1.1, -radius * 1.1);
  const [latN, lonE] = proj.toLatLon(radius * 1.1, radius * 1.1);
  const layer = async (name) => {
    const url = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature'
      + `&TYPENAMES=BDTOPO_V3:${name}&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326`
      + `&BBOX=${latS},${lonW},${latN},${lonE},urn:ogc:def:crs:EPSG::4326&COUNT=3000`;
    const out = [];
    for (const f of (await fetchJson(url)).features || []) {
      const polys = f.geometry?.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry?.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      for (const poly of polys) {
        const [outer, ...holes] = poly.map((ring) => ring.map(([x, y]) => [y, x]));
        if (outer.length >= 4) out.push({ outer, holes, kind: f.properties?.nature || '' });
      }
    }
    return out;
  };
  log('IGN: water and vegetation…');
  const [water, vegetation] = await Promise.all([layer('surface_hydrographique'), layer('zone_de_vegetation')]);
  return { water, vegetation, trees: [], rows: [] };
}

// ---------- Roads ----------
// Road → { line: [[lat,lon]…], width (carriageway, m), lanes, kind: 'road'|'path', sides: {left,right}, bridge, tunnel }

/** IGN BD TOPO road segments (France): real carriageway width, lanes, bridge/tunnel, urban flag. */
export async function fetchRoadsIGN(lat, lon, radius, log) {
  const proj = makeProjection(lat, lon);
  const [latS, lonW] = proj.toLatLon(-radius * 1.1, -radius * 1.1);
  const [latN, lonE] = proj.toLatLon(radius * 1.1, radius * 1.1);
  const PAGE = 4000, out = [];
  log('IGN: roads…');
  for (let start = 0; start < PAGE * 6; start += PAGE) {
    const url = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature'
      + '&TYPENAMES=BDTOPO_V3:troncon_de_route&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326'
      + `&BBOX=${latS},${lonW},${latN},${lonE},urn:ogc:def:crs:EPSG::4326&COUNT=${PAGE}&STARTINDEX=${start}`;
    const json = await fetchJson(url, { timeout: 60000 });
    for (const f of json.features || []) {
      const p = f.properties || {};
      const nature = (p.nature || '').toLowerCase();
      if (/bac|liaison maritime|escalier/.test(nature)) continue;
      const path = /sentier|piste cyclable/.test(nature), track = /chemin|empierr/.test(nature);
      const lanes = p.nombre_de_voies > 0 ? p.nombre_de_voies : 0;
      const width = p.largeur_de_chaussee > 0 ? p.largeur_de_chaussee : lanes ? lanes * 3.2 : path ? 1.6 : track ? 3 : 5.5;
      const coords = f.geometry?.type === 'LineString' ? [f.geometry.coordinates] : f.geometry?.type === 'MultiLineString' ? f.geometry.coordinates : [];
      const urbanStreet = p.urbain === true && !path && !track && !/autorout|bretelle/.test(nature);
      // A dual carriageway is two one-way lines side by side: each gets a sidewalk on its outer side
      // only, i.e. on the right of the traffic (France drives on the right). The line is digitised
      // with the traffic ("Sens direct") or against it ("Sens inverse"). Elsewhere: both sides.
      const sens = (p.sens_de_circulation || '').toLowerCase();
      const dual = /2 chauss/.test(nature) && /sens (direct|inverse)/.test(sens);
      // cars (people and traffic in the world): how busy the road is (0 = none), direction, speed
      const access = (p.acces_vehicule_leger || '').toLowerCase();
      const traffic = path || track || /impossible/.test(access) ? 0
        : /restreint/.test(access) ? 0.15 : ({ 1: 1, 2: 1, 3: 0.8, 4: 0.55, 5: 0.3 })[p.importance] ?? 0.1;
      const oneway = /sens direct/.test(sens) ? 1 : /sens inverse/.test(sens) ? -1 : 0;
      const speed = Math.min(110, Math.max(15, p.vitesse_moyenne_vl || 30)) / 3.6;
      const sides = !urbanStreet ? { left: false, right: false }
        : dual ? (/inverse/.test(sens) ? { left: true, right: false } : { left: false, right: true })
        : { left: true, right: true };
      for (const c of coords) {
        out.push({
          line: c.map(([x, y]) => [y, x]), width: Math.max(1.2, width), lanes, kind: /piste cyclable/.test(nature) ? 'footway' : path || track ? 'path' : 'road',
          measuredWidth: p.largeur_de_chaussee > 0,
          sides, traffic, oneway, speed,
          bridge: String(p.position_par_rapport_au_sol) === '1', tunnel: String(p.position_par_rapport_au_sol).startsWith('-'),
        });
      }
    }
    if ((json.features || []).length < PAGE) break;
  }
  return out;
}

const OSM_ROAD_WIDTH = { motorway: 14, trunk: 12, primary: 10, secondary: 8, tertiary: 7, unclassified: 5.5, residential: 6, living_street: 5, service: 4, pedestrian: 6, track: 3, footway: 2, path: 1.6, cycleway: 2, steps: 0 };
// cars: how busy each road class is (0-1) and a plausible speed (m/s); shared with vectortiles.js
export const ROAD_TRAFFIC = { motorway: 1, trunk: 1, primary: 1, secondary: 0.85, tertiary: 0.7, unclassified: 0.35, residential: 0.4, minor: 0.4, living_street: 0.15, service: 0.12, track: 0 };
export const ROAD_SPEED = { motorway: 30, trunk: 22, primary: 13, secondary: 12, tertiary: 11, unclassified: 10, residential: 8, minor: 8, living_street: 4, service: 5 };
function osmRoad(el) {
  const t = el.tags || {};
  const hw = (t.highway || '').replace(/_link$/, '');
  if (!(hw in OSM_ROAD_WIDTH) || hw === 'steps' || !el.geometry) return null;
  const lanes = parseFloat(t.lanes) || 0;
  const width = parseFloat(t.width) || (lanes ? lanes * 3.2 : OSM_ROAD_WIDTH[hw]);
  const path = /footway|path|cycleway|track|pedestrian/.test(hw);
  const sw = (t.sidewalk || t['sidewalk:both'] || '').toLowerCase();
  const defaultSides = /primary|secondary|tertiary|residential|living_street|unclassified/.test(hw) && !sw;
  const ow = (t.oneway || '').toLowerCase();
  const oneway = ow === '-1' ? -1 : /^(yes|1|true)$/.test(ow) || t.junction === 'roundabout' || hw === 'motorway' ? 1 : 0;
  return {
    line: el.geometry.map((p) => [p.lat, p.lon]), width, lanes: lanes || (width >= 6 ? 2 : 1), kind: path ? 'path' : 'road',
    sides: { left: sw === 'both' || sw === 'left' || defaultSides, right: sw === 'both' || sw === 'right' || defaultSides },
    traffic: path ? 0 : ROAD_TRAFFIC[hw] ?? 0.3, oneway, speed: ROAD_SPEED[hw] ?? 8,
    bridge: t.bridge && t.bridge !== 'no', tunnel: t.tunnel && t.tunnel !== 'no',
  };
}

/**
 * OpenStreetMap (Overpass): individual trees, tree rows, parks/woods/grass, water areas and,
 * when `withRoads` (outside France, where IGN roads aren't available), the street network.
 */
/** A mapped tree's crown from its tags: palms by genus / species / taxon, conifers by leaf type (else undefined). */
const PALMS = /palm|arecaceae|cocos|roystonea|phoenix|washingtonia|elaeis|areca|livistona|sabal|trachycarpus|syagrus|butia|caryota|dypsis|chamaerops|wodyetia|bismarckia/;
export function treeKind(t = {}) {
  const names = `${t.genus || ''} ${t.species || ''} ${t.taxon || ''} ${t['species:en'] || ''} ${t['taxon:en'] || ''} ${t['genus:en'] || ''}`.toLowerCase();
  if (PALMS.test(names)) return 'palm';
  if (t.leaf_type === 'needleleaved') return 'conifer';
  return undefined;
}

/** Street trees from OpenStreetMap (single trees and tree rows): a small query, so busy servers answer. */
export async function fetchTreesOSM(lat, lon, radius, log = () => {}, timeoutMs = 20000) {
  const a = `(around:${Math.round(radius * 1.1)},${lat},${lon})`;
  const els = await overpass(`[out:json][timeout:30];(node["natural"="tree"]${a};way["natural"="tree_row"]${a};);out geom;`, log, timeoutMs);
  const trees = [], rows = [];
  for (const el of els) {
    if (el.type === 'node') trees.push([el.lat, el.lon, parseFloat(el.tags?.height) || 0, treeKind(el.tags)]);
    else if (el.geometry) rows.push(el.geometry.map((p) => [p.lat, p.lon]));
  }
  return { trees, rows, host: els.host };
}

export async function fetchNatureOSM(lat, lon, radius, log, timeoutMs = 45000, withRoads = false) {
  const a = `(around:${Math.round(radius * 1.1)},${lat},${lon})`;
  const q = `[out:json][timeout:60];
(
  ${withRoads ? `way["highway"]${a};` : ''}
  node["natural"="tree"]${a};
  way["natural"="tree_row"]${a};
  way["leisure"~"^(park|garden)$"]${a};
  way["landuse"~"^(forest|grass|meadow|village_green|recreation_ground)$"]${a};
  way["natural"~"^(wood|scrub|water)$"]${a};
  way["waterway"="riverbank"]${a};
  relation["natural"~"^(water|wood)$"]${a};
  relation["landuse"="forest"]${a};
  relation["leisure"="park"]${a};
);
out geom;`;
  const elements = await overpass(q, log, timeoutMs);
  const trees = [], rows = [], water = [], vegetation = [], roads = [];
  for (const el of elements) {
    const t = el.tags || {};
    if (el.type === 'node') { trees.push([el.lat, el.lon, parseFloat(t.height) || 0, treeKind(t)]); continue; }
    if (t.highway) { const r = osmRoad(el); if (r) roads.push(r); continue; }
    const kind = t.natural === 'water' || t.waterway === 'riverbank' ? 'water'
      : t.natural === 'tree_row' ? 'row'
        : t.leisure === 'park' || t.leisure === 'garden' ? 'park'
          : t.landuse === 'forest' || t.natural === 'wood' ? 'wood'
            : t.natural === 'scrub' ? 'scrub' : 'grass';
    if (kind === 'row') { if (el.geometry) rows.push(el.geometry.map((p) => [p.lat, p.lon])); continue; }
    const polys = el.type === 'way'
      ? (el.geometry && isClosed(el.geometry.map((p) => [p.lat, p.lon])) ? [{ outer: el.geometry.map((p) => [p.lat, p.lon]), holes: [] }] : [])
      : relationPolygons(el);
    for (const p of polys) (kind === 'water' ? water : vegetation).push({ ...p, kind });
  }
  return { water, vegetation, trees, rows, roads };
}

/** Multipolygon relation → polygons, stitching member ways end to end into closed rings. */
function relationPolygons(rel) {
  const ways = { outer: [], inner: [] };
  for (const m of rel.members || []) {
    if (m.type === 'way' && m.geometry) (m.role === 'inner' ? ways.inner : ways.outer).push(m.geometry.map((p) => [p.lat, p.lon]));
  }
  const stitch = (parts) => {
    const rings = [], open = parts.map((p) => [...p]);
    const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
    while (open.length) {
      let ring = open.shift();
      let grew = true;
      while (!same(ring[0], ring[ring.length - 1]) && grew) {
        grew = false;
        for (let i = 0; i < open.length; i++) {
          const w = open[i], end = ring[ring.length - 1];
          if (same(w[0], end)) ring = ring.concat(w.slice(1));
          else if (same(w[w.length - 1], end)) ring = ring.concat([...w].reverse().slice(1));
          else if (same(w[w.length - 1], ring[0])) ring = w.concat(ring.slice(1));
          else if (same(w[0], ring[0])) ring = [...w].reverse().concat(ring.slice(1));
          else continue;
          open.splice(i, 1); grew = true; break;
        }
      }
      if (ring.length >= 4 && same(ring[0], ring[ring.length - 1])) rings.push(ring);
    }
    return rings;
  };
  const outers = stitch(ways.outer), inners = stitch(ways.inner);
  // each inner ring goes to the outer that contains its first point
  const inside = (pt, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { if ((r[i][0] > pt[0]) !== (r[j][0] > pt[0]) && pt[1] < ((r[j][1] - r[i][1]) * (pt[0] - r[i][0])) / (r[j][0] - r[i][0]) + r[i][1]) c = !c; } return c; };
  return outers.map((o) => ({ outer: o, holes: inners.filter((h) => inside(h[0], o)) }));
}

// -> [{ outer: [[lat,lon]...], holes: [[[lat,lon]...]], height, tags }]
function parseBuildings(elements) {
  const out = [];
  for (const el of elements) {
    const tags = el.tags || {};
    if (!tags.building && el.type === 'way' && el.geometry) { out.push(...cityWall(el)); continue; }
    if (el.type === 'way' && el.geometry) {
      const ring = el.geometry.map((p) => [p.lat, p.lon]);
      if (isClosed(ring)) out.push({ outer: ring, holes: [], height: heightOf(tags), heightSource: heightSourceOf(tags), heightDefault: heightSourceOf(tags) === 'estimated', floors: parseFloat(tags["building:levels"]) || 0, ...osmRoof(tags), tags });
    } else if (el.type === 'relation' && el.members) {
      // Prototype: only members that are closed rings on their own (no ring stitching).
      const outers = [], inners = [];
      for (const m of el.members) {
        if (m.type !== 'way' || !m.geometry) continue;
        const ring = m.geometry.map((p) => [p.lat, p.lon]);
        if (!isClosed(ring)) continue;
        (m.role === 'inner' ? inners : outers).push(ring);
      }
      // Attach all inners to the first outer (crude but fine for a prototype).
      outers.forEach((o, i) => out.push({ outer: o, holes: i === 0 ? inners : [], height: heightOf(tags), heightSource: heightSourceOf(tags), heightDefault: heightSourceOf(tags) === 'estimated', floors: parseFloat(tags["building:levels"]) || 0, ...osmRoof(tags), tags }));
    }
  }
  return out;
}

/**
 * A city wall (barrier=city_wall, historic=city_walls) as a building tagged 'city_wall': an area
 * (closed and area=yes: bastions, gates) as it is drawn, a line as a band `width` metres wide (3 m
 * when not mapped), both 6 m high unless mapped. Returns [] or [building].
 */
function cityWall(el) {
  const t = el.tags || {}, line = el.geometry.map((p) => [p.lat, p.lon]);
  if (line.length < 2) return [];
  const h = parseFloat(t.height);
  const base = { holes: [], height: h > 0 ? h : 6, heightSource: h > 0 ? 'mapped' : 'estimated', floors: 0, roofShape: 'flat', roofRise: 0,
    tags: { ...t, building: 'city_wall', 'building:material': t.material || t['wall:material'] || '' } };
  if (isClosed(line) && t.area === 'yes') return [{ ...base, outer: line }];
  // offset the line by half the width on each side (mitred, in a local metric frame)
  const half = (parseFloat(t.width) > 0 ? parseFloat(t.width) : 3) / 2;
  const kx = M_PER_DEG_LON_EQ * Math.cos((line[0][0] * Math.PI) / 180), ky = M_PER_DEG_LAT;
  const P = line.map(([la, lo]) => [lo * kx, la * ky]);
  const side = (s) => P.map((p, i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    const n0 = i > 0 ? norm(p[0] - a[0], p[1] - a[1]) : null, n1 = i < P.length - 1 ? norm(b[0] - p[0], b[1] - p[1]) : null;
    let nx = (n0 ? -n0[1] : 0) + (n1 ? -n1[1] : 0), ny = (n0 ? n0[0] : 0) + (n1 ? n1[0] : 0);
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    const d = n0 && n1 ? half / Math.max(0.5, nx * -n1[1] + ny * n1[0]) : half; // mitre, capped
    return [(p[1] + s * ny * d) / ky, (p[0] + s * nx * d) / kx];
  });
  const left = side(1), right = side(-1).reverse();
  return [{ ...base, outer: [...left, ...right, left[0]] }];
}
const norm = (x, y) => { const l = Math.hypot(x, y); return l > 1e-9 ? [x / l, y / l] : null; };

function isClosed(r) {
  if (r.length < 4) return false;
  const a = r[0], b = r[r.length - 1];
  return a[0] === b[0] && a[1] === b[1];
}

/** OSM roof tags → { roofShape, roofRise (-1 = shape known, height not), heightIsTotal } */
function osmRoof(tags) {
  const shape = (tags['roof:shape'] || '').toLowerCase();
  const rh = parseFloat(tags['roof:height']), rl = parseFloat(tags['roof:levels']);
  const rise = rh > 0 ? rh : rl > 0 ? rl * 2.6 : shape && shape !== 'flat' ? -1 : 0;
  // OSM `height` includes the roof; a height derived from building:levels doesn't.
  return { roofShape: shape || 'flat', roofRise: rise, heightIsTotal: parseFloat(tags.height) > 0 };
}

function heightOf(tags) {
  const h = parseFloat(tags.height);
  if (Number.isFinite(h) && h > 0) return h;
  const lv = parseFloat(tags['building:levels']);
  if (Number.isFinite(lv) && lv > 0) return lv * 3 + 1;
  return 7; // default: ~2 floors
}
const heightSourceOf = (tags) => (parseFloat(tags.height) > 0 || parseFloat(tags['building:levels']) > 0 ? 'mapped' : 'estimated');

// ---------- Elevation ----------

const TERRARIUM = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

const lon2x = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};

// A tile that never answers must not hold the build forever: give up after `ms`.
function loadImage(url, ms = 20000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => { img.src = ''; reject(new Error('tile timed out: ' + url)); }, ms);
    img.crossOrigin = 'anonymous';
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); reject(new Error('tile failed: ' + url)); };
    img.src = url;
  });
}

// ---------- National elevation models (sharper than the worldwide tiles) ----------

/** Minimal GeoTIFF reader: uncompressed float32, strips or tiles (what ArcGIS exportImage returns). */
function readFloatTiff(buf) {
  const dv = new DataView(buf), le = dv.getUint16(0) === 0x4949;
  const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le);
  const ifd = u32(4), n = u16(ifd), tags = {};
  for (let i = 0; i < n; i++) {
    const o = ifd + 2 + i * 12, tag = u16(o), type = u16(o + 2), count = u32(o + 4);
    if (type !== 3 && type !== 4) continue; // only SHORT / LONG tags are needed
    const size = type === 3 ? 2 : 4;
    const at = count * size <= 4 ? o + 8 : u32(o + 8);
    tags[tag] = Array.from({ length: count }, (_, k) => (type === 3 ? u16(at + k * 2) : u32(at + k * 4)));
  }
  const W = tags[256][0], H = tags[257][0];
  if ((tags[259]?.[0] ?? 1) !== 1 || tags[258]?.[0] !== 32 || (tags[339]?.[0] ?? 1) !== 3) throw new Error('GeoTIFF: not uncompressed float32');
  const out = new Float32Array(W * H);
  const f32 = (o) => dv.getFloat32(o, le);
  if (tags[322]) { // tiled
    const tw = tags[322][0], th = tags[323][0], across = Math.ceil(W / tw);
    tags[324].forEach((off, t) => {
      const tx = (t % across) * tw, ty = Math.floor(t / across) * th;
      for (let y = 0; y < th && ty + y < H; y++) for (let x = 0; x < tw && tx + x < W; x++) out[(ty + y) * W + tx + x] = f32(off + (y * tw + x) * 4);
    });
  } else { // strips
    const rows = tags[278]?.[0] ?? H;
    tags[273].forEach((off, s) => {
      for (let y = 0; y < rows && s * rows + y < H; y++) for (let x = 0; x < W; x++) out[(s * rows + y) * W + x] = f32(off + (y * W + x) * 4);
    });
  }
  return { W, H, data: out };
}

/** Bilinear sampler over a W×H grid covering [lonW, lonE] × [latS, latN] (pixel centres). */
function gridSampler(h, W, H, lonW, lonE, latS, latN) {
  const at = (i, j) => h[Math.min(H - 1, Math.max(0, j)) * W + Math.min(W - 1, Math.max(0, i))];
  return (lat, lon) => {
    const gx = ((lon - lonW) / (lonE - lonW)) * W - 0.5, gy = ((latN - lat) / (latN - latS)) * H - 0.5;
    const i = Math.floor(gx), j = Math.floor(gy), ax = gx - i, ay = gy - j;
    return (at(i, j) * (1 - ax) + at(i + 1, j) * ax) * (1 - ay) + (at(i, j + 1) * (1 - ax) + at(i + 1, j + 1) * ax) * ay;
  };
}

// United States (incl. Alaska, Hawaii, Puerto Rico): rough boxes for USGS 3DEP (it answers no-data outside)
const US_BOXES = [[24.4, -125, 49.5, -66.8], [51, -180, 71.5, -129], [18.8, -160.4, 22.4, -154.7], [17.8, -67.4, 18.6, -65.2]];
export const inUS = (lat, lon) => US_BOXES.some(([a, b, c, d]) => lat >= a && lat <= c && lon >= b && lon <= d);
export const inJapan = (lat, lon) => lat >= 24 && lat <= 45.6 && lon >= 122.9 && lon <= 146
  && !(lat >= 33 && lat <= 43 && lon <= 129.6) && !(lat >= 35.5 && lat <= 43 && lon <= 131); // not Korea

/**
 * United States: USGS 3DEP, the best model available at each spot (1 m lidar in most of the
 * country, 10 m elsewhere), as one float32 GeoTIFF from the public ImageServer (no key).
 */
export async function fetchElevationUSGS(proj, radius, log) {
  const half = radius * 1.25;
  const [latN, lonW] = proj.toLatLon(-half, half);
  const [latS, lonE] = proj.toLatLon(half, -half);
  const W = Math.min(1024, Math.max(256, Math.ceil((2 * half) / 1.5)));
  // EPSG:4326 in and out: the grid is regular in lat/lon, as the sampler expects
  const url = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage'
    + `?bbox=${lonW},${latS},${lonE},${latN}&bboxSR=4326&imageSR=4326&size=${W},${W}&format=tiff&pixelType=F32`
    + '&interpolation=RSP_BilinearInterpolation&compression=None&f=image';
  log('Elevation: USGS 3DEP…');
  const r = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!r.ok || !/tiff/.test(r.headers.get('content-type') || '')) throw new Error(`USGS 3DEP: HTTP ${r.status}`);
  const { W: w, H: hgt, data } = readFloatTiff(await r.arrayBuffer());
  for (let i = 0; i < data.length; i++) if (!(data[i] > -500 && data[i] < 9000)) data[i] = NaN;
  const filled = await fillNoData(data, w, hgt, lonW, lonE, latS, latN, proj, half, 'USGS 3DEP');
  return Object.assign(gridSampler(data, w, hgt, lonW, lonE, latS, latN), { filled });
}

const fillHoles = (h, value) => { for (let i = 0; i < h.length; i++) if (Number.isNaN(h[i])) h[i] = value; };

/**
 * National models stop at the coast and at the border: their no-data (NaN in h, a W×H grid over
 * [lonW, lonE] × [latS, latN], `half` metres each side of the centre) is the sea or a neighbouring
 * country. The worldwide tiles tell which: no-data where they are at sea level or below is the sea,
 * and so is no-data within 60 m of it (the coarse model blurs a cliff foot out over the water); it
 * is set to 0. Any other no-data is land outside the national coverage, filled from the tiles.
 * Throws when that land is more than 30 % of the area (the place is mostly abroad: the worldwide
 * tiles alone are more even). Returns true when some land was filled from the tiles.
 */
async function fillNoData(h, W, H, lonW, lonE, latS, latN, proj, half, name) {
  let missing = 0;
  for (let k = 0; k < h.length; k++) if (Number.isNaN(h[k])) missing++;
  if (!missing) return false;
  // the tiles cover radius × 1.2 around the centre: ask for a little more than the grid
  const coarse = await fetchElevation(proj, (half * 1.05) / 1.2, () => {}).catch(() => null);
  if (!coarse) { // no tiles: no-data is taken for the sea, unless it is most of the area
    if (missing > h.length * 0.3) throw new Error(`${name}: outside coverage`);
    fillHoles(h, 0);
    return false;
  }
  const SEA = 1, LAND = 2, cls = new Uint8Array(h.length), hc = new Float32Array(h.length);
  for (let j = 0; j < H; j++) {
    const lat = latN - ((j + 0.5) / H) * (latN - latS);
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      if (!Number.isNaN(h[k])) continue;
      hc[k] = coarse(lat, lonW + ((i + 0.5) / W) * (lonE - lonW));
      cls[k] = hc[k] <= 2 ? SEA : LAND;
    }
  }
  // distance to the sea in pixels (two-pass chamfer), for the blurred cliff feet
  const dist = new Float32Array(h.length).fill(1e9);
  for (let k = 0; k < h.length; k++) if (cls[k] === SEA) dist[k] = 0;
  const relax = (k, kk, d) => { if (dist[kk] + d < dist[k]) dist[k] = dist[kk] + d; };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    if (i > 0) relax(k, k - 1, 1);
    if (j > 0) { relax(k, k - W, 1); if (i > 0) relax(k, k - W - 1, 1.414); if (i < W - 1) relax(k, k - W + 1, 1.414); }
  }
  for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
    const k = j * W + i;
    if (i < W - 1) relax(k, k + 1, 1);
    if (j < H - 1) { relax(k, k + W, 1); if (i < W - 1) relax(k, k + W + 1, 1.414); if (i > 0) relax(k, k + W - 1, 1.414); }
  }
  const band = 60 / ((2 * half) / W);
  let land = 0;
  for (let k = 0; k < h.length; k++) if (cls[k] === LAND && dist[k] > band) land++;
  if (land > h.length * 0.3) throw new Error(`${name}: outside coverage`);
  for (let k = 0; k < h.length; k++) if (cls[k]) h[k] = cls[k] === LAND && dist[k] > band ? hc[k] : 0;
  return land > 0;
}

/** Japan: GSI DEM 5 m (DEM5A, PNG tiles at zoom 15), the 10 m DEM where the 5 m one has gaps. */
export async function fetchElevationGSI(proj, radius, log) {
  log('Elevation: GSI DEM 5 m…');
  const decode = (d, i) => { // GSI PNG elevation: 24-bit signed hundredths of a metre; 2^23 = no data
    const x = d[i] * 65536 + d[i + 1] * 256 + d[i + 2];
    return x === 8388608 ? NaN : (x < 8388608 ? x : x - 16777216) * 0.01;
  };
  return tileSampler(proj, radius, 15, (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/dem5a_png/${z}/${x}/${y}.png`, decode,
    (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/dem_png/${z - 1}/${x >> 1}/${y >> 1}.png`);
}

/**
 * A bilinear sampler over 256-px elevation tiles at zoom z. decode(rgba, i) → metres or NaN.
 * fallback(z, x, y): the parent tile (zoom z-1) used where a tile is missing or has holes; what
 * neither has (the sea) is 0. Throws if no tile at all answered.
 */
async function tileSampler(proj, radius, z, url, decode, fallback = null) {
  const [latN, lonW] = proj.toLatLon(-radius * 1.2, radius * 1.2);
  const [latS, lonE] = proj.toLatLon(radius * 1.2, -radius * 1.2);
  const x0 = Math.floor(lon2x(lonW, z)), x1 = Math.floor(lon2x(lonE, z));
  const y0 = Math.floor(lat2y(latN, z)), y1 = Math.floor(lat2y(latS, z));
  const pixels = async (u) => {
    const img = await loadImage(u);
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, 256, 256);
    const d = ctx.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
    for (let i = 0; i < h.length; i++) h[i] = decode(d, i * 4);
    return h;
  };
  const tiles = new Map();
  let answered = 0;
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push((async () => {
    let h = await pixels(url(z, x, y)).catch(() => null);
    if (h) answered++;
    if ((!h || h.some(Number.isNaN)) && fallback) {
      const f = await pixels(fallback(z, x, y)).catch(() => null);
      if (f) {
        answered++;
        h ||= new Float32Array(65536).fill(NaN);
        const ox = (x & 1) * 128, oy = (y & 1) * 128;
        for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) if (Number.isNaN(h[j * 256 + i])) h[j * 256 + i] = f[(oy + (j >> 1)) * 256 + ox + (i >> 1)];
      }
    }
    h ||= new Float32Array(65536).fill(0);
    fillHoles(h, 0);
    tiles.set(`${x}/${y}`, h);
  })());
  await Promise.all(jobs);
  if (!answered) throw new Error('no elevation tile answered');
  const px = (gx, gy) => {
    const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256), t = tiles.get(`${tx}/${ty}`);
    if (!t) return 0;
    return t[Math.min(255, Math.max(0, gy - ty * 256)) * 256 + Math.min(255, Math.max(0, gx - tx * 256))];
  };
  return (lat, lon) => {
    const gx = lon2x(lon, z) * 256 - 0.5, gy = lat2y(lat, z) * 256 - 0.5;
    const fx = Math.floor(gx), fy = Math.floor(gy), ax = gx - fx, ay = gy - fy;
    return (px(fx, fy) * (1 - ax) + px(fx + 1, fy) * ax) * (1 - ay) + (px(fx, fy + 1) * (1 - ax) + px(fx + 1, fy + 1) * ax) * ay;
  };
}

// ---------- Imagery ----------

// Open aerial photos, no key. `box` = rough coverage [south, west, north, east]; "auto" takes the
// first source covering the place whose tiles aren't empty, else the worldwide satellite mosaic.
export const IMAGERY = {
  ign: {
    label: 'IGN BD ORTHO (France, 20 cm)', covers: inFrance, maxZoom: 19,
    url: (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/jpeg&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`,
    attribution: 'Imagery: © IGN BD ORTHO – Licence Ouverte Etalab 2.0',
  },
  naip: {
    // one image for the whole area (ArcGIS ImageServer), at the photos' native ~60 cm
    label: 'USGS NAIP (United States, 60 cm)', box: [24.4, -125, 49.5, -66.8], native: 0.6,
    bbox: (w, s, e, n, px) => `https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox=${w},${s},${e},${n}&bboxSR=3857&imageSR=3857&size=${px},${px}&format=jpg&f=image`,
    attribution: 'Imagery: USGS NAIP (public domain)',
  },
  pdok: {
    label: 'PDOK aerial photo (Netherlands, 25 cm)', box: [50.7, 3.3, 53.6, 7.3], maxZoom: 19,
    url: (z, x, y) => `https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_ortho25/EPSG:3857/${z}/${x}/${y}.jpeg`,
    attribution: 'Imagery: Beeldmateriaal.nl / PDOK – CC BY 4.0',
  },
  swiss: {
    label: 'swisstopo SWISSIMAGE (Switzerland, 10 cm)', box: [45.8, 5.9, 47.85, 10.5], maxZoom: 19,
    url: (z, x, y) => `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/${z}/${x}/${y}.jpeg`,
    attribution: 'Imagery: © swisstopo (SWISSIMAGE)',
  },
  austria: {
    label: 'basemap.at orthophoto (Austria, 30 cm)', box: [46.35, 9.5, 49.05, 17.2], maxZoom: 19,
    url: (z, x, y) => `https://maps.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/${z}/${y}/${x}.jpeg`,
    attribution: 'Imagery: basemap.at – CC BY 4.0',
  },
  pnoa: {
    // covers Spain only: Portugal and North Africa, inside any box around Spain, come back plain beige
    label: 'PNOA (Spain, 25 cm)', covers: inSpain, maxZoom: 19,
    url: (z, x, y) => `https://www.ign.es/wmts/pnoa-ma?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=OI.OrthoimageCoverage&STYLE=default&TILEMATRIXSET=GoogleMapsCompatible&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/jpeg`,
    attribution: 'Imagery: PNOA cedido por © Instituto Geográfico Nacional de España – CC BY 4.0',
  },
  gsi: {
    label: 'GSI seamless photo (Japan)', box: [24, 122.9, 45.6, 146], maxZoom: 18,
    url: (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg`,
    attribution: 'Imagery: Geospatial Information Authority of Japan (GSI)',
  },
  esri: {
    // worldwide, ~30-60 cm in most cities (Maxar, Earthstar, local agencies); zoom 18 exists almost everywhere
    label: 'Esri World Imagery (worldwide)', maxZoom: 18,
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
    attribution: 'Imagery: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
  },
  s2: {
    label: 'Sentinel-2 cloudless (worldwide, 10 m)', maxZoom: 15, coarse: true, dark: true,
    url: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`,
    attribution: 'Imagery: Sentinel-2 cloudless 2020 by EOX – CC BY-NC-SA 4.0',
  },
};
// sharpest first: national programmes at 10-30 cm, then Esri (sharper than NAIP's 60 cm in US cities), then NAIP
const AUTO_ORDER = ['ign', 'swiss', 'pdok', 'austria', 'pnoa', 'gsi', 'esri', 'naip'];

const MAX_TILES = 200;  // per build, to stay polite with tile servers (13 x 13 zoom-17 tiles cover a 1 km radius)
const MAX_TEX = 4096;   // output texture size cap (keeps the GLB light)
const ROOF_RES = 0.9;   // metres per pixel the photo needs for roofs to read (mesh.js drapes it up to 1.2 m)

/** Imagery candidates for a place: one key, or for 'auto' the covering national sources then Sentinel-2. */
export function imageryCandidates(key, lat, lon) {
  if (key !== 'auto') return [key];
  const inBox = (b) => lat >= b[0] && lat <= b[2] && lon >= b[1] && lon <= b[3];
  return [...AUTO_ORDER.filter((k) => (IMAGERY[k].covers ? IMAGERY[k].covers(lat, lon) : !IMAGERY[k].box || inBox(IMAGERY[k].box))), 's2'];
}

/**
 * A square canvas covering local [-size, size] in east and north, north up, from `key` (or the best
 * source for 'auto'). The canvas carries attribution, label, metresPerPixel (texture) and
 * sourceRes (metres per pixel of the photo itself).
 */
export async function fetchImagery(proj, size, key, log) {
  const [lat, lon] = proj.toLatLon(0, 0);
  let lastErr = null;
  for (const k of imageryCandidates(key, lat, lon)) {
    try {
      const out = await fetchImageryFrom(proj, size, k, log);
      // a national source with most of the square in one flat colour has no photo here either
      // (the worldwide ones are kept: open sea is fairly flat too, and they are the last resort)
      if (looksEmpty(out) || (k !== 'esri' && k !== 's2' && mostlyFlat(out))) throw new Error(`${IMAGERY[k].label}: no photo here`);
      return out;
    } catch (e) { lastErr = e; console.warn('[ogw] imagery', k, e.message); }
  }
  throw lastErr || new Error('no imagery');
}

// a source that covers its country's box but not this spot answers blank (white/black/one colour)
function looksEmpty(canvas) {
  const s = document.createElement('canvas');
  s.width = s.height = 32;
  const ctx = s.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, 32, 32);
  const d = ctx.getImageData(0, 0, 32, 32).data;
  let flat = 0, sum = 0, sum2 = 0;
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
    sum += v; sum2 += v * v;
    if (v > 248 || v < 4 || (Math.abs(d[i] - 119) < 3 && Math.abs(d[i + 1] - 119) < 3)) flat++; // #777 = failed tiles
  }
  const n = d.length / 4, sd = Math.sqrt(Math.max(0, sum2 / n - (sum / n) ** 2));
  return flat > n * 0.5 || sd < 4;
}

// more than 60 % of the square within a few levels of one colour: a filler tile (PNOA answers
// beige outside Spain), not a photo
function mostlyFlat(canvas) {
  const s = document.createElement('canvas');
  s.width = s.height = 48;
  const ctx = s.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, 48, 48);
  const d = ctx.getImageData(0, 0, 48, 48).data, count = new Map();
  for (let i = 0; i < d.length; i += 4) { const k = (d[i] >> 3) * 1024 + (d[i + 1] >> 3) * 32 + (d[i + 2] >> 3); count.set(k, (count.get(k) || 0) + 1); }
  const [top] = [...count.entries()].sort((a, b) => b[1] - a[1]);
  const [r, g, b] = [top[0] >> 10, (top[0] >> 5) & 31, top[0] & 31];
  if (b >= r) return false; // bluish or grey-green: calm sea in a real photo
  let near = 0;
  for (let i = 0; i < d.length; i += 4) if (Math.abs((d[i] >> 3) - r) <= 1 && Math.abs((d[i + 1] >> 3) - g) <= 1 && Math.abs((d[i + 2] >> 3) - b) <= 1) near++;
  return near > (d.length / 4) * 0.6;
}

const MERC = 20037508.342789244;
const toMerc = (lat, lon) => [(lon / 180) * MERC, (Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) / Math.PI) * MERC];

async function fetchImageryFrom(proj, size, key, log) {
  const src = IMAGERY[key];
  const [latN, lonW] = proj.toLatLon(-size, size);
  const [latS, lonE] = proj.toLatLon(size, -size);
  const cosLat = Math.cos((((latN + latS) / 2) * Math.PI) / 180);

  if (src.bbox) { // one request for the whole square
    const [w, n] = toMerc(latN, lonW), [e, s] = toMerc(latS, lonE);
    const W = Math.min(MAX_TEX, Math.max(512, 2 ** Math.ceil(Math.log2((2 * size) / Math.max(src.native, 0.3)))));
    log(`Imagery: ${src.label}…`);
    const img = await loadImage(src.bbox(w, s, e, n, W), 45000);
    const out = document.createElement('canvas');
    out.width = out.height = W;
    out.getContext('2d').drawImage(img, 0, 0, W, W);
    return Object.assign(out, { attribution: src.attribution, label: src.label, metresPerPixel: (2 * size) / W, sourceRes: Math.max(src.native, (2 * size) / W) });
  }

  // the coarsest zoom that is still sharp enough: about the texture's own pixel (no point fetching
  // finer), but never coarser than ROOF_RES, then coarser only if the tile budget demands it
  const resAt = (zz) => (156543.03 * cosLat) / 2 ** zz;
  const want = Math.min(ROOF_RES, (1.5 * 2 * size) / 2048);
  let z = src.maxZoom, x0, x1, y0, y1;
  while (z > 1 && resAt(z - 1) <= want) z--;
  for (; z > 1; z--) {
    x0 = Math.floor(lon2x(lonW, z)); x1 = Math.floor(lon2x(lonE, z));
    y0 = Math.floor(lat2y(latN, z)); y1 = Math.floor(lat2y(latS, z));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= MAX_TILES) break;
  }
  const nx = x1 - x0 + 1, ny = y1 - y0 + 1;
  log(`Imagery: loading ${nx * ny} tile(s) at zoom ${z} from ${src.label}…`);

  const mosaic = document.createElement('canvas');
  mosaic.width = nx * 256;
  mosaic.height = ny * 256;
  const mctx = mosaic.getContext('2d');
  mctx.fillStyle = '#777';
  mctx.fillRect(0, 0, mosaic.width, mosaic.height);
  let failed = 0;
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    jobs.push(loadImage(src.url(z, x, y))
      .then((img) => mctx.drawImage(img, (x - x0) * 256, (y - y0) * 256))
      .catch(() => { failed++; }));
  }
  await Promise.all(jobs);
  if (failed === nx * ny) throw new Error(`${src.label}: no tile answered`);
  if (failed) log(`Imagery: ${failed} tile(s) failed, filled with grey.`);

  // Crop the mosaic to the local square. Mercator is ~linear over a few km, so a plain crop is enough.
  const sx = lon2x(lonW, z) * 256 - x0 * 256, sy = lat2y(latN, z) * 256 - y0 * 256;
  const sw = lon2x(lonE, z) * 256 - x0 * 256 - sx, sh = lat2y(latS, z) * 256 - y0 * 256 - sy;
  let W = 512;
  while (W < Math.max(sw, sh) && W < MAX_TEX) W *= 2;
  const out = document.createElement('canvas');
  out.width = out.height = W;
  const octx = out.getContext('2d');
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(mosaic, sx, sy, sw, sh, 0, 0, W, W);
  const tileRes = (156543.03 * cosLat) / 2 ** z; // metres per source pixel at this zoom
  return Object.assign(out, { attribution: src.attribution, label: src.label, coarse: !!src.coarse, dark: !!src.dark,
    metresPerPixel: (2 * size) / W, sourceRes: Math.max(tileRes, src.coarse ? 10 : 0) });
}

/**
 * France: IGN RGE ALTI (bare-ground model, 1 m, no buildings or trees) as one float32 grid from the
 * Géoplateforme WMS (no key). Sharp where the ground is sharp: quay walls, embankments, steps.
 * Returns sampler(lat, lon) -> metres (bilinear), or throws (caller falls back to fetchElevation).
 */
export async function fetchElevationIGN(proj, radius, log) {
  const half = radius * 1.25;
  const [latN, lonW] = proj.toLatLon(-half, half);
  const [latS, lonE] = proj.toLatLon(half, -half);
  const W = Math.min(1024, Math.max(256, Math.ceil((2 * half) / 1.5))); // ~1.5 m per pixel
  const url = 'https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap'
    + '&LAYERS=ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES&STYLES=&CRS=EPSG:4326'
    + `&BBOX=${latS},${lonW},${latN},${lonE}&WIDTH=${W}&HEIGHT=${W}&FORMAT=image/x-bil;bits=32`;
  log('Elevation: IGN RGE ALTI…');
  let buf;
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const r = await fetch(url, { signal: ctrl.signal, cache: attempt ? 'reload' : 'default' });
      if (!r.ok || !/bil/.test(r.headers.get('content-type') || '')) throw new Error(`IGN elevation: HTTP ${r.status} ${r.headers.get('content-type')}`);
      buf = await r.arrayBuffer();
      if (buf.byteLength !== W * W * 4) throw new Error(`IGN elevation: ${buf.byteLength} bytes`);
      break;
    } catch (e) {
      if (attempt >= 1) throw e;
    } finally { clearTimeout(timer); }
  }
  const dv = new DataView(buf), h = new Float32Array(W * W);
  for (let i = 0; i < h.length; i++) {
    const v = dv.getFloat32(i * 4, true);
    // no data (-99999): the sea (RGE ALTI stops at the coast) or abroad. The WMS resamples, so the
    // pixels at the edge of the no-data mix some of it in (-16000, -800, -37…): no data too, and so
    // is the next pixel in, which may still carry a trace of it
    h[i] = v > -50 ? v : NaN;
  }
  const edge = [];
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    if (!Number.isNaN(h[k])) continue;
    if (i > 0) edge.push(k - 1);
    if (i < W - 1) edge.push(k + 1);
    if (j > 0) edge.push(k - W);
    if (j < W - 1) edge.push(k + W);
  }
  for (const k of edge) h[k] = NaN;
  const filled = await fillNoData(h, W, W, lonW, lonE, latS, latN, proj, half, 'IGN elevation');
  return Object.assign(gridSampler(h, W, W, lonW, lonE, latS, latN), { filled });
}

/**
 * The worldwide tiles have stray pixels hundreds of metres off (-552 m in the middle of Singapore's
 * Marina Bay): a pixel more than 20 m below or above all 8 of its neighbours takes their median.
 */
function despeckle(h) {
  const nb = new Float32Array(8);
  for (let j = 1; j < 255; j++) for (let i = 1; i < 255; i++) {
    const k = j * 256 + i;
    let n = 0, lo = Infinity, hi = -Infinity;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const v = h[k + dj * 256 + di];
      nb[n++] = v; if (v < lo) lo = v; if (v > hi) hi = v;
    }
    if (h[k] < lo - 20 || h[k] > hi + 20) { nb.sort(); h[k] = (nb[3] + nb[4]) / 2; }
  }
}

// Worldwide: AWS Terrarium tiles at zoom 15 (~3-5 m pixels; the data behind is national lidar in some
// countries, 10-30 m SRTM / EU-DEM elsewhere, a surface model in places, so cities can be lumpy).
// Returns sampler(lat, lon) -> metres above sea level (bilinear).
export async function fetchElevation(proj, radius, log, z = 15) {
  const [latN, lonW] = proj.toLatLon(-radius * 1.2, radius * 1.2);
  const [latS, lonE] = proj.toLatLon(radius * 1.2, -radius * 1.2);
  const x0 = Math.floor(lon2x(lonW, z)), x1 = Math.floor(lon2x(lonE, z));
  const y0 = Math.floor(lat2y(latN, z)), y1 = Math.floor(lat2y(latS, z));
  const tiles = new Map();
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    jobs.push(loadImage(TERRARIUM(z, x, y)).then((img) => {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, 256, 256).data;
      const h = new Float32Array(256 * 256);
      for (let i = 0; i < h.length; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
      despeckle(h);
      tiles.set(`${x}/${y}`, h);
    }));
  }
  log(`Elevation: loading ${jobs.length} terrain tile(s)…`);
  await Promise.all(jobs);

  const px = (gx, gy) => {
    const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256);
    const t = tiles.get(`${tx}/${ty}`);
    if (!t) return 0;
    const ix = Math.min(255, Math.max(0, gx - tx * 256)), iy = Math.min(255, Math.max(0, gy - ty * 256));
    return t[iy * 256 + ix];
  };
  return (lat, lon) => {
    const gx = lon2x(lon, z) * 256 - 0.5, gy = lat2y(lat, z) * 256 - 0.5;
    const fx = Math.floor(gx), fy = Math.floor(gy), ax = gx - fx, ay = gy - fy;
    const a = px(fx, fy), b = px(fx + 1, fy), c = px(fx, fy + 1), d = px(fx + 1, fy + 1);
    return (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
  };
}

// ---------- Population (how many people and cars the world shows) ----------

// JRC GHS-POP R2023A, epoch 2025, 3 arc-seconds (~100 m): residents per cell, worldwide. A 12 GB
// Cloud-Optimized GeoTIFF on the JRC's public AWS bucket (open, CORS, range requests): we read the
// header, the offsets of the few 512 × 512 tiles under the place, and those tiles only (a few hundred KB).
export const GHS_POP = {
  url: 'https://jrc-ghsl.s3.eu-central-1.amazonaws.com/ghs-pop/r2023a/4326/3asec/2025/GHS_POP_E2025_GLOBE_R2023A_4326_3ss_V1_0.tif',
  label: 'GHS-POP 2025, 100 m',
  credit: 'Population: GHS-POP R2023A, European Commission JRC (Schiavina et al. 2023), CC BY 4.0',
};

async function rangeBytes(url, start, length, timeout = 20000, tries = 2) {
  if (length <= 0) return new ArrayBuffer(0);
  // no-store: the browser cache refuses some parallel range reads of the same file (ERR_CACHE_OPERATION_NOT_SUPPORTED); one retry
  try {
    const r = await fetch(url, { headers: { Range: `bytes=${start}-${start + length - 1}` }, cache: 'no-store', signal: AbortSignal.timeout(timeout) });
    if (r.status !== 206) { r.body?.cancel(); throw Object.assign(new Error(r.ok ? 'no range requests' : `HTTP ${r.status}`), { final: r.ok }); } // never the whole 12 GB file
    return await r.arrayBuffer();
  } catch (e) {
    if (tries <= 1 || e.final) throw e;
    await new Promise((res) => setTimeout(res, 600));
    return rangeBytes(url, start, length, timeout, tries - 1);
  }
}

/** The first IFD of a (Big)TIFF: tag → { type, count, values (when small enough), at (file offset) }. */
function readTiffIfd(buf) {
  const dv = new DataView(buf), le = dv.getUint16(0) === 0x4949;
  const big = dv.getUint16(2, le) === 43;
  const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le), u64 = (o) => Number(dv.getBigUint64(o, le));
  const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 6: 1, 7: 1, 8: 2, 9: 4, 11: 4, 12: 8, 16: 8, 17: 8 };
  const ifd = big ? u64(8) : u32(4);
  const n = big ? u64(ifd) : u16(ifd), tags = {};
  for (let i = 0; i < n; i++) {
    const o = ifd + (big ? 8 : 2) + i * (big ? 20 : 12);
    const tag = u16(o), type = u16(o + 2), count = big ? u64(o + 4) : u32(o + 4);
    const size = (SIZE[type] || 1) * count, inline = size <= (big ? 8 : 4);
    const at = inline ? o + (big ? 12 : 8) : big ? u64(o + 12) : u32(o + 8);
    const read = (k) => { const q = at + k * SIZE[type]; return type === 3 ? u16(q) : type === 4 ? u32(q) : type === 16 ? u64(q) : type === 12 ? dv.getFloat64(q, le) : dv.getUint8(q); };
    const values = at + size <= buf.byteLength && count <= 16 ? Array.from({ length: count }, (_, k) => read(k)) : null;
    tags[tag] = { type, count, at, values };
  }
  return { tags, le };
}

/**
 * Population around the place from GHS-POP: sampler(lat, lon) → residents per km² (0 outside the
 * data), from the 3″ cells covering [lat/lon box of ±half metres]. Throws when the data can't be read.
 */
export async function fetchPopulationGHS(proj, half) {
  const { cell, sx, sy } = await readGhsGrid(GHS_POP.url, proj, half, 'GHS-POP');
  const kmX = sx * 111.32, kmY = sy * 110.574; // cell size (km) at the equator
  return (lat, lon) => {
    const p = cell(lat, lon);
    return p > 0 ? p / (kmX * Math.cos((lat * Math.PI) / 180) * kmY) : 0;
  };
}

// JRC GHS-BUILT-H R2023A, epoch 2018, 3″ (~100 m): the average net height of the buildings in each
// cell (metres), estimated worldwide from satellite data (ALOS World 3D, Sentinel-2, Landsat).
// Same bucket and layout as GHS-POP. Used only for buildings whose own data has no height.
export const GHS_BUILT_H = {
  url: 'https://jrc-ghsl.s3.eu-central-1.amazonaws.com/ghs-built-h-anbh/r2023a/4326/3asec/2018/GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_4326_3ss_V1_0.tif',
  label: 'GHS-BUILT-H 2018, 100 m',
  credit: 'Building heights (estimated, where the map has none): GHS-BUILT-H R2023A, European Commission JRC (Pesaresi & Politis 2023), CC BY 4.0',
};

/**
 * Building height around the place from GHS-BUILT-H: sampler(lat, lon) → the cell's average
 * building height in metres (0: no building there, or outside the data). Throws when it can't be read.
 */
export async function fetchBuildingHeightGHS(proj, half) {
  const { at, cell, sx, sy, x0, y0 } = await readGhsGrid(GHS_BUILT_H.url, proj, half, 'GHS-BUILT-H');
  // bilinear between the cell centres, over the cells that have buildings only (no step at every
  // 100 m cell edge, and an empty cell next door doesn't pull the heights down); .cell(lat, lon) →
  // { key, h }: the cell itself and its own value
  return Object.assign((lat, lon) => {
    const gx = (lon - x0) / sx - 0.5, gy = (y0 - lat) / sy - 0.5, c = Math.floor(gx), r = Math.floor(gy);
    let s = 0, w = 0;
    for (const [dc, dr] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const h = at(c + dc, r + dr), k = (dc ? gx - c : 1 - gx + c) * (dr ? gy - r : 1 - gy + r);
      if (h > 0 && h < 1000) { s += h * k; w += k; }
    }
    return w > 1e-6 ? s / w : 0;
  }, {
    cell: (lat, lon) => {
      const h = cell(lat, lon);
      return { key: `${Math.floor((lon - x0) / sx)},${Math.floor((y0 - lat) / sy)}`, h: h > 0 && h < 1000 ? h : 0 };
    },
  });
}

/**
 * A JRC GHSL Cloud-Optimized GeoTIFF (WGS84, 3″, float tiles, deflate): the 512 × 512 tiles under
 * [lat/lon box of ±half metres] only. Returns { cell(lat, lon) → raw value (0 outside), at(column, row),
 * sx, sy (cell size, degrees), x0, y0 (west and north edges of the grid) }.
 */
async function readGhsGrid(url, proj, half, name) {
  const { tags, le } = readTiffIfd(await rangeBytes(url, 0, 16384));
  const v = (t) => tags[t]?.values?.[0];
  const W = v(256), H = v(257), tw = v(322), th = v(323), bits = v(258), comp = v(259) ?? 1;
  if (!tw || ![1, 8, 32946].includes(comp) || (v(339) ?? 1) !== 3 || ![32, 64].includes(bits) || (v(317) ?? 1) !== 1) throw new Error(`${name}: unexpected GeoTIFF layout`);
  const [sx, sy] = tags[33550].values, x0 = tags[33922].values[3], y0 = tags[33922].values[4];
  // the two corners, whichever way round (toLatLon takes east, north)
  const [la1, lo1] = proj.toLatLon(-half, half), [la2, lo2] = proj.toLatLon(half, -half);
  const latN = Math.max(la1, la2), latS = Math.min(la1, la2), lonW = Math.min(lo1, lo2), lonE = Math.max(lo1, lo2);
  const c0 = Math.max(0, Math.floor((lonW - x0) / sx)), c1 = Math.min(W - 1, Math.floor((lonE - x0) / sx));
  const r0 = Math.max(0, Math.floor((y0 - latN) / sy)), r1 = Math.min(H - 1, Math.floor((y0 - latS) / sy));
  const across = Math.ceil(W / tw), tx0 = Math.floor(c0 / tw), tx1 = Math.floor(c1 / tw), ty0 = Math.floor(r0 / th), ty1 = Math.floor(r1 / th);
  const offW = tags[324].type === 16 ? 8 : 4, cntW = tags[325].type === 16 ? 8 : 4, nx = tx1 - tx0 + 1;
  const tiles = new Map();
  await Promise.all(Array.from({ length: ty1 - ty0 + 1 }, async (_, k) => {
    const first = (ty0 + k) * across + tx0;
    const [offs, cnts] = await Promise.all([rangeBytes(url, tags[324].at + first * offW, nx * offW), rangeBytes(url, tags[325].at + first * cntW, nx * cntW)]);
    const od = new DataView(offs), cd = new DataView(cnts);
    await Promise.all(Array.from({ length: nx }, async (_, i) => {
      const off = offW === 8 ? Number(od.getBigUint64(i * 8, le)) : od.getUint32(i * 4, le);
      const cnt = cntW === 8 ? Number(cd.getBigUint64(i * 8, le)) : cd.getUint32(i * 4, le);
      let raw = cnt ? await rangeBytes(url, off, cnt) : null; // no bytes: an empty (sparse) tile
      if (raw && comp !== 1) raw = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
      const dv = raw && new DataView(raw), n = tw * th, out = new Float32Array(n);
      if (dv) for (let p = 0; p < n; p++) out[p] = bits === 64 ? dv.getFloat64(p * 8, le) : dv.getFloat32(p * 4, le);
      tiles.set(`${tx0 + i}/${ty0 + k}`, out);
    }));
  }));
  const at = (c, r) => {
    const t = tiles.get(`${Math.floor(c / tw)}/${Math.floor(r / th)}`);
    if (!t) return 0;
    const p = t[(r % th) * tw + (c % tw)];
    return Number.isFinite(p) ? p : 0;
  };
  const cell = (lat, lon) => at(Math.floor((lon - x0) / sx), Math.floor((y0 - lat) / sy));
  return { cell, at, sx, sy, x0, y0 };
}
