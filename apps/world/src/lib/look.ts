// The look of the world, fitted to the place: the base scene (public/data/scene.base.json) holds the
// sky, the haze colours, the sun colour and the tone mapping; here the distances that depend on the
// size of the place are set from its radius:
//   - haze: the distance fog starts and ends with the place's size, and the border of the terrain
//     square fades into the sky (edge fog), so the end of the data never shows as a cliff;
//   - sun: one static shadow map covering the whole place (rendered once, not every frame), with
//     the sun in the south (north in the southern hemisphere), like the shadows in the aerial photos.

import type { Space } from "@opengeoworld/engine";
import type { PlaceMeta } from "@/lib/place";

/** Half size of the terrain square the web app builds (apps/web/src/mesh.js terrainHalfSize). */
const terrainHalfSize = (radius: number) => radius * 1.1;

/** Sun direction (from the sun to the ground) for the northern hemisphere: from the south-south-west, ~50 deg up. */
const SUN = { x: 0.35, y: -1, z: -0.75 };

export function applyLook(comps: Record<string, any>, meta: PlaceMeta) {
  const radius = meta.radius_m && meta.radius_m > 0 ? meta.radius_m : 800;
  const half = terrainHalfSize(radius);

  const fog = Object.values(comps).find((c: any) => c.type === "fog");
  if (fog) {
    // light haze: the edge fog hides the border, so the distance fog only adds depth
    fog.near = Math.round(radius * 0.35);
    fog.far = Math.round(radius * 3.5);
    fog.edgeNear = Math.round(half * 0.8);
    fog.edgeFar = Math.round(half * 0.99);
  }

  const lighting = Object.values(comps).find((c: any) => c.type === "lighting");
  if (lighting) {
    const lat = meta.origin?.lat ?? 45;
    const south = lat >= 0 ? 1 : -1;
    // a higher sun in the tropics (shorter shadows, like the aerial photos there): ~50 deg up beyond
    // 30 deg of latitude, rising to 65 deg near the equator
    const up = Math.abs(lat) < 30 ? -Math.tan((Math.min(65, 80 - Math.abs(lat)) * Math.PI) / 180) * Math.hypot(SUN.x, SUN.z) : SUN.y;
    const dir = { x: SUN.x, y: up, z: SUN.z * south };
    const len = Math.hypot(dir.x, dir.y, dir.z);
    const dist = 2500; // far enough above the highest peak of a ~1 km place
    lighting.lightDirection = { x: dir.x / len, y: dir.y / len, z: dir.z / len };
    lighting.lightPosition = { x: (-dir.x / len) * dist, y: (-dir.y / len) * dist, z: (-dir.z / len) * dist };
    // the light's square frustum must hold the whole terrain square seen from the sun
    lighting.size = Math.round(half * 2.4);
    lighting.near = 10;
    lighting.far = dist * 2;
  }
}

/**
 * Once the space is loaded: the sky lights the place (its cube map, already made for the background
 * and the haze, becomes the environment map: blue from above, haze from the sides, no extra cost),
 * and the place's textures get anisotropic filtering (the GLB does not carry it), so the aerial
 * photo stays sharp at grazing angles instead of blurring a few hundred metres away.
 */
export function polishSpace(space: Space) {
  const background = space.components.byId("background") as any;
  const sky = background?._background?.getRaw?.();
  if (sky?.isTexture) space.scene.environment = sky;

  // the engine draws the model through its own meshes (a lit and an unlit copy of each material,
  // sharing the textures), so walk the whole scene
  space.scene.traverse((o: any) => {
    const materials = [o.material, o.lightingMaterial].flat().filter(Boolean);
    for (const m of materials) {
      if (m.map && m.map.anisotropy < ANISOTROPY) {
        m.map.anisotropy = ANISOTROPY;
        if (m.map.image) m.map.needsUpdate = true; // not loaded yet: applied at upload
      }
    }
  });
}

/** Anisotropic filtering of the place's textures (clamped by three.js to what the GPU offers);
 *  4 on phones and tablets, where texture bandwidth is dearer. */
const ANISOTROPY =
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches ? 4 : 8;
