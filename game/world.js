// The rules of the machine: bodies, blows, shots, falling, eating and everything that turns, cuts and
// burns. Nothing here knows the time of day or the network: `step` moves the world on by one tick, and
// the same seed, secret and calls always give the same fight. The seed draws the map, and anyone can work
// it out from there; the secret decides what must stay unknown, and never leaves here. The numbers are in tables.js, the place
// in map.js. What happened is left in `world.events` for whoever tells the watchers, and `view` is the
// one picture of the world that brains and displays are both given.

import { DRAIN, makeDistrict, SIZE, STEP_UP, TILE } from "./map.js";
import { pick, practiceSecret, secretStream } from "./random.js";
import { wayFinder } from "./route.js";
import { AIM, ANYWHERE, BODIES, DT, EAT, ENERGY, FOOD, HAZARD, KNIT, MARROW, PULL, RATE, REACH_USE, ROT, SHOVE, SURGERY, SWITCH, TRAPS, WEAPONS, WORTHY, WRETCH } from "./tables.js";

export const STATE = { idle: 0, moving: 1, main: 2, off: 3, bite: 4, eating: 5, surgery: 6, twitching: 7, falling: 8, stunned: 9 };
const GRAVITY = 22;
const SLOW = 0.86; // what is left of a knock after each tick
const MOST_BOLTS = 400;
const MACHINES = new Set(["grinder", "crusher", "saw", "fire", "acid", "door", "trapdoor", "spikes", "fall"]);

/**
 * @typedef {{ kind: "trapdoor" | "bridge" | "spikes", tiles: number[] }} Trap
 * @typedef {"main" | "off" | "bite"} Slot
 * @typedef {{ kind: string, ammo: number }} Held
 * @typedef {{ head: number, body: number, armL: number, armR: number, legs: number }} Parts
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ id: number, kind: string, x: number, y: number, z: number, n: number, body?: string, part?: string, of?: number }} ItemView
 * @typedef {{ view: ItemView, x: number, y: number, z: number, pad: number, gone: number, moved: boolean }} Item `gone` is the tick it rots away, or 0
 * @typedef {{
 *   id: number, name: string, owner: string, body: string, stray: boolean, human?: boolean, table: import("./tables.js").Body,
 *   x: number, y: number, z: number, a: number, vx: number, vy: number, vz: number, kx: number, ky: number,
 *   air: boolean, peak: number, head: number, trunk: number, armL: number, armR: number, legs: number, energy: number,
 *   main: Held | null, off: Held | null, kills: number, strayKills: number, shoves: number, damage: number, born: number,
 *   wantX: number, wantY: number, wantA: number | null, attack: { slot: Slot, aim: string, far: number } | null,
 *   ready: Record<Slot, number>, swing: { slot: Slot, attack: import("./tables.js").Attack, tick: number, aim: string, far: number } | null, show: number, shown: number,
 *   eats: number, foughtAt: number, blood: Map<number, number>, hurtAt: number, stun: number, frozen: number, dead: boolean, twitch: boolean, sawn: number, shove: { by: number, tick: number } | null,
 *   thought: string, marks: { kind: string, x: number, y: number }[], path: Point[], fresh: { parts: boolean, thought: boolean, marks: boolean },
 *   told: { parts: Parts, energy: number, held: { main: Held | null, off: Held | null }, thought: string, marks: { kind: string, x: number, y: number }[], path: Point[], partsAt: number, thoughtAt: number, marksAt: number },
 * }} Creature `head`, `trunk`, `armL`, `armR` and `legs` are health; `told` is what everyone has been told;
 * `blood` is the health it has taken from each creature it hurt, and `foughtAt` when it last struck or was struck
 */

/** Two places after the point is all anyone is told. @param {number} n */
const round = (n) => Math.round(n * 100) / 100;
/** @param {number} a */
const wrap = (a) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
/** @param {number} n @param {number} low @param {number} high */
const clamp = (n, low, high) => (n < low ? low : n > high ? high : n);

/** @typedef {ReturnType<typeof createWorld>} World */

/** What each stream of the secret decides. A creature's own `rand` is stream 1000 plus its id. */
const STREAM = { dice: 1, traps: 2, rhythms: 3, items: 4, brains: 5, creature: 1000 };

/**
 * A new district with nobody in it. Leave the secret out only for practice and tests: it is then made
 * from the seed.
 * @param {number} seed @param {Uint32Array} [secret] eight random words
 */
export function createWorld(seed, secret = practiceSecret(seed)) {
  const district = makeDistrict(seed);
  const fate = secretStream(secret, STREAM.rhythms);
  const n = SIZE * SIZE;
  const world = {
    tick: 0,
    /** The dice of every fight. */
    rand: secretStream(secret, STREAM.dice),
    /** Where the traps go, and what lies on the pads. */
    hide: secretStream(secret, STREAM.traps),
    deal: secretStream(secret, STREAM.items),
    /** A seed for each brain's own Math.random. */
    brains: secretStream(secret, STREAM.brains),
    /** The `rand` of one creature. @param {number} id */
    randOf: (id) => secretStream(secret, STREAM.creature + id),
    map: district.map,
    movers: district.movers,
    rhythms: district.paces.map(({ least, most }) => {
      const period = least + Math.floor(fate() * (most - least + 1));
      return { period, phase: Math.floor(fate() * period) };
    }),
    hideouts: district.hideouts,
    /** The trap each tile hides, if it does. @type {(Trap | null)[]} */
    trapAt: new Array(n).fill(null),
    /** The height of every tile now, with the lifts where they are. */
    floor: Float64Array.from(district.map.floor),
    /** 1 where nothing passes now: walls, shut doors, crushers that are down. */
    solid: Uint8Array.from(district.map.tiles, (tile) => (tile === "#" || tile === "D" ? 1 : 0)),
    burning: new Uint8Array(n),
    /** What each mover remembers between ticks. */
    machines: district.movers.map(() => ({ hold: 0, rest: 0, by: 0, byTick: -1000, byTill: -1, told: 0 })),
    /** Traps that went off, and when each is mended. @type {{ trap: Trap, level: number, tick: number }[]} */
    mending: [],
    pads: district.pads.map((pad) => ({ ...pad, item: 0, next: 0 })),
    surge: 0,
    /** @type {Map<number, Creature>} */
    creatures: new Map(),
    /** @type {Map<number, Item>} */
    items: new Map(),
    /** @type {{ by: number, attack: import("./tables.js").Attack, x: number, y: number, z: number, dx: number, dy: number, dz: number, left: number, aim: string, dmg: number }[]} */
    bolts: [],
    /** @type {{ by: number, attack: import("./tables.js").Attack, x: number, y: number, tick: number, dmg: number }[]} */
    shells: [],
    /** What happened since someone last took them. @type {any[]} */
    events: [],
    /** @type {{ tick: number, x: number, y: number, loud: number, kind: string, by?: number, tx?: number, ty?: number }[]} */
    noise: [],
    /** Who died since someone last took them. @type {{ creature: Creature, by: number, how: string }[]} */
    deaths: [],
    lastId: 0,
    route: wayFinder(district.map, district.movers),
    /** @type {{ tick: number, view: any } | null} */
    seen: null,
  };
  for (const [kind, many] of Object.entries(TRAPS)) for (let k = 0; k < many; k++) arm(world, /** @type {Trap["kind"]} */ (kind));
  for (const { x, y, movers } of district.switches) {
    const item = addItem(world, "switch", x, y, 0);
    world.map.links.push({ kind: "switch", item: item.view.id, movers });
  }
  stock(world);
  world.events = [];
  return world;
}

// ---- The place

/** The number of the tile at a place. @param {number} x @param {number} y */
const tileAt = (x, y) => clamp(Math.floor(y / TILE), 0, SIZE - 1) * SIZE + clamp(Math.floor(x / TILE), 0, SIZE - 1);

/** Whether a tile stops a creature whose feet are at `z`. @param {Ground} world @param {number} i @param {number} z */
const stops = (world, i, z) => world.solid[i] === 1 || world.floor[i] > z + STEP_UP;

/**
 * How far a straight line gets before something solid, at most `most`. `dz` is the climb for each metre along.
 * @param {World} world @param {number} x @param {number} y @param {number} z @param {number} dx @param {number} dy @param {number} dz @param {number} most
 */
