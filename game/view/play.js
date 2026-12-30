// A person at the controls: the box where they choose a body, keys, mouse and thumbs, and what is on the glass
// while they play. pilot.js keeps the creature under their hands; the server treats it like any other fighter.
import { personName } from "../names.js";
import { BODIES } from "../tables.js";
import { Pilot } from "./pilot.js";
import { U } from "./glsl.js";
import * as THREE from "./lib/three.js";

const $ = (id) => document.getElementById(id), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const kept = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* not kept here */ } } };
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
const KEYS = { KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0], KeyA: [0, -1], ArrowLeft: [0, -1], KeyD: [0, 1], ArrowRight: [0, 1] };
const WEAPONS = new Set(["cleaver", "nailgun", "scatter", "lance", "mortar"]), REACH = 1.8;

// Said of each body, harsh and gentle: the first is what it is good at
const ABOUT = { hound: "Fastest. Leaps and bites.", brute: "Slow and hard to kill. Hits hardest.", stalker: "Long reach, hits all round it.", crawler: "Takes half from the front. Shoots.", wretch: "Weak, but best with any weapon." };
const BLOW = { pounce: ["Pounce", "Leap"], claws: ["Claw", "Tickle"], bite: ["Bite", "Nibble"], fist: ["Punch", "Boop"], blade: ["Slash", "Balloon"], pincer: ["Pincers", "Flap"], spit: ["Spit", "Quack"], cleaver: ["Cleaver", "Pillow"], nailgun: ["Nails", "Bubbles"], scatter: ["Scatter", "Popper"], lance: ["Lance", "Noodle"], mortar: ["Mortar", "Pie"] };
const FIND = { corpse: ["Eat", "Snack"], part: ["Eat", "Snack"], ammo: ["Take ammo", "Take the present"], marrow: ["Take marrow", "Take the sweet"], splice: ["Regrow", "Take the plant"], switch: ["Pull the switch", "Pat the plant"] };
const word = (w) => w?.[U.uSoft.value ? 1 : 0] ?? "";

export class Player {
  /** `say` gives a word in the look now shown, `ended` the line for a death; both are the glass's own. */
  constructor({ cast, place, watch, glass, camera, canvas, send, words }) {
    Object.assign(this, { cast, place, watch, glass, camera, canvas, send, words });
    this.on = false, this.yaw = 0, this.pitch = 0.2, this.keys = new Set(), this.hits = [], this.stick = null, this.lookBy = null, this.touch = matchMedia("(pointer: coarse)").matches;
    this.body = Object.hasOwn(BODIES, kept.get("play-body") ?? "") ? kept.get("play-body") : "brute";
    this.box(), this.hands();
  }

  // ---- the box before, and the word after ----
  box() {
    $("p-name").value = kept.get("play-name") || personName(Math.random), ($("p-other").onclick = () => ($("p-name").value = personName(Math.random)));
    const list = $("p-bodies");
    for (const body of Object.keys(BODIES)) {
      const l = el("label"), i = el("input"); i.type = "radio", (i.name = "body"), (i.value = body), (i.checked = body === this.body), (i.onchange = () => (this.body = body));
      const t = el("span"); t.append(el("b", "", ""), el("small", "", ABOUT[body])), l.append(i, t), list.append(l);
    }
    $("b-play").onclick = () => this.ask();
    $("join").addEventListener("click", (e) => { if (e.target === $("join")) $("join").close(); });
    $("p-close").onclick = () => $("join").close();
    $("p-form").onsubmit = (e) => { e.preventDefault(), $("join").close(), this.enter(); };
    $("o-again").onclick = () => this.enter(), ($("o-other").onclick = () => this.ask()), ($("o-watch").onclick = () => (($("over").hidden = true), this.watch.set("direct")));
    $("b-quit").onclick = () => { this.send({ t: "quit" }), this.release(); };
    $("p-touch").hidden = !this.touch, ($("p-keys").hidden = this.touch);
  }
  ask() {
    for (const l of $("p-bodies").children) l.querySelector("b").textContent = this.words.say(l.querySelector("input").value);
    $("over").hidden = true, $("p-no").textContent = "", $("b-play").focus({ preventScroll: true }), $("join").showModal(), ($("join").firstElementChild.scrollTop = 0);
  }
  enter() {
    const name = ($("p-name").value = $("p-name").value.trim() || personName(Math.random)); kept.set("play-name", name), kept.set("play-body", this.body);
    $("over").hidden = true, (this.asked = true), this.send({ t: "play", name, body: this.body }), this.grab();
    import("../world.js").then((r) => (this.rules = r)); // the arena's own rules, for walking ahead of the server's answers
  }
  /** The server said no. */
  refused(why) { if (!this.asked) return; this.asked = false, document.pointerLockElement && document.exitPointerLock(), this.ask(), ($("p-no").textContent = why); }

