// What a creature has said it is up to, drawn into the world: its path on the floor, its target, what
// it fears. And, from above, a ring for everyone and a flare where the fighting is.
import * as THREE from "./lib/three.js";
import { U } from "./glsl.js";

const MOST = 220, RIB = 40;
export class Marks {
  constructor(scene, place) {
    this.place = place;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]), 3)), g.setIndex([0, 2, 1, 0, 3, 2]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4), this.c = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
    for (const x of [this.a, this.c]) x.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("aA", this.a), g.setAttribute("aC", this.c);
    const mix = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide };
    this.m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, ...mix, depthTest: false, uniforms: { uTime: U.uTime },
      vertexShader: "in vec4 aA, aC; out vec2 v; out vec4 c; void main(){ v = position.xz; c = aC; gl_Position = projectionMatrix * viewMatrix * vec4(aA.xyz + position * aA.w, 1.); }",
      fragmentShader: `in vec2 v; in vec4 c; out vec4 o; uniform float uTime; void main(){ float r = length(v), a = 0., k = floor(c.a);
        if (k < 1.) a = smoothstep(.12, .05, abs(r - .8)) + .25 * smoothstep(.8, .2, r);                                  // someone
        else if (k < 2.) { float t = fract(uTime * .9); a = smoothstep(.1, .03, abs(r - .75)) + smoothstep(.1, .02, abs(r - t)) * (1. - t) + smoothstep(.07, .04, min(abs(v.x), abs(v.y))) * step(.5, r) * step(r, 1.); } // the target
        else if (k < 3.) { float h = step(.5, fract((v.x + v.y) * 3.5 + uTime * .4)); a = (h * .5 + smoothstep(.1, .03, abs(r - .92)) * 1.4) * step(r, .97) * (.75 + .25 * sin(uTime * 5.)); } // a fear
        else if (k < 4.) a = pow(max(0., 1. - r), 2.) * 1.2;                                                                  // a flare
        else if (k > 4.5) { float t = abs(v.x) + abs(v.y); a = smoothstep(.12, .04, abs(t - .86)) + smoothstep(.56, .44, t) * (.75 + .25 * sin(uTime * 4.)); } // sent by an AI
        else { float t = max(abs(v.x), abs(v.y)); a = smoothstep(.12, .05, abs(t - .7)); }                                     // the goal
        a *= fract(c.a) * 1.02; if (a < .004) discard; o = vec4(c.rgb * a, a * .25); }` }));
    this.m.frustumCulled = false, (this.m.renderOrder = 12), scene.add(this.m);
    const r = new THREE.BufferGeometry();
    this.p = new THREE.BufferAttribute(new Float32Array(RIB * 2 * 4), 4), this.p.setUsage(THREE.DynamicDrawUsage), r.setAttribute("aP", this.p);
    const idx = []; for (let k = 0; k < RIB - 1; k++) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2); r.setIndex(idx);
    this.r = new THREE.Mesh(r, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, ...mix, uniforms: { uTime: U.uTime }, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -10,
      vertexShader: "in vec4 aP; out float d, s; void main(){ d = aP.w; s = float(gl_VertexID % 2) * 2. - 1.; gl_Position = projectionMatrix * viewMatrix * vec4(aP.xyz, 1.); }",
      fragmentShader: "in float d, s; out vec4 o; uniform float uTime; void main(){ float x = fract(d * 1.1 - uTime * 1.6 + abs(s) * .45); float a = smoothstep(.62, .55, x) * smoothstep(.12, .2, x) * smoothstep(1., .8, abs(s)) * smoothstep(.0, 1.2, d) * exp(-d * .035); o = vec4(vec3(2.2, 1.5, .5) * a, a * .3); }" }));
    this.r.frustumCulled = false, (this.r.renderOrder = 11), scene.add(this.r);
  }
  put(x, y, z, size, r, g, b, kind, a) { if (this.n >= MOST) return; const o = this.n++ * 4; this.a.array.set([x, y, z, size], o), this.c.array.set([r, g, b, kind + Math.min(0.98, a)], o); }
  step(cast, who, mode, above, zoom) {
    this.n = 0;
    const T = U.uTime.value, f = this.place;
    if (above) {
      for (const h of cast.heat) { const t = (T - h.t) / 6; if (t < 1) this.put(h.x, 4.9, h.z, 1.6 + 1.5 * Math.min(2, h.much), 1.9 * (1 - t), 0.16 * (1 - t), 0.05 * (1 - t), 3, 0.55 * (1 - t)); }
      const s = 0.55 + 0.75 * zoom;
      for (const c of cast.all.values()) { const me = c.id === who, w = c.brand ? c.brand.c.map((x) => 0.04 + x * 1.5) : [0.42, 0.35, 0.29]; if (c.brand) this.put(c.pos.x, 5.05, c.pos.z, 2.3 * s, ...w, 5, 0.97), this.put(c.pos.x, 4.95, c.pos.z, 4.5 * s, ...c.brand.c.map((x) => x * 0.45), 3, 0.5);
        if (!c.brand || me) this.put(c.pos.x, 5, c.pos.z, (me ? 2.1 : 1.25) * s + (c.body === "brute" ? 0.3 : 0), ...(me ? [2.6, 2.3, 1.9] : w), 0, me ? 0.95 : 0.8); }
    }
    const c = who && cast.all.get(who); this.r.visible = false;
    if (c && (mode === "eyes" || (mode === "follow" && !above))) {
      const k = mode === "eyes" ? 1 : 0.55;
      for (const m of c.info.marks ?? []) { const y = f.floorAt(m.x, m.y) + 0.08; if (m.kind === "target") this.put(m.x, y, m.y, 1.1, 2.6 * k, 0.24 * k, 0.1 * k, 1, 0.9); else if (m.kind === "fear") this.put(m.x, y, m.y, 1.8, 1.7 * k, 0.12 * k, 0.5 * k, 2, 0.7); else this.put(m.x, y, m.y, 0.8, 1.8 * k, 1.3 * k, 0.4 * k, 4, 0.9); }
      const path = c.info.path ?? [];
      if (path.length) {
        const pts = [[c.pos.x, c.pos.z], ...path.map((p) => [p.x, p.y])], A = this.p.array; let n = 0, d = 0;
        // Skip what is already behind it
        let near = 1, best = 1e9; for (let i = 1; i < pts.length; i++) { const q = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (q < best) best = q, near = i; } pts.splice(1, near - 1);
        for (let i = 0; i < pts.length && n < RIB; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / l) * 0.17, nz = ((b[0] - a[0]) / l) * 0.17, [x, z] = pts[i], y = f.floorAt(x, z) + 0.07; if (i) d += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]); A.set([x + nx, y, z + nz, d, x - nx, y, z - nz, d], n * 8), n++; }
        this.r.geometry.setDrawRange(0, Math.max(0, n - 1) * 6), (this.p.needsUpdate = true), (this.r.visible = n > 1);
      }
    }
    this.m.geometry.instanceCount = this.n, (this.m.visible = this.n > 0), (this.a.needsUpdate = this.c.needsUpdate = true);
  }
}
