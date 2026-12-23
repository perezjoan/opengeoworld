// @ts-check
import conf from "./utils/params";
import { UAParser } from "./utils/ua-parser";
import offscreenWebglTest from "./utils/offscreen-webgl-test";
import { deferred } from "./utils/deferred";
import { Assets } from "./resources/assets";
import type { TierResult } from "detect-gpu";

export const FRONT_END = typeof window !== "undefined";

type ProcessLike = {
    env?: {
        NODE_ENV?: string;
    };
};

const NODE_PROCESS =
    "process" in globalThis
        ? (globalThis as typeof globalThis & { process?: ProcessLike }).process
        : undefined;

const uaParser = FRONT_END ? UAParser(navigator.userAgent) : null;

let isSafari = false;
let isFirefox = false;
let firefoxVersion = 0;

if (FRONT_END) {
    //
    if (NODE_PROCESS?.env?.NODE_ENV === "development") {
        //
        globalThis["$uaParser"] = uaParser;
    }

    const browser = uaParser.browser;
    isSafari = browser?.name === "Safari";
    isFirefox = browser?.name === "Firefox";
    firefoxVersion = isFirefox ? parseInt(browser?.major ?? 0) : -1;
}

export const OS = FRONT_END ? uaParser.os : null;

const deviceType = FRONT_END ? uaParser.device.type : null;

export let IS_DESKTOP = deviceType != "tablet" && deviceType != "mobile";

export let IS_MOBILE = IS_DESKTOP != true;

export const IS_MAC = FRONT_END ? uaParser.os?.name === "Mac OS" : false;

export const IS_TOUCH = IS_MOBILE;

export let CANVAS = null;

if (FRONT_END) {
    CANVAS = document.createElement("canvas");
    CANVAS.style.width = "100%";
    CANVAS.style.height = "100%";
    CANVAS.style.outline = "none";
    CANVAS.style.position = "absolute";
    CANVAS.style.left = 0;
    CANVAS.style.top = 0;
    CANVAS.style.maxWidth = "100%";
    CANVAS.style.maxHeight = "100%";
    CANVAS.id = "game-canvas";
}

export const FPS = Number(conf.fps);

export const IS_POINTER_LOCK = () =>
    FRONT_END ? document.pointerLockElement === CANVAS : null;

export const DEBUG = conf.debug;

export const DEBUG_PHYSICS = conf.debugphysics;

export const DEBUG_COLLISION = conf.debugCollision;

export const DEBUG_BOX = conf.debugbox;

export const FBO_DEBUG = conf.debugfbo;

export const STATS = conf.stats;

export const DEBUG_AUDIO = conf.debugaudio == true;

// `?dpi=0.75` overrides the render pixel ratio (0.25 - 2) for testing / slow GPUs.
const DPI_PARAM = Number(conf.dpi);
export let DPI = FRONT_END
    ? DPI_PARAM > 0
        ? Math.min(Math.max(DPI_PARAM, 0.25), 2)
        : Math.min(window.devicePixelRatio, 2)
    : null;
// export let DPI = FRONT_END ? 1 : null;

export let REAL_DPI = DPI;

export let SET_REAL_DPI = function (val) {
    REAL_DPI = val;
};

export const QUALITIES = {
    HIGH: "high",
    MEDIUM: "medium",
    LOW: "low",
} as const;

// export let QUALITY = IS_MOBILE ? QUALITIES.LOW : QUALITIES.HIGH;
// `?quality=medium|low` renders at 0.8x / 0.6x resolution (see utils/resizer.js).
export let QUALITY: (typeof QUALITIES)[keyof typeof QUALITIES] =
    conf.quality === QUALITIES.MEDIUM || conf.quality === QUALITIES.LOW
        ? conf.quality
        : QUALITIES.HIGH;

export const WEB_WORKER_SUPPORT = typeof Worker !== "undefined";

export const WEBWORK_DELAY = conf.webworkdelay ? conf.webworkdelay : false;

export const DEBUG_WEBWORK = conf.webwork == true;

