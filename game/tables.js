// Every number that decides a fight, in one place. game/world.md is written from these tables.
// Lengths in metres, times in ticks (20 to a second) unless they say otherwise, speeds in metres a second.

export const RATE = 20; // ticks a second
export const DT = 1 / RATE;
export const SURGERY = 2 * RATE; // how long a swap freezes a creature
export const REACH_USE = 1.8; // how near an item must be to use it, beyond the creature's own radius

/**
 * @typedef {{
 *   how: string, dmg: number, cool: number, wind: number, knock: number, energy: number,
 *   reach?: number, arc?: number, sweep?: boolean, dash?: number, limbs?: number,
 *   speed?: number, range?: number, spread?: number, pellets?: number, pierce?: boolean, lob?: boolean, splash?: number, ammo?: number, loud?: number,
 * }} Attack
 * `cool` is from one attack to the next, `wind` from its start to its blow, `knock` the push it gives.
 * Close attacks have a `reach` (from skin to skin) and an `arc` (half its width, in radians); `sweep`
 * hits everyone in it. Ranged ones have a `range` and a `spread` (radians); with no `speed` they
 * arrive at once. `limbs` multiplies the damage to arms and legs.
 * @typedef {{
 *   radius: number, height: number, mass: number, speed: number, accel: number, turn: number, food: number, move: number,
 *   head: number, body: number, arm: number, leg: number, legs: number, grip: number, armour?: number,
 *   shaky: number, hands: boolean, main: Attack, off: Attack, bite: Attack,
 * }} Body
 * `leg` is one leg's health. `move` is the energy a second of running costs. `grip` is how much of
 * the Drain's pull and of a knock it feels. `armour` is the part of a blow from the front that gets
 * through. `shaky` multiplies the spread of a weapon it holds.
 */

/** @type {Record<string, Body>} */
export const BODIES = {
  hound: {
    radius: 0.55, height: 1.1, mass: 60, speed: 11.5, accel: 60, turn: 10, food: 45, move: 0.6,
    head: 90, body: 190, arm: 0, leg: 45, legs: 4, grip: 1, shaky: 1, hands: false,
    main: { how: "pounce", dmg: 27, cool: 34, wind: 5, knock: 7, energy: 1.6, reach: 0.9, arc: 0.9, dash: 17 },
    off: { how: "claws", dmg: 9, cool: 9, wind: 2, knock: 1.5, energy: 0.3, reach: 0.9, arc: 0.8 },
    bite: { how: "bite", dmg: 18, cool: 10, wind: 2, knock: 1.5, energy: 0.35, reach: 0.8, arc: 0.6, limbs: 1.4 },
  },
  brute: {
    radius: 0.9, height: 2.9, mass: 260, speed: 6.4, accel: 24, turn: 4.5, food: 110, move: 1,
    head: 115, body: 265, arm: 110, leg: 105, legs: 2, grip: 0.45, shaky: 1.7, hands: true,
    main: { how: "fist", dmg: 25, cool: 30, wind: 7, knock: 14, energy: 1.2, reach: 1.5, arc: 0.8 },
    off: { how: "fist", dmg: 25, cool: 30, wind: 7, knock: 14, energy: 1.2, reach: 1.5, arc: 0.8 },
    bite: { how: "bite", dmg: 18, cool: 18, wind: 3, knock: 2, energy: 0.6, reach: 0.7, arc: 0.5 },
  },
  stalker: {
    radius: 0.55, height: 2.6, mass: 90, speed: 8.6, accel: 40, turn: 7, food: 60, move: 0.55,
    head: 70, body: 160, arm: 70, leg: 60, legs: 2, grip: 0.9, shaky: 1.4, hands: true,
    main: { how: "blade", dmg: 14, cool: 18, wind: 4, knock: 5, energy: 0.6, reach: 2.6, arc: 0.7, sweep: true, limbs: 1.6 },
    off: { how: "blade", dmg: 14, cool: 18, wind: 4, knock: 5, energy: 0.6, reach: 2.6, arc: 0.7, sweep: true, limbs: 1.6 },
    bite: { how: "bite", dmg: 9, cool: 12, wind: 2, knock: 1, energy: 0.3, reach: 0.6, arc: 0.6 },
  },
  crawler: {
    radius: 0.75, height: 0.8, mass: 150, speed: 7.2, accel: 34, turn: 5, food: 70, move: 0.4,
    head: 110, body: 225, arm: 0, leg: 35, legs: 6, grip: 0.4, armour: 0.5, shaky: 1, hands: false,
    main: { how: "pincer", dmg: 20, cool: 14, wind: 3, knock: 2, energy: 0.5, reach: 0.9, arc: 0.8, limbs: 1.8 },
    off: { how: "spit", dmg: 15, cool: 22, wind: 3, knock: 3, energy: 1.2, speed: 22, range: 16, spread: 0.05, loud: 8 },
    bite: { how: "bite", dmg: 13, cool: 12, wind: 2, knock: 1, energy: 0.35, reach: 0.7, arc: 0.6 },
  },
  wretch: {
    radius: 0.45, height: 1.8, mass: 75, speed: 8.2, accel: 45, turn: 9, food: 50, move: 0.45,
    head: 75, body: 165, arm: 60, leg: 60, legs: 2, grip: 1, shaky: 0.6, hands: true,
    main: { how: "claws", dmg: 9, cool: 9, wind: 2, knock: 3, energy: 0.3, reach: 1, arc: 0.8 },
    off: { how: "claws", dmg: 9, cool: 9, wind: 2, knock: 3, energy: 0.3, reach: 1, arc: 0.8 },
    bite: { how: "bite", dmg: 8, cool: 10, wind: 2, knock: 1, energy: 0.25, reach: 0.6, arc: 0.6 },
  },
};

