import { Matrix4 } from "three";

/**
 * A small picture of how far the solid walls are around one point of view,
 * read back from the graphics card, and the question it answers: is this box
 * behind them?
 *
 * Distances are measured along the view direction. Level 0 is the picture as
 * received (row 0 at the bottom); each next level keeps the FARTHEST distance
 * of 2 x 2 pixels, so a level never claims more cover than there is.
 */

export const MAP_WIDTH = 256;
export const MAP_HEIGHT = 128;

/** Distance written where there is no wall. */
export const NO_WALL = 2000;

export class DepthMap {
    view = new Matrix4();

    /** Half width / half height of the picture at distance 1. */
    tanX = 1;
    tanY = 1;

    levels = [];

    constructor() {
        for (let w = MAP_WIDTH, h = MAP_HEIGHT; h >= 1; w >>= 1, h >>= 1) {
            this.levels.push({ w, h, data: new Float32Array(w * h) });
        }
    }

    /** Distances packed in RGB (24 bits), as written by the depth shaders. */
    setPacked(bytes) {
        const data = this.levels[0].data;
        const scale = NO_WALL / 16777215;

        for (let i = 0, j = 0; i < data.length; i++, j += 4) {
            data[i] = (bytes[j] * 65536 + bytes[j + 1] * 256 + bytes[j + 2]) * scale;
        }

        this.buildLevels();
    }

    buildLevels() {
        for (let l = 1; l < this.levels.length; l++) {
            const from = this.levels[l - 1];
            const to = this.levels[l];

            for (let y = 0, o = 0; y < to.h; y++) {
                let i = y * 2 * from.w;

                for (let x = 0; x < to.w; x++, i += 2, o++) {
                    to.data[o] = Math.max(
                        from.data[i],
                        from.data[i + 1],
                        from.data[i + from.w],
                        from.data[i + from.w + 1]
                    );
                }
            }
        }
    }

    /**
     * Boxes are 6 numbers: min x, y, z, max x, y, z.
     * Returns 1 = behind the walls, 0 = may be seen, -1 = not (all) in this picture.
     */
    test(boxes, o) {
        const e = this.view.elements;
        const hx = (boxes[o + 3] - boxes[o]) / 2;
        const hy = (boxes[o + 4] - boxes[o + 1]) / 2;
        const hz = (boxes[o + 5] - boxes[o + 2]) / 2;
        const mx = boxes[o] + hx;
        const my = boxes[o + 1] + hy;
        const mz = boxes[o + 2] + hz;

        // centre and the three half edges, seen from the camera (z = distance)
        const cz = -(e[2] * mx + e[6] * my + e[10] * mz + e[14]);
        const az = -e[2] * hx;
        const bz = -e[6] * hy;
        const dz = -e[10] * hz;

        const near = cz - Math.abs(az) - Math.abs(bz) - Math.abs(dz);

        if (near < 0.2) return -1;

        const cx = e[0] * mx + e[4] * my + e[8] * mz + e[12];
        const cy = e[1] * mx + e[5] * my + e[9] * mz + e[13];
        const ax = e[0] * hx;
        const ay = e[1] * hx;
        const bx = e[4] * hy;
        const by = e[5] * hy;
        const dx = e[8] * hz;
        const dy = e[9] * hz;

        let x0 = Infinity;
        let x1 = -Infinity;
        let y0 = Infinity;
        let y1 = -Infinity;

        for (let k = 0; k < 8; k++) {
            const i = k & 1 ? 1 : -1;
            const j = k & 2 ? 1 : -1;
            const l = k & 4 ? 1 : -1;
            const z = cz + i * az + j * bz + l * dz;
            const x = (cx + i * ax + j * bx + l * dx) / z;
            const y = (cy + i * ay + j * by + l * dy) / z;

            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        }

        if (x0 < -this.tanX || x1 > this.tanX || y0 < -this.tanY || y1 > this.tanY) {
            return -1;
        }

        let px0 = Math.floor((x0 / this.tanX + 1) * 0.5 * MAP_WIDTH);
        let px1 = Math.floor((x1 / this.tanX + 1) * 0.5 * MAP_WIDTH);
        let py0 = Math.floor((y0 / this.tanY + 1) * 0.5 * MAP_HEIGHT);
        let py1 = Math.floor((y1 / this.tanY + 1) * 0.5 * MAP_HEIGHT);
        let l = 0;

        while (l < this.levels.length - 1 && (px1 - px0 > 5 || py1 - py0 > 5)) {
            px0 >>= 1;
            px1 >>= 1;
            py0 >>= 1;
            py1 >>= 1;
            l++;
        }

        const { w, h, data } = this.levels[l];

        px1 = Math.min(px1, w - 1);
        py1 = Math.min(py1, h - 1);

        // a wall must be clearly in front: an object never hides itself
        const limit = near * 0.99 - 0.1;

        for (let y = py0; y <= py1; y++) {
            for (let x = px0; x <= px1; x++) {
                if (data[y * w + x] >= limit) return 0;
            }
        }

        return 1;
    }
}
