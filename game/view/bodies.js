// The five creatures: their bones, flesh, teeth and iron. x is forward, y up, z the right side.
// Parts by number: 0 body, 1 head, 2 left arm, 3 right arm, 4 and up the legs.
import { Clay, skin } from "./sdf.js";
import { toy, TOY_CELL } from "./soft.js";

export const BODIES = ["hound", "brute", "stalker", "crawler", "wretch"];
const SIDES = [[-1, "L"], [1, "R"]];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** One leg: hip, knee, ankle, toe. Adds its bones and returns what the walker needs. */
function leg(c, name, parent, pts, r, part, o = {}) {
  const [hip, knee, ankle, toe] = pts;
  c.bone(name + "1", parent, hip).bone(name + "2", name + "1", knee).bone(name + "3", name + "2", ankle);
  c.limb(name + "1", hip, knee, r[0], r[1], { part, bellies: o.bellies ?? 4, flesh: o.flesh ?? 0.3, alt: o.alt ?? 0, k: o.k ?? 0.025, turn: 0.4 });
  c.limb(name + "2", knee, ankle, r[1] * 0.95, r[2], { part, bellies: o.low ?? 3, flesh: o.flesh2 ?? 0.5, alt: o.alt ?? 0, k: o.k ?? 0.022, bulge: 0.55, turn: 1 });
  c.cap(name + "3", ankle, mix(ankle, toe, 0.8), r[2] * 0.95, r[3], { part, k: 0.03, flesh: 0.2, alt: o.alt ?? 0 });
  c.egg(name + "2", knee, [r[1] * 0.95, r[1] * 1.1, r[1] * 0.9], { part, k: 0.03, alt: 0.5 });
  return { name, part, hip, knee, ankle, toe };
}
function claws(c, bone, toe, n, len, r, part, spread = 0.7, fwd = 1) {
  for (let q = 0; q < n; q++) {
    const a = n > 1 ? (q / (n - 1) - 0.5) * spread * 2 : 0;
    const d = [Math.cos(a) * fwd, -0.12, Math.sin(a)];
    const b = [toe[0] + d[0] * r * 1.6, toe[1] + r * 0.4, toe[2] + d[2] * r * 1.6];
    c.cap(bone, [toe[0], toe[1] + r * 0.6, toe[2]], b, r * 0.95, r * 0.6, { part, k: 0.02, flesh: 0.2 });
    c.horn(bone, [b[0], b[1] + r * 0.2, b[2]], [d[0], 0.25, d[2]], [0, -0.75, 0], len, r * 0.55, { part, flat: 0.7 });
  }
}
/** Ribs standing out under or through the skin. */
function ribs(c, bone, x0, x1, n, y, ry, rz, r, o = {}) {
  for (let q = 0; q < n; q++) {
    const t = q / (n - 1), x = x0 + (x1 - x0) * t, f = Math.sin(0.6 + t * 1.9);
    for (const [s] of SIDES) {
      let last = null;
      for (let k = 0; k <= 5; k++) {
        const a = 0.25 + (k / 5) * 2.1, p = [x - k * 0.022 * (o.rake ?? 1), y + Math.cos(a) * ry * f, s * Math.sin(a) * rz * f];
        if (last) c.cap(bone, last, p, r, r * 0.9, { k: 0.018, flesh: o.flesh ?? 0.9, part: 0 });
        last = p;
      }
    }
  }
}