export function cast(world, x, y, z, dx, dy, dz, most) {
  let tx = Math.floor(x / TILE);
  let ty = Math.floor(y / TILE);
  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  const eachX = dx ? Math.abs(TILE / dx) : Infinity;
  const eachY = dy ? Math.abs(TILE / dy) : Infinity;
  let nextX = dx ? ((dx > 0 ? (tx + 1) * TILE - x : x - tx * TILE) / Math.abs(dx)) : Infinity;
  let nextY = dy ? ((dy > 0 ? (ty + 1) * TILE - y : y - ty * TILE) / Math.abs(dy)) : Infinity;
  for (let guard = 0; guard < 120; guard++) {
    let at;
    if (nextX < nextY) (at = nextX), (nextX += eachX), (tx += sx);
    else (at = nextY), (nextY += eachY), (ty += sy);
    if (at >= most) return most;
    if (tx < 0 || ty < 0 || tx >= SIZE || ty >= SIZE) return at;
    const i = ty * SIZE + tx;
    if (world.solid[i] || world.floor[i] > z + dz * at) return at;
  }
  return most;
}

/** Whether nothing solid is between two places. @param {World} world @param {number} x @param {number} y @param {number} z @param {number} toX @param {number} toY @param {number} toZ */
export function clear(world, x, y, z, toX, toY, toZ) {
  const far = Math.hypot(toX - x, toY - y);
  if (far < 0.01) return true;
  return cast(world, x, y, z, (toX - x) / far, (toY - y) / far, (toZ - z) / far, far) >= far;
}

/** Move a round thing by a step, sliding along whatever stops it. @param {Ground} world @param {{ x: number, y: number, z: number }} thing @param {number} r @param {number} dx @param {number} dy */
export function slide(world, thing, r, dx, dy) {
  const parts = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.4));
  for (let k = 0; k < parts; k++) {
    let x = thing.x + dx / parts;
    let y = thing.y + dy / parts;
    const z = thing.z;
    let tx = Math.floor(x / TILE);
    let ty = Math.floor(y / TILE);
    if (stops(world, ty * SIZE + tx, z)) {
      // The middle itself would be inside: take back whichever half of the step did it.
      if (!stops(world, ty * SIZE + Math.floor(thing.x / TILE), z)) x = thing.x;
      else if (!stops(world, Math.floor(thing.y / TILE) * SIZE + tx, z)) y = thing.y;
      else (x = thing.x), (y = thing.y);
      tx = Math.floor(x / TILE);
      ty = Math.floor(y / TILE);
    }
    const left = tx * TILE;
    const top = ty * TILE;
    const i = ty * SIZE + tx;
    if (x - left < r && stops(world, i - 1, z)) x = left + r;
    else if (left + TILE - x < r && stops(world, i + 1, z)) x = left + TILE - r;
    if (y - top < r && stops(world, i - SIZE, z)) y = top + r;
    else if (top + TILE - y < r && stops(world, i + SIZE, z)) y = top + TILE - r;
    for (const cx of [0, 1]) {
      for (const cy of [0, 1]) {
        const ox = x - (left + cx * TILE);
        const oy = y - (top + cy * TILE);
        const away = ox * ox + oy * oy;
        if (away >= r * r || away === 0 || !stops(world, i + (cx ? 1 : -1) + (cy ? SIZE : -SIZE), z)) continue;
        const long = Math.sqrt(away);
        x += (ox / long) * (r - long);
        y += (oy / long) * (r - long);
      }
    }
    thing.x = x;
    thing.y = y;
  }
}

/** Put a creature that a machine closed on back on open floor. @param {World} world @param {Creature} c */
function free(world, c) {
  const at = tileAt(c.x, c.y);
  if (!stops(world, at, c.z)) return;
  let best = -1;
  let least = Infinity;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const i = at + dy * SIZE + dx;
      if (i < 0 || i >= world.solid.length || world.solid[i] || world.floor[i] > c.z + 3) continue;
      const away = Math.hypot(((i % SIZE) + 0.5) * TILE - c.x, (Math.floor(i / SIZE) + 0.5) * TILE - c.y);
      if (away < least) (least = away), (best = i);
    }
  }
  if (best < 0) return;
  c.x = ((best % SIZE) + 0.5) * TILE;
  c.y = (Math.floor(best / SIZE) + 0.5) * TILE;
  c.z = Math.max(c.z, world.floor[best]);
}

/** @param {World} world @param {string} kind @param {number} x @param {number} y @param {number} loud @param {{ by?: number, tx?: number, ty?: number }} [more] */
function sound(world, kind, x, y, loud, more) {
  world.noise.push({ tick: world.tick, x: round(x), y: round(y), loud, kind, ...more });
}

/** A sound of its own, that no other event tells of. @param {World} world @param {string} kind @param {number} x @param {number} y @param {number} loud */
function bang(world, kind, x, y, loud) {
  sound(world, kind, x, y, loud);
  world.events.push({ e: "noise", x: round(x), y: round(y), loud, kind });
}

/** Whose doing it is when a machine hurts this creature: whoever just shoved it, or threw the switch. @param {World} world @param {Creature} c @param {{ by: number, byTill: number }} [machine] */
function blame(world, c, machine) {
  if (c.shove && world.tick - c.shove.tick <= SHOVE.lasts) return c.shove.by;
  if (machine && machine.by !== c.id && world.tick <= machine.byTill) return machine.by;
  return 0;
}

/** @param {World} world */
function runMachines(world) {
  const { tick, movers, machines, rhythms, creatures } = world;
  const round = rhythms[movers.findIndex((mover) => mover.kind === "drain")];
  if ((tick + round.phase) % round.period < PULL.lasts && tick > PULL.lasts) world.surge = Math.max(world.surge, 1);
  else if (world.surge) world.surge--;
  world.burning.fill(0);
  movers.forEach((mover, m) => {
    const machine = machines[m];
    const { period, phase } = rhythms[m];
    const first = mover.tiles[0];
    const last = mover.tiles[mover.tiles.length - 1];
    const x = (((first % SIZE) + (last % SIZE)) / 2 + 0.5) * TILE;
    const y = ((Math.floor(first / SIZE) + Math.floor(last / SIZE)) / 2 + 0.5) * TILE;
    const on = (/** @type {Creature} */ c) => mover.tiles.includes(tileAt(c.x, c.y));

    if (mover.kind === "door") {
      const before = mover.v;
      if (machine.hold > 0) {
        mover.v = Math.min(1, mover.v + 0.25);
        machine.hold--;
      } else if (mover.v > 0) {
        mover.v = Math.max(0, mover.v - 0.2);
        machine.rest = 14;
      } else if (machine.rest > 0) machine.rest--;
      else for (const c of creatures.values()) if (Math.hypot(c.x - x, c.y - y) < 3.6 + c.table.radius) machine.hold = 45;
      if (before > 0.3 && mover.v <= 0.3) {
        bang(world, "slam", x, y, 12);
        for (const c of [...creatures.values()]) if (on(c)) hurt(world, c, "body", HAZARD.door, blame(world, c), "door");
      }
      for (const i of mover.tiles) world.solid[i] = mover.v < 0.3 ? 1 : 0;
    } else if (mover.kind === "lift") {
      const link = world.map.links.find((link) => link.kind === "lift" && link.mover === m);
      if (!link || link.kind !== "lift") return;
      let ridden = false;
      for (const c of creatures.values()) if (!c.air && on(c)) ridden = true;
      machine.hold = ridden ? 30 : machine.hold - 1;
      mover.v = clamp(mover.v + (machine.hold > 0 ? 3 : -3) * DT, link.low, link.high);
      for (const i of mover.tiles) world.floor[i] = mover.v;
    } else if (mover.kind === "crusher") {
      const t = (tick + phase) % period;
      const before = mover.v;
      mover.v = t < period - 26 ? 0 : t < period - 14 ? 0.1 : t < period - 12 ? 0.6 : t < period - 6 ? 1 : (period - t) / 7;
      if (before < 1 && mover.v === 1) {
        for (const c of [...creatures.values()]) if (on(c)) hurt(world, c, "body", HAZARD.crusher, blame(world, c, machine), "crusher");
      }
      for (const i of mover.tiles) world.solid[i] = mover.v > 0.6 ? 1 : 0;
    } else if (mover.kind === "saw") {
      const t = ((tick + phase) % period) / period;
      mover.v = t < 0.5 ? t * 2 : 2 - t * 2;
      const along = mover.v * (mover.tiles.length - 1);
      const a = mover.tiles[Math.floor(along)];
      const b = mover.tiles[Math.min(mover.tiles.length - 1, Math.floor(along) + 1)];
      const part = along % 1;
      const bx = (((a % SIZE) * (1 - part) + (b % SIZE) * part) + 0.5) * TILE;
      const by = ((Math.floor(a / SIZE) * (1 - part) + Math.floor(b / SIZE) * part) + 0.5) * TILE;
      for (const c of [...creatures.values()]) {
        const away = Math.hypot(c.x - bx, c.y - by);
        if (away > 0.8 + c.table.radius || tick < c.sawn || Math.abs(c.z - world.floor[a]) > 1) continue;
        c.sawn = tick + HAZARD.sawEvery;
        const who = blame(world, c, machine);
        knock(world, c, (c.x - bx) / (away || 1), (c.y - by) / (away || 1), HAZARD.sawKnock, 0);
        hurt(world, c, world.rand() < 0.5 ? "legs" : "body", HAZARD.saw, who, "saw");
      }
    } else if (mover.kind === "vent") {
      const t = (tick + phase) % period;
      const warn = period - 50;
      const burn = period - 26;
      mover.v = t < warn ? 0 : t < burn ? 0.1 + (0.8 * (t - warn)) / (burn - warn) : 1;
      if (mover.v === 1) for (const i of mover.tiles) world.burning[i] = m + 1;
    } else mover.v = (mover.v + DT * (world.surge ? 2.6 : 0.7)) % (Math.PI * 2);
  });
}

