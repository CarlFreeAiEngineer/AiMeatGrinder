// Keeps the creature a person steers under their hands. The server decides everything, but its answer is
// always a moment old, so this runs the arena's own walking rules (`walk` in world.js) ahead of it: each
// answer sets the creature where the server says it was, and what was asked since is walked again from there.
// It knows nothing of the page, so tests/pilot_test.js can fly it against a real arena.

const STEP = 0.05; // seconds, one tick of the world
const TURN = Math.PI * 2, wrap = (a) => a - TURN * Math.floor((a + Math.PI) / TURN);
const SLOTS = ["main", "off", "bite"];
const STRAY = 3; // metres; further off than this, it is put right at once and not smoothly

export class Pilot {
  /**
   * `rules` is world.js, `table` the body's numbers, `place` the walls, floors and machines as the display has them,
   * `others` gives everyone else near as { x, y, z, table }, and `send` takes what goes to the server.
   */
  constructor(rules, table, place, others, send) {
    Object.assign(this, { rules, table, place, others, send });
    this.want = { x: 0, y: 0, a: null, hit: "none", far: 14 }, this.once = {}; // `once` is what is asked for a single time: use, drop
    this.w = null, this.was = null, this.off = { x: 0, y: 0, z: 0 }, this.log = [], this.n = 0, this.owed = 0, this.quiet = 0, this.lag = 0.1;
    this.ready = { main: 0, off: 0, bite: 0 }, this.asked = { main: 0, off: 0, bite: 0 }, this.strike = null;
    this.ground = { tick: 0, surge: 0, solid: Uint8Array.from(place.wall), floor: [...place.map.floor] };
  }

  /** The walls and floors as last told: doors, lifts and crushers move. */
  survey() {
    const { solid, floor } = this.ground, { map, wall, machines } = this.place;
    for (let i = 0; i < floor.length; i++) solid[i] = wall[i], floor[i] = map.floor[i];
    for (const m of machines) {
      if (m?.kind === "lift") for (const i of m.tiles) floor[i] = m.to;
      else if (m?.kind === "door") for (const i of m.tiles) solid[i] = m.to < 0.3 ? 1 : 0;
      else if (m?.kind === "crusher") for (const i of m.tiles) solid[i] = m.to > 0.6 ? 1 : 0;
    }
  }

  /** One tick of the body, asked to do `q`. */
  tick(w, q, others) {
    const long = Math.max(1, Math.hypot(q.x, q.y)); w.wantX = q.x / long, w.wantY = q.y / long, (w.wantA = q.a);
    if (Math.hypot(w.wantX, w.wantY) > 0.2) w.eats = 0;
    const g = this.ground; g.tick++, this.rules.walk(g, w);
    const at = Math.floor(w.y / 2) * this.place.map.w + Math.floor(w.x / 2), floor = g.floor[at] ?? w.z;
    if (w.air || w.z - floor > 0.6) { if (!w.air) w.air = true, (w.vz = 0); w.vz -= 22 * STEP, (w.z += w.vz * STEP); if (w.z <= floor) w.z = floor, (w.air = false), (w.vz = 0); }
    else w.z = floor;
    if (q.dash) w.kx += Math.cos(w.a) * q.dash, (w.ky += Math.sin(w.a) * q.dash);
    for (const o of others) { // nobody stands in anybody
      const dx = w.x - o.x, dy = w.y - o.y, d = Math.hypot(dx, dy), need = w.table.radius + o.table.radius; if (d >= need || !d || Math.abs(o.z - w.z) > 1.8) continue;
      const k = (Math.min(0.3, need - d) * o.table.mass) / (o.table.mass + w.table.mass) / d; this.rules.slide(g, w, w.table.radius, dx * k, dy * k);
    }
  }

  /** The server's word on where the creature was, and which of our messages it had by then. */
  told(m) {
    const [vx, vy, kx, ky, vz] = m.v, first = this.log.findIndex((q) => q.n === m.n), before = this.w && { x: this.w.x, y: this.w.y, z: this.w.z };
    if (first >= 0) this.log.splice(0, first + m.since); else if (this.log.length > 40) this.log.splice(0, this.log.length - 40);
    this.survey();
    const w = (this.w = { table: this.table, x: m.x, y: m.y, z: m.z, a: m.a, vx, vy, kx, ky, vz, air: m.air, legs: m.legs, eats: m.eats, frozen: 0, stun: this.ground.tick + m.stun, swing: m.swing && { attack: m.swing }, wantX: 0, wantY: 0, wantA: null }), others = this.others();
    const ahead = first >= 0 ? this.log : []; for (const q of ahead) this.tick(w, q, others);
    this.lag += (ahead.length * STEP - this.lag) * 0.1, (this.held = m.held), (this.parts = m.parts), (this.me = m);
    for (const s of SLOTS) if (this.asked[s] <= m.n) this.ready[s] = Math.max(0, m.ready[s] - ahead.length);
    if (!before) return void (this.was = { ...w });
    const o = this.off, dx = w.x - before.x, dy = w.y - before.y, dz = w.z - before.z;
    this.was.x += dx, (this.was.y += dy), (this.was.z += dz), (o.x -= dx), (o.y -= dy), (o.z -= dz);
    if (Math.hypot(o.x, o.y) > STRAY) o.x = o.y = o.z = 0;
  }

