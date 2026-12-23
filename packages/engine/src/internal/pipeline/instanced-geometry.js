import {
    InstancedBufferGeometry,
    InstancedBufferAttribute,
    BufferAttribute,
    Vector3,
    Sphere,
    DynamicDrawUsage,
    Matrix4,
    Quaternion,
    // Mesh,
    // SphereGeometry,
    // MeshBasicMaterial
} from "three";

import Camera from "../../camera";

let temp1 = new Vector3();

const AWAY = 1000000;

import Renderer from "../renderer";

import { shadowPassNeedsAllInstances } from "../shadow-refresh";

import { FPS_FLAGS } from "../constants";

import { getFrame } from "../utils/frame-counter";

/**
 * True when every instance must stay in the buffers this frame (static shadow
 * map refresh or mirror pass). One shared rule, see shadowPassNeedsAllInstances.
 */
export function isFullShadowRefresh() {
    return shadowPassNeedsAllInstances();
}

const _ownSphere = new Sphere();
const _camWorldPos = new Vector3();

let _pixelScale = 0;
let _pixelScaleFrame = null;
let _pixelScaleFov = null;

/**
 * CSS pixels on screen per unit of (size / distance), read once per frame.
 * CSS pixels, so a limit means the same on every screen and quality setting
 * (drawing-buffer pixels change with DPR / ?quality).
 */
function getPixelScale(camera) {
    const frame = getFrame();

    if (_pixelScaleFrame !== frame || _pixelScaleFov !== camera.fov) {
        const el = Renderer.domElement;
        const cssHeight = el.clientHeight || el.height / (Renderer.getPixelRatio?.() || 1);

        _pixelScale = (cssHeight * 0.5) / Math.tan((camera.fov * Math.PI) / 360);
        _pixelScaleFrame = frame;
        _pixelScaleFov = camera.fov;
    }

    return _pixelScale;
}

const START_LEVEL = 1;

const MULTIPLE = 25;

const DISTANCES = [0, 150, 250];

const tempQuat = new Quaternion();

const tempv3 = new Vector3();

const tempScale = new Vector3(1, 1, 1);

const tempPos = new Vector3();
const tempWrapperScale = new Vector3(1, 1, 1);
const tempWorldSphere = new Sphere();
const tempWrapperQuat = new Quaternion();
const yAxis = new Vector3(0, 1, 0);

import { radixSort } from "three/addons/utils/SortUtils.js";

/** Plain copy of a geometry attribute: de-interleaved, item size and `normalized` kept. */
function copyAttribute(attribute) {
    if (attribute.isInterleavedBufferAttribute) {
        const { array, itemSize, normalized } = attribute.clone();

        return new BufferAttribute(array, itemSize, normalized);
    }

    return new BufferAttribute(
        attribute.array,
        attribute.itemSize,
        attribute.normalized
    );
}

export default class GeometryInstancer extends InstancedBufferGeometry {
    constructor(geometry, opts = {}) {
        super();

        this.opts = opts;

        this.projMatrix = new Matrix4();

        this.isLOD = geometry.lod != undefined;

        if (this.isLOD == true) {
            this._lods = [];
        }

        this.isStatic = opts.isStatic != null ? opts.isStatic : false;

        if (opts.boundingSphere == null) {
            geometry.computeBoundingSphere();
        }

        if (opts.name) {
            this.name = opts.name;
        }

        if (opts.vrmName) {
            this.vrmName = opts.vrmName;
        }

        this.sphere = opts.boundingSphere
            ? opts.boundingSphere
            : geometry.boundingSphere;

        this.transparencySorting = opts.transparencySorting == true;

        this.useUniqueFrustumTestFunction = null;

        this.tempCenter = this.sphere.center;

        this.tempRadius = this.sphere.radius;

        this.useNormal = opts.useNormal ? opts.useNormal : false;

        this.useGeometryColor = opts.useGeometryColor
            ? opts.useGeometryColor
            : false;

        this.useInstancedColor = opts.color != null ? opts.color : false;

        this.useFrustumCulling =
            opts.useFrustumCulling != null ? opts.useFrustumCulling : true;

        this.useSorting = opts.useSorting != null ? opts.useSorting : true;

        this.useSkin = opts.useSkin ? opts.useSkin : false;

        this.vrmScale = opts.vrmScale ? opts.vrmScale : false;

        this.sorter = opts.sorter ? opts.sorter : null;

        this.max = opts.max ?? START_LEVEL;

        this.previousMax = this.max;

        this.tempSphere = new Sphere();

        this.INSTANCED = true;

        this.copyBuffer = opts.copyBuffer != null ? opts.copyBuffer : null;

        // other geometries draw with this one's instance buffers
        if (this.copyBuffer != null) this.copyBuffer.isBufferSource = true;

        this.scaleRatio = opts.scaleRatio != null ? opts.scaleRatio : 1;

        this.initializeBaseGeometry(geometry);

        this.opts = opts;

        this._closestDistance = AWAY;

        this._closestPosition = new Vector3();

        this.baseGeometry = geometry;

        this.computeBoundingSphere();

        this.originalSphere = new Sphere().copy(this.boundingSphere);

        this._closestInstance = new Vector3();
        this._closestRotation = new Quaternion();
        this._closestScale = new Vector3();

        this._latestCamera = null;

        this._wMatrix = new Matrix4();

        this._worldSphereCache = new WeakMap();
        this._worldSphereCacheState = new WeakMap();
    }