let canvasTest = FRONT_END ? document.createElement("canvas") : null;

export let SUPPORT_OFFSCREEN_CANVAS = canvasTest
    ? typeof canvasTest.transferControlToOffscreen === "function"
    : false;

canvasTest = null;

export let SUPPORT_OFFSCREEN_CANVAS_WEBGL = offscreenWebglTest(
    SUPPORT_OFFSCREEN_CANVAS,
    WEB_WORKER_SUPPORT
);

export let BITMAP_SUPPORT =
    typeof createImageBitmap !== "undefined" &&
    !isSafari &&
    !(isFirefox && firefoxVersion < 98);

export let GPU_TIER: TierResult = {} as TierResult;

/** Resolves once GPU_TIER is known: the world loads without waiting for it. */
export let GPU_TIER_READY: Promise<void> = Promise.resolve();

export const SET_GPU_TIER_READY = function (val: Promise<void>) {
    GPU_TIER_READY = val;
};

export let SET_GPU_TIER = function (val: TierResult) {
    console.log("GPU TIER : ", val);
    GPU_TIER = val;
};

export let COMPRESSED_SUPPORT = false;

export let SET_COMPRESSED_SUPPORT = function (values) {
    let support = false;

    for (const property in values) {
        support = support || values[property];
    }

    COMPRESSED_SUPPORT = support;

    // console.log("COMPRESSED_SUPPORT", COMPRESSED_SUPPORT);
};

export const LANDSCAPE = "landscape";

export const PORTRAIT = "portrait";

export let ORIENTATION = null;

export let SET_ORIENTATION = function (val) {
    ORIENTATION = val;
};

export let CSS_CANVAS = null;

export function SET_CSS_CANVAS(val) {
    CSS_CANVAS = val;
}
export let CSS_FACTOR = 60;

export let VIEW = {
    w: 0,
    h: 0,
};

export let REAL_VIEW = {
    w: 0,
    h: 0,
};

export let SET_VIEW = (w, h) => {
    VIEW.w = w;
    VIEW.h = h;
};

export let SET_REAL_VIEW = (w, h) => {
    REAL_VIEW.w = w;
    REAL_VIEW.h = h;
};

export let IS_VR_SUPPORTED = null;

export const SET_VR_SUPPORTED = (val) => {
    IS_VR_SUPPORTED = val;
};

export let IS_VR = false;

export const SET_VR = (val) => {
    IS_VR = val;
};

export let SHADOW_NEEDS_UPDATE = false;

export function SET_SHADOW_NEEDS_UPDATE(val) {
    SHADOW_NEEDS_UPDATE = val;
}

if (FRONT_END) {
    // @ts-ignore
    window.SET_SHADOW_NEEDS_UPDATE = SET_SHADOW_NEEDS_UPDATE;
}

// FPS: lights whose shadow map is rendered only on demand (shadow.autoUpdate
// = false, shadow.needsUpdate = true for one frame). Instanced culling must
// keep every instance in the buffers only on the frame such a map is redrawn,
// not on every frame just because renderer.shadowMap.autoUpdate is on.
export const STATIC_SHADOW_LIGHTS = new Set<any>();

// FPS A/B switches (window.__FPS_FLAGS in the browser console).
export const FPS_FLAGS = {
    // skip the water reflection pass when the water plane cannot be seen
    waterSkip: true,
    // per-instance frustum culling also while real-time shadows are on
    instanceCull: true,
    // per-mesh frustum culling with each mesh's own bounds
    meshCull: true,
    // also skip meshes narrower than this many CSS pixels on screen (bounding
    // sphere diameter, 0 = off). 8 px: only objects you can barely see go.
    // (The first version used the radius in drawing-buffer pixels at 20,
    // i.e. objects up to ~40 px wide vanished visibly close to the avatar.)
    minPixels: 8,
    // distance culling: hide instanced (static) meshes whose own bounding
    // sphere is farther than this many metres from the camera (Infinity = off)
    maxDistance: Infinity,
    // same for the meshes of animated ("classic", cloned) models. Off by
    // default: at 60 m the zen-garden yoga people visibly vanished from the
    // plaza view, for only ~2-4 ms of CPU.
    animMaxDistance: Infinity,
    // do not draw what is behind walls (see occlusion/index.js)
    occlusion: true,
    // physics: before each step refresh only the bodies (and their parents)
    // instead of the whole scene; the frame is drawn after its own full
    // update anyway (see rapier-physics-engine.ts). false = the whole scene
    // once per frame, on the first step.
    physicsBodiesOnly: true,
};

