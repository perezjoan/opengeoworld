import { Vector3 } from "three";

import Camera from "../../camera";
import Renderer from "../renderer";
import { FPS_FLAGS, IS_EDIT_MODE, IS_MIRROR_PASS_POSSIBLE } from "../constants";
import { DepthMap } from "./depth-map";
import { DepthShot } from "./depth-shot";
import { collectWalls, isSolid } from "./walls";

/**
 * FPS: do not draw what is behind walls.
 *
 * The large solid triangles of the world are drawn into a tiny distance
 * picture from where the camera is. Getting it back from the graphics card
 * takes a frame or two, and the camera moves meanwhile: an answer that is
 * simply late makes objects appear late. So the walls in the picture are made
 * smaller, by as much as they can shift when the camera moves by `reach`
 * metres. What is still behind them is hidden from everywhere within that
 * reach, whichever way the camera turns, and the answer only counts as long as
 * the camera stays inside it.
 *
 * When in doubt (no answer yet, only partly in the picture, moved objects,
 * fast travel) an object is drawn.
 */

/** Frames without a change of the walls before they are collected again. */
const SETTLE_FRAMES = 45;

/** Meshes smaller than this (radius, metres) are no walls. */
const MIN_WALL_RADIUS = 3;

/** Reach: at rest, and how many frames of movement it must last (an answer takes 1 or 2). */
const REACH_REST = 0.15;
const REACH_FRAMES = 3;
const REACH_MAX = 4;

/** Answers remembered at once. */
const ANSWERS = 64;

class Occlusion {
    map = new DepthMap();
    shot = null;

    boxes = new Float32Array(6 * 4096);
    /** Number of the answer that says "hidden", per slot. 0 = draw it. */
    hiddenBy = new Uint32Array(4096);
    free = [];
    slots = 0;

    /** Meshes that may be walls. */
    solids = new Set();
    changedAt = -1;
    collecting = null;
    wallsReady = false;

    frame = 0;
    answer = 0;
    answerIds = new Uint32Array(ANSWERS);
    answerValid = new Uint8Array(ANSWERS);
    answerReach = new Float32Array(ANSWERS);
    answerCenters = Array.from({ length: ANSWERS }, () => new Vector3());

    active = false;
    speed = 0;
    frameTime = 0.03;
    lastTime = 0;
    position = new Vector3();
    lastPosition = new Vector3();
    direction = new Vector3();
    shotPosition = new Vector3(Infinity, 0, 0);
    shotDirection = new Vector3();
    shotReach = Infinity;

    // ---- objects -------------------------------------------------------

    /** A place for one object's box. Without a box it is never hidden. */
    track() {
        const slot = this.free.length ? this.free.pop() : this.slots++;

        if (slot >= this.hiddenBy.length) {
            const boxes = new Float32Array(this.boxes.length * 2);
            const hiddenBy = new Uint32Array(this.hiddenBy.length * 2);

            boxes.set(this.boxes);
            hiddenBy.set(this.hiddenBy);
            this.boxes = boxes;
            this.hiddenBy = hiddenBy;
        }

        this.clear(slot);

        return slot;
    }

    release(slot) {
        this.clear(slot);
        this.free.push(slot);
    }

    clear(slot) {
        this.boxes[slot * 6] = NaN;
        this.hiddenBy[slot] = 0;
    }

    /** The space an object takes, in world metres (a three Box3). */
    setBox(slot, { min, max }) {
        this.boxes.set([min.x, min.y, min.z, max.x, max.y, max.z], slot * 6);
        this.hiddenBy[slot] = 0;
    }

    /** Can this object be left out of the picture drawn now? */
    isHidden(slot) {
        const id = this.hiddenBy[slot];

        if (id === 0 || this.active === false) return false;

        const k = id % ANSWERS;

        return this.answerIds[k] === id && this.answerValid[k] === 1;
    }

    // ---- walls ---------------------------------------------------------

    addWall(mesh) {
        if (!(mesh._single?.sphere?.radius >= MIN_WALL_RADIUS) || !isSolid(mesh)) return;

        this.solids.add(mesh);
        this.changedAt = this.frame;
    }

