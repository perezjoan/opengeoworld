import {
  Object3D,
  AnimationMixer,
  LoopOnce,
  LoopPingPong,
  LoopRepeat,
  DoubleSide,
  Sphere,
  Vector3,
  Box3,
  Matrix4,
} from "three";
import Camera from "../../../camera";
import Occlusion from "../../occlusion";
import {
  DEBUG_PHYSICS,
  FPS_FLAGS,
  IS_EDIT_MODE,
  IS_MIRROR_PASS_POSSIBLE,
} from "../../constants";
import emitter from "../../engine-emitter";
import { EngineEvents } from "../../engine-events";
import { disposeThreeResources } from "../../utils/dispose";
import { buildCollisionMeshFromScene } from "./build-collision-mesh";
import Scene from "../../scene";

const _cullCamPos = new Vector3();
const _reachSphere = new Sphere();
const _reachBox = new Box3();

// Seconds of animation between two looks at where it is (see _watchReach).
const REACH_STEP = 0.1;

// Metres added around what was seen, for the movement between two looks.
const REACH_MARGIN = 1.5;

// The same for one mesh alone (wall check).
const MESH_MARGIN = 0.5;

function measureCullSphere(item) {
  const { mesh, sphere } = item;

  if (mesh.isSkinnedMesh && mesh.skeleton) {
    mesh.computeBoundingSphere();
    sphere.copy(mesh.boundingSphere);
  } else {
    if (mesh.geometry.boundingSphere == null) {
      mesh.geometry.computeBoundingSphere();
    }
    sphere.copy(mesh.geometry.boundingSphere);
  }

  sphere.applyMatrix4(mesh.matrixWorld);
  // animated parts move a little around their measured pose
  sphere.radius += 2;
}

/**
 * three.js draws a transparent DoubleSide material in two passes (back faces,
 * then front faces) and sets `material.needsUpdate = true` before EACH pass,
 * so every such material re-runs getProgram() (parameters + custom program
 * cache key strings) twice per render, every frame. The large test world has ~285
 * of these (animated models) => ~20 ms CPU per frame and ~770 extra draws.
 * forceSinglePass draws them in one pass with no program refresh.
 */
export function singlePassDoubleSided(root) {
  root.traverse((child) => {
    const mats = Array.isArray(child.material)
      ? child.material
      : child.material
        ? [child.material]
        : null;
    if (mats == null) return;
    for (let i = 0; i < mats.length; i++) {
      if (mats[i].side === DoubleSide) mats[i].forceSinglePass = true;
    }
  });
}

/**
 * GLTFLoader (and the skeleton-aware clone) give every skinned primitive its
 * own Skeleton, even when they are driven by the same bones with the same
 * inverse bind matrices. three updates every Skeleton each render (bone
 * matrix loop + a float-texture upload). one large world: 459 skeletons / ~97,000 bone
 * matrices / 459 texture uploads per frame collapse to 16 / ~2,200 / 16.
 * Sharing is exact: Skeleton.update() only depends on bones + boneInverses.
 */
export function shareSkeletons(root) {
  const byBones = new Map();
  root.traverse((child) => {
    if (!child.isSkinnedMesh || child.skeleton == null) return;
    const skeleton = child.skeleton;
    let key = "";
    for (let i = 0; i < skeleton.bones.length; i++) {
      key += (skeleton.bones[i] ? skeleton.bones[i].id : -1) + ",";
    }
    let candidates = byBones.get(key);
    if (candidates == null) byBones.set(key, (candidates = []));
    for (let c = 0; c < candidates.length; c++) {
      const shared = candidates[c];
      if (shared === skeleton) return;
      let same = true;
      for (let i = 0; i < skeleton.boneInverses.length && same; i++) {
        same = skeleton.boneInverses[i].equals(shared.boneInverses[i]);
      }
      if (same) {
        child.skeleton = shared;
        return;
      }
    }
    candidates.push(skeleton);
  });
}