    oldLength = 0;

    setUniqueFrustumTest(value) {
        if (value != null) {
            this.useFrustumCulling = true;
        }

        this.useUniqueFrustumTestFunction = value;
    }

    getWrapperScale(target, wrapper) {
        if (this.vrmScale == true) {
            const s = wrapper.vrmScale ?? 1;
            return target.set(s, s, s);
        }

        return target.set(
            wrapper.scale.x * this.scaleRatio,
            wrapper.scale.y,
            wrapper.scale.z
        );
    }

    getWrapperQuaternion(target, wrapper) {
        if (this.opts.rotation == true && wrapper.rotation != null) {
            return target.set(
                wrapper.rotation[0],
                wrapper.rotation[1],
                wrapper.rotation[2],
                wrapper.rotation[3]
            );
        }

        if (this.opts.rotationY == true && wrapper.rotationY != null) {
            return target.setFromAxisAngle(yAxis, wrapper.rotationY);
        }

        return target.set(0, 0, 0, 1);
    }

    /** This geometry's own centre (originalSphere) placed like the instance. */
    computeWrapperOwnCenter(target, wrapper) {
        this.getWrapperScale(tempWrapperScale, wrapper);
        this.getWrapperQuaternion(tempWrapperQuat, wrapper);
        target.copy(this.originalSphere.center);
        target.x *= tempWrapperScale.x;
        target.y *= tempWrapperScale.y;
        target.z *= tempWrapperScale.z;
        target.applyQuaternion(tempWrapperQuat);
        target.add(wrapper.position);
        return target;
    }

    computeWrapperWorldSphere(target, wrapper) {
        this.getWrapperScale(tempWrapperScale, wrapper);
        this.getWrapperQuaternion(tempWrapperQuat, wrapper);

        // FPS fix: centre and radius must come from the SAME sphere. This used
        // the geometry's own centre (originalSphere) with the radius of the
        // whole model (opts.boundingSphere -> this.sphere), so the copy-buffer
        // mesh of a multi-mesh model culled the whole model wrongly. It never
        // showed because culling was off while shadowMap.autoUpdate was on.
        target.center.copy(this.sphere.center);
        target.center.x *= tempWrapperScale.x;
        target.center.y *= tempWrapperScale.y;
        target.center.z *= tempWrapperScale.z;
        target.center.applyQuaternion(tempWrapperQuat);
        target.center.add(wrapper.position);

        target.radius =
            this.tempRadius *
            Math.max(
                Math.abs(tempWrapperScale.x),
                Math.abs(tempWrapperScale.y),
                Math.abs(tempWrapperScale.z)
            );

        return target;
    }