/** Set off the machines a switch is wired to. @param {World} world @param {number[]} movers @param {Creature} by */
function throwSwitch(world, movers, by) {
  let worked = false;
  for (const m of movers) {
    const machine = world.machines[m];
    if (world.tick - machine.byTick < SWITCH) continue;
    worked = true;
    machine.by = by.id;
    machine.byTick = world.tick;
    const { kind } = world.movers[m];
    // Only the one round that the switch began is the thrower's work.
    machine.byTill = world.tick + (kind === "drain" ? PULL.lasts : kind === "crusher" ? 16 : 36);
    const rhythm = world.rhythms[m];
    if (kind === "drain") world.surge = PULL.lasts;
    else rhythm.phase = (((rhythm.period - (kind === "crusher" ? 20 : 34) - world.tick) % rhythm.period) + rhythm.period) % rhythm.period;
  }
  if (!worked) return;
  by.energy = Math.max(0, by.energy - ENERGY.pull);
  bang(world, "switch", by.x, by.y, 15);
}

/** Change what everyone is told about some tiles. @param {World} world @param {number[]} at @param {string} tile @param {number} floor */
function redraw(world, at, tile, floor) {
  const tiles = [...world.map.tiles];
  const heights = [...world.map.floor];
  for (const i of at) {
    tiles[i] = tile;
    heights[i] = world.floor[i] = floor;
    world.events.push({ e: "map", i, tile, floor });
  }
  world.map = { ...world.map, tiles: tiles.join(""), floor: heights };
  world.route = wayFinder(world.map, world.movers);
}

/** Hide a trap of this kind somewhere, well away from every other so that each can be walked round. @param {World} world @param {Trap["kind"]} kind */
function arm(world, kind) {
  const near = (/** @type {number} */ i) => {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) if (world.trapAt[i + dy * SIZE + dx] || world.mending.some(({ trap }) => trap.tiles.includes(i + dy * SIZE + dx))) return true;
    }
    return false;
  };
  for (let tries = 0; tries < 60; tries++) {
    const tiles = kind === "bridge" ? pick(world.hide, world.hideouts.bridges) : [pick(world.hide, world.hideouts.open)];
    // A false bridge may lie beside another, since the acid under it can be waded.
    if (tiles.some((i) => world.map.tiles[i] !== "." || world.trapAt[i] || (kind !== "bridge" && near(i)))) continue;
    if ([...world.creatures.values()].some((c) => tiles.includes(tileAt(c.x, c.y)))) continue;
    for (const i of tiles) world.trapAt[i] = { kind, tiles };
    return;
  }
}

/** A hidden trap goes off under someone, and is hidden no longer. @param {World} world @param {Trap} trap @param {Creature} c */
function spring(world, trap, c) {
  const level = world.floor[trap.tiles[0]];
  for (const i of trap.tiles) world.trapAt[i] = null;
  world.mending.push({ trap, level, tick: world.tick + HAZARD.trapOpen });
  const who = blame(world, c);
  bang(world, trap.kind, c.x, c.y, 14);
  if (trap.kind === "trapdoor") {
    redraw(world, trap.tiles, "G", level - 6);
    c.stun = world.tick + 40;
  } else if (trap.kind === "bridge") {
    redraw(world, trap.tiles, "~", level - 0.5);
    c.stun = world.tick + 16;
    hurt(world, c, "legs", 40, who, "acid");
  } else {
    redraw(world, trap.tiles, "^", level);
    c.stun = world.tick + 12;
    hurt(world, c, "legs", 50, who, "spikes");
    if (!c.dead) hurt(world, c, "body", 25, who, "spikes");
  }
}

/** Mend traps that were found long ago, and hide another somewhere for each. @param {World} world */
function mend(world) {
  const [next] = world.mending;
  if (!next || world.tick < next.tick) return;
  const { trap, level } = next;
  for (const c of world.creatures.values()) if (trap.tiles.includes(tileAt(c.x, c.y))) return;
  world.mending.shift();
  redraw(world, trap.tiles, ".", level);
  arm(world, trap.kind);
}

// ---- Things that lie about

/** @param {World} world @param {string} kind @param {number} x @param {number} y @param {number} n @param {{ body?: string, part?: string, of?: number, rot?: number, pad?: number }} [more] @returns {Item} */
function addItem(world, kind, x, y, n, more = {}) {
  const { rot = 0, pad = -1, ...rest } = more;
  const z = world.floor[tileAt(x, y)];
  const view = { id: ++world.lastId, kind, x: round(x), y: round(y), z: round(z), n: Math.round(n), ...rest };
  const item = { view, x, y, z, pad, gone: rot ? world.tick + rot : 0, moved: false };
  world.items.set(view.id, item);
  world.events.push({ e: "item", item: view });
  return item;
}

/** @param {World} world @param {Item} item */
function removeItem(world, item) {
  world.items.delete(item.view.id);
  world.events.push({ e: "item", id: item.view.id, gone: true });
  if (item.pad >= 0) world.pads[item.pad].next = world.tick + world.pads[item.pad].every;
}

/** Tell everyone an item holds less, or lies elsewhere. @param {World} world @param {Item} item @param {number} n */
function changeItem(world, item, n) {
  item.view = { ...item.view, n: Math.round(n) };
  world.events.push({ e: "item", item: item.view });
}

/** Put out the items that are due. @param {World} world */
function stock(world) {
  world.pads.forEach((pad, p) => {
    if (world.items.get(pad.item)?.pad === p || world.tick < pad.next) return;
    const kind = pick(world.deal, pad.kinds);
    pad.item = addItem(world, kind, pad.x, pad.y, WEAPONS[kind]?.ammo ?? (kind === "ammo" ? 1 : 0), { pad: p }).view.id;
  });
}

/** @param {World} world @param {Held} held @param {number} x @param {number} y */
const letFall = (world, held, x, y) => addItem(world, held.kind, x, y, held.ammo, { rot: ROT.weapon });

/** Rot, and the Drain dragging things in. @param {World} world */
function runItems(world) {
  for (const item of [...world.items.values()]) {
    if (item.gone && world.tick >= item.gone) {
      removeItem(world, item);
      continue;
    }
    if (item.pad >= 0 || item.view.kind === "switch") continue;
    const dx = DRAIN.x - item.x;
    const dy = DRAIN.y - item.y;
    const away = Math.hypot(dx, dy);
    if (away > 17) continue;
    if (away < PULL.dead) {
      bang(world, "grind", item.x, item.y, 10);
      removeItem(world, item);
      continue;
    }
    const pull = 0.35 + pullAt(world, away) * 0.45;
    const nx = item.x + ((dx / away) * pull - (dy / away) * pull * 0.5) * DT;
    const ny = item.y + ((dy / away) * pull + (dx / away) * pull * 0.5) * DT;
    const i = tileAt(nx, ny);
    if (stops(world, i, item.z)) continue;
    item.x = nx;
    item.y = ny;
    item.z = world.floor[i];
    if (Math.hypot(nx - item.view.x, ny - item.view.y) > 0.15) item.moved = true;
  }
}