  // ---- news ----
  async me(m) {
    if (this.over === m.id) return;
    this.news = m; if (!this.rules) { this.rules = await import("../world.js"); m = this.news; }
    const c = this.cast.all.get(m.id); if (!c || this.over === m.id) return;
    if (this.id !== m.id) this.begin(m, c);
    c.info.energy = m.energy, (c.info.kills = m.kills), this.pilot.told(m), this.heard = performance.now();
  }
  begin(m, c) {
    this.asked = false, (this.on = true), (this.id = m.id), (this.name = c.info.name), (this.yaw = m.a), (this.pitch = 0.2), (this.born = performance.now()), this.keys.clear(), (this.hits = []);
    this.pilot = new Pilot(this.rules, BODIES[c.body], this.place, () => this.others(), this.send);
    this.cast.own = { id: m.id, at: (s) => this.pilot.at(s) }, (this.cast.lag = 0), (this.watch.steer = this), (this.watch.mine = m.id), this.watch.set("play", m.id);
    document.body.classList.add("playing"), ($("over").hidden = true), ($("join").open && $("join").close()), $("hint").classList.remove("gone"), this.free();
    this.canvas.focus?.({ preventScroll: true });
  }
  /** It died, or was let go. */
  dead(m) {
    if (m.id !== this.id && !this.asked) return;
    if (this.pilot?.w) { const last = this.pilot.at({ state: 0 }), { id } = this; this.stop(true), (this.cast.own = { id, at: (s) => ({ ...s, x: last.x, y: last.y }) }); } // it falls where it was shown, when the news of it is
    else this.stop();
    this.over = m.id;
    const best = Math.max(m.kills, Number(kept.get("play-best")) || 0), was = Number(kept.get("play-best")) || 0; kept.set("play-best", best);
    const s = Math.round(m.ticks / 20), long = s < 60 ? `${s} seconds` : `${Math.floor(s / 60)} min ${s % 60} s`, kills = this.words.say(m.kills === 1 ? "kill" : "kills");
    $("o-how").textContent = m.how === "left" ? `${this.name} was let go.` : this.words.ended(m, this.name) + ".";
    $("o-what").textContent = `${long} in the machine, ${m.kills} ${kills}. ${m.kills > was ? "Your best yet." : best ? `Your best: ${best}.` : ""}`;
    // Let them see how it ended first
    clearTimeout(this.later), (this.later = setTimeout(() => { if (this.on || this.asked || $("join").open) return; $("over").hidden = false, $("o-again").focus({ preventScroll: true }); }, m.how === "left" ? 200 : 2300));
  }
  stop(died) {
    if (!this.on) return;
    this.on = false, (this.id = null), (this.cast.own = null), (this.watch.steer = null), (this.pilot = null), document.body.classList.remove("playing"), this.release();
    document.pointerLockElement && document.exitPointerLock(); if (!died && this.watch.mode === "play") this.watch.set("direct");
  }
  /** The line came back: is it still there? */
  hello(m) { if (this.on && m.you !== this.id) { this.over = this.id, this.stop(); } else if (this.on && this.cast.all.has(this.id)) this.watch.set("play", this.id); }

  // ---- everyone near ----
  track(c) { const t = this.cast.tracks.get(c.id), b = t?.[t.length - 1]; if (!b) return null; let k = t.length - 1; while (k > 0 && b[0] - t[k][0] < 4) k--; const a = t[k], s = (b[0] - a[0]) / 20 || 1; return { c, x: b[1], y: b[2], z: b[3], vx: (b[1] - a[1]) / s, vy: (b[2] - a[2]) / s, table: BODIES[c.body], age: 0.05 }; }
  foes(far) { const w = this.pilot.w, l = []; for (const c of this.cast.all.values()) { if (c.id === this.id) continue; const t = this.track(c); if (t && Math.hypot(t.x - w.x, t.y - w.y) < far) l.push(t); } return l; }
  others() { return this.pilot?.w ? this.foes(4) : []; }
  /** What lies within reach, by the rules' own measure. */
  find() {
    const w = this.pilot.w, t = this.pilot.table, p = this.pilot.parts; let best = null, least = REACH + t.radius - 0.1;
    for (const { info: i, to } of this.cast.items.values()) {
      const d = Math.hypot(to.x - w.x, to.z - w.y); if (d > least || Math.abs(to.y - w.z) > 1.5 || (WEAPONS.has(i.kind) && !(t.hands && (p.armL > 0 || p.armR > 0)))) continue;
      least = d, (best = i);
    }
    return best;
  }