    /**
     * FPS: does this geometry's OWN bounding sphere (originalSphere, computed
     * from its own vertices) touch the frustum for at least one of the given
     * instances? The per-instance pass in sort() uses the radius of the whole
     * model (opts.boundingSphere) and runs only on the copy-buffer geometry,
     * so every mesh of a large model used to be drawn whenever any part of the
     * model was in view.
     */
    anyWrapperOwnSphereInFrustum(wrappers, frustum, camera = null) {
        const own = this.originalSphere;

        // pixels per unit of (radius / distance) on screen
        let pixelScale = 0;
        let camPosition = null;
        const maxDistance = FPS_FLAGS.maxDistance;
        if (camera != null && (maxDistance !== Infinity || FPS_FLAGS.minPixels > 0)) {
            camPosition = _camWorldPos.setFromMatrixPosition(camera.matrixWorld);
        }
        if (FPS_FLAGS.minPixels > 0 && camera != null && camera.isPerspectiveCamera) {
            pixelScale = getPixelScale(camera);
        }
        const minPixels = FPS_FLAGS.minPixels;
        const minPixelArea = minPixels * minPixels;
        let pixelArea = 0;

        if (own == null || !(own.radius >= 0)) return true;

        if (this.copyBuffer != null && this.copyBuffer.useUniqueFrustumTestFunction != null) {
            return true;
        }

        for (let i = 0; i < wrappers.length; i++) {
            const wrapper = wrappers[i];

            // custom per-instance test (instanced text: glyphs are placed in
            // the vertex shader, far from the plane's own bounds). It already
            // passed in sort(), so the mesh is in view.
            if (wrapper.customFrustumTest != null) return true;

            this.getWrapperScale(tempWrapperScale, wrapper);
            this.getWrapperQuaternion(tempWrapperQuat, wrapper);

            _ownSphere.center.copy(own.center);
            _ownSphere.center.x *= tempWrapperScale.x;
            _ownSphere.center.y *= tempWrapperScale.y;
            _ownSphere.center.z *= tempWrapperScale.z;
            _ownSphere.center.applyQuaternion(tempWrapperQuat);
            _ownSphere.center.add(wrapper.position);

            _ownSphere.radius =
                own.radius *
                Math.max(
                    Math.abs(tempWrapperScale.x),
                    Math.abs(tempWrapperScale.y),
                    Math.abs(tempWrapperScale.z)
                );

            if (wrapper.dynamicShadow) _ownSphere.radius *= 2;

            if (frustum.intersectsSphere(_ownSphere) == false) continue;

            // optional distance cull (FPS_FLAGS.maxDistance, Infinity = off)
            if (
                camPosition != null &&
                maxDistance !== Infinity &&
                _ownSphere.center.distanceTo(camPosition) - _ownSphere.radius > maxDistance
            ) {
                continue;
            }

            // optional screen-size cull (FPS_FLAGS.minPixels, 0 = off): the
            // object's on-screen WIDTH in CSS pixels. The mesh is drawn or
            // skipped as a whole, so the on-screen area of all its small
            // in-view instances is summed: a cloud of tiny pieces stays visible
            // while one lone small object is skipped. Instances flagged
            // keepSmall (spline particles: they show where a lift is from far
            // away) are never skipped for size.
            if (pixelScale > 0) {
                const d = _ownSphere.center.distanceTo(camPosition);
                if (d > _ownSphere.radius) {
                    const px = (2 * _ownSphere.radius / d) * pixelScale;
                    if (px < minPixels && wrapper.opts != null && wrapper.opts.keepSmall === true) return true;
                    if (px < minPixels) {
                        pixelArea += px * px;
                        if (pixelArea < minPixelArea) continue;
                    }
                }
            }

            return true;
        }

        return false;
    }

    /** This geometry's own bounding sphere, placed like the instance. */
    computeWrapperOwnSphere(target, wrapper) {
        this.computeWrapperOwnCenter(target.center, wrapper);

        target.radius =
            this.originalSphere.radius *
            Math.max(
                Math.abs(tempWrapperScale.x),
                Math.abs(tempWrapperScale.y),
                Math.abs(tempWrapperScale.z)
            );

        return target;
    }

    /** anyWrapperOwnSphereInFrustum for one instance whose sphere is known. */
    isOwnSphereInView(sphere, frustum, camera, keepSmall) {
        if (frustum.intersectsSphere(sphere) == false) return false;

        if (FPS_FLAGS.minPixels > 0 && !keepSmall && camera.isPerspectiveCamera) {
            const distance = sphere.center.distanceTo(
                _camWorldPos.setFromMatrixPosition(camera.matrixWorld)
            );

            if (
                distance > sphere.radius &&
                ((2 * sphere.radius) / distance) * getPixelScale(camera) < FPS_FLAGS.minPixels
            ) {
                return false;
            }
        }

        return true;
    }