/** How hard the Drain pulls at this distance from its middle, in metres a second. @param {Pick<World, "surge">} world @param {number} away */
function pullAt(world, away) {
  if (away < DRAIN.radius) return PULL.inside;
  if (away > PULL.near) return 0;
  return (world.surge ? PULL.surge : PULL.rim) * ((PULL.near - away) / (PULL.near - DRAIN.radius)) ** 1.3;
}

// ---- Blows

/**
 * Push a creature. A push that is hard enough makes what the machines do to it next the pusher's work.
 * @param {World} world @param {Creature} c @param {number} dx @param {number} dy @param {number} power @param {number} by
 */
function knock(world, c, dx, dy, power, by) {
  const grip = c.table.grip;
  c.kx += dx * power * grip;
  c.ky += dy * power * grip;
  const fast = Math.hypot(c.kx, c.ky);
  if (fast > 16) (c.kx *= 16 / fast), (c.ky *= 16 / fast);
  if (power * grip >= 9) c.stun = Math.max(c.stun, world.tick + 6);
  if (by && by !== c.id && power >= SHOVE.knock) c.shove = { by, tick: world.tick };
}

/** Which part a blow lands on. @param {World} world @param {Creature} c @param {string} aim @param {number} [stray] less than 1 for a far shot */
function partHit(world, c, aim, stray = 1) {
  const { rand } = world;
  if (rand() < (AIM[/** @type {keyof typeof AIM} */ (aim)] ?? AIM.body) * stray) {
    if (aim === "arms") return rand() < 0.5 ? "armL" : "armR";
    return aim;
  }
  let left = rand();
  for (const [part, chance] of ANYWHERE[c.table.arm ? "arms" : "none"]) if ((left -= chance) < 0) return part;
  return "body";
}

/** Hurt one part of a creature. `by` is a creature's id, or 0. @param {World} world @param {Creature} c @param {string} part @param {number} dmg @param {number} by @param {string} how */
function hurt(world, c, part, dmg, by, how) {
  if (c.dead || dmg <= 0) return;
  if ((part === "armL" && c.armL <= 0) || (part === "armR" && c.armR <= 0) || (part === "legs" && c.legs <= 0)) part = "body";
  world.events.push({ e: "hit", id: c.id, by, part, dmg: Math.round(dmg), x: round(c.x), y: round(c.y), z: round(c.z + c.table.height * (part === "head" ? 0.9 : part === "legs" ? 0.25 : 0.6)) });
  const from = world.creatures.get(by);
  if (from && from !== c) {
    from.damage += dmg;
    from.blood.set(c.id, (from.blood.get(c.id) ?? 0) + dmg);
    c.foughtAt = world.tick;
    c.eats = 0;
  }
  c.fresh.parts = true;
  c.hurtAt = world.tick;
  if (part === "head") c.head -= dmg;
  else if (part === "legs") {
    const before = Math.ceil(c.legs / c.table.leg);
    c.legs = Math.max(0, c.legs - dmg);
    for (let n = Math.ceil(c.legs / c.table.leg); n < before; n++) sever(world, c, "legs");
  } else if (part === "armL" || part === "armR") {
    c[part] = Math.max(0, c[part] - dmg);
    if (c[part] === 0) sever(world, c, part);
  } else c.trunk -= dmg;
  if (c.head <= 0) sever(world, c, "head");
  if (c.head <= 0 || c.trunk <= 0) die(world, c, by, how);
}

/** A part comes off and flies a little way. @param {World} world @param {Creature} c @param {"head" | "armL" | "armR" | "legs"} part */
function sever(world, c, part) {
  const a = world.rand() * Math.PI * 2;
  const speed = 2 + world.rand() * 4;
  const vx = Math.cos(a) * speed + c.kx * 0.5;
  const vy = Math.sin(a) * speed + c.ky * 0.5;
  const far = Math.hypot(vx, vy) * 0.6;
  const go = Math.max(0, cast(world, c.x, c.y, c.z + 0.7, vx / (far / 0.6), vy / (far / 0.6), 0, far) - 0.3);
  const item = addItem(world, "part", c.x + (vx / (far / 0.6)) * go, c.y + (vy / (far / 0.6)) * go, FOOD[part], { part, body: c.body, of: c.id, rot: ROT.part });
  world.events.pop(); // the event below carries the item
  world.events.push({ e: "limb", id: c.id, part, x: round(c.x), y: round(c.y), z: round(c.z + c.table.height * 0.6), vx: round(vx), vy: round(vy), vz: round(3 + world.rand() * 3), item: item.view });
  if (part === "head") return;
  c.trunk -= c.table.body * 0.06;
  const slot = part === "armR" ? "main" : part === "armL" ? "off" : null;
  const held = slot && c[slot];
  if (slot && held) {
    letFall(world, held, c.x, c.y);
    c[slot] = null;
  }
}

/**
 * Whether killing this creature counts. Strays always do. A fighter does only if it fought: otherwise one
 * person could feed helpless creatures to a strong one. Blood drawn from the killer is the easiest to
 * arrange, so more of it is needed.
 * @param {Creature} c @param {number} by
 */
function worthy(c, by) {
  if (c.stray) return true;
  const own = c.blood.get(by) ?? 0;
  return own >= WORTHY.killer || c.damage - own >= WORTHY.others;
}

/** @param {World} world @param {Creature} c @param {number} by @param {string} how */
function die(world, c, by, how) {
  if (c.dead) return;
  c.dead = true;
  world.creatures.delete(c.id);
  const killer = by === c.id ? undefined : world.creatures.get(by);
  const fair = killer !== undefined && worthy(c, by);
  if (killer && fair) {
    killer.kills++;
    if (c.stray) killer.strayKills++;
    if (MACHINES.has(how)) killer.shoves++;
  }
  world.events.push({ e: "die", id: c.id, by: killer ? by : 0, how, x: round(c.x), y: round(c.y), z: round(c.z), ...(killer && !fair ? { idle: true } : {}) });
  world.deaths.push({ creature: c, by: killer ? by : 0, how });
  sound(world, "death", c.x, c.y, 16);
  if (how === "grinder" || how === "trapdoor") return;
  addItem(world, "corpse", c.x, c.y, c.table.food, { body: c.body, of: c.id, rot: ROT.corpse });
  for (const held of [c.main, c.off]) if (held) letFall(world, held, c.x + world.rand() - 0.5, c.y + world.rand() - 0.5);
}

/** What a creature strikes with in a slot now, or null. @param {Pick<Creature, "table" | "armR" | "armL" | "main" | "off">} c @param {Slot} slot */
export function attackOf(c, slot) {
  if (slot === "bite") return c.table.bite;
  if (c.table.arm && (slot === "main" ? c.armR : c.armL) <= 0) return null;
  const held = c[slot];
  if (held && (!WEAPONS[held.kind].ammo || held.ammo > 0)) return WEAPONS[held.kind];
  return c.table[slot];
}

/** What is held for this slot. @param {Creature} c @param {Slot} slot */
const heldFor = (c, slot) => (slot === "bite" ? null : c[slot]);

/** Start the blow a creature was told to strike, if it is ready, and land the one it started. @param {World} world @param {Creature} c */
function strike(world, c) {
  const { tick } = world;
  if (!c.swing && c.attack && tick >= c.stun && !c.air) {
    const { slot } = c.attack;
    const attack = attackOf(c, slot);
    if (attack && tick >= c.ready[slot]) {
      c.eats = 0;
      c.foughtAt = tick;
      const skilled = c.body === "wretch" && heldFor(c, slot);
      c.ready[slot] = tick + Math.round(attack.cool * (skilled ? WRETCH.cool : 1));
      c.energy = Math.max(0, c.energy - attack.energy);
      c.swing = { slot, attack, tick: tick + attack.wind, aim: c.attack.aim, far: c.attack.far };
      c.show = STATE[slot];
      c.shown = tick + attack.wind + 4;
      if (attack.dash) {
        const legs = Math.ceil(c.legs / c.table.leg) / c.table.legs;
        c.kx += Math.cos(c.a) * attack.dash * legs;
        c.ky += Math.sin(c.a) * attack.dash * legs;
      }
    }
  }
  if (!c.swing || tick < c.swing.tick) return;
  const { slot, attack, aim, far } = c.swing;
  c.swing = null;
  c.foughtAt = tick;
  const held = heldFor(c, slot);
  if (attack.ammo && slot !== "bite") {
    if (!held || held.kind !== attack.how || held.ammo <= 0) return;
    c[slot] = { ...held, ammo: held.ammo - 1 };
    c.fresh.parts = true;
  }
  const dmg = attack.dmg * (c.body === "wretch" && held ? WRETCH.dmg : 1) * (c.energy > 0 ? 1 : 0.5);
  if (attack.reach !== undefined) swing(world, c, attack, dmg, aim);
  else shoot(world, c, attack, dmg, aim, far);
}

