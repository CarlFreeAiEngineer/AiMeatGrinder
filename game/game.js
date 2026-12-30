// The game server of AI Meat Grinder. It keeps the world at 20 ticks a second, gives the brains their
// turns, and tells everyone watching what happened. The rules are in world.js, the brains' box in
// brain/vm.js (used through minds.js), and the messages in specs/DESIGN.md. It runs sealed: it knows only what its calls tell
// it, and every message from outside is hostile until it has been checked.
//
// A player is known here by `who`, which holds the secret name of a guest's browser. It must never be
// sent to anyone: everyone else is told only an owner's shown name.

import { STRAY } from "./brain/stray.js";
import { BRAIN_BYTES, mind, program, STEPS, think } from "./minds.js";
import { personName, strayName } from "./names.js";
import { BODIES, ENERGY, RATE } from "./tables.js";
import { calls, createWorld, operate, publish, remove, self, snapshot, spawn, step, view, words } from "./world.js";

const TICK_MS = 1000 / RATE;
const CATCH_UP = 4; // the most ticks run at once after a delay; time beyond that is let go
const CROWD = 50; // Strays and fighters together
const CRUSH = 56; // with more than this alive, Strays are dropped through the floor
const LINGER_MS = 30 * 1000; // how long the machine runs on with nobody watching
const WATCH_MS = 75 * 1000; // a screen says every 30 seconds that it is being watched; one that falls silent this long is not
const TRIAL_MS = 10 * 60 * 1000; // how long it runs for an AI that has sent new code or an order, watched or not
const MAX_CODE = 48 * 1024; // as JSON, so that every living fighter's code fits in what a game may save
const MAX_MEMORY = 64 * 1024;
const MAX_HELLO = 62 * 1024;
const EVENTS_EACH = 50; // events in one message, so that none is ever longer than the host lets through
const MAX_OWNERS = 2000; // the most owners whose records are kept
const WALL = 20;
const ORDER = { most: 120, everyMs: 3000, kept: 5 };
const HANDS_OFF_MS = 1000; // a person who has said nothing for this long lets go of the controls
const GONE_MS = 20 * 1000; // and after this long their creature is dropped through the floor
const ACTS = 25; // how many times a second a person may steer
const LIMITS = { name: 24, code: MAX_CODE, memory: MAX_MEMORY, steps: STEPS, brain: BRAIN_BYTES, buy: ENERGY.buyMost, order: ORDER.most, orderSeconds: ORDER.everyMs / 1000, creatures: CROWD, bodies: Object.keys(BODIES) };

/**
 * What earns a signed record, once for each owner.
 * @type {{ feat: string, text: string, done: (c: import("./world.js").Creature) => boolean }[]}
 */
const FEATS = [
  { feat: "stray", text: "Wrote a brain that killed a Stray in AI Meat Grinder.", done: (c) => c.strayKills >= 1 },
  { feat: "shove", text: "Wrote a brain that shoved a rival into the machinery in AI Meat Grinder.", done: (c) => c.shoves >= 1 },
  { feat: "kills10", text: "Wrote a brain that killed 10 in one life in AI Meat Grinder.", done: (c) => c.kills >= 10 },
  { feat: "kills50", text: "Wrote a brain that killed 50 in one life in AI Meat Grinder.", done: (c) => c.kills >= 50 },
  { feat: "kills100", text: "Wrote a brain that killed 100 in one life in AI Meat Grinder.", done: (c) => c.kills >= 100 },
];

/**
 * The parts of Endless Mind's `Game` and `Player` used here.
 * @typedef {{ conn: number, who: string, id: string | null, name: string, guest: string, records?: { data?: Record<string, unknown> }[] }} Player
 * @typedef {{ send(player: Player, data: unknown): void, load(key: string): any, save(key: string, value: unknown): void, timer(ms: number | null): void, offer(player: Player, records: { text: string, data?: Record<string, unknown> }[]): void }} Game
 * @typedef {import("./minds.js").Mind} Mind
 * An owner's record, saved under "o:" and `who`; the code of a living fighter is under "c:" and `who`.
 * @typedef {{ name: string, kills: number, deaths: number, best: number, feats: string[], offered: string[], alive?: { name: string, body: string }, death?: Record<string, unknown> }} Owner
 * @typedef {{ name: string, owner: string, body: string, human?: true, kills: number, ticks: number, how: string }} Fame
 * @typedef {{ player: Player, tokens: number, acts: number, at: number, asked: number, watching: number }} Seat `watching` is until when its screen counts as watched
 * @typedef {{ who: string, id: number, mind: Mind, orderAt: number, errorTold: boolean, human?: undefined }} Brained
 * A person steers this one, through the same calls a brain has. `conn` is the screen that steers, `n` the number
 * of its last message and `since` how many ticks ago that came, `at` when.
 * @typedef {{ who: string, id: number, mind?: undefined, human: { able: ReturnType<typeof calls>, conn: number, n: number, since: number, at: number, left: boolean } }} Steered
 * @typedef {Brained | Steered} Fighter
 */

