import {
    BufferAttribute,
    BufferGeometry,
    Color,
    GLSL3,
    Mesh,
    NearestFilter,
    NoBlending,
    PerspectiveCamera,
    RawShaderMaterial,
    Scene,
    Sphere,
    Vector2,
    Vector3,
    WebGLRenderTarget,
} from "three";

import { MAP_HEIGHT, MAP_WIDTH, NO_WALL } from "./depth-map";

/** The picture sees this much more than the screen on each side. */
const WIDER = 1.35;

/** The walls are drawn this much finer than the picture that is kept. */
const FINER = 4;

/** A gap that opens less than this within the reach does not matter (pixels of the picture). */
const GAP = 2;

const HEAD = /* glsl */ `precision highp float;
precision highp int;
precision highp sampler2D;

vec4 pack(float d) {
    float v = floor(clamp(d / ${NO_WALL}.0, 0.0, 1.0) * 16777215.0);
    return vec4(floor(v / 65536.0), floor(mod(v, 65536.0) / 256.0), mod(v, 256.0), 255.0) / 255.0;
}

// coarser (4 %), in one channel; 0 = none
float packEdge(float d) { return ceil(log2(1.0 + d) * 23.0) / 255.0; }

float unpack(vec4 c) {
    c = floor(c * 255.0 + 0.5);
    return (c.r * 65536.0 + c.g * 256.0 + c.b) / 16777215.0 * ${NO_WALL}.0;
}
`;

const WALLS_VERTEX = /* glsl */ `${HEAD}
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
out float vDistance;
void main() {
    vec4 p = viewMatrix * vec4(position, 1.0);
    vDistance = -p.z;
    gl_Position = projectionMatrix * p;
}`;

const WALLS_FRAGMENT = /* glsl */ `${HEAD}
in float vDistance;
out vec4 result;
void main() { result = pack(vDistance); }`;

const QUAD_VERTEX = /* glsl */ `${HEAD}
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// The farthest of FINER x FINER pixels: a gap between two walls must not close.
// Where a wall ends with something farther right beside it, nobody knows what
// is behind that edge, and a small step can show it: the distance of such an
// edge goes in the fourth channel, and the wall it belongs to counts as open
// near it. On a flat
// wall 1 / distance changes evenly from pixel to pixel, at such an edge it
// jumps. (Where two walls meet in a corner it bends: twice as much over twice
// the width, so that is taken off.) Jumps too small to open a gap within the
// reach do not matter.
const SHRINK_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D map;
uniform vec2 shift;
out vec4 result;
float at(ivec2 p) {
    return unpack(texelFetch(map, clamp(p, ivec2(0), textureSize(map, 0) - 1), 0));
}
float jumpAt(ivec2 q, float near, ivec2 side) {
    float one = 2.0 * near - 1.0 / at(q - side) - 1.0 / at(q + side);
    float two = 2.0 * near - 1.0 / at(q - 2 * side) - 1.0 / at(q + 2 * side);
    return 2.0 * one - two;
}
void main() {
    ivec2 p = ivec2(gl_FragCoord.xy) * ${FINER};
    float farthest = 0.0;
    float edge = 0.0;
    for (int y = 0; y < ${FINER}; y++) {
        for (int x = 0; x < ${FINER}; x++) {
            ivec2 q = p + ivec2(x, y);
            float d = at(q);
            farthest = max(farthest, d);
            float jump = max(jumpAt(q, 1.0 / d, ivec2(1, 0)), jumpAt(q, 1.0 / d, ivec2(0, 1)));
            if (jump * max(shift.x, shift.y) > ${GAP}.0) edge = max(edge, d);
        }
    }
    result = vec4(pack(farthest).rgb, packEdge(edge));
}`;

