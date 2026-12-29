// The gentle view's shapes: plush animals on the very same bones as the monsters, so that everything
// that moves a monster moves its toy too, and soft things to hold. No three.js here; the worker uses it.
// On a toy, `alt` is the second cloth (bellies, muzzles) and `flesh` the third (noses, ears, paws).
import { Clay } from "./sdf.js";
import { hash, L } from "./mesh.js";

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

/** A soft tube with a third or second cloth at will. */
const tubes = (c, bone, pts, r, o) => { for (let k = 0; k + 1 < pts.length; k++) c.cap(bone, pts[k], pts[k + 1], r[k], r[k + 1], o); };
/** A mouth sewn on in a curve: `w` to each side, its corners `up` higher than its middle. */
const smile = (c, [x, y], w, up, back, r, kind = 3) => c.rod("head", Array.from({ length: 9 }, (_, k) => { const a = k / 4 - 1; return [x - back * a * a, y + up * a * a, w * a]; }), r, { part: 1, kind, sides: 6 });

/** The brute is a clown: a barrel of a belly, a ruff, a red nose and shoes that need parking. */
function clown(made) {
  const c = onBones(made), W = { part: 1, k: 0.05, alt: 1 }, C = { part: 1, k: 0.03, flesh: 1 };
  c.soft = 0.05;
  c.egg("root", [0, 1.14, 0], [0.44, 0.32, 0.48], { k: 0.15 }).egg("spine", [0.06, 1.5, 0], [0.58, 0.54, 0.6], { k: 0.15 }).egg("chest", [0.02, 1.98, 0], [0.42, 0.4, 0.58], { k: 0.15 });
  for (const y of [1.78, 1.5, 1.22]) c.egg("spine", [0.05 + 0.6 * Math.sqrt(1 - ((y - 1.5) / 0.62) ** 2), y, 0], [0.09, 0.1, 0.1], { k: 0.01, flesh: 1 });
  // The ruff
  for (let q = 0; q < 14; q++) { const a = q * 0.4488, r = q % 2 ? 0.44 : 0.4; c.egg("neck", [0.3 + Math.cos(a) * r, 2.3 - Math.cos(a) * 0.1 + (q % 2) * 0.05, Math.sin(a) * r], [0.15, 0.075, 0.15], { k: 0.02, alt: 1 }); }
  c.cap("neck", [0.2, 2.2, 0], [0.5, 2.4, 0], 0.26, 0.2, { k: 0.06, alt: 1 });
  // A white face, a red nose, hair at the sides only, and a hat far too small
  c.egg("head", [0.6, 2.66, 0], [0.33, 0.35, 0.33], W).egg("head", [0.95, 2.62, 0], [0.105, 0.105, 0.105], { ...C, k: 0.008 });
  for (const [s] of SIDES) {
    c.egg("head", [0.84, 2.53, s * 0.17], [0.11, 0.09, 0.1], W);
    for (const [x, y, z, r] of [[0.56, 2.68, 0.36, 0.17], [0.46, 2.84, 0.32, 0.15], [0.42, 2.56, 0.36, 0.15], [0.6, 2.86, 0.26, 0.1], [0.34, 2.7, 0.3, 0.15]]) c.egg("head", [x, y, s * z], [r, r, r], C);
    eye(c, [0.87, 2.76, s * 0.12], 0.055);
    c.rod("head", [[0.83, 2.9, s * 0.05], [0.845, 2.94, s * 0.12], [0.78, 2.91, s * 0.2]], 0.017, { part: 1, kind: 3 });
  }
  smile(c, [0.965, 2.42], 0.2, 0.13, 0.13, 0.034, 6);
  c.cap("head", [0.52, 2.98, 0.07], [0.44, 3.3, 0.13], 0.15, 0.03, { part: 1, k: 0.012 }).egg("head", [0.43, 3.33, 0.135], [0.07, 0.07, 0.07], { ...C, k: 0.01 });
  for (const a of made.arms) {
    const o = { part: a.part, k: 0.06 }, s = Math.sign(a.shoulder[2]), n = a.name, H = a.hand;
    c.egg("arm" + n + "1", [a.shoulder[0], a.shoulder[1] - 0.02, a.shoulder[2]], [0.25, 0.25, 0.24], o).cap("arm" + n + "1", a.shoulder, a.elbow, 0.21, 0.19, o).cap("arm" + n + "2", a.elbow, mix(a.elbow, H, 0.86), 0.19, 0.2, o);
    for (let q = 0; q < 8; q++) { const b = q * 0.785; c.egg("arm" + n + "2", [H[0] - 0.03 + Math.cos(b) * 0.17, H[1] + 0.07, H[2] + Math.sin(b) * 0.17], [0.09, 0.055, 0.09], { part: a.part, k: 0.02, alt: 1 }); }
    c.egg("hand" + n, [0.27, 0.85, s * 0.95], [0.17, 0.17, 0.15], { part: a.part, k: 0.03, alt: 1 });
    for (let q = 0; q < 3; q++) c.cap("hand" + n, [0.36, 0.82, s * 0.95 + (q - 1) * 0.11], [0.43, 0.68, s * 0.95 + (q - 1) * 0.12], 0.07, 0.06, { part: a.part, k: 0.012, alt: 1 });
    c.cap("hand" + n, [0.28, 0.86, s * 0.82], [0.4, 0.77, s * 0.76], 0.065, 0.055, { part: a.part, k: 0.02, alt: 1 });
  }
  for (const l of made.legs) {
    const o = { part: l.part, k: 0.06 }, z = l.ankle[2];
    c.cap(l.name + "1", l.hip, l.knee, 0.29, 0.25, o).cap(l.name + "2", l.knee, mix(l.knee, l.ankle, 0.85), 0.25, 0.24, o).egg(l.name + "2", [l.ankle[0] + 0.03, 0.28, z], [0.25, 0.06, 0.25], { part: l.part, k: 0.015, alt: 1 });
    c.egg(l.name + "3", [0.06, 0.14, z], [0.2, 0.13, 0.16], { part: l.part, k: 0.05, flesh: 1 }).egg(l.name + "3", [0.4, 0.13, z * 1.06], [0.24, 0.15, 0.2], { part: l.part, k: 0.07, flesh: 1 });
  }
  // Circus stripes on the barrel, stars of colour round the eyes
  c.paint = (x, y, z, part, f, a) => {
    if (part === 0 && f < 0.5 && a < 0.5) return [0, Math.sin(Math.atan2(z, x - 0.02) * 9 + 1.57) > 0 ? 1 : 0];
    if (part === 1 && a > 0.5 && x > 0.72) { const dz = Math.abs(Math.abs(z) - 0.12), dy = Math.abs(y - 2.76); if (dz / 0.085 + dy / 0.17 < 1) return [0, 0]; }
    return null;
  };
  return c;
}