  /** What it strikes with in a slot. */
  weapon(slot) { return this.parts ? this.rules.attackOf({ table: this.table, armR: this.parts.armR, armL: this.parts.armL, main: this.held?.main, off: this.held?.off }, slot) : null; }

  step(dt) {
    if (!this.w) return;
    this.owed = Math.min(this.owed + dt, 0.5);
    let said = false; const others = this.owed >= STEP ? this.others() : [];
    for (; this.owed >= STEP; this.owed -= STEP) {
      const q = this.want, key = [q.x.toFixed(2), q.y.toFixed(2), q.hit].join(), asks = this.once.use !== undefined || this.once.drop;
      // Ten times a second, or at once when something changes
      if (!said && (asks || key !== this.key || (this.quiet += STEP) >= 0.095)) {
        said = true, (this.key = key), (this.quiet = 0), this.n++;
        this.send({ t: "act", n: this.n, x: +q.x.toFixed(3), y: +q.y.toFixed(3), a: q.a === null ? null : +q.a.toFixed(3), hit: q.hit, far: +q.far.toFixed(1), ...this.once }), (this.once = {});
      }
      this.log.push({ n: this.n, x: q.x, y: q.y, a: q.a }), this.log.length > 60 && this.log.shift();
      this.was = { x: this.w.x, y: this.w.y, z: this.w.z, a: this.w.a }, this.tick(this.w, q, others);
      // The blow is shown as it is asked for; whether it lands, the server says
      for (const s of SLOTS) if (this.ready[s] > 0) this.ready[s]--;
      if (this.strike && --this.strike.left <= 0) this.strike = null;
      const a = q.hit !== "none" && !this.strike && !this.ready[q.hit] && !this.w.air && this.w.stun <= this.ground.tick ? this.weapon(q.hit) : null;
      if (a?.dash) { const dash = a.dash * Math.ceil(this.w.legs / this.table.leg) / this.table.legs, last = this.log[this.log.length - 1]; last.dash = dash, (this.w.kx += Math.cos(this.w.a) * dash), (this.w.ky += Math.sin(this.w.a) * dash); }
      if (a) this.ready[q.hit] = a.cool, (this.asked[q.hit] = this.n + 1), (this.strike = { slot: q.hit, left: a.wind + 4 });
    }
    const k = Math.exp(-dt * 9), o = this.off; o.x *= k, (o.y *= k), (o.z *= k);
  }

  /** Where to draw it now, over what the news says of it. */
  at(s) {
    const { w, was, off } = this; if (!w) return s;
    const f = Math.min(1, this.owed / STEP), mix = (k) => was[k] + (w[k] - was[k]) * f;
    const state = this.strike ? 2 + SLOTS.indexOf(this.strike.slot) : w.air ? 8 : s.state === 5 && !w.eats ? 1 : s.state >= 2 && s.state <= 4 ? 1 : s.state;
    return { x: mix("x") + off.x, y: mix("y") + off.y, z: mix("z") + off.z, a: was.a + wrap(w.a - was.a) * f, state, hp: this.me.hp };
  }

  /**
   * Which way to strike when the person looks along `yaw`: a little help for a hand that is slower than a brain. The
   * foe nearest the middle of the view is led by the time a shot takes to be sent and to fly. `foes` are { x, y, z,
   * vx, vy, table, age }, `age` the seconds since that was true; `clear` says whether nothing is between.
   */
  aim(yaw, slot, foes, clear, wide = 1) {
    const w = this.w, t = this.weapon(slot); if (!w || !t) return { a: yaw, far: 14, foe: null };
    const range = t.reach !== undefined ? t.reach + this.table.radius + (t.dash ? 6 : 2) : t.range; let best = null, least = Infinity;
    for (const f of foes) {
      const d0 = Math.hypot(f.x - w.x, f.y - w.y); if (d0 > range + f.table.radius || Math.abs(f.z - w.z) > (t.reach !== undefined ? 2 : 8)) continue;
      const time = f.age + this.lag + t.wind * STEP + (t.speed ? d0 / t.speed : 0), x = f.x + f.vx * Math.min(0.8, time), y = f.y + f.vy * Math.min(0.8, time);
      const a = Math.atan2(y - w.y, x - w.x), gap = Math.min(Math.abs(wrap(a - yaw)), Math.abs(wrap(Math.atan2(f.y - w.y, f.x - w.x) - yaw))), cone = ((t.reach !== undefined ? 0.45 : 0.1) + Math.atan2(f.table.radius, d0)) * wide;
      if (gap > cone || gap + d0 * 0.01 > least || !clear(f)) continue;
      least = gap + d0 * 0.01, (best = { a, far: Math.hypot(x - w.x, y - w.y), foe: f });
    }
    return best ?? { a: yaw, far: 14, foe: null };
  }
}