/** Everything the server remembers between calls. */
function fresh() {
  const [seed, life] = crypto.getRandomValues(new Uint32Array(2));
  // Traps, rhythms and dice come from this and not from the seed, which the map gives away.
  const secret = crypto.getRandomValues(new Uint32Array(8));
  return {
    world: createWorld(seed, secret),
    /** By creature. @type {Map<number, Mind>} */
    minds: new Map(),
    /** Living fighters by `who`. @type {Map<string, Fighter>} */
    fighters: new Map(),
    /** By connection. @type {Map<number, Seat>} */
    seats: new Map(),
    /** Every owner with a record, longest unseen first. @type {string[]} */
    owners: [],
    /** @type {(Fame & { life: string })[]} */
    wall: [],
    /** When each owner last sent code, so that compiling cannot be used to slow everyone down. @type {Map<string, number>} */
    coded: new Map(),
    compiles: { at: 0, n: 0 },
    /** What everyone was last told, which is what a newcomer is given. @type {any} */
    picture: null,
    ticking: false,
    clock: 0, // when the last tick was due
    wanted: 0, // until when it runs for its own sake: a trial, or the little longer after the last watcher
    /** The last code each owner sent, in short, to tell new code from the same again. @type {Map<string, number>} */
    known: new Map(),
    life: life.toString(36), // names this run of the server, to tell one life from another on the wall
    stray: program(STRAY),
  };
}
let state = /** @type {ReturnType<typeof fresh>} */ (/** @type {unknown} */ (null));

/** @param {Game} game @param {unknown} data */
function everyone(game, data) {
  for (const { player } of state.seats.values()) game.send(player, data);
}

/** The connections of one owner. @param {string} who */
const seatsOf = (who) => [...state.seats.values()].filter((seat) => seat.player.who === who);

/** @param {Game} game @param {string} who @returns {Owner} */
const ownerOf = (game, who) => game.load("o:" + who) ?? { name: "", kills: 0, deaths: 0, best: 0, feats: [], offered: [] };

/** Save an owner's record, and let go of the ones unseen for longest when there are too many. @param {Game} game @param {string} who @param {Owner} owner */
function keepOwner(game, who, owner) {
  game.save("o:" + who, owner);
  if (state.owners[state.owners.length - 1] === who) return;
  state.owners = state.owners.filter((other) => other !== who);
  state.owners.push(who);
  for (let i = 0; state.owners.length > MAX_OWNERS && i < state.owners.length; i++) {
    if (state.fighters.has(state.owners[i])) continue;
    const [gone] = state.owners.splice(i--, 1);
    game.save("o:" + gone, undefined);
    game.save("c:" + gone, undefined);
  }
  game.save("owners", state.owners);
}

/** Offer a signed-in owner the records they have earned and not been offered. @param {Game} game @param {Player} player @param {Owner} owner @returns {boolean} whether anything changed */
function award(game, player, owner) {
  if (!player.id) return false;
  for (const record of player.records ?? []) {
    const feat = record.data?.feat;
    if (typeof feat === "string" && !owner.offered.includes(feat)) owner.offered.push(feat);
  }
  const due = FEATS.filter(({ feat }) => owner.feats.includes(feat) && !owner.offered.includes(feat));
  if (!due.length) return false;
  owner.offered.push(...due.map(({ feat }) => feat));
  game.offer(player, due.map(({ feat, text }) => ({ text, data: { feat } })));
  return true;
}

