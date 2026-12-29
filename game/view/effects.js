// Blood, sparks, fire, smoke, light flashes, flying meat, and everything that sticks to the floor and walls.
import * as THREE from "./lib/three.js";
import { LIGHT_GLSL, LIGHTS, solid, surface, U } from "./glsl.js";

const V = THREE.Vector3, rnd = Math.random, r2 = (a) => (rnd() - 0.5) * 2 * a;
export const K = { drop: 0, mist: 1, spark: 2, smoke: 3, fire: 4, flash: 5, ember: 6, ring: 7, beam: 8, bolt: 9, chunk: 10, fly: 11, zed: 12 };

const PVS = /* glsl */ `
precision highp sampler3D;
in vec4 aPos, aVel, aLook, aCol; in vec2 aMore;
uniform float uTime, uGain, uSoft; uniform sampler3D uLight; uniform vec3 uBoxAt, uBoxPer; uniform vec2 uView;
out vec2 v; out vec4 vC; flat out int vK; out float vT, vS;
void main() {
  float age = uTime - aPos.w, t = age / aVel.w; int k = int(aLook.z + .5);
  if (age < 0. || t >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float g = aMore.x, drag = aMore.y; vec3 p, vel;
  if (k == 8) { p = aPos.xyz; vel = aVel.xyz; }
  else { float e = drag > .001 ? (1. - exp(-drag * age)) / drag : age; p = aPos.xyz + aVel.xyz * e; p.y -= .5 * g * age * age; vel = aVel.xyz * exp(-drag * age); vel.y -= g * age; }
  float s = (uSoft > .5 && (k == 0 || k == 10) ? 1.5 : 1.) * mix(aLook.x, aLook.y, k == 4 || k == 3 || k == 1 ? sqrt(t) : t);
  float ph = aLook.w * 6.283;
  if (k == 11) p += vec3(sin(age * 2.3 + ph), .5 * sin(age * 4.1 + ph * 3.), cos(age * 1.9 + ph * 2.)) * .45 * min(age, 1.); // a butterfly never goes straight
  if (k == 12) p.x += sin(age * 2. + ph) * .12;
  vec4 c = viewMatrix * vec4(p, 1.); vec2 q = position.xy; v = q; vT = t; vS = aLook.w; vK = k;
  if (k == 0 || k == 2 || k == 9 || k == 10 || k == 8) {
    vec3 d = k == 8 ? aVel.xyz : vel * (k == 0 ? .013 : k == 9 ? .03 : .022); vec4 b = viewMatrix * vec4(p + d, 1.);
    if (k != 8) b = viewMatrix * vec4(p - d, 1.);
    vec2 a2 = c.xy / max(-c.z, .05), b2 = b.xy / max(-b.z, .05), dir = b2 - a2; float l = length(dir); dir = l > 1e-5 ? dir / l : vec2(1., 0.);
    vec4 o = mix(c, b, q.y * .5 + .5); vec2 n = vec2(-dir.y, dir.x);
    float w = max(s, -o.z * .0011); o.xy += n * q.x * w + dir * q.y * w * (k == 8 ? 0. : 1.); c = o;
  } else if (k == 11) { float a = .7 * sin(age * 1.7 + ph), b = .22 + .78 * abs(cos(age * 13. + ph)); s *= smoothstep(0., .12, t) * smoothstep(1., .85, t); c.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * (q * vec2(b, 1.)) * s; }
  else if (k == 12) { float a = .25 * sin(age * 2. + ph); c.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * q * s; }
  else { float a = aLook.w * 6.283 + (k == 3 ? t * (aLook.w - .5) * 2. : 0.); if (k == 4) a *= .15; mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a)); c.xy += m * q * s; }
  gl_Position = projectionMatrix * c;
  vC = aCol;
  if (k == 0 || k == 1 || k == 3 || k == 10) vC.rgb *= textureLod(uLight, (p - uBoxAt) * uBoxPer, 0.).rgb * (k == 3 ? .55 : .62) + .01;
  if (k == 3) vC.a *= smoothstep(.3, 1.6, -c.z);
  vC.rgb *= uGain;
}`;
const PFS = /* glsl */ `
in vec2 v; in vec4 vC; flat in int vK; in float vT, vS; out vec4 o; uniform sampler2D uNoise; uniform float uTime, uSoft;
void main() {
  float r = length(v), a = 0., add = 0.; vec3 c = vC.rgb;
  if (vK == 11) { // a butterfly: two wings a side, a pale spot in each, and a dark body
    vec2 w = vec2(abs(v.x), v.y), u = (w - vec2(.5, .34)) * mat2(.86, .5, -.5, .86) / vec2(.54, .36), l = (w - vec2(.36, -.42)) / vec2(.32, .36); float A = length(u), B = length(l), e = min(A, B);
    float body = length(v / vec2(.075, .52)), feel = abs(w.x - (v.y - .45) * .42) + step(.95, v.y) + step(v.y, .45); if (e > 1. && body > 1. && feel > .035) discard;
    c = mix(c, c * .42, smoothstep(.74, .86, e)); c = mix(c, vec3(1.1), smoothstep(.34, .26, length(u - vec2(.35, .1))) + smoothstep(.4, .3, B)); if (body < 1. || e > 1.) c = vec3(.1, .05, .09); o = vec4(c, 1.); return; }
  if (vK == 12) { // the letter Z
    vec2 w = abs(v); float d = min(abs(w.y - .72) + step(.78, w.x), abs(v.x * .92 - v.y * .92) * .72 + step(.72, w.y)); a = smoothstep(.22, .15, d) * smoothstep(0., .15, vT) * smoothstep(1., .6, vT); float in_ = smoothstep(.13, .08, d); if (a < .01) discard; o = vec4(mix(vec3(.3, .14, .42), c, in_) * a, a); return; }
  if (uSoft > .5) { // nothing wet: paper confetti, powder and puffs
    vec3 k = (.5 + .42 * cos(6.2832 * (vS + vec3(0., .36, .66)))) * vec3(1., .9, 1.) + vec3(.12, .06, .12);
    if (vK == 0 || vK == 10) { if (r > 1.) discard; o = vec4(k, 1.) * min(1., vC.a * 1.4); return; }
    if (vK == 1) c = mix(k, vec3(1.), .5); else if (vK == 3) c = mix(vec3(1., .93, .97), k, .15) * .8; else if (vK == 2 || vK == 6) c = k * 2.2;
  }
  if (vK == 0 || vK == 10) { a = smoothstep(1., .55, length(v * vec2(1., .8))); c *= .7 + 1.2 * smoothstep(.4, .0, length(v - vec2(.25, .3))); }
  else if (vK == 1) { float n = texture(uNoise, v * .23 + vS).g * .6 + texture(uNoise, v * .5 + vS * 3.).b * .5; a = smoothstep(.2, .75, n * (1.25 - r)) * smoothstep(1., .55, r) * (1. - vT); }
  else if (vK == 2 || vK == 9) { a = smoothstep(1., 0., abs(v.x)) * smoothstep(1., .6, abs(v.y)); a *= vK == 2 ? 1. - vT * vT : 1.; add = 1.; }
  else if (vK == 3) { float n = texture(uNoise, v * .16 + vS * 5. + vT * .06).r * .7 + texture(uNoise, v * .37 + vS * 9. - vT * .1).g * .45; a = smoothstep(.25, .95, n * (1.35 - r * 1.25)) * smoothstep(1., .7, r) * smoothstep(0., .18, vT) * (1. - vT) ; if (r > 1.) a = 0.; }
  else if (vK == 4) { float n = texture(uNoise, v * vec2(.22, .16) + vec2(vS * 7., -uTime * .5 + vS)).g; float f = smoothstep(.15, .8, n * 1.35 * (1.15 - r)) * (1. - vT); a = f; c *= mix(vec3(.5, .08, .02), vec3(1.5, 1.1, .55), f * f); add = .92; if (r > 1.) a = 0.; }
  else if (vK == 5) { float an = atan(v.y, v.x); float st = pow(abs(cos(an * 2.5 + vS * 6.)), 6.) * .5 + .5; a = pow(max(0., 1. - r / st), 2.) * (1. - vT) + pow(max(0., 1. - r), 5.) * 2. * (1. - vT); add = 1.; }
  else if (vK == 6) { a = smoothstep(1., 0., r) * (1. - vT) * (.6 + .4 * sin(uTime * 14. + vS * 40.)); add = 1.; }
  else if (vK == 7) { a = smoothstep(.12, .0, abs(r - .85)) * (1. - vT) * (1. - vT); add = 1.; }
  else if (vK == 8) { float e = abs(v.x); a = (pow(1. - e, 6.) * 2. + pow(1. - e, 2.) * .35) * (1. - vT) * (1. - vT); c = mix(c, vec3(max(c.r, max(c.g, c.b))), pow(1. - e, 8.) * .7); add = 1.; }
  a *= vC.a; if (a < .003) discard;
  o = vec4(c * a, a * (1. - add));
}`;