if (FRONT_END) {
    // @ts-ignore
    window.__FPS_FLAGS = FPS_FLAGS;
}

// FPS: water / reflector meshes. While one of them can render its mirror
// pass, culling against the main camera is skipped (the mirror camera looks
// elsewhere and must still see everything), i.e. the old behaviour.
export const MIRROR_OBJECTS = new Set<any>();

export function IS_MIRROR_PASS_POSSIBLE(): boolean {
    for (const object of MIRROR_OBJECTS) {
        if (object.visible == false) continue;

        const e = object.matrixWorld.elements;
        let finite = true;
        for (let i = 0; i < 16; i++) {
            if (!Number.isFinite(e[i])) { finite = false; break; }
        }
        if (!finite) continue;

        let root = object;
        while (root.parent != null) root = root.parent;
        if (root.isScene) return true;
    }
    return false;
}

export function IS_STATIC_SHADOW_REFRESH_PENDING(): boolean {
    for (const light of STATIC_SHADOW_LIGHTS) {
        if (light.castShadow !== true || !light.shadow) continue;
        if (light.shadow.autoUpdate !== true && light.shadow.needsUpdate !== true) continue;

        // only lights of the rendered scene: three.js never clears
        // needsUpdate on a light left in a detached (old) space, which would
        // otherwise keep culling off for good after a space change
        let root = light;
        while (root.parent != null) root = root.parent;
        if (root.isScene) return true;
    }
    return false;
}

export const DEFAULT_PLAYER_AVATAR_PICTURE = Assets.images.avatarPic;

export const DEFAULT_AVATAR_VRM = Assets.vrms.default;

export const LOD_VRM_DISTANCE = 150;

export const LOD_VRM_VISIBILITY = 300;

export const LOD_VRM = Assets.vrms.lod;

export const FPS_BAKING = 60;

export const MAX_INSTANCES = 200;

export const MINIMUM_VRM_BOX = 1.0;

export const MAXIMUM_VRM_BOX = 2.7;

export const MINIMUM_MIX_RATIO = (1 * MINIMUM_VRM_BOX) / MAXIMUM_VRM_BOX;

export const GLOBAL_TEXT_SCALE = 0.02 * 0.4;

export let FONT_DISTANCE_RANGE_FIELD = 0;

export let SET_FONT_DISTANCE_RANGE_FIELD = function (val) {
    FONT_DISTANCE_RANGE_FIELD = val;
};

export const CAMERA_LAYERS = {
    DYNAMIC: 1,
    EDITOR: 2,
};

let userInteraction = deferred();

export const USER_INTERACTED = userInteraction.promise;

export const SET_USER_INTERACTED = () => {
    // console.trace("SET_USER_INTERACTED", val);
    userInteraction.resolve(true);
};

{
    if (FRONT_END) {
        const handleUserInteraction = () => {
            SET_USER_INTERACTED();
        };

        const opts = { once: true, capture: true };
        window.addEventListener("touchend", handleUserInteraction, opts);
        window.addEventListener("click", handleUserInteraction, opts);
    }
}

export let IS_EDIT_MODE = false;

export const SET_EDIT_MODE = (val: boolean) => {
    //
    IS_EDIT_MODE = val;
};

export let IS_SERVER_MODE = typeof window === "undefined";

export const SET_SERVER_MODE = (val: boolean) => {
    if (typeof window === "undefined") {
        console.error("Cannot disable server mode in non-web build");
        return;
    }
    IS_SERVER_MODE = val;
};
