// Copies the built-in files of the engine that this world uses from packages/engine/assets to
// public/engine-assets, so the site serves them itself (no CDN). Runs before every dev and build;
// the copy is not kept in git. The engine has more (avatars, props, skies, icons of its studio):
// add a path here when the world starts to use one.
import { cpSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FROM = fileURLToPath(new URL('../../../packages/engine/assets/', import.meta.url));
const TO = fileURLToPath(new URL('../public/engine-assets/', import.meta.url));

const USED = [
  'LICENSES.md', 'LICENSE-APACHE.txt',
  'js', // Draco and Basis decoders
  'detect-gpu', // table of graphics cards
  'jsons/anims.json', // default animations
  'vrms/far.vrm', // avatar seen from far away
  'images/avatar-pic.png',
  'fonts/droid-sans-bold',
  'textures/noise-diffuse.jpg', 'textures/noise-lighting.jpg',
  'textures/stars.jpg', 'textures/tunnel-normal.jpg', // the intro
  'terrain/grid.jpg', 'terrain/grass.jpg',
  'envmap/studio.hdr',
];

rmSync(TO, { recursive: true, force: true });
for (const path of USED) {
  if (!existsSync(FROM + path)) throw new Error(`packages/engine/assets/${path} is gone: update the list in copy-engine-assets.mjs`);
  cpSync(FROM + path, TO + path, { recursive: true });
}
// The engine loads its default avatar at every start: here that is ours (gen-avatar.mjs), and
// data/scene.base.json names no avatar of its own, so only one is downloaded.
cpSync(fileURLToPath(new URL('../public/assets/avatar/human.vrm', import.meta.url)), TO + 'vrms/courier.vrm');
console.log(`engine assets: ${USED.length} entries copied`);