/** The stalker is a giraffe who has heard about ballet. Its long blades are long balloons. */
function giraffe(made) {
  const c = onBones(made), H = { part: 1, k: 0.04 };
  c.egg("root", [-0.05, 1.26, 0], [0.23, 0.22, 0.24], { k: 0.1 }).egg("spine", [-0.03, 1.5, 0], [0.22, 0.24, 0.23], { k: 0.1 }).egg("chest", [0.0, 1.82, 0], [0.22, 0.28, 0.25], { k: 0.1 });
  c.egg("spine", [0.12, 1.55, 0], [0.13, 0.3, 0.16], { k: 0.03, alt: 1 });
  c.cap("neck", [0.03, 1.98, 0], [0.26, 2.3, 0], 0.17, 0.125, { k: 0.08 }).cap("neck2", [0.24, 2.26, 0], [0.38, 2.4, 0], 0.125, 0.12, { k: 0.05 }).cap("head", [0.36, 2.36, 0], [0.5, 2.92, 0], 0.12, 0.1, H);
  c.egg("head", [0.56, 3.02, 0], [0.17, 0.14, 0.135], H).cap("head", [0.62, 2.97, 0], [0.8, 2.9, 0], 0.1, 0.098, { part: 1, k: 0.03, alt: 1 });
  for (let q = 0; q < 8; q++) c.egg("head", [0.24 + q * 0.026, 2.42 + q * 0.085, 0], [0.055, 0.06, 0.032], { part: 1, k: 0.015, flesh: 1 });
  for (const [s] of SIDES) {
    c.egg("head", [0.47, 3.06, s * 0.2], [0.04, 0.05, 0.12], H).cap("head", [0.5, 3.12, s * 0.055], [0.47, 3.27, s * 0.07], 0.026, 0.022, { part: 1, k: 0.02 }).egg("head", [0.465, 3.29, s * 0.071], [0.045, 0.045, 0.045], { part: 1, k: 0.01, flesh: 1 });
    eye(c, [0.645, 3.07, s * 0.105], 0.042), eye(c, [0.885, 2.94, s * 0.04], 0.013);
    for (let q = 0; q < 3; q++) c.rod("head", [[0.67, 3.095, s * (0.115 + q * 0.008)], [0.69 - q * 0.03, 3.13, s * (0.16 + q * 0.006)]], 0.006, { part: 1, kind: 3, sides: 4 });
  }
  smile(c, [0.895, 2.855], 0.075, 0.035, 0.045, 0.01);
  tubes(c, "root", [[-0.24, 1.32, 0], [-0.38, 1.16, 0], [-0.4, 0.95, 0]], [0.03, 0.024, 0.02], { k: 0.02 }), c.egg("root", [-0.4, 0.88, 0], [0.05, 0.09, 0.05], { k: 0.02, flesh: 1 });
  for (const a of made.arms) {
    const o = { part: a.part, k: 0.04 }, n = a.name, H2 = a.hand;
    c.cap("arm" + n + "1", a.shoulder, a.elbow, 0.1, 0.078, o).cap("arm" + n + "2", a.elbow, H2, 0.078, 0.07, o).egg("hand" + n, H2, [0.1, 0.085, 0.085], { part: a.part, k: 0.02, flesh: 1 });
    // One long balloon, twisted twice
    const at = (t) => [H2[0] + 0.05 + 1.3 * t, H2[1] + 0.02 + 0.16 * t - 0.8 * t * t, H2[2] - Math.sign(H2[2]) * 0.01];
    for (const [t0, t1] of [[0, 0.34], [0.32, 0.67], [0.65, 1]]) c.rod("hand" + n, Array.from({ length: 11 }, (_, k) => at(t0 + ((t1 - t0) * k) / 10)), 0.085, { part: a.part, kind: 7, sides: 12, round: 1 });
    c.ball("hand" + n, at(1.015), 0.022, { part: a.part, kind: 7 });
  }
  for (const l of made.legs) {
    const o = { part: l.part, k: 0.05 };
    c.cap(l.name + "1", l.hip, l.knee, 0.14, 0.09, o).cap(l.name + "2", l.knee, l.ankle, 0.09, 0.072, o).cap(l.name + "3", l.ankle, [l.toe[0] - 0.02, 0.13, l.toe[2]], 0.072, 0.07, o).egg(l.name + "3", [l.toe[0] + 0.02, 0.07, l.toe[2]], [0.13, 0.075, 0.09], { part: l.part, k: 0.02, flesh: 1 });
  }
  // The patches: every point belongs to its nearest seed, and stays plain where two seeds are equally near
  c.paint = (x, y, z, part, f, a) => {
    if (f > 0.4 || a > 0.4 || (part === 1 && y > 2.88)) return null;
    const q = 5.2, X = x * q, Y = y * q * 0.85, Z = z * q; let n1 = 9, n2 = 9;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const u = Math.floor(X) + i, v = Math.floor(Y) + j, w = Math.floor(Z) + k, d = Math.hypot(u + hash(u, v, w) - X, v + hash(v, w, u + 9) - Y, w + hash(w, u, v + 5) - Z); if (d < n1) n2 = n1, n1 = d; else if (d < n2) n2 = d; }
    return [n2 - n1 > 0.2 ? 1 : 0, 0];
  };
  return c;
}

/**
 * The crawler is three ducklings in a row: its six feet make three pairs. Only the feet are drawn, not the
 * legs, and `TUCK` brings each pair in under its own duckling. The first one's wings do what the pincers did.
 */
