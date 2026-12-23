import { Color } from "three";

// instance model materials

import InstancedLambert from "../rendering/materials/instancedlambert";

import InstancedStandard from "../rendering/materials/instancedstandard";

import InstancedShadow from "../rendering/materials/instancedshadow";

import InstancedOcclusion from "../rendering/materials/instancedocclusion";

import InstancedBasic from "../rendering/materials/instancedbasic";

import InstancedToon from "../rendering/materials/instancedtoon";

import InstancedOutline from "../rendering/materials/instancedoutline";

import {
  InstancedGlitchLambert,
  InstancedGlitchBasic,
} from "../rendering/materials/instancedglitch";

import {
  InstancedGhostBasic,
  InstancedGhostLambert,
} from "../rendering/materials/instancedghost";

// =<

// classic model materials

import MeshToonMaterial from "../rendering/materials/toon";

import MeshOutlineMaterial from "../rendering/materials/outline";

import {
  GlitchBasic,
  GlitchLambert,
} from "../rendering/materials/glitch";

import {
  GhostBasic,
  GhostLambert,
} from "../rendering/materials/ghost";

import PipeLineMesh from "./pipeline-mesh";

import PipeLineSkinnedMesh from "./pipeline-skinned-mesh";

import InstancedPipelineMesh from "./instanced-pipeline-mesh";

import { RENDER_MODES } from "./constants";

import { CAMERA_LAYERS } from "../constants";

import { SkinnedMesh, MeshBasicMaterial } from "three";

import InstanceOpacityPlugin from "../rendering/libraries/visuals/instanceopacity";

import { withUnlitEmissive, applyUnlitEmissive } from "./unlit-emissive";

const instanceOpacityPlugin = new InstanceOpacityPlugin();

/**
 * Model units: a see-through surface bigger than this (a shop window, a glass
 * pane over a poster, an aquarium wall) is drawn before the smaller see-through
 * things (flames, glows, decals). They write no depth, so three.js orders them
 * by their centre only, and a big pane's centre says little about where it is:
 * from many angles it counted as nearer and was painted over a flame in front.
 */
const LARGE_TRANSPARENT_RADIUS = 15;

function setTransparentDrawOrder(mesh, geometry, material) {
  const m = Array.isArray(material) ? material[0] : material;
  if (!m || m.transparent !== true || m.depthWrite !== false) return;
  // instanced geometry: originalSphere is its own; boundingSphere is rewritten every frame
  let sphere = geometry.originalSphere;
  if (sphere == null) {
    if (geometry.boundingSphere == null) geometry.computeBoundingSphere();
    sphere = geometry.boundingSphere;
  }
  if (sphere != null && sphere.radius > LARGE_TRANSPARENT_RADIUS) mesh.renderOrder = -1;
}

class ModelPipeline {
  // assign for VRMS

  get(mesh, geometry, originalMaterial, opts) {
    var newMesh = mesh;

    // Pictures far out in the sky (planets): no distance haze, it would hide them.
    // The copies below take this over from the original material.
    if (originalMaterial?.name?.startsWith("SKY_")) originalMaterial.fog = false;

    if (opts.instance) {
      return this.assingModelInstance(
        newMesh,
        geometry,
        originalMaterial,
        opts,
      );
    } else {
      return this.assignModelDefault(newMesh, geometry, originalMaterial, opts);
    }
  }

  // assign instance vrm

