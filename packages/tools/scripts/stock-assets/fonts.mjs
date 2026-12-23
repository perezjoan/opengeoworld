// Text: distance-field fonts and the key pictures, from the Droid outlines shipped with three.js
// (Apache License 2.0, The Android Open Source Project).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { raw, write, save, sharp, out } from "./lib/image.mjs";

const three = dirname(dirname(createRequire(import.meta.url).resolve("three")));
const load = (name) => JSON.parse(readFileSync(join(three, `examples/fonts/droid/${name}.typeface.json`), "utf8"));

/** Outline commands of a glyph: [cmd, x, y, (control points)]. */
function commands(g) {
  const o = (g.o || "").trim().split(/\s+/), list = [];
  for (let i = 0; i < o.length && o[i];) { const c = o[i++], n = { m: 2, l: 2, q: 4, b: 6 }[c]; if (!n) break; list.push([c, ...o.slice(i, i + n).map(Number)]); i += n; }
  return list;
}
function contours(g) {
  const cs = []; let cur, last;
  for (const [c, x, y, a, b, e, f] of commands(g)) {
    if (c === "m") cs.push((cur = [[x, y]]));
    else if (c === "l") cur.push([x, y]);
    else for (let k = 1; k <= 10; k++) {
      const t = k / 10, u = 1 - t;
      cur.push(c === "q" ? [u * u * last[0] + 2 * u * t * a + t * t * x, u * u * last[1] + 2 * u * t * b + t * t * y]
        : [u ** 3 * last[0] + 3 * u * u * t * a + 3 * u * t * t * e + t ** 3 * x, u ** 3 * last[1] + 3 * u * u * t * b + 3 * u * t * t * f + t ** 3 * y]);
    }
    last = [x, y];
  }
  return cs;
}

const CHARS = [..." !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~¡¢£¥§©«°±²³·»¿ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÑÒÓÔÕÖ×ØÙÚÛÜÝßàáâãäåæçèéêëìíîïñòóôõö÷øùúûüýÿŒœŠšŽž–—‘’“”•…€™"];

