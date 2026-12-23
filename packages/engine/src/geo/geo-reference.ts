/**
 * Where a world is on Earth. World frame: metres, y up; at heading 0, x points
 * east and -z north. Exact on the WGS84 ellipsoid: a few millimetres over
 * several kilometres.
 */

export interface GeoOrigin {
  /** Degrees (WGS84). What the world's (0, 0, 0) is on Earth. */
  lat: number;
  lon: number;
  /** Metres: the altitude of y = 0. */
  altitude?: number;
  /** Degrees clockwise from north: the way the world's -z points. */
  heading?: number;
}

export interface GeoPosition {
  lat: number;
  lon: number;
  altitude: number;
}

const A = 6378137;
const E2 = 0.0066943799901413165;
const RAD = Math.PI / 180;

/** Earth-centred position (m) of a point on the ellipsoid, `h` above it. */
function ecef(lat: number, lon: number, h: number): [number, number, number] {
  const s = Math.sin(lat * RAD);
  const c = Math.cos(lat * RAD);
  const n = A / Math.sqrt(1 - E2 * s * s);
  return [(n + h) * c * Math.cos(lon * RAD), (n + h) * c * Math.sin(lon * RAD), (n * (1 - E2) + h) * s];
}

export class GeoReference {
  readonly lat: number;
  readonly lon: number;
  readonly altitude: number;
  readonly heading: number;
  private center: [number, number, number];

  constructor(origin: GeoOrigin) {
    const { lat, lon, altitude = 0, heading = 0 } = origin;
    if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) throw new Error(`Not a place on Earth: lat ${lat}, lon ${lon}`);
    this.lat = lat;
    this.lon = lon;
    this.altitude = altitude;
    this.heading = heading;
    this.center = ecef(lat, lon, altitude);
  }

  /** World position of a longitude, latitude (degrees) and altitude (m; the one of y = 0 by default). */
  toLocal(lon: number, lat: number, altitude = this.altitude): { x: number; y: number; z: number } {
    const [east, north] = this.eastNorth(lon, lat);
    const h = this.heading * RAD;
    const c = Math.cos(h);
    const s = Math.sin(h);
    return { x: east * c - north * s, y: altitude - this.altitude, z: -(north * c + east * s) };
  }

  /** The place on Earth of a world position. */
  toGeo(p: { x: number; y?: number; z: number }): GeoPosition {
    const h = this.heading * RAD;
    const c = Math.cos(h);
    const s = Math.sin(h);
    const east = p.x * c - p.z * s;
    const north = -p.z * c - p.x * s;
    // Start from the length of a degree here, then close the small gap that is left.
    const sin = Math.sin(this.lat * RAD);
    const w = 1 - E2 * sin * sin;
    const perLat = ((A * (1 - E2)) / Math.pow(w, 1.5) + this.altitude) * RAD;
    const perLon = Math.max(1e-3, (A / Math.sqrt(w) + this.altitude) * Math.cos(this.lat * RAD) * RAD);
    let lat = this.lat + north / perLat;
    let lon = this.lon + east / perLon;
    for (let i = 0; i < 6; i++) {
      const [e, n] = this.eastNorth(lon, lat);
      lat += (north - n) / perLat;
      lon += (east - e) / perLon;
    }
    // past the 180° line the count starts again at -180
    if (Math.abs(lon) > 180) lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    return { lat, lon, altitude: this.altitude + (p.y ?? 0) };
  }

  /** Compass bearing (degrees, 0 = north) of a direction in the world. */
  bearing(x: number, z: number): number {
    return ((((Math.atan2(x, -z) / RAD + this.heading) % 360) + 360) % 360);
  }

  /** Unit vector in the world, towards a compass bearing and an angle above the horizon (degrees). */
  direction(bearing: number, elevation = 0): { x: number; y: number; z: number } {
    const b = (bearing - this.heading) * RAD;
    const c = Math.cos(elevation * RAD);
    return { x: Math.sin(b) * c, y: Math.sin(elevation * RAD), z: -Math.cos(b) * c };
  }

  private eastNorth(lon: number, lat: number): [number, number] {
    const p = ecef(lat, lon, this.altitude);
    const dx = p[0] - this.center[0];
    const dy = p[1] - this.center[1];
    const dz = p[2] - this.center[2];
    const sla = Math.sin(this.lat * RAD);
    const cla = Math.cos(this.lat * RAD);
    const slo = Math.sin(this.lon * RAD);
    const clo = Math.cos(this.lon * RAD);
    return [-slo * dx + clo * dy, -sla * clo * dx - sla * slo * dy + cla * dz];
  }
}