// The farthest around each pixel, as wide as the wall in it can shift. In the
// last step, pixels with an edge of their own wall that near are opened.
const ERODE_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D map;
uniform sampler2D original;
uniform vec2 shift;
uniform float done;
uniform float stride;
uniform bool last;
out vec4 result;
void main() {
    ivec2 size = ivec2(${MAP_WIDTH}, ${MAP_HEIGHT});
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec4 before = texelFetch(original, p, 0);
    float wall = unpack(before);
    vec2 radius = ceil(shift / max(wall, 0.01)) + 1.0;
    vec4 found = texelFetch(map, p, 0);
    float farthest = unpack(found);
    float edge = found.a;
    ivec2 s = ivec2(clamp(radius - done, vec2(0.0), vec2(stride)));
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec4 other = texelFetch(map, clamp(p + ivec2(x, y) * s, ivec2(0), size - 1), 0);
            farthest = max(farthest, unpack(other));
            edge = max(edge, other.a);
        }
    }
    if (last) {
        bool open = before.a > 0.0 || edge >= packEdge(wall * 0.9) || max(radius.x, radius.y) > 63.0;
        result = pack(open ? ${NO_WALL}.0 : farthest);
    } else {
        result = vec4(pack(farthest).rgb, edge);
    }
}`;

const _clearColor = new Color();

const target = (w, h, depthBuffer = false) =>
    new WebGLRenderTarget(w, h, {
        minFilter: NearestFilter,
        magFilter: NearestFilter,
        generateMipmaps: false,
        depthBuffer,
    });

const shader = (vertexShader, fragmentShader, uniforms = {}, depth = false) =>
    new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader,
        fragmentShader,
        uniforms,
        blending: NoBlending,
        depthTest: depth,
        depthWrite: depth,
    });

/** Takes the distance pictures and brings them back without making anybody wait. */
export class DepthShot {
    pending = null;

    constructor(renderer) {
        this.renderer = renderer;

        this.full = target(MAP_WIDTH * FINER, MAP_HEIGHT * FINER, true);
        this.small = target(MAP_WIDTH, MAP_HEIGHT);
        this.ping = target(MAP_WIDTH, MAP_HEIGHT);
        this.pong = target(MAP_WIDTH, MAP_HEIGHT);

        this.eye = new PerspectiveCamera(90, 2, 0.1, NO_WALL);
        this.eye.matrixAutoUpdate = false;
        this.eye.matrixWorldAutoUpdate = false;

        this.walls = new Mesh(
            new BufferGeometry(),
            shader(WALLS_VERTEX, WALLS_FRAGMENT, {}, true)
        );
        this.walls.frustumCulled = false;
        this.wallScene = new Scene().add(this.walls);
        this.wallScene.matrixWorldAutoUpdate = false;

        // how far, in pixels, a wall at distance 1 shifts within the reach
        const shift = { value: new Vector2() };

        this.shrink = shader(QUAD_VERTEX, SHRINK_FRAGMENT, {
            map: { value: this.full.texture },
            shift,
        });
        this.erode = shader(QUAD_VERTEX, ERODE_FRAGMENT, {
            map: { value: null },
            original: { value: this.small.texture },
            shift,
            done: { value: 0 },
            stride: { value: 1 },
            last: { value: false },
        });

        this.quad = new Mesh(
            new BufferGeometry().setAttribute(
                "position",
                new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
            ),
            this.shrink
        );
        this.quad.frustumCulled = false;
        this.quadScene = new Scene().add(this.quad);
        this.quadScene.matrixWorldAutoUpdate = false;

        const gl = renderer.getContext();

        this.bytes = new Uint8Array(MAP_WIDTH * MAP_HEIGHT * 4);
        this.buffer = gl.createBuffer();
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
        gl.bufferData(gl.PIXEL_PACK_BUFFER, this.bytes.length, gl.STREAM_READ);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    }

    get isPending() {
        return this.pending != null;
    }

    setWalls(positions) {
        const attribute = new BufferAttribute(positions, 3);

        // only the graphics card needs the list
        attribute.onUpload(() => (attribute.array = null));

        this.walls.geometry.dispose();
        this.walls.geometry = new BufferGeometry().setAttribute("position", attribute);
        // three would measure it from the list, after it is gone
        this.walls.geometry.boundingSphere = new Sphere();
        this.triangles = positions.length / 9;
    }

    cancel() {
        if (this.pending == null) return;

        this.renderer.getContext().deleteSync(this.pending.sync);
        this.pending = null;
    }

    take(camera, position, reach) {
        const { renderer, eye } = this;
        const gl = renderer.getContext();
        const { uniforms } = this.erode;

        // the same view, a little wider
        const tanX = WIDER / camera.projectionMatrix.elements[0];
        const tanY = WIDER / camera.projectionMatrix.elements[5];
        const { near } = camera;
        const { far } = eye;

        eye.matrixWorld.copy(camera.matrixWorld);
        eye.matrixWorldInverse.copy(camera.matrixWorld).invert();
        eye.projectionMatrix.makePerspective(
            -tanX * near,
            tanX * near,
            tanY * near,
            -tanY * near,
            near,
            far
        );
        eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();

        uniforms.shift.value.set(
            ((reach / tanX) * MAP_WIDTH) / 2,
            ((reach / tanY) * MAP_HEIGHT) / 2
        );

        const previousTarget = renderer.getRenderTarget();
        const previousAlpha = renderer.getClearAlpha();
        const { autoClear } = renderer;
        const shadows = renderer.shadowMap.enabled;

        renderer.getClearColor(_clearColor);
        renderer.shadowMap.enabled = false;
        renderer.autoClear = false;

        try {
            // white = no wall
            renderer.setRenderTarget(this.full);
            renderer.setClearColor(0xffffff, 1);
            renderer.clear(true, true, false);
            renderer.render(this.wallScene, eye);

            this.quad.material = this.shrink;
            renderer.setRenderTarget(this.small);
            renderer.render(this.quadScene, eye);

            this.quad.material = this.erode;

            let from = this.small;
            let to = this.ping;

            for (let stride = 1, done = 0; stride <= 32; done += stride, stride *= 2) {
                uniforms.map.value = from.texture;
                uniforms.done.value = done;
                uniforms.stride.value = stride;
                uniforms.last.value = stride === 32;
                renderer.setRenderTarget(to);
                renderer.render(this.quadScene, eye);
                from = to;
                to = from === this.ping ? this.pong : this.ping;
            }

            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
            gl.readPixels(0, 0, MAP_WIDTH, MAP_HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, 0);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        } finally {
            renderer.setRenderTarget(previousTarget);
            renderer.setClearColor(_clearColor, previousAlpha);
            renderer.autoClear = autoClear;
            renderer.shadowMap.enabled = shadows;
        }

        this.pending = {
            sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0),
            view: eye.matrixWorldInverse.clone(),
            center: new Vector3().copy(position),
            reach,
            tanX,
            tanY,
        };
        gl.flush();
    }

    /** Fills `map` with the picture asked for, once the graphics card has it. */
    receive(map) {
        const shot = this.pending;

        if (shot == null) return null;

        const gl = this.renderer.getContext();

        if (gl.getSyncParameter(shot.sync, gl.SYNC_STATUS) !== gl.SIGNALED) return null;

        gl.deleteSync(shot.sync);
        this.pending = null;

        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.bytes);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);

        map.view.copy(shot.view);
        map.tanX = shot.tanX;
        map.tanY = shot.tanY;
        map.setPacked(this.bytes);

        return shot;
    }
}
