// Runs the machine full of Strays with nobody watching, and prints how lively and how fair it is.
//
//   deno run -A tests/measure.js [minutes] [seed]
//
// Without a seed it runs seeds 1 to 4 at the same time and prints them together.

import { STRAY } from "../game/brain/stray.js";
import { mind, program, think } from "../game/minds.js";
import { BODIES, RATE } from "../game/tables.js";
import { createWorld, publish, snapshot, spawn, step, STATE } from "../game/world.js";

const minutes = Number(Deno.args[0] ?? 10);
if (!Deno.args[1]) {
  const runs = await Promise.all([1, 2, 3, 4].map((n) => new Deno.Command(Deno.execPath(), { args: ["run", "-A", "--no-config", import.meta.url, String(minutes), String(n)], stderr: "inherit" }).output()));
  const texts = runs.map((run) => new TextDecoder().decode(run.stdout));
  console.log(texts.join("\n"));
  console.log("All together        kills a life, kills a minute lived, seconds a life");
  for (const name of Object.keys(BODIES)) {
    const all = texts.map((text) => JSON.parse(text.split("BODIES ")[1])[name]).reduce((a, b) => a.map((/** @type {number} */ n, /** @type {number} */ i) => n + b[i]));
    console.log(`${name.padEnd(20)}${(all[0] / all[1]).toFixed(2)}, ${((all[0] * 120) / all[2]).toFixed(2)}, ${(all[2] / 2 / all[1]).toFixed(0)}`);
  }
  Deno.exit(runs.some((run) => !run.success) ? 1 : 0);
}
const seed = Number(Deno.args[1] ?? 1);
const CREATURES = 50;
const MACHINES = ["grinder", "crusher", "saw", "fire", "acid", "door", "trapdoor", "spikes", "fall"];

const world = createWorld(seed);
const stray = program(STRAY);
const bodies = Object.keys(BODIES);
/** @type {Map<number, import("../game/minds.js").Mind>} */
const minds = new Map();
let next = 0;
const add = () => {
  const creature = spawn(world, { name: "Stray " + ++next, owner: "", body: bodies[next % bodies.length], stray: true });
  minds.set(creature.id, mind(world, creature, stray, {}));
};

/** @returns {Record<string, number>} */
const table = () => ({});
const causes = table(), killsBy = table(), deathsBy = table(), livedTicks = table();
/** @type {Map<number, { x: number, y: number, still: number }>} */
const places = new Map();
const count = (/** @type {Record<string, number>} */ into, /** @type {string} */ key) => (into[key] = (into[key] ?? 0) + 1);
let deaths = 0, shoves = 0, life = 0, seen = 0, fighting = 0, moving = 0, eating = 0, stuck = 0, stuckMost = 0, quiet = 0, lastHit = 0, longestQuiet = 0;
let steps = 0, turns = 0, late = 0, errors = 0, bytes = 0, worst = 0, worldMs = 0, mindMs = 0;
/** @type {number[]} */
const oldest = [];
const began = performance.now();

