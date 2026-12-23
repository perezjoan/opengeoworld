import emitter from "../engine-emitter";
import { EngineEvents } from "../engine-events";
import InstancedMeshWrapper from "./instance-mesh-wrapper";
import PipelineMesh from "./pipeline-mesh";
import Camera from "../../camera";
import { Box3, Matrix4, Quaternion, Sphere, Vector3 } from "three";
import Occlusion from "../occlusion";
import { FPS_FLAGS } from "../constants";
import { isFullShadowRefresh } from "./instanced-geometry";

const _center = new Vector3();
const _box = new Box3();
const _matrix = new Matrix4();
const _quaternion = new Quaternion();
const _scale = new Vector3();

/** What the instance buffers hold for a wrapper, to notice when it changes. */
function sameState(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;

  return true;
}

export default class InstancedPipelineMesh extends PipelineMesh {
  constructor(geometry, material, opts) {
    super(geometry, material, opts);

    this.baseGeometry = geometry;

    if (opts.type != null) {
      this.instanceType = opts.type;
    } else {
      debugger;
    }

    this.matrixAutoUpdate = false;

    this.matrixWorldAutoUpdate = false;

    this.frustumCulled = false;

    this.count = -1;

    this.instances = [];

    this.instancesCount = 0;

    // Flag indicating this mesh is a child of LODInstancedGroup
    // When true, event handling and sorting is managed by the parent group
    this._isLODChild = opts._isLODChild || false;

    this.usedIndexes = new BufferedInt32Array(100);

    this.nonUsedIndexes = new BufferedInt32Array(100);

    this.wrapperFlagUpdates = [];

    // Only add events if not a LOD child (parent handles events)
    if (!this._isLODChild) {
      this.addEvents();
    }
  }

  setScaleRatio(val) {
    this._scaleRatio = val;
  }

  sort(camera, force = false) {
    // console.log(this.instanceType , this.instances.length)

    if (this.instances.length == 0) {
      this.geometry._maxInstanceCount = 0;

      this.visible = false;

      return;
    }

    if (this.geometry.useUniqueFrustumTestFunction != null) {
      let frustum = camera && camera.frustum ? camera.frustum : Camera._frustum;

      let res = this.geometry.useUniqueFrustumTestFunction(frustum);

      if (res == false) {
        this.geometry._maxInstanceCount = 0;

        this.visible = false;

        return;
      }
    }

    // let uniqueFrutumTestResult = false

    // if( this.useUniqueFrustumTestFunction != null ){

    //     uniqueFrutumTestResult = this.useUniqueFrustumTestFunction( frustum )
    // }

    // copy data from the copy buffer

    if (this.geometry.copyBuffer) {
      if (
        this.geometry.bufferVersion != this.geometry.copyBuffer.bufferVersion
      ) {
        this.geometry.updateCopyBuffers(this.geometry.copyBuffer);
      }

      this.geometry._maxInstanceCount =
        this.geometry.copyBuffer._maxInstanceCount;
      this.geometry.projMatrix = this.geometry.copyBuffer.projMatrix;
      this.geometry._wMatrix = this.geometry.copyBuffer._wMatrix;

      // compute closest distance per geometry
      this.geometry.computeClosestDistance(camera);

      // Note: _lods handling is done by LODInstancedGroup for LOD meshes
    } else {
      if (this.geometry.useSorting == true) {
        this.geometry.sort(this.instances, camera);

        this.geometry.computeClosestDistance(camera);
      } else {
        if (this.instancesCount != this.instances.length) {
          this.geometry.assemble(this.instances);

          this.instancesCount = this.instances.length;

          //this.geometry.updateCopyBuffers( this.instances )
        }
        // this.geometry.
      }
    }

    if (this.geometry.useSorting == false) {
      let h = 0;

      while (h < this.wrapperFlagUpdates.length) {
        this.geometry.updateNonSorted(this.wrapperFlagUpdates[h]);

        h++;
      }

      this.wrapperFlagUpdates = [];

      this.geometry.rangeNonSorted(this.instances);
    }

    if (this.geometry._maxInstanceCount == 0) {
      this.visible = false;

      // Note: _lods visibility is now handled by LODInstancedGroup for LOD meshes
    } else if (!this._isInViewOwnBounds(camera)) {
      // FPS: per-mesh frustum cull with this mesh's own bounds. Only the
      // draw is skipped; the shared instance buffers stay untouched.
      this.visible = false;
    } else {
      this.visible = true;

      this._closestDistance = this.geometry._closestDistance;
    }

    // console.log( this._closestDistance)
  }

