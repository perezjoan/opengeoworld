import { BackSide, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from "three";

/** A clear sky for any height of the sun, with stars at night. Drawn behind everything. */
export class SkyDome extends Mesh<SphereGeometry, ShaderMaterial> {
  constructor() {
    super(
      new SphereGeometry(1, 48, 24),
      new ShaderMaterial({
        side: BackSide,
        depthTest: false,
        depthWrite: false,
        uniforms: { sun: { value: new Vector3(0, 1, 0) } },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = position;
            vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position * 10.0, 1.0);
            gl_Position = p;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 sun;
          varying vec3 vDir;
          float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
          void main() {
            vec3 d = normalize(vDir);
            float up = max(d.y, 0.0);
            float day = smoothstep(-0.12, 0.18, sun.y);
            float dusk = smoothstep(-0.2, -0.01, sun.y) * (1.0 - smoothstep(0.08, 0.42, sun.y));
            float toSun = max(dot(d, sun), 0.0);
            vec3 night = mix(vec3(0.022, 0.032, 0.075), vec3(0.004, 0.007, 0.022), pow(up, 0.5));
            vec3 blue = mix(vec3(0.62, 0.77, 0.92), vec3(0.13, 0.34, 0.72), pow(up, 0.55));
            vec3 color = mix(night, blue, day);
            float low = pow(1.0 - up, 5.0);
            float near = 0.35 + 0.65 * pow(max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(sun.x, 0.0, sun.z) + 1e-5)) * 0.5 + 0.5, 0.0), 2.0);
            color = mix(color, vec3(0.98, 0.46, 0.2), dusk * low * near * 0.85);
            color += vec3(1.0, 0.86, 0.62) * (pow(toSun, 220.0) * 0.55 + pow(toSun, 12.0) * 0.12) * max(day, dusk);
            color += vec3(1.0, 0.96, 0.86) * smoothstep(0.99992, 0.99997, toSun) * 3.0 * step(-0.02, sun.y);
            vec3 cell = floor(d * 190.0);
            float star = step(0.9987, hash(cell)) * smoothstep(0.55, 0.1, length(fract(d * 190.0) - 0.5));
            color += star * (1.0 - smoothstep(-0.2, -0.05, sun.y)) * smoothstep(0.02, 0.25, d.y) * (0.4 + 0.6 * hash(cell + 3.0));
            gl_FragColor = vec4(color, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.name = "SKY_DOME";
    this.frustumCulled = false;
    this.renderOrder = -Infinity;
    this.raycast = () => {};
  }

  set sun(v: { x: number; y: number; z: number }) {
    this.material.uniforms.sun.value.set(v.x, v.y, v.z);
  }

  dispose() {
    this.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
