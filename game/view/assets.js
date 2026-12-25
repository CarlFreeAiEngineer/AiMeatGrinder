// Loads the painted materials and draws the small pictures the display makes itself.
import * as THREE from "./lib/three.js";
import { LAYERS, noise } from "./mesh.js";

/**
 * Stack the materials into two textures with one layer each. The first picture is made from two small sheets
 * that hold every material; `sharpen` then puts the full pictures in, one by one, while the game already runs.
 */
export async function materials(renderer, size, onStep) {
  const gl = renderer.getContext(), levels = Math.log2(size) + 1, cell = 256;
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  const make = (format) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, format, size, size, LAYERS.length);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, size > 512 ? 6 : 2);
    return t;
  };
  const raw = { c: make(gl.SRGB8_ALPHA8), n: make(gl.RGBA8) };
  renderer.resetState();
  const how = { colorSpaceConversion: "none", premultiplyAlpha: "none" };
  const load = async (name) => { const r = await fetch(new URL(`./tex/${name}.webp`, import.meta.url)); if (!r.ok) throw new Error(name); return r.blob(); };
  const put = (tex, level, layer, pic) => {
    gl.activeTexture(gl.TEXTURE0), gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false), gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false), gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4), gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, layer, pic.width, pic.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, pic);
    pic.close(), renderer.resetState();
  };
  await Promise.all(["c", "n"].map(async (k) => {
    const sheet = await createImageBitmap(await load(`all${cell}.${k}`), how); onStep?.();
    await Promise.all(LAYERS.map(async (_, layer) => put(raw[k], 0, layer, await createImageBitmap(sheet, (layer % 5) * cell, Math.floor(layer / 5) * cell, cell, cell, { ...how, resizeWidth: size, resizeHeight: size, resizeQuality: "medium" }))));
    sheet.close(), onStep?.();
  }));
  for (const t of [raw.c, raw.n]) gl.activeTexture(gl.TEXTURE0), gl.bindTexture(gl.TEXTURE_2D_ARRAY, t), gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  renderer.resetState();
  const pause = () => new Promise((ok) => requestAnimationFrame(ok));
  /** Put one picture in, a strip a frame, so that no frame is late. `sizes` holds its points at every size, largest first. */
  const pour = async (tex, layer, sizes) => {
    for (const [level, px] of sizes.entries()) {
      const w = size >> level, rows = Math.max(1, Math.min(w, Math.floor(196608 / w)));
      for (let y = 0; y < w; y += rows) {
        gl.activeTexture(gl.TEXTURE0), gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false), gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false), gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, y, layer, w, Math.min(rows, w - y), 1, gl.RGBA, gl.UNSIGNED_BYTE, px.subarray(y * w * 4)), renderer.resetState();
        if (w > 128) await pause();
      }
    }
  };
  /** The full pictures. `read(name, cells)` has the worker fetch and unpack one, and cut a sheet into its materials. */
  const sharpen = async (read) => {
    if (size === 512) { for (const k of ["c", "n"]) for (let layer = 0; layer < LAYERS.length; layer++) { const p = await read(`all512.${k}`, layer); if (!p) return; await pour(raw[k], layer, p); } return; }
    for (const [layer, name] of LAYERS.entries()) for (const k of ["c", "n"]) { const p = await read(`${name}.${k}`, -1); if (p) await pour(raw[k], layer, p); } // without it, the soft one will do
  };
  return { maps: [raw.c, raw.n].map((t) => wrap(renderer, t, new THREE.DataArrayTexture(null, size, size, LAYERS.length))), sharpen };
}
function wrap(renderer, raw, tex) {
  const p = renderer.properties.get(tex);
  p.__webglTexture = raw, p.__webglInit = true, p.__version = tex.version;
  return tex;
}

/** Soft tiling noise: three sizes of cloud in red, green and blue. */
export function noiseTexture(size = 256) {
  const d = new Uint8Array(size * size * 4);
  const loop = (x, y, f, z) => { // tiles, because it walks around a torus drawn flat
    const u = (x / size) * f, v = (y / size) * f;
    const a = u % f, b = v % f, s = (p, q) => noise(((p % f) + f) % f, ((q % f) + f) % f, z);
    const wx = Math.max(0, a - f + 1), wy = Math.max(0, b - f + 1);
    return (s(a, b) * (1 - wx) + s(a - f, b) * wx) * (1 - wy) + (s(a, b - f) * (1 - wx) + s(a - f, b - f) * wx) * wy;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    for (let k = 0; k < 3; k++) {
      let v = 0, a = 0.5, f = [5, 9, 24][k];
      for (let o = 0; o < 4; o++) v += a * loop(x, y, f, k * 7 + o), a *= 0.5, f *= 2;
      d[i + k] = Math.max(0, Math.min(255, 128 + v * 190));
    }
    d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping, t.minFilter = THREE.LinearMipmapLinearFilter, t.magFilter = THREE.LinearFilter, t.generateMipmaps = true, t.needsUpdate = true;
  return t;
}

/** The box of light from the worker, as two solid textures. */
export function lightBox(l) {
  const [x, y, z] = l.size;
  // The worker's rows run x, then y, then z, which is just how a solid texture is laid out.
  const a = new THREE.Data3DTexture(l.light, x, y, z), b = new THREE.Data3DTexture(l.dir, x, y, z);
  a.type = THREE.HalfFloatType;
  for (const t of [a, b]) t.format = THREE.RGBAFormat, t.minFilter = t.magFilter = THREE.LinearFilter, t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping, t.unpackAlignment = 1, t.needsUpdate = true;
  return [a, b];
}

/** A made-up room for wet things to mirror: dark iron with lamps and long lit slots. */
export function mirrorRoom(renderer) {
  const size = 128, rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(5, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, glslVersion: THREE.GLSL3,
    vertexShader: "out vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `in vec3 d; out vec4 o;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
      void main(){ vec3 n = normalize(d); float a = atan(n.z, n.x) / 6.2832 + .5, y = n.y;
        float v = .16 + .3 * smoothstep(-.2, 1., y);
        vec2 g = vec2(a * 14., (y + 1.) * 5.); vec2 f = fract(g) - .5; float r = h(floor(g));
        v *= .35 + .9 * r;                                       // panels
        v += step(.8, r) * smoothstep(.34, .1, abs(f.x)) * smoothstep(.45, .3, abs(f.y)) * step(-.05, y) * 5.; // lit slots
        float b = a * 7.; float q = h(vec2(floor(b), 3.)); vec2 l = vec2((fract(b) - .5) * .9, y - .28 - q * .3);
        v += exp(-dot(l, l) * 260.) * 26. * step(.3, q);           // lamps
        v += smoothstep(.93, .99, y) * 7.;
        o = vec4(vec3(v), 1.); }`,
  })));
  const cam = new THREE.CubeCamera(0.1, 10, rt);
  cam.update(renderer, s);
  return rt.texture;
}
