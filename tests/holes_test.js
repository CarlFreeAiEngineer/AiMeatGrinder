// One test for each hole that a player found and used (game/exploits.json), or that let nobody win fairly.
// Each of them fails on the rules as they were before the hole was closed.

import { createCipheriv } from "node:crypto";
import server from "../game/game.js";
import { STRAY } from "../game/brain/stray.js";
import { mind, program, think } from "../game/minds.js";
import * as random from "../game/random.js";
import { WEAPONS } from "../game/tables.js";
import { calls, createWorld, publish, spawn, step, view } from "../game/world.js";

/** @param {unknown} ok @param {string} [what] */
function assert(ok, what = "") {
  if (!ok) throw new Error("Not so: " + what);
}
const SIZE = 48;
/** @param {number} n */
const secret = (n) => Uint32Array.from({ length: 8 }, (_, i) => n * 1000 + i);
/** @param {any} world */
const trapped = (world) => [...world.trapAt].flatMap((trap, i) => (trap === null || trap === -1 ? [] : [i]));
/** @param {any} world @param {string} body @param {number} x @param {number} y @param {boolean} [stray] */
function stand(world, body, x, y, stray = false) {
  const c = spawn(world, { name: body, owner: "", body, stray });
  const z = world.floor[Math.floor(y / 2) * SIZE + Math.floor(x / 2)];
  return Object.assign(c, { x, y, z, peak: z, air: false });
}
/** A stretch of level floor along x with nothing on it, `long` tiles, away from the Drain. @param {any} world @param {number} long */
function stretch(world, long) {
  const { tiles, floor } = world.map;
  for (let y = 2; y < 46; y++) {
    for (let x = 2; x <= 46 - long; x++) {
      const row = Array.from({ length: long }, (_, k) => y * SIZE + x + k);
      if (row.every((i) => tiles[i] === "." && !trapped(world).includes(i) && floor[i] === floor[row[0]]) && Math.abs(y - 24) > 10) return { x: x * 2 + 1, y: y * 2 + 1 };
    }
  }
  throw new Error("no such stretch");
}

Deno.test("The Velvet Key: the map gives away nothing that is hidden", () => {
  const a = createWorld(5, secret(1));
  const b = createWorld(5, secret(2));
  assert(a.map.tiles === b.map.tiles, "the same seed is the same place");
  assert(JSON.stringify(trapped(a)) !== JSON.stringify(trapped(b)), "other traps");
  assert(JSON.stringify(a.rhythms) !== JSON.stringify(b.rhythms), "other rhythms");
  const kinds = (/** @type {any} */ w) => view(w).items.map((/** @type {any} */ i) => i.kind).join();
  assert(kinds(a) !== kinds(b), "other items");
  assert(a.rand() !== b.rand(), "other dice");
  assert(JSON.stringify(trapped(createWorld(5, secret(1)))) === JSON.stringify(trapped(a)), "and the same secret the same again");
});

Deno.test("The Velvet Key: a trap may be almost anywhere there is open floor", () => {
  const seen = new Set();
  for (let n = 0; n < 150; n++) for (const i of trapped(createWorld(5, secret(n)))) seen.add(i);
  assert(seen.size > 200, `only ${seen.size} tiles were ever trapped`);
  const halls = createWorld(5).map.areas.filter((/** @type {any} */ a) => [...seen].filter((i) => i % SIZE >= a.x && i % SIZE < a.x + a.w && Math.floor(i / SIZE) >= a.y && Math.floor(i / SIZE) < a.y + a.h).length > 5);
  assert(halls.length >= 7, "in nearly every hall");
});

Deno.test("The Velvet Key: the hidden numbers are ChaCha20's, and each stream is its own", () => {
  const key = secret(7);
  const next = random.secretStream(key, 3);
  const iv = new Uint8Array(Uint32Array.of(0, 0, 3, 0x47524e44).buffer);
  const cipher = createCipheriv("chacha20", new Uint8Array(key.buffer), iv);
  const bytes = new Uint8Array(cipher.update(new Uint8Array(256)));
  const words = new Uint32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + 256));
  for (const word of words) assert(next() === word / 4294967296, "the same as the cipher's");
  assert(random.secretStream(key, 3)() !== random.secretStream(key, 4)(), "another stream, other numbers");
});

