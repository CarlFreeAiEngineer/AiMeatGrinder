// The game server, driven as the host would drive it but on a clock of the test's own:
// deno test -A tests/game_test.js

import server from "../game/game.js";
import { STRAY } from "../game/brain/stray.js";

/** @param {unknown} ok @param {string} [what] */
function assert(ok, what = "") {
  if (!ok) throw new Error("Not so: " + what);
}

/** A host in miniature: it keeps what is saved, rings the timer, and remembers what each player was sent. */
function host() {
  const real = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  /** @type {Map<string, string>} */
  const saved = new Map();
  /** @type {Map<number, any[]>} */
  const got = new Map();
  /** @type {any[]} */
  const offers = [];
  /** @type {number | null} */
  let due = null;
  let longest = 0;
  const game = {
    send(/** @type {any} */ player, /** @type {any} */ data) {
      const text = JSON.stringify(data);
      longest = Math.max(longest, text.length);
      if (!got.has(player.conn)) got.set(player.conn, []);
      got.get(player.conn)?.push(JSON.parse(text));
    },
    load: (/** @type {string} */ key) => (saved.has(key) ? JSON.parse(/** @type {string} */ (saved.get(key))) : undefined),
    save: (/** @type {string} */ key, /** @type {unknown} */ value) => void (value === undefined ? saved.delete(key) : saved.set(key, JSON.stringify(value))),
    timer: (/** @type {number | null} */ ms) => void (due = ms === null ? null : now + ms),
    offer: (/** @type {any} */ player, /** @type {any[]} */ records) => void offers.push({ id: player.id, records }),
  };
  let conns = 0;
  const person = (/** @type {string} */ guest, /** @type {string | null} */ id = null) => ({ conn: ++conns, who: id ? "player:" + id : "guest:" + guest, id, name: id ? "Ada" : "Guest", guest: "guest:" + guest, records: [] });
  return {
    game, saved, got, offers, person,
    get longest() {
      return longest;
    },
    get due() {
      return due;
    },
    /** @param {number} ms */
    run(ms) {
      const end = now + ms;
      while (due !== null && due <= end) {
        now = Math.max(now, due);
        due = null;
        server.timer(game);
      }
      now = end;
    },
    /** @param {any} player @param {string} t */
    last: (player, t) => (got.get(player.conn) ?? []).findLast((m) => m.t === t),
    end: () => void (Date.now = real),
  };
}

const QUIET = `function turn(me, world, memory) {
  memory.turns = (memory.turns || 0) + 1;
  if (me.orders.length) log("order: " + me.orders[me.orders.length - 1].text);
  if (memory.turns % 10 === 0) log("turn " + memory.turns);
  think("I sit still.");
}`;

Deno.test("a watcher is given everything, then the changes", () => {
  const h = host();
  server.start(h.game);
  const ada = h.person("a");
  server.join(h.game, ada);
  server.message(h.game, ada, { t: "watch", on: true });
  const hello = h.last(ada, "hello");
  assert(hello.you === null && hello.map.tiles.length === 48 * 48 && hello.creatures.length > 10 && hello.items.length > 10 && hello.movers.length > 10, "hello");
  h.run(30_000);
  const all = h.got.get(ada.conn) ?? [];
  const snaps = all.filter((m) => m.t === "s");
  assert(Math.abs(snaps.length - 300) < 12, `about ten snapshots a second, not ${snaps.length / 30}`);
  assert(snaps[snaps.length - 1].c.length === 50, "fifty creatures");
  assert(h.longest < 64 * 1024, `the longest message is ${h.longest}`);
  // Following the news from the hello gives the same world a newcomer is told of.
  const creatures = new Map(hello.creatures.map((/** @type {any} */ c) => [c.id, c]));
  const items = new Map(hello.items.map((/** @type {any} */ i) => [i.id, i]));
  for (const m of all) {
    for (const [id, x, y, z] of m.i ?? []) items.set(id, { ...items.get(id), x, y, z });
    for (const e of m.t === "e" ? m.list : []) {
      if (e.e === "spawn") creatures.set(e.c.id, e.c);
      else if (e.e === "die") creatures.delete(e.id);
      else if (e.e === "parts") creatures.set(e.id, { ...creatures.get(e.id), parts: e.parts, energy: e.energy, held: e.held });
      else if (e.e === "thought") creatures.set(e.id, { ...creatures.get(e.id), thought: e.text });
      else if (e.e === "limb") items.set(e.item.id, e.item);
      else if (e.e === "item") e.gone ? items.delete(e.id) : items.set(e.item.id, e.item);
    }
  }
  const late = h.person("b");
  server.join(h.game, late);
  const now = h.last(late, "hello");
  const sort = (/** @type {any} */ list) => JSON.stringify([...list].sort((a, b) => a.id - b.id).map(({ id, kind, x, y }) => [id, kind, x, y]));
  assert(sort(items.values()) === sort(now.items), "the same items");
  assert(now.creatures.length === creatures.size && now.creatures.every((/** @type {any} */ c) => JSON.stringify([c.parts, c.thought, c.held]) === JSON.stringify([creatures.get(c.id)?.parts, creatures.get(c.id)?.thought, creatures.get(c.id)?.held])), "the same creatures");
  h.end();
});

