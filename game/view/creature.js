// One creature: how it stands, walks, strikes, flinches, falls apart and lies dead.
// Bones are posed in the creature's own frame (x forward, y up, z right, origin between the feet).
import * as THREE from "./lib/three.js";
import { rig } from "./bodies.js";
import { skinMaterial } from "./flesh.js";
import { hash, L, noise } from "./mesh.js";

const V = THREE.Vector3, Q = THREE.Quaternion, M = THREE.Matrix4;
const v1 = new V(), v2 = new V(), v3 = new V(), v4 = new V(), v5 = new V(), q1 = new Q(), q2 = new Q(), m1 = new M();
const X = new V(1, 0, 0), Y = new V(0, 1, 0), Z = new V(0, 0, 1);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (t) => t * t * (3 - 2 * t);
const wrap = (a) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));

/** A frame from the way a bone points and the way its joint bends. */
function frame(dir, pole, out) {
  const x = v4.copy(dir).normalize(), y = v5.copy(pole).addScaledVector(x, -pole.dot(x));
  if (y.lengthSq() < 1e-8) y.set(x.y, -x.x, 0.01);
  y.normalize();
  const z = new V().crossVectors(x, y);
  m1.makeBasis(x, y, z);
  return out.setFromRotationMatrix(m1);
}
/** A value from [time, ...numbers] stops, eased between them. */
function curve(t, stops, out) {
  let k = 0;
  while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
  const a = stops[k], b = stops[k + 1], f = smooth(clamp((t - a[0]) / (b[0] - a[0]), 0, 1));
  for (let i = 1; i < a.length; i++) out[i - 1] = a[i] + (b[i] - a[i]) * f;
  return out;
}

const RIGS = {};
export function rigOf(body) {
  if (RIGS[body]) return RIGS[body];
  const r = rig(body);
  r.at = r.bones.map((b) => new V(...b.at)), r.idx = Object.fromEntries(r.bones.map((b, i) => [b.name, i]));
  const joint = (a, b, c) => {
    const A = new V(...a), B = new V(...b), C = new V(...c), pole = B.clone().sub(A.clone().lerp(C, 0.5));
    const d1 = B.clone().sub(A), d2 = C.clone().sub(B);
    return { A, B, C, pole, l1: d1.length(), l2: d2.length(), i1: frame(d1, pole, new Q()).invert(), i2: frame(d2, pole, new Q()).invert() };
  };
  r.legs = r.legs.map((l, k) => ({ ...l, ...joint(l.hip, l.knee, l.ankle), toe: new V(...l.toe), foot: new V(...l.ankle).sub(new V(...l.toe)), b: [r.idx[l.name + "1"], r.idx[l.name + "2"], r.idx[l.name + "3"]], from: r.bones[r.idx[l.name + "1"]].parent }));
  r.arms = (r.arms ?? []).map((a) => ({ ...a, ...joint(a.shoulder, a.elbow, a.hand), H: new V(...a.hand), b: [r.idx["arm" + a.name + "1"], r.idx["arm" + a.name + "2"], r.idx["hand" + a.name]], from: r.bones[r.idx["arm" + a.name + "1"]].parent, side: a.name === "R" ? 1 : -1 }));
  // Which legs move together
  const n = r.legs.length;
  r.phase = n === 6 ? [0, 0.5, 0.5, 0, 0, 0.5] : n === 4 ? [0, 0.5, 0.5, 0] : [0, 0.5];
  r.gallop = n === 4 ? [0, 0.12, 0.5, 0.62] : r.phase;
  return (RIGS[body] = r);
}

const TINTS = {
  hound: [[0.9, 0.72, 0.6], [0.62, 0.58, 0.62], [1.05, 0.62, 0.45], [0.5, 0.42, 0.38], [0.95, 0.88, 0.72]],
  brute: [[0.85, 0.78, 0.68], [0.66, 0.74, 0.62], [1.0, 0.66, 0.54], [0.6, 0.58, 0.66], [0.98, 0.9, 0.78]],
  stalker: [[0.95, 0.9, 0.84], [0.74, 0.8, 0.78], [0.9, 0.66, 0.62], [0.62, 0.58, 0.68], [0.86, 0.8, 0.56]],
  crawler: [[1.5, 1.2, 1.1], [1.3, 1.45, 1.1], [1.9, 0.95, 0.75], [1.2, 1.3, 1.65], [1.8, 1.5, 0.95]],
  wretch: [[0.98, 0.86, 0.76], [0.74, 0.8, 0.7], [0.9, 0.7, 0.68], [0.7, 0.66, 0.74], [0.95, 0.9, 0.7]],
};
// The gentle view's cloth: the fur, then bellies and muzzles, then noses and ears
const PLUSH = {
  hound: [[[0.98, 0.72, 0.8], [1, 0.95, 0.95], [1, 0.5, 0.62]], [[0.72, 0.83, 0.98], [0.97, 0.98, 1], [1, 0.66, 0.74]], [[1, 0.88, 0.62], [1, 0.98, 0.9], [1, 0.6, 0.55]], [[0.82, 0.74, 0.97], [0.98, 0.95, 1], [1, 0.62, 0.78]], [[0.7, 0.92, 0.8], [0.97, 1, 0.95], [1, 0.65, 0.65]], [[0.98, 0.97, 0.95], [1, 1, 1], [1, 0.66, 0.74]], [[0.8, 0.62, 0.48], [1, 0.93, 0.83], [0.95, 0.55, 0.55]]],
  brute: [[[0.3, 0.62, 0.98], [1, 0.98, 0.96], [0.96, 0.2, 0.22]], [[1, 0.8, 0.22], [1, 0.98, 0.96], [0.98, 0.36, 0.16]], [[0.62, 0.42, 0.94], [1, 0.98, 0.96], [1, 0.5, 0.14]], [[0.32, 0.78, 0.5], [1, 0.98, 0.96], [0.98, 0.26, 0.42]], [[1, 0.5, 0.7], [1, 0.98, 0.96], [0.24, 0.7, 0.92]]],
  stalker: [[[1, 0.86, 0.46], [1, 0.97, 0.88], [0.74, 0.44, 0.22]], [[1, 0.9, 0.66], [1, 0.98, 0.92], [0.9, 0.52, 0.24]], [[1, 0.84, 0.86], [1, 0.97, 0.96], [0.86, 0.42, 0.56]], [[0.86, 0.94, 1], [1, 1, 1], [0.44, 0.6, 0.88]]],
  crawler: [[[1, 0.85, 0.3], [1, 0.95, 0.68], [1, 0.52, 0.14]], [[1, 0.98, 0.92], [1, 0.93, 0.8], [1, 0.58, 0.16]], [[1, 0.78, 0.5], [1, 0.93, 0.8], [0.98, 0.45, 0.2]], [[0.62, 0.84, 1], [0.94, 0.98, 1], [1, 0.6, 0.2]]],
  wretch: [[[0.78, 0.55, 0.36], [1, 0.9, 0.76], [0.94, 0.28, 0.32]], [[0.95, 0.78, 0.5], [1, 0.95, 0.84], [0.32, 0.58, 0.94]], [[0.62, 0.42, 0.32], [0.95, 0.8, 0.64], [1, 0.76, 0.26]], [[0.78, 0.8, 0.86], [0.98, 0.98, 1], [0.92, 0.42, 0.66]], [[0.98, 0.95, 0.9], [1, 0.86, 0.84], [0.5, 0.42, 0.86]]],
};
const EYES = { hound: [1, 0.5, 0.08], brute: [1, 0.24, 0.04], stalker: [0.55, 1, 0.4], crawler: [1, 0.12, 0.06], wretch: [1, 0.85, 0.35] };
const SCALE = { hound: 1.1, brute: 0.62, stalker: 1.0, crawler: 0.9, wretch: 1.25 };