  _isInViewOwnBounds(camera) {
    if (FPS_FLAGS.meshCull == false) return true;

    const geometry = this.geometry;

    if (geometry.useFrustumCulling == false) return true;

    if (geometry.anyWrapperOwnSphereInFrustum == null) return true;

    // custom whole-geometry test (particles): its own bounds are not the
    // mesh's, keep the per-instance result
    if (geometry.useUniqueFrustumTestFunction != null) return true;

    // the static shadow map is about to be redrawn: it needs every mesh
    if (isFullShadowRefresh()) return true;

    const source = geometry.copyBuffer != null ? geometry.copyBuffer : geometry;

    const wrappers = source.visibleWrappers;

    // octree sorter / non-sorted path: no visible list, keep old behaviour
    if (wrappers == null || source.useSorting == false || source.sorter != null) {
      return true;
    }

    const frustum = camera && camera.frustum ? camera.frustum : Camera._frustum;

    return geometry.anyWrapperOwnSphereInFrustum(wrappers, frustum, camera);
  }

  add(opts) {
    if (this.geometry == null) {
      return;
    }

    this.count++;

    if (this._scaleRatio != null) {
      opts.scaleRatio = this._scaleRatio;
    }

    let index = this.count;

    if (this.geometry.useSorting == false) {
      if (this.nonUsedIndexes.length > 0) {
        index = this.nonUsedIndexes.shift();
      }

      this.usedIndexes.push(index);
    }

    this._dropSingle();

    const instance = new InstancedMeshWrapper(this, this.geometry, index, opts);

    this.instances.push(instance);

    if (this.geometry.useSorting == false) {
      this.wrapperFlagUpdates.push(instance);
    }

    return instance;
  }

  wrapperUpdate(wrapper) {
    this.wrapperFlagUpdates.push(wrapper);
  }

  remove(instance) {
    if (this.geometry == null) {
      return;
    }

    if (this.geometry.useSorting == false) {
      const usedIndex = this.usedIndexes.indexOf(instance.id);

      this.usedIndexes.splice(usedIndex, 1);

      this.nonUsedIndexes.push(instance.id);
    }

    const index = this.instances.indexOf(instance);

    if (index == -1) {
      return;
    }

    this._dropSingle();

    this.instances.splice(index, 1);
  }

  _dropSingle() {
    const single = this._single;

    if (single?.slot != null) {
      Occlusion.removeWall(this);
      Occlusion.release(single.slot);
    }

    this._single = null;
  }

  /** Tells the wall check where the one instance is. Things that move are no walls. */
  _placeSingle(single) {
    const { geometry, wrapper } = single;

    if (single.slot == null) {
      single.slot = Occlusion.track();
      single.places = 0;
      single.isWall = false;
    }

    single.places++;

    if (geometry.boundingBox == null) geometry.computeBoundingBox();

    if (geometry.boundingBox == null || geometry.boundingBox.isEmpty()) {
      Occlusion.clear(single.slot);
      return;
    }

    _matrix.compose(
      wrapper.position,
      geometry.getWrapperQuaternion(_quaternion, wrapper),
      geometry.getWrapperScale(_scale, wrapper)
    );

    Occlusion.setBox(
      single.slot,
      _box.copy(geometry.boundingBox).applyMatrix4(_matrix)
    );
  }