Deno.test("a fighter goes in, is refused twice, takes orders, is swapped, and outlives its owner's line", () => {
  const h = host();
  server.start(h.game);
  const ada = h.person("a");
  server.join(h.game, ada);
  server.message(h.game, ada, { t: "enter", name: "Tally\u202e\n", body: "wretch", code: QUIET });
  const { id } = h.last(ada, "mine");
  h.run(5000);
  const hello = (server.join(h.game, h.person("z")), h.last({ conn: 2 }, "hello"));
  const seen = hello.creatures.find((/** @type {any} */ c) => c.id === id);
  assert(seen && seen.name === "Tally" && !seen.stray && seen.owner === "Guest", "everyone sees it, by a clean name");
  assert(!JSON.stringify(h.got.get(2)).includes("guest:"), "and never the owner's secret name");
  assert(hello.creatures.filter((/** @type {any} */ c) => c.stray).length <= 50, "strays make room");
  server.message(h.game, ada, { t: "enter", name: "Two", body: "hound", code: QUIET });
  assert(/still alive/.test(h.last(ada, "refused").why), "one at a time");
  server.message(h.game, ada, { t: "order", text: "hide" });
  server.message(h.game, ada, { t: "order", text: "too soon" });
  assert(/every 3 seconds/.test(h.last(ada, "refused").why), "orders are rationed");
  h.run(1500);
  assert((h.got.get(ada.conn) ?? []).some((m) => m.t === "mine" && m.log.includes("order: hide")), "the order arrives");
  server.message(h.game, ada, { t: "swap", code: "function turn(me) {\n  me.\n}" });
  assert(h.last(ada, "refused").line >= 2, "bad code is refused with its line");
  h.run(2500);
  server.message(h.game, ada, { t: "swap", code: "function turn(me) {\n\n  moove(1, 0);\n}" });
  assert(h.last(ada, "refused").line === 3, "a call that does not exist is refused with its line");
  h.run(2500);
  server.message(h.game, ada, { t: "swap", code: QUIET.replace("turn \"", "kept \"") });
  h.run(4000);
  const kept = (h.got.get(ada.conn) ?? []).filter((m) => m.t === "mine").flatMap((m) => m.log).filter((/** @type {string} */ line) => line.startsWith("kept"));
  assert(kept.length && Number(kept[0].split(" ")[1]) > 20, "memory passes to the new brain");
  server.leave(h.game, ada);
  h.run(2000);
  const back = h.person("a");
  server.join(h.game, back);
  const you = h.last(back, "hello").you;
  assert(you === id || h.last(back, "dead")?.id === id || h.last(ada, "dead")?.id === id, "still hers, or she is told how it died");
  h.end();
});

Deno.test("a brain that breaks twitches, and one that never ends misses its turns", () => {
  const h = host();
  server.start(h.game);
  const ada = h.person("a");
  const bob = h.person("b");
  server.join(h.game, ada);
  server.join(h.game, bob);
  server.message(h.game, ada, { t: "enter", name: "Broken", body: "brute", code: "function turn(me) {\n  me.nothing.here = 1;\n}" });
  server.message(h.game, bob, { t: "enter", name: "Endless", body: "brute", code: "function turn() { while (true) {} }" });
  h.run(3000);
  assert(h.last(ada, "mine").error?.line === 2, "the owner is told where");
  const { id } = h.last(ada, "mine");
  assert(h.last(ada, "s").c.find((/** @type {number[]} */ row) => row[0] === id)?.[5] === 7, "it twitches");
  assert(h.last(bob, "mine").steps.late > 10 && !h.last(bob, "mine").error, "the endless one is only late");
  h.end();
});