/** How much of a blow from (x, y) gets through. @param {Creature} c @param {number} x @param {number} y */
const armour = (c, x, y) => (c.table.armour && Math.abs(wrap(Math.atan2(y - c.y, x - c.x) - c.a)) < 1.05 ? c.table.armour : 1);

/**
 * Whether a close blow can get from one creature to another. On the level it goes at waist height; up or
 * down a ledge it goes over the edge, from as high as the higher of them can reach.
 * @param {World} world @param {Creature} c @param {Creature} to
 */
function within(world, c, to) {
  if (Math.abs(to.z - c.z) <= 0.6) return clear(world, c.x, c.y, c.z + 1, to.x, to.y, to.z + 1);
  const top = Math.max(c.z + c.table.height, to.z + to.table.height) + 0.2;
  return clear(world, c.x, c.y, top, to.x, to.y, top);
}

/** A close blow. @param {World} world @param {Creature} c @param {import("./tables.js").Attack} attack @param {number} dmg @param {string} aim */
function swing(world, c, attack, dmg, aim) {
  /** @type {{ to: Creature, away: number }[]} */
  let hits = [];
  for (const to of world.creatures.values()) {
    if (to === c) continue;
    const away = Math.hypot(to.x - c.x, to.y - c.y);
    const gap = away - to.table.radius - c.table.radius;
    if (gap > /** @type {number} */ (attack.reach) || Math.abs(to.z - c.z) > Math.max(2, c.table.height + 0.4)) continue;
    // A thing that fills your view is hard to miss, so nearness widens the arc.
    if (Math.abs(wrap(Math.atan2(to.y - c.y, to.x - c.x) - c.a)) > /** @type {number} */ (attack.arc) + Math.atan2(to.table.radius, away) * 0.7) continue;
    if (within(world, c, to)) hits.push({ to, away });
  }
  if (!attack.sweep && hits.length > 1) hits = [hits.reduce((a, b) => (b.away < a.away ? b : a))];
  for (const { to, away } of hits) {
    const part = partHit(world, to, aim);
    knock(world, to, (to.x - c.x) / (away || 1), (to.y - c.y) / (away || 1), attack.knock, c.id);
    hurt(world, to, part, dmg * armour(to, c.x, c.y) * (part === "legs" || part.startsWith("arm") ? (attack.limbs ?? 1) : 1), c.id, attack.how);
  }
}

/** A shot. The body points it up or down at whatever stands nearest the line. @param {World} world @param {Creature} c @param {import("./tables.js").Attack} attack @param {number} dmg @param {string} aim @param {number} far */
function shoot(world, c, attack, dmg, aim, far) {
  const { rand } = world;
  const range = /** @type {number} */ (attack.range);
  const spread = /** @type {number} */ (attack.spread) * c.table.shaky;
  const z = c.z + c.table.height * 0.65;
  if (attack.lob) {
    const long = clamp(far, 4, range) * (1 + (rand() - 0.5) * 2 * spread);
    const a = c.a + (rand() - 0.5) * 2 * spread;
    const x = clamp(c.x + Math.cos(a) * long, 1, SIZE * TILE - 1);
    const y = clamp(c.y + Math.sin(a) * long, 1, SIZE * TILE - 1);
    world.shells.push({ by: c.id, attack, x, y, tick: world.tick + Math.round((0.5 + long / 24) * RATE), dmg });
    tellShot(world, c, attack, z, x, y, world.floor[tileAt(x, y)]);
    return;
  }
  let lift = 0;
  let nearest = 0.1;
  for (const to of world.creatures.values()) {
    if (to === c) continue;
    const away = Math.hypot(to.x - c.x, to.y - c.y);
    if (away > range || away < 0.1) continue;
    const off = Math.abs(wrap(Math.atan2(to.y - c.y, to.x - c.x) - c.a)) - Math.atan2(to.table.radius, away);
    if (off >= nearest) continue;
    const middle = to.z + to.table.height * (aim === "head" ? 0.85 : aim === "legs" ? 0.3 : 0.55);
    if (!clear(world, c.x, c.y, z, to.x, to.y, middle)) continue;
    nearest = off;
    lift = (middle - z) / away;
  }
  /** Damage gathered on each creature and part, so that one shot is one hit. @type {Map<string, { to: Creature, part: string, dmg: number }>} */
  const sum = new Map();
  let ex = c.x;
  let ey = c.y;
  let ez = z;
  for (let k = 0; k < (attack.pellets ?? 1); k++) {
    const a = c.a + (rand() + rand() + rand() - 1.5) * spread;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const reach = cast(world, c.x, c.y, z, dx, dy, lift, range);
    if (k === 0 || attack.pellets === undefined) (ex = c.x + dx * reach), (ey = c.y + dy * reach), (ez = z + lift * reach);
    if (attack.speed) {
      if (world.bolts.length < MOST_BOLTS) world.bolts.push({ by: c.id, attack, x: c.x, y: c.y, z, dx, dy, dz: lift, left: reach, aim, dmg });
      continue;
    }
    for (const { to, along } of onLine(world, c.id, c.x, c.y, z, dx, dy, lift, reach)) {
      const part = partHit(world, to, aim, 1 - (along / range) * 0.5);
      const key = to.id + part;
      const got = sum.get(key) ?? { to, part, dmg: 0 };
      got.dmg += dmg * armour(to, c.x, c.y);
      sum.set(key, got);
      knock(world, to, dx, dy, attack.knock, c.id);
      if (attack.pellets) to.shove = { by: c.id, tick: world.tick };
      if (!attack.pierce) break;
    }
  }
  tellShot(world, c, attack, z, ex, ey, ez);
  for (const { to, part, dmg } of sum.values()) hurt(world, to, part, dmg, c.id, attack.how);
}

/** @param {World} world @param {Creature} c @param {import("./tables.js").Attack} attack @param {number} z @param {number} tx @param {number} ty @param {number} tz */
function tellShot(world, c, attack, z, tx, ty, tz) {
  world.events.push({ e: "shot", by: c.id, kind: attack.how, x: round(c.x), y: round(c.y), z: round(z), tx: round(tx), ty: round(ty), tz: round(tz) });
  sound(world, attack.how, c.x, c.y, attack.loud ?? 10, { by: c.id, tx: round(tx), ty: round(ty) });
}

/** The creatures a line passes through, nearest first. @param {World} world @param {number} by @param {number} x @param {number} y @param {number} z @param {number} dx @param {number} dy @param {number} dz @param {number} long */
function onLine(world, by, x, y, z, dx, dy, dz, long) {
  /** @type {{ to: Creature, along: number }[]} */
  const found = [];
  for (const to of world.creatures.values()) {
    if (to.id === by) continue;
    const ox = to.x - x;
    const oy = to.y - y;
    const along = ox * dx + oy * dy;
    const r = to.table.radius + 0.08;
    if (along < -r || along > long + r || Math.abs(ox * dy - oy * dx) > r) continue;
    const at = z + dz * Math.max(0, along);
    if (at > to.z - 0.2 && at < to.z + to.table.height + 0.25) found.push({ to, along });
  }
  return found.length > 1 ? found.sort((a, b) => a.along - b.along) : found;
}

