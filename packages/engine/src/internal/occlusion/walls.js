import { BackSide, DoubleSide, Matrix4, Quaternion, Vector3 } from "three";

/**
 * Smallest triangle kept (square metres). Small ones hide nothing, and each
 * edge of a sign or a table would open a hole in the wall behind it.
 */
const MIN_AREA = 4;

/** Work per frame while collecting (ms). */
const SLICE = 3;

const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _ab = new Vector3();
const _ac = new Vector3();

/** Is the mesh solid? Glass, cut-outs and effects hide nothing. */
export function isSolid(mesh) {
    const material = mesh.material;

    return (
        material != null &&
        !Array.isArray(material) &&
        material.visible !== false &&
        material.transparent !== true &&
        !(material.alphaTest > 0) &&
        material.alphaHash !== true &&
        !(material.opacity < 1) &&
        material.depthWrite !== false &&
        material.depthTest !== false &&
        material.colorWrite !== false &&
        material.wireframe !== true &&
        !(mesh.geometry.opts?.plugins?.length > 0)
    );
}

/**
 * Collects the large triangles of solid meshes into one list of world
 * positions, a little per frame. Triangles face the way they are drawn: a wall
 * seen from behind is not drawn, so it must not hide anything either.
 */
export function* collectWalls(meshes) {
    let out = new Float32Array(3 << 18);
    let n = 0;
    let start = performance.now();

    const push = (p) => {
        out[n++] = p.x;
        out[n++] = p.y;
        out[n++] = p.z;
    };

    for (const mesh of meshes) {
        const wrapper = mesh._single?.wrapper;
        const geometry = mesh.geometry;
        const position = geometry?.attributes?.position;

        if (wrapper == null || position == null) continue;

        geometry.getWrapperScale(_s, wrapper);
        geometry.getWrapperQuaternion(_q, wrapper);
        _m.compose(wrapper.position, _q, _s);

        const index = geometry.index;
        const count = index ? index.count : position.count;
        const { side } = mesh.material;
        const mirrored = _m.determinant() < 0;
        const flip = (side === BackSide) !== mirrored;

        for (let i = 0; i + 2 < count; i += 3) {
            if (i % 768 === 0 && performance.now() - start > SLICE) {
                yield;
                start = performance.now();
            }

            _a.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(_m);
            _b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1).applyMatrix4(_m);
            _c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2).applyMatrix4(_m);

            _ab.subVectors(_b, _a);
            _ac.subVectors(_c, _a);

            if (_ab.cross(_ac).length() * 0.5 < MIN_AREA) continue;

            if (n + 18 > out.length) {
                const larger = new Float32Array(out.length * 2);
                larger.set(out);
                out = larger;
            }

            if (side === DoubleSide || !flip) {
                push(_a);
                push(_b);
                push(_c);
            }
            if (side === DoubleSide || flip) {
                push(_a);
                push(_c);
                push(_b);
            }
        }
    }

    return out.slice(0, n);
}