function hound() {
  const c = new Clay();
  c.bone("root", null, [-0.42, 0.74, 0]).bone("spine", "root", [-0.12, 0.8, 0]).bone("chest", "spine", [0.2, 0.8, 0]).bone("neck", "chest", [0.46, 0.9, 0]).bone("head", "neck", [0.72, 0.98, 0])
    .bone("jaw", "head", [0.78, 0.92, 0]).bone("jawL", "jaw", [0.8, 0.9, -0.06]).bone("jawR", "jaw", [0.8, 0.9, 0.06])
    .bone("tail1", "root", [-0.62, 0.78, 0]).bone("tail2", "tail1", [-0.85, 0.76, 0]).bone("tail3", "tail2", [-1.08, 0.7, 0]);
  // Trunk: deep chest, starved waist, a hump of shoulder muscle
  c.egg("chest", [0.2, 0.74, 0], [0.3, 0.255, 0.2], { flesh: 0.25 }).egg("spine", [-0.1, 0.78, 0], [0.26, 0.14, 0.13], { flesh: 0.7, k: 0.08 }).egg("root", [-0.42, 0.76, 0], [0.2, 0.17, 0.155], { flesh: 0.3, k: 0.07 });
  c.egg("chest", [0.3, 0.95, 0], [0.2, 0.13, 0.15], { flesh: 0.4, turn: 0.2 });
  for (const [s] of SIDES) {
    c.egg("chest", [0.32, 0.84, s * 0.14], [0.16, 0.2, 0.085], { flesh: 0.85, k: 0.02, turn: -0.4 }).egg("chest", [0.2, 0.9, s * 0.11], [0.2, 0.085, 0.07], { flesh: 0.6, k: 0.02, turn: 0.3 });
    c.egg("root", [-0.42, 0.72, s * 0.12], [0.17, 0.2, 0.09], { flesh: 0.85, k: 0.02, turn: 0.35 }).egg("root", [-0.34, 0.6, s * 0.12], [0.1, 0.16, 0.075], { flesh: 0.6, k: 0.02, turn: 0.5 });
    c.cap("neck", [0.34, 0.86, s * 0.1], [0.68, 0.95, s * 0.055], 0.085, 0.06, { flesh: 0.7, k: 0.02 });
  }
  ribs(c, "chest", 0.34, -0.08, 7, 0.76, 0.23, 0.205, 0.017);
  for (let q = 0; q < 9; q++) { const x = 0.42 - q * 0.115; c.egg(q < 4 ? "chest" : q < 6 ? "spine" : "root", [x, 0.985 - 0.012 * (q - 2) ** 2 * 0.35 - (q > 3 ? 0.045 : 0), 0], [0.035, 0.05, 0.022], { k: 0.02, alt: 1 }); if (q < 7) c.horn(q < 4 ? "chest" : q < 6 ? "spine" : "root", [x, 0.99 - (q > 3 ? 0.07 : 0.01) - 0.008 * (q - 2) ** 2 * 0.3, 0], [-0.55, 1, 0], [-0.4, 0, 0], 0.17 - q * 0.012, 0.02, { group: q % 2 ? 1 : 0 }); }
  c.cap("neck", [0.38, 0.86, 0], [0.7, 0.96, 0], 0.13, 0.095, { flesh: 0.4, k: 0.05 });
  // Head: a long wedge of bone whose lower jaw splits in two
  c.egg("head", [0.8, 1.02, 0], [0.15, 0.09, 0.105], { part: 1, k: 0.04, alt: 0.9 }).cap("head", [0.84, 1.02, 0], [1.16, 0.965, 0], 0.075, 0.042, { part: 1, k: 0.04, alt: 1 });
  for (const [s, n] of SIDES) {
    c.egg("head", [0.86, 1.065, s * 0.07], [0.12, 0.028, 0.035], { part: 1, k: 0.015, alt: 1, turn: 0.15 }).egg("head", [0.77, 0.97, s * 0.095], [0.09, 0.075, 0.05], { part: 1, k: 0.02, flesh: 1 });
    c.cap("jaw" + n, [0.79, 0.89, s * 0.075], [1.0, 0.76, s * 0.125], 0.05, 0.036, { part: 1, k: 0.02, flesh: 0.7 }).cap("jaw" + n, [1.0, 0.76, s * 0.125], [1.13, 0.71, s * 0.1], 0.036, 0.022, { part: 1, k: 0.02, alt: 0.6 });
    for (let q = 0; q < 7; q++) c.horn("head", [0.9 + q * 0.043, 0.945 - q * 0.005, s * (0.062 - q * 0.004)], [0.12, -1, s * 0.12], [-0.1, 0, 0], q === 5 ? 0.13 : 0.05 + (q % 3) * 0.022, 0.0125, { part: 1, sides: 5, steps: 3 });
    for (let q = 0; q < 6; q++) c.horn("jaw" + n, [0.92 + q * 0.04, 0.845 - q * 0.02, s * (0.112 - q * 0.001)], [0.1, 1, -s * 0.35], [-0.1, 0, 0], q === 4 ? 0.12 : 0.05 + (q % 2) * 0.03, 0.012, { part: 1, sides: 5, steps: 3 });
    for (let q = 0; q < 3; q++) c.ball("head", [0.87 + q * 0.055, 1.052 - q * 0.012, s * (0.088 - q * 0.01)], 0.017 - q * 0.003, { part: 1 });
    c.horn("head", [0.72, 1.06, s * 0.08], [-1, 0.35, s * 0.4], [0, 0.45, 0], 0.26, 0.028, { part: 1, group: 2, steps: 7 });
  }
  c.cap("head", [0.76, 0.93, 0], [1.05, 0.93, 0], 0.05, 0.025, { part: 1, flesh: 1, k: 0.02 });
  c.rod("jaw", [[0.78, 0.9, 0], [0.9, 0.86, 0], [1.02, 0.84, 0], [1.14, 0.8, 0]], 0.03, { r1: 0.01, part: 1, kind: 4 });
  // Tail: bare vertebrae ending in a hook
  c.cap("tail1", [-0.55, 0.8, 0], [-0.86, 0.76, 0], 0.07, 0.035, { flesh: 0.5 }).cap("tail2", [-0.86, 0.76, 0], [-1.08, 0.7, 0], 0.035, 0.025, { flesh: 0.8 }).cap("tail3", [-1.08, 0.7, 0], [-1.32, 0.6, 0], 0.025, 0.015, { flesh: 0.9 });
  for (let q = 0; q < 6; q++) c.egg(q < 3 ? "tail1" : "tail2", [-0.66 - q * 0.08, 0.795 - q * 0.012, 0], [0.018, 0.045 - q * 0.004, 0.03 - q * 0.003], { k: 0.012, alt: 1 });
  c.horn("tail3", [-1.3, 0.61, 0], [-1, -0.2, 0], [0.2, 0.9, 0], 0.26, 0.022, { steps: 7 });
  const legs = [];
  for (const [s, n] of SIDES) legs.push(leg(c, "f" + n, "chest", [[0.3, 0.74, s * 0.17], [0.17, 0.46, s * 0.2], [0.3, 0.17, s * 0.2], [0.36, 0.05, s * 0.2]], [0.1, 0.058, 0.036, 0.034], s < 0 ? 4 : 5, { bend: -1 }));
  for (const [s, n] of SIDES) legs.push(leg(c, "h" + n, "root", [[-0.44, 0.72, s * 0.14], [-0.24, 0.46, s * 0.19], [-0.56, 0.25, s * 0.19], [-0.46, 0.05, s * 0.19]], [0.125, 0.06, 0.034, 0.034], s < 0 ? 6 : 7));
  for (const l of legs) claws(c, l.name + "3", l.toe, 3, 0.085, 0.03, l.part);
  for (const [i, l] of legs.entries()) c.tear(l.part, i < 2 ? "chest" : "root", l.name + "1", mix(l.hip, l.knee, 0.3), [0, -1, 0], 0.085);
  c.tear(1, "neck", "head", [0.6, 0.93, 0], [1, 0.25, 0], 0.1);
  // Iron: a band riveted round the ribs, staples down the flank
  c.rod("chest", Array.from({ length: 17 }, (_, k) => [0.08 + 0.01 * Math.sin(k), 0.76 + Math.cos(k * 0.3927) * 0.235, Math.sin(k * 0.3927) * 0.205]), 0.018, { group: 3, sides: 5 });
  return { clay: c, legs, height: 0.76, layers: ["hide", "bone", "muscle"], eye: [1, 0.55, 0.08], stride: 0.62 };
}