/** Move what is in the air. @param {World} world */
function runShots(world) {
  if (world.bolts.length) {
    world.bolts = world.bolts.filter((bolt) => {
      const step = Math.min(bolt.left, /** @type {number} */ (bolt.attack.speed) * DT);
      const [first] = onLine(world, bolt.by, bolt.x, bolt.y, bolt.z, bolt.dx, bolt.dy, bolt.dz, step);
      if (first) {
        const { to } = first;
        const part = partHit(world, to, bolt.aim, 0.6 + (0.4 * bolt.left) / /** @type {number} */ (bolt.attack.range));
        knock(world, to, bolt.dx, bolt.dy, bolt.attack.knock, bolt.by);
        hurt(world, to, part, bolt.dmg * armour(to, to.x - bolt.dx * 5, to.y - bolt.dy * 5), bolt.by, bolt.attack.how);
        return false;
      }
      bolt.x += bolt.dx * step;
      bolt.y += bolt.dy * step;
      bolt.z += bolt.dz * step;
      bolt.left -= step;
      return bolt.left > 0.01;
    });
  }
  if (world.shells.length) {
    world.shells = world.shells.filter((shell) => {
      if (world.tick < shell.tick) return true;
      const i = tileAt(shell.x, shell.y);
      const z = world.floor[i];
      bang(world, "blast", shell.x, shell.y, 40);
      if (world.solid[i]) return false;
      const wide = /** @type {number} */ (shell.attack.splash);
      for (const c of [...world.creatures.values()]) {
        const away = Math.max(0, Math.hypot(c.x - shell.x, c.y - shell.y) - c.table.radius);
        if (away > wide || Math.abs(c.z - z) > 3 || !clear(world, shell.x, shell.y, z + 1.2, c.x, c.y, c.z + 1.2)) continue;
        const part = 1 - (away / wide) * 0.75;
        const long = Math.hypot(c.x - shell.x, c.y - shell.y) || 1;
        knock(world, c, (c.x - shell.x) / long, (c.y - shell.y) / long, shell.attack.knock * part, shell.by);
        hurt(world, c, partHit(world, c, "body", 0.4), shell.dmg * part, shell.by, shell.attack.how);
      }
      return false;
    });
  }
}

// ---- Creatures

/**
 * Drop a new creature in at a chute away from the fighting.
 * @param {World} world @param {{ name: string, owner: string, body: string, stray: boolean, human?: boolean }} who
 */
export function spawn(world, who) {
  const table = BODIES[who.body];
  const living = [...world.creatures.values()];
  const best = world.map.chutes
    .map((chute) => ({ chute, away: Math.min(30, ...living.map((c) => Math.hypot(c.x - chute.x, c.y - chute.y))) + world.rand() * 8 }))
    .sort((a, b) => b.away - a.away)[0].chute;
  const { x, y } = best;
  const z = world.floor[tileAt(x, y)];
  const a = round(Math.atan2(DRAIN.y - y, DRAIN.x - x));
  /** @type {Creature} */
  const c = {
    id: ++world.lastId, ...who, table,
    x, y, z: z + 7, a, vx: 0, vy: 0, vz: 0, kx: 0, ky: 0, air: true, peak: z,
    head: table.head, trunk: table.body, armL: table.arm, armR: table.arm, legs: table.leg * table.legs, energy: 100,
    main: null, off: null, kills: 0, strayKills: 0, shoves: 0, damage: 0, born: world.tick,
    wantX: 0, wantY: 0, wantA: null, attack: null, ready: { main: 0, off: 0, bite: 0 }, swing: null, show: 0, shown: 0,
    eats: 0, foughtAt: -1000, blood: new Map(), hurtAt: 0, stun: 0, frozen: 0, dead: false, twitch: false, sawn: 0, shove: null,
    thought: "", marks: [], path: [], fresh: { parts: false, thought: false, marks: false },
    told: { parts: partsOf(/** @type {any} */ ({ head: table.head, trunk: table.body, armL: table.arm, armR: table.arm, legs: table.leg * table.legs, table })), energy: 100, held: { main: null, off: null }, thought: "", marks: [], path: [], partsAt: 0, thoughtAt: -100, marksAt: -100 },
  };
  world.creatures.set(c.id, c);
  world.events.push({ e: "spawn", c: told(c) });
  return c;
}

/** Freeze a creature for a swap of its brain. @param {World} world @param {Creature} c */
export function operate(world, c) {
  c.frozen = world.tick + SURGERY;
  c.twitch = false;
  c.attack = null;
  c.wantX = c.wantY = 0;
  c.eats = 0;
  world.events.push({ e: "surgery", id: c.id });
}

/** Drop a creature through the floor: nobody's kill. @param {World} world @param {Creature} c */
export function remove(world, c) {
  die(world, c, 0, "trapdoor");
}

/**
 * One tick of turning, walking and being pushed. The display runs this too, for the creature a person
 * steers, so that it answers at once: it may use nothing here but what `Walker` and `Ground` name.
 * @typedef {Pick<Creature, "table" | "x" | "y" | "z" | "a" | "vx" | "vy" | "kx" | "ky" | "air" | "legs" | "stun" | "frozen" | "eats" | "wantX" | "wantY" | "wantA"> & { swing: { attack: { reach?: number, dash?: number } } | null }} Walker
 * @typedef {Pick<World, "tick" | "solid" | "floor" | "surge">} Ground
 * @param {Ground} world @param {Walker} c
 */
export function walk(world, c) {
  const { tick } = world;
  const { table } = c;
  const awake = tick >= c.frozen && tick >= c.stun;
  let speed = table.speed * (0.2 + (0.8 * Math.ceil(c.legs / table.leg)) / table.legs);
  if (c.swing && !c.swing.attack.dash) speed *= c.swing.attack.reach !== undefined ? 0.75 : 0.6;
  let tx = 0;
  let ty = 0;
  if (awake && !c.eats) {
    tx = c.wantX * speed;
    ty = c.wantY * speed;
    // Without being told where to look, a body looks where it goes.
    const want = c.wantA ?? (tx || ty ? Math.atan2(ty, tx) : c.a);
    const turn = clamp(wrap(want - c.a), -table.turn * DT, table.turn * DT);
    c.a = wrap(c.a + turn);
  }
  const push = table.accel * DT * (c.air ? 0.25 : 1);
  const gx = tx - c.vx;
  const gy = ty - c.vy;
  const gap = Math.hypot(gx, gy);
  if (gap > push) (c.vx += (gx / gap) * push), (c.vy += (gy / gap) * push);
  else (c.vx = tx), (c.vy = ty);

  let px = 0;
  let py = 0;
  const dx = DRAIN.x - c.x;
  const dy = DRAIN.y - c.y;
  const away = Math.hypot(dx, dy);
  if (away < PULL.near && c.z < 1) {
    const pull = pullAt(world, away) * (away < DRAIN.radius ? 1 : 0.5 + table.grip / 2);
    px = (dx / away) * pull - (dy / away) * pull * 0.5;
    py = (dy / away) * pull + (dx / away) * pull * 0.5;
    if (away < DRAIN.radius) (c.vx *= 0.7), (c.vy *= 0.7);
  }
  if (tick < c.stun) (c.vx *= 0.7), (c.vy *= 0.7);
  const oldX = c.x;
  const oldY = c.y;
  slide(world, c, table.radius, (c.vx + c.kx + px) * DT, (c.vy + c.ky + py) * DT);
  // What walls stopped is lost, so that nobody saves up speed against one.
  if (Math.hypot(c.x - oldX, c.y - oldY) < 0.02 && (c.kx || c.ky)) c.kx = c.ky = 0;
  c.kx = Math.abs(c.kx) < 0.05 ? 0 : c.kx * SLOW;
  c.ky = Math.abs(c.ky) < 0.05 ? 0 : c.ky * SLOW;
}