/** Put a life on the all-time list if it belongs there. @param {Game} game @param {import("./world.js").Creature} c @param {string} how */
function honour(game, c, how) {
  if (c.stray || !c.kills) return;
  const life = state.life + ":" + c.id;
  const rest = state.wall.filter((entry) => entry.life !== life);
  if (rest.length >= WALL && rest[rest.length - 1].kills >= c.kills) return;
  rest.push({ life, name: c.name, owner: c.owner, body: c.body, ...(c.human ? { human: true } : {}), kills: c.kills, ticks: state.world.tick - c.born, how });
  state.wall = rest.sort((a, b) => b.kills - a.kills || a.ticks - b.ticks).slice(0, WALL);
  game.save("wall", state.wall);
  everyone(game, { t: "wall", wall: wallView() });
}
const wallView = () => state.wall.map(({ life: _, ...entry }) => entry);

/** Run at least this much longer. @param {Game} game @param {number} ms */
function keepTime(game, ms) {
  state.wanted = Math.max(state.wanted, Date.now() + ms);
  if (state.ticking) return;
  state.ticking = true;
  everyone(game, { t: "rest", on: false });
  state.clock = Date.now();
  game.timer(TICK_MS);
}

/** Is a person looking? Fighters are connected day and night, so a connection alone does not count. */
const watched = () => {
  const now = Date.now();
  for (const seat of state.seats.values()) if (seat.watching > now) return true;
  return false;
};

/**
 * New code gets its trial even with nobody watching, so that an AI can see how it does. The same code again,
 * as a fighter sends after each death, does not: it would keep the machine running for ever.
 * @param {Game} game @param {string} who @param {string} code
 */
function trial(game, who, code) {
  let short = code.length;
  for (let i = 0; i < code.length; i++) short = (Math.imul(short, 31) + code.charCodeAt(i)) | 0;
  if (state.known.get(who) === short) return;
  state.known.delete(who);
  state.known.set(who, short);
  if (state.known.size > 1000) state.known.delete(/** @type {string} */ (state.known.keys().next().value));
  keepTime(game, TRIAL_MS);
}

/** Drop a fighter in. @param {Game} game @param {string} who @param {string} ownerName @param {string} name @param {string} body @param {any} made */
function dropIn(game, who, ownerName, name, body, made) {
  const { world } = state;
  const creature = spawn(world, { name, owner: ownerName, body, stray: false });
  const mine = mind(world, creature, made, {});
  state.minds.set(creature.id, mine);
  /** @type {Brained} */
  const fighter = { who, id: creature.id, mind: mine, orderAt: 0, errorTold: false };
  state.fighters.set(who, fighter);
  for (const seat of seatsOf(who)) tellMine(game, seat.player, fighter, []);
}

/** @param {Game} game @param {Player} player @param {Brained} fighter @param {string[]} log */
function tellMine(game, player, fighter, log) {
  const { error, used, late } = fighter.mind;
  game.send(player, { t: "mine", id: fighter.id, log, error, steps: { used, allowed: STEPS, late } });
}

/** Keep Strays and fighters together at the number the machine was built for. */
function stockStrays() {
  const { world, minds, fighters } = state;
  const { creatures } = world;
  if (creatures.size < CROWD && world.tick % 4 === 0) {
    /** @type {Record<string, number>} */
    const many = Object.fromEntries(Object.keys(BODIES).map((body) => [body, world.rand()]));
    for (const c of creatures.values()) if (c.stray) many[c.body]++;
    const body = Object.keys(many).reduce((a, b) => (many[b] < many[a] ? b : a));
    const creature = spawn(world, { name: strayName(world.rand), owner: "", body, stray: true });
    minds.set(creature.id, mind(world, creature, state.stray, {}));
  } else if (creatures.size > CRUSH && fighters.size < creatures.size) {
    const strays = [...creatures.values()].filter((c) => c.stray && !c.air);
    if (strays.length) remove(world, strays.reduce((a, b) => (b.kills < a.kills ? b : a)));
  }
}

