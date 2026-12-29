// Puts the finished place on the stage: draws only the pieces the camera can see, and moves the machines.
import * as THREE from "./lib/three.js";
import { CHUNK } from "./city.js";
import { hash, L, Mesh } from "./mesh.js";
import { geometry, LIGHT_GLSL, solid, surface, U } from "./glsl.js";

const ACID_FS = /* glsl */ `
${LIGHT_GLSL}
in vec3 vP; out vec4 o; uniform sampler2D uNoise; uniform float uGain, uCut;
float hgt(vec2 p) { return texture(uNoise, p * .11 + vec2(uTime * .013, uTime * .009)).g + .6 * texture(uNoise, p * .23 - vec2(uTime * .02, -uTime * .011)).r + .25 * texture(uNoise, p * .8 + uTime * .03).b; }
void main() {
  vec3 V = normalize(cameraPosition - vP);
  float h = hgt(vP.xz), e = .06; vec3 N = normalize(vec3((h - hgt(vP.xz + vec2(e, 0.))) * .55 / e * .16, 1., (h - hgt(vP.xz + vec2(0., e))) * .55 / e * .16));
  float scum = smoothstep(1.02, 1.2, h), hot = smoothstep(.98, .7, h);
  vec3 c = lit(vP, vec3(0., 1., 0.), N, V, mix(vec3(.05, .16, .01), vec3(.16, .15, .05), scum), mix(.06, .6, scum), 0., 1., .3, vec3(.02, .1, 0.));
  float ring = 0.; for (int k = 0; k < 3; k++) { vec2 g = floor(vP.xz * .9 + float(k) * 7.3), f = fract(vP.xz * .9 + float(k) * 7.3) - .5; float r = fract(sin(dot(g, vec2(41.3, 289.1)) + float(k)) * 4375.5), t = fract(uTime * (.25 + r * .3) + r); float d = length(f - (vec2(r, fract(r * 7.)) - .5) * .5); ring += smoothstep(.03, 0., abs(d - t * .22)) * (1. - t) + smoothstep(.05 * t, 0., d) * step(t, .3); }
  if (uSoft > .5) { o = vec4(lit(vP, vec3(0., 1., 0.), N, V, mix(vec3(.98, .70, .22), vec3(1., .86, .5), scum), .35, 0., 1., .6, vec3(.5, .3, .1)) * uGain, 1.); return; } // warm custard
  c += vec3(.22, 1., .05) * (.16 + 1.15 * hot * hot + ring * 1.1) * (1. - scum * .8) * (.5 + .5 * max(dot(N, V), 0.));
  o = vec4(c * uGain, 1.);
}`;

