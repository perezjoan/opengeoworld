import { MeshBasicMaterial, MeshLambertMaterial, SkinnedMesh, Sphere } from "three";
import { measureBoneSpheres, poseBoundingSphere } from "./skinned-bounds";
import emitter from "../engine-emitter";
import { EngineEvents } from "../engine-events";
import { CURRENT_LIGHTING_STATE } from "../lighting-state";
import { getFrame } from "../utils/frame-counter";
import { DEFAULT_PIPELINE_OPTIONS, DEFAULT_STATE } from "./constants";
import EventEmitter from "../events/augmented";

let defaultOcclusionMaterial = new MeshBasicMaterial({ color: 0xff0000 });

let defaultMirrorMaterial = new MeshBasicMaterial({ color: 0x00ff00 });

let defaultMaterialLight = new MeshLambertMaterial({ color: 0x0000ff });

let state = Object.assign({}, DEFAULT_STATE);

export default class PipeLineSkinnedMesh extends SkinnedMesh {
  constructor(geometry, material, rule = {}) {
    let pipelineOptions = Object.assign({}, DEFAULT_PIPELINE_OPTIONS);

    pipelineOptions = Object.assign(pipelineOptions, rule);

    super(geometry, material);

    this.isPipeLineMesh = true;

    this.useLighting = false;

    this._material = material;

    this.pipeLineSwitch = false;

    this.pipelineOptions = pipelineOptions;

    this.emitter = new EventEmitter({
      scope: "engine",
    });

    // =====+> DIFFUSE MATERIALS

    // DIFFUSE

    const diffuseMaterial = material;

    // OCCLUSION

    var occlusionMaterial =
      this.pipelineOptions.occlusionMaterial ||
      diffuseMaterial.occlusionMaterial;

    if (occlusionMaterial) {
      if (occlusionMaterial != diffuseMaterial) {
        if (occlusionMaterial.defines == null) {
          occlusionMaterial.defines = {};
        }

        if (diffuseMaterial.defines != null) {
          occlusionMaterial.defines = JSON.parse(
            JSON.stringify(occlusionMaterial.defines)
          );

          occlusionMaterial.defines = Object.assign(
            occlusionMaterial.defines,
            diffuseMaterial.defines
          );
        }

        occlusionMaterial.defines["OCCLUSION"] = "";
      }
    } else {
      occlusionMaterial = diffuseMaterial;
    }

    // MIRROR

    var mirrorMaterial =
      this.pipelineOptions.mirrorMaterial || diffuseMaterial.mirrorMaterial;

    if (mirrorMaterial) {
      if (mirrorMaterial != diffuseMaterial) {
        mirrorMaterial.defines = Object.assign({}, diffuseMaterial.defines);

        mirrorMaterial.defines["MIRROR"] = "";
      }
    } else {
      mirrorMaterial = diffuseMaterial;
    }

    // RECAP

    this.diffuseMaterials = {
      material: diffuseMaterial,

      occlusionMaterial: occlusionMaterial,

      mirrorMaterial: mirrorMaterial,
    };

    // <+======

    // =====+> LIGHTING MATERIALS

    // LIGHTING

    const lightingMaterial =
      this.pipelineOptions.lightingMaterial || diffuseMaterial;

    // IF DIFFERENT FROM DIFFUSE MATERIAL

    if (lightingMaterial != diffuseMaterial) {
      // GOT USE OF LIGHTING CAUSE IT GOT A DIFFERENT MATERIAL AS LIGHTINGMATERIAL

      this.useLighting = true;

      var lightingOcclusionMaterial =
        this.pipelineOptions.lightingOcclusionMaterial ||
        lightingMaterial.occlusionMaterial ||
        this.pipelineOptions.occlusionMaterial;

      // LIGHTING OCCLUSION

      if (lightingOcclusionMaterial) {
        if (lightingOcclusionMaterial != lightingMaterial) {
          if (lightingOcclusionMaterial.defines == null) {
            lightingOcclusionMaterial.defines = {};
          }

          if (lightingMaterial.defines != null) {
            lightingOcclusionMaterial.defines = JSON.parse(
              JSON.stringify(lightingOcclusionMaterial.defines)
            );

            lightingOcclusionMaterial.defines = Object.assign(
              lightingOcclusionMaterial.defines,
              lightingMaterial.defines
            );
          }

          lightingOcclusionMaterial.defines["OCCLUSION"] = "";
        }
      } else {
        lightingOcclusionMaterial = lightingMaterial;
      }

      // LIGHTING MIRROR

      var lightingMirrorMaterial =
        this.pipelineOptions.lightingMirrorMaterial ||
        lightingMaterial.mirrorMaterial;

      if (lightingMirrorMaterial) {
        if (lightingMirrorMaterial != lightingMaterial) {
          lightingMirrorMaterial.defines = Object.assign(
            {},
            lightingMaterial.defines
          );

          lightingMirrorMaterial.defines["MIRROR"] = "";
        }
      } else {
        lightingMirrorMaterial = lightingMaterial;
      }

      // RECAP

      this.lightingMaterials = {
        material: lightingMaterial,

        occlusionMaterial: lightingOcclusionMaterial,

        mirrorMaterial: lightingMirrorMaterial,
      };
    }

    //

    this._addEvents();

    this.material = diffuseMaterial;

    this._mirrorPreviousVisibility = null;

    this._diffusePreviousVisibility = null;

    this._occlusionPreviousVisibility = null;

    this.currentMode = this.diffuseMaterials;

    // The engine's current state, not this module's last-seen copy: the
    // LIGHTING event fires once, and a mesh created after it (e.g. a model
    // streamed in with its chunk) would otherwise stay unlit (black bakes).
    if (this.useLighting && CURRENT_LIGHTING_STATE === true) {
      this._onLighting(true);
    }
  }

