import PipeLineMesh from "../../../internal/pipeline/pipeline-mesh";
import { disposeThreeResources } from "../../../internal/utils/dispose";
import {
  Box3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LinearSRGBColorSpace,
  MeshBasicMaterial,
  ShaderMaterial,
  Vector3,
} from "three";

/** Same cyan as the selection in the studio. */
const MARKER_COLOR = 0x5ad2ff;

const defSize = new Vector3(1, 3, 1);

/**
 * The spawn marker: thin rings and ticks on the floor, like a survey mark, with
 * a faint wall that fades out upwards. Drawn on portals (spawn points) in play and edit mode,
 * and around the legacy player marker in the studio.
 *
 * @internal
 */
export class SpawnSelectionMesh {
  static create(bbox?: Box3) {
    const size = bbox ? bbox.getSize(new Vector3()) : defSize;

    const height = size.y;

    const radius = Math.max(size.x, size.z) / 1.6;

    const baseY = bbox ? bbox.min.y : 0;

    const vertexShader = `
            varying vec2 vUv;

            void main() {
               vUv = uv;
               gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `;

    const occlusionMaterial = new MeshBasicMaterial({ color: 0x0000 });

    // drawn as they are (no light, no colour conversion), like the editor grid
    const color = new Color().setHex(MARKER_COLOR, LinearSRGBColorSpace);

    const baseGeo = new CircleGeometry(radius, 96).rotateX(-Math.PI / 2);

    // translate baseGeo so that y local pos is same as bbox.min.y
    baseGeo.translate(0, baseY, 0);

    const base = new PipeLineMesh(
      baseGeo,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        uniforms: { color: { value: color } },
        polygonOffset: true,
        polygonOffsetFactor: -2.0,
        polygonOffsetUnits: -8.0,
        vertexShader,
        fragmentShader: `
              varying vec2 vUv;
              uniform vec3 color;

              // a line of the given half width, one pixel soft at the edges
              float line(float d, float w) {
                float aa = fwidth(d);
                return 1. - smoothstep(w, w + aa, abs(d));
              }

              void main() {
                vec2 p = (vUv - 0.5) * 2.;
                float r = length(p);

                float rings = max(line(r - 0.975, 0.012), 0.6 * line(r - 0.5, 0.005));

                // four ticks, like a survey mark
                float inTick = step(0.8, r) * step(r, 0.975) + step(r, 0.12);
                float ticks = inTick * max(line(p.x, 0.008), line(p.y, 0.008));

                float alpha = max(0.12, max(rings, ticks));
                gl_FragColor = vec4(color, alpha);
              }
            `,
      }),
      {
        occlusionMaterial,
        visibleOnMirror: false,
      }
    );

    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: { color: { value: color } },
      vertexShader,
      fragmentShader: `
              uniform vec3 color;
              varying vec2 vUv;

              void main() {
                gl_FragColor = vec4(color, 0.22 * (1. - smoothstep(0.0, 0.35, vUv.y)));
              }
            `,
    });

    const haloGeo = new CylinderGeometry(radius, radius, height, 64, 1, true);

    // translate haloGeo so that y local pos is same as bbox.min.y
    haloGeo.translate(0, baseY + height / 2, 0);

    const mesh = new PipeLineMesh(haloGeo, material, {
      occlusionMaterial,
      visibleOnMirror: false,
    });

    mesh.renderOrder = 1_000_000;

    const group = new Group();

    group.add(mesh);

    group.add(base);

    return group;
  }

  /** A halo of the given floor radius and height, base at local y = 0. */
  static createForRadius(radius: number, height: number) {
    const r = radius * 0.8; // create() divides the box width by 1.6
    return SpawnSelectionMesh.create(
      new Box3(new Vector3(-r, 0, -r), new Vector3(r, height, r)),
    );
  }

  static dispose(mesh: Group) {
    disposeThreeResources(mesh);

    for (let i = 0; i < mesh.children.length; i++) {
      disposeThreeResources(mesh.children[i]);
    }
  }
}