  /**
   * Can the one instance of this mesh take the short way (_updateSingle)?
   * Only plain meshes: position, rotation, scale, opacity and simple plugin
   * numbers. Everything else (text, particles, LODs, shadows...) is left to sort().
   */
  _prepareSingle() {
    const geometry = this.geometry;
    const opts = geometry.opts ?? {};
    const own = this.instances[0];
    const wrapper = geometry.copyBuffer != null ? own.bufferWrapper : own;

    const single = { geometry, wrapper, usable: false };

    this._single = single;

    if (
      wrapper == null ||
      wrapper.rotation == null ||
      wrapper.customFrustumTest != null ||
      geometry.isLOD ||
      geometry.sorter != null ||
      geometry.useSorting == false ||
      geometry.useFrustumCulling == false ||
      geometry.useUniqueFrustumTestFunction != null ||
      geometry.vrmScale == true ||
      geometry.useInstancedColor ||
      !(geometry.originalSphere?.radius >= 0) ||
      opts.rotationY == true ||
      opts.atlas ||
      opts.animations ||
      this.sort !== InstancedPipelineMesh.prototype.sort
    ) {
      return single;
    }

    single.attributes = (opts.plugins ?? []).flatMap((plugin) =>
      Object.keys(plugin.attributes ?? {})
    );

    if (single.attributes.some((name) => typeof wrapper[name] !== "number")) {
      return single;
    }

    single.usable = true;
    single.filled = false;
    single.sphere = new Sphere();
    single.keepSmall = wrapper.opts?.keepSmall === true;
    single.state = new Float64Array(11 + single.attributes.length).fill(NaN);
    single.next = new Float64Array(single.state.length);

    return single;
  }

  /**
   * FPS: most meshes of a world have one instance that never moves. Once its
   * buffers are filled only its visibility has to be worked out; sort() used
   * to fill and upload them again every frame, for thousands of meshes.
   * Returns false when sort() must run.
   */
  _updateSingle(camera) {
    if (this.instances.length !== 1 || camera == null) return false;

    let single = this._single;

    if (single == null || single.geometry !== this.geometry) {
      this._dropSingle();
      single = this._prepareSingle();
    }

    const { wrapper } = single;

    if (
      single.usable === false ||
      wrapper.dynamicShadow ||
      FPS_FLAGS.meshCull == false ||
      FPS_FLAGS.maxDistance !== Infinity ||
      isFullShadowRefresh()
    ) {
      single.filled = false;
      return false;
    }

    const geometry = this.geometry;

    // a wrapper may follow a component
    if (geometry.copyBuffer == null) wrapper.updateFromSource();

    const { position, rotation, scale } = wrapper;
    const next = single.next;

    next[0] = position.x;
    next[1] = position.y;
    next[2] = position.z;
    next[3] = rotation[0];
    next[4] = rotation[1];
    next[5] = rotation[2];
    next[6] = rotation[3];
    next[7] = scale.x;
    next[8] = scale.y;
    next[9] = scale.z;
    next[10] = wrapper.opacity;

    for (let i = 0; i < single.attributes.length; i++) {
      next[11 + i] = wrapper[single.attributes[i]];
    }

    if (!sameState(single.state, next)) {
      single.next = single.state;
      single.state = next;
      single.filled = false;

      geometry.computeWrapperOwnSphere(single.sphere, wrapper);

      this._placeSingle(single);
    }

    const shown = wrapper.visible != false && wrapper.opacity != 0;

    if (single.isWall !== (shown && single.places === 1)) {
      single.isWall = !single.isWall;

      if (single.isWall) Occlusion.addWall(this);
      else Occlusion.removeWall(this);
    }

    // the meshes sharing these buffers need them, even if this one is out of view
    if (geometry.isBufferSource) {
      if (single.filled === false) return false;

      geometry.updateProjection(camera);
    }

    const frustum = camera.frustum ? camera.frustum : Camera._frustum;

    if (
      !shown ||
      (camera === Camera.current && Occlusion.isHidden(single.slot)) ||
      !geometry.isOwnSphereInView(single.sphere, frustum, camera, single.keepSmall)
    ) {
      this.visible = false;
      return true;
    }

    if (single.filled === false) return false;

    this.visible = true;

    // same depth as geometry.computeClosestDistance, for the draw order
    _center.copy(single.sphere.center);

    if (camera.projScreenMatrix != null) {
      _center.applyMatrix4(camera.projScreenMatrix);
    } else {
      _center
        .applyMatrix4(camera.matrixWorldInverse)
        .applyMatrix4(camera.projectionMatrix);
    }

    this._closestDistance = _center.z;

    return true;
  }