  /**
   * three.js culls and sorts a SkinnedMesh with `boundingSphere`, computed
   * once in the rest pose and never updated: animated parts far from their
   * rest spot were culled in plain view, or sorted as if still there. This
   * sphere follows the current pose instead (see skinned-bounds.js).
   *
   * FPS: three reads it several times per frame (culling, sorting), so the
   * result is kept for the frame.
   */
  get boundingSphere() {
    const frame = getFrame();

    if (this._sphereFrame !== frame) {
      this._sphereOfFrame = this._measureBoundingSphere();
      this._sphereFrame = frame;
    }

    return this._sphereOfFrame;
  }

  _measureBoundingSphere() {
    if (this.skeleton) {
      if (this._boneSpheresSkeleton !== this.skeleton || this._boneSpheresGeometry !== this.geometry) {
        this._boneSpheres = measureBoneSpheres(this);
        this._boneSpheresSkeleton = this.skeleton;
        this._boneSpheresGeometry = this.geometry;
      }

      if (this._boneSpheres) {
        if (this._poseSphere == null) this._poseSphere = new Sphere();

        if (poseBoundingSphere(this, this._boneSpheres, this._poseSphere)) {
          return this._poseSphere;
        }
      }
    }

    return this._storedBoundingSphere ?? null;
  }

  set boundingSphere(value) {
    this._storedBoundingSphere = value;
    this._sphereFrame = null;
  }

  overrideOcclusionMaterial(val) {
    this.diffuseMaterials.occlusionMaterial = val;

    if (this.lightingMaterials) {
      this.lightingMaterials.occlusionMaterial = val;
    }
  }

  set material(val) {
    this._material = val;

    if (this.pipeLineSwitch == false) {
      if (this.currentMode) {
        this.currentMode.material = val;

        if (val) {
          // this.currentMode.occlusionMaterial = val.occlusionMaterial  ? val.occlusionMaterial  : val
          // this.currentMode.mirrorMaterial    = val.mirrorMaterial     ? val.mirrorMaterial     : val
        }
      }
    }
  }

  get material() {
    return this._material;
  }

  set diffuseMaterial(val) {
    this.diffuseMaterials.material = val;

    this.material = val;
  }

  get diffuseMaterial() {
    return this.diffuseMaterials.material;
  }

  set mirrorMaterial(val) {
    this.diffuseMaterials.mirrorMaterial = val;
  }

  get mirrorMaterial() {
    return this.diffuseMaterials.mirrorMaterial;
  }

  set occlusionMaterial(val) {
    this.diffuseMaterials.occlusionMaterial = val;
  }

  get occlusionMaterial() {
    return this.diffuseMaterials.occlusionMaterial;
  }

