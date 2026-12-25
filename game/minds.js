// Gives each creature's brain its turns. The brains themselves run in the sealed box of brain/vm.js.

import { Brain, compile, share } from "./brain/vm.js";
import { ENERGY } from "./tables.js";
import { CALLS, calls, self, view, words } from "./world.js";

export const STEPS = 4000; // the allowance for one turn
export const BRAIN_BYTES = 384 * 1024; // what one brain may hold; fifty that fill it really take 35 MB, and a host may give the whole game 64
const LOG_LINES = 20; // the most lines kept for an owner between two messages

/**
 * @typedef {import("./world.js").World} World
 * @typedef {import("./world.js").Creature} Creature
 * @typedef {{
 *   creature: Creature, brain: any, orders: { tick: number, text: string }[],
 *   error: { why: string, line: number } | null, log: string[], used: number, bought: number, late: number, paused: boolean, spare: number,
 * }} Mind `used` is the steps the last turn took, and `late` how many turns were missed by running long
 */

/** Turn a brain's code into a program; a call that does not exist is refused here, with its line. @param {string} code */
export const program = (code) => compile(code, { calls: [...CALLS, "buy", "log"] });

/** Put a brain in a creature. @param {World} world @param {Creature} creature @param {import("./brain/vm.js").Program} code @param {unknown} memory @returns {Mind} */
export function mind(world, creature, code, memory) {
  /** @type {Mind} */
  const mine = { creature, brain: null, orders: [], error: null, log: [], used: 0, bought: 0, late: 0, paused: false, spare: 0 };
  const able = {
    ...calls(world, creature),
    buy: {
      cost: 10,
      fn: (/** @type {any[]} */ [steps]) => {
        if (typeof steps !== "number" || !(steps > 0)) return 0;
        const got = Math.floor(Math.min(steps, ENERGY.buyMost - mine.bought, creature.energy * ENERGY.steps));
        creature.energy -= got / ENERGY.steps;
        mine.bought += got;
        mine.spare += got;
        return got;
      },
    },
    log: {
      cost: 20,
      fn: (/** @type {any[]} */ [text]) => {
        if (mine.log.length < LOG_LINES) mine.log.push(words(text, 200));
      },
    },
  };
  mine.brain = new Brain(code, { calls: able, memory: memory ?? {}, seed: Math.floor(world.brains() * 4294967296), limit: BRAIN_BYTES });
  return mine;
}

/** The map changes only when a trap does, so it is made ready for the brains once and used again. @type {{ of: unknown, shared: any }} */
let map = { of: null, shared: null };

/**
 * Give every brain its turn on the same picture of the world. Who goes first changes every time.
 * @param {World} world @param {Mind[]} minds
 */
export function think(world, minds) {
  if (!minds.length) return;
  if (map.of !== world.map) map = { of: world.map, shared: share(world.map) };
  const picture = share({ ...view(world), map: map.shared });
  const first = (world.tick * 7) % minds.length;
  for (let k = 0; k < minds.length; k++) {
    const mine = minds[(first + k) % minds.length];
    const { creature } = mine;
    if (creature.dead || mine.error || world.tick < creature.frozen) continue;
    mine.bought = mine.spare = 0;
    const args = mine.paused ? [] : [{ ...self(world, creature), steps: STEPS, orders: mine.orders }, picture];
    let result = mine.brain.turn(args, STEPS);
    let used = result.used;
    while (!result.done && !result.error && mine.spare > 0) {
      const more = mine.spare;
      mine.spare = 0;
      result = mine.brain.turn([], more);
      used += result.used;
    }
    mine.paused = !result.done && !result.error;
    mine.used = used;
    if (mine.paused) mine.late++;
    if (result.error) {
      mine.error = { why: String(result.error.message ?? result.error), line: Number(result.error.line) || 0 };
      creature.twitch = true;
      // A fault of the machine and not of the brain: say so where the host can see it.
      if (mine.brain.bug) console.error("The brain machine failed:", mine.brain.bug);
    }
  }
}
