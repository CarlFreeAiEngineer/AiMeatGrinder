// The shared light, and the one material that draws every solid thing.
import * as THREE from "./lib/three.js";
import { GLOWS } from "./city.js";

export const LIGHTS = 6; // moving lights at once, at most

/** Values every material shares. */
export const U = {
  uTime: { value: 0 }, uSoft: { value: 0 }, // uSoft: 1 in the gentle view, 0 in the harsh one
  uLight: { value: null }, uDir: { value: null }, uBoxAt: { value: new THREE.Vector3() }, uBoxPer: { value: new THREE.Vector3() },
  uTexC: { value: null }, uTexN: { value: null }, uNoise: { value: null }, uEnv: { value: null }, uBlood: { value: null }, uHole: { value: null },
  uMapPer: { value: new THREE.Vector2(1 / 96, 1 / 96) },
  uLP: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4(0, -99, 0, 1)) },
  uLC: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3()) },
  uPal: { value: GLOWS.map((g) => new THREE.Vector3(...g)) },
  uCut: { value: 1000 }, uShadowTex: { value: null }, uShadowMat: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 },
  uGain: { value: 1 }, uLook: { value: new THREE.Vector3() }, uPitTurn: { value: 0 }, uNear: { value: 1.5 }, uSee: { value: new THREE.Vector4() },
};