  clone() {
    return this;
  }

  _onOcclusion(val) {
    this.pipeLineSwitch = val;

    if (
      this.geometry.isInstancedBufferGeometry == true &&
      this.geometry._maxInstanceCount == 0
    ) {
      return;
    }

    // if( this.visible == false ){

    //     return
    // }

    if (this.pipelineOptions.visibleOnOcclusion == false) {
      if (val == true) {
        this._occlusionPreviousVisibility = this.visible;

        this.visible = false;
      } else {
        this.visible = this._occlusionPreviousVisibility || this.visible;
      }
    }

    // if should not visible on diffuse

    if (this.pipelineOptions.visibleOnDiffuse == false) {
      // on diffuse pas

      if (val == true) {
        this._diffusePreviousVisibility = this.visible;

        this.visible =
          this._diffusePreviousVisibility == true ? true : this.visible;
      } else {
        this._diffusePreviousVisibility = this.visible;

        this.visible = false;
      }
    }

    this.material = val
      ? this.currentMode.occlusionMaterial
        ? this.currentMode.occlusionMaterial
        : defaultOcclusionMaterial
      : this.currentMode.material;

    if (val == true && this.pipelineOptions.overrideOcclusionMaterial != null) {
      this.material = this.pipelineOptions.overrideOcclusionMaterial;
    }

    state.occlusion = val;
  }

  _onMirror(val) {
    this.pipeLineSwitch = val;

    if (
      this.geometry.isInstancedBufferGeometry == true &&
      this.geometry._maxInstanceCount == 0
    ) {
      return;
    }

    // if( this.visible == false ){

    //     return
    // }

    if (this.pipelineOptions.visibleOnMirror == false) {
      if (val == true) {
        this._mirrorPreviousVisibility = this.visible;

        this.visible = false;
      } else {
        this.visible = this._mirrorPreviousVisibility;
      }
    }

    if (this.pipelineOptions.visibleOnMirror == true) {
      if (val == true) {
        this._mirrorPreviousVisibility = this.visible;

        this.visible = true;
      } else {
        this.visible =
          this._mirrorPreviousVisibility != null
            ? this._mirrorPreviousVisibility
            : this.visible;

        this._mirrorPreviousVisibility = null;
      }
    }

    this.material = val
      ? this.currentMode.mirrorMaterial
        ? this.currentMode.mirrorMaterial
        : defaultMirrorMaterial
      : this.currentMode.material;

    state.mirror = val;
  }

  _onLighting(val) {
    this.currentMode = val ? this.lightingMaterials : this.diffuseMaterials;

    state.lighting = val;

    // console.log( state.mirror )
    // console.log( state.occlusion )

    this._onMirror(state.mirror);

    this._onOcclusion(state.occlusion);

    // _onMirror / _onOcclusion skip instanced meshes with no instances yet
    // (a model that was just created), leaving the previous mode's material
    // on screen. Outside those passes, show this mode's material directly.
    if (!state.mirror && !state.occlusion) {
      this._material = this.currentMode.material;
    }
  }

  _addEvents() {
    if (this.occlusionEvent == null) {
      this.occlusionEvent = this._onOcclusion.bind(this);

      emitter.on(EngineEvents.OCCLUSION, this.occlusionEvent);
    }

    if (this.mirrorEvent == null) {
      this.mirrorEvent = this._onMirror.bind(this);

      emitter.on(EngineEvents.MIRROR, this.mirrorEvent);
    }

    if (this.useLighting && this.lightingEvent == null) {
      this.lightingEvent = this._onLighting.bind(this);

      emitter.on(EngineEvents.LIGHTING, this.lightingEvent);
    }
  }

  _removeEvents() {
    if (this.occlusionEvent) {
      emitter.off(EngineEvents.OCCLUSION, this.occlusionEvent);
    }

    if (this.occlusionEvent) {
      emitter.off(EngineEvents.MIRROR, this.mirrorEvent);
    }

    if (this.lightingEvent) {
      emitter.off(EngineEvents.LIGHTING, this.lightingEvent);
    }
  }

  destroy() {
    this.emitter.removeAllListeners();

    this._removeEvents();
  }

  dispose() {
    this.destroy();
  }
}