/** BMFont JSON + picture. The distance is the same in red, green and blue, which a multi-channel shader reads as well. */
async function font(id, source, face) {
  const f = load(source), SIZE = 56, PAD = 4, RANGE = 6, W = 1024;
  const cap = Math.max(...contours(f.glyphs.H).flat().map((p) => p[1])), scale = (0.714 * SIZE) / cap, base = Math.round(f.ascender * scale), glyphs = [];
  for (const ch of CHARS) {
    const g = f.glyphs[ch];
    if (!g) continue;
    const cs = contours(g), pts = cs.flat(), xadvance = Math.round(g.ha * scale * 10) / 10;
    if (!pts.length) { glyphs.push({ ch, w: 0, h: 0, xadvance, xoffset: 0, yoffset: 0 }); continue; }
    const X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]), xmin = Math.min(...X), ymax = Math.max(...Y);
    const w = Math.ceil((Math.max(...X) - xmin) * scale) + 2 * PAD, h = Math.ceil((ymax - Math.min(...Y)) * scale) + 2 * PAD, data = new Uint8Array(w * h), segs = cs.flatMap((c) => c.map((p, i) => [p, c[(i + 1) % c.length]]));
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
      const fx = xmin + (px + 0.5 - PAD) / scale, fy = ymax - (py + 0.5 - PAD) / scale;
      let d = Infinity, wind = 0;
      for (const [a, b] of segs) {
        const ex = b[0] - a[0], ey = b[1] - a[1], t = Math.max(0, Math.min(1, ((fx - a[0]) * ex + (fy - a[1]) * ey) / (ex * ex + ey * ey || 1)));
        d = Math.min(d, Math.hypot(fx - a[0] - t * ex, fy - a[1] - t * ey));
        if (a[1] <= fy !== b[1] <= fy && a[0] + ((fy - a[1]) / ey) * ex > fx) wind += ey > 0 ? 1 : -1;
      }
      data[py * w + px] = Math.max(0, Math.min(255, Math.round((0.5 + ((wind ? 1 : -1) * d * scale) / RANGE) * 255)));
    }
    glyphs.push({ ch, w, h, data, xadvance, xoffset: Math.round(xmin * scale) - PAD, yoffset: Math.round(base - ymax * scale) - PAD });
  }
  let x = 1, y = 1, row = 0;
  for (const g of glyphs.filter((v) => v.data).sort((a, b) => b.h - a.h)) { if (x + g.w + 1 > W) { x = 1; y += row + 1; row = 0; } g.x = x; g.y = y; x += g.w + 1; row = Math.max(row, g.h); }
  const H = y + row + 1 <= 512 ? 512 : 1024, px = new Uint8Array(W * H * 3);
  if (y + row > 1024) throw new Error("font picture too small");
  for (const g of glyphs) if (g.data) for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) px.fill(g.data[r * g.w + c], ((g.y + r) * W + g.x + c) * 3, ((g.y + r) * W + g.x + c) * 3 + 3);
  await write(`fonts/${id}/tex.png`, raw(W, H, 3, px));
  save(`fonts/${id}/json.json`, JSON.stringify({
    pages: ["tex.png"],
    chars: glyphs.map((g, index) => ({ id: g.ch.codePointAt(0), index, char: g.ch, width: g.w, height: g.h, xoffset: g.xoffset, yoffset: g.yoffset, xadvance: g.xadvance, chnl: 15, x: g.x ?? 0, y: g.y ?? 0, page: 0 })),
    info: { face, size: SIZE, bold: 0, italic: 0, charset: glyphs.map((g) => g.ch), unicode: 1, stretchH: 100, smooth: 1, aa: 1, padding: [PAD, PAD, PAD, PAD], spacing: [0, 0] },
    common: { lineHeight: Math.round((f.ascender - f.descender) * scale), base, scaleW: W, scaleH: H, pages: 1, packed: 0, alphaChnl: 0, redChnl: 0, greenChnl: 0, blueChnl: 0 },
    distanceField: { fieldType: "msdf", distanceRange: RANGE }, kernings: [],
  }));
  return glyphs.length;
}

/** Text as an SVG path, centred on (cx, cy), `size` = height of a capital. */
function textPath(f, text, cx, cy, size, max = Infinity) {
  const cap = 714 / 1000, H = Math.max(...contours(f.glyphs.H).flat().map((p) => p[1]));
  let k = size / H, width = [...text].reduce((s, c) => s + (f.glyphs[c]?.ha ?? 0), 0);
  if (width * k > max) k = max / width;
  let x = cx - (width * k) / 2, d = "";
  const y = cy + (H * k) / 2, p = (a, b) => `${(x + a * k).toFixed(1)} ${(y - b * k).toFixed(1)}`;
  for (const c of text) {
    const g = f.glyphs[c];
    if (!g) throw new Error(`no glyph ${c}`);
    let open = false;
    for (const [cmd, a, b, c1, c2, c3, c4] of commands(g)) {
      if (cmd === "m") { d += `${open ? "Z" : ""}M${p(a, b)}`; open = true; }
      else if (cmd === "l") d += `L${p(a, b)}`;
      else if (cmd === "q") d += `Q${p(c1, c2)} ${p(a, b)}`;
      else d += `C${p(c1, c2)} ${p(c3, c4)} ${p(a, b)}`;
    }
    if (open) d += "Z";
    x += g.ha * k;
  }
  return d;
}

