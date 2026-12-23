/**
 * Where the sun is: the NOAA solar calculator's formulas (Meeus), good to about
 * a hundredth of a degree between 1950 and 2050.
 */

export interface SunPosition {
  /** Degrees clockwise from north. */
  azimuth: number;
  /** Degrees above the horizon, bent by the air as we see it; negative at night. */
  elevation: number;
}

const RAD = Math.PI / 180;
const mod = (v: number, m: number) => ((v % m) + m) % m;

function solar(time: number) {
  const t = (time / 86400000 + 2440587.5 - 2451545) / 36525;
  const l0 = mod(280.46646 + t * (36000.76983 + t * 0.0003032), 360);
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c =
    Math.sin(m * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m * RAD) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m * RAD) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = l0 + c - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const obliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(omega * RAD);
  const declination = Math.asin(Math.sin(obliquity * RAD) * Math.sin(lambda * RAD));
  const y = Math.tan((obliquity / 2) * RAD) ** 2;
  // Minutes the sun is ahead of the clock.
  const equation =
    (4 / RAD) *
    (y * Math.sin(2 * l0 * RAD) -
      2 * e * Math.sin(m * RAD) +
      4 * e * y * Math.sin(m * RAD) * Math.cos(2 * l0 * RAD) -
      0.5 * y * y * Math.sin(4 * l0 * RAD) -
      1.25 * e * e * Math.sin(2 * m * RAD));
  return { declination, equation };
}

function refraction(el: number): number {
  if (el > 85) return 0;
  const t = Math.tan(el * RAD);
  if (el > 5) return (58.1 / t - 0.07 / t ** 3 + 0.000086 / t ** 5) / 3600;
  if (el > -0.575) return (1735 + el * (-518.2 + el * (103.4 + el * (-12.79 + el * 0.711)))) / 3600;
  return -20.774 / t / 3600;
}

/** Without the bending by the air. */
function truePosition(date: Date, lat: number, lon: number): SunPosition {
  const time = date.getTime();
  const { declination, equation } = solar(time);
  const minutes = mod(time / 60000, 1440);
  const hour = (mod(minutes + equation + 4 * lon, 1440) / 4 - 180) * RAD;
  const la = lat * RAD;
  const sinEl = Math.sin(la) * Math.sin(declination) + Math.cos(la) * Math.cos(declination) * Math.cos(hour);
  const elevation = Math.asin(Math.max(-1, Math.min(1, sinEl))) / RAD;
  const azimuth =
    Math.atan2(Math.sin(hour), Math.cos(hour) * Math.sin(la) - Math.tan(declination) * Math.cos(la)) / RAD + 180;
  return { azimuth: mod(azimuth, 360), elevation };
}

export function sunPosition(date: Date, lat: number, lon: number): SunPosition {
  const { azimuth, elevation } = truePosition(date, lat, lon);
  return { azimuth, elevation: elevation + refraction(elevation) };
}

/** The moment a clock in `timeZone` (IANA name) shows `hours` on `date` ("YYYY-MM-DD"). */
export function zonedTime(date: string, hours: number, timeZone = "UTC"): Date {
  const [y, m, d] = date.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d) + hours * 3600000;
  if (!Number.isFinite(wall)) throw new Error(`Not a date: ${date}`);
  let guess = wall - offset(wall, timeZone);
  // Once more: the first guess can fall on the other side of a clock change.
  guess = wall - offset(guess, timeZone);
  return new Date(guess);
}

const formats = new Map<string, Intl.DateTimeFormat>();

/** Milliseconds a time zone is ahead of UTC at `time`. */
function offset(time: number, timeZone: string): number {
  let f = formats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
    });
    formats.set(timeZone, f);
  }
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(time)) p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(time / 1000) * 1000;
}

export interface SunTimes {
  /** Clock hours (0..24) in the time zone; null when the sun does not rise or set that day. */
  sunrise: number | null;
  sunset: number | null;
  /** When it is highest, and how high (degrees). */
  noon: number;
  noonElevation: number;
}

export function sunTimes(date: string, lat: number, lon: number, timeZone = "UTC"): SunTimes {
  // The upper edge of the sun on the horizon: its centre is 0.833 degrees lower, as almanacs count it.
  const height = (h: number) => truePosition(zonedTime(date, h, timeZone), lat, lon).elevation + 0.833;
  const STEP = 0.25;
  let sunrise: number | null = null;
  let sunset: number | null = null;
  let noon = 0;
  let before = height(0);
  let best = before;
  for (let h = STEP; h <= 24; h += STEP) {
    const now = height(h);
    if (before < 0 !== now < 0) {
      let a = h - STEP;
      let b = h;
      for (let i = 0; i < 12; i++) {
        const mid = (a + b) / 2;
        if (height(mid) < 0 === before < 0) a = mid;
        else b = mid;
      }
      if (before < 0) sunrise ??= b;
      else sunset = b;
    }
    if (now > best) [best, noon] = [now, h];
    before = now;
  }
  for (let step = STEP / 2; step > 0.002; step /= 2)
    for (const h of [noon - step, noon + step]) if (height(h) > best) [best, noon] = [height(h), h];
  return { sunrise, sunset, noon, noonElevation: sunPosition(zonedTime(date, noon, timeZone), lat, lon).elevation };
}
