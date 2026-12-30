// The part of the display that keeps a person's creature under their hands, flown against a real arena over
// a slow line: deno test -A tests/pilot_test.js

import * as rules from "../game/world.js";
import { BODIES } from "../game/tables.js";
import { Pilot } from "../game/view/pilot.js";

/** @param {unknown} ok @param {string} what */
function assert(ok, what) {
  if (!ok) throw new Error("Not so: " + what);
}

/** Fly one body for a while. @param {string} body @param {number} delay ticks each way @param {number} seed */
function fly(body, delay, seed) {
  const world = rules.createWorld(seed), dice = rules.createWorld(seed + 100).rand;
  const c = rules.spawn(world, { name: "Ada", owner: "", body, stray: false, human: true }), able = rules.calls(world, c);
  const place = {
    wall: Uint8Array.from(world.map.tiles, (t) => (t === "#" ? 1 : 0)), map: { w: world.map.w, get floor() { return world.map.floor; } },
    get machines() { return world.movers.map(({ kind, tiles, v }) => ({ kind, tiles, to: v })); },
  };
  /** @type {any[]} */ const up = [], down = [];
  const pilot = new Pilot(rules, BODIES[body], place, () => [], (/** @type {any} */ m) => up.push([world.tick + delay, m]));
  const told = { n: 0, since: 0 };
  /** Where the creature really was after each message, to compare with where the pilot showed it. @type {Map<string, number[]>} */
  const truth = new Map();
  const wrong = [], jumps = [];
  let shown = null, strikes = 0, blows = 0;
  for (let t = 0; t < 40 * 20 && !c.dead; t++) {
    while (up.length && up[0][0] <= world.tick) {
      const [, m] = up.shift(); told.n = m.n, (told.since = 0);
      able.move.fn([m.x, m.y]), able.face.fn([m.a]), able.attack.fn([m.hit, "body", m.far]);
    }
    told.since++;
    c.trunk = BODIES[body].body, (c.head = BODIES[body].head), (c.legs = BODIES[body].leg * BODIES[body].legs), (c.energy = 100); // so that it lives
    const was = c.ready.main; rules.step(world); if (c.ready.main !== was) blows++;
    truth.set(told.n + ":" + told.since, [c.x, c.y]);
    if (world.tick % 2 === 0) down.push([world.tick + delay, { n: told.n, since: told.since, x: c.x, y: c.y, z: c.z, a: c.a, v: [c.vx, c.vy, c.kx, c.ky, c.vz], air: c.air, stun: Math.max(0, c.stun - world.tick), swing: c.swing && { reach: c.swing.attack.reach, dash: c.swing.attack.dash }, eats: c.eats, legs: c.legs, ready: { main: Math.max(0, c.ready.main - world.tick), off: 0, bite: 0 }, parts: { armL: c.armL, armR: c.armR }, held: { main: null, off: null }, hp: 100 }]);
    while (down.length && down[0][0] <= world.tick) pilot.told(down.shift()[1]);
    if (t % 13 === 0) { const a = dice() * 6.28, go = dice() < 0.15 ? 0 : 1; pilot.want = { x: Math.cos(a) * go, y: Math.sin(a) * go, a: dice() * 6.28, hit: dice() < 0.3 ? "main" : "none", far: 14 }; }
    // Three pictures for each tick, as on a screen
    for (let k = 0; k < 3; k++) {
      const hit = pilot.strike; pilot.step(0.05 / 3); if (pilot.strike && pilot.strike !== hit) strikes++;
      if (!pilot.w || t < 60) continue;
      const p = pilot.at({ state: 0 });
      if (shown) jumps.push(Math.hypot(p.x - shown.x, p.y - shown.y));
      shown = p;
    }
    if (t >= 60 && pilot.log.length) { const q = pilot.log[pilot.log.length - 1], since = pilot.log.filter((l) => l.n === q.n).length; wrong.push([q.n + ":" + since, pilot.w.x, pilot.w.y]); }
  }
  const far = wrong.filter(([key]) => truth.has(key)).map(([key, x, y]) => { const [X, Y] = /** @type {number[]} */ (truth.get(key)); return Math.hypot(x - X, y - Y); }).sort((a, b) => a - b);
  jumps.sort((a, b) => a - b);
  return { body, delay, n: far.length, half: far[far.length >> 1], most: far[Math.floor(far.length * 0.95)], jump: jumps[Math.floor(jumps.length * 0.995)] ?? 0, strikes, blows };
}

Deno.test("the creature a person steers is shown where the server will put it, on a slow line too", () => {
  for (const [body, delay, seed] of /** @type {[string, number, number][]} */ ([["hound", 1, 1], ["hound", 4, 2], ["brute", 3, 3], ["stalker", 3, 4], ["crawler", 2, 5], ["wretch", 6, 6]])) {
    const r = fly(body, delay, seed), speed = BODIES[body].speed;
    console.log("     ", JSON.stringify(r, (_, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v)));
    assert(r.n > 200, "enough to go by");
    assert(r.half < 0.05 && r.most < 0.8, `${body} is where it is shown: half within ${r.half}, most within ${r.most}`);
    assert(r.jump < (speed * 0.05) / 3 * 3 + 0.15, `${body} moves smoothly: ${r.jump} between two pictures`);
    assert(Math.abs(r.strikes - r.blows) <= Math.max(3, r.blows * 0.25), `${body} shows as many blows as it strikes: ${r.strikes} for ${r.blows}`);
  }
});

Deno.test("a strike is turned to the foe near the middle of the view, and led", () => {
  const world = rules.createWorld(1), place = { wall: new Uint8Array(48 * 48), map: { w: 48, floor: world.map.floor.map(() => 0) }, machines: [] };
  const pilot = new Pilot(rules, BODIES.wretch, place, () => [], () => {});
  pilot.told({ n: 0, since: 0, x: 20, y: 20, z: 0, a: 0, v: [0, 0, 0, 0, 0], air: false, stun: 0, swing: null, eats: 0, legs: 120, ready: { main: 0, off: 0, bite: 0 }, parts: { armL: 60, armR: 60 }, held: { main: { kind: "nailgun", ammo: 9 }, off: null }, hp: 100 });
  const foe = (/** @type {any} */ more) => ({ x: 34, y: 20, z: 0, vx: 0, vy: 0, table: BODIES.hound, age: 0.1, ...more });
  const yes = () => true;
  assert(Math.abs(pilot.aim(0.06, "main", [foe({})], yes).a) < 0.001, "turned to it");
  assert(pilot.aim(0, "main", [foe({ vy: 8 })], yes).a > 0.1, "led");
  assert(pilot.aim(0.6, "main", [foe({})], yes).a === 0.6, "not when it is far from the middle");
  assert(pilot.aim(0.06, "main", [foe({})], () => false).a === 0.06, "not through a wall");
  assert(pilot.aim(0, "bite", [foe({})], yes).foe === null, "not out of reach");
});
