import type { GeoColumn, GeoFeature } from "./table";
import { toNumber } from "./table";

/** Colours for a column: classes, their limits and the legend. */

export const RAMPS = {
  viridis: ["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"],
  blues: ["#deebf7", "#9ecae1", "#4292c6", "#2171b5", "#08306b"],
  heat: ["#ffffcc", "#fed976", "#fd8d3c", "#e31a1c", "#800026"],
  greens: ["#e5f5e0", "#a1d99b", "#41ab5d", "#238b45", "#00441b"],
  diverging: ["#2166ac", "#92c5de", "#f7f7f7", "#f4a582", "#b2182b"],
  categories: ["#4e79a7", "#f28e2b", "#59a14f", "#e15759", "#76b7b2", "#edc948", "#b07aa1", "#ff9da7", "#9c755f"],
} as const;
export type RampName = keyof typeof RAMPS;
export type ClassMethod = "quantile" | "equal" | "category";

/** Features without a value. */
export const NO_VALUE_COLOR = "#8a8f98";

export interface LegendEntry {
  color: string;
  label: string;
}

export interface Classes {
  colorOf(value: unknown): string;
  entries: LegendEntry[];
}

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

/** `n` colours evenly along a ramp. */
export function rampColors(name: RampName, n: number): string[] {
  const stops = RAMPS[name] ?? RAMPS.viridis;
  if (name === "categories") return Array.from({ length: n }, (_, i) => stops[i % stops.length]);
  return Array.from({ length: n }, (_, i) => {
    const t = (n === 1 ? 0.5 : i / (n - 1)) * (stops.length - 1);
    const a = Math.min(stops.length - 2, Math.floor(t));
    const [from, to] = [hex(stops[a]), hex(stops[a + 1])];
    return `#${from.map((v, k) => Math.round(v + (to[k] - v) * (t - a)).toString(16).padStart(2, "0")).join("")}`;
  });
}

// Years and the like: no separator for four digits.
const show = (v: number, digits: number) =>
  v.toLocaleString("en-US", { maximumFractionDigits: digits, useGrouping: Math.abs(v) >= 10000 });

/** Decimals that keep the limits apart: few for years, many for small shares. */
function digitsFor(edges: number[], span: number): number {
  let digits = span >= 20 ? 0 : span >= 2 ? 1 : span > 0 ? Math.min(8, Math.max(2, Math.ceil(-Math.log10(span)) + 1)) : 2;
  const different = new Set(edges).size;
  while (digits < 10 && new Set(edges.map((e) => show(e, digits))).size < different) digits++;
  return digits;
}

export function makeClasses(
  column: GeoColumn | undefined,
  features: readonly GeoFeature[],
  opts: { ramp: RampName; classes: number; method: ClassMethod; color: string },
): Classes {
  if (!column) return { colorOf: () => opts.color, entries: [] };
  const missing = column.filled < features.length ? [{ color: NO_VALUE_COLOR, label: "no value" }] : [];

  if (column.type === "text" || opts.method === "category") {
    const counts = new Map<string, number>();
    for (const f of features) {
      const v = f.properties[column.name];
      if (v !== null && v !== undefined && v !== "") counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
    }
    const names = [...counts].sort((a, b) => b[1] - a[1]).map(([v]) => v);
    const shown = names.slice(0, RAMPS.categories.length - (names.length > RAMPS.categories.length ? 1 : 0));
    const colors = new Map(shown.map((n, i) => [n, rampColors(opts.ramp === "categories" ? "categories" : opts.ramp, shown.length)[i]]));
    const OTHER = "#c9ced6";
    return {
      colorOf: (v) => (v === null || v === undefined || v === "" ? NO_VALUE_COLOR : colors.get(String(v)) ?? OTHER),
      entries: [
        ...shown.map((n) => ({ color: colors.get(n)!, label: n })),
        ...(names.length > shown.length ? [{ color: OTHER, label: "all others" }] : []),
        ...missing,
      ],
    };
  }

  const values = features.map((f) => toNumber(f.properties[column.name])).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
  const wanted = Math.max(1, Math.min(9, Math.round(opts.classes) || 5));
  const limits: number[] = [];
  // Many times the lowest value (often 0) would swallow the other classes: it gets its own.
  const rest = opts.method === "equal" ? values : values.slice(countOfFirst(values));
  const alone = wanted > 1 && rest.length > 0 && values.length - rest.length > values.length / wanted;
  if (alone) limits.push(rest[0]);
  const [from, parts] = alone ? [rest, wanted - 1] : [values, wanted];
  for (let i = 1; i < parts; i++)
    limits.push(opts.method === "equal" ? column.min + ((column.max - column.min) * i) / wanted : from[Math.floor((from.length * i) / parts)]);
  // Many equal values give the same limit twice: fewer classes then.
  const breaks = [...new Set(limits)].filter((b) => b > column.min);
  const colors = rampColors(opts.ramp, breaks.length + 1);
  const span = column.max - column.min;
  const edges = [column.min, ...breaks, column.max];
  const digits = digitsFor(edges, span);
  const classOf = (v: number) => {
    let i = 0;
    while (i < breaks.length && v >= breaks[i]) i++;
    return i;
  };
  return {
    colorOf: (v) => {
      const n = toNumber(v);
      return Number.isNaN(n) ? NO_VALUE_COLOR : colors[classOf(n)];
    },
    entries: [
      ...colors.map((color, i) => {
        const [from, to] = [show(edges[i], digits), show(edges[i + 1], digits)];
        return { color, label: from === to || (alone && i === 0) ? from : `${from} – ${to}` };
      }),
      ...missing,
    ],
  };
}

/** How many of the sorted values equal the first. */
function countOfFirst(sorted: number[]): number {
  let n = 0;
  while (n < sorted.length && sorted[n] === sorted[0]) n++;
  return n;
}