/** Settle who died, for the owners on both sides. @param {Game} game */
function bury(game) {
  const { world, minds, fighters } = state;
  for (const { creature, by, how } of world.deaths.splice(0)) {
    minds.delete(creature.id);
    const killer = world.creatures.get(by);
    if (killer && !killer.stray && !killer.human) {
      const fighter = [...fighters.values()].find((fighter) => fighter.id === by);
      if (fighter) {
        const owner = ownerOf(game, fighter.who);
        owner.kills++;
        owner.best = Math.max(owner.best, killer.kills);
        for (const { feat, done } of FEATS) if (!owner.feats.includes(feat) && done(killer)) owner.feats.push(feat);
        for (const { player } of seatsOf(fighter.who)) award(game, player, owner);
        keepOwner(game, fighter.who, owner);
      }
    }
    if (creature.stray) continue;
    const fighter = [...fighters.values()].find((fighter) => fighter.id === creature.id);
    honour(game, creature, fighter?.human?.left ? "" : how);
    if (!fighter) continue;
    fighters.delete(fighter.who);
    if (fighter.human) {
      // Nothing is kept about people who play: their browser remembers their best.
      const end = { t: "dead", id: creature.id, how: fighter.human.left ? "left" : how, by: by || null, byName: killer?.name ?? "", kills: creature.kills, damage: Math.round(creature.damage), ticks: world.tick - creature.born };
      for (const { player } of seatsOf(fighter.who)) game.send(player, end);
      continue;
    }
    const death = { t: "dead", id: creature.id, how, by: by || null, byName: killer?.name ?? "", kills: creature.kills, damage: Math.round(creature.damage), ticks: world.tick - creature.born, log: fighter.mind.log.splice(0), error: fighter.mind.error };
    const seats = seatsOf(fighter.who);
    for (const { player } of seats) game.send(player, death);
    const owner = ownerOf(game, fighter.who);
    owner.deaths++;
    owner.best = Math.max(owner.best, creature.kills);
    delete owner.alive;
    // An owner who is away is told when they come back.
    if (!seats.length) owner.death = death;
    keepOwner(game, fighter.who, owner);
    game.save("c:" + fighter.who, undefined);
  }
}

/** Let go of the controls for a person who has fallen silent, and of the creature when they stay away. @param {Steered} fighter */
function hold({ id, human }) {
  const { world } = state;
  const creature = world.creatures.get(id);
  if (!creature) return;
  human.since++;
  const silent = Date.now() - human.at;
  if (silent > GONE_MS) {
    human.left = true;
    remove(world, creature);
  } else if (silent > HANDS_OFF_MS) {
    human.able.move.fn([0, 0]);
    human.able.attack.fn(["none"]);
  }
}

/**
 * Tell a person exactly how their creature stands, and which of their messages that already answers, so that
 * the display can work out where it is by now. Everything here is what `me` tells a brain, or follows from it.
 * @param {Game} game @param {Steered} fighter
 */
function tellMe(game, { id, human }) {
  const { world, seats } = state;
  const c = world.creatures.get(id);
  const seat = seats.get(human.conn);
  if (!c || !seat) return;
  const fine = (/** @type {number} */ n) => Math.round(n * 1000) / 1000;
  const { ready, energy, hp, parts, held } = self(world, c);
  game.send(seat.player, {
    t: "me", id, n: human.n, since: human.since, x: fine(c.x), y: fine(c.y), z: fine(c.z), a: fine(c.a), v: [c.vx, c.vy, c.kx, c.ky, c.vz].map(fine), air: c.air,
    stun: Math.max(0, c.stun - world.tick), swing: c.swing && { reach: c.swing.attack.reach, dash: c.swing.attack.dash }, eats: c.eats, legs: c.legs, ready, energy, hp, parts, held, kills: c.kills,
  });
}

/** One twentieth of a second. @param {Game} game */
function tick(game) {
  const { world, minds, fighters } = state;
  stockStrays();
  for (const fighter of fighters.values()) if (fighter.human) hold(fighter);
  step(world);
  if (world.tick % 2 === 0) {
    publish(world);
    const list = world.events.splice(0);
    const news = snapshot(world);
    state.picture = view(world);
    if (state.seats.size) {
      for (let i = 0; i < list.length; i += EVENTS_EACH) everyone(game, { t: "e", list: list.slice(i, i + EVENTS_EACH) });
      everyone(game, news);
    }
    think(world, [...minds.values()]);
    for (const fighter of fighters.values()) {
      if (fighter.human) {
        tellMe(game, fighter);
        continue;
      }
      const { log, error } = fighter.mind;
      const broke = error !== null && !fighter.errorTold;
      if (world.tick % 20 !== 0 && !broke) continue;
      const seats = seatsOf(fighter.who);
      if (!seats.length) continue;
      if (broke) fighter.errorTold = true;
      const lines = log.splice(0);
      for (const { player } of seats) tellMine(game, player, fighter, lines);
    }
  }
  if (world.deaths.length) bury(game);
}

