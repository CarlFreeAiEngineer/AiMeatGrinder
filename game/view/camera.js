// The four ways to watch, and the Director, who picks fights and angles for people who have just arrived.
import * as THREE from "./lib/three.js";
import { U } from "./glsl.js";

const V = THREE.Vector3, v1 = new V(), v2 = new V(), v3 = new V(), UP = new V(0, 1, 0), m = new THREE.Matrix4();
const smooth = (t) => t * t * (3 - 2 * t), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = (a) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
const REAR = { hound: [3.5, 1.5, 0.85], brute: [5.6, 2.9, 2.1], stalker: [4.4, 2.3, 1.75], crawler: [3.9, 1.7, 0.55], wretch: [3.6, 1.75, 1.3] };
const OVER = { hound: 1.75, brute: 3.55, stalker: 3.2, crawler: 1.5, wretch: 2.4 }; // how high the view of whoever steers sits: just over the head
export const CUT = 4.7; // how high the walls stand when the place is seen from above

const TOUR = { direct: 24, map: 9 }; // seconds in each, until the viewer picks a way to watch

export class Watch {
  constructor(camera, place, cast, canvas) {
    Object.assign(this, { camera, place, cast });
    this.mode = "direct", this.who = null, this.pos = new V(), this.quat = new THREE.Quaternion(), this.fov = 58;
    this.from = null, this.orbit = { yaw: 0, pitch: 0, zoom: 1, idle: 99 }, this.mapAt = new V(place.map.w, 0, place.map.h), this.mapYaw = 0, this.mapTilt = innerWidth < innerHeight ? 1.32 : 1.02, this.mapZoom = 1;
    this.eye = new V(), this.aim = new V(), this.smoothYaw = 0, this.shot = null, this.boom = 1, this.on = {};
    this.tour = true, (this.turned = null);
    this.input(canvas);
  }
  /** The viewer picked: no more going back and forth. */
  set(mode, who = this.who) { this.tour = false, this.show(mode, who); }
  show(mode, who = this.who) {
    if (who && !this.cast.all.has(who)) who = null;
    if ((mode === "follow" || mode === "eyes") && !who) who = this.best()?.id ?? null;
    const change = mode !== this.mode || who !== this.who;
    if (change) this.leave(0.9), (this.orbit.yaw = this.orbit.pitch = 0), (this.orbit.zoom = 1), (this.aim0 = null), (this.dodge = null);
    this.mode = mode, this.who = who, (this.shot = null), (this.lost = 0);
    if (mode === "map" && who) { const c = this.cast.all.get(who); if (c && this.mapZoom < 0.8) this.mapAt.set(c.pos.x, 0, c.pos.z); }
    this.turned = this.time ?? null, this.on.change?.();
  }
  /** Start a smooth move from where the camera is now. */
  leave(time) { this.from = { p: this.camera.position.clone(), q: this.camera.quaternion.clone(), f: this.camera.fov, t: 0, time }; }
  next(step) { const l = [...this.cast.all.values()].sort((a, b) => a.id - b.id); if (!l.length) return; const k = l.findIndex((c) => c.id === this.who); this.set(this.mode === "map" || this.mode === "direct" ? "follow" : this.mode, l[(k + step + l.length) % l.length].id); }