function brute() {
  const c = new Clay(); c.lump = [0.02, 2.2]; c.soft = 0.06;
  c.bone("root", null, [0, 1.15, 0]).bone("spine", "root", [0, 1.5, 0]).bone("chest", "spine", [0.06, 1.95, 0]).bone("neck", "chest", [0.36, 2.28, 0]).bone("head", "neck", [0.56, 2.3, 0]).bone("jaw", "head", [0.58, 2.2, 0]);
  // A slab of a trunk, the belly sewn shut, the back a mountain
  c.egg("root", [0, 1.16, 0], [0.4, 0.3, 0.46], { k: 0.15, flesh: 0.1 }).egg("spine", [0.1, 1.5, 0], [0.5, 0.42, 0.55], { k: 0.15 }).egg("chest", [0.02, 2.0, 0], [0.52, 0.48, 0.7], { k: 0.15 });
  c.egg("chest", [-0.28, 2.32, 0], [0.42, 0.42, 0.52], { k: 0.12, alt: 0.55 }).egg("chest", [-0.4, 1.95, 0], [0.26, 0.5, 0.42], { k: 0.1, alt: 0.4 });
  for (const [s] of SIDES) {
    c.egg("chest", [0.33, 2.05, s * 0.3], [0.22, 0.24, 0.31], { k: 0.05, flesh: 0.35 }).egg("chest", [-0.05, 2.42, s * 0.42], [0.3, 0.2, 0.32], { k: 0.05, flesh: 0.3, alt: 0.3 }).egg("spine", [0.1, 1.72, s * 0.48], [0.28, 0.35, 0.16], { k: 0.05, flesh: 0.75 });
    c.egg("root", [-0.16, 1.05, s * 0.24], [0.26, 0.3, 0.24], { k: 0.06, flesh: 0.3 });
    for (let q = 0; q < 3; q++) c.egg("spine", [0.46 - q * 0.02, 1.72 - q * 0.2, s * 0.17], [0.12, 0.1, 0.15], { k: 0.035, flesh: 0.1 });
  }
  // The long seam down the belly, held with iron staples
  for (let q = 0; q < 8; q++) {
    const y = 2.02 - q * 0.115, x = 0.6 - 0.015 * (q - 3) ** 2 * 0.6 + (q > 5 ? -0.03 : 0);
    c.cap("spine", [x - 0.02, y, 0], [x - 0.02, y - 0.115, 0], 0.03, 0.03, { k: 0.03, cut: 0, flesh: 1 });
    c.rod("spine", [[x - 0.05, y - 0.02, -0.12], [x + 0.045, y, -0.09], [x + 0.05, y, 0.09], [x - 0.05, y + 0.02, 0.12]], 0.014, { sides: 5 });
  }
  // Vents of a furnace someone built into the back
  for (const [s] of SIDES) for (let q = 0; q < 3; q++) {
    const at = [-0.52 - (q === 1 ? 0.05 : 0), 2.5 - q * 0.2, s * 0.21];
    c.rod("chest", [[at[0] + 0.18, at[1] - 0.08, at[2]], at, [at[0] - 0.12, at[1] + 0.1, at[2] * 1.08]], 0.075 - q * 0.008, { sides: 9, group: 1 });
    c.ball("chest", [at[0] - 0.115, at[1] + 0.1, at[2] * 1.08], 0.055 - q * 0.006, { kind: 6, group: 1 });
  }
  for (let q = 0; q < 9; q++) c.horn("chest", [-0.1 - q * 0.07, 2.72 - q * q * 0.013, (q % 3 - 1) * 0.16], [-0.4, 1, (q % 3 - 1) * 0.3], [-0.5, 0, 0], 0.28 - (q % 4) * 0.04, 0.05, { group: 2 });
  // Head: small, low, a plough of iron and tusks
  c.cap("neck", [0.2, 2.25, 0], [0.54, 2.32, 0], 0.27, 0.19, { k: 0.1, flesh: 0.5 });
  c.egg("head", [0.62, 2.36, 0], [0.2, 0.17, 0.17], { part: 1, k: 0.05, alt: 0.4 }).cap("head", [0.6, 2.42, 0], [0.8, 2.38, 0], 0.12, 0.085, { part: 1, k: 0.05, alt: 0.9 });
  for (const [s] of SIDES) {
    c.egg("head", [0.7, 2.44, s * 0.1], [0.12, 0.045, 0.06], { part: 1, k: 0.02, alt: 0.8, turn: -0.3 }).egg("head", [0.6, 2.28, s * 0.13], [0.12, 0.12, 0.07], { part: 1, k: 0.03, flesh: 0.8 });
    c.ball("head", [0.79, 2.385, s * 0.085], 0.024, { part: 1 });
    c.horn("jaw", [0.72, 2.14, s * 0.13], [0.6, 0.5, s * 0.5], [0, 0.75, -s * 0.3], 0.36, 0.045, { part: 1, steps: 7 });
    c.horn("head", [0.52, 2.5, s * 0.14], [-0.2, 0.5, s], [0.9, 0.3, 0], 0.36, 0.055, { part: 1, group: 3, steps: 7 });
    for (let q = 0; q < 4; q++) c.horn("head", [0.72 + q * 0.035, 2.285, s * (0.1 - q * 0.022)], [0.2, -1, 0], [0, 0, 0], 0.075, 0.02, { part: 1, steps: 3 });
    for (let q = 0; q < 4; q++) c.horn("jaw", [0.72 + q * 0.03, 2.14, s * (0.1 - q * 0.022)], [0.2, 1, 0], [0, 0, 0], 0.07, 0.019, { part: 1, steps: 3 });
  }
  c.cap("jaw", [0.56, 2.14, 0], [0.76, 2.08, 0], 0.13, 0.095, { part: 1, k: 0.03, alt: 0.3, flesh: 0.3 });
  // Arms: shoulders like boulders, fists like anvils
  const arms = [];
  for (const [s, n] of SIDES) {
    const part = s < 0 ? 2 : 3, S = [0.06, 2.24, s * 0.72], E = [-0.04, 1.58, s * 1.0], H = [0.22, 0.98, s * 0.96];
    c.bone("arm" + n + "1", "chest", S).bone("arm" + n + "2", "arm" + n + "1", E).bone("hand" + n, "arm" + n + "2", H);
    c.egg("arm" + n + "1", [0.04, 2.24, s * 0.78], [0.29, 0.29, 0.26], { part, k: 0.06, flesh: 0.35, alt: 0.3 });
    c.limb("arm" + n + "1", S, E, 0.25, 0.17, { part, bellies: 4, flesh: 0.55, k: 0.04 }).limb("arm" + n + "2", E, H, 0.22, 0.18, { part, bellies: 5, flesh: 0.35, k: 0.035, bulge: 0.66 });
    c.egg("hand" + n, [0.28, 0.82, s * 0.95], [0.21, 0.2, 0.19], { part, k: 0.06, alt: 0.5 });
    for (let q = 0; q < 4; q++) {
      const z = s * 0.95 + (q - 1.5) * 0.095;
      c.cap("hand" + n, [0.4, 0.86, z], [0.47, 0.7, z], 0.066, 0.06, { part, k: 0.02, alt: 0.8 }).cap("hand" + n, [0.47, 0.7, z], [0.36, 0.62, z], 0.06, 0.05, { part, k: 0.02, flesh: 0.3 });
      c.horn("hand" + n, [0.5, 0.82, z], [1, 0.3, 0], [0, 0, 0], 0.13, 0.036, { part, kind: 2, steps: 2, group: q % 2 ? 0 : 4 });
    }
    c.cap("hand" + n, [0.28, 0.84, s * 0.78], [0.42, 0.72, s * 0.76], 0.07, 0.055, { part, k: 0.02 });
    const band = (bone, a, b, t, r, w) => { const m = mix(a, b, t), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d); c.rod(bone, [mix(a, b, t), m.map((v, i) => v + (d[i] / l) * w)], r, { part, sides: 12 }); };
    band("arm" + n + "2", E, H, 0.72, 0.205, 0.12), band("arm" + n + "2", E, H, 0.4, 0.232, 0.05);
    arms.push({ name: n, part, shoulder: S, elbow: E, hand: H });
    c.tear(part, "chest", "arm" + n + "1", [0.05, 2.2, s * 0.7], [0, -0.25, s], 0.22);
  }
  const legs = [];
  for (const [s, n] of SIDES) legs.push(leg(c, "f" + n, "root", [[0, 1.12, s * 0.27], [0.14, 0.62, s * 0.36], [-0.06, 0.2, s * 0.36], [0.16, 0.08, s * 0.36]], [0.27, 0.17, 0.13, 0.1], s < 0 ? 4 : 5, { flesh: 0.4, k: 0.04 }));
  for (const l of legs) { claws(c, l.name + "3", l.toe, 3, 0.12, 0.075, l.part, 0.8); c.tear(l.part, "root", l.name + "1", mix(l.hip, l.knee, 0.35), [0, -1, 0], 0.2); }
  c.tear(1, "neck", "head", [0.46, 2.31, 0], [1, 0.1, 0], 0.17);
  return { clay: c, legs, arms, height: 1.15, layers: ["hide", "iron", "muscle"], eye: [1, 0.3, 0.06], stride: 0.8 };
}