    isWrapperWorldSphereCacheDirty(wrapper) {
        const cachedSphere = this._worldSphereCache.get(wrapper);
        const cachedState = this._worldSphereCacheState.get(wrapper);

        if (cachedSphere == null || cachedState == null) {
            return true;
        }

        const position = wrapper.position;

        if (
            cachedState.positionX !== position.x ||
            cachedState.positionY !== position.y ||
            cachedState.positionZ !== position.z
        ) {
            return true;
        }

        if (this.opts.rotation == true) {
            const rotation = wrapper.rotation;
            const rotX = rotation != null ? rotation[0] : 0;
            const rotY = rotation != null ? rotation[1] : 0;
            const rotZ = rotation != null ? rotation[2] : 0;
            const rotW = rotation != null ? rotation[3] : 1;

            if (
                cachedState.rotationX !== rotX ||
                cachedState.rotationY !== rotY ||
                cachedState.rotationZ !== rotZ ||
                cachedState.rotationW !== rotW
            ) {
                return true;
            }
        } else if (this.opts.rotationY == true) {
            if (cachedState.rotationY !== (wrapper.rotationY ?? 0)) {
                return true;
            }
        }

        if (this.vrmScale == true) {
            if (cachedState.vrmScale !== (wrapper.vrmScale ?? 1)) {
                return true;
            }
        } else {
            const scale = wrapper.scale;
            const scaleX = scale != null ? scale.x : 1;
            const scaleY = scale != null ? scale.y : 1;
            const scaleZ = scale != null ? scale.z : 1;

            if (
                cachedState.scaleX !== scaleX ||
                cachedState.scaleY !== scaleY ||
                cachedState.scaleZ !== scaleZ
            ) {
                return true;
            }
        }

        return false;
    }

    updateWrapperWorldSphereCache(wrapper) {
        let cachedSphere = this._worldSphereCache.get(wrapper);

        if (cachedSphere == null) {
            cachedSphere = new Sphere();
            this._worldSphereCache.set(wrapper, cachedSphere);
        }

        this.computeWrapperWorldSphere(cachedSphere, wrapper);

        let cachedState = this._worldSphereCacheState.get(wrapper);

        if (cachedState == null) {
            cachedState = {};
            this._worldSphereCacheState.set(wrapper, cachedState);
        }

        const position = wrapper.position;

        cachedState.positionX = position.x;
        cachedState.positionY = position.y;
        cachedState.positionZ = position.z;

        if (this.opts.rotation == true) {
            const rotation = wrapper.rotation;
            cachedState.rotationX = rotation != null ? rotation[0] : 0;
            cachedState.rotationY = rotation != null ? rotation[1] : 0;
            cachedState.rotationZ = rotation != null ? rotation[2] : 0;
            cachedState.rotationW = rotation != null ? rotation[3] : 1;
        } else if (this.opts.rotationY == true) {
            cachedState.rotationY = wrapper.rotationY ?? 0;
        }

        if (this.vrmScale == true) {
            cachedState.vrmScale = wrapper.vrmScale ?? 1;
        } else {
            const scale = wrapper.scale;
            cachedState.scaleX = scale != null ? scale.x : 1;
            cachedState.scaleY = scale != null ? scale.y : 1;
            cachedState.scaleZ = scale != null ? scale.z : 1;
        }

        return cachedSphere;
    }

    getWrapperWorldSphere(target, wrapper) {
        let cachedSphere = this._worldSphereCache.get(wrapper);

        if (
            cachedSphere == null ||
            (this.isStatic != true &&
                this.isWrapperWorldSphereCacheDirty(wrapper))
        ) {
            cachedSphere = this.updateWrapperWorldSphereCache(wrapper);
        }

        return target.copy(cachedSphere);
    }