function ducklings(made) {
  const c = onBones(made);
  const duck = (body, head, x, s, part) => {
    const at = (X, y, z) => [x + X * s, y * s, z * s], size = (...r) => r.map((v) => v * s), H = { part, k: 0.03 };
    c.egg(body, at(0, 0.42, 0), size(0.27, 0.21, 0.23), { k: 0.06 }).egg(body, at(0.1, 0.4, 0), size(0.18, 0.18, 0.19), { k: 0.02, alt: 1 }).cap(body, at(-0.18, 0.47, 0), at(-0.33, 0.62, 0), 0.1 * s, 0.035 * s, { k: 0.06 });
    c.cap(body, at(0.1, 0.52, 0), at(0.15, 0.68, 0), 0.13 * s, 0.12 * s, { k: 0.06 });
    c.egg(head, at(0.17, 0.83, 0), size(0.2, 0.195, 0.2), H);
    c.egg(head, at(0.4, 0.815, 0), size(0.12, 0.03, 0.095), { part, k: 0.008, flesh: 1, turn: 0.12 }).egg(head, at(0.375, 0.77, 0), size(0.085, 0.024, 0.07), { part, k: 0.008, flesh: 1, turn: -0.1 });
    for (const [q, a] of [[-0.05, 0.5], [0, 0.1], [0.05, -0.3]]) c.cap(head, at(0.13, 1.0, q * 0.4), at(0.13 - a * 0.16, 1.11, q), 0.028 * s, 0.014 * s, { part, k: 0.02 });
    for (const [q] of SIDES) c.ball(head, at(0.315, 0.9, q * 0.105), 0.036 * s, { part, kind: 3 });
  };
  duck("rear", "sac", -0.74, 0.86, 0), duck("root", "root", -0.17, 0.93, 0), duck("chest", "head", 0.42, 1.06, 1);
  for (const [s, n] of SIDES) {
    for (const [bone, x, k] of [["root", -0.2, 0.93], ["rear", -0.77, 0.86]]) c.egg(bone, [x, 0.45 * k, s * 0.225 * k], [0.17 * k, 0.11 * k, 0.05 * k], { k: 0.012, turn: -0.25 }), c.egg(bone, [x - 0.14 * k, 0.49 * k, s * 0.225 * k], [0.07 * k, 0.05 * k, 0.035 * k], { k: 0.03, turn: -0.5 });
    c.cap("pin" + n, [0.5, 0.48, s * 0.23], [0.76, 0.47, s * 0.34], 0.06, 0.05, { part: 1, k: 0.03 }).egg("pin" + n, [0.74, 0.46, s * 0.33], [0.17, 0.11, 0.045], { part: 1, k: 0.03 });
    for (let q = 0; q < 3; q++) c.egg("pin" + n, [0.89 - q * 0.03, 0.52 - q * 0.075, s * 0.35], [0.075, 0.032, 0.035], { part: 1, k: 0.02 });
  }
  for (const l of made.legs) {
    const [x, , z] = l.toe, o = { part: l.part, flesh: 1 }, b = l.name + "3";
    c.cap(b, [x - 0.05, 0.27, z], [x - 0.04, 0.05, z], 0.03, 0.032, { ...o, k: 0.02 }).egg(b, [x + 0.02, 0.035, z], [0.11, 0.028, 0.075], { ...o, k: 0.03 });
    for (const q of [-1, 0, 1]) c.cap(b, [x, 0.035, z + q * 0.02], [x + 0.12, 0.03, z + q * 0.075], 0.026, 0.024, { ...o, k: 0.02 });
  }
  return c;
}
/** Where the toy's feet stand, by leg, when that is not where the monster's do. */
export const TUCK = { crawler: [0.46, 0.46, -0.14, -0.14, -0.72, -0.72].map((x, k) => [x, (k % 2 ? 1 : -1) * 0.12]) };

/** The wretch is a teddy bear with a bow tie, dressed for somewhere else. */
function teddy(made) {
  const c = onBones(made), H = { part: 1, k: 0.05 };
  c.egg("root", [-0.03, 0.92, 0], [0.21, 0.19, 0.23], { k: 0.1 }).egg("spine", [0.0, 1.12, 0], [0.24, 0.26, 0.26], { k: 0.1 }).egg("chest", [0.02, 1.34, 0], [0.19, 0.19, 0.22], { k: 0.1 }).egg("spine", [0.13, 1.1, 0], [0.135, 0.2, 0.17], { k: 0.02, alt: 1 }).cap("neck", [0.06, 1.44, 0], [0.24, 1.58, 0], 0.13, 0.12, { k: 0.06 });
  c.egg("root", [-0.25, 0.93, 0], [0.08, 0.08, 0.08], { k: 0.02, alt: 1 });
  c.egg("head", [0.28, 1.76, 0], [0.22, 0.21, 0.245], H).egg("head", [0.47, 1.7, 0], [0.105, 0.09, 0.115], { part: 1, k: 0.025, alt: 1 }), eye(c, [0.572, 1.735, 0], 0.036);
  for (const [s] of SIDES) {
    c.egg("head", [0.24, 1.95, s * 0.185], [0.05, 0.1, 0.1], { part: 1, k: 0.03 }).egg("head", [0.28, 1.955, s * 0.187], [0.03, 0.062, 0.062], { part: 1, k: 0.008, alt: 1 });
    eye(c, [0.46, 1.825, s * 0.095], 0.032);
    c.egg("neck", [0.27, 1.5, s * 0.1], [0.045, 0.07, 0.085], { k: 0.01, flesh: 1, turn: 0.1 });
  }
  c.egg("neck", [0.285, 1.5, 0], [0.045, 0.04, 0.04], { k: 0.01, flesh: 1 }), smile(c, [0.565, 1.66], 0.06, 0.03, 0.035, 0.009);
  for (const a of made.arms) {
    const o = { part: a.part, k: 0.04 }, n = a.name, H2 = a.hand;
    c.cap("arm" + n + "1", a.shoulder, a.elbow, 0.105, 0.092, o).cap("arm" + n + "2", a.elbow, H2, 0.092, 0.085, o).egg("hand" + n, [H2[0] + 0.04, H2[1] - 0.02, H2[2]], [0.105, 0.09, 0.09], { part: a.part, k: 0.03 }).egg("hand" + n, [H2[0] + 0.08, H2[1] - 0.065, H2[2]], [0.06, 0.05, 0.055], { part: a.part, k: 0.01, alt: 1 });
  }
  for (const l of made.legs) {
    const o = { part: l.part, k: 0.05 };
    c.cap(l.name + "1", l.hip, l.knee, 0.13, 0.105, o).cap(l.name + "2", l.knee, l.ankle, 0.105, 0.095, o).egg(l.name + "3", [l.toe[0], 0.085, l.toe[2]], [0.17, 0.085, 0.1], { part: l.part, k: 0.04 }).egg(l.name + "3", [l.toe[0] + 0.13, 0.095, l.toe[2]], [0.055, 0.06, 0.07], { part: l.part, k: 0.01, alt: 1 });
  }
  return c;
}

const TOYS = { hound: bunny, brute: clown, stalker: giraffe, crawler: ducklings, wretch: teddy };
/** The toy that stands in for a monster. */
export const toy = (name, made) => TOYS[name](made);
export const TOY_CELL = { hound: 0.02, brute: 0.033, stalker: 0.021, crawler: 0.0185, wretch: 0.018 };