// Creatures sent by an AI carry a brand: lines of light burnt into the skin, in a colour of their own. Strays have none.
const BRANDS = [[0.1, 0.62, 1], [1, 0.72, 0.1], [0.72, 0.28, 1], [1, 0.14, 0.5], [0.1, 1, 0.72]];
export function brandOf(info) {
  if (info.stray) return null;
  let h = 7; for (const ch of String(info.name)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const c = BRANDS[h % BRANDS.length];
  return { c, css: `rgb(${c.map((x) => Math.round(255 * Math.pow(0.18 + 0.82 * x, 0.6))).join(" ")})` };
}

export class Creature {
  constructor(info, geos) {
    this.id = info.id, this.info = info, this.body = info.body, this.geos = geos;
    const r = (this.r = rigOf(info.body)), n = r.bones.length, h = (k) => hash(info.id, k, 7);
    this.size = 0.94 + h(1) * 0.14;
    this.mat = skinMaterial(n), this.lod = 0;
    this.mesh = new THREE.Mesh(geos[0], this.mat), this.mesh.frustumCulled = false, this.mesh.matrixAutoUpdate = false, (this.mesh.shade = this.mat.shade);
    const u = this.mat.uniforms, tint = TINTS[info.body][Math.floor(h(2) * 5)], j = 0.85 + h(3) * 0.3;
    u.uLay.value.set(...r.layers.map((x) => L[x])), u.uTint.value.set(tint[0] * j, tint[1] * j, tint[2] * j);
    u.uTint2.value.set(...(info.body === "crawler" ? tint.map((x) => x * 0.75) : info.body === "brute" ? [1.5, 1.4, 1.3] : [0.95, 0.88, 0.78]));
    ["uPlushA", "uPlushB", "uPlushC"].forEach((n, k) => u[n].value.set(...PLUSH[info.body][Math.floor(h(13) * PLUSH[info.body].length)][k]));
    u.uEye.value.set(...EYES[info.body]), u.uVent.value.set(...(r.vent ?? [1, 0.33, 0.05])), u.uSeed.value = h(4) * 9, u.uScale.value = SCALE[info.body];
    u.uGroups.value = 1 | (h(5) < 0.7 ? 2 : 0) | (h(6) < 0.6 ? 4 : 0) | (h(8) < 0.6 ? 8 : 0) | (h(9) < 0.5 ? 16 : 0);
    if (h(10) < 0.12) u.uEye.value.set(0.4, 0.75, 1.2);
    this.brand = brandOf(info), this.ghost = 0;
    if (this.brand && info.body === "stalker") u.uPlushC.value.set(...this.brand.c).multiplyScalar(0.85); // a giraffe has its maker's colour in its patches
    if (this.brand) u.uBrand.value.set(...this.brand.c), u.uEye.value.set(...this.brand.c).multiplyScalar(1.2).addScalar(0.12);
    this.P = Array.from({ length: n }, () => new V()), this.R = Array.from({ length: n }, () => new Q()), this.S = new Float32Array(n).fill(1);
    this.pos = new V(info.x, info.z, info.y), this.old = this.pos.clone(), this.vel = new V(), this.acc = new V(), this.a = info.a, this.spin = 0;
    this.speed = 0, this.phase = h(11), this.time = h(12) * 50, this.jaw = 0, this.look = new V(), this.lookAt = null, this.crouch = 0, this.tilt = new V(), this.tiltV = new V(), this.kick = 0, this.kickV = 0;
    this.show = 0, this.state = 0, this.hurt = 0, this.bloody = 0, this.legsLeft = r.legs.length, this.dead = null, this.attack = null, this.recoil = [0, 0];
    for (let p = 0; p < 4 + r.legs.length; p++) if (!(p === 2 || p === 3) || r.arms.length) this.show |= 1 << p;
    this.feet = r.legs.map((l) => ({ at: this.world(l.toe.clone().multiplyScalar(this.size)), from: new V(), to: new V(), t: 1, down: true, lift: 0 }));
    this.hands = r.arms.map((a) => ({ at: a.H.clone(), q: new Q(), v: new V() }));
    this.weapons = [null, null];
    this.parts(info.parts, true);
    this.stood = 0;
  }
  /** From the creature's own frame to the world's. */
  world(v) { const c = Math.cos(this.a), s = Math.sin(this.a), x = v.x, z = v.z; return v.set(this.pos.x + x * c - z * s, this.pos.y + v.y, this.pos.z + x * s + z * c); }
  own(v) { const c = Math.cos(this.a), s = Math.sin(this.a), x = v.x - this.pos.x, z = v.z - this.pos.z; return v.set((x * c + z * s) / this.size, (v.y - this.pos.y) / this.size, (-x * s + z * c) / this.size); }
  /** Where a bone's joint is now, in the world. */
  joint(name, out = new V()) { const i = this.r.idx[name] ?? 0; return this.world(out.copy(this.P[i]).multiplyScalar(this.size)); }
  get middle() { return this.joint(this.r.idx.chest !== undefined ? "chest" : "root"); }

  /** What the server says is left of it. */
  parts(p, quiet = false) {
    if (!p) return;
    this.info.parts = p;
    const has = (part, yes) => { const was = (this.show >> part) & 1; if (yes && !was) this.show |= 1 << part, (this.grown = { part, t: 0 }); else if (!yes && was && quiet) this.show &= ~(1 << part); };
    if (this.r.arms.length) has(2, p.armL > 0), has(3, p.armR > 0);
    let n = 0; for (let k = 0; k < this.r.legs.length; k++) n += (this.show >> (4 + k)) & 1;
    if (p.legs > n) for (let k = 0; k < this.r.legs.length && n < p.legs; k++) if (!((this.show >> (4 + k)) & 1)) this.show |= 1 << (4 + k), n++;
    if (p.legs < n && quiet) for (let k = this.r.legs.length - 1; k >= 0 && n > p.legs; k--) if ((this.show >> (4 + k)) & 1) this.show &= ~(1 << (4 + k)), n--;
    this.legsLeft = n;
    const full = (this.max ??= { head: Math.max(1, p.head), body: Math.max(1, p.body) });
    full.head = Math.max(full.head, p.head), full.body = Math.max(full.body, p.body);
  }
  /** Take a part off. Returns its number, or -1 when there is none to lose. */
  lose(name) {
    let part = { head: 1, armL: 2, armR: 3, body: 0 }[name];
    if (part === undefined) {
      const left = this.r.legs.map((_, k) => k + 4).filter((k) => (this.show >> k) & 1);
      part = left[Math.floor(hash(this.id, left.length, 3) * left.length)];
    }
    if (part === undefined || part === 0 || !((this.show >> part) & 1)) return -1;
    this.show &= ~(1 << part), this.bloody = Math.min(1, this.bloody + 0.18);
    if (part >= 4) this.legsLeft--;
    return part;
  }
  hit(dx, dz, power) {
    // Push the trunk's springs, in its own frame
    const c = Math.cos(this.a), s = Math.sin(this.a), f = dx * c + dz * s, r = -dx * s + dz * c, k = Math.min(1.6, power / 14);
    this.tiltV.x += r * 5 * k, this.tiltV.z -= f * 5 * k, this.kickV -= 1.3 * k, this.flinch = Math.min(1, (this.flinch ?? 0) + 0.5 * k), (this.jaw = Math.min(1, this.jaw + 0.5 * k));
  }
  strike(kind) {
    if (this.dead) return;
    const len = { hound: 0.5, brute: 0.8, stalker: 0.55, crawler: 0.5, wretch: 0.42 }[this.body];
    const flip = this.attack?.flip ? 0 : 1;
    this.attack = { kind, t: 0, len: kind === "bite" ? 0.42 : len, flip };
  }
  fire(slot) { this.recoil[slot] = 1; }

  die(how, dir, power = 1) {
    this.dead = { t: 0, how, side: hash(this.id, 77) < 0.5 ? 1 : -1, still: 0, fall: 0, spinTo: (hash(this.id, 78) - 0.5) * 1.2, lie: 1.15 + hash(this.id, 79) * 0.5 };
    this.dead.push = dir?.clone().multiplyScalar(power) ?? new V();
    this.limp = [...this.r.legs, ...this.r.arms].map((l) => ({ p: new V(), o: new V(), set: false }));
    this.info.state = 7;
  }

  /** Advance and pose. `s` is what the server says now: x, y, z (its own axes), a, state, hp. */
  step(dt, s, place, detail) {
    this.time += dt;
    if (this.dead) return this.lie(dt, place);
    const r = this.r;
    this.old.copy(this.pos), this.pos.set(s.x, s.z, s.y);
    const jump = this.old.distanceToSquared(this.pos) > 16, turn = wrap(s.a - this.a);
    this.a = s.a;
    if (dt > 0) {
      v1.subVectors(this.pos, this.old).multiplyScalar(jump ? 0 : 1 / dt);
      const k = 1 - Math.exp(-dt * 10);
      v2.copy(this.vel), this.vel.lerp(v1, k), v2.subVectors(this.vel, v2).divideScalar(dt), this.acc.lerp(v2, 1 - Math.exp(-dt * 7)), (this.spin += (turn / dt - this.spin) * k);
    }
    if (s.state !== this.state) { if (s.state >= 2 && s.state <= 4) this.strike(["main", "off", "bite"][s.state - 2]); this.state = s.state; }
    else if (s.state >= 2 && s.state <= 4 && !this.attack && !this.gunOnly) this.strike(["main", "off", "bite"][s.state - 2]);
    this.hp = s.hp;
    const hp = this.info.parts ? Math.min(1, this.info.parts.body / this.max.body * 0.6 + this.info.parts.head / this.max.head * 0.4) : s.hp / 100;
    this.hurt += (1 - hp - this.hurt) * Math.min(1, dt * 3), this.bloody += (clamp((1 - hp) * 0.6, 0, 0.6) - this.bloody) * Math.min(1, dt * 0.35);
    this.pose(dt, place, jump, detail);
    this.wear();
  }

  pose(dt, place, jump, detail) {
    const r = this.r, st = this.state, T = this.time, big = r.height, fx = Math.cos(this.a), fz = Math.sin(this.a);
    const fwd = this.vel.x * fx + this.vel.z * fz, side = -this.vel.x * fz + this.vel.z * fx, speed = (this.speed = Math.hypot(fwd, side));
    const air = st === 8 || this.pos.y > place.floorAt(this.pos.x, this.pos.z) + 0.35;
    // Springs that carry blows, starts and stops through the trunk
    const af = clamp((this.acc.x * fx + this.acc.z * fz) * 0.012, -0.3, 0.3), as = clamp((-this.acc.x * fz + this.acc.z * fx) * 0.01, -0.25, 0.25);
    const wantX = as + clamp(this.spin * speed * 0.006, -0.22, 0.22), wantZ = -af - clamp(fwd * 0.012, -0.05, 0.16) * (r.arms.length ? 1.2 : 0.4);
    const sub = Math.min(dt, 0.05);
    this.tiltV.x += ((wantX - this.tilt.x) * 90 - this.tiltV.x * 11) * sub, this.tiltV.z += ((wantZ - this.tilt.z) * 90 - this.tiltV.z * 11) * sub;
    this.tilt.x = clamp(this.tilt.x + this.tiltV.x * sub, -0.7, 0.7), this.tilt.z = clamp(this.tilt.z + this.tiltV.z * sub, -0.7, 0.7);
    this.kickV += (-this.kick * 120 - this.kickV * 13) * sub, (this.kick = clamp(this.kick + this.kickV * sub, -0.35, 0.2));
    this.flinch = Math.max(0, (this.flinch ?? 0) - dt * 2.6);
    for (const k of [0, 1]) this.recoil[k] = Math.max(0, this.recoil[k] - dt * 6);
    // Blows
    let at = null, w = 0;
    if (this.attack) {
      at = this.attack, (at.t += dt / at.len);
      if (at.t >= 1) this.attack = null, at = null;
      else w = Math.sin(Math.min(1, at.t * 1.15) * Math.PI);
    }
    const eat = (this.eat = clamp((this.eat ?? 0) + (st === 5 ? dt * 5 : -dt * 5), 0, 1)), op = (this.op = clamp((this.op ?? 0) + (st === 6 ? dt * 4 : -dt * 3), 0, 1));
    const stun = (this.stun = clamp((this.stun ?? 0) + (st === 9 ? dt * 6 : -dt * 4), 0, 1)), twitch = st === 7 ? 1 : 0;
    const quake = twitch * 0.6 + op * 0.12;
    const jit = (k, f = 13) => (quake ? noise(T * f, k * 3.1, this.id) * quake : 0);

    // ---- walking ----
    const tuck = U.uSoft.value ? TUCK[this.body] : null, legs = r.legs, moving = speed > 0.35 && !air, cycle = r.stride * (1.5 + Math.min(speed, 12) * 0.2) * this.size;
    if (moving) this.phase += (speed * dt) / cycle * 0.5;
    const run = clamp((speed - 5) / 3, 0, 1), swing = 0.42 + 0.12 * run;
    let sag = 0, lean = 0, roll = 0, lowest = 0;
    for (let k = 0; k < legs.length; k++) {
      const l = legs[k], f = this.feet[k], on = (this.show >> (4 + k)) & 1;
      const home = this.world(v1.set(tuck?.[k][0] ?? l.toe.x, 0, tuck?.[k][1] ?? l.toe.z).multiplyScalar(this.size));
      if (jump) f.at.copy(home), (f.at.y = place.floorAt(home.x, home.z));
      if (!on) { sag += 1 / legs.length, (lean += Math.sign(l.toe.x) * (legs.length > 2 ? 1 : 0) / legs.length), (roll += Math.sign(l.toe.z) / legs.length); continue; }
      const ph = (((this.phase + r.phase[k] + (r.gallop[k] - r.phase[k]) * run) % 1) + 1) % 1;
      if (air) {
        const g = this.world(v2.set((tuck?.[k][0] ?? l.toe.x) + Math.sin(T * 9 + k * 2) * 0.12, 0.12 + 0.1 * Math.sin(T * 7 + k), (tuck?.[k][1] ?? l.toe.z) * 1.1).multiplyScalar(this.size));
        f.at.lerp(g, 1 - Math.exp(-dt * 14)), (f.t = 1), (f.lift = 0.3);
      } else if (moving) {
        if (ph < swing) {
          if (f.down) f.from.copy(f.at), (f.down = false);
          const t = ph / swing, ahead = cycle * (1 - swing) * (1 - t * 0.5);
          v2.copy(this.vel).setY(0).multiplyScalar(ahead / Math.max(speed, 0.1)).add(home);
          if (place.blocked(v2.x, v2.z)) v2.copy(home);
          v2.y = place.floorAt(v2.x, v2.z);
          const e = smooth(t);
          f.at.lerpVectors(f.from, v2, e), (f.at.y = f.from.y + (v2.y - f.from.y) * e), (f.lift = Math.sin(t * Math.PI));
          f.at.y += f.lift * (0.1 + 0.09 * run + 0.02 * Math.min(speed, 8)) * big * this.size;
        } else {
          if (!f.down) f.down = true, (f.lift = 0), this.onStep?.(f.at, speed);
          if (f.at.distanceToSquared(home) > (cycle * 1.1) ** 2) f.at.copy(home), (f.at.y = place.floorAt(home.x, home.z));
        }
      } else {
        // Standing: shuffle a foot home when it has been left behind, one at a time
        home.y = place.floorAt(home.x, home.z);
        if (f.t < 1) {
          f.t = Math.min(1, f.t + dt * 4.5);
          const e = smooth(f.t);
          f.at.lerpVectors(f.from, home, e), (f.at.y += Math.sin(f.t * Math.PI) * 0.1 * big), (f.lift = Math.sin(f.t * Math.PI));
          if (f.t === 1) f.down = true, this.onStep?.(f.at, 1);
        } else if (f.at.distanceToSquared(home) > (0.24 * big) ** 2 && this.feet.every((o) => o === f || o.t >= 1 || o.at.distanceToSquared(f.at) > 0.6)) f.from.copy(f.at), (f.t = 0), (f.down = false);
        else f.lift = 0;
      }
      if (tuck) { const dx = f.at.x - home.x, dz = f.at.z - home.z, d = Math.hypot(dx, dz), most = 0.17 * this.size; if (d > most) f.at.x = home.x + (dx / d) * most, (f.at.z = home.z + (dz / d) * most); } // a duckling's feet stay under it
      lowest += f.at.y;
    }
    const nLegs = Math.max(1, this.legsLeft), ground = this.legsLeft ? lowest / nLegs - this.pos.y : 0;
    const limp = sag > 0 && moving ? Math.max(0, Math.sin(this.phase * Math.PI * 2 + 1)) * sag * 0.5 : 0;

    // ---- the trunk ----
    const breathe = Math.sin(T * (1.7 + speed * 0.4 + this.hurt * 2)), two = legs.length === 2;
    let y = (two ? Math.abs(Math.sin(this.phase * Math.PI * 2)) * 0.035 * Math.min(1, speed / 3) : Math.sin(this.phase * Math.PI * (run ? 2 : 4)) * (0.02 + 0.06 * run)) * big;
    y += this.kick * big * 0.5 - sag * big * (two ? 0.42 : 0.3) - limp * big * 0.35 - 0.05 * big * Math.min(1, speed / 7) - eat * big * (two ? 0.38 : 0.22) - stun * big * 0.18 + breathe * 0.006 * big + clamp(ground, -0.4, 0.4) * 0.7;
    if (this.legsLeft === 0) y = -big * 0.72 + breathe * 0.01;
    const P = this.P, R = this.R, S = this.S, root = P[0];
    let pitch = this.tilt.z + (two ? -0.06 - eat * 0.55 : eat * -0.12) + lean * 0.35 + (run && !two ? Math.sin(this.phase * Math.PI * 2) * 0.09 * run : 0) - stun * 0.25 + op * 0.12;
    let rl = this.tilt.x + roll * 0.4 + (two ? Math.sin(this.phase * Math.PI * 2) * 0.05 * Math.min(1, speed / 2) : 0) + jit(1), yaw = two ? Math.cos(this.phase * Math.PI * 2) * 0.12 * Math.min(1, speed / 3) : 0, reachF = 0;
    const out = [0, 0, 0, 0];
    if (at) {
      const t = at.t, s = at.kind === "off" ? -1 : at.kind === "main" ? 1 : at.flip ? 1 : -1;
      if (this.body === "hound") { curve(t, at.kind === "main" ? [[0, 0, 0, 0], [0.22, -0.18, -0.16, -0.12], [0.5, 0.42, 0.24, 0.3], [0.75, 0.3, 0, -0.18], [1, 0, 0, 0]] : [[0, 0, 0, 0], [0.25, -0.08, -0.04, 0.05], [0.5, 0.26, 0.04, -0.1], [1, 0, 0, 0]], out); reachF += out[0], (y += out[1]), (pitch += out[2]); }
      else if (this.body === "crawler") { curve(t, at.kind === "off" ? [[0, 0, 0, 0], [0.35, -0.12, 0.12, 0.38], [0.5, 0.1, 0.05, 0.1], [1, 0, 0, 0]] : [[0, 0, 0, 0], [0.3, -0.12, 0.04, 0.16], [0.5, 0.3, 0, -0.08], [1, 0, 0, 0]], out); reachF += out[0], (y += out[1]), (pitch += out[2]); }
      else if (at.kind === "bite") { curve(t, [[0, 0, 0], [0.3, -0.06, 0.12], [0.5, 0.2, -0.35], [1, 0, 0]], out); reachF += out[0], (pitch += out[1]); }
      else { curve(t, [[0, 0, 0, 0], [0.32, -0.05, 0.12, 0.5 * s], [0.52, 0.16, -0.24, -0.55 * s], [0.7, 0.14, -0.2, -0.4 * s], [1, 0, 0, 0]], out); reachF += out[0] * big, (pitch += out[1]), (yaw += out[2]); }
    }
    root.copy(r.at[0]); root.x += reachF + Math.max(0, stun * 0.05), (root.y = Math.max(0.12, root.y + y)), (root.z += jit(2) * 0.1 + (two ? Math.sin(this.phase * Math.PI * 2) * 0.03 * big * Math.min(1, speed / 2) : 0));
    R[0].setFromAxisAngle(Y, -yaw * 0.4).multiply(q1.setFromAxisAngle(X, rl)).multiply(q2.setFromAxisAngle(Z, pitch * (two ? 0.4 : 0.8)));

    // ---- where it looks ----
    let ly = 0, lp = 0;
    if (this.lookAt) {
      this.own(v1.copy(this.lookAt));
      const h = P[r.idx.head] ?? root, d = Math.hypot(v1.x - h.x, v1.z - h.z);
      ly = clamp(Math.atan2(v1.z, Math.max(v1.x, 0.05)), -1.15, 1.15), (lp = clamp(Math.atan2(v1.y - h.y, d), -0.6, 0.6));
    } else ly = Math.sin(T * 0.6 + this.id) * 0.4 * (speed < 1 ? 1 : 0.3);
    const kl = 1 - Math.exp(-dt * 7);
    this.look.y += ((1 - eat) * (1 - op) * ly - this.look.y) * kl, this.look.z += ((1 - eat) * (1 - op) * lp - this.look.z) * kl;
    const wantJaw = clamp((at ? (at.kind === "bite" || this.body === "hound" || (this.body === "crawler" && at.kind === "off") ? Math.sin(clamp(at.t * 1.7, 0, 1) * Math.PI) * 1.25 : 0.55 * w) : 0) + 0.12 + 0.05 * breathe + eat * (0.45 + 0.45 * Math.sin(T * 13)) + this.flinch * 0.7 + stun * 0.4 + op * 0.8 + twitch * 0.5, 0, 1.25);
    this.jaw += (wantJaw - this.jaw) * Math.min(1, dt * 24);

    const waddle = (k) => Math.sin(this.phase * Math.PI * 2 + k) * 0.16 * Math.min(1, speed / 2) + Math.sin(T * 2.3 + k * 2) * 0.03; // ducklings
    // ---- everything that hangs from the trunk ----
    for (let i = 1; i < P.length; i++) {
      const b = r.bones[i], p = b.parent;
      if (/^(f|h|l\d)[LR][123]$/.test(b.name)) continue;
      if (/^(arm|hand)/.test(b.name)) continue;
      P[i].subVectors(r.at[i], r.at[p]).applyQuaternion(R[p]).multiplyScalar(1).add(P[p]);
      const q = R[i].copy(R[p]), z = (a) => q.multiply(q1.setFromAxisAngle(Z, a)), yq = (a) => q.multiply(q1.setFromAxisAngle(Y, a)), x = (a) => q.multiply(q1.setFromAxisAngle(X, a));
      switch (b.name) {
        case "spine": z(pitch * (two ? 0.35 : 0.1) + 0.012 * breathe - eat * (two ? 0.3 : 0)), yq(-yaw * 0.4 - clamp(this.spin * 0.03, -0.25, 0.25)), x(-rl * 0.3 + jit(3)); break;
        case "chest": z(pitch * (two ? 0.3 : 0.1) - eat * (two ? 0.45 : 0.25) + jit(4)), yq(-yaw * 0.5 - this.look.y * (two ? 0.25 : 0.12)), x(-rl * 0.3 + (tuck ? waddle(0) : 0)); break;
        case "neck": z(-pitch * 0.45 + this.look.z * 0.4 - eat * 0.55 + op * 0.4 - stun * 0.5 + jit(5) * 1.6 - this.flinch * 0.3), yq(-this.look.y * 0.35); break;
        case "neck2": z(this.look.z * 0.25 - eat * 0.5 + jit(6) - (at?.kind === "bite" ? w * 0.3 : 0)), yq(-this.look.y * 0.2); break;
        case "head": z(-pitch * 0.35 + this.look.z * 0.45 - eat * 0.35 + eat * Math.sin(T * 13) * 0.12 + op * 0.45 - stun * 0.4 + jit(7) * 1.8 + breathe * 0.015), yq(-this.look.y * (r.idx.neck2 ? 0.4 : 0.5) + eat * Math.sin(T * 8.3) * 0.3), x(jit(8) * 1.5 + this.flinch * 0.35 * this.tilt.x * 3 + Math.sin(T * 0.8 + this.id) * 0.05); break;
        case "jaw": z({ hound: 0, brute: 0.24, stalker: 0.36, crawler: 0, wretch: 0.3 }[this.body] * (1 - this.jaw)); break;
        case "jawL": case "jawR": { const s = b.name === "jawL" ? -1 : 1; z(0.42 * (1 - this.jaw)), yq(s * 0.12 * (1 - this.jaw) - s * 0.14 * this.jaw); break; }
        case "pinL": case "pinR": { const s = b.name === "pinL" ? -1 : 1, open = at && at.kind !== "off" ? curve(at.t, [[0, 0], [0.32, 0.75], [0.5, -0.35], [0.7, -0.3], [1, 0]], out)[0] : 0.08 * Math.sin(T * 1.9 + s); yq(-s * (open + 0.12)); break; }
        case "tail1": case "tail2": case "tail3": yq(Math.sin(T * (2.2 + speed * 0.6) - (b.name === "tail1" ? 0 : b.name === "tail2" ? 0.8 : 1.6)) * (0.16 + 0.02 * speed) + clamp(this.spin * 0.06, -0.4, 0.4)), z(0.12 * Math.sin(T * 1.3) - 0.1 * run + jit(9)); break;
        case "rear": if (tuck) x(waddle(2)); break;
        case "sac": z(Math.sin(T * 2.1) * 0.04 - af * 0.4); break;
      }
      S[i] = b.name === "chest" ? 1 + 0.022 * breathe * (1 + this.hurt) : b.name === "sac" ? 1 + 0.07 * Math.sin(T * 2.4) + (at?.kind === "off" ? 0.25 * w : 0) : 1;
    }
    // ---- legs reach for their feet ----
    for (let k = 0; k < legs.length; k++) {
      const l = legs[k], f = this.feet[k];
      if (!((this.show >> (4 + k)) & 1)) { this.hang(l, k); continue; }
      const toe = this.own(v1.copy(f.at)); toe.y += l.toe.y;
      const strikeUp = at && this.body === "hound" && k < 2 && at.t > 0.2 && at.t < 0.7 ? w : 0;
      if (strikeUp) toe.x += 0.45 * strikeUp, (toe.y += 0.3 * strikeUp);
      const curl = f.lift * 0.7 + (f.down && moving ? 0.25 : 0);
      this.reach(l, k, toe, curl, detail);
    }
    this.arms(dt, at, w, air, eat, stun, op, jit);
  }

  /** Bend a leg so that its toe is at `toe` (own frame); `curl` lifts the heel. */
  reach(l, k, toe, curl) {
    const P = this.P, R = this.R, [b1, b2, b3] = l.b, up = l.from;
    P[b1].subVectors(l.A, this.r.at[up]).applyQuaternion(R[up]).add(P[up]);
    const foot = v2.copy(l.foot).applyAxisAngle(Z, -curl), ankle = v3.copy(toe).add(foot);
    this.bend(l, P[b1], ankle, R[up], b1, b2);
    P[b3].copy(P[b2]).add(v2.subVectors(l.C, l.B).applyQuaternion(R[b2]));
    // The foot aims from where the ankle truly is to the toe
    const want = v2.subVectors(toe, P[b3]), was = v1.copy(l.foot).negate();
    R[b3].setFromUnitVectors(v4.copy(was).normalize(), v5.copy(want).normalize());
  }
  /** Two bones from `a` toward `c`, bending the way they were built to. */
  bend(l, a, c, qUp, b1, b2) {
    const d = new V().subVectors(c, a), len = clamp(d.length(), Math.abs(l.l1 - l.l2) + 0.02, (l.l1 + l.l2) * 0.995);
    d.normalize();
    const pole = new V().copy(l.pole).applyQuaternion(qUp);
    if (l.toe) pole.set(l.pole.x, l.pole.y * 0.3, l.pole.z + d.z * 0.2);
    pole.addScaledVector(d, -pole.dot(d)).normalize();
    const x = (l.l1 * l.l1 - l.l2 * l.l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l.l1 * l.l1 - x * x));
    const knee = new V().copy(a).addScaledVector(d, x).addScaledVector(pole, h), end = new V().copy(a).addScaledVector(d, len);
    this.P[b2].copy(knee);
    this.R[b1].copy(frame(new V().subVectors(knee, a), pole, q1)).multiply(l.i1);
    this.R[b2].copy(frame(new V().subVectors(end, knee), pole, q1)).multiply(l.i2);
  }
  /** Bones of a limb that is not there still need a place: the stump follows the trunk. */
  hang(l) {
    let up = l.from;
    for (const b of l.b) this.P[b].subVectors(this.r.at[b], this.r.at[up]).applyQuaternion(this.R[up]).add(this.P[up]), this.R[b].copy(this.R[up]), (up = b);
  }

  arms(dt, at, w, air, eat, stun, op, jit) {
    const r = this.r, P = this.P, R = this.R, out = [0, 0, 0, 0, 0, 0];
    this.gunOnly = false;
    for (let k = 0; k < r.arms.length; k++) {
      const l = r.arms[k], h = this.hands[k], up = l.from, s = l.side, slot = s > 0 ? 0 : 1, held = this.weapons[slot], T = this.time;
      if (!((this.show >> l.part) & 1)) { this.hang(l); continue; }
      const len = l.l1 + l.l2, swingArm = Math.sin(this.phase * Math.PI * 2 + (s > 0 ? 0 : Math.PI)) * Math.min(1, this.speed / 4);
      const g = v1.copy(l.H); let hp = 0, hy = 0, hr = 0, stiff = 14;
      const gun = held && held.kind !== "cleaver";
      g.x += swingArm * 0.18 * len + 0.03 * Math.sin(T * 1.6 + k), (g.y += 0.02 * Math.sin(T * 1.9 + k * 2) * len + Math.abs(swingArm) * 0.05);
      if (this.body === "brute") g.y += 0.12, g.x += 0.1;
      if (this.body === "stalker") hp = 0.35 + 0.1 * Math.sin(T * 1.4 + k), (g.y += 0.1);
      if (gun) {
        const c = r.at[r.idx.chest];
        g.set(c.x + len * 0.62 - this.recoil[slot] * 0.16 * len, c.y + 0.02 * len + this.look.z * 0.4 * len, s * len * 0.2 + this.look.y * len * 0.35);
        hp = this.look.z + this.recoil[slot] * 0.35, (hy = -this.look.y * 0.8), (stiff = 22);
        if (this.speed > 3 && !this.lookAt) hp -= 0.4;
      }
      const mine = at && (at.kind === "main" ? s > 0 : at.kind === "off" ? s < 0 : false), both = at && this.body === "brute" && at.flip && at.kind !== "bite";
      if ((mine || both) && !gun) {
        const t = at.t, c = r.at[r.idx.chest];
        // forward, up, out (in arm lengths from the shoulder), then hand pitch, yaw, roll
        const K = held?.kind === "cleaver" ? [[0, 0.3, -0.5, 0.2, 0, 0, 0], [0.32, -0.25, 0.62, 0.35, 1.9, 0, 0.3], [0.5, 0.88, -0.15, -0.35, -0.5, 0, -0.4], [0.68, 0.6, -0.62, -0.4, -1.1, 0, -0.5], [1, 0.3, -0.5, 0.2, 0, 0, 0]]
          : this.body === "stalker" ? (at.flip ? [[0, 0.3, -0.5, 0.1, 0.2, 0, 0], [0.32, -0.1, 0.3, 0.75, 0.9, -0.9 * s, 1.2 * s], [0.5, 0.85, 0.0, 0, 0.15, 0.2 * s, 1.35 * s], [0.68, 0.55, -0.2, -0.7, 0, 1.3 * s, 1.3 * s], [1, 0.3, -0.5, 0.1, 0.2, 0, 0]]
            : [[0, 0.3, -0.5, 0.1, 0.2, 0, 0], [0.34, -0.05, 0.85, 0.2, 2.1, 0, 0], [0.5, 0.9, 0.2, -0.1, 0.2, 0, 0], [0.66, 0.75, -0.6, -0.2, -0.5, 0, 0], [1, 0.3, -0.5, 0.1, 0.2, 0, 0]])
          : this.body === "brute" ? (at.flip ? [[0, 0.2, -0.7, 0.2, 0, 0, 0], [0.38, 0.15, 0.95, -0.05, 1.4, 0, 0], [0.54, 0.75, -0.7, -0.45, -0.6, 0, 0], [0.72, 0.7, -0.85, -0.45, -0.7, 0, 0], [1, 0.2, -0.7, 0.2, 0, 0, 0]]
            : [[0, 0.2, -0.7, 0.2, 0, 0, 0], [0.34, -0.45, -0.1, 0.75, 0, 0, 0], [0.52, 0.95, 0.0, -0.5, 0, 0, 0], [0.68, 0.6, -0.1, -0.95, 0, 0, 0], [1, 0.2, -0.7, 0.2, 0, 0, 0]])
          : [[0, 0.3, -0.55, 0.1, 0, 0, 0], [0.32, -0.2, 0.35, 0.6, 1, 0, 0], [0.5, 0.95, 0.05, -0.2, 0, 0, 0], [0.7, 0.6, -0.5, -0.5, -0.7, 0, 0], [1, 0.3, -0.55, 0.1, 0, 0, 0]];
        curve(t, K, out);
        g.set(l.A.x + out[0] * len, l.A.y + out[1] * len, l.A.z + out[2] * len * s), (hp = out[3]), (hy = out[4]), (hr = out[5]), (stiff = 60);
      }
      if (air) g.set(l.A.x + 0.4 * len * Math.sin(T * 7 + k), l.A.y + 0.4 * len, l.A.z + 0.7 * len * s);
      if (eat && !gun) g.lerp(v2.set(l.H.x + 0.35 * len, 0.35 * r.height + 0.1 * Math.sin(T * 13 + k), s * 0.18 * len), eat), (hp -= eat * 0.5);
      if (stun) g.lerp(v2.set(l.H.x, l.A.y - len * 0.93, l.H.z), stun);
      if (op) g.lerp(v2.set(l.A.x - 0.1 * len, l.A.y - 0.75 * len, l.A.z + 0.55 * len * s), op), (g.x += Math.sin(T * 60 + k) * 0.01);
      g.x += jit(20 + k, 11) * 0.8, (g.y += jit(22 + k, 11) * 0.8);
      if (this.flinch > 0) g.y += this.flinch * 0.25 * len;
      const e = 1 - Math.exp(-dt * stiff);
      h.at.lerp(g, e);
      // The shoulder moves with the chest; the hand's goal does too
      P[l.b[0]].subVectors(l.A, r.at[up]).applyQuaternion(R[up]).add(P[up]);
      const goal = v3.subVectors(h.at, r.at[up]).applyQuaternion(R[up]).add(P[up]);
      this.bend(l, P[l.b[0]], goal, R[up], l.b[0], l.b[1]);
      P[l.b[2]].copy(P[l.b[1]]).add(v2.subVectors(l.C, l.B).applyQuaternion(R[l.b[1]]));
      q2.setFromAxisAngle(Y, hy).multiply(q1.setFromAxisAngle(Z, hp)).multiply(q1.setFromAxisAngle(X, hr));
      h.q.slerp(q2, e), R[l.b[2]].copy(R[up]).multiply(h.q);
    }
  }

  // ---- dead ----
  lie(dt, place) {
    const d = this.dead, r = this.r, P = this.P, R = this.R, sit = U.uSoft.value && TUCK[this.body]; // ducklings do not fall over, they sit down
    d.t += dt;
    if (d.still > 0.6 && !d.moved) return this.wear();
    d.moved = false;
    if (this.drag) this.pos.x += (this.drag.x - this.pos.x) * Math.min(1, dt * 6), this.pos.z += (this.drag.z - this.pos.z) * Math.min(1, dt * 6);
    d.push.multiplyScalar(Math.exp(-dt * 3.5));
    const nx = this.pos.x + d.push.x * dt, nz = this.pos.z + d.push.z * dt;
    if (!place.blocked(nx, nz)) this.pos.x = nx, (this.pos.z = nz);
    const floor = place.floorAt(this.pos.x, this.pos.z);
    this.vy = (this.vy ?? 0) - 20 * dt, (this.pos.y += this.vy * dt);
    if (this.pos.y < floor) this.pos.y = floor, (this.vy = 0);
    const f = smooth(clamp(d.t / 0.62, 0, 1)), thick = { hound: 0.2, brute: 0.52, stalker: 0.15, crawler: 0.33, wretch: 0.16 }[this.body] * (sit ? 0.85 : 1);
    const bounce = Math.exp(-d.t * 5) * Math.sin(clamp(d.t - 0.5, 0, 9) * 16) * 0.05;
    // The knees give, then the whole of it goes over
    P[0].copy(r.at[0]), (P[0].y += (thick - P[0].y) * f + bounce);
    const over = sit ? 0.12 : this.body === "crawler" ? Math.PI * 0.94 : this.body === "brute" ? 0.35 : d.lie, face = this.body === "brute" ? -1.42 : r.legs.length === 2 ? -0.75 : -0.12;
    R[0].setFromAxisAngle(Y, d.spinTo * f).multiply(q1.setFromAxisAngle(X, d.side * over * f)).multiply(q2.setFromAxisAngle(Z, face * f));
    for (let i = 1; i < P.length; i++) {
      const b = r.bones[i], p = b.parent;
      if (/^((f|h|l\d)[LR][123]|(arm|hand).*)$/.test(b.name)) continue;
      P[i].subVectors(r.at[i], r.at[p]).applyQuaternion(R[p]).add(P[p]);
      const h = hash(this.id, i, 5) - 0.5, loose = b.name.startsWith("tail") ? 0.9 : b.name === "head" ? 0.8 : b.name.startsWith("neck") ? 0.7 : 0.25;
      R[i].copy(R[p]).multiply(q1.setFromAxisAngle(Z, h * loose * f - (b.name === "head" ? 0.25 * f : 0))).multiply(q1.setFromAxisAngle(Y, (hash(this.id, i, 6) - 0.5) * loose * f)), (this.S[i] = 1);
      // No part of the trunk under the floor
      if (P[i].y < 0.07) P[i].y = 0.07;
    }
    let move = 0;
    [...r.legs, ...r.arms].forEach((l, k) => {
      const part = k < r.legs.length ? 4 + k : l.part;
      if (!((this.show >> part) & 1)) return this.hang(l);
      if (sit && l.toe) { // its feet stick out in front of it
        q1.setFromAxisAngle(Y, d.spinTo * f), this.hang(l), P[l.b[2]].set(sit[k][0] + 0.12 * f - r.at[0].x, l.C.y, sit[k][1] * (1 + 0.35 * f)).applyQuaternion(q1).add(v1.set(P[0].x, 0, P[0].z)), R[l.b[2]].copy(q1); return;
      }
      const up = l.from, a = P[l.b[0]].subVectors(l.A, r.at[up]).applyQuaternion(R[up]).add(P[up]), z = this.limp[k], end = l.toe ?? l.H, max = (l.l1 + l.l2) * 0.93;
      if (!z.set) z.p.copy(k < r.legs.length ? this.own(v1.copy(this.feet[k].at)) : P[l.b[2]]), z.o.copy(z.p), (z.set = true), (z.o.x += (hash(this.id, k, 9) - 0.5) * 0.06), (z.o.z += (hash(this.id, k, 10) - 0.5) * 0.08);
      const vx = (z.p.x - z.o.x) * 0.94, vy = (z.p.y - z.o.y) * 0.96, vz = (z.p.z - z.o.z) * 0.94;
      z.o.copy(z.p), z.p.set(z.p.x + vx, z.p.y + vy - 14 * dt * dt, z.p.z + vz);
      const g = v2.subVectors(z.p, a), len = g.length();
      if (len > max) z.p.copy(a).addScaledVector(g, max / len);
      if (len < max * 0.45) z.p.copy(a).addScaledVector(g, (max * 0.45) / Math.max(len, 0.01));
      if (z.p.y < 0.05) z.p.y = 0.05, z.o.x += (z.p.x - z.o.x) * 0.5, z.o.z += (z.p.z - z.o.z) * 0.5;
      move += Math.abs(vx) + Math.abs(vy) + Math.abs(vz);
      this.bend(l, a, z.p, R[up], l.b[0], l.b[1]);
      const e = P[l.b[1]]; if (e.y < 0.06) e.y = 0.06;
      P[l.b[2]].copy(P[l.b[1]]).add(v2.subVectors(l.C, l.B).applyQuaternion(R[l.b[1]])), R[l.b[2]].copy(R[l.b[1]]);
      if (P[l.b[2]].y < 0.05) P[l.b[2]].y = 0.05;
    });
    d.still = move < 0.004 * this.limp.length && d.t > 1 && this.vy === 0 ? d.still + dt : 0;
    // Nerves still firing
    if (d.t < 4 && d.how !== "crusher" && hash(this.id, Math.floor(d.t * 7), 4) < 0.18 * (1 - d.t / 4)) { const z = this.limp[Math.floor(hash(this.id, Math.floor(d.t * 7), 8) * this.limp.length)]; if (z?.set) z.o.y -= 0.02, (z.o.x += 0.012); }
    this.jaw = Math.max(this.jaw, 0.6);
    this.hurt = Math.min(1, this.hurt + dt * 0.4), this.bloody = Math.max(this.bloody, 0.35);
    this.wear();
  }

  /** Hand the pose and the wounds to the skin. */
  wear() {
    const u = this.mat.uniforms, B = u.uB.value, P = this.P, R = this.R, S = this.S, at = this.r.at;
    for (let i = 0; i < P.length; i++) {
      const q = R[i], p = P[i], s = S[i], o = i * 12, a = at[i];
      const x2 = q.x + q.x, y2 = q.y + q.y, z2 = q.z + q.z, xx = q.x * x2, xy = q.x * y2, xz = q.x * z2, yy = q.y * y2, yz = q.y * z2, zz = q.z * z2, wx = q.w * x2, wy = q.w * y2, wz = q.w * z2;
      const a0 = (1 - yy - zz) * s, a1 = (xy - wz) * s, a2 = (xz + wy) * s, b0 = (xy + wz) * s, b1 = (1 - xx - zz) * s, b2 = (yz - wx) * s, c0 = (xz - wy) * s, c1 = (yz + wx) * s, c2 = (1 - xx - yy) * s;
      B[o] = a0, B[o + 1] = a1, B[o + 2] = a2, B[o + 3] = p.x - a0 * a.x - a1 * a.y - a2 * a.z;
      B[o + 4] = b0, B[o + 5] = b1, B[o + 6] = b2, B[o + 7] = p.y - b0 * a.x - b1 * a.y - b2 * a.z;
      B[o + 8] = c0, B[o + 9] = c1, B[o + 10] = c2, B[o + 11] = p.z - c0 * a.x - c1 * a.y - c2 * a.z;
    }
    const s = this.size, c = Math.cos(this.a) * s, n = Math.sin(this.a) * s;
    this.mesh.matrix.set(c, 0, -n, this.pos.x, 0, s, 0, this.pos.y, n, 0, c, this.pos.z, 0, 0, 0, 1), this.mesh.matrixWorldNeedsUpdate = true;
    u.uShow.value = this.show, u.uHarm.value.set(this.hurt, this.bloody, this.burnt ?? 0, this.melt ?? 0);
    u.uGhost.value += (this.ghost - u.uGhost.value) * 0.18, u.uBrand.value.w = this.dead ? 0 : 1;
    const blink = Math.sin(this.time * 0.7 + this.id * 3) > 0.985 ? 0.1 : 1;
    u.uGlow.value += ((this.dead ? 0 : blink * (this.attack ? 1.5 : 1)) - u.uGlow.value) * 0.25, u.uOpen.value = (this.op ?? 0) * (0.7 + 0.3 * Math.sin(this.time * 31));
    for (const k of [0, 1]) {
      const h = this.weapons[k];
      if (!h) continue;
      const arm = this.r.arms.find((a) => (a.side > 0 ? 0 : 1) === k);
      if (!arm) continue;
      const i = arm.b[2], g = { brute: [0.2, -0.24, 0], stalker: [0.1, 0.02, 0], wretch: [0.075, -0.045, 0] }[this.body] ?? [0, 0, 0], big = this.body === "brute" ? 1.75 : 1.1;
      v1.set(...g).applyQuaternion(R[i]).add(P[i]);
      m1.compose(v1, R[i], v2.setScalar(big)), h.mesh.matrix.multiplyMatrices(this.mesh.matrix, m1), h.mesh.matrixWorldNeedsUpdate = true;
    }
  }
  /** Where the muzzle of a held weapon is, in the world. */
  muzzle(slot, out = new V()) { const h = this.weapons[slot]; if (!h) return this.joint("head", out); return out.set({ nailgun: 0.7, scatter: 0.72, lance: 1.5, mortar: 0.55, cleaver: 0.7 }[h.kind] ?? 0.5, 0.13, 0).applyMatrix4(h.mesh.matrix); }
  near(lod) { if (lod !== this.lod) this.lod = lod, (this.mesh.geometry = this.geos[lod]); }
  free() { const k = this.mat; solidDrop(k), k.shade.dispose(), k.dispose(); }
}
import { solid, U } from "./glsl.js";
import { TUCK } from "./soft.js";
function solidDrop(m) { const i = solid.indexOf(m); if (i > 0) solid.splice(i, 1); }
