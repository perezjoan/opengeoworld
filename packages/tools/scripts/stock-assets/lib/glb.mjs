// Writes a Mesh (see mesh.mjs) as a GLB: one primitive, one material with a palette picture and,
// for glowing slots, an emissive palette. With a skeleton it becomes a VRM 1.0 avatar.
import { sub } from "./mesh.mjs";
import { encodePng } from "./image.mjs";

const CELLS = 8, PX = 4; // 8 x 8 colours of 4 x 4 pixels
export const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/**
 * @param {import("./mesh.mjs").Mesh} mesh
 * @param {{ name:string, colors:Record<string,string>, glow?:Record<string,string>, bones?:Record<string,{parent:string|null,pos:number[]}>, vrm?:object, rough?:number, extraNodes?:any[] }} o
 */
export async function writeGlb(mesh, o) {
  const faces = mesh.faces();
  const slots = [...new Set(faces.map((f) => f.slot))];
  if (slots.length > CELLS * CELLS) throw new Error("too many colours");
  const uvOf = Object.fromEntries(slots.map((s, i) => [s, [((i % CELLS) + 0.5) / CELLS, (Math.floor(i / CELLS) + 0.5) / CELLS]]));

  const boneNames = o.bones ? Object.keys(o.bones) : [];
  const J = Object.fromEntries(boneNames.map((n, i) => [n, i]));
  const pos = [], nor = [], uv = [], jnt = [], wgt = [], index = [], seen = new Map();
  for (const f of faces) for (const v of f.v) {
    const s = o.bones ? [...v.skin.filter(([, w]) => w > 0.001), ["", 0], ["", 0], ["", 0]].slice(0, 4) : [];
    const key = [...v.p, ...f.n, f.slot].map((x) => (typeof x === "number" ? x.toFixed(4) : x)).join() + s.map(([b, w]) => b + w.toFixed(3)).join();
    let i = seen.get(key);
    if (i === undefined) {
      i = pos.length / 3;
      seen.set(key, i);
      pos.push(...v.p); nor.push(...f.n); uv.push(...uvOf[f.slot]);
      if (o.bones) {
        const total = s.reduce((t, [, w]) => t + w, 0);
        for (const [b] of s) if (b && !(b in J)) throw new Error(`no bone ${b}`);
        jnt.push(...s.map(([b]) => J[b] ?? 0));
        wgt.push(...s.map(([, w]) => w / total));
      }
    }
    index.push(i);
  }

  const palette = (colorOf) => {
    const W = CELLS * PX, d = new Uint8Array(W * W * 3);
    slots.forEach((s, i) => {
      const c = colorOf(s), x0 = (i % CELLS) * PX, y0 = Math.floor(i / CELLS) * PX;
      for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) d.set(c, ((y0 + y) * W + x0 + x) * 3);
    });
    return encodePng(W, W, 3, d);
  };
  for (const s of slots) if (!o.colors[s]) throw new Error(`${o.name}: no colour for ${s}`);
  const images = [await palette((s) => hex(o.colors[s]))];
  const glowing = slots.some((s) => o.glow?.[s]);
  if (glowing) images.push(await palette((s) => (o.glow[s] ? hex(o.glow[s]) : [0, 0, 0])));

  const bin = [], bufferViews = [], accessors = [];
  let len = 0;
  const view = (buf, target) => {
    const pad = (4 - (len % 4)) % 4;
    if (pad) { bin.push(Buffer.alloc(pad)); len += pad; }
    bufferViews.push({ buffer: 0, byteOffset: len, byteLength: buf.length, ...(target ? { target } : {}) });
    bin.push(buf); len += buf.length;
    return bufferViews.length - 1;
  };
  const acc = (typed, type, componentType, target, extra = {}) => {
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    accessors.push({ bufferView: view(Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength), target), componentType, count: typed.length / size, type, ...extra });
    return accessors.length - 1;
  };
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) { min[i % 3] = Math.min(min[i % 3], Math.fround(pos[i])); max[i % 3] = Math.max(max[i % 3], Math.fround(pos[i])); }

  const attributes = {
    POSITION: acc(new Float32Array(pos), "VEC3", 5126, 34962, { min, max }),
    NORMAL: acc(new Float32Array(nor), "VEC3", 5126, 34962),
    TEXCOORD_0: acc(new Float32Array(uv), "VEC2", 5126, 34962),
  };
  if (o.bones) {
    attributes.JOINTS_0 = acc(new Uint8Array(jnt), "VEC4", 5121, 34962);
    attributes.WEIGHTS_0 = acc(new Float32Array(wgt), "VEC4", 5126, 34962);
  }
  const wide = pos.length / 3 > 65535;
  const indices = acc(wide ? new Uint32Array(index) : new Uint16Array(index), "SCALAR", wide ? 5125 : 5123, 34963);

  const material = {
    name: o.name, doubleSided: false,
    pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: o.rough ?? 0.85 },
    ...(glowing ? { emissiveFactor: [1, 1, 1], emissiveTexture: { index: 1 } } : {}),
  };
  let nodes, scene, skins;
  if (o.bones) {
    const cap = (n) => n[0].toUpperCase() + n.slice(1);
    nodes = [{ name: "Root", children: [1] }];
    for (const n of boneNames) {
      const b = o.bones[n], pp = b.parent ? o.bones[b.parent].pos : [0, 0, 0];
      const children = boneNames.filter((k) => o.bones[k].parent === n).map((k) => J[k] + 1);
      nodes.push({ name: cap(n), translation: sub(b.pos, pp).map((x) => +x.toFixed(5)), ...(children.length ? { children } : {}) });
    }
    const ibm = new Float32Array(boneNames.length * 16);
    boneNames.forEach((n, i) => { const [x, y, z] = o.bones[n].pos; ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1], i * 16); });
    skins = [{ joints: boneNames.map((_, i) => i + 1), inverseBindMatrices: acc(ibm, "MAT4", 5126), skeleton: 1 }];
    nodes.push({ name: "Body", mesh: 0, skin: 0 });
    scene = [0, nodes.length - 1];
  } else {
    nodes = [{ name: o.name, mesh: 0 }];
    scene = [0];
  }

  const gltf = {
    asset: { version: "2.0", generator: "stock-assets" },
    ...(o.vrm ? { extensionsUsed: ["VRMC_vrm"] } : {}),
    scene: 0, scenes: [{ nodes: scene }], nodes,
    meshes: [{ name: o.name, primitives: [{ attributes, indices, material: 0, mode: 4 }] }],
    ...(skins ? { skins } : {}),
    materials: [material],
    samplers: [{ magFilter: 9728, minFilter: 9728, wrapS: 33071, wrapT: 33071 }],
    textures: images.map((_, i) => ({ sampler: 0, source: i })),
    images: images.map((png, i) => ({ name: i ? "glow" : "colours", mimeType: "image/png", bufferView: view(png) })),
    accessors, bufferViews, buffers: [{ byteLength: 0 }],
    ...(o.vrm ? {
      extensions: {
        VRMC_vrm: {
          specVersion: "1.0", meta: o.vrm,
          humanoid: { humanBones: Object.fromEntries(boneNames.map((n, i) => [n, { node: i + 1 }])) },
        },
      },
    } : {}),
  };
  const body = Buffer.concat([...bin, Buffer.alloc((4 - (len % 4)) % 4)]);
  gltf.buffers[0].byteLength = body.length;
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
  return {
    glb: Buffer.concat([u32(0x46546c67, 2, 28 + json.length + body.length, json.length, 0x4e4f534a), json, u32(body.length, 0x004e4942), body]),
    triangles: faces.length, vertices: pos.length / 3,
  };
}