// ---- felt, for flowers and other small things: `pal` from 8 up picks a plain colour instead of quilted cloth ----
const F = { leaf: 8, red: 9, yellow: 10, white: 11, pink: 12, violet: 13, orange: 14, sky: 15, soil: 16, lime: 17 };
const T = Math.PI * 2, O = [0, 0, 0];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Two directions square to n. */
function square(n) {
  const l = Math.hypot(...n), N = n.map((v) => v / l), u = Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], X = cross(u, N), xl = Math.hypot(...X), A = X.map((v) => v / xl);
  return [A, cross(N, A), N];
}
/** One petal or leaf, seen from both sides: from r0 out to r1, `w` wide, rising `up` and curling back by `curl`. */
function petal(m, r0, r1, w, { up = 0, curl = 0, cup = 0.25, nu = 4, nv = 2, z = 0 } = {}) {
  const f = (u, v) => { const b = v * 2 - 1, s = Math.sin(Math.PI * (0.1 + 0.86 * Math.min(1, Math.max(0, u)) ** 0.8)) ** 0.7; return [r0 + (r1 - r0) * u, (b * w * s) / 2, z + up * u + curl * u * u + cup * w * s * b * b * 0.5]; };
  m.sheet(nu, nv, f, L.tile, { su: r1 - r0, sv: w }), m.sheet(nu, nv, (u, v) => { const p = f(u, 1 - v); p[2] -= 0.012; return p; }, L.tile, { su: r1 - r0, sv: w });
}
/** A bulging button, in the plane square to the frame's third direction. */
const button = (m, at, [A, B, N], r, h, pal, sides = 10) => { m.pal = pal, m.at(...at, A, N, B.map((v) => -v)), m.lathe([[r, 0, L.tile], [r * 0.88, h * 0.55, L.tile], [r * 0.5, h * 0.9, L.tile], [0, h, L.tile]], { sides }), m.at(...O); };
/** A whole flower facing n. */
function flower(m, at, n, r, { petals = 8, pal = F.white, pal2 = pal, mid = F.yellow, core = 0.3, up = 0.12, curl = 0, fat = 1.25, turn = 0, rows = 1, nu = 4 } = {}) {
  const [A, B, N] = square(n);
  for (let q = 0; q < rows; q++) for (let k = 0; k < petals; k++) {
    const a = turn + ((k + q * 0.5) / petals) * T, c = Math.cos(a), s = Math.sin(a), R = r * (1 - q * 0.24);
    m.pal = (k + q) % 2 ? pal2 : pal, m.at(...at, A.map((v, i) => v * c + B[i] * s), A.map((v, i) => -v * s + B[i] * c), N), petal(m, r * core * 0.6, R, ((T * R) / petals) * 0.8 * fat, { up: r * (up + q * 0.12), curl: r * curl, nu, z: r * 0.03 * (q + (k % 2) * 0.6) });
  }
  button(m, at, [A, B, N], r * core, r * core * 0.75 + r * 0.05, mid), (m.pal = 0);
}
const stem = (m, pts, r, pal = F.leaf, sides = 6) => { m.pal = pal, m.tube(pts, r, L.tile, { sides, cap: true }), (m.pal = 0); };
const leaf = (m, at, dir, len, w, pal = F.leaf, up = 0.1, nu = 4) => { const X = dir.map((v) => v / Math.hypot(...dir)), [A] = square(X), N = cross(X, A); m.pal = pal, m.at(...at, X, N[1] > 0 ? A : A.map((v) => -v), N[1] > 0 ? N : N.map((v) => -v)), petal(m, 0, len, w, { up: up * len, curl: -0.25 * len, nu }), m.at(...O), (m.pal = 0); };
/** A padded shape: R(angle) is its outline. */
function pad(m, R, fat, pal) {
  m.pal = pal; for (const s of [1, -1]) m.sheet(20, 5, (u, v) => { const a = s * u * T, q = Math.min(1, Math.max(0, v)); return [Math.cos(a) * R(a) * v, Math.sin(a) * R(a) * v, s * fat * Math.sqrt(1 - q * q * 0.98)]; }, L.tile, { su: 1, sv: 1 }); m.pal = 0;
}

/** A cushion: two bulging faces that meet in a seam. Pointing along +x from x0. */
function cushion(m, x0, len, wide, fat, layer) {
  for (const s of [1, -1]) m.sheet(16, 10, (u, v) => {
    const a = (s > 0 ? u : 1 - u) * 2 - 1, b = v * 2 - 1, puff = Math.pow(Math.max(0, (1 - a ** 4) * (1 - b ** 4)), 0.55), pinch = 1 - 0.11 * (1 - Math.abs(a) ** 3) * b * b, nip = 1 - 0.07 * (1 - Math.abs(b) ** 3) * a * a;
    return [x0 + len / 2 + (a * len * nip) / 2, 0.02 + (b * wide * pinch) / 2, s * fat * puff];
  }, layer, { su: len, sv: wide });
}

/** A ball, or an egg when given three sizes. */
const puff = (m, [x, y, z], r, pal, nu = 10) => { const [a, b, c] = typeof r === "number" ? [r, r, r] : r; m.pal = pal, m.sheet(nu, Math.ceil(nu * 0.6), (u, v) => { const q = -u * T, e = (v - 0.5) * Math.PI; return [x + Math.cos(q) * Math.cos(e) * a, y + Math.sin(e) * b, z + Math.sin(q) * Math.cos(e) * c]; }, L.tile, { su: 1, sv: 1 }), (m.pal = 0); };
/** A stick of rock: stripes from one end to the other. */
const stripes = (m, pts, r, a, b, sides = 9) => { for (let k = 0; k + 1 < pts.length; k++) m.pal = k % 2 ? a : b, m.tube([pts[k], pts[k + 1]], r, L.tile, { sides, cap: k === 0 || k + 2 === pts.length }); m.pal = 0; };
const BRIGHT = [F.pink, F.yellow, F.violet, F.red, F.white, F.orange, F.sky];

/**
 * What decorates the place where the harsh view has chains, hooks, cages, bones and meat. Each draws into `m`
 * with places given in the world; `r` is a dice of its own.
 */