/** What a wretch does with a weapon that others do not: harder, and sooner again. */
export const WRETCH = { dmg: 1.2, cool: 0.85 };

/** @type {Record<string, Attack>} */
export const WEAPONS = {
  cleaver: { how: "cleaver", dmg: 17, cool: 17, wind: 4, knock: 8, energy: 0.7, reach: 1.6, arc: 1.1, sweep: true, limbs: 1.8 },
  nailgun: { how: "nailgun", dmg: 7, cool: 4, wind: 0, knock: 0.8, energy: 0.05, speed: 46, range: 40, spread: 0.05, ammo: 60, loud: 18 },
  scatter: { how: "scatter", dmg: 7, cool: 20, wind: 1, knock: 1.5, energy: 0.2, range: 13, spread: 0.16, pellets: 8, ammo: 14, loud: 26 },
  lance: { how: "lance", dmg: 43, cool: 38, wind: 9, knock: 6, energy: 0.4, range: 60, spread: 0.012, pierce: true, ammo: 10, loud: 30 },
  mortar: { how: "mortar", dmg: 43, cool: 40, wind: 3, knock: 15, energy: 0.4, range: 32, spread: 0.05, lob: true, splash: 4.2, ammo: 8, loud: 36 },
};

/** The chance that a blow lands where it was aimed; the rest land anywhere. Far shots stray more. */
export const AIM = { body: 0.7, head: 0.38, arms: 0.55, legs: 0.6 };
/** Where a blow that is not steered lands. @type {Record<string, [string, number][]>} */
export const ANYWHERE = {
  arms: [["head", 0.12], ["body", 0.52], ["armL", 0.09], ["armR", 0.09], ["legs", 0.18]],
  none: [["head", 0.15], ["body", 0.6], ["legs", 0.25]],
};

export const ENERGY = { rest: 0.12, steps: 2000, buyMost: 4000, starve: 3, pull: 12 }; // a second at rest; steps for 1; most steps bought a turn; health lost a second at 0; what a switch costs to pull
export const KNIT = { after: 5 * RATE, heal: 7, energy: 0.8 }; // left alone for `after`, a body mends itself: health and energy a second
export const EAT = { rate: 1.6, energy: 1, heal: 2, after: RATE }; // no meal starts until `after` a blow struck or taken; food a tick, and what each unit of it gives
export const FOOD = { head: 8, armL: 12, armR: 12, legs: 12 }; // in a loose part
export const MARROW = { energy: 60, heal: 60 };
export const ROT = { corpse: 45 * RATE, part: 25 * RATE, weapon: 60 * RATE }; // how long things lie about

export const HAZARD = {
  every: 10, // acid, fire, spikes and hunger bite every this many ticks
  acid: 14, fire: 40, spikes: 16, // each bite
  crusher: 500, saw: 50, door: 60,
  sawEvery: 8, sawKnock: 10,
  fallFrom: 4, fallEach: 14, // falls beyond this many metres hurt this much a metre
  trapOpen: 10 * 60 * RATE, // a trap that was found is mended, and another armed, after this long
};
export const TRAPS = { trapdoor: 3, spikes: 8, bridge: 3 }; // how many of each are hidden at a time
export const WORTHY = { others: 60, killer: 120 }; // the blood a fighter must have drawn for its death to count as a kill
export const PULL = { near: 14, rim: 5, surge: 9, inside: 16, lasts: 5 * RATE, dead: 2.9 }; // the Drain
export const SHOVE = { knock: 3, lasts: 3 * RATE }; // a push this hard makes what the machine does next, for this long, yours
export const SWITCH = 30 * RATE; // how long a switch rests after use