  input(el) {
    const touches = new Map(); let moved = 0, pinch = 0;
    el.addEventListener("pointerdown", (e) => { if (this.steer) return; try { el.setPointerCapture(e.pointerId); } catch { /* a made-up pointer */ } touches.set(e.pointerId, [e.clientX, e.clientY]), (moved = 0); });
    el.addEventListener("pointermove", (e) => {
      const t = touches.get(e.pointerId); if (!t) return;
      const dx = e.clientX - t[0], dy = e.clientY - t[1]; t[0] = e.clientX, t[1] = e.clientY, (moved += Math.abs(dx) + Math.abs(dy));
      if (touches.size === 2) { const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) this.zoom(pinch / d); pinch = d; return; }
      const k = 5 / Math.min(innerWidth, 900);
      if (this.mode === "map") { if (moved > 8) this.tour = false; if (e.shiftKey || e.buttons === 2) this.mapYaw -= dx * k, this.mapTilt = clamp(this.mapTilt + dy * k, 0.45, 1.5); else { const s = this.mapSpan() / innerHeight, c = Math.cos(this.mapYaw), n = Math.sin(this.mapYaw); this.mapAt.x -= (dx * c - dy * 1.15 * n) * s, this.mapAt.z -= (dx * n + dy * 1.15 * c) * s; } }
      else { this.orbit.yaw += dx * k, this.orbit.pitch = clamp(this.orbit.pitch + dy * k * 0.7, -0.75, 1.1), (this.orbit.idle = 0); if (this.mode === "direct" && moved > 8) this.set("follow", this.subject?.id ?? this.who); }
    });
    const up = (e) => { touches.delete(e.pointerId), (pinch = 0); if (e.type === "pointerup" && moved < 9 && !this.steer) this.tap(e.clientX, e.clientY); };
    el.addEventListener("pointerup", up), el.addEventListener("pointercancel", up), el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("wheel", (e) => { e.preventDefault(), this.zoom(Math.exp(clamp(e.deltaY, -80, 80) * 0.004)); }, { passive: false });
  }
  zoom(k) { this.tour = false; if (this.steer) return void (this.orbit.zoom = clamp(this.orbit.zoom * k, 0.6, 1.8)); if (this.mode === "map") this.mapZoom = clamp(this.mapZoom * k, 0.22, 1.25); else this.orbit.zoom = clamp(this.orbit.zoom * k, 0.45, 2.6), (this.orbit.idle = 0); }
  /** Whoever is drawn nearest to a tapped point. */
  tap(x, y) {
    let best = null, near = this.mode === "map" ? 46 : 80;
    for (const c of this.cast.all.values()) {
      if (!c.mesh.visible && this.mode !== "map") continue;
      v1.copy(c.pos), (v1.y += c.r.height), v1.project(this.camera); if (v1.z > 1) continue;
      const d = Math.hypot((v1.x * 0.5 + 0.5) * innerWidth - x, (0.5 - v1.y * 0.5) * innerHeight - y);
      if (d < near) near = d, best = c;
    }
    if (best && (this.mode === "map" || best.id !== this.who)) this.set(this.mode === "eyes" ? "eyes" : "follow", best.id);
  }
  mapSpan() { return this.place.map.h * 2 * 0.98 * this.mapZoom * Math.max(1, (0.95 * innerHeight) / innerWidth); }

  /** How much there is to see around a creature just now. */
  worth(c) {
    const T = U.uTime.value; let s = 0;
    if (c.dead) return -1;
    const foe = this.cast.all.get(c.foe), gap = foe ? foe.pos.distanceTo(c.pos) : 99;
    s += Math.max(0, 1 - (T - (c.struck ?? -9)) / 4) * 3 + (gap < 6 ? 3 : gap < 14 ? 1.2 : 0) + (c.attack ? 1.5 : 0) + Math.min(3, c.info.kills * 0.5) + (c.weapons[0] || c.weapons[1] ? 1 : 0) + (c.state === 6 ? 2.5 : 0) + (c.brand ? 3.2 : 0) + (T - (c.entered ?? -99) < 7 ? 14 : 0);
    if (gap < 12) s += (1 - c.hp / 100) * 1.6;
    for (const h of this.cast.heat) { const age = T - h.t; if (age < 5 && Math.hypot(h.x - c.pos.x, h.z - c.pos.z) < 8) s += h.much * (1 - age / 5) * 0.7; }
    if (c === this.subject) s += 1.6;
    return s;
  }
  best() { let b = null, s = -9; for (const c of this.cast.all.values()) { const w = this.worth(c); if (w > s) s = w, b = c; } return b; }

  /** An AI's creature drops in under its name: the Director goes there at once, though not from one newcomer to the next. */
  welcome(c) {
    if (this.tour && this.mode === "map") this.show("direct");
    if (this.mode !== "direct" || this.time - (this.met ?? -99) < 9) return;
    this.met = this.time, (this.dying = null), (this.hold = 0), (this.lost = 0), (this.shot = this.plan(c)), (this.subject = c), (this.who = c.id), (this.fresh = true), this.on.change?.();
  }

  /** Somebody died: the Director stays to see it. */
  died(c, by) {
    if (this.mode === "direct" && this.subject && (c === this.subject || by === this.subject || c.id === this.subject.foe)) { this.hold = 2.1, (this.dying = c), (this.after = by); if (this.shot) this.shot.until = this.time + 2.4; this.on.slow?.(0.8, c); }
    else if (this.mode === "follow" && by?.id === this.who) this.swing = { t: 0, side: Math.random() < 0.5 ? 1 : -1 }, this.on.slow?.(0.7, c);
    if (c.id === this.who && this.mode !== "direct") (this.dying = c), (this.hold = 2.6), (this.after = by);
  }

  plan(c) {
    const T = this.time, foe = this.cast.all.get(c.foe), pair = foe && foe.pos.distanceTo(c.pos) < 11, look = v3.copy(c.pos); look.y += c.r.height * 1.15;
    if (pair) look.lerp(v2.copy(foe.pos).setY(foe.pos.y + foe.r.height), 0.45);
    const sep = pair ? foe.pos.distanceTo(c.pos) : 0, axis = pair ? Math.atan2(foe.pos.z - c.pos.z, foe.pos.x - c.pos.x) : c.a;
    let best = null, score = -1;
    const size = c.r.height;
    for (let k = 0; k < 26; k++) {
      const low = Math.random() < 0.6, off = pair ? (Math.random() < 0.5 ? 1 : -1) * (0.8 + Math.random() * 1.2) : Math.PI * (0.55 + Math.random() * 0.9), a = axis + off, d = (pair ? 2.5 + sep * 0.62 : 3) * (1 + size * 0.75) * (0.85 + Math.random() * 0.4), h = low ? 0.15 + Math.random() * 0.5 : 1.3 + Math.random() * 1.8;
      v1.set(look.x + Math.cos(a) * d, look.y + h, look.z + Math.sin(a) * d);
      const r = this.place.reach(look, v1, 0.55); let crowd = 0;
      v2.lerpVectors(look, v1, r); crowd += this.inWay(look, v2, c, foe); for (const l of [this.cast.all.values(), this.cast.dead]) for (const b of l) if (b.pos.distanceToSquared(v2) < (b.body === "brute" ? 5 : 2.5)) crowd++;
      const s = r * (1 + Math.random() * 0.35) * (r * d < 1.6 + size * 0.9 ? 0.15 : 1) * 0.35 ** crowd;
      if (s > score) score = s, (best = { a: a - axis, d: d * Math.min(1, r * 0.95), h: h * r, turn: (Math.random() - 0.5) * 0.24, pair, axis, foe: foe?.id, low });
    }
    return { ...best, from: T, until: T + 5.5 + Math.random() * 4, id: c.id, fov: 44 + Math.random() * 16 };
  }

  /** How many other bodies stand between two points. */
  inWay(a, b, c, foe) {
    let n = 0; const dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz || 1;
    for (const o of this.cast.all.values()) { if (o === c || o === foe) continue; const t = clamp(((o.pos.x - a.x) * dx + (o.pos.z - a.z) * dz) / l, 0, 1); if (Math.hypot(a.x + dx * t - o.pos.x, a.z + dz * t - o.pos.z) < (o.body === "brute" ? 0.9 : 0.5) && Math.abs(o.pos.y - a.y) < 2.5) n++; }
    return n;
  }
  /** Whether the Director's subject is lost to view: behind something, out of the picture, or on top of us. */
  poor(c) {
    v2.copy(c.pos).setY(c.pos.y + c.r.height);
    if (v2.distanceTo(this.camera.position) < 1.4 + c.r.height || this.place.reach(v2, this.camera.position, 0.05) < 0.93 || this.inWay(v2, this.camera.position, c, this.cast.all.get(c.foe))) return true;
    for (const l of [this.cast.all.values(), this.cast.dead]) for (const o of l) if (o !== c && o.pos.distanceToSquared(this.camera.position) < (o.body === "brute" ? 5 : 2)) return true;
    v2.project(this.camera); return v2.z > 1 || Math.abs(v2.x) > 0.8 || Math.abs(v2.y) > 0.85;
  }

  /** Follow has lost sight of its creature: find where to stand instead, swung round or lifted. */
  aside(c, yaw, p, far, dt) {
    const g = (this.dodge ??= { y: 0, p: 0, wy: 0, wp: 0, bad: 0, good: 0, due: 0 }), A = this.aim;
    const at = (y, q, out) => out.set(A.x + Math.cos(yaw + y) * Math.cos(q) * far, A.y + Math.sin(q) * far, A.z + Math.sin(yaw + y) * Math.cos(q) * far);
    /** How good a place is: far enough back, with nobody in front of it. */
    const worth = (y, q) => { const e = at(y, Math.min(1.3, q), v1), r = this.place.reach(A, e, 0.42), s = v2.lerpVectors(A, e, r); let n = this.inWay(A, s, c, null); for (const l of [this.cast.all.values(), this.cast.dead]) for (const b of l) if (b !== c && b.pos.distanceToSquared(s) < (b.body === "brute" ? 4 : 1.7)) n++; return r - Math.min(3, n) * 0.4; };
    if ((g.due -= dt) < 0) {
      g.due = 0.1; const now = worth(g.wy, p + g.wp), straight = g.wy || g.wp ? worth(0, p) : now;
      g.bad = now < 0.62 ? g.bad + 0.1 : 0, (g.good = straight > 0.85 ? g.good + 0.1 : 0);
      if (g.good > 0.8) g.wy = g.wp = 0;
      else if (g.bad > 0.2) {
        let best = now + 0.12;
        for (const y of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, 3.1]) for (const q of [0, 0.4, 0.85]) { const s = worth(y, p + q) - Math.abs(y - g.wy) * 0.07 - Math.abs(y) * 0.03 - q * 0.1; if (s > best) best = s, (g.wy = y), (g.wp = q); }
        g.bad = 0;
      }
    }
    const k = 1 - Math.exp(-dt * 5.5); g.y += (g.wy - g.y) * k, (g.p += (g.wp - g.p) * k);
    return g;
  }
  /** Bodies between us and the one we watch turn half clear. */
  clear(c) {
    const a = this.camera.position, on = c && this.mode !== "map" && !(this.mode === "eyes" && !this.dying); if (on) v3.copy(c.pos).setY(c.pos.y + c.r.height);
    const dx = on ? v3.x - a.x : 0, dz = on ? v3.z - a.z : 0, l = dx * dx + dz * dz || 1;
    if (on) U.uSee.value.set(v3.x, v3.y, v3.z, 0.75); else U.uSee.value.w = 0;
    for (const l of [this.cast.all.values(), this.cast.dead]) for (const o of l) {
      o.ghost = 0; if (!on || o === c || !o.mesh.visible || Math.abs(o.pos.y - c.pos.y) > 3) continue;
      if (o.dead && a.y - o.pos.y > (o.body === "brute" ? 1.6 : 0.9)) continue; const t = ((o.pos.x - a.x) * dx + (o.pos.z - a.z) * dz) / l; if (t < -0.1 || t > 0.86) continue;
      if (Math.hypot(a.x + dx * t - o.pos.x, a.z + dz * t - o.pos.z) < (o.body === "brute" ? 0.95 : 0.5)) o.ghost = 0.72;
    }
  }

  step(dt, time) {
    this.time = time, (this.turned ??= time);
    const cam = this.camera, o = this.orbit, P = this.pos; let look = null, stiff = 1e9;
    if (this.hold > 0) { this.hold -= dt; if (this.hold <= 0) { const a = this.after; this.dying = null; if (this.mode !== "direct") { if (a && this.cast.all.has(a.id)) this.show(this.mode === "play" ? "follow" : this.mode, a.id); else this.show("direct"); } this.shot = null; } }
    // Not in the middle of a death
    if (this.tour && !(this.hold > 0) && !this.dying && time - this.turned > TOUR[this.mode]) this.show(this.mode === "map" ? "direct" : "map");
    let c = this.dying ?? (this.who ? this.cast.all.get(this.who) : null);
    if (this.mode === "direct") {
      if (!this.dying) {
        const s = this.shot, cur = s && this.cast.all.get(s.id);
        this.lost = cur && s ? (!this.fresh && time - s.from > 0.2 && this.poor(cur) ? (this.lost ?? 0) + dt : 0) : 9;
        const b = this.best();
        const better = b && cur && b !== cur && time - s.from > 4.5 && this.worth(b) > this.worth(cur) + 3;
        if (!s || !cur || time > s.until || better || this.lost > 0.55) { const w = b ?? cur; if (w) { const same = cur === w && this.lost < 0.55; this.shot = this.plan(w), (this.subject = w), (this.who = w.id), (this.fresh = true), this.on.change?.(); if (same) this.fresh = true; } }
      }
      c = this.dying ?? this.subject; const s = this.shot;
      if (!c || !s) { P.set(this.place.map.w, 26, this.place.map.h + 30), (look = v1.set(this.place.map.w, 0, this.place.map.h)), (this.fov = 45); }
      else {
        const foe = this.cast.all.get(s.foe) ?? (s.foe && this.dying?.id === s.foe ? this.dying : null);
        v3.copy(c.pos); v3.y += c.dead ? 0.5 : c.r.height * 1.15;
        if (s.pair && foe && foe !== c && foe.pos.distanceTo(c.pos) < 13) v3.lerp(v2.copy(foe.pos).setY(foe.pos.y + foe.r.height), 0.45);
        if (c.gulp !== undefined && !this.fresh) v3.copy(this.aim); // do not follow it down the hole
        if (this.fresh) this.aim.copy(v3); else this.aim.lerp(v3, 1 - Math.exp(-dt * 6));
        const a = s.axis + s.a + s.turn * (time - s.from), foeD = foe ? Math.min(12, foe.pos.distanceTo(c.pos)) : 0, d = (innerWidth < innerHeight ? 1.4 : 1) * Math.max(s.d, s.pair ? 2 + foeD * 0.75 : 0) * (1 - 0.05 * Math.min(1, (time - s.from) / 6));
        v1.set(this.aim.x + Math.cos(a) * d, this.aim.y + s.h, this.aim.z + Math.sin(a) * d);
        const r = this.place.reach(this.aim, v1, 0.5); this.boom = this.fresh ? r : Math.min(r, this.boom + dt * 0.6);
        P.lerpVectors(this.aim, v1, Math.max(0.25, this.boom)); { const t = this.place.tile(P.x, P.z); if (t >= 0) P.y = Math.min(P.y, this.place.s.ceil[t] - 0.5); } // newcomers drop from the roof
        (look = this.aim), (this.fov = innerWidth < innerHeight ? Math.min(75, s.fov * 1.25) : s.fov), (stiff = this.fresh ? 1e9 : 9);
      }
    } else if (this.mode === "map") {
      const span = this.mapSpan(), f = 34, d = span / 2 / Math.tan((f * Math.PI) / 360), t = this.mapTilt, W = this.place.map.w * 2, H = this.place.map.h * 2;
      this.mapAt.x = clamp(this.mapAt.x, 0, W), this.mapAt.z = clamp(this.mapAt.z, 0, H);
      const z = clamp((this.mapZoom - 0.5) * 2, 0, 1), cx = this.mapAt.x + (W / 2 - this.mapAt.x) * z * 0.9, cz = this.mapAt.z + (H / 2 - this.mapAt.z) * z * 0.9;
      look = v1.set(cx, 0, cz + (innerWidth < innerHeight ? 0 : 0)), P.set(cx - Math.sin(this.mapYaw) * Math.cos(t) * d, Math.sin(t) * d, cz + Math.cos(this.mapYaw) * Math.cos(t) * d), (this.fov = f), (stiff = 10);
    } else if (!c) { this.show("direct"); return; }
    else if (this.mode === "play" && this.steer && !this.dying) {
      // Behind and above the one steered, looking just where the person looks
      const { yaw, pitch } = this.steer, [d] = REAR[c.body], tall = innerWidth < innerHeight, far = d * 0.98 * o.zoom * (tall ? 1.2 : 1), cp = Math.cos(pitch), sp = Math.sin(pitch), top = OVER[c.body] * c.size;
      if (this.fresh || this.steady !== c.id) this.aim.copy(c.pos).y += top, (this.steady = c.id); this.aim.set(c.pos.x, this.aim.y + (c.pos.y + top - this.aim.y) * (1 - Math.exp(-dt * 12)), c.pos.z);
      v1.set(this.aim.x - Math.cos(yaw) * cp * far, this.aim.y + sp * far, this.aim.z - Math.sin(yaw) * cp * far);
      const r = this.place.reach(this.aim, v1, 0.3); this.boom = r < this.boom ? r : Math.min(r, this.boom + dt * 2.5), P.lerpVectors(this.aim, v1, Math.max(0.12, this.boom));
      this.smoothYaw = yaw, (look = v2.set(P.x + Math.cos(yaw) * cp * 5, P.y - sp * 5, P.z + Math.sin(yaw) * cp * 5)), (this.fov = tall ? 74 : 66);
    }
    else if (this.mode === "eyes" && !this.dying) {
      c.joint("head", v1); const f = { hound: 0.3, brute: 0.32, stalker: 0.26, crawler: 0.3, wretch: 0.16 }[c.body] * c.size, up = { hound: 0.16, brute: 0.2, stalker: 0.12, crawler: 0.2, wretch: 0.12 }[c.body];
      const yaw = c.a + c.look.y * 0.6 + o.yaw; this.smoothYaw += wrap(yaw - this.smoothYaw) * (1 - Math.exp(-dt * 11));
      const cy = Math.cos(this.smoothYaw), sy = Math.sin(this.smoothYaw);
      P.set(v1.x + cy * f, v1.y + up, v1.z + sy * f), (look = v2.set(P.x + cy * 5, P.y + (c.look.z * 0.7 - o.pitch - 0.1) * 5, P.z + sy * 5)), (this.fov = innerWidth < innerHeight ? 92 : 78), (stiff = 24);
      o.idle += dt; if (o.idle > 2) o.yaw *= Math.exp(-dt * 3), (o.pitch *= Math.exp(-dt * 3));
    } else {
      const [d, h, e] = REAR[c.body];
      if (!c.dead) this.smoothYaw += wrap(c.a - this.smoothYaw) * (1 - Math.exp(-dt * 2.6));
      let extra = 0, close = 1;
      if (this.swing) { this.swing.t += dt; const t = this.swing.t / 2.4; if (t >= 1) this.swing = null; else extra = Math.sin(t * Math.PI) * 1.9 * this.swing.side, (close = 1 - 0.25 * Math.sin(t * Math.PI)); }
      if (this.dying) extra = (2.6 - this.hold) * 0.35;
      o.idle += dt; if (o.idle > 4 && c.speed > 2) o.yaw *= Math.exp(-dt * 1.2), (o.pitch *= Math.exp(-dt * 1.2));
      let yaw = this.smoothYaw + Math.PI + o.yaw + extra; const far = d * o.zoom * close * (innerWidth < innerHeight ? 1.25 : 1); let p = clamp(Math.atan2(h - e, d) + o.pitch, -0.3, 1.35);
      v3.copy(c.pos); v3.y += c.dead ? 0.6 : e * c.size;
      if (c.gulp !== undefined && this.aim0) v3.copy(this.aim);
      if (!this.aim0) this.aim.copy(v3), (this.aim0 = true); this.aim.lerp(v3, 1 - Math.exp(-dt * 13));
      if (o.idle > 3) { const g = this.aside(c, yaw, p, far, dt); yaw += g.y, (p = Math.min(1.35, p + g.p)); }
      v1.set(this.aim.x + Math.cos(yaw) * Math.cos(p) * far, this.aim.y + Math.sin(p) * far, this.aim.z + Math.sin(yaw) * Math.cos(p) * far);
      const r = this.place.reach(this.aim, v1, 0.42); this.boom = r < this.boom ? r : Math.min(r, this.boom + dt * 2.2);
      P.lerpVectors(this.aim, v1, Math.max(0.16, this.boom));
      // Look a little past it, to see what it sees
      look = v2.copy(this.aim).add(v3.set(Math.cos(this.smoothYaw), 0, Math.sin(this.smoothYaw)).multiplyScalar(c.dead ? 0 : 1.3 * Math.max(0, Math.cos(o.yaw + extra + (this.dodge?.y ?? 0))))), (look.y += 0.15), (this.fov = 60), (stiff = 16);
    }
    if (stiff > 1e8 || this.from) this.eye.copy(P); else this.eye.lerp(P, 1 - Math.exp(-dt * stiff));
    m.lookAt(this.eye, look, UP), this.quat.setFromRotationMatrix(m);
    if (this.fresh && !this.from) this.fresh = false;
    if (this.from) {
      const f = this.from; f.t += dt / f.time; this.fresh = false;
      const e = smooth(Math.min(1, f.t)); cam.position.lerpVectors(f.p, this.eye, e), cam.quaternion.slerpQuaternions(f.q, this.quat, e), (cam.fov = f.f + (this.fov - f.f) * e);
      if (f.t >= 1) this.from = null;
    } else cam.position.copy(this.eye), cam.quaternion.copy(this.quat), (cam.fov += (this.fov - cam.fov) * (stiff > 1e8 ? 1 : 1 - Math.exp(-dt * 8)));
    this.clear(c);
    // The ground shakes
    const s = this.cast.fx.shake ** 2 * (this.mode === "map" ? 0 : 1);
    if (s > 0.0004) cam.position.x += Math.sin(time * 61) * s * 0.12, (cam.position.y += Math.sin(time * 73 + 1) * s * 0.12), cam.rotateZ(Math.sin(time * 47) * s * 0.03);
    // Seen from above, the walls are cut open
    const t = this.place.tile(cam.position.x, cam.position.z), above = t < 0 || cam.position.y > this.place.s.ceil[t] - 0.2;
    this.above = above, (U.uCut.value = above ? CUT : 1000), (this.place.top.visible = above);
    cam.near = above ? 2 : 0.07, (cam.far = above ? 420 : 160), cam.updateProjectionMatrix(), cam.updateMatrixWorld();
    return c;
  }
}
