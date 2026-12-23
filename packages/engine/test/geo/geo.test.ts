import { describe, expect, it } from "vitest";
import {
  buildLayerGeometry, GeoReference, groundSunHours, Heights, makeClasses, parseGeoFile, sunDay, sunPosition, sunTimes, wallSunHours, zonedTime,
} from "../../src/geo";

const PARIS = { lat: 48.8556, lon: 2.3655, altitude: 35 };

describe("GeoReference", () => {
  it("puts north on -z and east on x, with true lengths", () => {
    const geo = new GeoReference(PARIS);
    // One second of latitude here: 30.891 m; of longitude: 20.384 m.
    const n = geo.toLocal(PARIS.lon, PARIS.lat + 1 / 3600);
    expect(n.x).toBeCloseTo(0, 3);
    expect(n.z).toBeCloseTo(-30.891, 2);
    const e = geo.toLocal(PARIS.lon + 1 / 3600, PARIS.lat, 40);
    expect(e.x).toBeCloseTo(20.384, 2);
    expect(e.y).toBe(5);
  });

  it("comes back to the same place, also turned and far away", () => {
    for (const heading of [0, 37, 200]) {
      const geo = new GeoReference({ ...PARIS, heading });
      const p = { x: 4200, y: 12, z: -6100 };
      const g = geo.toGeo(p);
      const back = geo.toLocal(g.lon, g.lat, g.altitude);
      expect(Math.hypot(back.x - p.x, back.y - p.y, back.z - p.z)).toBeLessThan(0.002);
    }
  });

  it("knows bearings when the world is turned", () => {
    const geo = new GeoReference({ ...PARIS, heading: 30 });
    expect(geo.bearing(0, -1)).toBeCloseTo(30);
    const d = geo.direction(120);
    expect(geo.bearing(d.x, d.z)).toBeCloseTo(120);
    const north = geo.toLocal(PARIS.lon, PARIS.lat + 0.001);
    expect(Math.min(geo.bearing(north.x, north.z), 360 - geo.bearing(north.x, north.z))).toBeLessThan(0.01);
  });

  it("refuses coordinates that are not degrees", () => {
    expect(() => new GeoReference({ lat: 6861000, lon: 652000 })).toThrow(/Not a place/);
  });
});

describe("the sun", () => {
  it("agrees with published times for Paris", () => {
    const june = sunTimes("2026-06-21", 48.8566, 2.3522, "Europe/Paris");
    // 05:47 and 21:58, noon at 13:52
    expect(june.sunrise! * 60).toBeCloseTo(5 * 60 + 47, -0.5);
    expect(Math.abs(june.sunset! * 60 - (21 * 60 + 58))).toBeLessThan(1.5);
    expect(june.noonElevation).toBeCloseTo(90 - 48.8566 + 23.44, 0);
    const december = sunTimes("2026-12-21", 48.8566, 2.3522, "Europe/Paris");
    // 08:41 and 16:56
    expect(Math.abs(december.sunrise! * 60 - (8 * 60 + 41))).toBeLessThan(1.5);
    expect(Math.abs(december.sunset! * 60 - (16 * 60 + 56))).toBeLessThan(1.5);
  });

  it("is due south at noon, north of the tropics, and never sets in the polar summer", () => {
    const { noon } = sunTimes("2026-03-20", 48.8566, 2.3522, "Europe/Paris");
    expect(Math.abs(sunPosition(zonedTime("2026-03-20", noon, "Europe/Paris"), 48.8566, 2.3522).azimuth - 180)).toBeLessThan(0.5);
    const tromso = sunTimes("2026-06-21", 69.65, 18.96, "Europe/Oslo");
    expect([tromso.sunrise, tromso.sunset]).toEqual([null, null]);
  });

  it("follows the clock change", () => {
    expect(zonedTime("2026-07-01", 12, "Europe/Paris").toISOString()).toBe("2026-07-01T10:00:00.000Z");
    expect(zonedTime("2026-01-01", 12, "Europe/Paris").toISOString()).toBe("2026-01-01T11:00:00.000Z");
  });
});