export class Place {
  constructor(scene, map, movers, data, gentle = false) {
    const { city, kit, softKit, light } = data;
    this.map = map, this.movers = movers, this.s = city.survey, this.data = city, this.light = light;
    this.root = new THREE.Group(), scene.add(this.root);
    this.mat = surface({ cutTop: true }), this.moving = surface({ wet: 0.5, cutTop: true }), this.tinted = surface({ tint: true, wet: 0.6, cutTop: true }), this.both = surface({ both: true, wet: 0.4, cutTop: true });
    this.kit = Object.fromEntries(Object.entries(kit).map(([k, m]) => [k, geometry(m)]));
    this.softKit = Object.fromEntries(Object.entries(softKit).map(([k, m]) => [k, geometry(m)]));
    for (const k of ["shaft", "tray"]) this.kit[k] = hole(k);
    this.hardKit = { ...this.kit }; if (gentle) Object.assign(this.kit, this.softKit);
    this.chunks = city.chunks.map((c) => {
      const m = new THREE.Mesh(geometry(c), this.mat);
      m.matrixAutoUpdate = false, (m.cx = c.cx), (m.cy = c.cy), this.root.add(m);
      for (const k of ["hard", "soft"]) if (c[k]) (m[k] = new THREE.Mesh(geometry(c[k]), this.mat)), (m[k].matrixAutoUpdate = false), m.add(m[k]);
      return m;
    });
    this.dress(gentle);
    // Where a hidden trap has opened: the height of the floor that is gone
    this.holes = new THREE.DataTexture(new Float32Array(map.w * map.h).fill(-99), map.w, map.h, THREE.RedFormat, THREE.FloatType), (this.holes.needsUpdate = true), (U.uHole.value = this.holes), this.open = new Map();
    this.wall = Uint8Array.from(map.tiles, (t) => (t === "#" ? 1 : 0));
    this.seen = new Uint8Array(map.w * map.h).fill(1), this.all = true;
    if (city.acid.i.length) {
      this.acidMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...U }, defines: { NL: 4 }, fragmentShader: ACID_FS, vertexShader: "out vec3 vP; void main(){ vec4 p = modelMatrix * vec4(position, 1.); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }" });
      solid.push(this.acidMat);
      this.root.add(new THREE.Mesh(geometry(city.acid), this.acidMat));
    }
    // The cut tops of walls, for looking from above
    this.tops();
    { // water lilies, in the gentle view
      const at = []; for (let i = 0; i < map.tiles.length; i++) if (map.tiles[i] === "~" && hash(i, 3) < 0.6) at.push(i);
      const m = new THREE.InstancedMesh(this.kit.lily, this.both, Math.max(1, at.length)), p = new THREE.Object3D(); m.count = at.length, (m.frustumCulled = false);
      at.forEach((i, k) => { p.position.set((i % map.w) * 2 + 0.5 + hash(i, 4), map.floor[i] - 0.09, ((i / map.w) | 0) * 2 + 0.5 + hash(i, 5)), (p.rotation.y = hash(i, 6) * 6.3), p.scale.setScalar(0.8 + hash(i, 7) * 0.5), p.updateMatrix(), m.setMatrixAt(k, p.matrix); }), this.root.add(m);
    }
    this.machines = [];
    movers.forEach((m, k) => this.machine(m, k));
    this.fans = city.fans.map((f) => {
      const g = new THREE.Group();
      g.position.set(f.x, f.y, f.z), g.rotation.y = Math.atan2(f.nx, f.nz), g.scale.setScalar(f.R);
      const blade = new THREE.Mesh(this.kit[f.kind], f.kind === "fan" ? this.both : this.moving);
      g.add(blade);
      if (f.kind === "fan") g.add(new THREE.Mesh(this.kit.fanframe, this.moving));
      this.root.add(g);
      return { g, blade, ...f };
    });
    this.spikes = new Map();
    for (let i = 0; i < map.tiles.length; i++) if (map.tiles[i] === "^") this.addSpikes(i);
  }
  /** Show the bones and hooks, or the flowers and toys that stand in for them. */
  dress(gentle) { for (const c of this.chunks) { if (c.hard) c.hard.visible = !gentle; if (c.soft) c.soft.visible = gentle; } }
  tops() {
    const { w, h } = this.map, pos = [], idx = [];
    // Joined into long strips, so there are few of them
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!this.wall[y * w + x]) continue;
      let e = x; while (e < w && this.wall[y * w + e]) e++;
      const b = pos.length / 3;
      pos.push(x * 2, 0, y * 2, e * 2, 0, y * 2, e * 2, 0, y * 2 + 2, x * 2, 0, y * 2 + 2), idx.push(b, b + 2, b + 1, b, b + 3, b + 2), (x = e);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3)), g.setIndex(idx);
    this.topMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: { ...U, uWall: { value: this.wallTexture() } },
      vertexShader: "uniform float uCut; out vec3 vP; void main(){ vP = vec3(position.x, uCut, position.z); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }",
      fragmentShader: `precision highp sampler3D; in vec3 vP; out vec4 o; uniform sampler2D uNoise, uWall; uniform sampler3D uLight; uniform vec3 uBoxAt, uBoxPer; uniform vec2 uMapPer; uniform float uGain, uSoft;
        void main(){ float w = texture(uWall, vP.xz * uMapPer).r; float e = smoothstep(1., .55, w);
          vec3 l = texture(uLight, (vP - vec3(0., 1.5, 0.) - uBoxAt) * uBoxPer).rgb; float n = texture(uNoise, vP.xz * .07).r;
          vec3 c = vec3(.010, .009, .011) * (.6 + n) + l * (.012 + .16 * e * e * e); if (uSoft > .5) c = mix(vec3(.62, .48, .72), vec3(1., .85, .9), e * e) * (.7 + .3 * n); o = vec4(c * uGain, 1.); }`,
    });
    this.top = new THREE.Mesh(g, this.topMat), this.top.frustumCulled = false, this.top.visible = false, this.root.add(this.top);
  }
  wallTexture() {
    const { w, h } = this.map, d = new Uint8Array(w * h * 16);
    for (let y = 0; y < h * 4; y++) for (let x = 0; x < w * 4; x++) {
      let n = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = Math.min(w - 1, Math.max(0, (x + a) >> 2)), Y = Math.min(h - 1, Math.max(0, (y + b) >> 2)); n += this.wall[Y * w + X]; }
      d[y * w * 4 + x] = (n / 9) * 255;
    }
    const t = new THREE.DataTexture(d, w * 4, h * 4, THREE.RedFormat);
    t.magFilter = t.minFilter = THREE.LinearFilter, t.unpackAlignment = 1, t.needsUpdate = true;
    return t;
  }
  tile(x, z) { const { w, h } = this.map, X = Math.floor(x / 2), Z = Math.floor(z / 2); return X < 0 || Z < 0 || X >= w || Z >= h ? -1 : Z * w + X; }
  shut = new Set(); // tiles a door or a crusher fills just now
  blocked(x, z) { const i = this.tile(x, z); return i < 0 || this.wall[i] === 1; }
  floorAt(x, z) { const i = this.tile(x, z); return i < 0 ? 0 : this.lifted?.[i] ?? this.map.floor[i]; }
  ceilAt(x, z) { const i = this.tile(x, z); return i < 0 ? 6 : this.s.ceil[i]; }
  addSpikes(i) {
    if (this.spikes.has(i)) return;
    const m = new THREE.Mesh(this.kit.spikes, this.moving), w = this.map.w;
    m.position.set((i % w) * 2, this.map.floor[i], ((i / w) | 0) * 2), this.root.add(m), this.spikes.set(i, m), (m.born = U.uTime.value);
  }

  /** The server changed a tile: a trap opened under someone, or was mended. */
  changed(i, tile, floor) {
    const map = this.map, was = this.open.get(i);
    if (this.spikes.has(i) && tile !== "^") this.root.remove(this.spikes.get(i)), this.spikes.delete(i);
    if (tile === "^") this.addSpikes(i);
    if (was) this.root.remove(was.g), this.open.delete(i);
    const flat = was ? was.floor : map.floor[i], deep = floor < flat - 0.2 && (tile === "G" || tile === "~");
    this.holes.image.data[i] = deep ? flat : -99, (this.holes.needsUpdate = true), (map.floor[i] = floor);
    if (!deep) return;
    const g = new THREE.Group(), kind = tile === "G" ? "shaft" : "tray";
    g.add(new THREE.Mesh(this.kit[kind], this.moving)), g.position.set((i % map.w) * 2 + 1, flat, ((i / map.w) | 0) * 2 + 1);
    if (tile === "~" && this.acidMat) { const q = new THREE.Mesh(new THREE.PlaneGeometry(1.96, 1.96).rotateX(-Math.PI / 2), this.acidMat); q.position.y = -0.3, g.add(q); }
    this.root.add(g), this.open.set(i, { g, floor: flat });
  }

  machine(m, k) {
    const { w } = this.map, xs = m.tiles.map((i) => i % w), ys = m.tiles.map((i) => (i / w) | 0);
    const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys), y1 = Math.max(...ys) + 1, floor = this.map.floor[m.tiles[0]];
    const g = new THREE.Group(), o = { kind: m.kind, v: m.v, to: m.v, g, x: (x0 + x1), z: (y0 + y1), y: floor, tiles: m.tiles, seen: true };
    const add = (name, x, y, z, turn = 0, mat = this.moving) => { const q = new THREE.Mesh(this.kit[name], mat); q.position.set(x, y, z), (q.rotation.y = turn), g.add(q); return q; };
    if (m.kind === "door") {
      const alongX = x1 - x0 > 1 || (y1 - y0 === 1 && this.wall[y0 * w + x0 - 1]), W = alongX ? x1 - x0 : y1 - y0;
      g.position.set(o.x, floor, o.z), (g.rotation.y = alongX ? 0 : -Math.PI / 2);
      const a = add("door", 0, 0, 0), b = add("door", 0, 0, 0, Math.PI);
      a.scale.x = b.scale.x = W, (o.set = (v) => { a.position.x = -v * W * 0.97, b.position.x = v * W * 0.97; });
    } else if (m.kind === "lift") {
      const ps = m.tiles.map((i) => add("lift", (i % w) * 2, 0, ((i / w) | 0) * 2));
      this.lifted ??= {};
      o.set = (v) => { for (const p of ps) p.position.y = v; for (const i of m.tiles) this.lifted[i] = v; };
    } else if (m.kind === "crusher") {
      const ps = m.tiles.map((i) => add("crusher", (i % w) * 2 + 1, 0, ((i / w) | 0) * 2 + 1)), top = Math.min(this.s.ceil[m.tiles[0]] + 0.05, floor + 7);
      o.set = (v) => { for (const p of ps) p.position.y = top + (floor + 0.3 - top) * v; }, (o.top = top);
    } else if (m.kind === "saw") {
      const alongX = x1 - x0 > 1, L = m.tiles.length;
      for (const i of m.tiles) { const s = add("slot", (i % w) * 2 + (alongX ? 0 : 2), floor, ((i / w) | 0) * 2); if (!alongX) s.rotation.y = -Math.PI / 2; }
      const cart = add("sawcart", 0, floor, 0, alongX ? 0 : Math.PI / 2), hold = new THREE.Group(), blade = new THREE.Mesh(this.kit.saw, this.moving);
      hold.add(blade), hold.rotation.y = alongX ? 0 : Math.PI / 2, g.add(hold), (o.blade = blade);
      const a = m.tiles[0], b = m.tiles[L - 1], ax = (a % w) * 2 + 1, az = ((a / w) | 0) * 2 + 1, bx = (b % w) * 2 + 1, bz = ((b / w) | 0) * 2 + 1;
      o.set = (v) => { const x = ax + (bx - ax) * v, z = az + (bz - az) * v; hold.position.set(x, floor + 0.5, z), cart.position.set(x, floor, z), (o.at = hold.position); };
    } else if (m.kind === "drain") {
      const c = this.s.grinder;
      if (c) {
        g.position.set(c.x, c.floor, c.z), (o.x = c.x), (o.z = c.z), (o.y = c.floor);
        const r = ["ring0", "ring1", "ring2"].map((n) => add(n, 0, 0, 0, 0, this.both));
        add("throat", 0, 0, 0, 0, this.both);
        const worm = add("worm", 0, 0, 0);
        o.set = (v) => { r[0].rotation.y = -v, r[1].rotation.y = v * 1.5, r[2].rotation.y = -v * 2.3, worm.rotation.y = v * 1.2, (U.uPitTurn.value = v); };
        this.drain = o;
      }
    } else if (m.kind === "vent") for (const i of m.tiles) add("bloom", (i % w) * 2 + 1, floor, ((i / w) | 0) * 2 + 1);
    o.set?.(m.v), this.root.add(g), (this.machines[k] = o);
  }
  told(list) { for (const [k, v] of list) { const o = this.machines[k]; if (o) o.to = v, o.toldAt = U.uTime.value; } }

  /** Which tiles the eye can see, by walking lines across the map until they meet a wall. */
  look(cam, free) {
    const { w, h } = this.map, e = cam.position, start = this.tile(e.x, e.z);
    const above = free || start < 0 || this.wall[start] || e.y > this.s.ceil[start] + 0.5;
    if (above) { if (!this.all) this.seen.fill(1), this.all = true, this.chunks.forEach((c) => (c.visible = true)); return; }
    this.all = false, this.seen.fill(0);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), mid = Math.atan2(f.z, f.x);
    const half = Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) / Math.max(0.35, Math.cos(Math.asin(f.y))) + 0.12;
    const wide = Math.min(Math.PI, half), n = Math.ceil((wide * 2) / 0.012);
    const mark = (X, Z) => { for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = X + a, z = Z + b; if (x >= 0 && z >= 0 && x < w && z < h) this.seen[z * w + x] = 1; } };
    mark(Math.floor(e.x / 2), Math.floor(e.z / 2));
    for (let k = 0; k <= n; k++) {
      const a = mid - wide + (k / n) * wide * 2, dx = Math.cos(a), dz = Math.sin(a);
      let X = Math.floor(e.x / 2), Z = Math.floor(e.z / 2);
      const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, tx = Math.abs(2 / (dx || 1e-9)), tz = Math.abs(2 / (dz || 1e-9));
      let nx = ((dx > 0 ? (X + 1) * 2 - e.x : e.x - X * 2) / 2) * tx, nz = ((dz > 0 ? (Z + 1) * 2 - e.z : e.z - Z * 2) / 2) * tz;
      for (let s = 0; s < 70; s++) {
        if (nx < nz) nx += tx, X += sx; else nz += tz, Z += sz;
        if (X < 0 || Z < 0 || X >= w || Z >= h) break;
        mark(X, Z);
        if (this.wall[Z * w + X]) break;
      }
    }
    for (const c of this.chunks) {
      c.visible = false;
      for (let z = c.cy * CHUNK; z < Math.min(h, (c.cy + 1) * CHUNK) && !c.visible; z++) for (let x = c.cx * CHUNK; x < Math.min(w, (c.cx + 1) * CHUNK); x++) if (this.seen[z * w + x] && !this.wall[z * w + x]) { c.visible = true; break; }
    }
  }
  sees(x, z) { if (this.all) return true; const i = this.tile(x, z); return i >= 0 && this.seen[i] === 1; }

  step(dt, time) {
    for (const o of this.machines) {
      if (!o) continue;
      o.g.visible = this.sees(o.x, o.z) || o.tiles.some((i) => this.seen[i]);
      const before = o.v;
      if (o.kind === "drain") { let d = o.to - o.v; if (Math.abs(d) > 6) o.v = o.to, d = 0; o.v += d * Math.min(1, dt * 9); }
      else o.v += (o.to - o.v) * Math.min(1, dt * (o.kind === "crusher" ? 16 : 11));
      o.speed = (o.v - before) / Math.max(dt, 1e-3);
      if (o.kind === "door" || o.kind === "crusher") { const shut = o.kind === "door" ? o.v < 0.85 : o.v > 0.15; for (const i of o.tiles) if (shut) this.shut.add(i); else this.shut.delete(i); }
      if (o.g.visible || o.kind === "lift") o.set?.(o.v);
      if (o.blade) o.blade.rotation.z = -time * 26;
    }
    for (const f of this.fans) if ((f.g.visible = this.sees(f.x + f.nx, f.z + f.nz))) f.blade.rotation.z = time * f.speed;
    for (const m of this.spikes.values()) m.position.y += (this.map.floor[this.tile(m.position.x + 1, m.position.z + 1)] - m.position.y) * Math.min(1, dt * 20);
  }
  /** How far a line from a to b gets before a wall, floor or ceiling, 0 to 1. */
  reach(a, b, pad = 0.25) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz), n = Math.ceil(d / 0.12);
    for (let k = 1; k <= n; k++) {
      const t = k / n, x = a.x + dx * t, y = a.y + dy * t, z = a.z + dz * t;
      const hit = (X, Z) => { const i = this.tile(X, Z); return i < 0 || this.wall[i] || this.shut.has(i) || y < (this.lifted?.[i] ?? this.map.floor[i]) + pad * 0.7 || y > this.s.ceil[i] - pad; };
      if (hit(x + pad, z) || hit(x - pad, z) || hit(x, z + pad) || hit(x, z - pad)) return Math.max(0, (k - 1) / n);
    }
    return 1;
  }
}

