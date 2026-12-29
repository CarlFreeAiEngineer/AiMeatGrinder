// From the raw picture to the screen: fog lit by the lamps, bloom, film tones, grain, and being hit.
import * as THREE from "./lib/three.js";
import { U } from "./glsl.js";

const VS = "out vec2 v; void main(){ v = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }";
const pass = (fragmentShader, uniforms, defines = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false });

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)));
    this.tri.frustumCulled = false;
    this.scene = new THREE.Scene(), this.scene.add(this.tri);
    this.cam = new THREE.Camera();
    this.main = null, this.fog = null, this.bloom = [];
    this.fogOn = true, this.levels = 5;
    this.fogM = pass(`
      precision highp sampler3D; precision highp float;
      in vec2 v; out vec4 o;
      uniform sampler2D tD, uNoise; uniform sampler3D uLight; uniform vec3 uBoxAt, uBoxPer, uEye; uniform mat4 uInv; uniform float uTime, uFrame, uThick, uFar;
      uniform vec4 uLP[6]; uniform vec3 uLC[6];
      void main(){
        float d = texture(tD, v).r;
        vec4 p = uInv * vec4(v * 2. - 1., d * 2. - 1., 1.); vec3 P = p.xyz / p.w;
        vec3 r = P - uEye; float len = min(length(r), uFar); r = normalize(r);
        float t0 = uEye.y > 9. && r.y < 0. ? max(0., (uEye.y - 5.) / -r.y) : 0.; len = max(.01, len - t0); vec3 E = uEye + r * t0; // seen from above, the air starts at the roof
        float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uFrame * 5.588, vec2(.06711056, .00583715))));
        vec3 sum = vec3(0.); float tr = 1.;
        for (int i = 0; i < STEPS; i++) {
          float a = (float(i) + j) / float(STEPS), b = a * a * .7 + a * .3, dt = len * (1.4 * a + .3) / float(STEPS);
          vec3 q = E + r * len * b;
          vec4 l = texture(uLight, (q - uBoxAt) * uBoxPer);
          float n = texture(uNoise, q.xz * .045 + vec2(uTime * .012, q.y * .06 - uTime * .018)).r * texture(uNoise, q.zx * .021 + vec2(-uTime * .009, q.y * .11)).g * 4.;
          float den = l.a * uThick * (.25 + n) * smoothstep(.0, 7., t0 + len * b);
          vec3 lc = l.rgb;
          for (int k = 0; k < LAMPS; k++) { vec3 e = uLP[k].xyz - q; float d2 = dot(e, e), w = max(0., 1. - d2 / (uLP[k].w * uLP[k].w)); lc += uLC[k] * w * w / (1. + d2) * .6; }
          float t = exp(-den * dt);
          sum += tr * (1. - t) * lc * .9; tr *= t;
        }
        o = vec4(sum, tr);
      }`, { tD: { value: null }, uNoise: U.uNoise, uLight: U.uLight, uBoxAt: U.uBoxAt, uBoxPer: U.uBoxPer, uEye: { value: new THREE.Vector3() }, uInv: { value: new THREE.Matrix4() }, uTime: U.uTime, uFrame: { value: 0 }, uThick: { value: 0.011 }, uFar: { value: 60 }, uLP: U.uLP, uLC: U.uLC }, { STEPS: 14, LAMPS: 4 });
    this.down = pass(`precision highp float; in vec2 v; out vec4 o; uniform sampler2D t; uniform vec2 px; uniform float first;
      vec3 s(vec2 p){ vec3 c = texture(t, v + p * px).rgb; return first > .5 ? min(c, vec3(30.)) : c; }
      void main(){ vec3 a = s(vec2(0.)) * 4.; a += s(vec2(-1.)) + s(vec2(1.)) + s(vec2(1., -1.)) + s(vec2(-1., 1.)); a /= 8.;
        if (first > .5) { float l = max(a.r, max(a.g, a.b)); a *= smoothstep(.6, 2.6, l) * .97 + .03; }
        o = vec4(a, 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
    this.up = pass(`precision highp float; in vec2 v; out vec4 o; uniform sampler2D t, u; uniform vec2 px; uniform float k;
      void main(){ vec3 a = vec3(0.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) a += texture(t, v + vec2(x, y) * px).rgb * float((2 - abs(x)) * (2 - abs(y)));
        o = vec4(a / 16. * k + texture(u, v).rgb, 1.); }`, { t: { value: null }, u: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } });
    this.final = pass(`precision highp float; in vec2 v; out vec4 o;
      uniform sampler2D t, b, f, tD; uniform vec2 px, fpx; uniform float uTime, uExp, uHit, uFade, uFog, uSharp, uSlow, uWarm, uSoft; uniform vec2 uHitDir; uniform vec4 uLens[6]; uniform sampler2D uNoise;
      vec3 film(vec3 x){ x *= mat3(.842, .0784, .0792, .0423, .8785, .0792, .0424, .0784, .8791); // a gentle shoulder with rich darks
        x = clamp((log2(max(x, 1e-6)) + 12.47393) / 16.5, 0., 1.);
        vec3 x2 = x * x, x4 = x2 * x2; x = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + .4298 * x2 + .1191 * x - .00232;
        float l = dot(x, vec3(.2126, .7152, .0722)); x = pow(max(x, 0.), vec3(1.32)); x = l + (x - l) * 1.34;
        x = mat3(1.1969, -.098, -.099, -.0529, 1.1519, -.099, -.053, -.098, 1.1511) * x; return max(x, 0.); }
      float h(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
      void main(){
        vec2 q = v - .5; float r2 = dot(q, q);
        vec2 w = v + q * r2 * uHit * .16 + uHitDir * uHit * .012;
        // Drops on the glass bend what is behind them, run down, and thin out
        float wet = 0.; vec2 bent = vec2(0.);
        if (uSoft < .5) for (int k = 0; k < 6; k++) {
          vec4 L = uLens[k]; float age = uTime - L.w; if (age < 0. || age > 7.) continue;
          vec2 e = (v - L.xy) * vec2(px.y / px.x, 1.) / L.z; float s = fract(L.w * 7.13 + float(k) * .37);
          if (abs(e.x) > 2.4 || e.y > 2.4 || e.y < -9.) continue;
          float n = texture(uNoise, e * .11 + s).g * .6 + texture(uNoise, e * .27 + s * 3.).b * .5, len = 6.5 * (1. - exp(-age * .45)) * (.4 + s);
          float m = smoothstep(1.15, .75, length(e) + (n - .5) * 1.5), way = e.x + .18 * sin(e.y * 1.3 + s * 9.);
          m = max(m, smoothstep(.26, .1, abs(way)) * step(e.y, 0.) * smoothstep(-len, -len + .3, e.y)); m = max(m, smoothstep(.36, .2, length(vec2(way, (e.y + len) * .8))) * step(.5, len));
          m *= smoothstep(7., 3.5, age) * smoothstep(0., .05, age); wet = max(wet, m); bent += e * m * L.z * .35;
        }
        w -= bent; float ca = .0012 + uHit * .012 + uSlow * .002; vec2 e = q * ca * (.3 + r2 * 3.);
        vec3 c = vec3(texture(t, w + e).r, texture(t, w).g, texture(t, w - e).b);
        if (uSharp > 0.) { vec3 n = texture(t, w + vec2(px.x, 0.)).rgb + texture(t, w - vec2(px.x, 0.)).rgb + texture(t, w + vec2(0., px.y)).rgb + texture(t, w - vec2(0., px.y)).rgb; vec3 s = c + (c - n * .25) * uSharp; c = clamp(s, min(c, n * .25) * .6, max(c, n * .25) * 1.5); }
        if (uFog > .5) { vec4 a = texture(f, w); a = a * .4 + .15 * (texture(f, w + fpx * vec2(1.2, .5)) + texture(f, w + fpx * vec2(-.5, 1.2)) + texture(f, w + fpx * vec2(-1.2, -.5)) + texture(f, w + fpx * vec2(.5, -1.2))); c = c * a.a + a.rgb; }
        if (uSoft > .5) { // storybook: bright, clean and a little dreamy, with a blush for a blow
          vec3 b1 = texture(b, w).rgb; c = (c + b1 * .05) * uExp * (1. - r2 * .25); c = 1. - exp(-c * 1.25); c = pow(c, vec3(1. / 2.2));
          float l = dot(c, vec3(.3, .6, .1)); c = l + (c - l) * 1.22; c = mix(c, vec3(1., .72, .82), clamp(uHit * (.05 + r2 * 1.6), 0., .6)); o = vec4(c * uFade, 1.); return; }
        c += texture(b, w).rgb * .055;
        c *= uExp * (1. - r2 * .95); c = max(c - .004, 0.); 
        c = film(c);
        float l = dot(c, vec3(.3, .6, .1));
        c = mix(c, c * vec3(1.03, 1., .95), uWarm);
        c = mix(c, vec3(l * .95, l * .28, l * .22) + vec3(.09, 0., 0.) * smoothstep(.05, .35, r2), clamp(uHit * (.15 + r2 * 2.2), 0., .85));
        c = mix(c, vec3(l) * vec3(1.08, .95, .9), uSlow * .35);
        c = mix(c, vec3(.20, .008, .006) * (.45 + 1.6 * l) + c * vec3(.35, .02, .02), smoothstep(.1, .7, wet) * .93);
        c += (h(v * 917. + fract(uTime) * 61.) - .5) * (.05 - .025 * l);
        o = vec4(c * uFade, 1.); }`,
      { t: { value: null }, b: { value: null }, f: { value: null }, tD: { value: null }, px: { value: new THREE.Vector2() }, fpx: { value: new THREE.Vector2() }, uTime: U.uTime, uExp: { value: 1 }, uHit: { value: 0 }, uHitDir: { value: new THREE.Vector2() }, uFade: { value: 1 }, uFog: { value: 1 }, uSharp: { value: 0 }, uSlow: { value: 0 }, uWarm: { value: 0.5 }, uSoft: U.uSoft, uNoise: U.uNoise, uLens: { value: [] } });
    this.final.uniforms.uLens.value = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, -99));
  }
  size(w, h, scale, samples) {
    this.w = Math.max(2, Math.round(w * scale)), this.h = Math.max(2, Math.round(h * scale));
    if (this.main && this.main.width === this.w && this.main.height === this.h && this.main.samples === samples) return;
    this.main?.depthTexture?.dispose(), this.main?.dispose(), this.fog?.dispose();
    for (const b of this.bloom) b.dispose();
    const depthTexture = new THREE.DepthTexture(this.w, this.h, THREE.UnsignedIntType);
    this.main = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, samples, depthTexture, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.fog = new THREE.WebGLRenderTarget(Math.ceil(this.w / 4), Math.ceil(this.h / 4), { type: THREE.HalfFloatType, depthBuffer: false });
    this.bloom = [];
    let bw = this.w >> 1, bh = this.h >> 1;
    for (let k = 0; k < this.levels * 2 - 1; k++) {
      if (k < this.levels) this.bloom.push(new THREE.WebGLRenderTarget(Math.max(2, bw >> k), Math.max(2, bh >> k), { type: THREE.HalfFloatType, depthBuffer: false }));
      else { const s = this.bloom[this.levels * 2 - 2 - k]; this.bloom.push(new THREE.WebGLRenderTarget(s.width, s.height, { type: THREE.HalfFloatType, depthBuffer: false })); }
    }
  }
  draw(mat, target) { this.tri.material = mat, this.r.setRenderTarget(target), this.r.render(this.scene, this.cam); }
  /** Draw the scene and everything after it. */
  render(scene, camera, frame) {
    const r = this.r;
    r.setRenderTarget(this.main), r.clear(), r.render(scene, camera);
    if (this.fogOn) {
      const u = this.fogM.uniforms;
      u.tD.value = this.main.depthTexture, u.uEye.value.copy(camera.position), u.uFrame.value = frame % 8;
      u.uInv.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      this.draw(this.fogM, this.fog);
    }
    let src = this.main.texture, w = this.w, h = this.h;
    const L = this.levels;
    for (let k = 0; k < L; k++) {
      const u = this.down.uniforms;
      u.t.value = src, u.px.value.set(1 / w, 1 / h), u.first.value = k ? 0 : 1;
      this.draw(this.down, this.bloom[k]), (src = this.bloom[k].texture), (w = this.bloom[k].width), (h = this.bloom[k].height);
    }
    for (let k = L - 2; k >= 0; k--) {
      const u = this.up.uniforms, out = this.bloom[L * 2 - 2 - k];
      u.t.value = src, u.u.value = this.bloom[k].texture, u.px.value.set(1 / w, 1 / h), u.k.value = 1.15;
      this.draw(this.up, out), (src = out.texture), (w = out.width), (h = out.height);
    }
    const f = this.final.uniforms;
    f.t.value = this.main.texture, f.b.value = src, f.f.value = this.fog.texture, f.uFog.value = this.fogOn ? 1 : 0;
    f.px.value.set(1 / this.w, 1 / this.h), f.fpx.value.set(1 / this.fog.width, 1 / this.fog.height);
    this.draw(this.final, null);
  }
}