Deno.test("messages from outside are checked", () => {
  const h = host();
  server.start(h.game);
  const eve = h.person("e");
  server.join(h.game, eve);
  const junk = [null, 1, "x", [], {}, { t: "enter" }, { t: "enter", name: {}, body: "__proto__", code: 5 }, { t: "enter", name: "a", body: "constructor", code: "1" }, { t: "swap" }, { t: "swap", code: "x" }, { t: "order", text: { toString: 1 } }, { t: "source", of: "constructor" }, { t: "hello" }];
  for (const m of junk) server.message(h.game, eve, m), h.run(500);
  h.run(2000);
  server.message(h.game, eve, { t: "enter", name: "a", body: "hound", code: "x".repeat(60_000) });
  assert(/longer/.test(h.last(eve, "refused").why), "too long");
  const before = (h.got.get(eve.conn) ?? []).length;
  for (let k = 0; k < 500; k++) server.message(h.game, eve, { t: "order", text: "x" });
  assert((h.got.get(eve.conn) ?? []).length - before <= 20, "a flood is dropped");
  h.run(3000);
  server.message(h.game, eve, { t: "source", of: "stray" });
  assert(h.last(eve, "source").code === STRAY, "the Stray's code is public");
  h.end();
});

Deno.test("nobody watching: the machine stops after a while, and fighters drop in again after a rest", () => {
  const h = host();
  server.start(h.game);
  const ada = h.person("a");
  server.join(h.game, ada);
  server.message(h.game, ada, { t: "enter", name: "Tally", body: "brute", code: STRAY });
  h.run(1000);
  assert(h.last(ada, "mine"), "in");
  server.leave(h.game, ada);
  h.run(11 * 60_000);
  assert(h.due === null, "no timer is set, so the host may rest");
  const alive = h.saved.has("c:guest:a");
  server.start(h.game);
  const back = h.person("a");
  server.join(h.game, back);
  server.message(h.game, back, { t: "watch", on: true });
  assert(alive ? h.last(back, "hello").you !== null || h.last(back, "dead") : h.last(back, "dead"), "back in, or told how it ended");
  h.run(1000);
  assert(h.last(back, "s"), "and the machine runs");
  h.end();
});

Deno.test("records are offered once, and to a guest when they sign in", () => {
  const h = host();
  server.start(h.game);
  h.saved.set("o:guest:a", JSON.stringify({ name: "Guest", kills: 12, deaths: 1, best: 12, feats: ["stray", "kills10"], offered: [] }));
  const signed = h.person("a", "ID1");
  server.join(h.game, signed);
  assert(h.offers.length === 1 && h.offers[0].id === "ID1" && h.offers[0].records.length === 2, "both offered");
  server.join(h.game, h.person("a", "ID1"));
  assert(h.offers.length === 1, "and not again");
  assert(!h.saved.has("o:guest:a"), "the guest's record moved over");
  h.end();
});

Deno.test("the machine rests with only fighters connected, and goes on when a person looks", () => {
  const h = host();
  server.start(h.game);
  const ai = h.person("a"), eye = h.person("b");
  server.join(h.game, ai);
  assert(h.last(ai, "hello").resting && h.due === null, "a fighter's line alone does not start it");
  const send = (/** @type {string} */ code) => server.message(h.game, ai, { t: h.last(ai, "mine") && !h.last(ai, "dead") ? "swap" : "enter", name: "Tally", body: "brute", code });
  send(QUIET);
  h.run(9 * 60_000);
  assert(h.due !== null, "new code gets its trial");
  h.run(2 * 60_000);
  assert(h.due === null && h.last(ai, "rest").on === true, "then it rests, and says so");
  const stood = h.last(ai, "s").k;

  server.join(h.game, eye);
  server.message(h.game, eye, { t: "watch", on: true });
  h.run(1000);
  assert(h.last(ai, "rest").on === false && h.last(eye, "s").k > stood && h.last(eye, "s").k <= stood + 24, "it goes on from where it stood");
  server.message(h.game, eye, { t: "watch", on: false });
  h.run(40_000);
  assert(h.due === null, "a screen that is put away does not count");
  server.message(h.game, eye, { t: "watch", on: true });
  h.run(60_000);
  assert(h.due !== null, "still watched");
  h.run(60_000);
  assert(h.due === null, "a screen that fell silent does not count either");

  if (!h.last(ai, "dead")) return h.end();
  server.message(h.game, ai, { t: "enter", name: "Tally", body: "brute", code: QUIET });
  assert(h.due === null, "the same code again does not start it");
  server.message(h.game, ai, { t: "order", text: "go" });
  assert(h.due !== null, "an order does");
  h.end();
});

/** A player's creature as the server last told of it. @param {ReturnType<typeof host>} h @param {any} player */
const me = (h, player) => h.last(player, "me");

