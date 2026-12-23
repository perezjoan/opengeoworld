import type { GeoReference } from "./geo-reference";
import type { Heights } from "./heights";
import { sunPosition, sunTimes, zonedTime } from "./sun";

/** Hours of direct sun in a day, on the ground and on walls, assuming a clear sky. */

export interface SunDay {
  /** Unit vectors towards the sun, one every `step` hours while it is up. */
  directions: { x: number; y: number; z: number }[];
  /** Hours each direction stands for. */
  step: number;
}

export function sunDay(geo: GeoReference, date: string, timeZone: string, step = 0.25): SunDay {
  const { sunrise, sunset } = sunTimes(date, geo.lat, geo.lon, timeZone);
  const directions: SunDay["directions"] = [];
  const from = sunrise ?? 0;
  // Up all day, or not at all (near the poles): the samples below decide.
  let to = sunset ?? 24;
  if (to < from) to += 24;
  const n = Math.max(1, Math.round((to - from) / step));
  const real = (to - from) / n;
  for (let i = 0; i < n; i++) {
    const s = sunPosition(zonedTime(date, from + (i + 0.5) * real, timeZone), geo.lat, geo.lon);
    if (s.elevation > 0) directions.push(geo.direction(s.azimuth, s.elevation));
  }
  return { directions, step: real };
}

export interface WallSample {
  /** Centre of the piece of wall. */
  x: number;
  y: number;
  z: number;
  /** Outward, level. */
  nx: number;
  nz: number;
}

/** Lets the page breathe during long work. */
const pause = () => new Promise<void>((r) => setTimeout(r, 0));
const BUDGET_MS = 12;

/** Hours of sun on the ground of every cell; NaN where a building stands. */
export async function groundSunHours(heights: Heights, day: SunDay, signal?: AbortSignal): Promise<Float32Array> {
  const { nx, nz, cell, x0, z0, ground, top } = heights;
  const out = new Float32Array(nx * nz);
  let since = performance.now();
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (top[k] - ground[k] > 2) {
        out[k] = NaN;
        continue;
      }
      let lit = 0;
      for (const d of day.directions) if (heights.isLit(x0 + i * cell, ground[k] + 0.2, z0 + j * cell, d)) lit++;
      out[k] = lit * day.step;
    }
    if (performance.now() - since > BUDGET_MS) {
      await pause();
      if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
      since = performance.now();
    }
  }
  return out;
}

export async function wallSunHours(walls: readonly WallSample[], heights: Heights, day: SunDay, signal?: AbortSignal): Promise<Float32Array> {
  const out = new Float32Array(walls.length);
  // Far enough from the wall to be out of its own building's cells.
  const away = heights.cell * 1.1;
  let since = performance.now();
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    let lit = 0;
    for (const d of day.directions)
      if (d.x * w.nx + d.z * w.nz > 0 && heights.isLit(w.x + w.nx * away, w.y, w.z + w.nz * away, d)) lit++;
    out[i] = lit * day.step;
    if (i % 64 === 0 && performance.now() - since > BUDGET_MS) {
      await pause();
      if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
      since = performance.now();
    }
  }
  return out;
}
