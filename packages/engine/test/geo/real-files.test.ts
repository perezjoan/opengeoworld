import { describe, expect, it } from "vitest";
import { makeClasses } from "../../src/geo/classes";
import { GeoReference } from "../../src/geo/geo-reference";
import { sunTimes } from "../../src/geo/sun";
import { decodeGeoText, parseCsv, parseGeoFile, parseGeoJson, toNumber, type GeoFeature } from "../../src/geo/table";
import { diffComponentData } from "../../src/space/hot-reload";

const point = (coordinates: any, properties = {}) => ({ type: "Feature", properties, geometry: { type: "Point", coordinates } });
const file = (...features: any[]) => ({ type: "FeatureCollection", features });

describe("files as people really have them", () => {
  it("reads old Windows letters and UTF-16", () => {
    const bytes = (...codes: number[]) => new Uint8Array(codes).buffer;
    expect(decodeGeoText(bytes(0xc9, 0x63, 0x6f, 0x6c, 0x65))).toBe("École");
    expect(decodeGeoText(new TextEncoder().encode("École").buffer as ArrayBuffer)).toBe("École");
    expect(decodeGeoText(bytes(0xff, 0xfe, 0xc9, 0x00))).toBe("É");
    expect(decodeGeoText(new ArrayBuffer(0))).toBe("");
  });

  it("takes altitude 0 for 'not known', and finds the lowest real one", () => {
    const flat = parseGeoJson(file(point([2, 48, 0]), point([2, 48, null])));
    expect(flat.lowest).toBeNull();
    expect(flat.features.every((f) => f.points![0].length === 2)).toBe(true);
    const real = parseGeoJson(file(point([2, 48, 36.5]), point([2, 48, 40])));
    expect(real.lowest).toBe(36.5);
    expect(real.features[0].points![0][2]).toBe(36.5);
  });

  it("knows the column names of open data portals", () => {
    for (const [lon, lat] of [["Longitude WGS84", "Latitude WGS84"], ["long_wgs84", "lat_wgs84"], ["stop_lon", "stop_lat"], ["coord_x", "coord_y"]])
      expect(parseCsv(`${lat},${lon}\n48.85,2.36`).features[0].points).toEqual([[2.36, 48.85]]);
    expect(parseCsv('name;geo_point_2d\nA;"48.85, 2.36"').features[0].points).toEqual([[2.36, 48.85]]);
    // the plain name wins
    expect(parseCsv("stop_lon,lon,lat\n9,2.36,48.85").features[0].points).toEqual([[2.36, 48.85]]);
  });

  it("reads decimal commas and thousands", () => {
    expect(parseCsv('lon\tlat\n2,3655\t48,85').features[0].points).toEqual([[2.3655, 48.85]]);
    expect(parseCsv('lon,lat\n"2,3655","48,85"').features[0].points).toEqual([[2.3655, 48.85]]);
    expect(parseCsv("lon;lat;area\n2;48;1 250,5").features[0].properties.area).toBe("1250.5");
    expect(parseCsv('lon,lat,people\n2,48,"1,250"').features[0].properties.people).toBe("1250");
  });

  it("keeps a number column that has a few NC in it", () => {
    const table = parseCsv("lon,lat,h,code\n2,48,10,A1\n2,48,NC,2\n2,48,20,3");
    expect(table.columns.find((c) => c.name === "h")).toMatchObject({ type: "number", min: 10, max: 20, filled: 2 });
    expect(table.columns.find((c) => c.name === "code")!.type).toBe("text");
  });

  it("leaves out a few wrong rows and refuses a wrong system", () => {
    const table = parseCsv("lon,lat\n2,48\n3,48\n999999,48\n,48");
    expect([table.count, table.skipped]).toEqual([2, 2]);
    expect(() => parseCsv("lon,lat\n652000,6862000\n2,48\n652001,6862001")).toThrow(/WGS84/);
  });

  it("says what is wrong with odd files", () => {
    expect(() => parseGeoFile("<!DOCTYPE html><p>404</p>")).toThrow(/not a map file/);
    const empty = { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: null } };
    expect(() => parseGeoJson(file(empty))).toThrow(/No points/);
    expect(parseGeoJson(file(empty, point([2, 48])))).toMatchObject({ count: 1, skipped: 1 });
  });
});

describe("classes of difficult columns", () => {
  const classes = (values: number[], n = 5) => {
    const features = values.map((v) => ({ kind: "point", points: [[0, 0]], properties: { v } }) as GeoFeature);
    const nums = values.map(toNumber);
    return makeClasses({ name: "v", type: "number", min: Math.min(...nums), max: Math.max(...nums), filled: nums.length }, features, {
      ramp: "viridis", classes: n, method: "quantile", color: "#fff",
    });
  };

  it("gives many zeros their own class", () => {
    const { entries, colorOf } = classes([...Array(95).fill(0), 1, 2, 3, 4, 5]);
    expect(entries.map((e) => e.label)).toEqual(["0", "1 – 2", "2 – 3", "3 – 4", "4 – 5"]);
    expect(colorOf(0)).not.toBe(colorOf(1));
    expect(colorOf(1)).not.toBe(colorOf(5));
  });

  it("writes small numbers with enough decimals", () => {
    const labels = classes([0.001, 0.002, 0.003, 0.004, 0.005]).entries.map((e) => e.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels[0]).toBe("0.001 – 0.002");
    expect(classes([1850, 1900, 1950, 1980, 2020]).entries[0].label).toBe("1850 – 1900");
  });

  it("copes with one value only", () => {
    expect(classes([3, 3, 3]).entries.map((e) => e.label)).toEqual(["3"]);
  });
});

it("finds the short days of the far north", () => {
  const winter = sunTimes("2026-01-15", 69.6492, 18.9553, "Europe/Oslo");
  expect(winter.sunrise! * 60).toBeCloseTo(11 * 60 + 29, -1);
  expect(winter.sunset! * 60).toBeCloseTo(12 * 60 + 19, -1);
});

it("counts longitudes on from -180 past the 180 degree line", () => {
  const { lon } = new GeoReference({ lat: -17, lon: 179.99 }).toGeo({ x: 5000, z: 0 });
  expect(lon).toBeLessThan(-179.9);
});

it("sees a setting that is new", () => {
  expect(diffComponentData({ id: "a" }, { id: "a", collider: { enabled: true } })).toEqual({ collider: { enabled: true } });
});