const square = (lon: number, lat: number, s: number) => [[[lon, lat], [lon + s, lat], [lon + s, lat + s], [lon, lat + s], [lon, lat]]];
const FILE = JSON.stringify({
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: { name: "A", h: 10, use: "home" }, geometry: { type: "Polygon", coordinates: square(2.3655, 48.8556, 0.0002) } },
    { type: "Feature", properties: { name: "B", h: 20, use: "shop" }, geometry: { type: "Polygon", coordinates: square(2.366, 48.8556, 0.0002) } },
    { type: "Feature", properties: { name: "C", h: null, use: "home" }, geometry: { type: "Point", coordinates: [2.3657, 48.856] } },
  ],
});

describe("data files", () => {
  it("reads GeoJSON with its columns", () => {
    const t = parseGeoFile(FILE);
    expect(t.count).toBe(3);
    expect(t.columns.find((c) => c.name === "h")).toMatchObject({ type: "number", min: 10, max: 20, filled: 2 });
    expect(t.columns.find((c) => c.name === "use")).toMatchObject({ type: "text", values: ["home", "shop"] });
  });

  it("reads CSV with quotes, semicolons and decimal commas", () => {
    const t = parseGeoFile('\uFEFFname;Lon;Lat;height\n"Café; ""Le Coin""";2,3655;48,8556;3,5\nempty;;;\n');
    expect(t.count).toBe(1);
    expect(t.features[0].properties).toMatchObject({ name: 'Café; "Le Coin"', height: "3.5" });
    expect(t.columns.find((c) => c.name === "height")).toMatchObject({ type: "number", min: 3.5 });
  });

  it("explains what is wrong with a file", () => {
    expect(() => parseGeoFile('{"type":"Point","coordinates":[652000,6862000]}')).toThrow(/WGS84/);
    expect(() => parseGeoFile("a,b\n1,2")).toThrow(/lon and lat/);
    expect(() => parseGeoFile("{oops")).toThrow(/JSON/);
  });
});

describe("classes", () => {
  const t = parseGeoFile("lon,lat,v\n" + Array.from({ length: 100 }, (_, i) => `2,48,${i}`).join("\n"));
  const opts = { ramp: "viridis", classes: 4, method: "quantile", color: "#ffffff" } as const;
  it("splits in equal shares, one colour each, with a legend", () => {
    const c = makeClasses(t.columns.find((x) => x.name === "v"), t.features, opts);
    expect(c.entries.map((e) => e.label)).toEqual(["0 – 25", "25 – 50", "50 – 75", "75 – 99"]);
    expect(c.colorOf(24)).toBe(c.entries[0].color);
    expect(c.colorOf(25)).toBe(c.entries[1].color);
    expect(c.colorOf(99)).toBe(c.entries[3].color);
  });
  it("shows missing values as missing", () => {
    const f = parseGeoFile(FILE);
    const c = makeClasses(f.columns.find((x) => x.name === "h"), f.features, opts);
    expect(c.entries.at(-1)!.label).toBe("no value");
    expect(c.colorOf(null)).toBe(c.entries.at(-1)!.color);
  });
});

describe("layer geometry", () => {
  it("pulls outlines up to their height, facing outwards, and knows each triangle's feature", () => {
    const t = parseGeoFile(FILE);
    const { geometry, featureOf } = buildLayerGeometry(t, {
      geo: new GeoReference(PARIS), colorOf: () => "#ff0000", property: "", heightProperty: "h", heightScale: 2, baseProperty: "", size: 2, groundAt: () => 1,
    });
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.max.y).toBeCloseTo(41);
    expect(geometry.boundingBox!.min.y).toBeCloseTo(1);
    // 2 top + 8 wall triangles for each square
    expect([...featureOf].filter((f) => f === 0)).toHaveLength(10);
    const n = geometry.getAttribute("normal");
    const p = geometry.getAttribute("position");
    const mid = { x: p.getX(0) , z: p.getZ(0) };
    let cx = 0, cz = 0;
    for (let i = 0; i < 30; i++) { cx += p.getX(i) / 30; cz += p.getZ(i) / 30; }
    for (let i = 0; i < 30; i++) {
      if (Math.abs(n.getY(i)) > 0.5) expect(n.getY(i)).toBeGreaterThan(0.9);
      else expect((p.getX(i) - cx) * n.getX(i) + (p.getZ(i) - cz) * n.getZ(i)).toBeGreaterThan(0);
    }
    expect(mid).toBeDefined();
  });
});

