// @ts-check
//
// Adaptive render resolution driven by measured GPU time.
//
// Only the GPU cost depends on resolution, so the controller looks at
// EXT_disjoint_timer_query_webgl2 (GPU ms of the whole frame) instead of the
// frame time: a CPU-bound frame must not lower the resolution for nothing.
// Every WINDOW frames it takes the median GPU time; above TARGET_MS it lowers
// the pixel ratio one step, well below it raises it again (never above DPI).
// A step that does not cut the GPU time by 10 % is undone (CPU-bound frame).
//
// Off by default (ENABLED_BY_DEFAULT); `?autoquality=true|false` overrides, `?gputarget=12` sets the GPU
// budget in ms, `?mindpi=0.5` the lowest pixel ratio.
// Live state: `globalThis.$autoQuality` ({ pixelRatio, gpuMs, enabled }).

import conf from "./utils/params";
import { DPI } from "./constants";
import emitter from "./engine-emitter";
import { EngineEvents } from "./engine-events";
import Mediator from "./mediator";

const ENABLED_BY_DEFAULT = false;
const WINDOW = 45; // frames per decision
const STEP = 0.85; // pixel-ratio factor per step
const TARGET_MS = Number(conf.gputarget) > 0 ? Number(conf.gputarget) : 12;
const RAISE_BELOW = 0.6; // raise when median < 60 % of the target
const HOLD_FRAMES = 1800; // after a useless downscale, wait ~30 s at 60 fps
const MIN_PR = Math.min(
    DPI ?? 1,
    Number(conf.mindpi) > 0 ? Number(conf.mindpi) : 0.5
);

class AutoQuality {
    constructor() {
        this.enabled = false;
        this.pixelRatio = DPI;
        this.gpuMs = 0;
        this.samples = [];
        this.pending = [];
        this.query = null;
        this.cooldown = 0;
        /** @type {{from: number, gpuBefore: number} | null} */
        this.probe = null;
        this.renderer = null;
        this.gl = null;
        this.ext = null;
    }

    /** @param {import("three").WebGLRenderer} renderer */
    init(renderer) {
        const on = conf.autoquality === true || (conf.autoquality !== false && ENABLED_BY_DEFAULT);
        if (this.renderer || !on) return;
        const gl = renderer.getContext();
        // @ts-ignore
        const ext = gl.getExtension && gl.getExtension("EXT_disjoint_timer_query_webgl2");
        if (!ext) return; // no GPU timer (Safari, some Firefox): keep fixed DPI
        this.renderer = renderer;
        this.gl = /** @type {WebGL2RenderingContext} */ (gl);
        this.ext = ext;
        this.enabled = true;
        this.pixelRatio = renderer.getPixelRatio();
        emitter.on(EngineEvents.PRE_RENDER, this.begin);
        emitter.on(EngineEvents.POST_RENDER, this.end);
        // @ts-ignore
        globalThis.$autoQuality = this;
    }

    begin = () => {
        if (!this.enabled || this.query) return;
        const gl = this.gl;
        this.query = gl.createQuery();
        gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.query);
    };

    end = () => {
        if (!this.enabled || !this.query) return;
        const gl = this.gl;
        const ext = this.ext;
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        this.pending.push(this.query);
        this.query = null;

        // collect finished queries (results arrive 1-3 frames later)
        const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
        while (this.pending.length) {
            const q = this.pending[0];
            if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
            if (!disjoint) this.samples.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
            gl.deleteQuery(q);
            this.pending.shift();
        }
        if (this.pending.length > 8) {
            // driver never answers: give up quietly
            for (const q of this.pending) gl.deleteQuery(q);
            this.pending.length = 0;
        }

        if (this.cooldown > 0) {
            this.cooldown--;
            this.samples.length = 0;
            return;
        }
        if (this.samples.length < WINDOW) return;

        const s = this.samples.sort((a, b) => a - b);
        this.gpuMs = s[Math.floor(s.length / 2)];
        this.samples.length = 0;

        // Did the last downscale actually help? The GPU timer also counts
        // the time the GPU waits for a slow CPU to submit draw calls, so in a
        // CPU-bound (draw-call-bound) scene a lower resolution buys nothing:
        // put the old ratio back and stop trying for a while.
        if (this.probe) {
            const { from, gpuBefore } = this.probe;
            this.probe = null;
            if (this.gpuMs > gpuBefore * 0.9) {
                this.setPixelRatio(from);
                this.cooldown = HOLD_FRAMES;
                return;
            }
        }

        let pr = this.pixelRatio;
        if (this.gpuMs > TARGET_MS && pr > MIN_PR) {
            this.probe = { from: pr, gpuBefore: this.gpuMs };
            pr = Math.max(MIN_PR, pr * STEP);
        } else if (this.gpuMs < TARGET_MS * RAISE_BELOW && pr < DPI) {
            pr = Math.min(DPI, pr / STEP);
        }
        if (pr !== this.pixelRatio) this.setPixelRatio(pr);
    };

    /** @param {number} pr */
    setPixelRatio(pr) {
        this.pixelRatio = Math.round(pr * 100) / 100;
        this.renderer.setPixelRatio(this.pixelRatio);
        // keep the CSS size, only the drawing buffer changes
        this.renderer.setSize(Mediator.w, Mediator.h, false);
        this.cooldown = 10; // skip frames rendered at the old size
    }
}

export default new AutoQuality();