Deno.test("a person steers a creature with the calls a brain has, and is told where it is", () => {
  const h = host();
  server.start(h.game);
  const ada = h.person("a"), eye = h.person("b");
  server.join(h.game, ada);
  server.join(h.game, eye);
  server.message(h.game, ada, { t: "watch", on: true });
  server.message(h.game, ada, { t: "play", name: "Ada\u202e", body: "constructor" });
  assert(/body/.test(h.last(ada, "refused").why), "the body is checked");
  h.run(200);
  server.message(h.game, ada, { t: "play", name: "Ada\u202e", body: "crawler" });
  h.run(200);
  const { id } = me(h, ada);
  assert(!h.last(eye, "me"), "nobody else is told");
  const told = (h.got.get(eye.conn) ?? []).filter((m) => m.t === "e").flatMap((m) => m.list).find((e) => e.e === "spawn" && e.c.id === id).c;
  assert(told.human === true && told.name === "Ada" && !told.stray, "everyone is told that a person steers it");
  assert(!JSON.stringify(h.got.get(eye.conn)).includes("guest:"), "and never who");
  // Let it land, then walk toward the middle of the map.
  let n = 0;
  const steer = (/** @type {any} */ more, ms = 100) => (server.message(h.game, ada, { t: "act", n: ++n, x: 0, y: 0, a: null, hit: "none", ...more }), h.run(ms));
  for (let k = 0; k < 15; k++) steer({});
  const from = me(h, ada);
  assert(from.n === n && from.since === 2, `the last message is answered: ${from.n} of ${n}, ${from.since}`);
  for (let k = 0; k < 10 && !h.last(ada, "dead"); k++) steer({ x: Math.cos(from.a), y: Math.sin(from.a), a: from.a, hit: "main" });
  const to = me(h, ada);
  assert(Math.hypot(to.x - from.x, to.y - from.y) > 1, "it walks");
  assert(to.ready.main > 0 && to.energy < 100, "it strikes");
  for (const junk of [{ x: "1", y: {}, a: [], hit: {}, use: "x", n: "y" }, { x: Infinity, y: NaN, a: 1e300, far: -5 }, { x: 1e308, y: 1e308 }]) steer(junk);
  assert(Number.isFinite(me(h, ada).x) && Number.isFinite(me(h, ada).a), "whatever is sent");
  server.message(h.game, ada, { t: "swap", code: QUIET });
  server.message(h.game, ada, { t: "order", text: "x" });
  h.run(100);
  assert(/still alive|person steers/.test(h.last(ada, "refused").why), "it has no brain to change");
  h.end();
});

Deno.test("a person who falls silent lets go, comes back within 20 seconds, and is dropped after that", () => {
  const h = host();
  server.start(h.game);
  // Try again when something in the arena kills it first
  for (let tries = 0; ; tries++) {
    assert(tries < 20, "never lived long enough");
    const ada = h.person("a" + tries), eye = h.person("b" + tries);
    server.join(h.game, ada);
    server.join(h.game, eye);
    server.message(h.game, eye, { t: "watch", on: true });
    server.message(h.game, ada, { t: "play", name: "Ada", body: "brute" });
    for (let k = 1; k < 12; k++) server.message(h.game, ada, { t: "act", n: k, x: 1, y: 0, a: 0, hit: "none" }), h.run(100);
    const { id } = me(h, ada);
    server.leave(h.game, ada);
    h.run(3000);
    const row = () => h.last(eye, "s").c.find((/** @type {number[]} */ r) => r[0] === id);
    if (!row()) continue;
    const back = h.person("a" + tries);
    server.join(h.game, back);
    assert(h.last(back, "hello").you === id, "still theirs");
    h.run(200);
    if (!row()) continue;
    assert(me(h, back).id === id && Math.hypot(...me(h, back).v.slice(0, 2)) < 0.5, "and it stood still");
    // A second screen of the same person does not take the controls from the first.
    const second = h.person("a" + tries);
    server.join(h.game, second);
    server.message(h.game, second, { t: "act", n: 77, x: 1, y: 0 });
    h.run(200);
    if (!row()) continue;
    assert(me(h, back).n !== 77 && !h.last(second, "me"), "one screen steers");
    h.run(20_000);
    const end = h.last(back, "dead");
    assert(end && !row(), "then it is gone");
    if (end.how !== "left") continue;
    assert(end.by === null, "and nobody gets the kill");
    assert(![...h.saved.keys()].some((key) => key.includes("a" + tries)), "nothing is kept about them");
    break;
  }
  h.end();
});

Deno.test("a person can stop, and go in again", () => {
  const h = host();
  server.start(h.game);
  const ada = h.person("a");
  server.join(h.game, ada);
  server.message(h.game, ada, { t: "watch", on: true });
  server.message(h.game, ada, { t: "play", body: "hound" });
  h.run(300);
  server.message(h.game, ada, { t: "quit" });
  h.run(300);
  assert(h.last(ada, "dead").how === "left", "stopped");
  const was = me(h, ada).id;
  h.run(1000);
  server.message(h.game, ada, { t: "play", name: "Two", body: "wretch" });
  h.run(300);
  assert(me(h, ada).id !== was, "in again");
  h.end();
});