Deno.test("The Velvet Key: the server's secret is not its seed", () => {
  const real = crypto.getRandomValues;
  let most = 0;
  let fill = 0;
  const starts = [1, 2].map((n) => {
    // The same short values (the seed), but another secret.
    crypto.getRandomValues = /** @type {any} */ ((/** @type {Uint32Array} */ list) => ((most = Math.max(most, list.byteLength)), (fill = list.byteLength < 16 ? 77 : n), list.fill(fill)));
    /** @type {any[]} */
    const got = [];
    const game = { send: (/** @type {any} */ _, /** @type {any} */ data) => void got.push(structuredClone(data)), load: () => undefined, save() {}, timer() {}, offer() {} };
    server.start(game);
    server.join(game, { conn: 1, who: "guest:a", id: null, name: "Guest", guest: "guest:a" });
    return got[0];
  });
  crypto.getRandomValues = real;
  assert(most >= 16, "at least 128 bits");
  assert(JSON.stringify(starts[0].map.areas) === JSON.stringify(starts[1].map.areas) && JSON.stringify(starts[0].items) !== JSON.stringify(starts[1].items), "same place, other things on its pads");
  assert(Number.isInteger(starts[0].k) && starts[0].k > 0, "and hello says what tick it is");
});

Deno.test("The Hungry Fist: nobody eats while striking, or while being struck", () => {
  const world = createWorld(1);
  const at = stretch(world, 4);
  const eater = stand(world, "brute", at.x, at.y);
  const other = stand(world, "crawler", at.x + 2.4, at.y);
  eater.a = 0;
  eater.trunk = 60;
  const food = stand(world, "brute", at.x, at.y);
  food.trunk = 0.1;
  const starve = calls(world, other);
  starve.attack.fn(["bite"]);
  for (let t = 0; t < 40 && !food.dead; t++) (other.a = Math.PI), step(world);
  if (!food.dead) throw new Error("the corpse was not made");
  starve.attack.fn(["none"]);
  const corpse = /** @type {any} */ ([...world.items.values()].find((item) => item.view.kind === "corpse"));
  const able = calls(world, eater);
  const before = eater.trunk + 5; // one bite may go down before the first blow starts
  for (let t = 0; t < 100; t++) {
    if (t % 2 === 0) able.use.fn([corpse.view.id]), able.attack.fn([eater.ready.main <= eater.ready.off ? "main" : "off"]);
    Object.assign(other, { x: at.x + 2.4, y: at.y, kx: 0, ky: 0, trunk: 200, head: 100 });
    step(world);
  }
  assert(eater.trunk <= before, `it healed ${Math.round(eater.trunk - before + 5)} while striking`);
  able.attack.fn(["none"]);
  Object.assign(other, { x: at.x, y: 3 });
  for (let t = 0; t < 40; t++) able.use.fn([corpse.view.id]), step(world);
  assert(eater.trunk > before + 20, "left in peace, it eats");
});

Deno.test("the gantry is a gamble: arms reach it, a saw runs along it, two stairs lead up, and no gun is fed there", () => {
  for (let seed = 1; seed < 9; seed++) {
    const world = createWorld(seed);
    const { tiles, floor, areas } = world.map;
    const hall = /** @type {any} */ (areas.find((/** @type {any} */ a) => a.theme === "iron"));
    const right = hall.x > 20;
    const at = (/** @type {number} */ x, /** @type {number} */ y) => y * SIZE + (right ? SIZE - 1 - x : x);
    const saws = Array.from({ length: 18 }, (_, k) => tiles[at(2, 15 + k)] === "S").filter(Boolean).length;
    assert(saws >= 16, "a saw along the wall");
    let steps = 0;
    for (let y = 15; y < 33; y++) if (floor[at(4, y)] === 2.5) steps++;
    assert(steps === 2, "two stairs");
    for (const pad of world.pads) {
      const high = floor[Math.floor(pad.y / 2) * SIZE + Math.floor(pad.x / 2)] >= 2.5;
      assert(!high || !pad.kinds.some((/** @type {string} */ kind) => WEAPONS[kind]?.ammo || kind === "ammo"), "no gun and no ammo up there");
    }
    const y = 2 * Array.from({ length: 18 }, (_, k) => 15 + k).findIndex((y) => floor[at(4, y)] === 0 && tiles[at(4, y)] === "." && tiles[at(5, y)] === "." && tiles[at(3, y)] === ".") + 31;
    const m = (/** @type {number} */ x) => (right ? 96 - x : x);
    for (const body of ["stalker", "brute"]) {
      const shooter = stand(world, "wretch", m(7), y);
      const below = stand(world, body, m(9.2), y);
      const able = calls(world, below);
      able.face.fn([right ? 0 : Math.PI]);
      able.attack.fn(["main"]);
      for (let t = 0; t < 30; t++) step(world);
      assert(below.damage > 0, `a ${body} reaches the edge (seed ${seed})`);
      for (const c of [shooter, below]) world.creatures.delete(c.id);
    }
  }
});

