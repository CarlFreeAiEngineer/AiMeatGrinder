// Randomness that can be repeated. `seeded` is quick and simple, and anyone who sees enough of what it
// gives can work out the rest, so it draws only the map, which everyone is shown anyway. Whatever must
// stay unknown (traps, rhythms, dice) comes from `secretStream`.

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

/** The eight words of a secret for tests and practice, where the same seed must give the same fight. @param {number} seed */
export function practiceSecret(seed) {
  const rand = seeded(seed ^ 0x7e57);
  return Uint32Array.from({ length: 8 }, () => rand() * 4294967296);
}

/**
 * Numbers from 0 to 1 that nobody can foresee without the secret, however many they have seen: the
 * ChaCha20 cipher's stream of key bits. Each `stream` number gives a stream of its own, so what is seen
 * of one says nothing of another.
 * @param {Uint32Array} secret eight words
 * @param {number} stream
 * @returns {() => number}
 */
export function secretStream(secret, stream) {
  if (secret.length !== 8) throw new Error("A secret is eight words of 32 bits.");
  const start = Uint32Array.of(0x61707865, 0x3320646e, 0x79622d32, 0x6b206574, ...secret, 0, 0, stream, 0x47524e44);
  const x = new Uint32Array(16);
  let at = 16;
  /** @param {number} a @param {number} b @param {number} c @param {number} d */
  const quarter = (a, b, c, d) => {
    let t;
    x[a] += x[b], t = x[d] ^ x[a], x[d] = (t << 16) | (t >>> 16);
    x[c] += x[d], t = x[b] ^ x[c], x[b] = (t << 12) | (t >>> 20);
    x[a] += x[b], t = x[d] ^ x[a], x[d] = (t << 8) | (t >>> 24);
    x[c] += x[d], t = x[b] ^ x[c], x[b] = (t << 7) | (t >>> 25);
  };
  return () => {
    if (at === 16) {
      x.set(start);
      for (let round = 0; round < 10; round++) {
        quarter(0, 4, 8, 12), quarter(1, 5, 9, 13), quarter(2, 6, 10, 14), quarter(3, 7, 11, 15);
        quarter(0, 5, 10, 15), quarter(1, 6, 11, 12), quarter(2, 7, 8, 13), quarter(3, 4, 9, 14);
      }
      for (let i = 0; i < 16; i++) x[i] += start[i];
      if (++start[12] === 0) start[13]++;
      at = 0;
    }
    return x[at++] / 4294967296;
  };
}