    sort(wrappers, camera = null, forceView = false) {
        this.grow(wrappers.length);

        this.oldLength = wrappers.length;

        let closestDistance = AWAY;
        this.visibleWrappers = [];
        let frustum =
            camera && camera.frustum ? camera.frustum : Camera._frustum;
        let camPosition = camera ? camera.position : Camera.current.position;

        if (this.sorter != null) {
            this.sorter.sort(this, wrappers, frustum, camPosition);
            return;
        }

        this._maxInstanceCount = 0;
        if (this.isLOD) {
            this._lods.forEach((lod) => (lod._maxInstanceCount = 0));
        }
        if (this.vrmScale == true) {
            tempQuat.identity();
        }

        let uniqueFrutumTestResult = false;

        if (this.useUniqueFrustumTestFunction != null) {
            uniqueFrutumTestResult = this.useUniqueFrustumTestFunction(frustum);
        }
        this.radixminZ = Infinity;
        this.radixmaxZ = -Infinity;

        const fullShadowRefresh = isFullShadowRefresh();

        let x = 0;

        while (x < wrappers.length) {
            let contains = false;

            const wrapper = wrappers[x];

            if (wrapper.updateFromSource != null) {
                wrapper.updateFromSource();
            }

            const worldSphere = this.getWrapperWorldSphere(
                this.tempSphere,
                wrapper
            );

            temp1.copy(worldSphere.center);

            if (
                this.useFrustumCulling == false ||
                uniqueFrutumTestResult == true
            ) {
                contains = true;
            } else if (wrapper.visible == false || wrapper.opacity == 0) {
                x++;
                continue;
            }

            if (
                fullShadowRefresh ||
                forceView ||
                this.useFrustumCulling == false
            ) {
                // Dynamic-shadow instances are already routed to the correct
                // shadow light via mesh layers, so they still need to stay in
                // the main instance buffer during the normal scene render.
                contains = true;
            } else {
                if (wrapper.customFrustumTest != null) {
                    contains = wrapper.customFrustumTest(frustum);
                } else {
                    if (wrapper.dynamicShadow) {
                        worldSphere.radius *= 2;
                    }

                    contains = frustum.intersectsSphere(worldSphere);
                }
            }

            if (contains) {
                wrapper._distance = temp1.distanceTo(camPosition);
                if (wrapper._distance < closestDistance) {
                    // three.js orders transparent meshes by this centre: use the
                    // mesh's OWN centre, not the whole model's (every model sits
                    // at 0,0,0, so the model centre put posters / carpets in
                    // front of fire and effects that are really nearer).
                    this.computeWrapperOwnCenter(this.boundingSphere.center, wrapper);
                    this.boundingSphere.radius = this.tempSphere.radius;
                    tempPos.copy(wrapper.position);
                    this.getWrapperQuaternion(tempQuat, wrapper);
                    this.getWrapperScale(tempScale, wrapper);
                }

                closestDistance = Math.min(closestDistance, wrapper._distance);
                this.visibleWrappers.push(wrapper);

                if (this.transparencySorting == true) {
                    this.prepareForRadixSorting(wrapper, true);
                } else {
                    var scope = this;

                    if (this.isLOD && !fullShadowRefresh) {
                        scope =
                            this._lods[
                                Math.min(
                                    this._lods.length - 1,
                                    this.findInterval(
                                        wrapper._distance,
                                        DISTANCES
                                    )
                                )
                            ];
                    }

                    this.updateAttribute(
                        scope,
                        wrapper,
                        scope._maxInstanceCount
                    );

                    scope._maxInstanceCount++;
                }
            }

            x++;
        }

        // wait for all the instances distance to be done for transparent sorting..

        if (this.transparencySorting && this.visibleWrappers.length > 0) {
            if (this.visibleWrappers.length > 1) {
                if (
                    this._radixOptions == null ||
                    this.previousMax != this.max
                ) {
                    this._radixOptions = {
                        get: (el) => el.z,
                        aux: new Array(this.max),
                        reversed: true,
                    };
                }

                this.previousMax = this.max;

                this.computeRadix(this.visibleWrappers);

                radixSort(this.visibleWrappers, this._radixOptions);
            }

            var count = 0;

            while (count < this.visibleWrappers.length) {
                const wrapper = this.visibleWrappers[count];

                var scope = this;

                if (this.isLOD && !fullShadowRefresh) {
                    scope =
                        this._lods[
                            Math.min(
                                this._lods.length - 1,
                                this.findInterval(wrapper._distance, DISTANCES)
                            )
                        ];
                }

                this.updateAttribute(scope, wrapper, scope._maxInstanceCount);

                scope._maxInstanceCount++;

                count++;
            }
        }

        let h = 0;

        let l = this.isLOD ? this._lods.length : 1;

        while (h < l) {
            const scope = this.isLOD ? this._lods[h] : this;

            if (scope._maxInstanceCount > 0) {
                const offsetCount = scope._maxInstanceCount * scope.attributes.offset.itemSize;
                scope.attributes.offset.clearUpdateRanges();
                scope.attributes.offset.addUpdateRange(0, offsetCount);
                scope.attributes.offset.needsUpdate = true;

                for (const item in this.items) {
                    const itemCount = scope._maxInstanceCount * scope.attributes[item].itemSize;
                    scope.attributes[item].clearUpdateRanges();
                    scope.attributes[item].addUpdateRange(0, itemCount);
                    scope.attributes[item].needsUpdate = true;
                }
            }
            h++;
        }

        if (this.copyBuffer == null) {
            this.updateProjection(camera);

            this._wMatrix.compose(tempPos, tempQuat, tempScale);
        }
    }

