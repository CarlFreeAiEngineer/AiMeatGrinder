// The rules, checked without a brain or a network: deno test -A tests/world_test.js

import { connected, DRAIN, makeDistrict, SIZE } from "../game/map.js";
import { wayFinder } from "../game/route.js";
import { BODIES, HAZARD } from "../game/tables.js";
import { CALLS, calls, createWorld, publish, snapshot, spawn, step, view } from "../game/world.js";
import { tables } from "./tables.js";

/** @param {unknown} ok @param {string} [what] */
function assert(ok, what = "") {
  if (!ok) throw new Error("Not so: " + what);
}
const bodies = Object.keys(BODIES);

/** A creature standing where the test wants it. @param {any} world @param {string} body @param {number} x @param {number} y */
function stand(world, body, x, y) {
  const c = spawn(world, { name: body, owner: "", body, stray: false });
  const z = world.floor[Math.floor(y / 2) * SIZE + Math.floor(x / 2)];
  Object.assign(c, { x, y, z, peak: z, air: false });
  return c;
}
/** The middle of the first tile that suits. @param {any} world @param {(tile: string, i: number) => boolean} suits */
function find(world, suits) {
  const i = [...world.map.tiles].findIndex(suits);
  return { i, x: (i % SIZE) * 2 + 1, y: Math.floor(i / SIZE) * 2 + 1 };
}

Deno.test("the same seed makes the same district, and every open tile reaches every other", () => {
  assert(JSON.stringify(makeDistrict(5)) === JSON.stringify(makeDistrict(5)), "same seed, same map");
  assert(makeDistrict(5).map.tiles !== makeDistrict(6).map.tiles, "another seed, another map");
  for (let seed = 0; seed < 150; seed++) {
    const { map, movers, pads, hideouts } = makeDistrict(seed);
    const start = 24 + 18 * SIZE;
    const main = connected(map.tiles, map.floor, map.links, movers, start);
    // Also with every trap sprung.
    const { trapAt } = createWorld(seed);
    const sprung = [...map.tiles];
    const floor = [...map.floor];
    trapAt.forEach((trap, i) => {
      if (!trap || trap.kind === "spikes") return;
      sprung[i] = trap.kind === "trapdoor" ? "G" : "~";
      floor[i] -= trap.kind === "bridge" ? 0.5 : 6;
    });
    const after = connected(sprung, floor, map.links, movers, start);
    let open = 0;
    for (let i = 0; i < map.tiles.length; i++) {
      if (map.tiles[i] === "#" || map.tiles[i] === "G") continue;
      open++;
      assert(main[i], `seed ${seed}, tile ${i} is cut off`);
      assert(after[i] || sprung[i] === "G", `seed ${seed}, tile ${i} is cut off once the traps are sprung`);
    }
    assert(open > 1200, "room to fight");
    assert(map.areas.length >= 6 && map.chutes.length >= 10 && pads.length >= 15 && trapAt.filter((trap) => trap).length >= 10 && hideouts.open.length > 200, "areas, chutes, items and traps");
    assert(map.tiles.length === SIZE * SIZE && map.floor.length === SIZE * SIZE, "a value for every tile");
  }
});

Deno.test("a route leads from every tile to every hall", () => {
  const { map, movers } = makeDistrict(3);
  const route = wayFinder(map, movers);
  for (const chute of map.chutes) {
    for (let i = 0; i < map.tiles.length; i += 7) {
      if (map.tiles[i] === "#" || map.tiles[i] === "G") continue;
      let x = (i % SIZE) * 2 + 1;
      let y = Math.floor(i / SIZE) * 2 + 1;
      for (let k = 0; k < 60 && (x !== chute.x || y !== chute.y); k++) {
        const points = route(x, y, chute.x, chute.y);
        assert(points.length > 0 && points.length <= 8, "one to eight points");
        ({ x, y } = points[points.length - 1]);
      }
      assert(x === chute.x && y === chute.y, `from tile ${i} to ${chute.x}, ${chute.y}`);
    }
  }
});

Deno.test("the same seed and the same calls give the same fight", () => {
  const run = () => {
    const world = createWorld(9);
    for (let k = 0; k < 20; k++) spawn(world, { name: "c" + k, owner: "", body: bodies[k % 5], stray: true });
    const able = [...world.creatures.values()].map((c) => ({ c, able: calls(world, c) }));
    for (let t = 0; t < 600; t++) {
      if (t % 20 === 0) {
        for (const { able: a } of able) {
          a.move.fn([a.rand.fn([]) - 0.5, a.rand.fn([]) - 0.5]);
          a.attack.fn([["main", "off", "bite"][t % 3]]);
        }
      }
      step(world);
    }
    publish(world);
    return JSON.stringify(view(world));
  };
  assert(run() === run(), "the same end");
});

Deno.test("a shove into the Grinder is the shover's kill", () => {
  const world = createWorld(1);
  const victim = stand(world, "wretch", DRAIN.x - 7.5, DRAIN.y);
  victim.stray = true; // a kill always counts on a Stray
  const brute = stand(world, "brute", DRAIN.x - 9.4, DRAIN.y);
  brute.a = 0;
  const able = calls(world, brute);
  able.attack.fn(["main"]);
  for (let t = 0; t < 9; t++) step(world);
  able.move.fn([-1, 0]);
  for (let t = 0; t < 60 && !victim.dead; t++) step(world);
  const [death] = world.deaths;
  assert(victim.dead && death.how === "grinder" && death.by === brute.id && brute.shoves === 1, JSON.stringify([victim.dead, death?.how, death?.by]));
  assert(![...world.items.values()].some((item) => item.view.kind === "corpse"), "the Grinder leaves nothing");
});