Deno.test("a Stray that is shot from afar leaves easier prey and goes for the gun", () => {
  let answered = 0;
  const tries = 12;
  for (let n = 0; n < tries; n++) {
    const world = createWorld(n);
    // Somebody helpless stands close by on the other side, and is the easier prey.
    const at = stretch(world, 13);
    at.x += 8;
    const stray = stand(world, ["hound", "brute", "stalker", "crawler"][n % 4], at.x, at.y, true);
    const bait = stand(world, "wretch", at.x - 7, at.y);
    const shooter = stand(world, "wretch", at.x + 16, at.y);
    shooter.main = { kind: "nailgun", ammo: 9999 };
    const minds = [mind(world, stray, program(STRAY), {})];
    const able = calls(world, shooter);
    // Put back where they were until the first hit: what counts is what it does then.
    let first = 0;
    let done = false;
    for (let t = 0; t < 240 && !done; t++) {
      able.face.fn([Math.atan2(stray.y - shooter.y, stray.x - shooter.x)]);
      able.attack.fn(["main"]);
      step(world);
      Object.assign(shooter, { x: at.x + 16, y: at.y, kx: 0, ky: 0 });
      Object.assign(bait, { x: at.x - 7, y: at.y, kx: 0, ky: 0, trunk: 165, head: 75 });
      if (!first) {
        Object.assign(stray, { x: at.x, y: at.y });
        if (stray.hurtAt) first = t;
      } else if (stray.dead) break;
      else if (Math.hypot(stray.x - shooter.x, stray.y - shooter.y) < 6.5) done = true;
      if (world.tick % 2 === 0) publish(world), think(world, minds);
    }
    if (done) answered++;
  }
  assert(answered >= 9, `${answered} of ${tries} went for the gun`);
});

Deno.test("helpless creatures are worth nothing", () => {
  /** @param {boolean} stray @param {(victim: any, killer: any) => void} before */
  const kill = (stray, before) => {
    const world = createWorld(1);
    const at = stretch(world, 4);
    const killer = stand(world, "brute", at.x, at.y);
    const victim = stand(world, "hound", at.x + 2, at.y, stray);
    killer.a = 0;
    before(victim, killer);
    victim.trunk = 1;
    victim.head = 1;
    calls(world, killer).attack.fn(["main"]);
    for (let t = 0; t < 60 && !victim.dead; t++) step(world), Object.assign(victim, { x: at.x + 2, y: at.y });
    assert(victim.dead, "killed");
    return killer.kills;
  };
  /** @param {any} from @param {number} id @param {number} much */
  const drew = (from, id, much) => (from.damage += much, from.blood?.set(id, much));
  assert(kill(false, () => {}) === 0, "one that never fought does not count");
  assert(kill(false, (victim, killer) => drew(victim, killer.id, 70)) === 0, "nor one that only scratched its killer");
  assert(kill(false, (victim, killer) => drew(victim, killer.id, 130)) === 1, "one that fought its killer does");
  assert(kill(false, (victim) => drew(victim, 999, 70)) === 1, "or that fought others");
  assert(kill(true, () => {}) === 1, "and so does any Stray");
});

Deno.test("a switch costs energy and rests for half a minute", () => {
  const world = createWorld(1);
  const button = /** @type {any} */ ([...world.items.values()].find((item) => item.view.kind === "switch"));
  const c = stand(world, "wretch", button.x, button.y);
  const able = calls(world, c);
  const pulls = () => world.events.filter((e) => e.e === "noise" && e.kind === "switch").length;
  able.use.fn([button.view.id]);
  assert(pulls() === 1 && c.energy < 95, "it works, at a price");
  for (let t = 0; t < 400; t++) Object.assign(c, { x: button.x, y: button.y, trunk: 100, head: 60, energy: 90 }), step(world);
  able.use.fn([button.view.id]);
  assert(pulls() === 1, "not again after 20 seconds");
});

Deno.test("the list of exploits is in order", async () => {
  const list = JSON.parse(await Deno.readTextFile(new URL("../game/exploits.json", import.meta.url)));
  assert(list.length >= 2 && list[0].name === "The Velvet Key" && list[1].name === "The Hungry Fist", "the first two");
  for (const { name, by, what, kills, found, patched } of list) {
    assert(name && by && what && !what.includes("\n") && Number.isInteger(kills) && /^\d{4}-\d\d-\d\d$/.test(found) && /^\d{4}-\d\d-\d\d$/.test(patched), name);
  }
});