export const LIGHT_GLSL = /* glsl */ `
precision highp sampler3D;
precision highp sampler2DArray;
precision highp sampler2DShadow;
uniform sampler3D uLight, uDir;
uniform vec3 uBoxAt, uBoxPer;
uniform samplerCube uEnv;
uniform vec4 uLP[NL];
uniform vec3 uLC[NL];
uniform float uTime, uSoft;
#ifdef SHADOW
uniform sampler2DShadow uShadowTex; uniform mat4 uShadowMat; uniform float uShadowOn;
float shadowAt(vec3 P, vec3 N) {
  vec4 s = uShadowMat * vec4(P + N * .04, 1.);
  s.xyz = s.xyz * .5 + .5;
  if (s.x < .01 || s.y < .01 || s.x > .99 || s.y > .99 || s.z > 1.) return 1.;
  float a = 0.; vec2 px = vec2(1. / 1024.);
  s.z -= .0012;
  a += texture(uShadowTex, vec3(s.xy + px * vec2(-.7, -1.3), s.z)); a += texture(uShadowTex, vec3(s.xy + px * vec2(1.3, -.7), s.z));
  a += texture(uShadowTex, vec3(s.xy + px * vec2(.7, 1.3), s.z)); a += texture(uShadowTex, vec3(s.xy + px * vec2(-1.3, .7), s.z));
  vec2 e = abs(s.xy * 2. - 1.); float edge = smoothstep(.75, .98, max(e.x, e.y));
  return mix(1., mix(a * .25, 1., edge), uShadowOn);
}
#endif
/** Sweet-shop colours, for the gentle view. */
vec3 candy(float h) { return .5 + .42 * cos(6.2832 * (h + vec3(0., .36, .66))) * vec3(.9, .75, .85) + vec3(.1, .04, .1); }
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
/** Confetti where the harsh view has blood: colour, and how much of it covers this spot. */
vec4 confetti(vec2 p, float much) {
  vec4 o = vec4(0.);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (9. + float(k) * 4.) + float(k) * 3.7, g = floor(q), f = fract(q) - .5; float r = h21(g), r2 = h21(g + 7.1), a = r * 6.283;
    f -= (vec2(r, r2) - .5) * .4; f = mat2(cos(a), sin(a), -sin(a), cos(a)) * f;
    float d = r2 < .5 ? length(f) - .24 : max(abs(f.x) - .34, abs(f.y) - .11), w = fwidth(q.x) + fwidth(q.y);
    float on = smoothstep(w * .5 + .01, -w * .5 - .01, d) * step(fract(r * 17.3 + r2 * 5.), much);
    o = mix(o, vec4(candy(fract(r2 * 9.)), 1.), on);
  }
  return o;
}
vec3 boxed(vec3 p) { return (p - uBoxAt) * uBoxPer; }
float ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.) + 1.; return a2 / (3.1416 * d * d); }
/** All the light that leaves a point toward the eye. */
vec3 lit(vec3 P, vec3 G, vec3 N, vec3 V, vec3 base, float rough, float metal, float ao, float wrap, vec3 through) {
  vec3 at = boxed(P + G * .55);
  vec3 F = texture(uLight, at).rgb;
  vec3 D = texture(uDir, at).xyz * 2. - 1.;
  if (uSoft > .5) F = vec3(1., .96, .98) * (.55 + .3 * min(1.6, dot(F, vec3(.3, .55, .15)))) + F * .12; // a nursery is lit from everywhere
  float w = clamp(length(D), 0., 1.); vec3 L = D / max(w, .001);
  vec3 f0 = mix(vec3(.045), base, metal), dif = base * (1. - metal);
  float nv = max(dot(N, V), .02);
  float sh = 1.;
  #ifdef SHADOW
  sh = shadowAt(P, G);
  #endif
  float nl = dot(N, L);
  float key = max((nl + wrap) / (1. + wrap), 0.);
  float fill = .42 + .2 * N.y * sign(L.y) + .16 * nl;
  vec3 amb = F * mix(1., .55, w) * fill * ao;
  vec3 dirl = F * w * 1.5 * mix(ao, 1., .5) * mix(.3, 1., sh);
  vec3 c = dif * (amb + dirl * key) + through * F * (max(-nl, 0.) * .5 + .12) * ao;
  // The lamp's own gleam, widened because lamps have size
  vec3 H = normalize(L + V);
  float a = max(rough * rough, .03), al = min(1., a + .12 * (1. - rough));
  float fr = pow(1. - max(dot(V, H), 0.), 5.);
  vec3 spec = f0 + (1. - f0) * fr * (1. - rough);
  c += dirl * spec * ggx(max(dot(N, H), 0.), al) * max(nl, 0.) * .5 / (.25 + .75 * nv) * min(1., ao * 1.4);
  // What the surface mirrors: a blurred picture of the place, as bright as the light is there
  vec3 R = reflect(-V, N);
  vec3 env = textureLod(uEnv, R, sqrt(rough) * 6.).rgb;
  vec3 far = texture(uLight, boxed(P + G * .5 + R * 3.)).rgb;
  float fe = pow(1. - nv, 5.);
  vec3 ks = f0 + (max(vec3(1. - rough), f0) - f0) * fe;
  c += env * (far * .8 + F * .2) * ks * ao * ao * 1.25;
  c *= mix(mix(.42, .72, uSoft), 1., sh);
  for (int k = 0; k < NL; k++) {
    vec3 d = uLP[k].xyz - P; float d2 = dot(d, d), r = uLP[k].w;
    float e = max(0., 1. - d2 / (r * r)); if (e <= 0.) continue;
    vec3 l = d * inversesqrt(d2 + 1e-4); e = e * e / (1. + d2 * .7);
    float q = dot(N, l); vec3 h = normalize(l + V);
    c += uLC[k] * e * (dif * max((q + wrap) / (1. + wrap), 0.) + through * max(-q, 0.) * .4 + spec * ggx(max(dot(N, h), 0.), al) * max(q, 0.) * .5 / (.25 + .75 * nv)) * mix(ao, 1., .4);
  }
  return c;
}
`;

const VERT = /* glsl */ `
in vec4 aMat;
out vec3 vP; out vec3 vN; out vec2 vUv; out float vAo; out float vGlow; flat out int vLayer; flat out int vPal; out vec3 vTint; flat out float vProp;
uniform float uCut;
#ifdef TINT
in vec4 aTint;
#endif
void main() {
  mat4 m = modelMatrix; vProp = 0.;
  #ifdef USE_INSTANCING
  vProp = 1.;
  m = m * instanceMatrix;
  #endif
  vec4 p = m * vec4(position, 1.);
  vP = p.xyz; vN = mat3(m) * normal; vUv = uv; vAo = aMat.y; vGlow = aMat.z;
  vLayer = int(aMat.x * 255. + .5); vPal = int(aMat.w * 255. + .5);
  #ifdef TINT
  vTint = aTint.rgb;
  #else
  vTint = vec3(1.);
  #endif
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const FRAG = /* glsl */ `
${LIGHT_GLSL}
in vec3 vP; in vec3 vN; in vec2 vUv; in float vAo; in float vGlow; flat in int vLayer; flat in int vPal; in vec3 vTint; flat in float vProp;
uniform vec4 uSee; // the head of the one we watch, and how wide a lane to it stays clear
uniform sampler2DArray uTexC, uTexN;
uniform sampler2D uNoise, uBlood, uHole;
uniform vec2 uMapPer;
uniform vec3 uPal[8];
uniform float uCut, uWet, uGain, uNear;
out vec4 o;
// By layer: base roughness, how metal, how much smoother where it is bright, wetness
// The gentle view's cloth, by layer
const vec3 CLOTH[15] = vec3[15](
  vec3(.62, .78, .95), vec3(.98, .72, .78), vec3(.99, .70, .76), vec3(1., .84, .86), vec3(1., .95, .84),
  vec3(.74, .90, .80), vec3(.99, .82, .66), vec3(.95, .93, .99), vec3(.80, .74, .96), vec3(.78, .84, .98),
  vec3(.88, .82, .96), vec3(.99, .97, .95), vec3(1., .78, .82), vec3(1., .98, .95), vec3(.70, .90, .88));