export const softDress = {
  string: (m, x, z, top, bottom) => stem(m, [[x, top, z], [x, (top + bottom) / 2, z], [x, bottom, z]], 0.014, F.white, 4),
  /** Where meat hung: a cloud. The drip under it is confetti. */
  cloud(m, x, y, z, r) { const a = r() * T; for (let k = 0; k < 6; k++) { const q = a + k * 1.05, d = k ? 0.34 : 0, R = k ? 0.2 + r() * 0.12 : 0.36; puff(m, [x + Math.cos(q) * d, y - 0.5 + (k ? (r() - 0.6) * 0.16 : 0), z + Math.sin(q) * d * 0.8], [R, R * 0.8, R], F.white); } },
  /** Where a cage hung: a basket of flowers. */
  basket(m, x, y, z, r) {
    for (let k = 0; k < 3; k++) { const a = k * 2.094; stem(m, [[x, y + 0.1, z], [x + Math.cos(a) * 0.4, y - 0.55, z + Math.sin(a) * 0.4]], 0.012, F.white, 4); }
    m.pal = F.orange, m.lathe([[0, -1.0, L.tile], [0.26, -0.92, L.tile], [0.4, -0.7, L.tile], [0.43, -0.55, L.tile], [0.38, -0.55, L.tile]], { sides: 14, cx: x, cy: y, cz: z }), (m.pal = F.leaf), m.lathe([[0.39, -0.58, L.tile], [0.2, -0.48, L.tile], [0, -0.46, L.tile]], { sides: 12, cx: x, cy: y, cz: z }), (m.pal = 0);
    for (let k = 0; k < 7; k++) { const a = k * 0.898, d = k ? 0.3 : 0, p = BRIGHT[Math.floor(r() * 7)]; flower(m, [x + Math.cos(a) * d, y - 0.42 + r() * 0.08, z + Math.sin(a) * d], [Math.cos(a) * d * 3, 1, Math.sin(a) * d * 3], 0.17, { petals: 6, pal: p, mid: p === F.yellow ? F.orange : F.yellow, up: 0.25, nu: 2 }); leaf(m, [x + Math.cos(a) * 0.4, y - 0.56, z + Math.sin(a) * 0.4], [Math.cos(a) * 0.5, -1, Math.sin(a) * 0.5], 0.4 + r() * 0.3, 0.13, k % 2 ? F.leaf : F.lime, 0.05, 3); }
  },
  /** Where a bare hook hung: a star, a heart, or three bobbles. */
  charm(m, x, y, z, r) {
    const a = r() * T, k = Math.floor(r() * 3);
    if (k === 2) for (let q = 0; q < 3; q++) puff(m, [x, y - 0.14 - q * 0.27, z], 0.15, BRIGHT[Math.floor(r() * 7)]);
    else m.at(x, y - (k ? 0.12 : 0.3), z, [Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]), k ? pad(m, (b) => { const q = Math.sin(b); return 0.13 * (2 - 2 * q + (q * Math.sqrt(Math.abs(Math.cos(b)))) / (q + 1.4)); }, 0.12, F.pink) : pad(m, (b) => 0.3 + 0.1 * Math.cos((b - T / 4) * 5), 0.11, F.yellow), m.at(...O);
  },
  /** Where sinews hung from the ceiling: a woollen bobble on a string. */
  bobble(m, x, top, z, len, r) { softDress.string(m, x, z, top, top - len), puff(m, [x, top - len, z], 0.1 + r() * 0.1, BRIGHT[Math.floor(r() * 7)], 8); },
  /** Where cords grew along the wall: a vine. */
  vine(m, pts, out, r) {
    stem(m, pts, 0.025, F.leaf, 5); const c = BRIGHT[Math.floor(r() * 7)];
    for (let k = 1; k < pts.length - 1; k++) { const p = pts[k]; leaf(m, p, [out[0] + r() - 0.5, 0.5, out[2] + r() - 0.5], 0.24, 0.11, k % 2 ? F.leaf : F.lime, 0.1, 2); if (k % 3 === 1) flower(m, p.map((v, i) => v + out[i] * 0.05), [out[0], 0.3, out[2]], 0.13, { petals: 6, pal: c, mid: c === F.yellow ? F.orange : F.yellow, nu: 2 }); }
  },
  /** Where hooks hung on a rail: bunting. `at(x, y, z)` turns a place on the wall into one in the world. */
  bunting(m, at, r) {
    const line = (x) => 2.42 - 0.16 * Math.sin((x / 2) * Math.PI), first = Math.floor(r() * 7); stem(m, [0, 0.4, 0.8, 1.2, 1.6, 2].map((x) => at(x, line(x), 0.25)), 0.014, F.white, 4);
    for (let k = 0; k < 5; k++) { const x = 0.2 + k * 0.4, y = line(x), n = at(0, 0, 1).map((v, i) => v - at(0, 0, 0)[i]); m.pal = BRIGHT[(first + k * 3) % 7]; for (const s of [1, -1]) { const p = [[x - 0.17, y, 0.25], [x, y - 0.42, 0.27], [x + 0.17, y, 0.25]].map((q) => m.v(...at(...q), n[0] * s, 0, n[2] * s, q[0], q[1], L.tile)); s > 0 ? m.tri(...p) : m.tri(p[2], p[1], p[0]); } } m.pal = 0;
  },
  /** Where a pillar of backbones stood, or a rib carried the roof: a stick of rock with flowers climbing it. */
  rock(m, pts, R, r) { stripes(m, pts, R, F.white, BRIGHT[Math.floor(r() * 4)]); },
  climber(m, at, H, r) {
    const p = (t) => at(Math.sin(t * H * 2.1) * 0.25, t * H, 0.22 + Math.cos(t * H * 2.1) * 0.17), n = Math.ceil(H * 3); stem(m, Array.from({ length: n + 1 }, (_, k) => p(k / n)), 0.028, F.leaf, 5);
    const o = at(0, 0, 0), out = at(0, 0, 1).map((v, i) => v - o[i]); for (let y = 0.5 + r() * 0.3; y < Math.min(H - 0.3, 5); y += 0.55) { const c = BRIGHT[Math.floor(r() * 7)], q = at(Math.sin(y * 2.1) * 0.25, y, 0.44); flower(m, q, [out[0], 0.35, out[2]], 0.15 + r() * 0.05, { petals: 6, pal: c, mid: c === F.yellow ? F.orange : F.yellow, nu: 2 }); leaf(m, at(Math.sin(y * 2.1 + 0.6) * 0.25, y + 0.28, 0.36), [out[0] + r() - 0.5, 0.4, out[2] + r() - 0.5], 0.22, 0.1, F.lime, 0.1, 2); }
  },
  /** Where great ribs were set in the wall: tall tulips. */
  tulips(m, at, r) {
    for (let k = 0; k < 3; k++) { const x = 0.3 + k * 0.6, h = 1.3 + r() * 0.9, c = BRIGHT[Math.floor(r() * 7)], z = 0.32; stem(m, [at(x, 0, z), at(x + 0.03, h * 0.5, z), at(x, h, z)], 0.03, F.leaf, 5), puff(m, at(x, h + 0.14, z), [0.13, 0.19, 0.13], c, 8); for (let q = 0; q < 5; q++) { const a = q * 1.257; leaf(m, at(x + Math.cos(a) * 0.05, h + 0.02, z + Math.sin(a) * 0.05), [Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35], 0.4, 0.17, c, 0.05, 3); } for (const s of [-1, 1]) { const b = at(x, 0.02, z), e = at(x + s * 0.4, 0.9, z + 0.1); leaf(m, b, e.map((v, i) => v - b[i]), h * 0.6, 0.16, s > 0 ? F.leaf : F.lime, 0.05, 3); } }
  },
  /** Where bones lay in heaps: toys left out. */
  toys(m, x, y, z, wide, deep, n, r) {
    for (let k = 0; k < n; k++) {
      const X = x + (r() - 0.5) * wide, Z = z + (r() - 0.5) * deep, w = r(), c = BRIGHT[Math.floor(r() * 7)];
      if (w < 0.35) { const s = 0.18 + r() * 0.12; m.pal = c, m.box(X, y + s / 2, Z, s, s, s, L.tile, { bevel: 0.03, turn: r() * 6 }), (m.pal = 0); }
      else if (w < 0.65) { const s = 0.1 + r() * 0.08; puff(m, [X, y + s, Z], s, c); }
      else if (w < 0.8) { const a = r() * T, d = [Math.cos(a), Math.sin(a)]; stripes(m, Array.from({ length: 6 }, (_, q) => [X + d[0] * (q * 0.09 - 0.22), y + 0.045, Z + d[1] * (q * 0.09 - 0.22)]), 0.045, F.white, c, 7); }
      else stem(m, [[X, y, Z], [X, y + 0.16, Z]], 0.016, F.leaf, 4), flower(m, [X, y + 0.17, Z], [r() - 0.5, 1.4, r() - 0.5], 0.15, { petals: 6, pal: c, mid: c === F.yellow ? F.orange : F.yellow, up: 0.2, nu: 2 });
    }
  },
  /** Where a beast's skull lay: a rubber duck. */
  duck(m, x, y, z, a, s) {
    const c = Math.cos(a) * s, e = Math.sin(a) * s; m.at(x, y, z, [c, 0, e], [0, s, 0], [-e, 0, c]);
    puff(m, [0, 0.13, 0], [0.24, 0.15, 0.18], F.yellow, 12), puff(m, [-0.21, 0.22, 0], [0.09, 0.07, 0.07], F.yellow, 8), puff(m, [0.13, 0.36, 0], 0.135, F.yellow, 12), puff(m, [0.27, 0.34, 0], [0.08, 0.025, 0.06], F.orange, 8);
    for (const k of [-1, 1]) puff(m, [0.215, 0.41, k * 0.07], 0.026, F.soil, 6), puff(m, [-0.03, 0.17, k * 0.16], [0.13, 0.08, 0.05], F.yellow, 8);
    m.at(...O);
  },
  /** Where meat was swept aside: toadstools. */
  toadstool(m, x, y, z, s, r) {
    const h = s * 1.5; stem(m, [[x, y, z], [x, y + h, z]], s * 0.32, F.white, 8), (m.pal = r() < 0.6 ? F.red : F.violet), m.lathe([[s * 0.3, h * 0.8, L.tile], [s, h * 0.85, L.tile], [s * 0.95, h * 1.1, L.tile], [s * 0.6, h * 1.4, L.tile], [0, h * 1.5, L.tile]], { sides: 12, cx: x, cy: y, cz: z }), (m.pal = 0);
    for (let k = 0; k < 6; k++) { const a = k * 1.05, q = k % 2 ? 0.45 : 0.82; puff(m, [x + Math.cos(a) * s * q, y + h * (k % 2 ? 1.42 : 1.17), z + Math.sin(a) * s * q], s * 0.13, F.white, 5); }
  },
};