export default class ClassicWrapper extends Object3D {
  constructor(gltf, data) {
    super();

    this.isClassic = true;

    /** @type {string|null} */
    this.__cacheKey = null;

    /**
     * @type {import("three/examples/jsm/loaders/GLTFLoader.js").GLTF}
     */
    this.gltf = gltf;

    /**
     * @type {Object}
     */
    this.opts = data;

    this._hasActiveAnimations = false;

    this.add(gltf.scene);

    if (data.position) {
      this.position.copy(data.position);
    }

    if (data.scale) {
      this.scale.copy(data.scale);
    }

    if (data.rotation) {
      this.rotation.set(data.rotation.x, data.rotation.y, data.rotation.z);
    }

    this.paused = true;

    this.actions = {};

    this.activeAnimations = data.animations ?? {};

    this._opacity = data.opacity ?? 1;

    this.animations = this.gltf.animations.slice();

    this.useTransparency = data.useTransparency ?? false;

    this.opacity = this._opacity;

    singlePassDoubleSided(this.gltf.scene);
    shareSkeletons(this.gltf.scene);

    this._distanceCullEvent = this._distanceCull.bind(this);
    emitter.on(EngineEvents.BEFORE_SCENE_RENDER, this._distanceCullEvent);

    // off-screen pause (see _pauseOffScreen)
    this._reach = null;
    this._pausedFor = 0;
    this._isPaused = false;
    this._pauseEvent = this._pauseOffScreen.bind(this);
    emitter.on(EngineEvents.BEFORE_SCENE_RENDER, this._pauseEvent);
  }

  /** The clip, if this model only loops one clip for ever: the only case that may pause. */
  _loopingAction() {
    if (IS_EDIT_MODE == true || this.mixer == null || this.updateEvent == null) return null;

    let looping = null;

    for (const action of this.mixer._actions) {
      if (!action.isRunning()) continue;

      if (
        looping != null ||
        action.loop !== LoopRepeat ||
        action.repetitions !== Infinity ||
        action.__funcListener != null
      ) {
        return null;
      }

      looping = action;
    }

    return looping;
  }

  /**
   * FPS: while a looping clip plays through its first loop, note the box that
   * holds everything it moves. Uses the poses that are drawn anyway: nothing
   * extra is animated.
   */
  _watchReach() {
    const action = this._loopingAction();

    if (action == null) {
      this._dropReach();
      return;
    }

    let reach = this._reach;

    if (reach == null || reach.action !== action || !reach.matrix.equals(this.matrixWorld)) {
      this._dropReach();

      const meshes = [];

      this.gltf.scene.traverse((child) => {
        if (child.isMesh) meshes.push(child);
      });

      reach = this._reach = {
        action,
        meshes,
        matrix: new Matrix4().copy(this.matrixWorld),
        box: new Box3(),
        boxes: meshes.map(() => new Box3()),
        seen: new Uint8Array(Math.ceil(action.getClip().duration / REACH_STEP) || 1),
        left: 0,
      };

      reach.left = reach.seen.length;
    }

    if (reach.left === 0) return;

    const step = Math.min(reach.seen.length - 1, Math.floor(action.time / REACH_STEP));

    if (reach.seen[step] === 1) return;

    reach.seen[step] = 1;
    reach.left--;

    for (let i = 0; i < reach.meshes.length; i++) {
      const mesh = reach.meshes[i];

      if (!mesh.isSkinnedMesh && mesh.geometry.boundingSphere == null) {
        mesh.geometry.computeBoundingSphere();
      }

      const sphere = mesh.isSkinnedMesh ? mesh.boundingSphere : mesh.geometry.boundingSphere;

      if (!(sphere?.radius >= 0)) continue;

      _reachSphere.copy(sphere).applyMatrix4(mesh.matrixWorld).getBoundingBox(_reachBox);

      reach.box.union(_reachBox);
      reach.boxes[i].union(_reachBox);
    }

    if (reach.left === 0) {
      reach.box.expandByScalar(REACH_MARGIN);

      // the whole movement of each mesh is known: it can be checked against the walls
      reach.slots = reach.boxes.map((box) => {
        const slot = Occlusion.track();

        if (!box.isEmpty()) Occlusion.setBox(slot, box.expandByScalar(MESH_MARGIN));

        return slot;
      });
      reach.hidden = reach.meshes.map(() => false);
    }
  }