    /** The view the depths are measured in (shared by the geometries using these buffers). */
    updateProjection(camera) {
        if (camera.projScreenMatrix != null) {
            this.projMatrix.copy(camera.projScreenMatrix);
        } else {
            this.projMatrix.multiplyMatrices(
                camera.projectionMatrix,
                camera.matrixWorldInverse
            );
        }
    }

    updateNonSorted(instance) {
        this.updateAttribute(this, instance, instance.id);
    }

    rangeNonSorted(instances) {
        this._maxInstanceCount = instances.length;

        if (this._maxInstanceCount > 0) {
            const offsetCount = this._maxInstanceCount * this.attributes.offset.itemSize;
            this.attributes.offset.clearUpdateRanges();
            this.attributes.offset.addUpdateRange(0, offsetCount);
            this.attributes.offset.needsUpdate = true;

            for (const item in this.items) {
                const itemCount = this._maxInstanceCount * this.attributes[item].itemSize;
                this.attributes[item].clearUpdateRanges();
                this.attributes[item].addUpdateRange(0, itemCount);
                this.attributes[item].needsUpdate = true;
            }
        }
    }

    updateAttribute(scope, wrapper, c) {
        const base3 = c * 3;
        const base4 = c * 4;

        scope.attributes.offset.array[base3] = wrapper.position.x;
        scope.attributes.offset.array[base3 + 1] = wrapper.position.y;
        scope.attributes.offset.array[base3 + 2] = wrapper.position.z;

        if (this.vrmScale == true) {
            // vrm scale is calculatedf already in the wrapper
            const s = wrapper.vrmScale;
            scope.attributes.scale.array[base3] = s;
            scope.attributes.scale.array[base3 + 1] = s;
            scope.attributes.scale.array[base3 + 2] = s;
        } else {
            scope.attributes.scale.array[base3] =
                wrapper.scale.x * this.scaleRatio;

            scope.attributes.scale.array[base3 + 1] = wrapper.scale.y;
            scope.attributes.scale.array[base3 + 2] = wrapper.scale.z;
        }

        if (this.opts.rotationY == true) {
            scope.attributes.rotationY.array[c] = wrapper.rotationY;
        }

        if (this.opts.rotation == true) {
            scope.attributes.rotation.array[base4] = wrapper.rotation[0];
            scope.attributes.rotation.array[base4 + 1] = wrapper.rotation[1];
            scope.attributes.rotation.array[base4 + 2] = wrapper.rotation[2];
            scope.attributes.rotation.array[base4 + 3] = wrapper.rotation[3];
        }

        if (this.useInstancedColor) {
            scope.attributes.icolor.array[base3] = wrapper.color.r;
            scope.attributes.icolor.array[base3 + 1] = wrapper.color.g;
            scope.attributes.icolor.array[base3 + 2] = wrapper.color.b;
        }

        if (this.opts.atlas) {
            scope.attributes.atlas.array[base4] = wrapper.atlas.x;
            scope.attributes.atlas.array[base4 + 1] = wrapper.atlas.y;
            scope.attributes.atlas.array[base4 + 2] = wrapper.atlas.z;
            scope.attributes.atlas.array[base4 + 3] = wrapper.atlas.w;
        }

        if (this.opts.animations) {
            scope.attributes.animations.array[base4] = wrapper.animations[0];
            scope.attributes.animations.array[base4 + 1] =
                wrapper.animations[1];
            scope.attributes.animations.array[base4 + 2] =
                wrapper.animations[2];
            scope.attributes.animations.array[base4 + 3] =
                wrapper.animations[3];
        }

        if (this.opts.randomID) {
            scope.attributes.randomID.array[c] = wrapper.randomID;
        }

        if (this.opts.opacity) {
            scope.attributes.aOpacity.array[c] = wrapper.opacity;
        }

        // set plugin attributes
        if (this.opts.plugins && this.opts.plugins.length > 0) {
            // transform into while loop instead

            let g = 0;

            while (g < this.opts.plugins.length) {
                const plugin = this.opts.plugins[g];

                if (plugin.attributes) {
                    var attributes = Object.keys(plugin.attributes);

                    let i = 0;

                    while (i < attributes.length) {
                        const item = attributes[i];

                        const pItem = plugin.attributes[item];

                        if (pItem.length == 1) {
                            scope.attributes[item].array[c] = wrapper[item];
                        } else {
                            let m = 0;

                            while (m < pItem.length) {
                                scope.attributes[item].array[
                                    c * pItem.length + m
                                ] = wrapper[item][m];

                                m++;
                            }
                        }
                        i++;
                    }
                }

                g++;
            }
        }
    }