/** Things to hold and to find, and the machines, by the names of what they stand in for. */
export function softKit(make, grinder) {
  const COLORS = [F.pink, F.yellow, F.violet, F.red, F.white, F.orange, F.sky];
  // ---- weapons ----
  make("cleaver", (m) => { cushion(m, 0.02, 0.86, 0.56, 0.15, L.hide); });
  make("lance", (m) => { // a pool noodle
    for (let k = 0; k < 6; k++) stem(m, [[-0.3 + k * 0.31, 0.06 + 0.012 * Math.sin(k), 0], [-0.3 + (k + 0.5) * 0.31, 0.065, 0], [-0.3 + (k + 1) * 0.31, 0.06 + 0.012 * Math.sin(k + 1), 0]], 0.085, k % 2 ? F.lime : F.pink, 12);
  });
  make("nailgun", (m) => { // a bubble wand
    stem(m, [[-0.2, 0, 0], [0.1, 0.02, 0], [0.42, 0.06, 0]], 0.036, F.violet, 8), (m.pal = F.sky), m.tube(Array.from({ length: 19 }, (_, k) => [0.6 + Math.cos((k / 18) * T) * 0.18, 0.08 + Math.sin((k / 18) * T) * 0.18, 0]), 0.03, L.tile, { sides: 7 }), (m.pal = 0);
    for (const s of [-1, 1]) leaf(m, [0.4, 0.06, 0], [-0.4, 0.5, s], 0.2, 0.11, F.pink); button(m, [0.42, 0.06, 0.03], square([0, 0, 1]), 0.05, 0.03, F.yellow, 8);
  });
  make("scatter", (m) => { // a party popper
    for (let k = 0; k < 6; k++) { const r = (x) => 0.045 + x * 0.24; m.pal = [F.yellow, F.red, F.sky][k % 3], m.tube([[-0.12 + k * 0.12, 0.05, 0], [-0.0 + k * 0.12, 0.05, 0]], (t) => r((k + t) * 0.12), L.tile, { sides: 14, cap: true }); }
    COLORS.forEach((p, k) => { const a = k * 0.9, c = Math.cos(a), s = Math.sin(a); m.pal = p, m.tube(Array.from({ length: 7 }, (_, q) => [0.58 + q * 0.045, 0.05 + c * (0.05 + q * 0.03) + 0.03 * Math.sin(q * 1.8 + k), s * (0.05 + q * 0.03) + 0.03 * Math.cos(q * 1.8 + k)]), 0.013, L.tile, { sides: 4 }); }), (m.pal = 0);
  });
  make("mortar", (m) => { // a thing that throws cream pies
    stem(m, [[-0.2, 0.0, 0], [0.0, 0.08, 0], [0.24, 0.16, 0]], 0.075, F.sky, 10), stem(m, [[0.2, 0.15, 0], [0.26, 0.17, 0]], 0.2, F.sky, 14);
    const D = square([1, 0.12, 0]); m.pal = F.orange, m.at(0.26, 0.17, 0, D[0], D[2], D[1].map((v) => -v)), m.lathe([[0.2, 0, L.tile], [0.29, 0.13, L.tile], [0.27, 0.16, L.tile]], { sides: 18, wobble: (a, y) => (y > 0.1 ? 1 + 0.05 * Math.sin(a * 12) : 1) });
    m.pal = F.white, m.lathe([[0.27, 0.14, L.tile], [0.24, 0.2, L.tile], [0.13, 0.27, L.tile], [0.08, 0.33, L.tile], [0, 0.35, L.tile]], { sides: 18, wobble: (a, y) => 1 + 0.07 * Math.sin(a * 6 + y * 30) }), m.at(...O);
    button(m, [0.6, 0.21, 0], D, 0.055, 0.07, F.red);
  });
  // ---- to be found ----
  make("ammo", (m) => { // a present
    m.pal = F.sky, m.box(0, 0.15, 0, 0.42, 0.3, 0.32, L.tile, { bevel: 0.03 }), (m.pal = F.white), m.box(0, 0.155, 0, 0.09, 0.31, 0.335, L.tile, { bevel: 0.01 }), m.box(0, 0.155, 0, 0.435, 0.31, 0.08, L.tile, { bevel: 0.01 }), (m.pal = 0);
    for (let k = 0; k < 4; k++) leaf(m, [0, 0.31, 0], [Math.cos(k * 1.57 + 0.78), 0.6, Math.sin(k * 1.57 + 0.78)], 0.2, 0.15, F.red);
  });
  make("marrow", (m) => { // a wrapped sweet
    m.pal = F.red, m.tube([-0.17, -0.15, -0.08, 0, 0.08, 0.15, 0.17].map((x) => [x, 0.14, 0]), (t) => 0.13 * Math.sqrt(Math.max(0.05, 1 - (2 * t - 1) ** 4)), L.tile, { sides: 12 }), (m.pal = F.white), m.tube([[-0.035, 0.14, 0], [0.035, 0.14, 0]], 0.134, L.tile, { sides: 12 });
    for (const s of [-1, 1]) for (let k = 0; k < 5; k++) leaf(m, [s * 0.15, 0.14, 0], [s, Math.cos(k * 1.257) * 0.8, Math.sin(k * 1.257) * 0.8], 0.17, 0.12, F.yellow);
  });
  const pot = (m, y, r, h) => { m.pal = F.orange, m.lathe([[r * 0.7, y, L.tile], [r * 0.92, y + h * 0.75, L.tile], [r * 1.08, y + h * 0.76, L.tile], [r * 1.08, y + h, L.tile], [r * 0.9, y + h, L.tile]], { sides: 14 }), (m.pal = F.soil), m.lathe([[r * 0.95, y + h * 0.93, L.tile], [0, y + h * 0.97, L.tile]], { sides: 14 }), (m.pal = 0); };
  make("splice", (m) => { pot(m, 0, 0.17, 0.22), stem(m, [[0, 0.2, 0], [0.02, 0.34, 0], [0, 0.46, 0]], 0.02), leaf(m, [0.01, 0.3, 0], [0.7, 0.5, 0.3], 0.18, 0.09), leaf(m, [0.01, 0.27, 0], [-0.7, 0.5, -0.3], 0.18, 0.09), flower(m, [0, 0.47, 0], [0.35, 1, 0.2], 0.2, { pal: F.violet, pal2: F.pink }); });
  make("switch", (m) => { pot(m, 0, 0.3, 0.42), stem(m, [[0, 0.4, 0], [0.04, 0.75, 0], [0, 1.1, 0]], 0.04), leaf(m, [0.03, 0.65, 0], [0.4, 0.6, 0.8], 0.4, 0.18), leaf(m, [0.03, 0.6, 0], [-0.3, 0.6, -0.8], 0.4, 0.18), flower(m, [0, 1.12, 0], [0.9, 0.5, 0], 0.36, { petals: 12, pal: F.yellow, pal2: F.orange, mid: F.soil, core: 0.4 }); });
  // ---- what flies off: hearts, stars, bobbles and sugar sticks ----
  make("gib0", (m) => pad(m, (a) => { const q = Math.sin(a); return 0.2 * (2 - 2 * q + (q * Math.sqrt(Math.abs(Math.cos(a)))) / (q + 1.4)); }, 0.24, F.red));
  make("gib1", (m) => pad(m, (a) => 0.5 + 0.17 * Math.cos(a * 5), 0.2, F.yellow));
  make("gib2", (m) => pad(m, () => 0.45, 0.45, F.sky));
  make("bonebit", (m) => { for (let k = 0; k < 6; k++) stem(m, [[-0.5 + k / 6, 0, 0], [-0.5 + (k + 1) / 6, 0, 0]], 0.1, k % 2 ? F.white : F.red, 8); });
  // ---- hazards ----
  make("spikes", (m, r) => { // a bed of flowers
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      const x = 0.36 + a * 0.64 + (r() - 0.5) * 0.24, z = 0.36 + b * 0.64 + (r() - 0.5) * 0.24, h = 0.34 + r() * 0.3, lx = (r() - 0.5) * 0.16, lz = (r() - 0.5) * 0.16, p = COLORS[Math.floor(r() * 7)];
      stem(m, [[x, 0, z], [x + lx * 0.3, h * 0.5, z + lz * 0.3], [x + lx, h, z + lz]], 0.018, F.leaf, 5), leaf(m, [x, 0.05, z], [r() - 0.5, 0.5, r() - 0.5], 0.26, 0.09, r() < 0.5 ? F.leaf : F.lime);
      flower(m, [x + lx, h, z + lz], [lx * 2 + (r() - 0.5) * 0.5, 1, lz * 2 + (r() - 0.5) * 0.5], 0.17 + r() * 0.06, { petals: 6 + Math.floor(r() * 3), pal: p, mid: p === F.yellow ? F.orange : F.yellow, up: 0.3, nu: 2, turn: r() * 6 });
    }
    for (let k = 0; k < 14; k++) { const a = r() * T; leaf(m, [0.2 + r() * 1.6, 0, 0.2 + r() * 1.6], [Math.cos(a) * 0.5, 0.9, Math.sin(a) * 0.5], 0.2 + r() * 0.12, 0.05, k % 2 ? F.leaf : F.lime, 0.1, 2); }
  });
  make("saw", (m) => { for (const s of [1, -1]) flower(m, [0, 0, s * 0.035], [0, 0, s], 0.95, { petals: 14, pal: F.white, pal2: F.pink, core: 0.32, up: 0.06, rows: 2 }); });
  make("sawcart", (m) => { m.pal = F.orange, m.box(0, 0.13, 0, 1.3, 0.26, 0.5, L.tile, { bevel: 0.06 }), (m.pal = F.lime), m.box(0, 0.27, 0, 1.15, 0.06, 0.38, L.tile, { bevel: 0.02 }), (m.pal = 0); for (const x of [-0.42, 0.42]) for (const s of [-1, 1]) flower(m, [x, 0.13, s * 0.255], [0, 0, s], 0.11, { petals: 6, nu: 3 }); });
  make("slot", (m, r) => { m.pal = F.leaf, m.box(1, 0.0, 1, 2, 0.05, 0.62, L.tile, { bevel: 0.015 }), (m.pal = 0); for (let k = 0; k < 9; k++) flower(m, [0.12 + k * 0.22, 0.03, k % 2 ? 0.74 : 1.26], [0, 1, 0], 0.07 + r() * 0.03, { petals: 5, pal: COLORS[Math.floor(r() * 7)], nu: 2 }); });
  make("crusher", (m) => { // a sunflower as wide as the tile, coming down face first
    flower(m, [0, 0.04, 0], [0, -1, 0], 1.0, { petals: 16, pal: F.yellow, pal2: F.orange, mid: F.soil, core: 0.46, up: 0.02, rows: 2 }), button(m, [0, 0.1, 0], square([0, 1, 0]), 0.62, 0.42, F.leaf, 16);
    stem(m, [[0, 0.4, 0], [0.05, 2.5, 0.03], [-0.04, 5, 0], [0, 9, 0]], 0.17, F.leaf, 10); for (const [y, x, z] of [[1.4, 1, 0.3], [2.2, -1, -0.4], [3.4, 0.3, 1]]) leaf(m, [0, y, 0], [x, 0.35, z], 0.85, 0.42);
    const [A, B] = square([0, -1, 0]); for (let k = 0; k < 11; k++) { const a = k * 2.4, q = 0.11 * Math.sqrt(k + 0.4); button(m, [A[0] * Math.cos(a) * q + B[0] * Math.sin(a) * q, -0.3 + q * q * 0.5, A[2] * Math.cos(a) * q + B[2] * Math.sin(a) * q], square([0, -1, 0]), 0.045, 0.05, F.orange, 5); }
  });
  make("fan", (m) => { for (const s of [1, -1]) flower(m, [0, 0, s * 0.02], [0, 0, s], 0.95, { petals: 6, pal: F.red, pal2: F.yellow, mid: F.white, core: 0.2, fat: 0.95, up: 0.16 }); });
  make("gear", (m) => flower(m, [0, 0, 0.08], [0, 0, 1], 1.12, { petals: 12, pal: F.violet, pal2: F.white, core: 0.34, rows: 2 }));
  make("door", (m) => { // a mattress with a scalloped edge
    m.box(-0.5, 1.7, 0, 1, 3.4, 0.4, L.flesh, { bevel: 0.12 });
    for (let k = 0; k < 8; k++) { m.pal = k % 2 ? F.white : F.pink; for (const s of [1, -1]) m.sheet(6, 6, (u, v) => { const a = (s > 0 ? u : 1 - u) * Math.PI - Math.PI / 2, b = (v - 0.5) * Math.PI; return [-0.04 + Math.cos(a) * Math.cos(b) * 0.16, 0.22 + k * 0.42 + Math.sin(a) * Math.cos(b) * 0.21, Math.sin(b) * 0.19 * s]; }, L.tile); } m.pal = 0;
    for (const s of [1, -1]) flower(m, [-0.5, 1.75, s * 0.2], [0, 0, s], 0.4, { petals: 9, pal: F.yellow, pal2: F.white, mid: F.orange });
  });
  const lid = (m, name) => { const D = name === "shaft" ? 7 : 0.6; for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) m.box(x * 1.04, -D / 2, z * 1.04, x ? 0.08 : 2, D, z ? 0.08 : 2, L.membrane, { bevel: 0.02 }); m.box(0, -D - 0.05, 0, 2, 0.1, 2, L.tread, { bevel: 0.02 }); };
  make("tray", (m) => lid(m, "tray"));
  make("shaft", (m, r) => { lid(m, "shaft"); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) flower(m, [a * 0.6, -6.7 + r() * 0.3, b * 0.6], [r() - 0.5, 2, r() - 0.5], 0.42, { pal: COLORS[Math.floor(r() * 7)], nu: 3 }); });
  make("bloom", (m) => { flower(m, [0, 0.03, 0], [0, 1, 0], 0.8, { petals: 10, pal: F.sky, pal2: F.white, core: 0.26, up: 0.22, curl: 0.12, rows: 2 }); }); // over a furnace vent
  make("lily", (m) => { // afloat on the custard
    m.pal = F.leaf, m.lathe([[0.42, 0.01, L.tile], [0.4, 0.035, L.tile], [0, 0.03, L.tile]], { sides: 16, arc: 5.7 }), m.at(...O), flower(m, [0.06, 0.05, 0.02], [0, 1, 0], 0.24, { petals: 8, pal: F.pink, pal2: F.white, up: 0.5, rows: 2, nu: 3 });
  });
  if (!grinder) return;
  // ---- the Grinder: one enormous flower, turning ----
  const R = grinder.R, ring = (name, r0, r1, y0, y1, n, a, b) => make(name, (m) => {
    m.pal = a, m.lathe([[r1, y1 - 0.5, L.tile, 0, 0.6], [r1 * 0.98, y1, L.tile], [r0, y0, L.tile, 0, 0.8], [r0, y0 - 1.1, L.tile, 0, 0.5]].reverse(), { sides: 48 });
    for (let q = 0; q < 2; q++) for (let k = 0; k < n; k++) {
      const t = ((k + q * 0.5) / n) * T, c = Math.cos(t), s = Math.sin(t), out = r1 * (q ? 0.9 : 1.0) - r0 * 0.92, slope = (y1 - y0) / (r1 - r0);
      m.at(0, y0 + 0.12 + q * 0.2, 0, [c, 0, s], [s, 0, -c], [0, 1, 0]), (m.pal = q ? b : a), petal(m, r0 * 0.92, r0 * 0.92 + out, ((T * r1) / n) * 1.05, { up: slope * out + 0.1, curl: 0.3 + 0.15 * q, cup: 0.4, nu: 7, nv: 4, z: 0.05 * (k % 2) });
    }
    m.at(...O), (m.pal = 0);
  });
  ring("ring0", R * 0.66, R, -0.75, -0.15, 14, F.pink, F.white), ring("ring1", R * 0.4, R * 0.65, -2.1, -1.0, 11, F.violet, F.pink), ring("ring2", R * 0.17, R * 0.39, -3.7, -2.4, 8, F.orange, F.yellow);
  make("throat", (m) => { m.pal = F.yellow, m.lathe([[R * 0.99, -4.4, L.tile, 0.25], [R * 0.6, -5, L.tile, 0.5], [R * 0.2, -5.4, L.tile, 0.6], [0, -5.5, L.tile, 0.6]].reverse(), { sides: 32, glow: 0.6 }), (m.pal = F.orange), m.lathe([[R * 0.94, -2.5, L.tile, 0.1], [R * 0.99, -4.4, L.tile, 0.25]].reverse(), { sides: 32 }), (m.pal = 0); });
  make("worm", (m) => { // a vine in blossom, winding down from the roof
    const H = 13, wide = Math.min(1.5, R * 0.24), at = (t) => { const a = t * 5.5 * T, w = wide * Math.min(1, 0.3 + t * 2.6); return [Math.cos(a) * w, -2.6 + t * (H + 1), Math.sin(a) * w]; };
    stem(m, [[0, -2.8, 0], [0, 0, 0], [0, 5, 0], [0, H, 0]], Math.min(0.3, R * 0.05), F.leaf, 10), stem(m, Array.from({ length: 111 }, (_, k) => at(k / 110)), 0.13, F.lime, 7);
    for (let k = 1; k < 44; k++) { const p = at(k / 44), o = [p[0], 0.4 * Math.sin(k * 2.3), p[2]]; k % 2 ? leaf(m, p, [o[0], 0.5, o[2]], 0.75, 0.36, k % 4 === 1 ? F.leaf : F.lime) : flower(m, p.map((v, i) => (i === 1 ? v : v * 1.1)), o, 0.42, { pal: COLORS[(k / 2) % 7], mid: COLORS[(k / 2) % 7] === F.yellow ? F.orange : F.yellow, up: 0.2 }); }
    flower(m, [0, -2.9, 0], [0, -1, 0], Math.min(1.1, R * 0.17), { petals: 9, pal: F.red, pal2: F.pink, up: 0.5, rows: 2 });
  });
}