/** What shows when the floor opens: a square shaft with its two flaps hanging, or a shallow tray for acid. */
function hole(kind) {
  const m = new Mesh(), D = kind === "shaft" ? 7 : 0.6, quad = (a, b, c, d, n, layer, ao, glow = 0) => m.quad(...[a, b, c, d].map((p) => m.v(p[0], p[1], p[2], ...n, p[0] + p[2], p[1], layer, p[1] < -1 ? ao * 0.55 : ao, p[1] < -1 ? glow : 0)));
  m.at(0, 0, 0);
  for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const t = [-z, x], P = (s, y) => [x + t[0] * s, y, z + t[1] * s]; quad(P(1, -D), P(-1, -D), P(-1, 0), P(1, 0), [-x, 0, -z], L.rust, 0.8, 0.5), m.box(x * 0.97, -0.04, z * 0.97, x ? 0.1 : 2, 0.1, z ? 0.1 : 2, L.iron); }
  if (kind === "shaft") { m.pal = 1; quad([-1, -D, -1], [-1, -D, 1], [1, -D, 1], [1, -D, -1], [0, 1, 0], L.brick, 1, 1); m.pal = 0; for (const s of [-1, 1]) m.box(s * 0.9, -0.52, 0, 0.06, 0.95, 1.86, L.tread); for (let k = -3; k <= 3; k++) m.horn([k * 0.28, -D, (k % 2) * 0.4], [0, 1, 0], [0, 0, 0], 1.3, 0.1, L.iron, { sides: 5, steps: 3 }); }
  else quad([-1, -D, -1], [-1, -D, 1], [1, -D, 1], [1, -D, -1], [0, 1, 0], L.copper, 0.7);
  return geometry(m.done());
}
