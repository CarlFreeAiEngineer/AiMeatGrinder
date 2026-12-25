// Loads the painted materials and draws the small pictures the display makes itself.
import * as THREE from "./lib/three.js";
import { LAYERS, noise } from "./mesh.js";

/** Stack the materials into two textures with one layer each. */
export async function materials(renderer, size, onStep) {
  const gl = renderer.getContext();
  const levels = Math.log2(size) + 1;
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
  const colour = make(gl.SRGB8_ALPHA8), slope = make(gl.RGBA8);
  renderer.resetState();
  let done = 0;
  await Promise.all(LAYERS.flatMap((name, layer) => [["c", colour], ["n", slope]].map(async ([k, tex]) => {
    const blob = await (await fetch(new URL(`./tex/${name}.${k}.webp`, import.meta.url))).blob();
    const pic = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none", ...(size !== 1024 ? { resizeWidth: size, resizeHeight: size, resizeQuality: "medium" } : {}) });
    gl.activeTexture(gl.TEXTURE0), gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false), gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false), gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4), gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, pic);
    pic.close(), renderer.resetState(), onStep?.(++done / (LAYERS.length * 2));
  })));
  for (const t of [colour, slope]) gl.activeTexture(gl.TEXTURE0), gl.bindTexture(gl.TEXTURE_2D_ARRAY, t), gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  renderer.resetState();
  return [colour, slope].map((t) => wrap(renderer, t, new THREE.DataArrayTexture(null, size, size, LAYERS.length)));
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
