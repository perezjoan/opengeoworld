import { AudioListener } from "three";


/**
 * @type {AudioListener}
 */
let audioListener = null;

audioListener = new AudioListener();

/*
The listener (and its AudioContext) is created when this module loads, before
any user gesture, so browsers start the context "suspended". Media elements
routed into a suspended context (video screens' positional audio) don't just
go silent: Chromium stops their clock, so the video froze on its first frames
until something else (joining voice) happened to resume it.
Resume it on the first gesture, and again on any later one if the browser
suspended it meanwhile. Each check is a no-op once the context is running.
*/
if (typeof window !== "undefined") {
    const resume = () => {
        const context = audioListener.context;
        if (context.state !== "running") context.resume().catch(() => {});
    };
    for (const type of ["pointerdown", "keydown", "touchend", "click"]) {
        window.addEventListener(type, resume, { capture: true, passive: true });
    }
}

export default audioListener;
