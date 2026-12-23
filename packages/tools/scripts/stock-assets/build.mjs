// Makes every stock file of the engine again (packages/engine/assets), the football field and
// ball of examples/football-demo and the music and flying courier of examples/demo-world:
//   node packages/tools/scripts/stock-assets/build.mjs [part ...]
// The files are in the repository: run this only after changing one of these scripts.
const PARTS = {
  avatars: () => import("./avatars.mjs").then((m) => m.avatars()),
  anims: () => import("./anims.mjs").then((m) => m.anims()),
  textures: () => import("./textures.mjs").then((m) => m.textures()),
  skies: () => import("./skies.mjs").then((m) => m.skies()),
  night: () => import("./skies.mjs").then((m) => m.night()), // part of skies
  envmaps: () => import("./skies.mjs").then((m) => m.envmaps()),
  fonts: () => import("./fonts.mjs").then((m) => m.fonts()),
  props: () => import("./props.mjs").then((m) => m.props()),
  courier: () => import("./props.mjs").then((m) => m.courier()), // part of props
  icons: () => import("./icons.mjs").then((m) => m.icons()),
  music: () => import("./music.mjs").then((m) => m.music()),
  copies: () => import("./copies.mjs").then((m) => m.copies()),
};
for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(PARTS).filter((p) => p !== "night" && p !== "courier")) {
  const t = Date.now(), said = await PARTS[name]();
  console.log(`${name}: ${said ?? "done"} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
}
