// A sheet of poses, to look at clips without a browser (writes one picture, not part of the assets):
//   node scripts/stock-assets/pose-sheet.mjs out.png [avatar] walk run SWIM ...
// Each clip: one row from the side, one row from the front, at eight times.
import { AVATARS, buildAvatar } from "./avatars.mjs";
import { posed, CLIPS } from "./anims.mjs";
import { render, picture } from "./lib/raster.mjs";
import { sharp } from "./lib/image.mjs";
import { makeEmotes } from "../../../engine/src/internal/avatar/vrm/emotes.js";

const [file, ...rest] = process.argv.slice(2);
const who = rest[0] in AVATARS ? rest.shift() : "courier";
const { mesh, colors, glow } = buildAvatar(who), faces = mesh.faces(), emotes = makeEmotes();
const names = rest.length ? rest : Object.keys(CLIPS);
const S = 170, N = 8, parts = [];
for (const [r, name] of names.entries()) {
  const json = CLIPS[name] ? name : emotes[name].clip;
  for (let i = 0; i < N; i++) {
    const f = posed(faces, json, (i + 0.001) / (CLIPS[name]?.[2] ? N - 1 : N));
    f.push({ rgb: [70, 78, 92], p: [[-1.4, 0, -1.4], [-1.4, 0, 1.4], [1.4, 0, 1.4]] }, { rgb: [70, 78, 92], p: [[-1.4, 0, -1.4], [1.4, 0, 1.4], [1.4, 0, -1.4]] });
    for (const [v, yaw] of [Math.PI / 2, 0.35].entries()) {
      const px = render(f, { colors, glow, w: S, h: S, yaw, pitch: 0.1, center: [0, 0.95, 0], height: 2.15, bg: () => [30, 34, 44] });
      parts.push({ input: await picture(px, S, S).png().toBuffer(), left: i * S, top: (r * 2 + v) * S });
    }
  }
}
await sharp({ create: { width: S * N, height: S * 2 * names.length, channels: 3, background: "#000" } }).composite(parts).png().toFile(file);
