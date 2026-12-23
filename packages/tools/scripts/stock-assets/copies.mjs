// Files copied from packages that are installed anyway, and the list of origins.
import { cpSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { out, save } from "./lib/image.mjs";

export async function copies() {
  const need = createRequire(import.meta.url), libs = join(dirname(dirname(need.resolve("three"))), "examples/jsm/libs");
  for (const f of ["draco_decoder.js", "draco_decoder.wasm", "draco_wasm_wrapper.js"]) cpSync(join(libs, "draco", f), out(`js/draco/${f}`));
  for (const f of ["basis_transcoder.js", "basis_transcoder.wasm"]) cpSync(join(libs, "basis", f), out(`js/basis/${f}`));
  const engine = createRequire(new URL("../../../engine/package.json", import.meta.url)), entry = engine.resolve("detect-gpu");
  const bench = join(entry.slice(0, entry.replace(/\\/g, "/").lastIndexOf("/detect-gpu/") + 12), "dist/benchmarks");
  for (const f of readdirSync(bench)) cpSync(join(bench, f), out(`detect-gpu/${f}`));
  // the text of the Apache licence that the decoders and the fonts come under
  cpSync(join(dirname(dirname(need.resolve("typescript"))), "LICENSE.txt"), out("LICENSE-APACHE.txt"));
  save("LICENSES.md", `# Stock files of the engine

Everything the engine loads by itself is in this folder and is served by your own site at \`/engine-assets\`
(\`packages/engine/scripts/copy-engine-assets.mjs\` puts it there). Nothing is fetched from another server.
The files are made by \`packages/tools/scripts/stock-assets/build.mjs\`.

| Folder | Origin | Licence |
| --- | --- | --- |
| \`vrms/\`, \`previews/avatars/\`, \`images/\` | modelled in code, \`avatars.mjs\` | MIT, this repository |
| \`jsons/anims.json\` | keyframed in code, \`anims.mjs\` (no motion capture) | MIT, this repository |
| \`props/\`, \`previews/props/\` | modelled in code, \`props.mjs\` | MIT, this repository |
| \`textures/\`, \`terrain/\`, \`normalMaps/\`, \`lutmaps/\`, \`models/\` and their previews | calculated, \`textures.mjs\` | MIT, this repository |
| \`background/\`, \`envmap/\` and their previews | calculated, \`skies.mjs\` | MIT, this repository |
| \`icons/\` | drawn in code, \`icons.mjs\` | MIT, this repository |
| \`fonts/droid-*\` and the letters in \`sprites/\` | distance fields and pictures made by \`fonts.mjs\` from the Droid fonts shipped with three.js | Apache License 2.0, (c) The Android Open Source Project |
| \`js/draco/\` | Draco decoder, copied from three.js | Apache License 2.0, (c) Google |
| \`js/basis/\` | Basis Universal transcoder, copied from three.js | Apache License 2.0, (c) Binomial LLC |
| \`detect-gpu/\` | table of graphics cards, copied from the detect-gpu package | MIT, (c) Tim van Scherpenzeel |

The text of the Apache License 2.0 is in [LICENSE-APACHE.txt](LICENSE-APACHE.txt).
`);
}