describe("a map hung over the city", () => {
  it("shows from above and from below, and only once when it lies on the ground", () => {
    const square = (alt: number) => parseGeoFile(JSON.stringify({ type: "Feature", properties: { alt }, geometry: { type: "Polygon", coordinates: [[[2.3655, 48.8556], [2.3665, 48.8556], [2.3665, 48.8566], [2.3655, 48.8566], [2.3655, 48.8556]]] } }));
    const geo = new GeoReference(PARIS);
    const opts = { geo, colorOf: () => "#ff0000", property: "", heightProperty: "", heightScale: 1, baseProperty: "alt", size: 2, groundAt: () => 0 };
    const normals = (alt: number) => {
      const n = buildLayerGeometry(square(alt), opts).geometry.getAttribute("normal");
      return Array.from({ length: n.count }, (_, i) => Math.round(n.getY(i)));
    };
    expect(normals(geo.altitude + 40).filter((y) => y === 1)).toHaveLength(6);
    expect(normals(geo.altitude + 40).filter((y) => y === -1)).toHaveLength(6);
    expect(normals(geo.altitude)).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe("lines and points", () => {
  it("lays lines face up along the ground, and points as closed pins", () => {
    const t = parseGeoFile(JSON.stringify({ type: "GeometryCollection", geometries: [
      { type: "LineString", coordinates: [[2.3655, 48.8556], [2.3665, 48.8556], [2.3665, 48.8566]] },
    ] }));
    const opts = { geo: new GeoReference(PARIS), colorOf: () => "#ff0000", property: "", heightProperty: "", heightScale: 1, baseProperty: "", size: 2, groundAt: (x: number) => Math.min(20, Math.max(0, x)) / 4 };
    const { geometry } = buildLayerGeometry(t, opts);
    const n = geometry.getAttribute("normal");
    const p = geometry.getAttribute("position");
    for (let i = 0; i < n.count; i++) {
      expect(n.getY(i)).toBeGreaterThan(0.5);
      // Never more than a step's sag from the ground.
      expect(Math.abs(p.getY(i) - 0.25 - opts.groundAt(p.getX(i)))).toBeLessThan(0.6);
    }
    const pin = buildLayerGeometry(parseGeoFile("lon,lat\n2.3655,48.8556"), opts).geometry;
    const [pn, pp] = [pin.getAttribute("normal"), pin.getAttribute("position")];
    for (let i = 0; i < pn.count; i++) expect(pp.getX(i) * pn.getX(i) + pp.getZ(i) * pn.getZ(i)).toBeGreaterThan(-1e-3);
  });
});

describe("hours of sun", () => {
  // Flat ground with one 20 m tower in the middle.
  const n = 41;
  const flat = new Array(n * n).fill(0);
  const top = flat.slice();
  for (let j = 18; j <= 22; j++) for (let i = 18; i <= 22; i++) top[j * n + i] = 2000;
  const heights = new Heights({ cell: 2, x0: -40, z0: -40, nx: n, nz: n, ground: flat, top });
  const geo = new GeoReference(PARIS);

  it("counts a full day in the open and less north of a tower", async () => {
    const day = sunDay(geo, "2026-03-20", "Europe/Paris");
    const hours = await groundSunHours(heights, day);
    const at = (x: number, z: number) => hours[((z + 40) / 2) * n + (x + 40) / 2];
    expect(at(0, 38)).toBeCloseTo(day.directions.length * day.step, 1);
    expect(at(0, 38)).toBeGreaterThan(11.5);
    expect(at(0, -10)).toBeLessThan(9);
    expect(at(0, 0)).toBeNaN();
  });

  it("gives a south wall far more than a north wall", async () => {
    const day = sunDay(geo, "2026-12-21", "Europe/Paris");
    const [south, north] = await wallSunHours([{ x: 0, y: 8, z: 5, nx: 0, nz: 1 }, { x: 0, y: 8, z: -5, nx: 0, nz: -1 }], heights, day);
    expect(south).toBeGreaterThan(7.5);
    expect(north).toBe(0);
  });

  it("finds the ground between cells", () => {
    const slope = new Heights({ cell: 2, x0: 0, z0: 0, nx: 3, nz: 2, ground: [0, 100, 200, 0, 100, 200], top: [0, 100, 200, 0, 100, 200] });
    expect(slope.groundAt(1, 1)).toBeCloseTo(0.5);
    expect(slope.groundAt(50, 0)).toBeNull();
  });
});