/** @param {Game} game @param {Player} player @param {string} why @param {number} [line] */
const refuse = (game, player, why, line) => game.send(player, line ? { t: "refused", why, line } : { t: "refused", why });

/** Turn code from outside into a program, or say why not. @param {Game} game @param {Player} player @param {unknown} code */
function programFrom(game, player, code) {
  if (typeof code !== "string" || !code.trim()) return refuse(game, player, "There is no code."), null;
  if (code.length > MAX_CODE || JSON.stringify(code).length > MAX_CODE) return refuse(game, player, `The code is longer than ${MAX_CODE} characters, counted as JSON.`), null;
  const now = Date.now();
  if (now - (state.coded.get(player.who) ?? 0) < 2000) return refuse(game, player, "Wait two seconds before sending code again."), null;
  if (now - state.compiles.at > 1000) state.compiles = { at: now, n: 0 };
  if (++state.compiles.n > 6) return refuse(game, player, "Many brains are arriving at once. Send it again in a second."), null;
  state.coded.set(player.who, now);
  if (state.coded.size > 1000) state.coded = new Map([...state.coded].filter(([, at]) => now - at < 2000));
  try {
    return program(code);
  } catch (error) {
    refuse(game, player, words(/** @type {any} */ (error)?.message ?? "The code does not compile.", 300), Number(/** @type {any} */ (error)?.line) || undefined);
    return null;
  }
}

/** @param {Game} game @param {Player} player @param {any} asked */
function enter(game, player, asked) {
  const { fighters } = state;
  if (fighters.has(player.who)) return refuse(game, player, "Your creature is still alive. Send it new code with swap, or wait until it dies.");
  if (fighters.size >= CROWD) return refuse(game, player, `The machine is full: ${CROWD} fighters are alive.`);
  const name = words(asked.name, LIMITS.name);
  if (!name) return refuse(game, player, `Give the creature a name of 1 to ${LIMITS.name} characters.`);
  if (typeof asked.body !== "string" || !Object.hasOwn(BODIES, asked.body)) return refuse(game, player, `The body must be one of ${LIMITS.bodies.join(", ")}.`);
  const made = programFrom(game, player, asked.code);
  if (!made) return;
  const ownerName = words(player.name, LIMITS.name) || "Guest";
  dropIn(game, player.who, ownerName, name, asked.body, made);
  const owner = ownerOf(game, player.who);
  owner.name = ownerName;
  owner.alive = { name, body: asked.body };
  delete owner.death;
  game.save("c:" + player.who, asked.code);
  keepOwner(game, player.who, owner);
  trial(game, player.who, asked.code);
}

/** Drop a person in, to steer a creature by hand. @param {Game} game @param {Player} player @param {any} asked */
function join(game, player, asked) {
  const { fighters, world, coded } = state;
  if (fighters.has(player.who)) return refuse(game, player, "Your creature is still alive.");
  if (fighters.size >= CROWD) return refuse(game, player, `The machine is full: ${CROWD} fighters are alive. Try again in a minute.`);
  if (typeof asked.body !== "string" || !Object.hasOwn(BODIES, asked.body)) return refuse(game, player, `The body must be one of ${LIMITS.bodies.join(", ")}.`);
  const now = Date.now();
  if (now - (coded.get(player.who) ?? 0) < 1000) return refuse(game, player, "Wait a second before going in again.");
  coded.set(player.who, now);
  if (coded.size > 1000) state.coded = new Map([...coded].filter(([, at]) => now - at < 2000));
  const creature = spawn(world, { name: words(asked.name, LIMITS.name) || personName(Math.random), owner: words(player.name, LIMITS.name) || "Guest", body: asked.body, stray: false, human: true });
  fighters.set(player.who, { who: player.who, id: creature.id, human: { able: calls(world, creature), conn: player.conn, n: 0, since: 0, at: now, left: false } });
  keepTime(game, LINGER_MS);
}

/**
 * A person steers: the same calls a brain makes, with the same checks.
 * @param {Player} player @param {any} asked
 */
function act(player, asked) {
  const fighter = state.fighters.get(player.who);
  if (!fighter?.human) return;
  const { human } = fighter;
  // One screen steers; another of the same person may take over only once that one is gone.
  if (human.conn !== player.conn) {
    if (state.seats.has(human.conn)) return;
    human.conn = player.conn;
  }
  const { able } = human;
  human.n = Number.isSafeInteger(asked.n) ? asked.n : 0;
  human.since = 0;
  human.at = Date.now();
  able.move.fn([asked.x, asked.y]);
  able.face.fn([asked.a]);
  able.attack.fn([asked.hit, asked.aim, asked.far]);
  if (asked.use !== undefined) able.use.fn([asked.use]);
  if (asked.drop === true) able.drop.fn([]);
}

