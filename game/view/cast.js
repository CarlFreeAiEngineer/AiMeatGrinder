// Everybody on the stage: follows the server's news a moment late, so that all movement is smooth,
// and turns each thing that happened into something to see and hear.
import * as THREE from "./lib/three.js";
import { Creature, rigOf } from "./creature.js";
import { K } from "./effects.js";
import { skinMaterial } from "./flesh.js";
import { surface, U } from "./glsl.js";
import { L } from "./mesh.js";

const V = THREE.Vector3, rnd = Math.random, r2 = (a) => (rnd() - 0.5) * 2 * a;
const v1 = new V(), v2 = new V(), v3 = new V(), UP = new V(0, 1, 0), q0 = new THREE.Quaternion();
const LATE = 2.7; // ticks behind the newest news: 135 ms
const wrap = (a) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
const WEAPONS = new Set(["cleaver", "nailgun", "scatter", "lance", "mortar"]);
export const GRISLY = new Set(["crusher", "mortar", "grinder", "saw"]);

export class Cast {
  constructor(scene, place, fx, geos) {
    this.scene = scene, this.place = place, this.fx = fx, this.geos = geos;
    this.group = new THREE.Group(), scene.add(this.group);
    this.all = new Map(), this.dead = [], this.loose = [], this.items = new Map(), this.tracks = new Map(), this.queue = [];
    this.iron = surface({ wet: 0.35 });
    this.clock = null, this.tick = 0, this.lag = 0, this.slow = 1, this.news = [], this.heat = [], this.on = {};
    this.lodAt = [9, 22], this.most = 60;
  }
  hello(m) {
    for (const c of [...this.all.values()]) this.remove(c);
    for (const i of [...this.items.values()]) this.dropItem(i.id, true);
    for (const l of this.loose.splice(0)) this.sweep(l);
    for (const d of this.dead.splice(0)) this.group.remove(d.mesh), d.free();
    this.tracks.clear(), (this.queue = []), (this.clock = null);
    for (const c of m.creatures) this.enter(c);
    for (const i of m.items) this.item(i);
  }
  enter(info) {
    if (this.all.has(info.id) || !this.geos[info.body]) return this.all.get(info.id);
    const c = new Creature(info, this.geos[info.body]);
    c.onStep = (p, speed) => this.footstep(c, p, speed);
    this.all.set(info.id, c), this.group.add(c.mesh), this.hold(c, info.held);
    this.tracks.set(info.id, [[this.tick, info.x, info.y, info.z, info.a, info.state ?? 0, info.hp ?? 100]]);
    return c;
  }
  /** Somebody's creature drops in: a shaft of its light, for everyone to see. */
  arrive(c) {
    if (!c.brand) return;
    const p = c.pos, b = c.brand.c.map((x) => x * 5), fx = this.fx; c.entered = U.uTime.value;
    fx.put(K.beam, p.x, p.y, p.z, 0, this.place.ceilAt(p.x, p.z) - p.y, 0, 1.6, 0.5, 0.2, b), fx.put(K.ring, p.x, p.y + 0.4, p.z, 0, 0, 0, 0.6, 0.3, 3.4, b), fx.lamp(v1.copy(p).setY(p.y + 1.2), c.brand.c.map((x) => x * 12), 10, 1.4);
    fx.sparks(v1, UP, 24, 6, b), fx.quake(p, 0.4), fx.sounds?.at("crush", p, { gain: 0.8 }), fx.sounds?.cry(c, 1.6), this.on.arrive?.(c);
  }
  remove(c) { this.all.delete(c.id), this.tracks.delete(c.id), this.hold(c, null), this.group.remove(c.mesh), c.free(); }
  hold(c, held) {
    c.info.held = held;
    for (const k of [0, 1]) {
      const kind = held?.[k ? "off" : "main"]?.kind, has = c.weapons[k];
      if (has?.kind === kind) continue;
      if (has) this.group.remove(has.mesh), (c.weapons[k] = null);
      if (kind && WEAPONS.has(kind)) { const m = new THREE.Mesh(this.place.kit[kind], this.iron); m.matrixAutoUpdate = false, (m.frustumCulled = false), (m.shade = SHADE), this.group.add(m), (c.weapons[k] = { kind, mesh: m }); }
    }
  }

  // ---- news ----
  snap(m, now) {
    const off = m.k - now * 20;
    if (this.clock === null) this.clock = off; else this.clock += (off - this.clock) * (off > this.clock ? 0.2 : 0.03);
    this.newest = m.k;
    for (const r of m.c) { const t = this.tracks.get(r[0]); if (t) t.push([m.k, r[1], r[2], r[3], r[4], r[5], r[6]]), t.length > 40 && t.shift(); }
    if (m.m?.length) this.queue.push([m.k, { e: "movers", m: m.m }]);
    if (m.i) this.queue.push([m.k, { e: "moved", i: m.i }]);
  }
  events(list) { for (const e of list) { if (e.e === "spawn") { if (!this.all.has(e.c.id)) this.enter(e.c), (this.all.get(e.c.id).fresh = 1), this.arrive(this.all.get(e.c.id)); } else this.queue.push([this.newest ?? 0, e]); } }