  assingModelInstance(mesh, geometry, originalMaterial, opts) {
    opts.plugins = [...(opts.plugins || [])];

    let useTransparency = opts.useTransparency;

    // override transparency if asked
    if (
      opts.useTransparency == true ||
      opts.renderMode == RENDER_MODES.ERROR ||
      opts.renderMode == RENDER_MODES.GHOST
    ) {
      useTransparency = true;
    }

    // override transparency sorting if asked

    geometry.transparencySorting = useTransparency;

    var newMesh = mesh;

    if (
      useTransparency == true &&
      opts.plugins.includes(instanceOpacityPlugin) == false
    ) {
      opts.plugins.push(instanceOpacityPlugin);
    }

    var diffuseMaterial = opts.useStandard
      ? new InstancedStandard({ plugins: opts.plugins })
      : new InstancedBasic(
          withUnlitEmissive({ plugins: opts.plugins }, originalMaterial)
        );

    diffuseMaterial.copy(originalMaterial);

    // Unlit copy: keep emissive (light-baked materials would render black).
    if (!opts.useStandard) applyUnlitEmissive(diffuseMaterial, originalMaterial);

    var lightingMaterial;

    switch (opts.renderMode) {
      case RENDER_MODES.SELECT:
        lightingMaterial =
          originalMaterial.type == "MeshLambertMaterial"
            ? new InstancedLambert({ plugins: opts.plugins })
            : new InstancedStandard({ plugins: opts.plugins });

        lightingMaterial.copy(originalMaterial);

        var outLineMaterial = new InstancedOutline(opts);

        outLineMaterial.uniforms.outlineColor.value.setHex(0x00ff00);

        diffuseMaterial = [lightingMaterial, outLineMaterial];

        lightingMaterial = [lightingMaterial, outLineMaterial];

        break;

      // Multi render

      case RENDER_MODES.TOON:
        lightingMaterial = new InstancedToon(opts);

        lightingMaterial.copy(originalMaterial);

        lightingMaterial.depthTest = true;

        lightingMaterial.depthWrite = true;

        var outLineMaterial = new InstancedOutline(opts);

        outLineMaterial.transparent = true && useTransparency;

        diffuseMaterial = [lightingMaterial, outLineMaterial];

        lightingMaterial = [lightingMaterial, outLineMaterial];

        break;

      case RENDER_MODES.GLITCH:
        diffuseMaterial = new InstancedGlitchBasic(opts);
        diffuseMaterial.copy(originalMaterial);

        lightingMaterial = new InstancedGlitchLambert(opts);
        lightingMaterial.copy(originalMaterial);

        diffuseMaterial.transparent = true && useTransparency;
        lightingMaterial.transparent = true && useTransparency;

        break;

      case RENDER_MODES.GHOST:
      case RENDER_MODES.ERROR:
        // override transparency sorting

        // geometry.transparencySorting = true

        const parameters = {
          uniforms: {
            rimPower: {
              value: opts.renderMode == RENDER_MODES.ERROR ? 0.5 : 1.0,
            },
            minAlpha: {
              value: opts.renderMode == RENDER_MODES.ERROR ? 0.2 : 0.05,
            },
          },
          plugins: opts.plugins,
        };

        diffuseMaterial = new InstancedGhostBasic(parameters);

        diffuseMaterial.copy(originalMaterial);

        lightingMaterial = new InstancedGhostLambert(parameters);

        lightingMaterial.copy(originalMaterial);

        if (opts.renderMode == RENDER_MODES.ERROR) {
          diffuseMaterial.color.setHex(0xff0000);
          lightingMaterial.color.setHex(0xff0000);
        }

        diffuseMaterial.transparent = true && useTransparency;
        lightingMaterial.transparent = true && useTransparency;

        diffuseMaterial.side = 0;
        lightingMaterial.side = 0;

        break;

      default:
        lightingMaterial =
          originalMaterial.type == "MeshLambertMaterial"
            ? new InstancedLambert({ plugins: opts.plugins })
            : new InstancedStandard({ plugins: opts.plugins });

        lightingMaterial.copy(originalMaterial);

        // debugger;

        if (opts.envmapIntensity) {
          // @ts-ignore
          lightingMaterial.envMapIntensity = opts.envmapIntensity;
        }

        break;
    }

    if (!(newMesh instanceof InstancedPipelineMesh)) {
      globalThis.ll = lightingMaterial;

      newMesh = new InstancedPipelineMesh(geometry, diffuseMaterial, {
        type: "",

        visibleOnDiffuse: opts.pipelineOptions.visibleOnDiffuse,
        visibleOnOcclusion: opts.pipelineOptions.visibleOnOcclusion,
        visibleOnMirror: opts.pipelineOptions.visibleOnMirror,
        lightingMaterial: lightingMaterial,
        occlusionMaterial: diffuseMaterial,
        lightingOcclusionMaterial: lightingMaterial,
      });
    } else {
      newMesh.updateMaterials(diffuseMaterial, {
        visibleOnDiffuse: opts.pipelineOptions.visibleOnDiffuse,
        visibleOnOcclusion: opts.pipelineOptions.visibleOnOcclusion,
        visibleOnMirror: opts.pipelineOptions.visibleOnMirror,
        lightingMaterial: lightingMaterial,
        occlusionMaterial: diffuseMaterial,
        lightingOcclusionMaterial: lightingMaterial,
      });
    }

    const geo = newMesh.geometry;

    newMesh.geometry.groups = [];

    switch (opts.renderMode) {
      case RENDER_MODES.TOON:
      case RENDER_MODES.SELECT:
        newMesh.geometry.groups = [
          { start: 0, count: geo.index.count, materialIndex: 0 },
          { start: 0, count: geo.index.count, materialIndex: 1 },
        ];

        break;
    }

    newMesh.customDepthMaterial = new InstancedShadow();

    newMesh.customDepthMaterial.map = originalMaterial.map;
    newMesh.customDepthMaterial.alphaTest = originalMaterial.alphaTest;

    newMesh.castShadow = true;
    newMesh.receiveShadow = true;

    if (opts.enableRealTimeShadow == true) {
      newMesh.layers.disableAll();

      newMesh.layers.set(CAMERA_LAYERS.DYNAMIC);
    }

    newMesh.frustumCulled = false;

    setTransparentDrawOrder(newMesh, newMesh.geometry, originalMaterial);

    newMesh.matrixAutoUpdate = false;

    newMesh.matrixWorldAutoUpdate = false;

    return newMesh;
  }

