import Renderer from "./renderer";

import {
    FPS_FLAGS,
    STATIC_SHADOW_LIGHTS,
    IS_MIRROR_PASS_POSSIBLE,
    IS_STATIC_SHADOW_REFRESH_PENDING,
} from "./constants";

/**
 * True when every instance must stay in the buffers this frame (no frustum
 * culling, no lower LOD) because a pass that does not look through the main
 * camera is about to run: the on-demand static shadow map (lights in
 * STATIC_SHADOW_LIGHTS), or a water / reflector mirror pass.
 *
 * The instanced pipeline used to keep every instance whenever
 * `renderer.shadowMap.autoUpdate` was true. The lighting wrapper sets it
 * permanently (for the avatar-only real-time light), so culling and LODs were
 * never used: every mesh of the world was drawn at full detail from every spot.
 * One shared rule for the instanced geometry, the per-mesh cull and the octree
 * sorter.
 */
export function shadowPassNeedsAllInstances() {
    if (Renderer == null || Renderer.shadowMap == null) return false;
    const shadowMap = Renderer.shadowMap;
    // old behaviour (A/B switch), or no static shadow light registered
    if (FPS_FLAGS.instanceCull == false || STATIC_SHADOW_LIGHTS.size === 0) {
        return shadowMap.autoUpdate;
    }
    if (IS_MIRROR_PASS_POSSIBLE()) return true;
    if (shadowMap.enabled === false) return false;
    if (shadowMap.autoUpdate === false && shadowMap.needsUpdate !== true) return false;
    return IS_STATIC_SHADOW_REFRESH_PENDING();
}