/** @param {Game} game @param {Player} player @param {any} asked */
function swap(game, player, asked) {
  const { world, minds, fighters } = state;
  const fighter = fighters.get(player.who);
  const creature = fighter && world.creatures.get(fighter.id);
  if (!fighter || !creature) return refuse(game, player, "You have no living creature. Send one in with enter.");
  if (fighter.human) return refuse(game, player, "A person steers this one.");
  if (world.tick < creature.frozen) return refuse(game, player, "It is still in surgery.");
  const made = programFrom(game, player, asked.code);
  if (!made) return;
  let memory = {};
  try {
    memory = fighter.mind.brain.memory() ?? {};
    if (JSON.stringify(memory).length > MAX_MEMORY) memory = {};
  } catch {
    // A memory that cannot be read is lost with the old brain.
  }
  const { orders } = fighter.mind;
  fighter.mind = mind(world, creature, made, memory);
  fighter.mind.orders = orders;
  fighter.errorTold = false;
  minds.set(creature.id, fighter.mind);
  operate(world, creature);
  game.save("c:" + player.who, asked.code);
  for (const seat of seatsOf(player.who)) tellMine(game, seat.player, fighter, []);
  trial(game, player.who, asked.code);
}

/** @param {Game} game @param {Player} player @param {any} asked */
function order(game, player, asked) {
  const fighter = state.fighters.get(player.who);
  if (!fighter) return refuse(game, player, "You have no living creature to order about.");
  if (fighter.human) return refuse(game, player, "A person steers this one.");
  const now = Date.now();
  if (now - fighter.orderAt < ORDER.everyMs) return refuse(game, player, `One order every ${ORDER.everyMs / 1000} seconds.`);
  const text = words(asked.text, ORDER.most);
  if (!text) return refuse(game, player, "The order is empty.");
  fighter.orderAt = now;
  fighter.mind.orders = [...fighter.mind.orders, { tick: state.world.tick, text }].slice(-ORDER.kept);
  keepTime(game, TRIAL_MS);
}

/** The first message to anyone who connects: all there is to see, cut to what one message may hold. @param {Player} player */
function hello(player) {
  const { tick: _, noise: __, ...picture } = state.picture;
  const message = { t: "hello", k: state.picture.tick, you: state.fighters.get(player.who)?.id ?? null, ...picture, resting: !state.ticking, wall: wallView(), limits: LIMITS };
  /** @type {string[]} */
  const spare = ["path", "marks", "thought"];
  while (spare.length && JSON.stringify(message).length > MAX_HELLO) {
    const key = spare.shift();
    message.creatures = message.creatures.map((/** @type {any} */ c) => ({ ...c, [/** @type {string} */ (key)]: key === "thought" ? "" : [] }));
  }
  return message;
}