  // ---- hands ----
  hands() {
    const cv = this.canvas;
    const typing = () => document.querySelector("dialog[open]") || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "");
    addEventListener("keydown", (e) => {
      if (!this.on || typing() || e.metaKey || e.ctrlKey || e.altKey) return;
      if (KEYS[e.code]) this.keys.add(e.code), e.preventDefault();
      else if (e.code === "KeyF" || e.code === "Space") e.preventDefault(), e.repeat || this.press("bite", "key");
      else if (e.code === "KeyE") e.repeat || this.use(true);
      else if (e.code === "KeyQ") e.repeat || (this.pilot && (this.pilot.once.drop = true));
    });
    addEventListener("keyup", (e) => { this.keys.delete(e.code); if (e.code === "KeyF" || e.code === "Space") this.lift("key"); if (e.code === "KeyE") this.use(false); });
    addEventListener("blur", () => this.release());
    document.addEventListener("visibilitychange", () => document.hidden && this.release());
    document.addEventListener("pointerlockchange", () => this.on && this.free());
    cv.addEventListener("contextmenu", (e) => e.preventDefault());
    cv.addEventListener("pointerdown", (e) => {
      if (!this.on) return;
      if (e.pointerType === "mouse") { if (!this.free()) return this.grab(); this.press(["main", "bite", "off"][e.button] ?? "main", "mouse" + e.button); return; }
      // Left thumb walks, right thumb looks
      if (e.clientX < innerWidth * 0.45 && !this.stick) this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }, ($("stick").hidden = false), ($("stick").style.transform = `translate(${e.clientX}px,${e.clientY}px)`), ($("knob").style.transform = "");
      else if (!this.lookBy) this.lookBy = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    addEventListener("pointermove", (e) => {
      if (!this.on) return;
      if (e.pointerType === "mouse") { if (this.locked) this.turn(e.movementX * 0.0023, e.movementY * 0.0023); return; }
      const s = this.stick, l = this.lookBy;
      if (s?.id === e.pointerId) { const dx = e.clientX - s.x, dy = e.clientY - s.y, d = Math.max(52, Math.hypot(dx, dy)); s.dx = dx / d, (s.dy = dy / d), ($("knob").style.transform = `translate(${s.dx * 40}px,${s.dy * 40}px)`); }
      else if (l?.id === e.pointerId) this.turn((e.clientX - l.x) * 0.0062, (e.clientY - l.y) * 0.005), (l.x = e.clientX), (l.y = e.clientY);
    });
    const up = (e) => { if (e.pointerType === "mouse") return this.lift("mouse" + e.button); if (this.stick?.id === e.pointerId) this.stick = null, ($("stick").hidden = true); if (this.lookBy?.id === e.pointerId) this.lookBy = null; };
    addEventListener("pointerup", up), addEventListener("pointercancel", up);
    for (const slot of ["main", "off", "bite"]) {
      const b = $("h-" + slot);
      b.addEventListener("pointerdown", (e) => { e.preventDefault(), this.press(slot, b.id); if (e.pointerType !== "mouse" && !this.lookBy) this.lookBy = { id: e.pointerId, x: e.clientX, y: e.clientY }; }); // the same thumb can go on looking
      for (const n of ["pointerup", "pointercancel"]) addEventListener(n, () => this.lift(b.id));
    }
    $("prompt").addEventListener("pointerdown", (e) => { e.preventDefault(), this.use(true); }), addEventListener("pointerup", () => this.use(false));
  }
  turn(x, y) { this.yaw += x, (this.pitch = clamp(this.pitch + y, -0.45, 1.05)); }
  press(slot, from) { this.hits = this.hits.filter((h) => h.from !== from), this.hits.push({ slot, from, t: performance.now() }); }
  /** A tap counts, however short: it is let go only once the blow has begun, or a moment later. */
  lift(from) { const h = this.hits.find((x) => x.from === from); if (h) h.up = true; }
  /** A tap asks once, however short; held down, it asks again and again. */
  use(on) { if (on) this.using = { due: 0, held: true }; else if (this.using) this.using.held = false; }
  release() { this.keys.clear(), (this.hits = []), (this.stick = this.lookBy = null), (this.using = null), ($("stick").hidden = true); if (this.pilot) Object.assign(this.pilot.want, { x: 0, y: 0, hit: "none" }); }
  /** Hold the mouse, so that it turns the view without end. */
  grab() { if (this.touch || !this.canvas.requestPointerLock) return; try { this.canvas.requestPointerLock()?.catch?.(() => this.loose()); } catch { this.loose(); } }
  /** Some frames and browsers will not let the mouse be held: then it steers as it is. */
  loose() { this.noLock = true, this.on && this.free(); }
  /** Does the mouse steer? Says so on the glass when it does not. */
  free() { this.locked = this.noLock || document.pointerLockElement === this.canvas; $("paused").hidden = !this.on || this.locked || this.touch; if (!this.locked && !this.touch) this.release(); return this.locked; }