  _dropReach() {
    const reach = this._reach;

    this._reach = null;

    if (reach?.slots == null) return;

    for (let i = 0; i < reach.slots.length; i++) {
      Occlusion.release(reach.slots[i]);

      if (reach.hidden[i]) reach.meshes[i].visible = true;
    }
  }

  /** FPS: do not draw the meshes whose whole movement is behind walls. */
  _hideBehindWalls(camera) {
    const reach = this._reach;

    if (reach?.slots == null) return;

    const known =
      camera === Camera.current &&
      this._loopingAction() === reach.action &&
      reach.matrix.equals(this.matrixWorld);

    for (let i = 0; i < reach.slots.length; i++) {
      const hide = known && Occlusion.isHidden(reach.slots[i]);

      if (hide === reach.hidden[i]) continue;

      // hidden by somebody else: not ours to show again
      if (hide && reach.meshes[i].visible === false) continue;

      reach.hidden[i] = hide;
      reach.meshes[i].visible = !hide;
    }
  }

  /**
   * FPS: a looping model whose whole movement is out of view is not animated,
   * walked through or drawn. The time it missed is caught up before it is seen
   * again, in the same frame, so it never shows.
   */
  _pauseOffScreen(scene, camera) {
    const reach = this._reach;
    const frustum =
      camera?.frustum ?? (camera === Camera.current ? Camera._frustum : null);

    const pause =
      reach != null &&
      reach.left === 0 &&
      frustum != null &&
      this.parent != null &&
      this._loopingAction() === reach.action &&
      reach.matrix.equals(this.matrixWorld) &&
      !frustum.intersectsBox(reach.box) &&
      !IS_MIRROR_PASS_POSSIBLE();

    if (pause !== this._isPaused) {
      if (pause) {
        this._isPaused = true;
        this.gltf.scene.visible = false;
      } else {
        this._resume();
      }
    }

    if (!this._isPaused) this._hideBehindWalls(camera);
  }

  _resume() {
    if (this._isPaused === false) return;

    this._isPaused = false;
    this.gltf.scene.visible = true;

    const missed = this._pausedFor;

    this._pausedFor = 0;

    this.mixer?.update(missed);
    this.gltf.scene.updateMatrixWorld(true);
  }

  updateMatrixWorld(force) {
    if (this._isPaused && !force) {
      // only itself, to notice when the model is moved
      if (this.matrixAutoUpdate) this.updateMatrix();

      if (this.parent != null) {
        this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
      }

      return;
    }

    super.updateMatrixWorld(force);
  }