    /** A wall that moves or goes away stops hiding things at once. */
    removeWall(mesh) {
        if (!this.solids.delete(mesh)) return;

        this.changedAt = this.frame;
        this.wallsReady = false;
        this.collecting = null;
        this._forget();
    }

    _restart = () => {
        this.shot = null;
        this.wallsReady = false;
        this.collecting = null;
        this.changedAt = this.frame;
        this._forget();
    };

    _forget() {
        this.answerIds.fill(0);
        this.shot?.cancel();
        this.shotPosition.set(Infinity, 0, 0);
    }

    _collect() {
        if (this.collecting == null) {
            if (this.changedAt < 0 || this.frame - this.changedAt < SETTLE_FRAMES) return;

            this.collecting = collectWalls([...this.solids]);
            this.changedAt = -1;
        }

        const { done, value } = this.collecting.next();

        if (!done) return;

        this.collecting = null;
        if (this.shot == null) {
            this.shot = new DepthShot(Renderer);
            // The graphics card lost everything it had, the walls too: measure them again.
            Renderer.domElement.addEventListener("webglcontextrestored", this._restart, { once: true });
        }
        this.shot.setWalls(value);
        this.wallsReady = value.length > 0;
        this._forget();
    }

    // ---- every frame ---------------------------------------------------

    /** Before anything is culled: which answers still count for this camera. */
    beginFrame(camera) {
        this.frame++;
        this.active = false;

        if (
            FPS_FLAGS.occlusion === false ||
            IS_EDIT_MODE ||
            camera !== Camera.current ||
            !camera.isPerspectiveCamera ||
            IS_MIRROR_PASS_POSSIBLE()
        ) {
            return;
        }

        this._collect();

        if (!this.wallsReady) return;

        this.position.setFromMatrixPosition(camera.matrixWorld);

        const now = performance.now();
        const seconds = (now - this.lastTime) / 1000;

        if (seconds > 0) {
            const speed = this.position.distanceTo(this.lastPosition) / seconds;

            // quick to rise, slow to fall
            this.speed = Math.max(Math.min(speed, 100), this.speed * 0.9);
            this.frameTime += (Math.min(seconds, 0.1) - this.frameTime) * 0.1;
        }

        this.lastTime = now;
        this.lastPosition.copy(this.position);

        const answer = this.shot.receive(this.map);

        if (answer != null && answer.center.distanceTo(this.position) <= answer.reach) {
            this._apply(answer);
        }

        for (let k = 0; k < ANSWERS; k++) {
            this.answerValid[k] =
                this.answerIds[k] !== 0 &&
                this.answerCenters[k].distanceTo(this.position) <= this.answerReach[k]
                    ? 1
                    : 0;
        }

        this.active = true;
    }

    _apply({ center, reach }) {
        const id = ++this.answer;
        const k = id % ANSWERS;

        this.answerIds[k] = id;
        this.answerReach[k] = reach;
        this.answerCenters[k].copy(center);

        const { boxes, hiddenBy, map } = this;

        for (let slot = 0, o = 0; slot < this.slots; slot++, o += 6) {
            if (Number.isNaN(boxes[o])) continue;

            const hidden = map.test(boxes, o);

            if (hidden === 1) hiddenBy[slot] = id;
            else if (hidden === 0) hiddenBy[slot] = 0;
        }
    }

    /** After the frame is drawn: ask for a new picture if the view changed. */
    endFrame(camera) {
        if (!this.active || this.shot.isPending) return;

        const reach = Math.min(REACH_MAX, REACH_REST + this.speed * this.frameTime * REACH_FRAMES);

        this.direction.set(0, 0, -1).transformDirection(camera.matrixWorld);

        if (
            this.shotPosition.distanceTo(this.position) < 0.03 &&
            this.shotDirection.dot(this.direction) > 0.9995 &&
            reach > this.shotReach * 0.7
        ) {
            return;
        }

        this.shot.take(camera, this.position, reach);
        this.shotPosition.copy(this.position);
        this.shotDirection.copy(this.direction);
        this.shotReach = reach;
    }
}

export default new Occlusion();