/** @param {World} world @param {Creature} c */
function live(world, c) {
  const { tick, rand } = world;
  const { table } = c;
  const awake = tick >= c.frozen && tick >= c.stun;
  if (c.twitch && awake) {
    // A brain that broke: the body jerks about until another is sent.
    if (tick % 8 === 0) (c.wantX = rand() - 0.5), (c.wantY = rand() - 0.5), (c.wantA = rand() * 6);
    c.attack = null;
  }
  const away = Math.hypot(DRAIN.x - c.x, DRAIN.y - c.y);
  walk(world, c);

  const at = tileAt(c.x, c.y);
  const ground = world.floor[at];
  if (c.air || c.z - ground > STEP_UP) {
    if (!c.air) (c.air = true), (c.peak = c.z), (c.vz = 0);
    c.vz -= GRAVITY * DT;
    c.z += c.vz * DT;
    if (c.z <= ground) {
      c.z = ground;
      c.air = false;
      c.vz = 0;
      const drop = c.peak - ground - HAZARD.fallFrom;
      if (drop > 0) {
        hurt(world, c, "legs", drop * HAZARD.fallEach, blame(world, c), "fall");
        if (!c.dead) hurt(world, c, "body", drop * HAZARD.fallEach, blame(world, c), "fall");
        c.stun = tick + 8;
      }
      if (c.peak - ground < 0.1) bang(world, "land", c.x, c.y, 10);
    }
  } else c.z = ground;
  if (c.dead) return;

  if (away < PULL.dead && c.z < 0.5) return die(world, c, blame(world, c, world.machines[world.movers.findIndex((mover) => mover.kind === "drain")]), "grinder");
  const tile = world.map.tiles[at];
  if (tile === "G" && away > DRAIN.radius + 2 && c.z < ground + 3) return die(world, c, blame(world, c), "trapdoor");
  if (!c.air) {
    const trap = world.trapAt[at];
    if (trap) spring(world, trap, c);
    if (!c.dead && (tick + c.id) % HAZARD.every === 0) {
      if (tile === "~") hurt(world, c, rand() < 0.35 ? "legs" : "body", HAZARD.acid, blame(world, c), "acid");
      if (tile === "^" && !c.dead) hurt(world, c, "legs", HAZARD.spikes, blame(world, c), "spikes");
      if (world.burning[at] && !c.dead) hurt(world, c, "body", HAZARD.fire, blame(world, c, world.machines[world.burning[at] - 1]), "fire");
    }
  }
  if (c.dead) return;

  if (awake) strike(world, c);
  c.energy = Math.max(0, c.energy - (ENERGY.rest + (table.move * Math.hypot(c.vx, c.vy)) / table.speed) * DT);
  if (c.energy === 0 && (tick + c.id) % HAZARD.every === 0) hurt(world, c, "body", (ENERGY.starve * HAZARD.every) / RATE, 0, "starved");
  if (c.dead) return;
  if (c.energy > 0 && tick - c.hurtAt > KNIT.after && healthOf(c) < 100) {
    heal(c, KNIT.heal * DT);
    c.energy = Math.max(0, c.energy - KNIT.energy * DT);
    c.fresh.parts = true;
  }
  if (c.eats) eat(world, c);
}

/** One tick's mouthful. @param {World} world @param {Creature} c */
function eat(world, c) {
  const item = world.items.get(c.eats);
  if (!item || world.tick < c.stun || Math.hypot(item.x - c.x, item.y - c.y) > REACH_USE + c.table.radius) return void (c.eats = 0);
  const rot = item.view.n;
  const bite = Math.min(rot, EAT.rate);
  c.energy = Math.min(100, c.energy + bite * EAT.energy);
  heal(c, bite * EAT.heal);
  c.fresh.parts = true;
  item.view.n = Math.round((rot - bite) * 10) / 10;
  if (item.view.n > 0) return;
  removeItem(world, item);
  c.eats = 0;
}

/** Health for the head and body, and for arms and legs that are still there. @param {Creature} c @param {number} much */
function heal(c, much) {
  const { table } = c;
  const lost = table.head - c.head + (table.body - c.trunk);
  const head = lost > 0 ? (much * (table.head - c.head)) / lost : 0;
  c.head = Math.min(table.head, c.head + head);
  c.trunk = Math.min(table.body, c.trunk + much - head);
  if (c.armL > 0) c.armL = Math.min(table.arm, c.armL + much * 0.3);
  if (c.armR > 0) c.armR = Math.min(table.arm, c.armR + much * 0.3);
  if (c.legs > 0) c.legs = Math.min(Math.ceil(c.legs / table.leg) * table.leg, c.legs + much * 0.3);
}

/** Creatures cannot stand in each other; the heavy move the light. @param {World} world */
function crowd(world) {
  const list = [...world.creatures.values()];
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const need = a.table.radius + b.table.radius;
      if (dx > need || dx < -need || dy > need || dy < -need || Math.abs(a.z - b.z) > 1.8) continue;
      const away = Math.hypot(dx, dy);
      if (away >= need) continue;
      const ux = away ? dx / away : 1;
      const uy = away ? dy / away : 0;
      const over = Math.min(0.3, need - away);
      const part = a.table.mass / (a.table.mass + b.table.mass);
      slide(world, a, a.table.radius, -ux * over * (1 - part), -uy * over * (1 - part));
      slide(world, b, b.table.radius, ux * over * part, uy * over * part);
      // Walking someone into a machine is a shove too.
      if (part > 0.6 && a.vx * ux + a.vy * uy > 2) b.shove = { by: a.id, tick: world.tick };
      if (part < 0.4 && b.vx * ux + b.vy * uy < -2) a.shove = { by: b.id, tick: world.tick };
    }
  }
}

/** Pick up, eat, or work a switch. @param {World} world @param {Creature} c @param {number | null} wanted an item's id, or the nearest */
function use(world, c, wanted) {
  if (world.tick < c.stun || world.tick < c.frozen || c.air) return;
  const reach = REACH_USE + c.table.radius;
  /** @type {Item | null} */
  let best = null;
  let least = reach;
  const near = wanted === null ? world.items.values() : [world.items.get(wanted)];
  for (const item of near) {
    if (!item) continue;
    const away = Math.hypot(item.x - c.x, item.y - c.y);
    if (away > least || Math.abs(item.z - c.z) > 1.5) continue;
    if (WEAPONS[item.view.kind] && !(c.table.hands && (c.armL > 0 || c.armR > 0))) continue;
    least = away;
    best = item;
  }
  if (!best) return;
  const { kind, n } = best.view;
  if (kind === "corpse" || kind === "part") {
    // Nobody eats in a fight: a blow struck or taken ends a meal, and the next must wait.
    if (!c.swing && world.tick - c.foughtAt >= EAT.after) c.eats = best.view.id;
  } else if (kind === "switch") {
    const link = world.map.links.find((link) => link.kind === "switch" && link.item === best?.view.id);
    if (link?.kind === "switch") throwSwitch(world, link.movers, c);
  } else if (kind === "marrow") {
    c.energy = Math.min(100, c.energy + MARROW.energy);
    heal(c, MARROW.heal);
    removeItem(world, best);
  } else if (kind === "splice") {
    if (c.table.arm && c.armR <= 0) c.armR = c.table.arm;
    else if (c.table.arm && c.armL <= 0) c.armL = c.table.arm;
    else if (c.legs < c.table.leg * c.table.legs) c.legs = Math.min(c.table.leg * c.table.legs, c.legs + c.table.leg * Math.ceil(c.table.legs / 2));
    else heal(c, MARROW.heal / 2);
    removeItem(world, best);
  } else if (kind === "ammo") {
    let took = false;
    for (const slot of /** @type {const} */ (["main", "off"])) {
      const held = c[slot];
      const most = held && WEAPONS[held.kind].ammo;
      if (!held || !most || held.ammo >= most) continue;
      c[slot] = { ...held, ammo: Math.min(most, held.ammo + Math.ceil(most / 2)) };
      took = true;
    }
    if (!took) return;
    removeItem(world, best);
  } else {
    const most = WEAPONS[kind].ammo ?? 0;
    const same = /** @type {const} */ (["main", "off"]).find((slot) => most && c[slot]?.kind === kind && /** @type {Held} */ (c[slot]).ammo < most);
    const held = same && c[same];
    removeItem(world, best);
    if (same && held) {
      const room = Math.min(n, most - held.ammo);
      c[same] = { kind, ammo: held.ammo + room };
    } else {
      const slot = c.armR > 0 && (!c.main || c.armL <= 0 || c.off) ? "main" : "off";
      const old = c[slot];
      if (old) letFall(world, old, c.x, c.y);
      c[slot] = { kind, ammo: n };
    }
  }
  c.fresh.parts = true;
}

/** Move the whole world on by one tick. @param {World} world */
export function step(world) {
  world.tick++;
  runMachines(world);
  for (const c of [...world.creatures.values()]) {
    if (c.dead) continue;
    free(world, c);
    live(world, c);
  }
  crowd(world);
  runShots(world);
  runItems(world);
  if (world.tick % 20 === 0) {
    stock(world);
    mend(world);
  }
  if (world.noise.length && world.noise[0].tick < world.tick - RATE) world.noise = world.noise.filter((heard) => heard.tick >= world.tick - RATE);
}

// ---- What everyone is told

/** @param {Creature} c @returns {Parts} */
const partsOf = (c) => ({ head: Math.max(0, Math.ceil(c.head)), body: Math.max(0, Math.ceil(c.trunk)), armL: Math.ceil(c.armL), armR: Math.ceil(c.armR), legs: Math.ceil(c.legs / c.table.leg) });

/** How far from death, 0 to 100. @param {Creature} c */
const healthOf = (c) => Math.max(0, Math.ceil(100 * Math.min(c.head / c.table.head, c.trunk / c.table.body)));