  /**
   * FPS: distance culling for the meshes of animated models
   * (FPS_FLAGS.animMaxDistance, Infinity = off). Each mesh gets a world
   * bounding sphere measured once with its current pose (skinned meshes
   * include the bones), plus a 2 m margin for the animation.
   */
  _distanceCull(scene, camera) {
    const maxDistance = FPS_FLAGS.animMaxDistance;

    if (this._cullMeshes == null) {
      if (maxDistance === Infinity) return;

      this._cullMeshes = [];
      this.gltf.scene.traverse((child) => {
        if (child.isMesh) {
          this._cullMeshes.push({ mesh: child, sphere: new Sphere(), hidden: false });
        }
      });
      this._cullStamp = -Infinity;
    }

    const list = this._cullMeshes;

    if (maxDistance === Infinity) {
      for (let i = 0; i < list.length; i++) {
        if (list[i].hidden) {
          list[i].mesh.visible = true;
          list[i].hidden = false;
        }
      }
      return;
    }

    if (camera == null || this.parent == null) return;

    // measure the spheres once, on the first frame the flag is on. A per-frame
    // refresh (skinned computeBoundingSphere walks every vertex through its
    // bones) cost more CPU than the culling saved and caused hitches.
    if (this._cullStamp === -Infinity) {
      this._cullStamp = 0;
      for (let i = 0; i < list.length; i++) measureCullSphere(list[i]);
    }

    _cullCamPos.setFromMatrixPosition(camera.matrixWorld);

    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const far =
        item.sphere.center.distanceTo(_cullCamPos) - item.sphere.radius >
        maxDistance;

      if (far && item.mesh.visible) {
        item.mesh.visible = false;
        item.hidden = true;
      } else if (!far && item.hidden) {
        item.mesh.visible = true;
        item.hidden = false;
      }
    }
  }

  set opacity(value) {
    const apply = (m) => {
      if (m._originalOpacity == null) {
        m._originalOpacity = m.opacity;
      }
      m.opacity = value * m._originalOpacity;

      // FPS: upgradeObject keeps blending only on materials that
      // need it; turn it on while faded (opacity < 1), off again when opaque.
      if (m._originalTransparent != null) {
        const needs =
          m._originalTransparent || this.useTransparency === true || m.opacity < 1;
        if (m.transparent !== needs) {
          m.transparent = needs;
          m.needsUpdate = true;
        }
      }
    };

    this.gltf.scene.traverse((child) => {
      // I'm a mesh
      if (child.material != null) {
        if (Array.isArray(child.material)) {
          for (var i = 0; i < child.material.length; i++) apply(child.material[i]);
        } else {
          apply(child.material);
        }
      }
    });

    this._opacity = value;
  }

  get opacity() {
    return this._opacity;
  }

  updateCoords(position, quaternion, scale) {
    this.position.copy(position);

    this.quaternion.copy(quaternion);

    this.scale.copy(scale);

    if (this.collisionMesh) {
      this.collisionMesh.position.copy(position);

      this.collisionMesh.quaternion.copy(quaternion);

      this.collisionMesh.scale.copy(scale);
    }
  }

  update(delta) {
    if (this._isPaused) {
      this._pausedFor += delta;
      return;
    }

    this.mixer.update(delta);

    this._watchReach();
  }

  stopAllAnimations = ({ fadeOut = 0.1 }) => {
    Object.keys(this.activeAnimations).forEach((key) => {
      this.stop(key, { fadeOut });
    });
  };

  play = (name, opts = {}) => {
    let i = 0;

    let exists = false;

    while (i < this.animations.length) {
      if (this.animations[i].name == name) {
        exists = true;
      }
      i++;
    }

    if (exists) {
      this._resume();

      // INIT
      this.addEvents();

      if (this.mixer == null) {
        this.mixer = new AnimationMixer(this.gltf.scene);
      }
      // INIT

      const animation = this.animations.find(
        (anim) => anim.name.toUpperCase() == name.toUpperCase()
      );

      var action = this.mixer.existingAction(animation);

      if (action == null) {
        action = this.mixer.clipAction(animation);
      }

      if (!opts.reset && action.isRunning()) return;

      if (opts.stopAll) {
        this.stopAllAnimations(opts);
      }

      let loopMode = null;

      if (opts.callback != null) {
        if (action.__funcListener != null) {
          this.mixer.removeEventListener("loop", action.__funcListener);

          this.mixer.removeEventListener("finished", action.__funcListener);

          action.__funcListener = null;
        }

        action.__funcListener = (e) => {
          if (e.action == action) {
            if (e.type == "finished") {
              this.mixer.removeEventListener("loop", action.__funcListener);

              this.mixer.removeEventListener("finished", action.__funcListener);

              action.__funcListener = null;
            }

            opts.callback(e);
          }
        };

        this.mixer.addEventListener("loop", action.__funcListener);

        this.mixer.addEventListener("finished", action.__funcListener);
      }

      if (opts.loop != null) {
        if (opts.loop == "once") {
          loopMode = LoopOnce;
        }
        if (opts.loop == "repeat") {
          loopMode = LoopRepeat;
        }

        if (opts.loop == "pingpong") {
          loopMode = LoopPingPong;
        }
      }

      if (opts.repetitions != null) {
        action.repetitions = opts.repetitions;
      }

      action.clampWhenFinished = opts.clampWhenFinished ?? false;

      action
        .reset()
        .setEffectiveTimeScale(opts.timeScale ?? 1)
        .setEffectiveWeight(opts.weight ?? 1)
        .fadeIn(opts.fadeIn || 0)
        .setLoop(loopMode ?? LoopRepeat, opts.repetitions ?? Infinity)
        .play();

      this.activeAnimations[name] = true;
    } else {
      console.error("animation not found", name);
    }
  };

  stop = (name = null, opts = {}) => {
    if (!this.activeAnimations[name]) {
      console.error("STOP Animation not found", name);
      return;
    }

    this._resume();

    delete this.activeAnimations[name];

    const animation = this.animations.find(
      (anim) => anim.name.toUpperCase() == name.toUpperCase()
    );

    const action = this.mixer.existingAction(animation);

    if (action == null) return;

    if (!opts.fadeOut) {
      action.stop();
    } else {
      action.fadeOut(opts.fadeOut ?? 0);
    }

    if (action.__funcListener) {
      action.__funcListener({ type: "finished", action });
    }
  };

  stopAll(removeEvents = true) {
    this._resume();

    this.activeAnimations = {};

    this.mixer?.setTime(0);

    this.mixer?.stopAllAction();

    if (removeEvents == true) {
      this.removeEvents();
    }
  }

  setAnimationAtTime(animation, val) {
    this._resume();

    let clipAnim = this.animations.find((anim) => anim.name == animation);

    var action = this.mixer.existingAction(clipAnim);

    if (action == null) {
      action = this.mixer.clipAction(clipAnim);
    }

    action.play();

    action.time = val;

    action._mixer?.update(0);
  }

  getAnimationData() {
    let anims = {};

    this.gltf.animations.forEach((anim) => {
      anims[anim.name] = anim;
    });

    return anims;
  }

  buildCollisionMesh() {
    const mesh = buildCollisionMeshFromScene(this.gltf.scene, this.parent);

    if (!mesh) return;

    this.collisionMesh = mesh;

    if (DEBUG_PHYSICS) {
      Scene.add(mesh);
    }

    return mesh;
  }

  addEvents() {
    if (this.updateEvent == null) {
      this.updateEvent = this.update.bind(this);

      emitter.on(EngineEvents.PRE_RENDER, this.updateEvent);
    }
  }

  removeEvents() {
    this._resume();

    if (this.updateEvent != null) {
      emitter.off(EngineEvents.PRE_RENDER, this.updateEvent);

      this.updateEvent = null;
    }
  }

  dispose(force = false) {
    if (this._distanceCullEvent != null) {
      emitter.off(EngineEvents.BEFORE_SCENE_RENDER, this._distanceCullEvent);
      this._distanceCullEvent = null;
    }

    if (this._pauseEvent != null) {
      emitter.off(EngineEvents.BEFORE_SCENE_RENDER, this._pauseEvent);
      this._pauseEvent = null;
    }

    this._dropReach();

    if (this.mixer) {
      this.mixer = null;
    }

    this.removeEvents();

    this.gltf.scene.traverse((child) => {
      if (child.dispose != null) {
        child.dispose();
      }
    });

    if (force == true) {
      disposeThreeResources(this.gltf.scene);
    }
  }
}