Deno.test("the Grinder needs no help to kill, and gets nobody a kill", () => {
  const world = createWorld(1);
  const c = stand(world, "hound", DRAIN.x + 4.5, DRAIN.y);
  for (let t = 0; t < 60; t++) step(world);
  assert(c.dead && world.deaths[0].by === 0, "dead by itself");
});

Deno.test("a crusher kills what is under it", () => {
  const world = createWorld(2);
  const spot = find(world, (tile) => tile === "C");
  const c = stand(world, "brute", spot.x, spot.y);
  for (let t = 0; t < 130 && !c.dead; t++) step(world);
  assert(c.dead && world.deaths[0].how === "crusher", "crushed");
});

Deno.test("a trap is told of only once it goes off, and is mended later", () => {
  const world = createWorld(4);
  const i = world.trapAt.findIndex((trap) => trap?.kind === "trapdoor");
  assert(!JSON.stringify(view(world)).includes("trap"), "nothing in the picture gives it away");
  assert(world.map.tiles[i] === ".", "it looks like floor");
  const c = stand(world, "wretch", (i % SIZE) * 2 + 1, Math.floor(i / SIZE) * 2 + 1);
  for (let k = 0; k < 40 && !c.dead; k++) step(world);
  assert(c.dead && world.deaths[0].how === "trapdoor", "it kills");
  assert(world.map.tiles[i] === "G" && world.events.some((e) => e.e === "map" && e.i === i), "and everyone is told");
  for (let k = 0; k < HAZARD.trapOpen + 60; k++) step(world);
  assert(world.map.tiles[i] === ".", "it is floor again");
  assert(world.trapAt.some((trap) => trap?.kind === "trapdoor"), "and another is hidden somewhere");
});

Deno.test("parts come off, drop what they held, and can be eaten", () => {
  const world = createWorld(1);
  const spot = world.map.chutes[0];
  const victim = stand(world, "wretch", spot.x, spot.y);
  victim.armR = 1;
  victim.armL = 0;
  victim.main = { kind: "cleaver", ammo: 0 };
  const eater = stand(world, "stalker", spot.x - 1.6, spot.y);
  eater.a = 0;
  eater.energy = 20;
  const able = calls(world, eater);
  able.attack.fn(["main", "arms"]);
  for (let t = 0; t < 400 && victim.armR > 0; t++) step(world), Object.assign(victim, { x: spot.x, y: spot.y, kx: 0, ky: 0 });
  assert(victim.armR === 0 && victim.main === null, "the arm is gone, and the cleaver with it");
  const kinds = [...world.items.values()].map((item) => item.view.kind);
  assert(kinds.includes("cleaver") && kinds.includes("part"), "both lie on the floor");
  const part = /** @type {any} */ ([...world.items.values()].find((item) => item.view.kind === "part"));
  able.attack.fn(["none"]);
  // Nobody eats within a second of a blow.
  for (let t = 0; t < 21; t++) Object.assign(eater, { x: part.x, y: part.y, z: part.z }), step(world);
  able.use.fn([part.view.id]);
  const before = eater.energy;
  for (let t = 0; t < 20; t++) step(world);
  assert(eater.energy > before + 5 && !world.items.has(part.view.id), "eaten");
});

Deno.test("nothing a brain can send breaks the world", () => {
  const world = createWorld(7);
  const c = stand(world, "wretch", world.map.chutes[0].x, world.map.chutes[0].y);
  const able = calls(world, c);
  const junk = [undefined, null, NaN, Infinity, -Infinity, 1e308, -1, "main", "x".repeat(5000), "\u202e\u0000<b>", {}, [], [[]], [null, { x: NaN }], { x: {} }, true, () => 1];
  assert(Object.keys(able).join() === CALLS.join(), "CALLS names them all");
  for (const [name, { cost, fn }] of Object.entries(able)) {
    assert(cost > 0, name + " costs something");
    for (const a of junk) for (const b of junk) fn([a, b, a]);
    fn([]);
  }
  for (let t = 0; t < 40; t++) step(world), publish(world);
  assert(Number.isFinite(c.x + c.y + c.z + c.a + c.energy), "still somewhere");
  const text = JSON.stringify(view(world));
  assert(!text.includes("null,null") && c.told.thought.length <= 80 && c.told.marks.length <= 8 && c.told.path.length <= 16, "and still short");
});

Deno.test("nobody ends up inside a wall", () => {
  const world = createWorld(11);
  const able = bodies.flatMap((body) => [0, 1, 2, 3].map((k) => calls(world, spawn(world, { name: body + k, owner: "", body, stray: true }))));
  for (let t = 0; t < 3000; t++) {
    if (t % 15 === 0) for (const a of able) a.move.fn([a.rand.fn([]) - 0.5, a.rand.fn([]) - 0.5]), a.attack.fn(["main"]);
    step(world);
    for (const c of world.creatures.values()) assert(world.map.tiles[Math.floor(c.y / 2) * SIZE + Math.floor(c.x / 2)] !== "#", `${c.body} at ${c.x}, ${c.y}`);
  }
});

Deno.test("a snapshot is rows of numbers, and only what changed", () => {
  const world = createWorld(1);
  spawn(world, { name: "a", owner: "", body: "hound", stray: true });
  step(world);
  snapshot(world);
  step(world), step(world);
  const news = snapshot(world);
  assert(news.c.length === 1 && news.c[0].length === 7 && news.k === 3, "one row of seven");
  assert(news.m.length < world.movers.length, "not every mover");
});

Deno.test("game/world.md holds the game's own numbers", async () => {
  const page = await Deno.readTextFile(new URL("../game/world.md", import.meta.url));
  for (const table of tables) assert(page.includes(table), "this table is out of date; see tests/tables.js:\n" + table);
});