  // ---- every picture ----
  frame(dt) {
    const p = this.pilot; if (!this.on || !p?.w) return;
    if (performance.now() - this.heard > 6000 && !document.hidden) return void (this.heard = 1e15, this.stop()); // another screen steers it, or it is gone
    let f = 0, r = 0; for (const k of this.keys) f += KEYS[k][0], (r += KEYS[k][1]);
    if (this.stick) f = -this.stick.dy, (r = this.stick.dx);
    const long = Math.max(1, Math.hypot(f, r)), c = Math.cos(this.yaw), s = Math.sin(this.yaw), q = p.want;
    q.x = (f * c - r * s) / long, (q.y = (f * s + r * c) / long);
    const now = performance.now(); this.hits = this.hits.filter((h) => !h.up || (now - h.t < 130 || (now - h.t < 450 && p.ready[h.slot] > 0 && !h.done)));
    const h = this.hits[this.hits.length - 1]; if (h && p.strike?.slot === h.slot) h.done = true;
    const slot = h?.slot ?? "main", eye = v1.set(p.w.x, p.w.z + p.table.height * 0.7, p.w.y);
    const aim = p.aim(this.yaw, slot, this.foes(45), (o) => this.place.reach(eye, v2.set(o.x, o.z + o.table.height * 0.6, o.y), 0.05) > 0.93, this.touch ? 2.2 : 1);
    q.a = h ? aim.a : this.yaw, (q.far = aim.foe ? aim.far : 14), (q.hit = h?.slot ?? "none"), (this.foe = aim.foe?.c ?? null);
    // Held down, it asks again: a meal has to wait until the fight is over
    const u = this.using;
    if (u && (u.due -= dt) <= 0) {
      const i = this.find(), food = i?.kind === "corpse" || i?.kind === "part"; u.due = 0.35;
      if (i && !(food && i.id === p.me.eats)) p.once.use = i.id;
      if (!u.held || (i && !food)) this.using = null;
    }
    p.step(dt);
    this.n = (this.n ?? 0) + 1; if (this.n % 6 === 0) this.show();
    this.dot(aim);
  }
  /** The mark that shows where a blow goes. */
  dot(aim) {
    const p = this.pilot, s = p.at({ state: 0 }), t = p.weapon("main"), far = this.foe ? aim.far : t?.reach !== undefined ? 6 : 12, e = $("aim");
    v1.set(s.x + Math.cos(aim.a) * far, s.z + p.table.height * 0.62, s.y + Math.sin(aim.a) * far); if (this.foe) v1.y = this.foe.pos.y + this.foe.r.height;
    v1.project(this.camera), (e.hidden = v1.z > 1), e.classList.toggle("on", !!this.foe), (e.style.transform = `translate(${((v1.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px,${((0.5 - v1.y * 0.5) * innerHeight).toFixed(1)}px)`);
  }
  show() {
    const p = this.pilot, i = this.find(), b = $("prompt"), eats = p.me.eats && p.w.eats;
    b.hidden = !i || !!eats; if (i) { const t = WEAPONS.has(i.kind) ? "Take the " + this.words.say(i.kind) : word(FIND[i.kind]); if ($("pr-t").textContent !== t) $("pr-t").textContent = t; }
    for (const slot of ["main", "off", "bite"]) { const w = p.weapon(slot), e = $("h-" + slot), t = word(BLOW[w?.how]) || "Gone"; if (e.firstElementChild.textContent !== t) e.firstElementChild.textContent = t; e.classList.toggle("wait", !w || p.ready[slot] > 3); }
    if (performance.now() - this.born > 14000) $("hint").classList.add("gone");
  }
}