    computeClosestDistance(camera) {
        tempv3.copy(this.originalSphere.center);
        tempv3.applyMatrix4(this._wMatrix);
        tempv3.applyMatrix4(this.projMatrix);

        this._closestDistance = tempv3.z;
    }

    closestMultiple(number) {
        // Calculate the remainder when dividing the number by 50
        const remainder = number % MULTIPLE;

        // Calculate the difference between the number and the next multiple of 50
        const difference = MULTIPLE - remainder;

        // Return the closest higher multiple of 50
        return number + difference;
    }

    updateCopyBuffers() {
        if (
            this.copyBuffer != null &&
            this.bufferVersion != this.copyBuffer.bufferVersion
        ) {
            this.attributes.offset = this.copyBuffer.attributes.offset;

            for (const item in this.items) {
                this.attributes[item] = this.copyBuffer.attributes[item];
            }

            this.bufferVersion = this.copyBuffer.bufferVersion;
        }
    }

    grow(count) {
        if (this.copyBuffer != null) {
            // console.log('nop')
        } else {
            if (count > this.max) {
                this.max = this.closestMultiple(count);

                let i = 0;

                let l = this.isLOD ? this._lods.length : 1;

                while (i < l) {
                    const scope = this.isLOD ? this._lods[i] : this;

                    for (const attributeName in scope.attributes) {
                        var attribute = scope.attributes[attributeName];

                        if (attribute instanceof InstancedBufferAttribute) {
                            const newArray = new attribute.array.constructor(
                                this.max * attribute.itemSize
                            );

                            newArray.set(attribute.array);

                            const newAttribute = new InstancedBufferAttribute(
                                newArray,
                                attribute.itemSize,
                                attribute.normalized
                            );

                            newAttribute.setUsage(DynamicDrawUsage);

                            scope.attributes[attributeName] = newAttribute;

                            scope.attributes[attributeName].needsUpdate = true;

                            attribute = null;
                        }
                    }

                    i++;
                }

                if (this.bufferVersion == null) {
                    this.bufferVersion = 0;
                }

                this.bufferVersion++;
            }
        }
    }

    assemble(instances) {
        let count = instances.length;

        if (count > this.max) {
            this.grow(count);

            let i = 0;

            while (i < count) {
                const wrapper = instances[i];

                this.updateAttribute(this, wrapper, wrapper.id);

                i++;
            }
        }
    }