  at(id) {
    const t = this.tracks.get(id); if (!t || !t.length) return null;
    const T = this.tick; let k = t.length - 1;
    while (k > 0 && t[k][0] > T) k--;
    const a = t[k], b = t[k + 1];
    if (!b) return { x: a[1], y: a[2], z: a[3], a: a[4], state: a[5], hp: a[6] };
    const f = Math.max(0, Math.min(1, (T - a[0]) / (b[0] - a[0])));
    if (Math.hypot(b[1] - a[1], b[2] - a[2]) > 4) return { x: a[1], y: a[2], z: a[3], a: a[4], state: a[5], hp: a[6] };
    return { x: a[1] + (b[1] - a[1]) * f, y: a[2] + (b[2] - a[2]) * f, z: a[3] + (b[3] - a[3]) * f, a: a[4] + wrap(b[4] - a[4]) * f, state: f > 0.5 ? b[5] : a[5], hp: a[6] };
  }

  happen(e) {
    const fx = this.fx, c = this.all.get(e.id);
    switch (e.e) {
      case "movers": return this.place.told(e.m);
      case "moved": for (const [id, x, y, z] of e.i) { const i = this.items.get(id); if (i) i.to.set(x, z, y), i.body && (i.body.drag = i.to, i.body.dead && (i.body.dead.moved = true)), i.loose && (i.loose.to = i.to); } return;
      case "hit": return c && this.hit(e, c);
      case "limb": if (c) this.limb(e, c); if (e.item) this.item(e.item); return; // it lies there even if nobody saw it come off
      case "die": return c && this.die(e, c);
      case "shot": return this.shot(e);
      case "item": return e.gone ? this.dropItem(e.id) : this.item(e.item);
      case "parts": if (c) c.parts(e.parts), (c.info.energy = e.energy), this.hold(c, e.held); return;
      case "thought": if (c) c.info.thought = e.text, (c.info.saidAt = U.uTime.value), this.on.thought?.(c); return;
      case "marks": if (c) c.info.marks = e.marks, (c.info.path = e.path); return;
      case "surgery": if (c) { fx.lamp(c.joint("head"), [4, 9, 12], 7, 2), (fx.sounds?.at("drill", c.pos)); } return;
      case "map": this.trap(e); return;
      case "noise": this.noise(e); return;
    }
  }
  warm(x, z, much) { if (this.place.blocked(x, z)) return; this.heat.push({ x, z, t: U.uTime.value, much }); if (this.heat.length > 120) this.heat.shift(); }

