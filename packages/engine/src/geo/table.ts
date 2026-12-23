/** Reads GeoJSON and CSV files into features with columns. */

export type LonLat = [lon: number, lat: number, altitude?: number];

export interface GeoFeature {
  kind: "point" | "line" | "polygon";
  /** Points: each one; lines: each line; polygons: each polygon's rings (outer first). */
  points?: LonLat[];
  lines?: LonLat[][];
  polygons?: LonLat[][][];
  properties: Record<string, unknown>;
}

export interface GeoColumn {
  name: string;
  type: "number" | "text";
  /** Numbers: smallest and largest. */
  min: number;
  max: number;
  /** How many features have a value. */
  filled: number;
  /** Text: the most common values first (at most 50). */
  values?: string[];
}

export interface GeoTable {
  features: GeoFeature[];
  columns: GeoColumn[];
  count: number;
  /** [west, south, east, north] */
  bounds: [number, number, number, number];
  /** Rows left out: without coordinates, or with impossible ones. */
  skipped: number;
  /** Lowest altitude in the file; null when it has none. */
  lowest: number | null;
}

/** The value as a number, or NaN. Empty text and null are no number. */
export function toNumber(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v !== "string" || v.trim() === "") return NaN;
  return Number(v);
}

/** The text of a file: UTF-8, UTF-16, or the older Windows letters that Excel still writes. */
export function decodeGeoText(bytes: ArrayBuffer): string {
  const [a, b] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (a === 0xfe && b === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Parses the text of a file; the kind is found from its content. */
export function parseGeoFile(text: string): GeoTable {
  const body = text.replace(/^\uFEFF/, "").trim();
  if (!body) throw new Error("The file is empty.");
  if (body[0] === "<") throw new Error("This is a web page or an XML file, not a map file. Use GeoJSON or CSV.");
  if (body[0] !== "{" && body[0] !== "[") return parseCsv(body);
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  return parseGeoJson(json);
}

export function parseGeoJson(json: any): GeoTable {
  const list: any[] =
    json?.type === "FeatureCollection" ? json.features ?? [] : json?.type === "Feature" ? [json] : json?.type ? [{ geometry: json }] : [];
  const features: GeoFeature[] = [];
  let skipped = 0;
  for (const f of list) {
    const shapes = flatten(f?.geometry);
    if (!shapes.length) skipped++;
    for (const g of shapes) features.push({ ...g, properties: f.properties ?? {} });
  }
  if (!features.length) throw new Error("No points, lines or polygons in this file. It has to be GeoJSON.");
  return table(features, skipped);
}

const listOf = (v: any): any[] => (Array.isArray(v) ? v : []);
/** Only real positions: files can hold empty ones. */
const positions = (v: any): LonLat[] => listOf(v).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
const lines = (v: any, least: number): LonLat[][] => listOf(v).map(positions).filter((l) => l.length >= least);

function flatten(g: any): Omit<GeoFeature, "properties">[] {
  const c = g?.coordinates;
  const points = (list: LonLat[]): Omit<GeoFeature, "properties">[] => (list.length ? [{ kind: "point", points: list }] : []);
  const paths = (list: LonLat[][]): Omit<GeoFeature, "properties">[] => (list.length ? [{ kind: "line", lines: list }] : []);
  const areas = (list: any[]): Omit<GeoFeature, "properties">[] => {
    // without its outer ring there is nothing to draw
    const polygons = list.filter((p) => positions(listOf(p)[0]).length >= 3).map((p) => lines(p, 3));
    return polygons.length ? [{ kind: "polygon", polygons }] : [];
  };
  switch (g?.type) {
    case "Point": return points(positions([c]));
    case "MultiPoint": return points(positions(c));
    case "LineString": return paths(lines([c], 2));
    case "MultiLineString": return paths(lines(c, 2));
    case "Polygon": return areas([c]);
    case "MultiPolygon": return areas(listOf(c));
    case "GeometryCollection": return (g.geometries ?? []).flatMap(flatten);
    default: return [];
  }
}

/** Column names, plain first, then as open data portals write them: "stop_lon", "Longitude WGS84", "coord_x". */
const LON = [/^(lon|lng|long|longitude|x)$/, /^(.*_)?(lon|lng|long|longitude)(_?wgs_?84|_dd|_deg)?$/, /^(coord_?x|x_?coord|x_wgs_?84)$/];
const LAT = [/^(lat|latitude|y)$/, /^(.*_)?(lat|latitude)(_?wgs_?84|_dd|_deg)?$/, /^(coord_?y|y_?coord|y_wgs_?84)$/];
const ALT = [/^(alt|altitude|elevation|z)$/];
/** One column with "latitude, longitude". */
const BOTH = [/^(geo_?point(_2d)?|geopoint2d|lat_?lon|lat_?long|lat_?lng|latitude_longitude|coordonnees(_geo.*|_gps)?|coordinates|geolocali[sz]ation|location)$/];
const PAIR = /^\s*[[(]?\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)\s*[\])]?\s*$/;

const plainName = (n: string) =>
  n.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

export function parseCsv(text: string): GeoTable {
  const head = text.slice(0, (text.indexOf("\n") + 1 || text.length + 1) - 1);
  const separator = [";", "\t", ","].reduce((a, b) => (head.split(b).length > head.split(a).length ? b : a));
  const [names = [], ...rows] = readRows(text, separator).filter((r) => r.some((c) => c !== ""));
  const plain = names.map(plainName);
  const at = (tries: RegExp[]) => {
    for (const re of tries) {
      const i = plain.findIndex((n) => re.test(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const [lon, lat, alt] = [at(LON), at(LAT), at(ALT)];
  const both = lon < 0 || lat < 0 ? at(BOTH) : -1;
  if (both < 0 && (lon < 0 || lat < 0)) throw new Error("No longitude and latitude columns. Name them lon and lat.");
  // "48,85" is a number where the separator is ";", or where the coordinates are written so.
  const comma = /^-?\d+,\d+$/;
  const decimalComma = separator === ";" || (both < 0 && rows.some((r) => comma.test((r[lon] ?? "").trim())));
  const number = (v: string) => {
    if (decimalComma && comma.test(v)) return v.replace(",", ".");
    // 1 250,5 and 1,250.5
    if (/^-?\d{1,3}([ \u00a0\u202f]\d{3})+([.,]\d+)?$/.test(v)) return v.replace(/[ \u00a0\u202f]/g, "").replace(",", ".");
    if (!decimalComma && /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v)) return v.replace(/,/g, "");
    return v;
  };
  let skipped = 0;
  const features: GeoFeature[] = [];
  for (const row of rows) {
    const cells = row.map((c) => number(c.trim()));
    const pair = both < 0 ? null : PAIR.exec(row[both] ?? "");
    const p: LonLat = both < 0 ? [toNumber(cells[lon]), toNumber(cells[lat])] : [toNumber(pair?.[2]), toNumber(pair?.[1])];
    if (Number.isNaN(p[0]) || Number.isNaN(p[1])) {
      skipped++;
      continue;
    }
    const a = toNumber(cells[alt]);
    if (!Number.isNaN(a)) p[2] = a;
    const properties: Record<string, unknown> = {};
    names.forEach((n, i) => (properties[n.trim()] = cells[i] === undefined || cells[i] === "" ? null : cells[i]));
    features.push({ kind: "point", points: [p], properties });
  }
  if (!features.length) throw new Error("No row has a longitude and a latitude.");
  return table(features, skipped);
}

function readRows(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === separator) {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (c !== "\r") cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

/** Every position of a feature. */
export function* positionsOf(f: GeoFeature): Generator<LonLat> {
  yield* f.points ?? [];
  for (const line of f.lines ?? []) yield* line;
  for (const polygon of f.polygons ?? []) for (const ring of polygon) yield* ring;
}

const onEarth = ([lon, lat]: LonLat) => Math.abs(lon) <= 180 && Math.abs(lat) <= 90;

function table(all: GeoFeature[], skipped = 0): GeoTable {
  const features = all.filter((f) => {
    for (const p of positionsOf(f)) if (!onEarth(p)) return false;
    return true;
  });
  // A few wrong rows are left out; when most are wrong, the file uses another system.
  if (features.length * 2 < all.length || !features.length)
    throw new Error("The coordinates are not longitude and latitude in degrees. Export the file again in WGS84 (EPSG:4326).");
  skipped += all.length - features.length;

  const bounds: GeoTable["bounds"] = [Infinity, Infinity, -Infinity, -Infinity];
  let lowest = Infinity;
  let measured = false;
  for (const f of features)
    for (const p of positionsOf(f)) {
      const [lon, lat, alt] = p;
      if (Number.isFinite(alt)) {
        lowest = Math.min(lowest, alt!);
        measured ||= alt !== 0;
      } else if (p.length > 2) p.length = 2;
      bounds[0] = Math.min(bounds[0], lon);
      bounds[1] = Math.min(bounds[1], lat);
      bounds[2] = Math.max(bounds[2], lon);
      bounds[3] = Math.max(bounds[3], lat);
    }
  // Many programs write altitude 0 for "not known": such files lie on the ground.
  if (!measured) for (const f of features) for (const p of positionsOf(f)) if (p.length > 2) p.length = 2;
  return { features, columns: columnsOf(features), count: features.length, bounds, skipped, lowest: measured ? lowest : null };
}

/** What people write in a number column when there is no number. */
const UNKNOWN = /^(nc|na|n\/a|nd|n\.?d\.?|nr|nan|null|none|-+|\?+|non renseigne|unknown)$/;
const isUnknown = (v: unknown) => typeof v === "string" && UNKNOWN.test(v.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));

function columnsOf(features: GeoFeature[]): GeoColumn[] {
  const names = new Set<string>();
  for (const f of features) for (const n of Object.keys(f.properties)) names.add(n);
  const columns: GeoColumn[] = [];
  for (const name of names) {
    const values = features.map((f) => f.properties[name]).filter((v) => v !== null && v !== undefined && v !== "" && typeof v !== "object");
    if (!values.length) continue;
    const numbers = values.map(toNumber).filter((n) => !Number.isNaN(n));
    const isNumber =
      numbers.length === values.length || (numbers.length * 2 >= values.length && values.every((v) => !Number.isNaN(toNumber(v)) || isUnknown(v)));
    if (isNumber) {
      let min = Infinity;
      let max = -Infinity;
      for (const n of numbers) {
        min = Math.min(min, n);
        max = Math.max(max, n);
      }
      columns.push({ name, type: "number", min, max, filled: numbers.length });
    } else {
      const counts = new Map<string, number>();
      for (const v of values) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
      const sorted = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 50);
      columns.push({ name, type: "text", min: NaN, max: NaN, filled: values.length, values: sorted.map(([v]) => v) });
    }
  }
  return columns;
}