export class Effects {
  constructor(scene, place, renderer, map) {
    this.scene = scene, this.place = place, this.renderer = renderer;
    this.much = 1;
    // ---- particles, moved entirely by the graphics chip ----
    const N = (this.N = 5000), g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)), g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(N * 18), 18), this.buf.setUsage(THREE.DynamicDrawUsage);
    ["aPos", "aVel", "aLook", "aCol"].forEach((n, k) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, k * 4))), g.setAttribute("aMore", new THREE.InterleavedBufferAttribute(this.buf, 2, 16));
    for (let i = 0; i < N; i++) this.buf.array[i * 18 + 3] = -999, this.buf.array[i * 18 + 7] = 1;
    g.instanceCount = N;
    const pm = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: PVS, fragmentShader: PFS, uniforms: { ...U, uView: { value: new THREE.Vector2(1, 1) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.dots = new THREE.Mesh(g, pm), this.dots.frustumCulled = false, (this.dots.renderOrder = 10), scene.add(this.dots);
    this.at = 0, this.from = -1, this.count = 0;
    // ---- the floor's memory of blood ----
    this.mapW = map.w * 2, this.mapH = map.h * 2;
    this.blood = new THREE.WebGLRenderTarget(2048, 2048, { depthBuffer: false, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    renderer.setRenderTarget(this.blood), renderer.setClearColor(0, 0), renderer.clear(), renderer.setRenderTarget(null);
    U.uBlood.value = this.blood.texture;
    const sg = new THREE.InstancedBufferGeometry(), S = 256;
    sg.setAttribute("position", g.attributes.position), sg.setIndex([0, 1, 2, 0, 2, 3]);
    this.sbuf = new THREE.InstancedInterleavedBuffer(new Float32Array(S * 8), 8), this.sbuf.setUsage(THREE.DynamicDrawUsage);
    sg.setAttribute("aA", new THREE.InterleavedBufferAttribute(this.sbuf, 4, 0)), sg.setAttribute("aB", new THREE.InterleavedBufferAttribute(this.sbuf, 4, 4));
    this.splats = [], this.later = [];
    this.splatMesh = new THREE.Mesh(sg, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { uNoise: U.uNoise, uPer: { value: new THREE.Vector2(1 / this.mapW, 1 / this.mapH) } },
      vertexShader: `in vec4 aA, aB; uniform vec2 uPer; out vec2 v; out vec3 w; void main(){ float c = cos(aA.w), s = sin(aA.w); vec2 q = position.xy * vec2(aA.z * aB.x, aA.z); q = vec2(q.x * c - q.y * s, q.x * s + q.y * c) + aA.xy; v = position.xy; w = vec3(aB.y, aB.z, aB.w); gl_Position = vec4(q * uPer * 2. - 1., 0., 1.); }`,
      fragmentShader: `in vec2 v; in vec3 w; out vec4 o; uniform sampler2D uNoise;
        void main(){ float r = length(v), n = texture(uNoise, v * .17 + w.z).g * .55 + texture(uNoise, v * .45 + w.z * 3.).b * .45, a;
          if (w.y < .5) a = smoothstep(1., .25, r + (n - .5) * 1.1);                                             // a pool
          else if (w.y < 1.5) { float an = atan(v.y, v.x); float ray = texture(uNoise, vec2(an * .6 + w.z, w.z * 5.)).b; a = smoothstep(.55, .2, r + (ray - .55) * 1.2) + smoothstep(.62, .75, texture(uNoise, v * 1.1 + w.z * 7.).b) * smoothstep(1., .4, r) * 1.2; } // a splash
          else a = smoothstep(1., .5, abs(v.y) + (n - .5)) * smoothstep(1., .4, abs(v.x)) * (.4 + n);              // a smear
          a = clamp(a, 0., 1.) * w.x; if (a < .003) discard; o = vec4(a, a, 0., 0.); }` }));
    this.splatMesh.frustumCulled = false;
    this.dryMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.ReverseSubtractEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { k: { value: new THREE.Vector2() } }, vertexShader: "void main(){ gl_Position = vec4(position.xy, 0., 1.); }", fragmentShader: "uniform vec2 k; out vec4 o; void main(){ o = vec4(k, 0., 0.); }" });
    this.dry = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.dryMat), this.dry.frustumCulled = false;
    this.flatScene = new THREE.Scene(), (this.flatCam = new THREE.Camera()), (this.dryAt = 0), (this.dryN = 0);
    // ---- what sticks to walls ----
    this.WN = 320, this.wi = 0;
    const wg = new THREE.InstancedBufferGeometry();
    wg.setAttribute("position", g.attributes.position), wg.setIndex([0, 1, 2, 0, 2, 3]);
    this.wbuf = new THREE.InstancedInterleavedBuffer(Float32Array.from({ length: this.WN * 8 }, (_, k) => (k % 8 === 3 ? 0 : -99)), 8); // unused ones have no size, or each would be drawn as an unseen sheet 99 m wide
    wg.setAttribute("aA", new THREE.InterleavedBufferAttribute(this.wbuf, 4, 0)), wg.setAttribute("aB", new THREE.InterleavedBufferAttribute(this.wbuf, 4, 4));
    this.wallMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, side: THREE.DoubleSide, uniforms: { ...U }, defines: { NL: LIGHTS },
      vertexShader: `in vec4 aA, aB; uniform float uTime, uCut; out vec2 v; out vec3 vP, vN; out float vS, vAge; void main(){ vec3 n = vec3(aB.x, 0., aB.y), t = vec3(-aB.y, 0., aB.x); vec3 p = aA.xyz + t * position.x * aA.w + vec3(0., 1., 0.) * position.y * aA.w * 1.35; p.y = min(p.y, uCut); v = position.xy; vP = p; vN = n; vS = aB.z; vAge = uTime - aB.w; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
      fragmentShader: `${LIGHT_GLSL} in vec2 v; in vec3 vP, vN; in float vS, vAge; out vec4 o; uniform sampler2D uNoise; uniform float uGain;
        void main(){ if (vAge < 0. || vAge > 240.) discard; float r = length(v * vec2(1., 1.2) - vec2(0., .25)); float n = texture(uNoise, v * .3 + vS).g * .6 + texture(uNoise, v * .75 + vS * 3.).b * .5;
          float m = smoothstep(.62, .2, r + (n - .5) * 1.1) + smoothstep(.68, .8, texture(uNoise, v * .9 + vS * 5.).b) * smoothstep(1., .5, length(v));
          float d = texture(uNoise, vec2(v.x * .9 + vS, vS)).b, run = min(1., vAge * .35); float len = .25 - smoothstep(.5, .85, d) * 1.2 * run; m += step(.52, d) * smoothstep(.0, .06, .3 - v.y) * smoothstep(len - .04, len + .04, v.y) * smoothstep(.5, .75, d) * step(abs(v.x), .6);
          m *= .55 + .9 * texture(uNoise, v * .5 + vS * 2.).r; float a = smoothstep(.34, .56, m) * smoothstep(240., 200., vAge); if (a < .02) discard;
          if (uSoft > .5) { vec4 k = confetti(v * vS * .05 + v * .9 + vS, smoothstep(.2, .9, m) * .7); if (k.a < .05) discard; o = vec4(lit(vP, normalize(vN), normalize(vN), normalize(cameraPosition - vP), pow(k.rgb, vec3(1.7)), .9, 0., 1., .4, vec3(0.)) * uGain, k.a * smoothstep(240., 200., vAge)); return; }
          float e = .02; vec3 V = normalize(cameraPosition - vP), N = normalize(vN + vec3(dFdx(m) , dFdy(m), 0.) * .3);
          float fresh = exp(-vAge * .03); vec3 c = lit(vP, normalize(vN), N, V, mix(vec3(.045, .009, .006), vec3(.115, .003, .004), fresh), mix(.5, .16, fresh), 0., .9, 0., vec3(0.));
          o = vec4(c * uGain, a * .94); }` });
    solid.push(this.wallMat);
    this.walls = new THREE.Mesh(wg, this.wallMat), this.walls.frustumCulled = false, (this.walls.renderOrder = 2), scene.add(this.walls);
    wg.instanceCount = this.WN;
    // ---- shadows where things touch the floor ----
    this.CN = 160;
    const cg = new THREE.InstancedBufferGeometry();
    cg.setAttribute("position", g.attributes.position), cg.setIndex([0, 1, 2, 0, 2, 3]);
    this.cbuf = new THREE.InstancedBufferAttribute(new Float32Array(this.CN * 4), 4), this.cbuf.setUsage(THREE.DynamicDrawUsage), cg.setAttribute("aA", this.cbuf);
    this.touch = new THREE.Mesh(cg, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: "in vec4 aA; out vec2 v; void main(){ v = position.xy; gl_Position = projectionMatrix * viewMatrix * vec4(aA.x + position.x * aA.w, aA.y + .03, aA.z + position.y * aA.w, 1.); }",
      fragmentShader: "in vec2 v; out vec4 o; void main(){ float r = length(v); float a = 1. - smoothstep(0., 1., r); o = vec4(0., 0., 0., a * .72); }" }));
    this.touch.frustumCulled = false, (this.touch.renderOrder = 1), scene.add(this.touch), (this.cn = 0);
    // ---- meat that flies ----
    this.meat = surface({ wet: 1 });
    this.gibs = ["gib0", "gib1", "gib2", "bonebit"].map((n) => { const m = new THREE.InstancedMesh(place.kit[n], this.meat, 70); m.frustumCulled = false, (m.count = 0), scene.add(m); return { m, list: [] }; });
    this.lens = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, -99)), (this.lensAt = 0), (this.lensDue = 0); // drops on the glass: across, up, size, when
    this.lamps = [], this.shake = 0, this.emit = place.data.emitters.map((e) => ({ ...e, next: rnd() * 3 })), this.near = new V();
    this.m4 = new THREE.Matrix4(), this.sounds = null;
  }

  /** One particle. */
  put(k, x, y, z, vx, vy, vz, life, s0, s1, c, { a = 1, g = 0, drag = 0, wait = 0 } = {}) {
    const i = this.at, A = this.buf.array, o = i * 18;
    A[o] = x, A[o + 1] = y, A[o + 2] = z, A[o + 3] = U.uTime.value + wait, A[o + 4] = vx, A[o + 5] = vy, A[o + 6] = vz, A[o + 7] = life, A[o + 8] = s0, A[o + 9] = s1, A[o + 10] = k, A[o + 11] = rnd(), A[o + 12] = c[0], A[o + 13] = c[1], A[o + 14] = c[2], A[o + 15] = a, A[o + 16] = g, A[o + 17] = drag;
    this.at = (i + 1) % this.N, this.count++;
  }
  /** Blood on the floor: kind 0 pool, 1 splash, 2 smear. */
  splat(x, z, size, much = 0.5, kind = 0, turn = rnd() * 6.3, stretch = 1, wait = 0) { (wait ? this.later : this.splats).push([x, z, size, turn, stretch, much, kind, rnd(), U.uTime.value + wait]); }
  wallSplat(x, y, z, nx, nz, size, wait = 0) {
    const o = this.wi * 8, A = this.wbuf.array;
    A.set([x, y, z, size, nx, nz, rnd() * 9, U.uTime.value + wait], o), this.wi = (this.wi + 1) % this.WN;
    this.wbuf.addUpdateRange(o, 8), this.wbuf.needsUpdate = true;
  }
  /** A light that lives for a moment. */
  lamp(p, c, r, life = 0.12, power = 1) { this.lamps.push({ x: p.x, y: p.y, z: p.z, c, r, life, t: 0, power }); }
  quake(p, power) { const d = p.distanceTo(this.near); this.shake = Math.min(1, this.shake + power * Math.max(0, 1 - d / 28)); }
  far(p) { return p.distanceToSquared(this.near) > 55 * 55; }

  /** Blood thrown from a wound: `dir` the way it flies. */
  bleed(p, dir, power = 1) {
    const floor = this.place.floorAt(p.x, p.z), h = Math.max(0.05, p.y - floor), q = Math.min(3, power), n = Math.round(this.much * (5 + 13 * q));
    if (!this.far(p)) {
      const red = [0.12, 0.004, 0.004];
      for (let k = 0; k < n; k++) {
        const s = (1.5 + rnd() * 5.5) * (0.55 + q * 0.35), vx = dir.x * s + r2(1.5), vy = dir.y * s + rnd() * 2.6, vz = dir.z * s + r2(1.5);
        const fall = (vy + Math.sqrt(vy * vy + 2 * 14 * h)) / 14;
        this.put(K.drop, p.x + r2(0.06), p.y + r2(0.06), p.z + r2(0.06), vx, vy, vz, Math.min(fall, 1.6), 0.008 + rnd() * rnd() * 0.034, 0.008, red, { g: 14 });
        if (k % 3 === 0) { const x = p.x + vx * fall, z = p.z + vz * fall; if (!this.place.blocked(x, z)) this.splat(x, z, 0.08 + rnd() * 0.22, 0.5, 1, rnd() * 6, 1, fall); }
      }
      for (let k = 0; k < Math.ceil(this.much * (1 + q)); k++) this.put(K.mist, p.x, p.y, p.z, dir.x * 1.6 + r2(0.5), dir.y * 1.4 + 0.5 + r2(0.5), dir.z * 1.6 + r2(0.5), 0.35 + rnd() * 0.3, 0.08, 0.35 + 0.28 * q, [0.15, 0.005, 0.006], { a: 0.7, drag: 2.5 });
    }
    // Onto the glass we look through, when it is right in front of us
    const d2 = p.distanceToSquared(this.near), T = U.uTime.value;
    if (!U.uSoft.value && power > 0.9 && d2 < 30 && T > this.lensDue) {
      this.lensDue = T + 0.5;
      for (let k = 0; k < (d2 < 9 || power > 2 ? 2 : 1); k++) { const a = rnd() * 6.3, r = 0.5 + rnd() * 0.42; this.lens[this.lensAt++ % 6].set(0.5 + Math.cos(a) * r * 0.55, 0.52 + Math.sin(a) * r * 0.5, 0.035 + rnd() * 0.05 * Math.min(2, power), T); } // toward the edges, so that the fight stays in view
    }
    // Onto the wall behind
    for (let k = 0; k < 0.5 + q * 0.7; k++) {
      const a = Math.atan2(dir.z, dir.x) + r2(0.5), dx = Math.cos(a), dz = Math.sin(a), reach = 2.2 + q;
      for (let s = 0.2; s < reach; s += 0.15) {
        const x = p.x + dx * s, z = p.z + dz * s;
        if (!this.place.blocked(x, z)) continue;
        const bx = p.x + dx * (s - 0.15), bz = p.z + dz * (s - 0.15), alongX = Math.floor(bx / 2) !== Math.floor(x / 2), nx = alongX ? -Math.sign(dx) : 0, nz = alongX ? 0 : -Math.sign(dz);
        const wx = alongX ? Math.round(bx / 2) * 2 + nx * 0.1 : bx, wz = alongX ? bz : Math.round(bz / 2) * 2 + nz * 0.1;
        this.wallSplat(wx, Math.max(floor + 0.3, p.y + r2(0.4)), wz, nx, nz, 0.25 + rnd() * 0.24 * q, s * 0.1);
        break;
      }
    }
    if (rnd() < 0.5 + power * 0.3) this.splat(p.x + dir.x * 0.4 + r2(0.3), p.z + dir.z * 0.4 + r2(0.3), 0.25 + 0.2 * q * rnd(), 0.35, 1, rnd() * 6, 1, 0.3);
  }
  sparks(p, dir, n = 12, c = [6, 3, 1], speed = 6) {
    if (this.far(p)) return;
    for (let k = 0; k < n * this.much; k++) this.put(K.spark, p.x, p.y, p.z, dir.x * speed * rnd() + r2(speed * 0.5), dir.y * speed * rnd() + r2(speed * 0.4) + 1, dir.z * speed * rnd() + r2(speed * 0.5), 0.2 + rnd() * 0.5, 0.012, 0.004, c, { g: 11, drag: 1 });
  }
  smoke(p, n, size, c = [0.5, 0.48, 0.46], a = 0.35, up = 0.8, life = 1.6) { if (this.far(p)) return; for (let k = 0; k < Math.ceil(n * this.much); k++) this.put(K.smoke, p.x + r2(size * 0.3), p.y + r2(size * 0.2), p.z + r2(size * 0.3), r2(0.7), up * (0.5 + rnd()), r2(0.7), life * (0.7 + rnd() * 0.6), size * 0.4, size * (1 + rnd()), c, { a, drag: 0.8 }); }
  blast(p) {
    this.lamp(p, [30, 13, 4], 15, 0.45), this.quake(p, 0.9);
    this.put(K.flash, p.x, p.y + 0.5, p.z, 0, 0, 0, 0.13, 3.4, 2.2, [18, 9, 3]), this.put(K.ring, p.x, p.y + 0.5, p.z, 0, 0, 0, 0.3, 0.4, 4.5, [2.2, 1.2, 0.6]);
    for (let k = 0; k < 26 * this.much; k++) { const a = rnd() * 6.3, s = 1 + rnd() * 5; this.put(K.fire, p.x, p.y + 0.3, p.z, Math.cos(a) * s, 1 + rnd() * 4.5, Math.sin(a) * s, 0.35 + rnd() * 0.45, 0.4, 1.1 + rnd(), [5, 3, 1.5], { drag: 2.6 }); }
    this.sparks(v0.copy(p).setY(p.y + 0.4), UP, 50, [7, 3, 0.8], 11), this.smoke(p, 9, 2, [0.24, 0.22, 0.2], 0.6, 1.6, 2.6);
    this.splat(p.x, p.z, 1.5, 0.12, 1);
  }
  /** A lump of meat or bone on its way. */
  gib(p, vel, size, kind = Math.floor(rnd() * 4)) {
    const s = this.gibs[kind];
    if (s.list.length >= 70 * Math.max(0.35, this.much)) s.list.shift();
    s.list.push({ p: p.clone(), v: vel.clone(), q: new THREE.Quaternion(rnd(), rnd(), rnd(), rnd()).normalize(), w: new V(r2(9), r2(9), r2(9)), size, t: 0, drip: 0, still: false });
  }
  burst(p, power = 1) {
    for (let k = 0; k < 13 * power * Math.max(0.5, this.much); k++) this.gib(v0.set(p.x + r2(0.3), p.y + r2(0.3), p.z + r2(0.3)), v1.set(r2(5), 2 + rnd() * 6, r2(5)).multiplyScalar(0.6 + power * 0.35), (0.07 + rnd() * 0.13) * (0.7 + power * 0.4));
    for (let k = 0; k < 5; k++) { const a = k * 1.257 + rnd(); this.bleed(p, v1.set(Math.cos(a), 0.6, Math.sin(a)), 2.2 * power); }
    this.splat(p.x, p.z, 1.5 * power, 0.9, 0), this.splat(p.x, p.z, 2.3 * power, 0.7, 1);
  }

  /** Butterflies: what becomes of a fight in the gentle view. */
  flutter(p, n, wide = 0.4) {
    if (this.far(p)) return;
    for (let k = 0; k < Math.ceil(n * Math.max(0.5, this.much)); k++) this.put(K.fly, p.x + r2(wide), p.y + r2(wide * 0.7), p.z + r2(wide), r2(1.5), 0.7 + rnd() * 1.3, r2(1.5), 3 + rnd() * 3.5, 0.12 + rnd() * 0.12, 0.13 + rnd() * 0.08, WINGS[Math.floor(rnd() * WINGS.length)], { drag: 0.35, wait: rnd() * rnd() * 1.2 });
  }

  begin() { this.cn = 0; }
  contact(x, y, z, r) { if (this.cn >= this.CN) return; const A = this.cbuf.array, o = this.cn++ * 4; A[o] = x, A[o + 1] = y, A[o + 2] = z, A[o + 3] = r; }

  step(dt, camera) {
    const T = U.uTime.value, place = this.place;
    this.near.copy(camera.position), this.shake = Math.max(0, this.shake - dt * 1.9);
    // The place's own breath
    for (const e of this.emit) {
      if ((e.next -= dt) > 0) continue;
      const d2 = (e.x - this.near.x) ** 2 + (e.z - this.near.z) ** 2;
      if (d2 > 34 * 34 || !place.sees(e.x, e.z)) { e.next = 0.4 + rnd() * 0.4; continue; }
      if (e.kind === "steam") { e.next = 0.16 / Math.max(0.35, this.much); this.put(K.smoke, e.x + r2(0.4), e.y + 0.1, e.z + r2(0.4), r2(0.3), 1.1 + rnd(), r2(0.3), 3 + rnd() * 2, 0.35, 1.9 + rnd(), [0.6, 0.62, 0.65], { a: 0.2, drag: 0.35 }); }
      else if (e.kind === "drip") { e.next = 0.5 + rnd() * 2; const f = place.floorAt(e.x, e.z), t = Math.sqrt((2 * (e.y - f)) / 12); this.put(K.drop, e.x, e.y, e.z, 0, 0, 0, t, 0.018, 0.018, [0.16, 0.005, 0.006], { g: 12 }), this.splat(e.x + r2(0.03), e.z + r2(0.03), 0.16 + rnd() * 0.1, 0.35, 0, 0, 1, t); }
      else if (e.kind === "bubble") { e.next = 0.5 + rnd() * 1.4; this.put(K.smoke, e.x + r2(0.7), e.y, e.z + r2(0.7), 0, 0.5, 0, 2.4, 0.3, 1.1, [0.3, 0.75, 0.16], { a: 0.2 }); if (rnd() < 0.4) this.put(K.ember, e.x + r2(0.8), e.y, e.z + r2(0.8), r2(0.2), 0.8 + rnd(), r2(0.2), 1, 0.03, 0.01, [0.8, 3.4, 0.4], { g: 1.4 }); }
      else if (e.kind === "pit") {
        e.next = 0.05 / Math.max(0.3, this.much); const a = rnd() * 6.3, r = Math.sqrt(rnd()) * e.R * 0.7;
        this.put(K.ember, e.x + Math.cos(a) * r, e.y, e.z + Math.sin(a) * r, r2(0.7), 1.6 + rnd() * 2.4, r2(0.7), 2.4 + rnd() * 2, 0.02 + rnd() * 0.02, 0.006, [7, 2.2, 0.4], { drag: 0.1 });
        if (rnd() < 0.14) this.put(K.smoke, e.x + Math.cos(a) * r, e.y - 1, e.z + Math.sin(a) * r, 0, 1.4 + rnd(), 0, 4, 0.8, 2.6, [0.75, 0.55, 0.45], { a: 0.16 });
      }
    }
    for (const m of place.machines) {
      if (!m) continue;
      if (m.kind === "vent" && m.g.visible !== false) {
        const near = (m.x - this.near.x) ** 2 + (m.z - this.near.z) ** 2 < 50 * 50, on = m.to >= 0.99;
        for (const i of m.tiles) {
          const x = (i % place.map.w) * 2 + 1, z = ((i / place.map.w) | 0) * 2 + 1;
          if (!near || !place.sees(x, z)) continue;
          if (on && U.uSoft.value) { // a fountain of petals
            for (let k = 0; k < 2.6 * Math.max(0.4, this.much) * dt * 60; k++) this.put(K.drop, x + r2(0.2), m.y + 0.15, z + r2(0.2), r2(1.5), 6 + rnd() * 3.5, r2(1.5), 1.1 + rnd() * 0.5, 0.03 + rnd() * 0.03, 0.03, [1, 1, 1], { g: 11, drag: 0.4 });
            if (rnd() < 0.3) this.put(K.smoke, x, m.y + 0.4, z, r2(0.4), 2.5, r2(0.4), 0.8, 0.3, 0.9, [1, 0.9, 0.95], { a: 0.3 });
          } else if (on) { for (let k = 0; k < 3.2 * Math.max(0.4, this.much) * dt * 60; k++) this.put(K.fire, x + r2(0.28), m.y + 0.1, z + r2(0.28), r2(0.5), 6 + rnd() * 4, r2(0.5), 0.35 + rnd() * 0.3, 0.34, 0.95, [4.6, 2.5, 1.2], { drag: 1.2 }); this.lamps.push({ x, y: m.y + 1.6, z, c: [11, 4.6, 1.3], r: 10, life: 0, t: 0, power: 0.8 + rnd() * 0.4 }); }
          else if (m.v > 0.05) { if (rnd() < 0.4) this.put(K.ember, x + r2(0.4), m.y + 0.1, z + r2(0.4), r2(0.3), 1 + rnd() * 2, r2(0.3), 0.8, 0.02, 0.005, [7, 2.4, 0.5]); this.lamps.push({ x, y: m.y + 0.5, z, c: [5, 1.4, 0.2], r: 5, life: 0, t: 0, power: m.v }); }
        }
        if (on && !m.was) this.sounds?.at("fire", v0.set(m.x, m.y, m.z)); m.was = on;
      } else if (m.kind === "saw" && m.at && m.g.visible && rnd() < dt * 26) this.put(K.spark, m.at.x, m.y + 0.05, m.at.z, r2(3), 1.5 + rnd() * 3, r2(3), 0.4, 0.01, 0.003, [6, 3.4, 1.2], { g: 10 });
      else if (m.kind === "crusher") {
        if (m.to >= 0.98 && !m.was) { m.was = true; if (m.g.visible) { v0.set(m.x, m.y + 0.1, m.z); this.smoke(v0, 9, 1.1, [0.5, 0.45, 0.4], 0.4, 0.5, 1.2), this.sparks(v0, UP, 16), this.quake(v0, 0.5); } this.sounds?.at("crush", v0.set(m.x, m.y, m.z)); }
        else if (m.to < 0.5) m.was = false;
      } else if (m.kind === "door") { if (Math.abs(m.speed) > 1 && !m.was) m.was = true, this.sounds?.at("door", v0.set(m.x, m.y, m.z)); else if (Math.abs(m.speed) < 0.05) m.was = false; }
    }
    // Flying meat
    for (const { m, list } of this.gibs) {
      let n = 0;
      for (let k = list.length - 1; k >= 0; k--) {
        const g = list[k]; g.t += dt;
        if (g.t > 26) { list.splice(k, 1); continue; }
        if (!g.still) {
          g.v.y -= 16 * dt;
          const nx = g.p.x + g.v.x * dt, nz = g.p.z + g.v.z * dt;
          if (place.blocked(nx, nz)) g.v.x *= -0.3, g.v.z *= -0.3; else g.p.x = nx, g.p.z = nz;
          g.p.y += g.v.y * dt;
          const f = place.floorAt(g.p.x, g.p.z) + g.size * 0.4;
          if (g.p.y < f) { if (g.v.y < -2) this.splat(g.p.x, g.p.z, g.size * 2.6, 0.5, 1); g.p.y = f, (g.v.y *= -0.28), (g.v.x *= 0.55), (g.v.z *= 0.55), g.w.multiplyScalar(0.5); if (g.v.lengthSq() < 0.1) g.still = true; }
          const w = g.w.length() * dt; if (w > 1e-4) g.q.premultiply(q0.setFromAxisAngle(v1.copy(g.w).normalize(), w));
          if ((g.drip -= dt) < 0) g.drip = 0.07, this.put(K.drop, g.p.x, g.p.y, g.p.z, r2(0.3), 0, r2(0.3), 0.4, 0.016, 0.01, [0.16, 0.005, 0.006], { g: 10 });
        }
        if (place.sees(g.p.x, g.p.z)) m.setMatrixAt(n++, this.m4.compose(g.p, g.q, v1.setScalar(g.size * (g.t > 23 ? (26 - g.t) / 3 : 1))));
      }
      m.count = n, (m.visible = n > 0), (m.instanceMatrix.needsUpdate = n > 0);
    }
    // Send what is new to the graphics chip
    if (this.count) {
      const n = Math.min(this.count, this.N), start = (this.at - n + this.N) % this.N;
      this.buf.clearUpdateRanges();
      if (start + n <= this.N) this.buf.addUpdateRange(start * 18, n * 18); else this.buf.addUpdateRange(start * 18, (this.N - start) * 18), this.buf.addUpdateRange(0, (n - this.N + start) * 18);
      this.buf.needsUpdate = true, this.count = 0;
    }
    this.touch.geometry.instanceCount = this.cn, (this.touch.visible = this.cn > 0), this.cbuf.clearUpdateRanges(), this.cbuf.addUpdateRange(0, this.cn * 4), (this.cbuf.needsUpdate = true);
    // The brightest near lights win
    const L = this.lamps;
    for (let k = L.length - 1; k >= 0; k--) { const l = L[k]; l.t += dt; if (l.life > 0 && l.t >= l.life) L.splice(k, 1); }
    for (const l of L) { const d = Math.hypot(l.x - this.near.x, l.y - this.near.y, l.z - this.near.z); l.k = l.power * (l.life > 0 ? 1 - l.t / l.life : 1), (l.rank = (l.k * (l.c[0] + l.c[1] + l.c[2]) * l.r) / (4 + d)); }
    L.sort((a, b) => b.rank - a.rank);
    const dim = U.uSoft.value ? 0.3 : 1; // flashes would bleach the pale cloth
    for (let k = 0; k < LIGHTS; k++) { const l = L[k], P = U.uLP.value[k], C = U.uLC.value[k]; if (l) P.set(l.x, l.y, l.z, l.r), C.set(l.c[0] * l.k * dim, l.c[1] * l.k * dim, l.c[2] * l.k * dim); else C.set(0, 0, 0), P.set(0, -99, 0, 1); }
    this.lamps = L.filter((l) => l.life > 0);
    this.soak(T);
  }
  /** Draw new blood into the floor's picture, and let old blood dry. */
  soak(T) {
    for (let k = this.later.length - 1; k >= 0; k--) if (this.later[k][8] <= T) this.splats.push(this.later[k]), this.later.splice(k, 1);
    const r = this.renderer, S = this.splats, dry = T > this.dryAt;
    if (!S.length && !dry) return;
    r.setRenderTarget(this.blood);
    if (dry) { this.dryAt = T + 0.7, this.dryN++, this.dryMat.uniforms.k.value.set(this.dryN % 5 === 0 ? 1.01 / 255 : 0, this.dryN % 2 === 0 ? 1.01 / 255 : 0), this.flatScene.clear(), this.flatScene.add(this.dry), r.render(this.flatScene, this.flatCam); }
    if (S.length) {
      const n = Math.min(256, S.length), A = this.sbuf.array;
      for (let k = 0; k < n; k++) for (let q = 0; q < 8; q++) A[k * 8 + q] = S[k][q];
      S.splice(0, n), this.sbuf.needsUpdate = true, (this.splatMesh.geometry.instanceCount = n), this.flatScene.clear(), this.flatScene.add(this.splatMesh), r.render(this.flatScene, this.flatCam);
    }
    r.setRenderTarget(null);
  }
}
const WINGS = [[1, 0.42, 0.62], [1, 0.7, 0.16], [0.42, 0.62, 1], [0.7, 0.45, 1], [1, 0.45, 0.25], [0.3, 0.8, 0.72]];
const v0 = new V(), v1 = new V(), q0 = new THREE.Quaternion(), UP = new V(0, 1, 0);