function stalker() {
  const c = new Clay(); c.lump = [0.007, 5];
  c.bone("root", null, [-0.05, 1.28, 0]).bone("spine", "root", [-0.06, 1.52, 0]).bone("chest", "spine", [0.0, 1.8, 0]).bone("neck", "chest", [0.13, 2.08, 0]).bone("neck2", "neck", [0.3, 2.28, 0]).bone("head", "neck2", [0.46, 2.38, 0]).bone("jaw", "head", [0.5, 2.32, 0]);
  c.egg("root", [-0.05, 1.28, 0], [0.13, 0.12, 0.155], { flesh: 0.3, k: 0.05 }).cap("spine", [-0.06, 1.34, 0], [-0.03, 1.66, 0], 0.068, 0.085, { flesh: 0.8, k: 0.05 }).egg("chest", [0.03, 1.86, 0], [0.165, 0.25, 0.185], { flesh: 0.4, k: 0.06, turn: -0.25 });
  c.egg("chest", [-0.02, 2.04, 0], [0.14, 0.1, 0.22], { flesh: 0.4, k: 0.05 });
  for (let q = 0; q < 7; q++) for (const [s] of SIDES) {
    let last = null; const y = 2.0 - q * 0.066, f = 1 - 0.05 * q;
    for (let k = 0; k <= 5; k++) { const a = 0.3 + (k / 5) * 2.35, p = [0.03 - Math.cos(a) * 0.17 * f + (2.0 - y) * -0.18 + 0.02, y - k * 0.018, s * Math.sin(a) * 0.195 * f]; if (last) c.cap("chest", last, p, 0.0135, 0.0125, { k: 0.01, flesh: 0.2, alt: 0.8 }); last = p; }
  }
  for (const [s] of SIDES) c.egg("chest", [0.1, 1.98, s * 0.1], [0.07, 0.09, 0.1], { flesh: 0.9, k: 0.02 }).cap("chest", [-0.02, 2.1, s * 0.05], [0.0, 2.06, s * 0.24], 0.05, 0.06, { flesh: 0.8, k: 0.025 }).cap("neck", [0.06, 2.06, s * 0.05], [0.34, 2.28, s * 0.03], 0.03, 0.022, { flesh: 1, k: 0.012 });
  for (let q = 0; q < 13; q++) { const t = q / 12, p = t < 0.62 ? mix([-0.12, 1.34, 0], [-0.13, 2.02, 0], t / 0.62) : mix([-0.08, 2.1, 0], [0.32, 2.36, 0], (t - 0.62) / 0.38), b = t < 0.3 ? "spine" : t < 0.65 ? "chest" : t < 0.85 ? "neck" : "neck2"; c.egg(b, p, [0.035, 0.026, 0.024], { k: 0.015, alt: 1 }); c.horn(b, p, [-1, t < 0.62 ? 0.35 : 1, 0], [0, -0.35, 0], 0.13 + 0.12 * Math.sin(t * 3.1), 0.015, { group: q % 2 ? 1 : 0, flat: 0.6 }); }
  c.cap("neck", [0.02, 2.08, 0], [0.3, 2.28, 0], 0.075, 0.05, { flesh: 0.6 }).cap("neck2", [0.3, 2.28, 0], [0.46, 2.38, 0], 0.05, 0.05, { flesh: 0.7 });
  // Head: a tall narrow hatchet of bone, split down the front, eyes stacked along the split
  c.egg("head", [0.5, 2.42, 0], [0.12, 0.115, 0.068], { part: 1, k: 0.03, alt: 1 }).cap("head", [0.5, 2.46, 0], [0.86, 2.32, 0], 0.062, 0.018, { part: 1, k: 0.03, alt: 1 }).cap("head", [0.45, 2.46, 0], [0.2, 2.62, 0], 0.06, 0.018, { part: 1, k: 0.04, alt: 1 });
  for (const [s] of SIDES) {
    c.egg("head", [0.56, 2.44, s * 0.05], [0.13, 0.024, 0.024], { part: 1, k: 0.012, alt: 1, turn: -0.4 }).egg("head", [0.48, 2.36, s * 0.052], [0.055, 0.06, 0.03], { part: 1, k: 0.015, flesh: 1 });
    for (let q = 0; q < 4; q++) c.ball("head", [0.56 + q * 0.05, 2.425 - q * 0.026, s * (0.058 - q * 0.008)], 0.0135 - q * 0.0015, { part: 1 });
    for (let q = 0; q < 9; q++) c.horn("head", [0.57 + q * 0.03, 2.365 - q * 0.0075, s * (0.036 - q * 0.0022)], [0.12, -1, 0], [-0.15, 0, 0], 0.05 + (q % 3) * 0.02, 0.0075, { part: 1, sides: 4, steps: 2 });
    for (let q = 0; q < 8; q++) c.horn("jaw", [0.58 + q * 0.03, 2.255 - q * 0.02, s * 0.03], [0.1, 1, 0], [-0.1, 0, 0], 0.045 + (q % 2) * 0.02, 0.007, { part: 1, sides: 4, steps: 2 });
    c.horn("head", [0.4, 2.5, s * 0.05], [-1, 0.7, s * 0.7], [0, -0.3, 0], 0.4, 0.022, { part: 1, group: 2, steps: 8 });
  }
  c.cap("jaw", [0.5, 2.3, 0], [0.8, 2.1, 0], 0.036, 0.014, { part: 1, k: 0.015, flesh: 0.6 });
  const arms = [];
  for (const [s, n] of SIDES) {
    const part = s < 0 ? 2 : 3, S = [0, 2.05, s * 0.25], E = [-0.2, 1.58, s * 0.46], H = [0.2, 1.36, s * 0.42];
    c.bone("arm" + n + "1", "chest", S).bone("arm" + n + "2", "arm" + n + "1", E).bone("hand" + n, "arm" + n + "2", H);
    c.egg("arm" + n + "1", [0, 2.05, s * 0.27], [0.085, 0.09, 0.075], { part, k: 0.03, flesh: 0.8 });
    c.limb("arm" + n + "1", S, E, 0.07, 0.045, { part, bellies: 3, flesh: 0.6, k: 0.015 }).limb("arm" + n + "2", E, H, 0.056, 0.036, { part, bellies: 4, flesh: 0.7, k: 0.013 });
    c.egg("hand" + n, H, [0.05, 0.05, 0.045], { part, k: 0.025, alt: 0.8 });
    // The forearm goes on as a scythe of its own bone
    c.rod("hand" + n, [H, [0.42, 1.36, s * 0.41]], 0.034, { r1: 0.04, part, kind: 1, sides: 7 });
    c.horn("hand" + n, [0.24, 1.37, s * 0.42], [1, 0.12, 0], [0.05, -0.62, 0], 1.35, 0.075, { part, flat: 0.22, sides: 8, steps: 12 });
    c.horn("hand" + n, [0.14, 1.36, s * 0.42], [-1, 0.2, s * 0.2], [0, 0.4, 0], 0.28, 0.03, { part, flat: 0.5 });
    for (let q = 0; q < 3; q++) c.horn("hand" + n, [0.36 + q * 0.13, 1.39 - q * 0.008, s * 0.415], [-0.4, 1, 0], [0.3, 0, 0], 0.08, 0.014, { part, flat: 0.4, steps: 3 });
    arms.push({ name: n, part, shoulder: S, elbow: E, hand: H, blade: 1.3 });
    c.tear(part, "chest", "arm" + n + "1", [-0.02, 2.02, s * 0.255], [-0.2, -0.6, s], 0.07);
  }
  const legs = [];
  for (const [s, n] of SIDES) legs.push(leg(c, "f" + n, "root", [[-0.05, 1.24, s * 0.12], [0.24, 0.84, s * 0.17], [-0.2, 0.42, s * 0.17], [0.0, 0.045, s * 0.17]], [0.105, 0.06, 0.036, 0.032], s < 0 ? 4 : 5, { flesh: 0.6 }));
  for (const l of legs) { claws(c, l.name + "3", l.toe, 3, 0.13, 0.03, l.part, 0.6); c.horn(l.name + "3", l.ankle, [-1, 0.2, 0], [0, 0.5, 0], 0.16, 0.022, { part: l.part }); c.tear(l.part, "root", l.name + "1", mix(l.hip, l.knee, 0.3), [0.3, -1, 0], 0.085); }
  c.tear(1, "neck2", "head", [0.4, 2.35, 0], [1, 0.5, 0], 0.055);
  // Rags of its own skin hanging from the ribs
  for (const [s] of SIDES) for (let q = 0; q < 3; q++) c.rod("chest", [[0.06 - q * 0.07, 1.66, s * 0.13], [0.05 - q * 0.07, 1.5, s * 0.145], [0.06 - q * 0.075, 1.36 + q * 0.05, s * 0.13]], 0.018, { r1: 0.004, kind: 5, sides: 5, group: 3 });
  return { clay: c, legs, arms, height: 1.28, layers: ["membrane", "bone", "muscle"], eye: [0.5, 1, 0.35], stride: 0.85 };
}