  assignModelDefault(mesh, geometry, originalMaterial, opts) {
    var newMesh = mesh;

    var diffuseMaterial = originalMaterial;

    if (opts.useTransparency == true) {
      originalMaterial.transparent = true;
    }

    var lightingMaterial;

    switch (opts.renderMode) {
      case RENDER_MODES.GLITCH:
        diffuseMaterial = new GlitchBasic();
        diffuseMaterial.copy(originalMaterial);

        lightingMaterial = new GlitchLambert();
        lightingMaterial.copy(originalMaterial);

        break;

      // Multi render

      case RENDER_MODES.TOON:
        lightingMaterial = new MeshToonMaterial(opts);

        lightingMaterial.copy(originalMaterial);

        lightingMaterial.depthTest = true;

        lightingMaterial.depthWrite = true;

        var outLineMaterial = new MeshOutlineMaterial(opts);

        diffuseMaterial = [lightingMaterial, outLineMaterial];

        lightingMaterial = [lightingMaterial, outLineMaterial];

        break;

      case RENDER_MODES.GHOST:
      case RENDER_MODES.ERROR:
        const parameters = {
          uniforms: {
            rimPower: {
              value: opts.renderMode == RENDER_MODES.ERROR ? 0.5 : 1.0,
            },
            minAlpha: {
              value: opts.renderMode == RENDER_MODES.ERROR ? 0.2 : 0.05,
            },
          },
        };

        diffuseMaterial = new GhostBasic(parameters);

        diffuseMaterial.copy(originalMaterial);

        lightingMaterial = new GhostLambert(parameters);

        lightingMaterial.copy(originalMaterial);

        if (opts.renderMode == RENDER_MODES.ERROR) {
          diffuseMaterial.color.setHex(0xff0000);
          lightingMaterial.color.setHex(0xff0000);
        }

        diffuseMaterial.transparent = true;
        lightingMaterial.transparent = true;

        diffuseMaterial.side = 0;
        lightingMaterial.side = 0;

        break;

      default:
        lightingMaterial = originalMaterial;

        if (opts.envmapIntensity) {
          // @ts-ignore
          lightingMaterial.envMapIntensity = opts.envmapIntensity;
        }

        break;
    }

    const occlusionMaterial = new MeshBasicMaterial({
      side: 2,
      color: 0x000000,
    });

    var meshConstructor =
      newMesh instanceof SkinnedMesh ? PipeLineSkinnedMesh : PipeLineMesh;

    newMesh = new meshConstructor(geometry, diffuseMaterial, {
      type: "",
      visibleOnDiffuse: opts.pipelineOptions.visibleOnDiffuse,
      visibleOnOcclusion: opts.pipelineOptions.visibleOnOcclusion,
      visibleOnMirror: opts.pipelineOptions.visibleOnMirror,
      occlusionMaterial: occlusionMaterial,
      lightingMaterial: lightingMaterial,
      lightingOcclusionMaterial: occlusionMaterial,
    });

    const geo = newMesh.geometry;

    newMesh.geometry.groups = [];

    switch (opts.renderMode) {
      // setup multi render

      case RENDER_MODES.TOON:
        newMesh.geometry.groups = [
          { start: 0, count: geo.index.count, materialIndex: 0 },
          { start: 0, count: geo.index.count, materialIndex: 1 },
        ];

        break;
    }

    newMesh.castShadow = true;

    newMesh.receiveShadow = true;

    if (opts.enableRealTimeShadow == true) {
      newMesh.layers.disableAll();

      newMesh.layers.set(CAMERA_LAYERS.DYNAMIC);
    }

    setTransparentDrawOrder(newMesh, geometry, originalMaterial);

    return newMesh;
  }
}

export default new ModelPipeline();