const WORDS = { command: "cmd", tab: "tab", alt: "alt", any: "any", backspace: "back", capslock: "caps", ctrl: "ctrl", delete: "del", end: "end", enter: "enter", escape: "esc", function: "fn", home: "home", insert: "ins", numlock: "num", option: "opt", page_down: "pg dn", page_up: "pg up", print: "prt", printscreen: "prt sc", return: "return", shift: "shift", space: "space", win: "win" };
const SIGNS = { apostrophe: "'", asterisk: "*", bracket_close: "]", bracket_open: "[", bracket_greater: ">", bracket_less: "<", caret: "^", colon: ":", comma: ",", equals: "=", exclamation: "!", minus: "-", period: ".", plus: "+", question: "?", quote: "\"", semicolon: ";", slash_back: "\\", slash_forward: "/", tilde: "~" };
const arrow = (x, y, r, turn) => `<path transform="translate(${x} ${y}) rotate(${turn})" d="M0 ${-r}L${r * 0.95} ${r * 0.05}H${r * 0.36}V${r * 0.9}H${-r * 0.36}V${r * 0.05}H${-r * 0.95}Z"/>`;
const TURN = { up: 0, right: 90, down: 180, left: 270 };

/** One key or mouse picture, 100 high: [width, svg]. */
function key(f, name) {
  const outline = name.endsWith("_outline"), n = name.replace(/_outline$/, "").replace(/^(keyboard|key)_/, "");
  const ink = outline ? "#ffffff" : "#10151f", cap = (w) => (outline ? `<rect x="7" y="7" width="${w - 14}" height="86" rx="18" fill="#10151f" fill-opacity=".55" stroke="#fff" stroke-width="7"/>` : `<rect x="4" y="4" width="${w - 8}" height="92" rx="20" fill="#aab6c9"/><rect x="4" y="4" width="${w - 8}" height="82" rx="18" fill="#fff"/>`);
  const y = outline ? 50 : 46;
  if (n.startsWith("mouse")) {
    const what = n.replace(/^mouse_?/, ""), body = `<rect x="22" y="8" width="56" height="84" rx="28" ${outline ? `fill="#10151f" fill-opacity=".55" stroke="#fff"` : `fill="#fff" stroke="#fff"`} stroke-width="6"/>`, line = outline ? "#fff" : "#10151f";
    let s = body;
    if (/^(left|right)$/.test(what)) s += `<path transform="${what === "right" ? "matrix(-1 0 0 1 100 0)" : ""}" d="M50 12V46H26V36a24 24 0 0 1 24-24z" fill="#ff7b2e"/>`;
    s += `<path d="M50 11V46M25 46H75" stroke="${line}" stroke-width="4" fill="none"/><rect x="45" y="22" width="10" height="18" rx="5" fill="${/scroll/.test(what) ? "#ff7b2e" : line}"/>`;
    const at = { move: ["up", "right", "down", "left"], horizontal: ["left", "right"], vertical: ["up", "down"], scroll_up: ["up"], scroll_down: ["down"], scroll_vertical: ["up", "down"] }[what] ?? [];
    for (const d of at) s += `<g fill="${line}">${arrow(50 + { left: -15, right: 15 }[d] || 50, 66 + ({ up: -10, down: 10 }[d] ?? 0), 7.5, TURN[d])}</g>`;
    return [100, what === "small" ? `<g transform="translate(20 20) scale(.6)">${s}</g>` : s];
  }
  if (n.startsWith("arrows")) {
    const lit = { arrows: [], arrows_all: ["up", "left", "down", "right"], arrows_none: [], arrows_horizontal: ["left", "right"], arrows_vertical: ["up", "down"] }[n] ?? [n.slice(7)];
    const small = (d, x, yy) => { const on = lit.includes(d); return `<rect x="${x}" y="${yy}" width="44" height="44" rx="10" fill="${on ? "#ff7b2e" : outline ? "#10151f" : "#fff"}" ${outline ? `stroke="#fff" stroke-width="4"` : ""}/><g fill="${outline || on ? "#fff" : "#10151f"}">${arrow(x + 22, yy + 22, 12, TURN[d])}</g>`; };
    return [148, small("up", 52, 3) + small("left", 3, 52) + small("down", 52, 52) + small("right", 101, 52)];
  }
  let w = 100, inner;
  if (/^arrow_/.test(n)) inner = arrow(50, y, 26, TURN[n.slice(6)]);
  else if (n === "backspace_icon") { w = 130; inner = `<path fill-rule="evenodd" d="M46 ${y - 20}H104V${y + 20}H46L24 ${y}Z M58 ${y - 10}L68 ${y}L58 ${y + 10}L64 ${y + 15}L74 ${y + 5}L84 ${y + 15}L90 ${y + 10}L80 ${y}L90 ${y - 10}L84 ${y - 15}L74 ${y - 5}L64 ${y - 15}Z"/>`; }
  else if (n === "shift_icon" || n === "capslock_icon") inner = arrow(50, y, 26, 0) + (n === "capslock_icon" ? `<rect x="40" y="${y + 27}" width="20" height="7"/>` : "");
  else if (n === "tab_icon") { w = 130; inner = `<path d="M26 ${y - 5}H76V${y - 18}L98 ${y}L76 ${y + 18}V${y + 5}H26ZM101 ${y - 18}H108V${y + 18}H101Z"/>`; }
  else if (n === "space_icon") { w = 180; inner = `<path d="M40 ${y - 6}H50V${y + 8}H130V${y - 6}H140V${y + 18}H40Z"/>`; }
  else {
    const text = SIGNS[n] ?? WORDS[n] ?? n.replace(/_icon$/, "").replace(/_/g, " ").toUpperCase(), long = text.length > 1 && !/^F\d+$/.test(text);
    w = n === "space" ? 220 : long ? Math.max(110, 52 + text.length * 22) : 100;
    inner = `<path d="${textPath(f, text, w / 2, y, long ? 26 : text.length > 1 ? 34 : 42, w - 36)}"/>`;
  }
  return [w, `${cap(w)}<g fill="${ink}">${inner}</g>`];
}