function crawler() {
  const c = new Clay(); c.lump = [0.008, 4];
  c.bone("root", null, [-0.1, 0.42, 0]).bone("rear", "root", [-0.42, 0.44, 0]).bone("sac", "rear", [-0.72, 0.5, 0]).bone("chest", "root", [0.24, 0.42, 0]).bone("head", "chest", [0.56, 0.38, 0]).bone("pinL", "head", [0.72, 0.34, -0.17]).bone("pinR", "head", [0.72, 0.34, 0.17]).bone("jaw", "head", [0.7, 0.32, 0]);
  // Belly of raw meat under a stack of plates
  c.egg("root", [-0.08, 0.36, 0], [0.36, 0.15, 0.32], { flesh: 1, k: 0.06 }).egg("rear", [-0.45, 0.38, 0], [0.28, 0.16, 0.28], { flesh: 1, k: 0.06 }).egg("chest", [0.28, 0.35, 0], [0.26, 0.15, 0.31], { flesh: 1, k: 0.06 });
  const plate = (bone, x, y, rx, ry, rz, tilt, part = 0) => c.egg(bone, [x, y, 0], [rx, ry, rz], { alt: 1, k: 0.012, turn: tilt, part });
  plate("chest", 0.34, 0.47, 0.25, 0.13, 0.47, 0.3), plate("chest", 0.14, 0.52, 0.2, 0.12, 0.45, 0.32), plate("root", -0.06, 0.55, 0.19, 0.12, 0.44, 0.33), plate("root", -0.25, 0.55, 0.18, 0.12, 0.42, 0.33), plate("rear", -0.42, 0.53, 0.17, 0.11, 0.38, 0.36);
  for (const [s] of SIDES) for (let q = 0; q < 5; q++) c.horn(q < 2 ? "chest" : q < 4 ? "root" : "rear", [0.3 - q * 0.19, 0.44 + (q > 0 ? 0.03 : 0), s * (0.44 - q * 0.012)], [-0.5, 0.1, s], [-0.5, 0.25, 0], 0.2, 0.045, { flat: 0.5, group: 0 });
  for (let q = 0; q < 6; q++) c.horn(q < 2 ? "chest" : q < 4 ? "root" : "rear", [0.26 - q * 0.15, 0.62 + 0.03 * Math.sin(q), (q % 2 ? 1 : -1) * 0.1], [-0.7, 1, 0], [-0.3, 0, 0], 0.16, 0.035, { group: 1 });
  // The bag of acid it carries, showing between ribs of shell
  c.egg("sac", [-0.74, 0.5, 0], [0.22, 0.2, 0.22], { k: 0.05, flesh: 0.6 });
  for (let q = 0; q < 9; q++) { const a = q * 2.4, r = 0.05 + (q % 3) * 0.018; c.ball("sac", [-0.76 - 0.13 * Math.cos(a) * 0.9, 0.55 + 0.12 * Math.sin(q * 1.3), Math.sin(a) * 0.17], r, { kind: 6 }); }
  for (let q = -1; q <= 1; q++) c.rod("sac", Array.from({ length: 8 }, (_, k) => { const a = -0.6 + k * 0.42; return [-0.72 - Math.cos(a) * 0.23 * (1 - Math.abs(q) * 0.25) + 0.05, 0.5 + Math.sin(a) * 0.225, q * 0.11]; }), 0.017, { kind: 1, sides: 5 });
  // Head: a shovel of shell, a round mouth, two pincers of iron-hard horn
  c.egg("head", [0.62, 0.45, 0], [0.2, 0.09, 0.3], { part: 1, alt: 1, k: 0.02, turn: -0.15 }).egg("head", [0.6, 0.36, 0], [0.16, 0.12, 0.2], { part: 1, flesh: 0.9, k: 0.05 });
  c.egg("head", [0.78, 0.32, 0], [0.1, 0.075, 0.075], { part: 1, cut: 1, k: 0.02 });
  for (let q = 0; q < 11; q++) { const a = (q / 11) * 6.283; c.horn("head", [0.745, 0.325 + Math.sin(a) * 0.075, Math.cos(a) * 0.08], [0.6, -Math.sin(a), -Math.cos(a)], [0, 0, 0], 0.075, 0.0125, { part: 1, sides: 4, steps: 2 }); }
  for (const [s, n] of SIDES) {
    for (let q = 0; q < 4; q++) c.ball("head", [0.735 - q * 0.03, 0.475 - (q % 2) * 0.035, s * (0.1 + q * 0.04)], 0.019 - q * 0.002, { part: 1 });
    c.cap("pin" + n, [0.66, 0.34, s * 0.2], [0.9, 0.33, s * 0.34], 0.07, 0.065, { part: 1, k: 0.02, alt: 0.9 });
    c.horn("pin" + n, [0.88, 0.33, s * 0.33], [1, 0, s * 0.45], [0, 0, -s * 0.95], 0.5, 0.062, { part: 1, flat: 0.75, steps: 9, sides: 8 });
    for (let q = 0; q < 4; q++) c.horn("pin" + n, [1.0 + q * 0.07, 0.33, s * (0.36 - q * 0.018)], [0.2, 0, -s], [0, 0, 0], 0.06, 0.016, { part: 1, sides: 4, steps: 2 });
  }
  const legs = [];
  [[0.32, 0.7], [-0.04, 0.14], [-0.4, -0.5]].forEach(([x, fx], row) => { for (const [s, n] of SIDES) legs.push(leg(c, "l" + row + n, row === 0 ? "chest" : row === 1 ? "root" : "rear", [[x, 0.38, s * 0.27], [x + (fx - x) * 0.5, 0.64, s * 0.58], [fx, 0.24, s * 0.8], [fx, 0.02, s * 0.86]], [0.07, 0.045, 0.034, 0.018], 4 + row * 2 + (s > 0 ? 1 : 0), { alt: 0.85, flesh: 0.1, flesh2: 0.1, bellies: 3, low: 2 })); });
  for (const l of legs) { const s = Math.sign(l.hip[2]); c.horn(l.name + "3", [l.toe[0], 0.09, l.toe[2]], [0, -1, s * 0.15], [0, 0, 0], 0.12, 0.022, { part: l.part, steps: 2 }); c.horn(l.name + "2", l.knee, [0, 0.8, s * 0.6], [0, 0, 0], 0.14, 0.024, { part: l.part, steps: 3 }); c.tear(l.part, l.name === "l0L" || l.name === "l0R" ? "chest" : l.name.startsWith("l1") ? "root" : "rear", l.name + "1", mix(l.hip, l.knee, 0.35), [0, 0.5, s], 0.06); }
  c.tear(1, "chest", "head", [0.48, 0.38, 0], [1, 0, 0], 0.15);
  return { clay: c, legs, height: 0.42, layers: ["chitin", "chitin", "mince"], eye: [0.9, 0.1, 0.05], stride: 0.42, vent: [0.4, 1, 0.12] };
}