    initializeBaseGeometry(geometry) {
        if (this.opts.boundingSphere == null) {
            geometry.computeBoundingSphere();
        }

        this.sphere = this.opts.boundingSphere
            ? this.opts.boundingSphere
            : geometry.boundingSphere;

        this.tempRadius = this.sphere.radius;

        let i = 0;

        const length = this.isLOD ? geometry.lod.length + 1 : 1;

        while (i < length) {
            let scope = this.isLOD
                ? i == 0
                    ? this
                    : new InstancedBufferGeometry()
                : this;

            let geo = this.isLOD
                ? i == 0
                    ? geometry
                    : geometry.lod[i - 1]
                : geometry;

            if (geo.index) {
                scope.setIndex(new BufferAttribute(geo.index.array, 1));
            }

            if (geo.attributes.position) {
                scope.setAttribute(
                    "position",
                    copyAttribute(geo.attributes.position)
                );
            }

            if (geometry.attributes.color && this.useGeometryColor) {
                scope.setAttribute(
                    "color",
                    copyAttribute(geometry.attributes.color)
                );
            }

            if (geo.attributes.normal && this.useNormal) {
                scope.setAttribute(
                    "normal",
                    copyAttribute(geo.attributes.normal)
                );
            }

            // Every UV set: materials can read any of them (glTF texCoord
            // 0-3, e.g. a light bake on its own UV set). Keep the
            // attribute's own item size and `normalized` flag, and
            // de-interleave, so quantized or interleaved UVs (optimised
            // GLBs) stay correct.
            for (const name of ["uv", "uv1", "uv2", "uv3"]) {
                const uvAttribute = geo.attributes[name];

                if (uvAttribute) {
                    scope.setAttribute(name, copyAttribute(uvAttribute));
                }
            }

            if (geo.customAttributes && geo.customAttributes.length > 0) {
                geo.customAttributes.forEach((attribute) => {
                    scope.setAttribute(
                        attribute.name,
                        new BufferAttribute(
                            attribute.content.array,
                            attribute.content.itemSize
                        )
                    );
                });
            }

            if (geo.attributes.skinWeight && this.useSkin == true) {
                scope.attributes.skinWeight = geo.attributes.skinWeight;
            }

            if (geo.attributes.skinIndex && this.useSkin == true) {
                scope.attributes.skinIndex = geo.attributes.skinIndex;
            }

            scope.items = {};

            if (this.useInstancedColor) {
                scope.items.icolor = {
                    name: "icolor",
                    array: [],
                    length: 3,
                };
            }

            if (this.opts.plugins && this.opts.plugins.length > 0) {
                for (const plugin of this.opts.plugins) {
                    for (const item in plugin.attributes) {
                        scope.items[item] = plugin.attributes[item];
                        scope.items[item].array = [];
                    }
                }
            }

            if (this.opts.scale) {
                scope.items.scale = {
                    name: "scale",
                    array: [],
                    length: 3,
                };
            }

            if (this.opts.rotation == true) {
                scope.items.rotation = {
                    name: "rotation",
                    array: [],
                    length: 4,
                };
            }

            if (this.opts.rotationY == true) {
                scope.items.rotationY = {
                    name: "rotationY",
                    array: [],
                    length: 1,
                };
            }

            if (this.opts.atlas) {
                scope.items.atlas = {
                    name: "atlas",
                    length: 4,
                };

                scope.textureID = this.opts.textureID;
            }

            if (this.opts.opacity == true) {
                scope.items.aOpacity = {
                    name: "aOpacity",
                    length: 1,
                };
            }

            if (this.opts.animations) {
                scope.items.animations = {
                    name: "animations",
                    length: 4,
                    // type: Int16Array
                };
            }

            if (this.opts.randomID) {
                scope.items.randomID = {
                    name: "randomID",
                    length: 1,
                };
            }

            if (scope.copyBuffer != null) {
                scope.attributes.offset = scope.copyBuffer.attributes.offset;

                for (const item in scope.items) {
                    scope.attributes[item] = scope.copyBuffer.attributes[item];
                }
            } else {
                scope.setAttribute(
                    "offset",
                    new InstancedBufferAttribute(
                        new Float32Array(new Array(3 * this.max)),
                        3,
                        false,
                        1
                    )
                );

                scope.attributes.offset.setUsage(DynamicDrawUsage);

                for (const item in scope.items) {
                    var type = scope.items[item].type;

                    if (type == null) {
                        type = Float32Array;
                    }

                    scope.setAttribute(
                        item,
                        new InstancedBufferAttribute(
                            new type(
                                new Array(scope.items[item].length * this.max)
                            ),
                            scope.items[item].length,
                            false,
                            1
                        )
                    );

                    scope.attributes[item].setUsage(DynamicDrawUsage);
                }
            }

            if (this.isLOD) {
                this._lods.push(scope);
            }

            i++;
        }
    }

    radixmaxZ = -Infinity;
    radixminZ = Infinity;

    prepareForRadixSorting(wrapper) {
        const z = wrapper._distance;
        if (z > this.radixmaxZ) this.radixmaxZ = z;
        if (z < this.radixminZ) this.radixminZ = z;
    }

    computeRadix(wrappers) {
        const depthDelta = this.radixmaxZ - this.radixminZ;

        const factor = (2 ** 32 - 1) / depthDelta; // UINT32_MAX / z range

        let i = 0;
        while (i < wrappers.length) {
            const wrapper = wrappers[i];

            wrapper.z = wrapper._distance;
            wrapper.z -= this.radixminZ;
            wrapper.z *= factor;

            i++;
        }
    }

    findInterval(num, arr) {
        for (let i = 1; i < arr.length; i++) {
            if (num < arr[i]) {
                return i - 1;
            }
        }
        return arr.length - 1;
    }

    /**
     * Returns the array of LOD geometries.
     * Used by LODInstancedGroup to create separate meshes per LOD level.
     * @returns {Array} Array of InstancedBufferGeometry objects, one per LOD level
     */
    getLODGeometries() {
        return this._lods || [this];
    }
}