for (let tick = 0; tick < minutes * 60 * RATE; tick++) {
  if (minds.size < CREATURES && tick % 4 === 0) add();
  const t0 = performance.now();
  step(world);
  const t1 = performance.now();
  if (world.tick % 2 === 0) {
    publish(world);
    const list = world.events.splice(0);
    if (tick < 15 * RATE) lastHit = tick; // the first have only just dropped in
    if (list.some((event) => event.e === "hit" && event.by)) (longestQuiet = Math.max(longestQuiet, tick - lastHit)), (lastHit = tick);
    bytes += JSON.stringify(snapshot(world)).length + (list.length ? JSON.stringify(list).length : 0);
    think(world, [...minds.values()]);
    for (const mine of minds.values()) {
      steps += mine.used, turns++;
      if (mine.paused) late++;
      if (mine.error && errors++ < 3) console.log("A Stray's brain broke:", mine.error);
    }
  }
  const t2 = performance.now();
  worldMs += t1 - t0, mindMs += t2 - t1, worst = Math.max(worst, t2 - t0);
  for (const { creature, by, how } of world.deaths.splice(0)) {
    deaths++;
    count(causes, how);
    count(deathsBy, creature.body);
    const killer = world.creatures.get(by) ?? null;
    if (killer) count(killsBy, killer.body);
    if (killer && MACHINES.includes(how)) shoves++;
    life += world.tick - creature.born;
    if (killer) oldest.push(killer.kills);
    minds.delete(creature.id);
    places.delete(creature.id);
  }
  if (world.tick % 10 === 0) {
    let still = 0;
    for (const c of world.creatures.values()) {
      seen++;
      count(livedTicks, c.body);
      const fights = world.tick < c.shown || c.attack !== null;
      if (fights) fighting++;
      else if (c.eats) eating++;
      else if (Math.hypot(c.vx, c.vy) > 0.5) moving++;
      const place = places.get(c.id);
      if (!place || Math.hypot(place.x - c.x, place.y - c.y) > 1 || fights || c.eats) places.set(c.id, { x: c.x, y: c.y, still: world.tick });
      else if (world.tick - place.still > 5 * RATE) {
        still++;
        if (Deno.env.has("STUCK")) console.log("still:", c.body, c.x.toFixed(1), c.y.toFixed(1), c.z.toFixed(1), "tile", world.map.tiles[Math.floor(c.y / 2) * 48 + Math.floor(c.x / 2)], "want", c.wantX.toFixed(2), c.wantY.toFixed(2), "twitch", c.twitch, JSON.stringify(c.path[0]), "tick", world.tick);
      }
    }
    stuck += still;
    stuckMost = Math.max(stuckMost, still);
  }
}

const percent = (/** @type {number} */ n, /** @type {number} */ of) => ((100 * n) / (of || 1)).toFixed(1) + "%";
const sorted = (/** @type {Record<string, number>} */ of, /** @type {number} */ all) => Object.entries(of).sort((a, b) => b[1] - a[1]).map(([key, n]) => `${key} ${n} (${percent(n, all)})`).join(", ");
const byMachine = MACHINES.reduce((sum, how) => sum + (causes[how] ?? 0), 0);
const busy = performance.now() - began;
console.log(`seed ${seed}, ${minutes} minutes, ${CREATURES} creatures, ${world.map.areas.map((a) => a.name).join(", ")}`);
console.log(`deaths a minute     ${(deaths / minutes).toFixed(1)}; average life ${(life / deaths / RATE).toFixed(0)} s`);
console.log(`by machinery        ${percent(byMachine, deaths)}, of which shoved ${shoves}`);
console.log(`causes              ${sorted(causes, deaths)}`);
console.log(`kills by body       ${sorted(killsBy, Object.values(killsBy).reduce((a, b) => a + b, 0))}`);
console.log(`deaths by body      ${sorted(deathsBy, deaths)}`);
console.log(`kills per minute lived  ${bodies.map((b) => `${b} ${(((killsBy[b] ?? 0) * 120) / (livedTicks[b] ?? 1)).toFixed(2)}`).join(", ")}`);
console.log(`best run of kills   ${Math.max(0, ...oldest)}`);
console.log(`time spent          fighting ${percent(fighting, seen)}, moving ${percent(moving, seen)}, eating ${percent(eating, seen)}, idle ${percent(seen - fighting - moving - eating, seen)}`);
console.log(`stuck over 5 s      ${percent(stuck, seen)} of the time, at most ${stuckMost} at once; longest with no blow landed ${(longestQuiet / RATE).toFixed(1)} s`);
console.log(`brains              ${(steps / turns).toFixed(0)} steps a turn, late ${percent(late, turns)}, errors ${errors}`);
console.log(`line                ${(bytes / minutes / 60 / 1024).toFixed(1)} KB a second to each watcher`);
console.log(`processor           ${percent(busy / 1000, minutes * 60)} of one: rules ${percent(worldMs / 1000, minutes * 60)}, brains and news ${percent(mindMs / 1000, minutes * 60)}; worst tick ${worst.toFixed(1)} ms`);
console.log(`memory              ${(Deno.memoryUsage().heapUsed / 1e6).toFixed(0)} MB`);
console.log("BODIES " + JSON.stringify(Object.fromEntries(bodies.map((b) => [b, [killsBy[b] ?? 0, deathsBy[b] ?? 0, livedTicks[b] ?? 0]]))));