  hit(e, c) {
    const by = this.all.get(e.by), p = v1.set(e.x, e.z, e.y), head = e.part === "head" ? "head" : c.r.idx.chest !== undefined ? "chest" : "root";
    c.joint(e.part === "armL" && c.r.idx.armL2 ? "armL2" : e.part === "armR" && c.r.idx.armR2 ? "armR2" : head, p);
    const d = v2.set(1, 0, 0);
    if (by) d.subVectors(c.pos, by.pos).setY(0).normalize(), (by.foe = c.id), (c.foe = by.id); else d.set(r2(1), 0.4, r2(1)).normalize();
    p.addScaledVector(d, -0.1);
    c.hit(d.x, d.z, e.dmg), (c.struck = U.uTime.value), (c.pain = Math.min(1, (c.pain ?? 0) + e.dmg / 40)), (c.painDir = d.clone());
    const shell = c.body === "crawler" || (c.body === "brute" && e.dmg < 12);
    if (e.how !== "acid") fx_bleed(this.fx, p, v3.copy(d).setY(0.35), Math.min(2.4, 0.35 + e.dmg / 22));
    if (shell) this.fx.sparks(p, v3.copy(d).negate(), 8);
    if (e.dmg > 25) this.fx.quake(p, 0.25);
    this.fx.sounds?.at(e.dmg > 18 ? "crunch" : "slap", p), rnd() < 0.3 && this.fx.sounds?.cry(c, 0.7), this.warm(e.x, e.y, e.dmg / 30);
    this.on.hit?.(e, c, by);
  }
  limb(e, c) {
    const part = c.lose(e.part === "legs" ? "leg" : e.part);
    if (part < 0) return;
    const l = this.cut(c, part, v1.set(e.vx ?? 0, e.vz ?? 3, e.vy ?? 0));
    if (e.item) l.item = e.item.id, this.item(e.item); // which finds the part just cut, and ties the two together
    this.on.limb?.(e, c), this.fx.sounds?.at("tear", c.pos), this.fx.sounds?.cry(c, 1), this.warm(e.x, e.y, 1);
  }
  /** Turn a part of a creature into a thing of its own. */
  cut(c, part, vel) {
    const r = c.r, bone = part === 1 ? r.idx.head : part >= 4 ? r.legs[part - 4].b[0] : r.arms.find((a) => a.part === part).b[0], end = part >= 4 ? r.legs[part - 4].b[2] : part === 1 ? bone : r.arms.find((a) => a.part === part).b[2];
    const l = this.loosePart(c.body, part, c.mat.uniforms), mid = new V().addVectors(c.P[bone], c.P[end]).multiplyScalar(0.5);
    l.mat.uniforms.uB.value.set(c.mat.uniforms.uB.value);
    l.pivot = mid, (l.size = c.size), l.q.setFromAxisAngle(UP, -c.a), c.world(l.p.copy(mid).multiplyScalar(c.size)), l.v.copy(vel).addScaledVector(c.vel, 0.5), l.w.set(r2(7), r2(7), r2(7)), (l.r = c.body === "brute" ? 0.16 : 0.07);
    const hurtAt = c.world(v1.copy(c.P[bone]).multiplyScalar(c.size));
    const o = v2.copy(vel).normalize(); this.fx.bleed(hurtAt, o, 2.2), this.fx.bleed(hurtAt, v3.set(r2(1), 0.8, r2(1)), 1.6);
    for (let k = 0; k < 4; k++) this.fx.gib(hurtAt, v3.set(r2(3), 1 + rnd() * 3, r2(3)).add(vel), 0.05 + rnd() * 0.06);
    (c.stumps ??= []).push({ bone, t: 0, next: 0 });
    return l;
  }
  loosePart(body, part, like) {
    const r = rigOf(body), mat = skinMaterial(r.bones.length), u = mat.uniforms;
    for (let i = 0; i < r.bones.length; i++) u.uB.value.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], i * 12);
    if (like) for (const k of ["uLay", "uTint", "uTint2", "uPlushA", "uPlushB", "uPlushC", "uEye", "uVent"]) u[k].value.copy(like[k].value);
    else u.uLay.value.set(...r.layers.map((x) => L[x]));
    u.uSeed.value = like?.uSeed.value ?? 1, u.uScale.value = like?.uScale.value ?? 1, u.uGroups.value = like?.uGroups.value ?? 0xffff, u.uGlow.value = 0;
    u.uShow.value = 1 << part, u.uLoose.value = part, u.uHarm.value.set(0.4, 0.5, 0, 0);
    const mesh = new THREE.Mesh(this.geos[body][1], mat);
    mesh.matrixAutoUpdate = false, (mesh.frustumCulled = false), (mesh.shade = mat.shade), this.group.add(mesh);
    const at = r.at[part === 1 ? r.idx.head : part >= 4 ? r.legs[part - 4].b[1] : r.arms.find((a) => a.part === part)?.b[1] ?? 0];
    const l = { mesh, mat, body, part, p: new V(), q: new THREE.Quaternion(), v: new V(), w: new V(), pivot: at.clone(), size: 1, t: 0, still: false, r: 0.1, drip: 0, item: 0 };
    this.loose.push(l);
    return l;
  }
  sweep(l) { this.group.remove(l.mesh), l.mat.shade.dispose(), l.mat.dispose(), drop(l.mat); }

  die(e, c) {
    const by = this.all.get(e.by), how = e.how, d = new V();
    if (by) d.subVectors(c.pos, by.pos).setY(0).normalize(), (by.info.kills += e.idle ? 0 : 1); else d.set(r2(1), 0, r2(1)).normalize();
    this.all.delete(c.id), this.tracks.delete(c.id), this.hold(c, null);
    const mid = c.middle.clone(), big = c.body === "brute" ? 1.7 : 1;
    const power = { mortar: 7, scatter: 5, lance: 4, fist: 5, pounce: 3 }[how] ?? 1.8;
    c.die(how, d, power), (c.leaves = U.uTime.value + 50), this.dead.push(c), (c.how = how);
    if (how === "grinder") { c.gulp = 0, this.fx.burst(mid, 1.2 * big), this.fx.quake(mid, 0.8), this.fx.lamp(v1.copy(mid), [16, 4, 1], 12, 0.6), this.fx.sounds?.at("grind", mid); }
    else if (how === "trapdoor") c.gulp = -1;
    else if (how === "crusher" || how === "door") { this.fx.burst(mid, 1.5 * big), (c.flat = 1), this.fx.splat(mid.x, mid.z, 2.4 * big, 1, 0); }
    else if (GRISLY.has(how) || (how === "scatter" && rnd() < 0.6)) {
      this.fx.burst(mid, 1.1 * big);
      for (let p = c.r.legs.length + 3; p > 0; p--) if ((c.show >> p) & 1 && rnd() < (how === "mortar" ? 0.6 : 0.4)) { c.show &= ~(1 << p), this.cut(c, p, v1.set(d.x * 3 + r2(4), 2 + rnd() * 4, d.z * 3 + r2(4)).clone()); }
      if (how === "mortar") c.burnt = 0.5;
    } else if (how === "fire") c.burnt = 1, this.fx.smoke(mid, 8, 1.2, [0.15, 0.13, 0.12], 0.6);
    else if (how === "acid") c.melting = true;
    else { this.fx.bleed(mid, d.setY(0.4), 2.6 * big); for (let k = 0; k < 5 * big; k++) this.fx.gib(mid, v1.set(d.x * 2 + r2(2), 1 + rnd() * 3, d.z * 2 + r2(2)), 0.05 + rnd() * 0.07); }
    if (U.uSoft.value) this.fx.flutter(mid, 16 * big, 0.45 * big);
    this.fx.sounds?.cry(c, 1.4), this.fx.sounds?.at("splat", mid), this.warm(e.x, e.y, 2.5);
    this.on.die?.(e, c, by);
  }

  shot(e) {
    const by = this.all.get(e.by), a = new V(e.x, e.z, e.y), b = new V(e.tx, e.tz ?? e.z, e.ty), fx = this.fx, T = U.uTime;
    if (by) {
      const slot = by.weapons[0]?.kind === e.kind ? 0 : by.weapons[1]?.kind === e.kind ? 1 : -1;
      if (slot >= 0) by.fire(slot), by.muzzle(slot, a), (by.gunOnly = true); else if (e.kind === "spit") by.joint("head", a);
    }
    const d = v2.subVectors(b, a), len = d.length() || 1; d.divideScalar(len);
    if (this.fx.far(a) && this.fx.far(b)) return this.fx.sounds?.at(e.kind, a);
    if (e.kind === "nailgun") {
      const s = 46, t = Math.min(1.2, len / s);
      fx.put(K.bolt, a.x, a.y, a.z, d.x * s, d.y * s, d.z * s, t, 0.022, 0.022, [9, 5, 2.2]), fx.put(K.flash, a.x, a.y, a.z, 0, 0, 0, 0.05, 0.3, 0.2, [9, 6, 3]), fx.lamp(a, [7, 4, 1.5], 6, 0.06);
      setTimeout(() => fx.sparks(b, v3.copy(d).negate(), 7, [6, 3.4, 1.2], 4), t * 1000);
    } else if (e.kind === "scatter") {
      fx.put(K.flash, a.x + d.x * 0.2, a.y, a.z + d.z * 0.2, 0, 0, 0, 0.09, 1.1, 0.7, [16, 9, 3.5]), fx.lamp(a, [24, 12, 4], 11, 0.13), fx.smoke(a, 4, 0.7, [0.5, 0.48, 0.45], 0.35), fx.sparks(a, d, 14, [8, 4, 1.2], 9);
      for (let k = 0; k < 8; k++) { const g = v3.copy(d).add(v1.set(r2(0.12), r2(0.08), r2(0.12))).normalize(), l = Math.min(13, len * (0.8 + rnd() * 0.4)); fx.put(K.beam, a.x, a.y, a.z, g.x * l, g.y * l, g.z * l, 0.08, 0.012, 0.012, [5, 3, 1.3]); }
      fx.quake(a, 0.35);
    } else if (e.kind === "lance") {
      fx.put(K.beam, a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, 0.5, 0.1, 0.03, [1.6, 5, 9]), fx.put(K.beam, a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, 0.14, 0.3, 0.1, [3, 7, 11]);
      fx.put(K.flash, a.x, a.y, a.z, 0, 0, 0, 0.12, 1.4, 0.8, [5, 11, 16]), fx.lamp(a, [6, 15, 24], 13, 0.25), fx.lamp(b, [4, 10, 16], 8, 0.2), fx.sparks(b, v3.copy(d).negate(), 24, [2.5, 6, 9], 8), fx.quake(a, 0.4);
      for (let s = 0.6; s < Math.min(len, 24); s += 1.3) fx.put(K.ring, a.x + d.x * s, a.y + d.y * s, a.z + d.z * s, 0, 0, 0, 0.35, 0.08, 0.34, [0.8, 2.2, 3.6], { wait: s * 0.004 });
    } else if (e.kind === "mortar") {
      const t = Math.max(0.3, Math.min(2.2, e.t ?? Math.sqrt(len) * 0.27)), g = 14, vy = (b.y - a.y + 0.5 * g * t * t) / t, vx = (b.x - a.x) / t, vz = (b.z - a.z) / t;
      fx.put(K.bolt, a.x, a.y, a.z, vx, vy, vz, t, 0.09, 0.09, [8, 3, 0.8], { g }), fx.put(K.flash, a.x, a.y, a.z, 0, 0, 0, 0.1, 1, 0.7, [12, 6, 2]), fx.lamp(a, [14, 6, 2], 9, 0.12), fx.smoke(a, 4, 0.8, [0.4, 0.38, 0.36], 0.4);
      for (let q = 0; q < 14; q++) { const s = (q / 14) * t; fx.put(K.smoke, a.x + vx * s, a.y + vy * s - 0.5 * g * s * s, a.z + vz * s, 0, 0.3, 0, 0.9, 0.1, 0.4, [0.5, 0.45, 0.4], { a: 0.4, wait: s }); }
    } else {
      const s = 22, t = Math.min(1.2, len / s);
      for (let k = 0; k < 7; k++) fx.put(K.bolt, a.x + r2(0.1), a.y + r2(0.1), a.z + r2(0.1), d.x * s * (1 - k * 0.03), d.y * s + 0.5, d.z * s * (1 - k * 0.03), t, 0.07 - k * 0.006, 0.05, [1.4, 6, 0.6], { g: 1.2 });
      fx.lamp(a, [2, 8, 1], 5, 0.12), setTimeout(() => { fx.lamp(b, [2, 8, 1], 5, 0.3), fx.smoke(b, 4, 0.8, [0.3, 0.8, 0.15], 0.4); for (let k = 0; k < 12; k++) fx.put(K.bolt, b.x, b.y, b.z, r2(3), rnd() * 3, r2(3), 0.5, 0.025, 0.01, [1, 4.5, 0.4], { g: 10 }); }, t * 1000);
    }
    fx.sounds?.at(e.kind, a), this.warm(e.x, e.y, 0.25);
  }
  noise(e) {
    const p = new V(e.x, this.place.floorAt(e.x, e.y) + 0.2, e.y);
    if (e.kind === "blast") this.fx.blast(p), this.fx.sounds?.at("blast", p), this.warm(e.x, e.y, 1.5);
  }
  trap(e) {
    const w = this.place.map.w, x = (e.i % w) * 2 + 1, z = ((e.i / w) | 0) * 2 + 1;
    this.fx.smoke(v1.set(x, this.place.floorAt(x, z), z), 8, 1.4), this.fx.sounds?.at("crush", v1);
    if (e.tile === "^") this.place.addSpikes(e.i);
    else this.place.changed?.(e.i, e.tile, e.floor);
  }

  // ---- things lying about ----
  item(it) {
    const old = this.items.get(it.id);
    if (old) return void Object.assign(old.info, it);
    const i = { id: it.id, info: it, to: new V(it.x, it.z, it.y), mesh: null, body: null, loose: null };
    this.items.set(it.id, i);
    if (it.kind === "corpse") {
      const d = this.dead.find((c) => c.id === it.of);
      if (d) i.body = d, (d.item = it.id), (d.drag = i.to);
      else if (this.geos[it.body]) {
        const c = new Creature({ id: it.of ?? it.id, body: it.body, x: it.x, y: it.y, z: it.z, a: (it.id * 2.4) % 6, hp: 0, parts: null, kills: 0 }, this.geos[it.body]);
        c.pose(0.016, this.place, false), c.die("claws", null), (c.hurt = 0.7), (c.bloody = 0.6), this.group.add(c.mesh), this.dead.push(c), (c.item = it.id), (i.body = c), (c.drag = i.to);
        this.fx.splat(it.x, it.y, 1, 0.7);
      }
    } else if (it.kind === "part") {
      const l = this.loose.find((q) => q.item === it.id);
      if (l) this.tie(i, l);
      else if (this.geos[it.body]) {
        const part = { head: 1, armL: 2, armR: 3 }[it.part] ?? 4;
        if ((part === 2 || part === 3) && !rigOf(it.body).arms.length) return;
        // The limb event usually comes first; only a late watcher needs this
        const q = this.loosePart(it.body, part, null); q.p.copy(i.to), (q.p.y += 0.3), q.w.set(r2(3), 0, r2(3)), (q.item = it.id), this.tie(i, q);
      }
    } else if (this.place.kit[it.kind]) {
      const m = (i.mesh = new THREE.Mesh(this.place.kit[it.kind], this.iron)); m.shade = SHADE;
      m.position.copy(i.to);
      if (WEAPONS.has(it.kind)) m.rotation.set(Math.PI / 2 - 0.12, 0, (it.id * 1.7) % 6.28), m.scale.setScalar(1.3), (m.position.y += 0.1);
      else m.rotation.y = it.kind === "switch" ? 0 : (it.id * 1.3) % 6.28;
      this.group.add(m);
    }
  }
  tie(i, l) { i.loose = l, (l.item = i.id); }
  dropItem(id, quiet) {
    const i = this.items.get(id); if (!i) return;
    this.items.delete(id);
    if (i.mesh) this.group.remove(i.mesh);
    if (i.body) i.body.leaves = 0;
    if (i.loose) i.loose.leaves = 0;
  }

  footstep(c, p, speed) {
    if (speed < 2 && c.body !== "brute") return;
    if (c.body === "brute") this.fx.quake(p, 0.05 + speed * 0.012);
    if (this.fx.sounds && c.pos.distanceToSquared(this.fx.near) < 400) this.fx.sounds.step(c.body, p, speed);
    // Wet feet leave marks
    if (c.bloody > 0.35 && rnd() < 0.5) this.fx.splat(p.x, p.z, c.body === "brute" ? 0.24 : 0.1, 0.28 * c.bloody, 0, c.a, 1.3);
  }

  // ---- every frame ----
  step(dt, now, camera, focus) {
    const real = dt;
    if (this.clock !== null) {
      // Slow motion falls behind; afterwards the picture runs a little fast until it has caught up
      if (this.slow < 1) this.lag += real * 20 * (1 - this.slow); else if (this.lag > 0) this.lag = Math.max(0, this.lag - real * 20 * 0.22);
      const rate = this.slow < 1 ? this.slow : this.lag > 0 ? 1.22 : 1;
      dt = real * rate;
      this.tick = Math.min((this.newest ?? 0) + 1, now * 20 + this.clock - LATE - this.lag);
    }
    this.dt = dt;
    while (this.queue.length && this.queue[0][0] <= this.tick) { const [, e] = this.queue.shift(); try { this.happen(e); } catch (err) { console.error(e.e, err); } }
    const fx = this.fx, eye = camera.position, list = [], tan = Math.tan((camera.fov * Math.PI) / 360) / Math.tan(0.54);
    for (const c of this.all.values()) {
      let s = this.at(c.id); if (!s) continue;
      if (this.own?.id === c.id) s = this.own.at(s); // the one steered from this screen is where its pilot has it
      const d = Math.hypot(s.x - eye.x, s.z - eye.y, s.y - eye.z) * tan;
      // Look at whom it fights, or whatever it has marked
      const foe = this.all.get(c.foe) ?? null, mark = c.info.marks?.find((m) => m.kind === "target");
      if (foe && foe.pos.distanceToSquared(c.pos) < 200) (c.lookAt ??= new V()).copy(foe.pos), (c.lookAt.y += foe.r.height * 1.4);
      else if (mark) (c.lookAt ??= new V()).set(mark.x, this.place.floorAt(mark.x, mark.y) + 1.2, mark.y); else c.lookAt = null;
      const vis = c === focus || this.place.sees(s.x, s.y) || d < 5;
      c.pain = Math.max(0, (c.pain ?? 0) - real * 2);
      if (!vis && !this.place.all) { c.pos.set(s.x, s.z, s.y), (c.a = s.a), (c.state = s.state), (c.hp = s.hp), (c.mesh.visible = false), (c.hid = true); for (const w of c.weapons) if (w) w.mesh.visible = false; continue; }
      if (c.hid) { c.hid = false; for (const f of c.feet) f.at.set(9999, 0, 0); c.vel.set(0, 0, 0); }
      c.mesh.visible = true; for (const w of c.weapons) if (w) w.mesh.visible = true;
      c.far = d, list.push(c);
      if (c.brand && d < 26) fx.lamps.push({ x: s.x, y: s.z + c.r.height * 1.5 + 0.3, z: s.y, c: c.brand.c.map((x) => x * 1.6), r: 4.5, life: 0, t: 0, power: 1 });
      // Far away, half the frames are enough
      c.due = (c.due ?? 0) + dt;
      if (d > 45 && (this.n + c.id) % 3) { c.pos.set(s.x, s.z, s.y); c.a = s.a; c.wear(); continue; }
      c.step(c.due, s, this.place, d < 20), (c.due = 0);
      if (c.stumps) for (const st of c.stumps) if ((st.t += dt) < 14 && (st.next -= dt) < 0) { st.next = 0.03 + st.t * 0.03; const p = c.world(v1.copy(c.P[st.bone]).multiplyScalar(c.size)), k = Math.max(0.2, 1 - st.t / 7), beat = 0.6 + 0.4 * Math.sin(st.t * 9); fx.put(K.drop, p.x, p.y, p.z, r2(1.4) * k + c.vel.x * 0.5, (0.8 + rnd() * 2) * beat * k, r2(1.4) * k + c.vel.z * 0.5, 0.55, 0.026, 0.014, [0.34, 0.006, 0.008], { g: 13 }); if (rnd() < 0.5) fx.splat(p.x + r2(0.25), p.z + r2(0.25), 0.1 + rnd() * 0.12, 0.4, 0, 0, 1, 0.4); }
      if (c.hurt > 0.6 && rnd() < dt * 3) fx.splat(c.pos.x + r2(0.2), c.pos.z + r2(0.2), 0.08 + rnd() * 0.08, 0.4);
      if (c.state === 5 && rnd() < dt * 9) { const p = c.joint("head", v1); fx.bleed(p, v2.set(r2(1), 0.6, r2(1)), 0.25); }
      if (c.state === 6 && rnd() < dt * 30) { const p = c.joint("head", v1); fx.sparks(p, UP, 3, [3, 6, 9], 4), fx.lamps.push({ x: p.x, y: p.y + 0.3, z: p.z, c: [3, 7, 10], r: 6, life: 0.05, t: 0, power: rnd() + 0.4 }); }
      const g = this.place.floorAt(c.pos.x, c.pos.z), up = Math.max(0, c.pos.y - g);
      if (up < 2.5) { const R = { hound: 0.85, brute: 1.3, stalker: 0.75, crawler: 1.05, wretch: 0.62 }[c.body] * (1 - up * 0.3); fx.contact(c.pos.x, g, c.pos.z, R); if (d < 16) for (let k = 0; k < c.feet.length; k++) if ((c.show >> (4 + k)) & 1 && c.feet[k].lift < 0.3) fx.contact(c.feet[k].at.x, c.feet[k].at.y, c.feet[k].at.z, c.body === "brute" ? 0.42 : 0.2); }
    }
    this.n = (this.n ?? 0) + 1;
    list.sort((a, b) => a.far - b.far);
    list.forEach((c, k) => c.near(k < this.most && (c.far < this.lodAt[0] || c === focus) ? 0 : c.far < this.lodAt[1] ? 1 : 2));
    this.near = list;
    this.stepDead(dt, eye), this.stepLoose(dt), this.stepItems(dt);
  }
  stepDead(dt, eye) {
    for (let k = this.dead.length - 1; k >= 0; k--) {
      const c = this.dead[k], d = c.dead;
      if (c.gulp !== undefined) { // swallowed
        c.gulp += dt;
        const g = this.place.s.grinder;
        if (c.how === "grinder" && g) { const a = Math.atan2(c.pos.z - g.z, c.pos.x - g.x) + dt * 5, r = Math.max(0.2, Math.hypot(c.pos.x - g.x, c.pos.z - g.z) - dt * 2.2); c.pos.x = g.x + Math.cos(a) * r, c.pos.z = g.z + Math.sin(a) * r, (c.a += dt * 6), (c.pos.y -= dt * 2.4); if (rnd() < dt * 14) this.fx.bleed(v1.copy(c.pos).setY(c.pos.y + 0.8), v2.set(r2(1), 1.2, r2(1)), 1); }
        else c.vy = (c.vy ?? 0) - 18 * dt, (c.pos.y += c.vy * dt);
        c.wear();
        if (c.gulp > 1.4) this.dead.splice(k, 1), this.group.remove(c.mesh), c.free();
        continue;
      }
      if (c.melting) c.melt = Math.min(0.62, (c.melt ?? 0) + dt * 0.16), rnd() < dt * 8 && this.fx.smoke(c.pos, 1, 0.9, [0.3, 0.8, 0.15], 0.35);
      const pooled = d.t; c.step(dt, null, this.place);
      if (c.flat) c.mesh.matrix.elements[5] = Math.max(0.22, 1 - d.t * 9) * c.size;
      if (U.uSoft.value) { // not dead: asleep, with a few late butterflies
        if (d.t < 6 && rnd() < dt * 1.6) this.fx.flutter(v1.copy(c.pos).setY(c.pos.y + 0.4), 1, 0.5);
        if (d.t > 1.2 && !c.flat && c.item && (c.snore = (c.snore ?? 0) - dt) < 0 && c.pos.distanceToSquared(eye) < 500) { c.snore = 0.85; const p = c.joint("head", v1); this.fx.put(K.zed, p.x, p.y + 0.35, p.z, 0.12, 0.42, 0.05, 2.6, 0.07, 0.19, [1, 0.97, 1]); }
      }
      if (pooled < (U.uSoft.value ? 7 : 16) && d.t > 0.5 && c.how !== "fire" && c.how !== "acid" && rnd() < dt * 5) this.fx.splat(c.pos.x + r2(0.35), c.pos.z + r2(0.35), 0.35 + Math.min(1.5, d.t * 0.13), 0.2, 0);
      if (c.drag && c.drag.distanceToSquared(c.pos) > 0.05 && rnd() < dt * 14) this.fx.splat(c.pos.x, c.pos.z, 0.55, 0.3, 2, Math.atan2(c.drag.z - c.pos.z, c.drag.x - c.pos.x), 1.4);
      c.mesh.visible = this.place.sees(c.pos.x, c.pos.z);
      c.near(c.pos.distanceTo(eye) < this.lodAt[0] * 0.7 ? 0 : c.pos.distanceTo(eye) < this.lodAt[1] ? 1 : 2);
      if (c.mesh.visible && c.drag) this.fx.contact(c.pos.x, this.place.floorAt(c.pos.x, c.pos.z), c.pos.z, { hound: 1, brute: 1.6, stalker: 1.1, crawler: 1.1, wretch: 0.9 }[c.body]);
      const wait = this.items.has(c.item) ? 1e9 : c.item ? 0 : 3;
      if ((c.item ? !this.items.has(c.item) : d.t > wait) || (this.dead.length > 34 && k === 0)) { c.melt = (c.melt ?? 0.1) + dt * 0.8; if (c.melt > 1.15) this.dead.splice(k, 1), this.group.remove(c.mesh), c.free(); }
    }
  }
  stepLoose(dt) {
    for (let k = this.loose.length - 1; k >= 0; k--) {
      const l = this.loose[k]; l.t += dt;
      if (l.to && l.still) { if (l.p.distanceToSquared(v1.copy(l.to).setY(l.p.y)) > 0.02) l.p.lerp(v1, Math.min(1, dt * 7)); }
      if (!l.still) {
        l.v.y -= 16 * dt;
        const nx = l.p.x + l.v.x * dt, nz = l.p.z + l.v.z * dt;
        if (this.place.blocked(nx, nz)) l.v.x *= -0.35, (l.v.z *= -0.35); else l.p.x = nx, (l.p.z = nz);
        l.p.y += l.v.y * dt;
        const f = this.place.floorAt(l.p.x, l.p.z) + l.r;
        if (l.p.y < f) { if (l.v.y < -2) this.fx.splat(l.p.x, l.p.z, 0.45, 0.6, 1), this.fx.sounds?.at("slap", l.p); l.p.y = f, (l.v.y *= -0.3), (l.v.x *= 0.6), (l.v.z *= 0.6), l.w.multiplyScalar(0.55); if (l.v.lengthSq() < 0.15 && l.t > 0.6) l.still = true, this.fx.splat(l.p.x, l.p.z, 0.5, 0.7, 0); }
        const w = l.w.length() * dt; if (w > 1e-4) l.q.premultiply(q0.setFromAxisAngle(v1.copy(l.w).normalize(), w));
      }
      if (l.t < 6 && (l.drip -= dt) < 0) l.drip = 0.06 + l.t * 0.04, this.fx.put(K.drop, l.p.x, l.p.y, l.p.z, r2(0.7), rnd(), r2(0.7), 0.4, 0.02, 0.01, [0.34, 0.006, 0.008], { g: 12 });
      l.mesh.visible = this.place.sees(l.p.x, l.p.z);
      if (l.still && l.set) { if (!l.to && l.leaves === undefined) { /* nothing moves it */ } }
      const M = l.mesh.matrix.compose(l.p, l.q, v2.setScalar(l.size)); M.multiply(T0.makeTranslation(-l.pivot.x, -l.pivot.y, -l.pivot.z)), (l.mesh.matrixWorldNeedsUpdate = true);
      if ((l.item && !this.items.has(l.item) && l.t > 1) || (!l.item && l.t > 18) || (this.loose.length > 60 && k === 0)) { const h = l.mat.uniforms.uHarm.value; h.w = Math.max(0.1, h.w) + dt; if (h.w > 1.15) this.sweep(l), this.loose.splice(k, 1); }
    }
  }
  stepItems() {
    const T = U.uTime.value;
    for (const i of this.items.values()) {
      const m = i.mesh; if (!m) continue;
      m.visible = this.place.sees(m.position.x, m.position.z);
      if (!m.visible) continue;
      const lift = WEAPONS.has(i.info.kind) ? 0.1 : 0;
      m.position.lerp(v1.copy(i.to).setY(i.to.y + lift), 0.2), this.fx.contact(m.position.x, i.to.y, m.position.z, 0.5);
      if (i.info.kind !== "switch" && rnd() < 0.02) this.fx.put(K.flash, m.position.x + r2(0.25), m.position.y + 0.12 + rnd() * 0.15, m.position.z + r2(0.25), 0, 0, 0, 0.35, 0.12, 0.2, [2.5, 2.2, 1.8]);
    }
  }
}
const T0 = new THREE.Matrix4();
const fx_bleed = (fx, p, d, n) => fx.bleed(p, d, n);
/** Plain solid shapes in the shadow picture. */
export const SHADE = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: "void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }", fragmentShader: "out vec4 o; void main(){ o = vec4(1.); }" });
import { solid } from "./glsl.js";
function drop(m) { const i = solid.indexOf(m); if (i > 0) solid.splice(i, 1); }