async function atlas(rel, items) {
  const PAD = 4, W = 2048;
  let x = PAD, y = PAD;
  const frames = [], parts = [];
  for (const [name, [w, s]] of items) {
    if (x + w + PAD > W) { x = PAD; y += 100 + PAD * 2; }
    parts.push(`<svg x="${x}" y="${y}" width="${w}" height="100" viewBox="0 0 ${w} 100">${s}</svg>`);
    frames.push({ filename: `${name}.png`, frame: { x, y, w, h: 100 }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w, h: 100 }, sourceSize: { w, h: 100 } });
    x += w + PAD * 2;
  }
  const need = y + 100 + PAD, H = 2 ** Math.ceil(Math.log2(need)), width = items.length < 10 ? 256 : W;
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${H}">${parts.join("")}</svg>`)).png({ compressionLevel: 9 }).toFile(out(`${rel}.png`));
  save(`${rel}.json`, JSON.stringify({ frames, meta: { image: `${rel.split("/").pop()}.png`, size: { w: width, h: H }, scale: 1 } }));
}

export async function fonts() {
  const n = [];
  for (const [id, source, face] of [["droid-sans-bold", "droid_sans_bold", "Droid Sans Bold"], ["droid-sans-regular", "droid_sans_regular", "Droid Sans"], ["droid-serif-regular", "droid_serif_regular", "Droid Serif"], ["droid-serif-bold", "droid_serif_bold", "Droid Serif Bold"]]) n.push(await font(id, source, face));
  const bold = load("droid_sans_bold");
  const list = readFileSync(new URL("../../../engine/src/space/components/interaction/constants.ts", import.meta.url), "utf8");
  const names = [...list.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  await atlas("sprites/keys", names.map((name) => [name, key(bold, name)]));
  const tap = (o) => [100, `<circle cx="50" cy="50" r="42" fill="${o ? "#10151f" : "#fff"}" fill-opacity="${o ? 0.55 : 1}" stroke="#fff" stroke-width="7"/><circle cx="50" cy="50" r="20" fill="${o ? "#fff" : "#10151f"}"/>`];
  await atlas("sprites/keys-touch", [["tap-outline", tap(true)], ["tap", tap(false)]]);
  return `4 fonts (${n.join(", ")} signs), ${names.length} key pictures`;
}
