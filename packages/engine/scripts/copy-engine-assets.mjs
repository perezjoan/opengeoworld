// Puts the engine's stock files (packages/engine/assets) in the public folder of the project it is run
// in, so that the site serves them itself at /engine-assets. Every example runs it before dev and build:
//   node node_modules/@reliefjs/engine/scripts/copy-engine-assets.mjs [public folder]
// The copy is not kept in git. Files that are already there with the same content are left alone.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../assets/", import.meta.url));
const to = join(resolve(process.argv[2] ?? "public"), "engine-assets");
let copied = 0;

function same(a, b) {
  if (!existsSync(b)) return false;
  const x = statSync(a), y = statSync(b);
  return x.size === y.size && (y.mtimeMs >= x.mtimeMs || readFileSync(a).equals(readFileSync(b)));
}
function copy(src, dst) {
  mkdirSync(dst, { recursive: true });
  const names = readdirSync(src, { withFileTypes: true });
  // files that are no longer part of the engine
  for (const old of readdirSync(dst)) if (!names.some((n) => n.name === old)) rmSync(join(dst, old), { recursive: true });
  for (const n of names) {
    const a = join(src, n.name), b = join(dst, n.name);
    if (n.isDirectory()) copy(a, b);
    else if (!same(a, b)) { copyFileSync(a, b); copied++; }
  }
}
copy(from, to);
console.log(copied ? `engine assets: ${copied} files copied to ${to}` : "engine assets: up to date");