// Plain felt for flowers: aMat.w from 8 up
const vec3 FELT[10] = vec3[10](vec3(.36, .72, .38), vec3(.95, .30, .34), vec3(1., .82, .25), vec3(1., .98, .95), vec3(1., .58, .74), vec3(.68, .50, .94), vec3(1., .60, .28), vec3(.42, .72, 1.), vec3(.48, .30, .22), vec3(.66, .86, .36));
const vec4 S[15] = vec4[15](
  vec4(.46, .75, .22, .8), vec4(.72, .25, .15, .6), vec4(.34, 0., .1, .5), vec4(.42, 0., .1, .5), vec4(.6, 0., .2, .5),
  vec4(.5, .7, .25, 1.), vec4(.75, 0., .1, .5), vec4(.34, 0., .1, .8), vec4(.55, .45, .2, .8), vec4(.45, .7, .2, .7),
  vec4(.62, 0., .1, 1.), vec4(.3, 0., .1, .5), vec4(.32, 0., .1, .4), vec4(.6, 0., .1, .4), vec4(.35, .1, .1, .4));
void main() {
  vec3 V = normalize(cameraPosition - vP);
  vec3 G = normalize(vN);
  if (!gl_FrontFacing) G = -G;
  #ifdef CUTTOP
  if (vP.y > uCut) discard;
  if (G.y > .7) { float hy = texture(uHole, vP.xz * uMapPer).r; if (abs(vP.y - hy) < .1) discard; } // a trapdoor stands open here
  #endif
  // Whatever hangs right in front of the camera thins out
  if (abs(G.y) < .8) { float dn = distance(cameraPosition, vP); if (dn < uNear && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > dn / uNear * 1.8 - .8) discard; }
  if (vProp > 0. && uSee.w > 0.) {
    vec3 d = uSee.xyz - cameraPosition; float t = dot(vP - cameraPosition, d) / dot(d, d);
    if (t < .85) { float off = distance(vP, cameraPosition + d * max(t, 0.)) / uSee.w; if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) < .85 * smoothstep(1., .6, off)) discard; }
  }
  const float R[15] = float[15](.25, .25, .25, .25, .4, .5, .42, .25, .25, .25, .25, .5, .5, .5, .5);
  vec2 uv = vUv * R[vLayer];
  #ifdef FINE
  // Lean the texture with the eye, so rivets and bricks stand out
  #endif
  vec3 q1 = dFdx(vP), q2 = dFdy(vP); vec2 s1 = dFdx(vUv), s2 = dFdy(vUv);
  vec3 T = q1 * s2.y - q2 * s1.y, B = q2 * s1.x - q1 * s2.x;
  float inv = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-12); float sg = sign(s1.x * s2.y - s1.y * s2.x);
  T *= inv * sg; B *= inv * sg;
  #ifdef FINE
  { vec3 vt = vec3(dot(V, T), dot(V, B), max(dot(V, G), .25)); vec2 st = vt.xy / vt.z * .012; float hh = 1.;
    for (int k = 0; k < 4; k++) { float d = 1. - textureLod(uTexN, vec3(uv - st * (1. - hh), float(vLayer)), 1.).b; hh = 1. - d; }
    uv -= st * (1. - hh); }
  #endif
  vec3 c = texture(uTexC, vec3(uv, float(vLayer))).rgb;
  vec3 n = texture(uTexN, vec3(uv, float(vLayer))).rgb;
  if (uSoft > .5) {
    vec3 base = CLOTH[vLayer] * mix(vec3(1.), vTint, .3); vec2 lean = vec2(0.); float dark = 1.;
    float weave = texture(uNoise, vUv * 5.3).b - .5;
    if (vPal > 7) base = FELT[min(vPal - 8, 9)] * (.9 + .2 * h21(floor(vUv * 37.)) * .5);
    else if (vLayer == 13) base = mix(base, vec3(.50, .70, .98), smoothstep(-.12, .12, sin(vUv.y * 70.) - .35) * .75); // pillow ticking
    else if (vProp < .5 && G.y > .7) { // a patchwork blanket underfoot
      vec2 q = vP.xz, g = floor(q), f = fract(q) * 2. - 1.; float r = h21(g + .5);
      base = mix(candy(fract(r * 3.7)), vec3(1., .96, .93), .52 + .2 * step(.5, fract(r * 11.)));
      if (fract(r * 23.) < .22) base = mix(base, vec3(1.), .6 * smoothstep(.16, .13, length(fract(q * 5.) - .5)));
      else if (fract(r * 23.) < .4) base *= 1. - .1 * step(.5, fract(q.x * 5.)) - .1 * step(.5, fract(q.y * 5.));
      vec2 e = abs(f); float seam = max(e.x, e.y); lean = f * e * e * e * .55; dark = 1. - .4 * smoothstep(.93, 1., seam);
      float along = e.x > e.y ? q.y : q.x; base = mix(base, vec3(1.), .8 * smoothstep(.02, .008, abs(seam - .88)) * step(.4, fract(along * 11.)));
    } else { // quilting: diamonds with a button where the seams cross
      vec2 q = vec2(vUv.x + vUv.y, vUv.x - vUv.y) * (vProp > .5 ? 2. : 1.05), f = fract(q) * 2. - 1., e = abs(f);
      lean = vec2(f.x * e.x + f.y * e.y, f.x * e.x - f.y * e.y) * .75; float seam = max(e.x, e.y);
      dark = 1. - .38 * smoothstep(.86, 1., seam); float b = length((1. - e)); // 0 at the crossing
      base *= .95 + .1 * h21(floor(q)); if (b < .2) base = mix(base, vec3(1., .97, .9), .8), dark = mix(.65, 1., smoothstep(.2, .1, b));
    }
    vec3 soft = normalize(G + (lean.x * T + lean.y * B) * .8 + weave * .12 * (T - B));
    base *= .95 + .16 * weave;
    vec4 bl = texture(uBlood, vP.xz * uMapPer);
    if (G.y > .35 && bl.r > .02) { vec4 k = confetti(vP.xz, smoothstep(.02, .8, bl.r) * .8); base = mix(base, k.rgb, k.a); }
    vec3 col = lit(vP, G, soft, V, pow(base, vec3(1.7)), .95, 0., mix(1., vAo, .55) * dark, .5, vec3(0.));
    if (vGlow > .004) col += (vPal > 7 ? base : mix(uPal[vPal], vec3(1., .86, .62), .7)) * vGlow * .5;
    o = vec4(col * uGain, 1.); return;
  }
  float hgt = n.b; n.xy = (n.xy * 2. - 1.) * .62;
  // Small bumps that fall between pixels turn into a duller shine, not into sparks
  float busy = clamp(dot(fwidth(n.xy), vec2(1.)) * .55, 0., .45);
  vec4 s = S[vLayer];
  float big = texture(uNoise, vP.xz * .021 + vP.y * .013).r, mid = texture(uNoise, vec2(vP.x + vP.z, vP.y) * .06 + .3).g;
  c *= vTint;
  // Rust and flakes are not metal
  float sat = (max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b))) / (max(c.r, max(c.g, c.b)) + .01);
  float metal = s.y * (1. - smoothstep(.25, .6, sat));
  float lum = dot(c, vec3(.3, .6, .1));
  float rough = clamp(s.x - s.z * lum * 2. + (.5 - hgt) * .25 + busy, .12, 1.);
  float ao = vAo * vAo * mix(.55, 1., hgt);
  c *= .7 + .6 * mid;
  // Water, oil and slime: run down walls, stand in the hollows of floors
  float flatUp = smoothstep(.8, .97, G.y);
  float runs = smoothstep(.45, .8, texture(uNoise, vec2((vP.x + vP.z) * .35, vP.y * .02)).b) * (1. - flatUp);
  float pool = smoothstep(.47, .62, big + (.5 - hgt) * .22) * flatUp;
  float wet = s.w * uWet * max(pool, max(runs * .8, .25 * mid));
  c *= 1. - .45 * wet; rough = mix(rough, .07 + .2 * (1. - pool) + busy * .6, wet * .85); n.xy *= 1. - .88 * pool * s.w * uWet;
  float shine = metal * (1. - pool);
  // Blood on the floor
  vec4 bl = texture(uBlood, vP.xz * uMapPer);
  float bm = 0.;
  if (G.y > .35) {
    float edge = texture(uNoise, vP.xz * .55).g * .5 + texture(uNoise, vP.xz * 1.7).b * .3 + hgt * .55;
    bm = smoothstep(edge * .62, edge * .62 + .13, bl.r * 1.5) * step(.012, bl.r);
    float fresh = clamp(bl.g / max(bl.r, .02), 0., 1.), deep = smoothstep(.15, .8, bl.r);
    vec3 bc = mix(vec3(.06, .009, .006), vec3(mix(.17, .075, deep), .003, .004), fresh);
    c = mix(c, bc, bm * mix(.82, .97, deep)); rough = mix(rough, mix(.5, .13, fresh * .8 + .2 * deep), bm); shine *= 1. - bm; n.xy *= 1. - .75 * bm * deep;
  }
  vec3 N = normalize(n.x * T + n.y * B + sqrt(max(.05, 1. - dot(n.xy, n.xy))) * G);
  vec3 col = lit(vP, G, N, V, c, rough, shine, ao, 0., vec3(0.));
  if (vGlow > .004) {
    vec3 g = uPal[vPal];
    float lv = vGlow;
    if (vLayer == 6) lv *= .35 + 1.3 * smoothstep(.35, .8, hgt + .3 * sin(uTime * 1.7 + vP.x * 2. + vP.z * 3.) * .5); // coals breathe
    if (vLayer == 3) lv *= .75 + .25 * sin(uTime * 1.3 + vP.x + vP.z);
    col += (g * lv + g * g * lv * lv * 1.4) * 2.6 * mix(c * 2.5, vec3(1.), .65);
  }
  o = vec4(col * uGain, 1.);
}`;

const defs = { NL: LIGHTS };
export const quality = { shadow: false, fine: false };

/** The material for walls, floors, machines, weapons and loose meat. */
export function surface({ tint = false, wet = 1, cutTop = false, both = false } = {}) {
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG,
    uniforms: { ...U, uWet: { value: wet } }, defines: { ...defs, ...(tint ? { TINT: 1 } : {}), ...(cutTop ? { CUTTOP: 1 } : {}) },
    side: both ? THREE.DoubleSide : THREE.FrontSide,
  });
  solid.push(m);
  return m;
}
/** Every material that takes shadows, so quality can switch them. */
export const solid = [];
export function setMaterialQuality({ shadow, fine, lights }) {
  for (const m of solid) {
    const d = m.defines, want = { SHADOW: shadow, FINE: fine };
    let changed = false;
    for (const k in want) if (!!d[k] !== want[k]) changed = true, want[k] ? (d[k] = 1) : delete d[k];
    if (d.NL !== lights) d.NL = lights, changed = true;
    if (changed) m.needsUpdate = true;
  }
}

/** A mesh's arrays from the worker, as a geometry. */
export function geometry(a) {
  const g = new THREE.BufferGeometry();
  const ib = new THREE.InterleavedBuffer(a.f, 8);
  g.setAttribute("position", new THREE.InterleavedBufferAttribute(ib, 3, 0));
  g.setAttribute("normal", new THREE.InterleavedBufferAttribute(ib, 3, 3));
  g.setAttribute("uv", new THREE.InterleavedBufferAttribute(ib, 2, 6));
  g.setAttribute("aMat", new THREE.BufferAttribute(a.b, 4, true));
  g.setIndex(new THREE.BufferAttribute(a.i, 1));
  g.computeBoundingSphere(), g.computeBoundingBox();
  return g;
}