/** What a creature is seen to be doing. @param {World} world @param {Creature} c */
function stateOf(world, c) {
  if (world.tick < c.frozen) return STATE.surgery;
  if (c.twitch) return STATE.twitching;
  if (world.tick < c.stun) return STATE.stunned;
  if (c.air) return STATE.falling;
  if (c.eats) return STATE.eating;
  if (world.tick < c.shown) return c.show;
  return Math.hypot(c.vx, c.vy) > 0.5 ? STATE.moving : STATE.idle;
}

/** A creature in full, as everyone has been told of it. @param {Creature} c @param {number} [state] */
function told(c, state = STATE.falling) {
  const { parts, energy, held, thought, marks, path } = c.told;
  return { id: c.id, name: c.name, owner: c.owner, body: c.body, stray: c.stray, ...(c.human ? { human: true } : {}), x: round(c.x), y: round(c.y), z: round(c.z), a: round(c.a), hp: healthOf(c), parts, energy, held, kills: c.kills, born: c.born, thought, marks, path, state };
}

/**
 * Decide what is news about each creature. Health changes many times a second and plans even more
 * often, so each kind of news about one creature is held back until a moment after the last.
 * @param {World} world
 */
export function publish(world) {
  const { tick, events } = world;
  for (const c of world.creatures.values()) {
    const { told, fresh } = c;
    if (tick - told.partsAt >= 6 && (fresh.parts || Math.abs(c.energy - told.energy) >= 5)) {
      fresh.parts = false;
      told.partsAt = tick;
      told.parts = partsOf(c);
      told.energy = Math.round(c.energy);
      told.held = { main: c.main, off: c.off };
      events.push({ e: "parts", id: c.id, parts: told.parts, energy: told.energy, held: told.held });
    }
    if (fresh.thought && tick - told.thoughtAt >= 20) {
      fresh.thought = false;
      told.thoughtAt = tick;
      if (told.thought !== c.thought) events.push({ e: "thought", id: c.id, text: (told.thought = c.thought) });
    }
    if (fresh.marks && tick - told.marksAt >= 12) {
      fresh.marks = false;
      told.marksAt = tick;
      told.marks = c.marks;
      told.path = c.path;
      events.push({ e: "marks", id: c.id, marks: c.marks, path: c.path });
    }
  }
}

/** The one picture of the world, for brains and displays alike. @param {World} world */
export function view(world) {
  if (world.seen?.tick === world.tick) return world.seen.view;
  const picture = {
    tick: world.tick,
    map: world.map,
    movers: world.movers.map(({ kind, tiles, v }) => ({ kind, tiles, v: round(v) })),
    creatures: [...world.creatures.values()].map((c) => told(c, stateOf(world, c))),
    items: [...world.items.values()].map((item) => {
      if (item.moved) item.view = { ...item.view, x: round(item.x), y: round(item.y), z: round(item.z) };
      return item.view;
    }),
    noise: world.noise.slice(),
  };
  world.seen = { tick: world.tick, view: picture };
  return picture;
}

/** What changed since the last snapshot, as short as it goes. @param {World} world @returns {{ t: "s", k: number, c: number[][], m: number[][], i?: number[][] }} */
export function snapshot(world) {
  const { creatures, movers } = view(world);
  /** @type {number[][]} */
  const m = [];
  movers.forEach((/** @type {{ v: number }} */ { v }, /** @type {number} */ index) => {
    if (v === world.machines[index].told) return;
    world.machines[index].told = v;
    m.push([index, v]);
  });
  /** @type {number[][]} */
  const i = [];
  for (const item of world.items.values()) {
    if (!item.moved) continue;
    item.moved = false;
    i.push([item.view.id, item.view.x, item.view.y, item.view.z]);
  }
  const c = creatures.map((/** @type {any} */ c) => [c.id, c.x, c.y, c.z, c.a, c.state, c.hp]);
  return i.length ? { t: "s", k: world.tick, c, m, i } : { t: "s", k: world.tick, c, m };
}

/** What a brain is told about its own creature: the exact truth. @param {World} world @param {Creature} c */
export function self(world, c) {
  const wait = (/** @type {Slot} */ slot) => Math.max(0, c.ready[slot] - world.tick);
  return {
    ...told(c, stateOf(world, c)), parts: partsOf(c), energy: round(c.energy), held: { main: c.main, off: c.off },
    ready: { main: wait("main"), off: wait("off"), bite: wait("bite") },
  };
}

// ---- What a brain can do

/** @param {unknown} n @param {number} other */
const number = (n, other) => (typeof n === "number" && Number.isFinite(n) ? n : other);

/** Words that are safe to show: no control or direction characters, and no longer than `most`. @param {unknown} text @param {number} most */
export function words(text, most) {
  // deno-lint-ignore no-control-regex
  return String(typeof text === "string" || typeof text === "number" ? text : "").slice(0, most * 2).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/gu, " ").trim().slice(0, most);
}

/**
 * The calls a brain has, each with what it costs in steps. All of them take whatever a brain sends, so
 * nothing is believed until it is checked. `buy` and `log` belong to whoever runs the brains.
 * @param {World} world @param {Creature} c @returns {Record<string, { cost: number, fn: (args: any[]) => any }>}
 */
export function calls(world, c) {
  const rand = world.randOf(c.id);
  /** Marks are gathered afresh each turn. */
  let marksTick = -1;
  const place = (/** @type {unknown} */ n) => Math.round(clamp(number(n, 0), 0, SIZE * TILE) * 10) / 10;
  return {
    move: { cost: 5, fn: ([x, y]) => {
      const mx = number(x, 0);
      const my = number(y, 0);
      const long = Math.max(1, Math.hypot(mx, my));
      c.wantX = mx / long;
      c.wantY = my / long;
      if (!Number.isFinite(c.wantX) || !Number.isFinite(c.wantY)) c.wantX = c.wantY = 0;
      if (Math.hypot(c.wantX, c.wantY) > 0.2) c.eats = 0;
    } },
    face: { cost: 5, fn: ([a]) => void (c.wantA = typeof a === "number" && Math.abs(a) < 1e6 ? a : null) },
    attack: { cost: 5, fn: ([kind, aim, far]) => {
      const slot = kind === "main" || kind === "off" || kind === "bite" ? kind : null;
      c.attack = slot && { slot, aim: aim === "head" || aim === "arms" || aim === "legs" ? aim : "body", far: number(far, 14) };
    } },
    use: { cost: 10, fn: ([id]) => use(world, c, typeof id === "number" ? id : null) },
    drop: { cost: 10, fn: () => {
      for (const slot of /** @type {const} */ (["main", "off"])) {
        const held = c[slot];
        if (held) letFall(world, held, c.x, c.y);
        if (held) c.fresh.parts = true;
        c[slot] = null;
      }
    } },
    think: { cost: 20, fn: ([text]) => {
      const said = words(text, 80);
      if (said !== c.thought) (c.thought = said), (c.fresh.thought = true);
    } },
    mark: { cost: 10, fn: ([kind, x, y]) => {
      if (kind !== "target" && kind !== "fear" && kind !== "goal") return;
      if (marksTick !== world.tick) (marksTick = world.tick), (c.marks = []);
      if (c.marks.length < 8) (c.marks = [...c.marks, { kind, x: place(x), y: place(y) }]), (c.fresh.marks = true);
    } },
    path: { cost: 20, fn: ([points]) => {
      if (!Array.isArray(points)) return;
      c.path = points.slice(0, 16).map((p) => ({ x: place(p?.x), y: place(p?.y) }));
      c.fresh.marks = true;
    } },
    route: { cost: 500, fn: ([x, y]) => world.route(c.x, c.y, clamp(number(x, c.x), 0, 95.9), clamp(number(y, c.y), 0, 95.9)) },
    sees: { cost: 20, fn: ([x, y]) => {
      const toX = clamp(number(x, c.x), 0.1, SIZE * TILE - 0.1);
      const toY = clamp(number(y, c.y), 0.1, SIZE * TILE - 0.1);
      return clear(world, c.x, c.y, c.z + c.table.height * 0.65, toX, toY, world.floor[tileAt(toX, toY)] + 1);
    } },
    rand: { cost: 2, fn: () => rand() },
  };
}

/** The names of all those calls. */
export const CALLS = ["move", "face", "attack", "use", "drop", "think", "mark", "path", "route", "sees", "rand"];
