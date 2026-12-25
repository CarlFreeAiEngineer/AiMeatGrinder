// Seeded randomness, so that the same seed always gives the same map and the same fight.

/**
 * A small generator that can be seeded with any whole number and gives numbers from 0 to 1.
 * @param {number} seed
 * @returns {() => number}
 */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @template T @param {() => number} rand @param {readonly T[]} list @returns {T} */
export const pick = (rand, list) => list[Math.floor(rand() * list.length)];

/** A shuffled copy. @template T @param {() => number} rand @param {readonly T[]} list @returns {T[]} */
export function shuffled(rand, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
