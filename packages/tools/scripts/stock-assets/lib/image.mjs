// Picture helpers: files are written with sharp (already a dependency of this package).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

export { sharp };
/** The stock files of the engine: packages/engine/assets. */
export const OUT = fileURLToPath(new URL("../../../../engine/assets/", import.meta.url));
export const out = (rel) => { const p = join(OUT, rel); mkdirSync(dirname(p), { recursive: true }); return p; };
export const save = (rel, data) => writeFileSync(out(rel), data);

export const raw = (w, h, channels, data) => sharp(Buffer.from(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength ?? data.length), { raw: { width: w, height: h, channels } });
export const encodePng = (w, h, ch, d) => raw(w, h, ch, d).png({ compressionLevel: 9 }).toBuffer();

/** Writes a picture; `fn(x, y)` gives [r, g, b(, a)] from 0 to 255 (not clamped yet). */
export async function paint(rel, w, h, ch, fn, { quality = 88, resize } = {}) {
  const d = new Uint8ClampedArray(w * h * ch);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(fn(x, y).slice(0, ch), (y * w + x) * ch);
  await write(rel, raw(w, h, ch, d), { quality, resize });
  return d;
}
export async function write(rel, img, { quality = 88, resize } = {}) {
  if (resize) img = img.resize(...[].concat(resize));
  await (/\.jpe?g$/.test(rel) ? img.jpeg({ quality, mozjpeg: true }) : img.png({ compressionLevel: 9 })).toFile(out(rel));
}
export async function svg(rel, text, w, h = w) {
  await sharp(Buffer.from(text), { density: 144 }).resize(w, h, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 9 }).toFile(out(rel));
}
