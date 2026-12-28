// The gentle view's shapes: plush animals on the very same bones as the monsters, so that everything
// that moves a monster moves its toy too, and soft things to hold. No three.js here; the worker uses it.
// On a toy, `alt` is the second cloth (bellies, muzzles) and `flesh` the third (noses, ears, paws).
import { Clay } from "./sdf.js";
import { L } from "./mesh.js";

const SIDES = [[-1, "L"], [1, "R"]];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Fresh clay on a monster's bones. Its seams stay where they were, now with stuffing in them. */
function onBones({ clay }) {
  const c = new Clay();
  c.bones = clay.bones, c.bits = clay.bits.filter((b) => b.t === "tear").map((b) => ({ ...b, r: b.r * 1.15 })), (c.lump = [0.004, 3]), (c.soft = 0.03);
  return c;
}
/** A stuffed leg and a round foot. */
function plushLeg(c, l, r, foot) {
  const o = { part: l.part, k: 0.06 }, d = mix(l.ankle, l.toe, 0.55);
  c.cap(l.name + "1", l.hip, l.knee, r * 1.25, r, o).cap(l.name + "2", l.knee, l.ankle, r, r * 0.9, o);
  c.egg(l.name + "3", [d[0], l.toe[1] + foot[1] * 0.75, d[2]], foot, { ...o, alt: 1, k: 0.03 });
}
const eye = (c, at, r) => c.ball("head", at, r, { part: 1, kind: 3 });

/** The hound is a bunny: all rump, ears and good will. */
function bunny(made) {
  const c = onBones(made), H = { part: 1, k: 0.05 };
  c.egg("root", [-0.38, 0.68, 0], [0.37, 0.36, 0.34], { k: 0.12 }).egg("spine", [-0.1, 0.72, 0], [0.3, 0.29, 0.28], { k: 0.12 }).egg("chest", [0.2, 0.74, 0], [0.29, 0.29, 0.26], { k: 0.12 });
  c.egg("chest", [0.36, 0.72, 0], [0.17, 0.2, 0.18], { k: 0.03, alt: 1 }).cap("neck", [0.34, 0.84, 0], [0.66, 1.02, 0], 0.2, 0.19, { k: 0.08 });
  c.egg("tail1", [-0.76, 0.84, 0], [0.15, 0.15, 0.15], { k: 0.02, alt: 1 });
  c.egg("head", [0.8, 1.16, 0], [0.27, 0.26, 0.27], H).egg("head", [1.075, 1.135, 0], [0.032, 0.03, 0.044], { part: 1, k: 0.008, flesh: 1 });
  for (const [s] of SIDES) {
    c.egg("head", [0.98, 1.06, s * 0.07], [0.1, 0.085, 0.095], { part: 1, k: 0.025, alt: 1 }).egg("head", [0.86, 1.08, s * 0.2], [0.09, 0.08, 0.075], { ...H, alt: 0 });
    c.egg("head", [0.66, 1.62, s * 0.14], [0.065, 0.33, 0.105], { part: 1, k: 0.05, turn: 0.16 }).egg("head", [0.7, 1.62, s * 0.142], [0.045, 0.26, 0.066], { part: 1, k: 0.012, turn: 0.16, flesh: 1 });
    c.rod("head", [[1.03, 1.02, s * 0.021], [1.035, 0.93, s * 0.021]], 0.023, { part: 1, kind: 1, sides: 8 });
    eye(c, [1.0, 1.225, s * 0.135], 0.042);
  }
  made.legs.forEach((l, k) => plushLeg(c, l, k < 2 ? 0.085 : 0.12, k < 2 ? [0.12, 0.075, 0.085] : [0.2, 0.08, 0.1]));
  return c;
}

const TOYS = { hound: bunny };
/** The toy that stands in for a monster, or null while it has none. */
export const toy = (name, made) => TOYS[name]?.(made) ?? null;
export const TOY_CELL = { hound: 0.02 };

/** A cushion: two bulging faces that meet in a seam. Pointing along +x from x0. */
function cushion(m, x0, len, wide, fat, layer) {
  for (const s of [1, -1]) m.sheet(16, 10, (u, v) => {
    const a = (s > 0 ? u : 1 - u) * 2 - 1, b = v * 2 - 1, puff = Math.pow(Math.max(0, (1 - a ** 4) * (1 - b ** 4)), 0.55), pinch = 1 - 0.11 * (1 - Math.abs(a) ** 3) * b * b, nip = 1 - 0.07 * (1 - Math.abs(b) ** 3) * a * a;
    return [x0 + len / 2 + (a * len * nip) / 2, 0.02 + (b * wide * pinch) / 2, s * fat * puff];
  }, layer, { su: len, sv: wide });
}
/** Things to hold and to find, by the names of what they stand in for. */
export function softKit(make) {
  make("cleaver", (m) => { cushion(m, 0.02, 0.86, 0.56, 0.15, L.hide); });
}