  _update(scene, camera, force = false) {
    if (!force && this._updateSingle(camera)) return;

    let parent = this;

    while (parent.parent !== null) {
      parent = parent.parent;
    }

    if (parent != null && parent == scene) {
      this.sort(camera, force);

      const single = this._single;

      if (!force && single?.usable && this.instances.length === 1) {
        single.filled = this.geometry._maxInstanceCount === 1 && !isFullShadowRefresh();
      }
    }
  }

  addEvents() {
    if (this.updateEvent == null) {
      this.updateEvent = this._update.bind(this);

      emitter.on(EngineEvents.BEFORE_SCENE_RENDER, this.updateEvent);
    }
  }

  dispose() {
    this._dropSingle();

    this.removeEvents();

    super.dispose();
  }

  removeEvents() {
    if (this.updateEvent != null) {
      emitter.off(EngineEvents.BEFORE_SCENE_RENDER, this.updateEvent);

      this.updateEvent = null;
    }
  }

  reset() {
    this.dispose();
  }
}

class BufferedInt32Array {
  growCapacity = 100;
  constructor(initialCapacity = 100) {
    this.buffer = new Int32Array(initialCapacity);
    this.length = 0;

    return new Proxy(this, {
      get(target, prop) {
        if (typeof prop === "string") {
          const index = parseInt(prop, 10);
          if (
            typeof index === "number" &&
            index >= 0 &&
            index < target.length
          ) {
            return target.buffer[index];
          }
        }
        return target[prop];
      },
      set(target, prop, value) {
        if (typeof prop === "string") {
          const index = parseInt(prop, 10);
          if (typeof index === "number" && index >= 0) {
            if (index >= target.buffer.length) {
              target.resize(index + 1);
            }
            target.buffer[index] = value;
            target.length = Math.max(target.length, index + 1);
            return true;
          }
        }
        target[prop] = value;
        return true;
      },
    });
  }

  resize(minCapacity) {
    if (minCapacity > this.buffer.length) {
      const newCapacity =
        Math.ceil(minCapacity / this.growCapacity) * this.growCapacity;

      const newBuffer = new Int32Array(newCapacity);
      newBuffer.set(this.buffer);
      this.buffer = newBuffer;
    }
  }

  push(...items) {
    const newLength = this.length + items.length;
    this.resize(newLength);
    this.buffer.set(items, this.length);
    this.length = newLength;
    return this.length;
  }

  toArray() {
    return this.buffer.slice(0, this.length);
  }

  splice(start, deleteCount, ...items) {
    start = Math.max(0, start < 0 ? this.length + start : start);
    deleteCount = Math.min(Math.max(0, deleteCount), this.length - start);

    const deleted = this.buffer.slice(start, start + deleteCount);
    const newLength = this.length - deleteCount + items.length;

    if (items.length > deleteCount) {
      this.resize(newLength);
      this.buffer.copyWithin(
        start + items.length,
        start + deleteCount,
        this.length
      );
    }

    this.buffer.set(items, start);

    if (deleteCount > items.length) {
      this.buffer.copyWithin(
        start + items.length,
        start + deleteCount,
        this.length
      );
    }

    this.length = newLength;
    return deleted;
  }

  shift() {
    if (this.length === 0) return undefined;
    const firstElement = this.buffer[0];
    this.splice(0, 1);
    return firstElement;
  }

  indexOf(searchElement, fromIndex = 0) {
    fromIndex = Math.max(
      0,
      fromIndex < 0 ? this.length + fromIndex : fromIndex
    );
    for (let i = fromIndex; i < this.length; i++) {
      if (this.buffer[i] === searchElement) {
        return i;
      }
    }
    return -1;
  }

  // Debug method to show current buffer capacity
  getCapacity() {
    return this.buffer.length;
  }
}