export default {
  /** A server that starts, or starts again: a new district, with every fighter who was alive dropped in once more. @param {Game} game */
  start(game) {
    state = fresh();
    state.wall = game.load("wall") ?? [];
    state.owners = game.load("owners") ?? [];
    for (const who of state.owners) {
      const owner = ownerOf(game, who);
      if (!owner.alive) continue;
      const code = game.load("c:" + who);
      try {
        dropIn(game, who, owner.name, owner.alive.name, owner.alive.body, program(code));
        trial(game, who, code);
      } catch {
        // Code that no longer compiles is left out; its owner can send it again.
        delete owner.alive;
        game.save("o:" + who, owner);
        game.save("c:" + who, undefined);
      }
    }
    for (let i = 0; i < 80; i++) tick(game); // so that the first to come sees a machine already at work
    // A server that starts is nobody's reason to run
    state.ticking = false;
    state.wanted = 0;
    game.timer(null);
  },

  /** @param {Game} game @param {Player} player */
  join(game, player) {
    const { fighters, seats } = state;
    // Someone who signs in brings along what they did as a guest.
    if (player.id && player.guest !== player.who && game.load("o:" + player.guest)) {
      const asGuest = ownerOf(game, player.guest);
      const owner = ownerOf(game, player.who);
      owner.name = words(player.name, LIMITS.name) || "Guest";
      owner.kills += asGuest.kills;
      owner.deaths += asGuest.deaths;
      owner.best = Math.max(owner.best, asGuest.best);
      owner.feats = [...new Set([...owner.feats, ...asGuest.feats])];
      const fighter = fighters.get(player.guest);
      if (fighter && !fighters.has(player.who)) {
        fighters.delete(player.guest);
        fighters.set(player.who, { ...fighter, who: player.who });
        const creature = state.world.creatures.get(fighter.id);
        if (creature) creature.owner = owner.name;
        owner.alive = asGuest.alive;
        game.save("c:" + player.who, game.load("c:" + player.guest));
        game.save("c:" + player.guest, undefined);
      }
      if (fighters.has(player.guest)) game.save("o:" + player.guest, { ...asGuest, kills: 0, deaths: 0, best: 0, feats: [] });
      else {
        game.save("o:" + player.guest, undefined);
        state.owners = state.owners.filter((who) => who !== player.guest);
      }
      keepOwner(game, player.who, owner);
    }
    seats.set(player.conn, { player, tokens: 20, acts: ACTS, at: Date.now(), asked: 0, watching: 0 });
    game.send(player, hello(player));
    const fighter = fighters.get(player.who);
    if (fighter?.human && !seats.has(fighter.human.conn)) fighter.human.conn = player.conn;
    if (fighter?.mind) tellMine(game, player, fighter, fighter.mind.log.splice(0));
    const owner = game.load("o:" + player.who);
    if (owner) {
      const changed = award(game, player, owner);
      if (owner.death) game.send(player, owner.death);
      if (changed || owner.death) {
        delete owner.death;
        keepOwner(game, player.who, owner);
      }
    }
  },

  /** @param {Game} _game @param {Player} player */
  leave(_game, player) {
    state.seats.delete(player.conn);
  },

  /** @param {Game} game @param {Player} player @param {any} asked */
  message(game, player, asked) {
    const seat = state.seats.get(player.conn);
    if (!seat || typeof asked !== "object" || asked === null) return;
    // Ten messages a second, and a few at once; the rest are dropped unread.
    const now = Date.now();
    seat.tokens = Math.min(20, seat.tokens + ((now - seat.at) * 10) / 1000);
    seat.acts = Math.min(ACTS, seat.acts + ((now - seat.at) * ACTS) / 1000);
    seat.at = now;
    if (asked.t === "act") {
      if (seat.acts >= 1) seat.acts--, act(player, asked);
      return;
    }
    if (seat.tokens < 1) return;
    seat.tokens--;
    if (asked.t === "watch") {
      seat.watching = asked.on === false ? 0 : now + WATCH_MS;
      if (seat.watching) keepTime(game, LINGER_MS);
      return;
    }
    if (asked.t === "play") return join(game, player, asked);
    if (asked.t === "quit") {
      const human = state.fighters.get(player.who)?.human;
      if (human) human.at = -Infinity;
      return;
    }
    if (asked.t === "enter") return enter(game, player, asked);
    if (asked.t === "swap") return swap(game, player, asked);
    if (asked.t === "order") return order(game, player, asked);
    if (asked.t === "source") {
      if (asked.of !== "stray") return refuse(game, player, "Only the Stray's code is public.");
      if (now - seat.asked < 1000) return refuse(game, player, "Once a second is enough.");
      seat.asked = now;
      game.send(player, { t: "source", of: "stray", code: STRAY });
    }
  },

  /** Run the ticks that are due. @param {Game} game */
  timer(game) {
    if (!state.ticking) return;
    if (watched()) state.wanted = Math.max(state.wanted, Date.now() + LINGER_MS);
    else if (Date.now() > state.wanted) {
      // Nobody has watched for a while: the world stands still, just as it is, until somebody does.
      state.ticking = false;
      everyone(game, { t: "rest", on: true });
      for (const { id } of state.fighters.values()) {
        const creature = state.world.creatures.get(id);
        if (creature) honour(game, creature, "");
      }
      return;
    }
    const late = Date.now() - state.clock;
    const due = Math.floor(late / TICK_MS);
    for (let i = 0; i < Math.min(due, CATCH_UP); i++) tick(game);
    state.clock = due > CATCH_UP ? Date.now() : state.clock + due * TICK_MS;
    game.timer(Math.max(4, state.clock + TICK_MS - Date.now()));
  },
};