function wretch() {
  const c = new Clay(); c.lump = [0.009, 5];
  c.bone("root", null, [-0.04, 0.9, 0]).bone("spine", "root", [-0.04, 1.06, 0]).bone("chest", "spine", [0.02, 1.3, 0]).bone("neck", "chest", [0.14, 1.5, 0]).bone("head", "neck", [0.27, 1.58, 0]).bone("jaw", "head", [0.3, 1.53, 0]);
  c.egg("root", [-0.04, 0.9, 0], [0.12, 0.11, 0.145], { flesh: 0.3, k: 0.05 }).egg("spine", [0.02, 1.08, 0], [0.12, 0.13, 0.13], { flesh: 0.5, k: 0.05 }).egg("chest", [0.03, 1.32, 0], [0.165, 0.18, 0.195], { flesh: 0.2, k: 0.05, turn: -0.3 }).egg("chest", [-0.1, 1.44, 0.03], [0.15, 0.14, 0.17], { k: 0.05, alt: 0.4 });
  for (const [s] of SIDES) c.egg("chest", [0.12, 1.38, s * 0.09], [0.07, 0.075, 0.095], { flesh: 0.7, k: 0.018 }).egg("chest", [-0.02, 1.48, s * 0.13], [0.1, 0.065, 0.1], { flesh: 0.6, k: 0.02 }).cap("spine", [0.09, 1.2, s * 0.045], [0.07, 0.98, s * 0.04], 0.04, 0.032, { flesh: 0.9, k: 0.012 }).cap("neck", [0.02, 1.47, s * 0.06], [0.24, 1.57, s * 0.04], 0.045, 0.034, { flesh: 0.9, k: 0.012 });
  for (let q = 0; q < 5; q++) for (const [s] of SIDES) { let last = null; for (let k = 0; k <= 4; k++) { const a = 0.4 + (k / 4) * 2.1, y = 1.38 - q * 0.05 - k * 0.012, p = [0.03 - Math.cos(a) * 0.15 + 0.01, y, s * Math.sin(a) * 0.185]; if (last) c.cap("chest", last, p, 0.0125, 0.011, { k: 0.012, flesh: 0.5 }); last = p; } }
  // Head: a bag of skin drawn tight, one great sideways grin of needles, eyes that never matched
  c.cap("neck", [0.08, 1.46, 0], [0.26, 1.58, 0], 0.075, 0.062, { flesh: 0.5 });
  c.egg("head", [0.3, 1.66, 0], [0.13, 0.125, 0.105], { part: 1, k: 0.04 }).egg("head", [0.2, 1.72, 0.02], [0.1, 0.09, 0.085], { part: 1, k: 0.04 }).egg("head", [0.38, 1.6, 0], [0.075, 0.05, 0.08], { part: 1, k: 0.03, flesh: 0.5 });
  c.cap("jaw", [0.28, 1.5, -0.05], [0.4, 1.47, 0], 0.045, 0.04, { part: 1, k: 0.02, flesh: 0.6 }).cap("jaw", [0.28, 1.5, 0.05], [0.4, 1.47, 0], 0.045, 0.04, { part: 1, k: 0.02, flesh: 0.6 });
  for (let q = 0; q < 15; q++) { const a = (q / 14 - 0.5) * 2.7, x = 0.335 + Math.cos(a) * 0.085, z = Math.sin(a) * 0.082; c.horn("head", [x, 1.565, z], [0.25, -1, 0], [0, 0, 0], 0.04 + (q % 3) * 0.018, 0.0072, { part: 1, sides: 4, steps: 2 }); if (q % 2) c.horn("jaw", [x - 0.01, 1.5, z * 0.8], [0.2, 1, 0], [0, 0, 0], 0.045 + (q % 4) * 0.01, 0.0072, { part: 1, sides: 4, steps: 2 }); }
  for (const [x, y, z, r] of [[0.405, 1.68, 0.045, 0.024], [0.4, 1.665, -0.055, 0.015], [0.38, 1.725, -0.04, 0.012], [0.36, 1.735, 0.06, 0.01]]) c.egg("head", [x - 0.008, y, z], [r * 1.5, r * 1.5, r * 1.5], { part: 1, k: 0.012, flesh: 0.9 }), c.ball("head", [x + r * 0.55, y, z], r, { part: 1 });
  c.rod("head", [[0.34, 1.76, -0.1], [0.37, 1.72, -0.095], [0.2, 1.83, 0.0], [0.3, 1.77, 0.09], [0.33, 1.7, 0.105]], 0.006, { part: 1, group: 3, sides: 4 });
  const arms = [];
  for (const [s, n] of SIDES) {
    const part = s < 0 ? 2 : 3, big = s > 0 ? 1.25 : 1, S = [0.01, 1.44, s * 0.2], E = [-0.1, 1.16, s * 0.3], H = [0.14, 0.98, s * 0.28];
    c.bone("arm" + n + "1", "chest", S).bone("arm" + n + "2", "arm" + n + "1", E).bone("hand" + n, "arm" + n + "2", H);
    c.egg("arm" + n + "1", [0.01, 1.44, s * 0.215], [0.075 * big, 0.08 * big, 0.07 * big], { part, k: 0.025, flesh: 0.6 });
    c.limb("arm" + n + "1", S, E, 0.062 * big, 0.042 * big, { part, bellies: 3, flesh: 0.6, k: 0.013 }).limb("arm" + n + "2", E, H, 0.054 * big, 0.033 * big, { part, bellies: 4, flesh: 0.5, k: 0.012 });
    c.egg("hand" + n, [0.18, 0.96, s * 0.28], [0.05, 0.036, 0.04], { part, k: 0.02 });
    for (let q = 0; q < 4; q++) { const z = s * 0.28 + (q - 1.5) * 0.022; c.cap("hand" + n, [0.2, 0.955, z], [0.255, 0.93, z], 0.014, 0.012, { part, k: 0.01 }).cap("hand" + n, [0.255, 0.93, z], [0.25, 0.89, z], 0.012, 0.01, { part, k: 0.01, flesh: 0.5 }); c.horn("hand" + n, [0.252, 0.9, z], [0.1, -1, 0], [-0.5, 0, 0], 0.055, 0.009, { part, sides: 4, steps: 3 }); }
    c.cap("hand" + n, [0.18, 0.96, s * 0.25], [0.225, 0.925, s * 0.238], 0.014, 0.012, { part, k: 0.01 });
    if (s > 0) c.rod("arm" + n + "2", [mix(E, H, 0.55), mix(E, H, 0.85)], 0.058, { part, sides: 10 }).rod("arm" + n + "1", [mix(S, E, 0.3), mix(S, E, 0.42)], 0.088, { part, sides: 10 });
    arms.push({ name: n, part, shoulder: S, elbow: E, hand: H });
    c.tear(part, "chest", "arm" + n + "1", [0, 1.42, s * 0.2], [-0.2, -0.5, s], 0.062);
  }
  const legs = [];
  for (const [s, n] of SIDES) legs.push(leg(c, "f" + n, "root", [[-0.04, 0.88, s * 0.095], [0.13, 0.55, s * 0.13], [-0.13, 0.26, s * 0.13], [0.03, 0.035, s * 0.13]], [0.092, 0.055, 0.034, 0.028], s < 0 ? 4 : 5, { flesh: 0.45, k: 0.016 }));
  for (const l of legs) { claws(c, l.name + "3", l.toe, 3, 0.06, 0.026, l.part, 0.6); c.tear(l.part, "root", l.name + "1", mix(l.hip, l.knee, 0.3), [0.2, -1, 0], 0.075); }
  c.tear(1, "neck", "head", [0.2, 1.55, 0], [0.8, 0.5, 0], 0.062);
  // A harness of iron and hooks through the back
  c.rod("chest", Array.from({ length: 15 }, (_, k) => { const a = k * 0.449; return [-0.02 - Math.cos(a) * 0.185, 1.36 + Math.sin(a) * 0.04, Math.sin(a) * 0.205]; }), 0.014, { group: 1, sides: 5 });
  for (const [s] of SIDES) { c.horn("chest", [-0.2, 1.5, s * 0.1], [-0.6, 1, s * 0.3], [0.7, 0.1, 0], 0.3, 0.016, { kind: 2, group: 1, steps: 8 }); c.horn("chest", [-0.19, 1.38, s * 0.12], [-1, 0.3, s * 0.5], [0.3, 0.8, 0], 0.2, 0.014, { kind: 2, group: 2, steps: 7 }); }
  for (let q = 0; q < 8; q++) c.egg(q < 3 ? "spine" : "chest", [-0.13 - 0.09 * Math.sin(q * 0.45), 0.99 + q * 0.07, 0.01], [0.02, 0.026, 0.02], { k: 0.012, alt: 0.9 });
  return { clay: c, legs, arms, height: 0.9, layers: ["membrane", "hide", "muscle"], eye: [1, 0.85, 0.3], stride: 0.6 };
}

const MAKERS = { hound, brute, stalker, crawler, wretch };
const CELL = { hound: 0.017, brute: 0.034, stalker: 0.0155, crawler: 0.018, wretch: 0.0135 };

/** The bones and rig alone, cheap, for the page. */
export function rig(name) {
  const { clay, ...rest } = MAKERS[name]();
  return { name, bones: clay.bones, ...rest };
}
/** The skins, from near to far. `rough` above 1 makes them lighter to draw. */
export function sculpt(name, rough = 1, soft = false) {
  const made = MAKERS[name](), plush = soft ? toy(name, made) : null, clay = plush ?? made.clay, cell = (plush ? TOY_CELL : CELL)[name] * rough;
  return [skin(clay, cell, 1), skin(clay, cell * 2.1, 0.7), skin(clay, cell * 4.2, 0.4)];
}
