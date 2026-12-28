// The moving machines, the weapons and the small things that lie about. Built in the worker.
import { dice, L, Mesh, noise } from "./mesh.js";
import { softKit } from "./soft.js";

const T = Math.PI * 2;

const maker = (out) => (name, f) => { const m = new Mesh(512); f(m, dice(name.length * 77 + name.charCodeAt(0))); out[name] = m.done(); };
/** The gentle stand-ins. What has none keeps its own shape and only changes its cloth. */
export function buildSoftKit(grinder) { const out = {}; softKit(maker(out), grinder); return out; }

export function buildKit(grinder) {
  const out = {}, make = maker(out);
  for (const name of ["bloom", "lily"]) make(name, (m) => m.box(0, -0.2, 0, 0.001, 0.001, 0.001, L.iron)); // only the gentle view has something here

  // Half a door, 1 m wide: closes toward +x with teeth that lock into the other half.
  make("door", (m) => {
    m.box(-0.5, 1.7, 0, 1, 3.4, 0.36, L.iron, { bevel: 0.05, low: 0.6 });
    for (const y of [0.45, 1.7, 2.95]) m.box(-0.52, y, 0, 0.9, 0.3, 0.48, L.rust, { bevel: 0.05 });
    for (const z of [0.2, -0.2]) {
      m.box(-0.5, 1.07, z, 0.62, 0.72, 0.06, L.rust, { bevel: 0.03 });
      m.box(-0.5, 2.33, z, 0.62, 0.72, 0.06, L.rust, { bevel: 0.03 });
    }
    for (let k = 0; k < 8; k++) m.horn([-0.03, 0.22 + k * 0.42, 0], [1, 0, 0], [0, 0, 0], 0.3, 0.13, L.iron, { sides: 4, steps: 2 });
  });
  make("lift", (m) => {
    m.box(1, -0.14, 1, 1.96, 0.28, 1.96, L.tread, { bevel: 0.05 });
    m.box(1, -0.3, 1, 1.6, 0.2, 1.6, L.rust, { bevel: 0.05 });
    for (const a of [0.1, 1.9]) for (const b of [0.1, 1.9]) m.box(a, 0.03, b, 0.2, 0.06, 0.2, L.rust, { bevel: 0.02 });
    m.tube([[1, -0.3, 1], [1, -9, 1]], 0.22, L.iron, { sides: 12 });
    for (const [x, z, sx, sz] of [[1, 0.06, 1.9, 0.06], [1, 1.94, 1.9, 0.06], [0.06, 1, 0.06, 1.9], [1.94, 1, 0.06, 1.9]]) m.box(x, 0.012, z, sx, 0.03, sz, L.copper, { bevel: 0.01 });
  });
  // The face of a crusher, one tile, its spikes pointing down; y 0 is the face.
  make("crusher", (m, r) => {
    m.box(0, 0.55, 0, 1.94, 1.1, 1.94, L.iron, { bevel: 0.08 });
    m.box(0, 0.2, 0, 1.98, 0.3, 1.98, L.rust, { bevel: 0.05 });
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) m.lathe([[0, -0.3, L.iron], [0.05, -0.2, L.iron], [0.17, 0.05, L.rust]], { sides: 4, cx: -0.72 + a * 0.48, cz: -0.72 + b * 0.48 });
    m.tube([[0, 1.05, 0], [0, 9, 0]], 0.42, L.iron, { sides: 14 });
    for (const [x, z] of [[-0.7, -0.7], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7]]) m.tube([[x, 1.05, z], [x, 9, z]], 0.1, L.rust, { sides: 7 });
    for (let k = 0; k < 6; k++) m.box((r() - 0.5) * 1.5, -0.03, (r() - 0.5) * 1.5, 0.3 + r() * 0.3, 0.06, 0.25, L.mince, { bevel: 0.03, turn: r() * 6 });
  });
  make("saw", (m) => {
    // Standing blade in the x-y plane, 0.95 m to the tooth
    const n = 22;
    for (const s of [1, -1]) {
      const c = m.v(0, 0, 0.035 * s, 0, 0, s, 0, 0, L.iron), rim = [];
      for (let k = 0; k <= n * 2; k++) {
        const a = (k / (n * 2)) * T, R = k % 2 ? 0.95 : 0.78;
        rim.push(m.v(Math.cos(a + (k % 2 ? 0.09 : 0)) * R, Math.sin(a + (k % 2 ? 0.09 : 0)) * R, 0.006 * s, 0, 0, s, Math.cos(a) * R, Math.sin(a) * R, L.iron, 1));
      }
      for (let k = 0; k < n * 2; k++) s > 0 ? m.tri(c, rim[k], rim[k + 1]) : m.tri(c, rim[k + 1], rim[k]);
    }
    m.at(0, 0, 0, [1, 0, 0], [0, 0, 1], [0, -1, 0]);
    m.lathe([[0, -0.16, L.rust], [0.17, -0.14, L.rust], [0.2, 0, L.rust], [0.17, 0.14, L.rust], [0, 0.16, L.rust]], { sides: 10 });
  });
  make("sawcart", (m) => {
    m.box(0, 0.06, 0, 1.5, 0.12, 0.6, L.rust, { bevel: 0.03 });
    for (const s of [-1, 1]) m.box(0, 0.3, s * 0.22, 0.5, 0.5, 0.1, L.iron, { bevel: 0.03 });
  });
  make("slot", (m) => {
    m.box(1, 0.015, 0.78, 2, 0.05, 0.1, L.rust, { bevel: 0.015 });
    m.box(1, 0.015, 1.22, 2, 0.05, 0.1, L.rust, { bevel: 0.015 });
    m.box(1, -0.02, 1, 2, 0.06, 0.36, L.mince, { bevel: 0.01, ao: 0.35 });
  });
  make("spikes", (m, r) => {
    for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) {
      const x = 0.25 + a * 0.375, z = 0.25 + b * 0.375;
      m.lathe([[0.07, 0, L.rust], [0.055, 0.08, L.iron], [0.03, 0.4, L.iron], [0, 0.6 + r() * 0.1, L.iron]], { sides: 6, cx: x, cz: z });
    }
    m.box(1, 0, 1, 1.9, 0.05, 1.9, L.rust, { bevel: 0.02, ao: 0.6 });
  });
  make("fan", (m) => {
    // Faces +z, radius 1
    m.at(0, 0, 0, [1, 0, 0], [0, 0, 1], [0, -1, 0]);
    m.lathe([[0, 0.14, L.rust], [0.16, 0.1, L.rust], [0.2, -0.05, L.rust]].reverse(), { sides: 10 });
    m.at(0, 0, 0);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * T, c = Math.cos(a), s = Math.sin(a);
      m.at(0, 0, 0, [c, s, 0], [-s, c, 0], [0, 0, 1]);
      for (const f of [1, -1]) {
        const g = (x, y) => [x, y, y * 0.25 + f * 0.008];
        const q = [g(0.15, -0.09), g(0.92, -0.26), g(0.92, 0.2), g(0.15, 0.09)].map((p) => m.v(...p, 0, -0.24 * f, 0.97 * f, p[0], p[1], L.iron));
        f > 0 ? m.quad(...q) : m.quad(q[3], q[2], q[1], q[0]);
      }
    }
  });
  make("fanframe", (m) => {
    m.at(0, 0, 0, [1, 0, 0], [0, 0, 1], [0, -1, 0]);
    m.lathe([[1.0, -0.12, L.iron], [1.0, 0.12, L.rust], [1.05, 0.17, L.rust], [1.17, 0.17, L.rust], [1.22, 0.1, L.rust], [1.22, -0.12, L.rust]].reverse(), { sides: 24 });
    m.pal = 0;
    m.lathe([[1.0, -0.115, L.brick, 1], [0, -0.115, L.brick, 1]].reverse(), { sides: 20, glow: 0.75 });
    m.at(0, 0, 0);
    for (const y of [-0.5, 0, 0.5]) m.box(0, y, 0.2, 2.1 * Math.sqrt(1 - y * y * 0.8), 0.045, 0.045, L.iron, { bevel: 0.01 });
  });
  make("gear", (m) => {
    const n = 14, R = 1;
    m.at(0, 0, 0, [1, 0, 0], [0, 0, 1], [0, -1, 0]);
    m.lathe([[0.94, -0.08, L.rust], [0.94, 0.12, L.iron], [0.72, 0.12, L.iron], [0.68, 0.04, L.rust], [0.3, 0.04, L.rust], [0.26, 0.16, L.iron], [0.1, 0.18, L.iron], [0, 0.18, L.iron]], { sides: 28 });
    m.at(0, 0, 0);
    for (let k = 0; k < n; k++) { const a = (k / n) * T; m.box(Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0.02, 0.2, 0.2, 0.2, L.iron, { bevel: 0.03 }); }
    for (let k = 0; k < 5; k++) { const a = (k / 5) * T; m.at(0, 0, 0, [Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0], [0, 0, 1]); m.box(0.48, 0, 0.08, 0.5, 0.12, 0.1, L.iron, { bevel: 0.02 }); }
  });

  // ---- the Grinder: rings of blades that turn against each other, sinking to the fire ----
  if (grinder) {
    const R = grinder.R;
    const ring = (name, r0, r1, y0, y1, teeth, lean, big) => make(name, (m, r) => {
      m.lathe([[r1, y1 - 0.5, L.rust, 0, 0.4], [r1 * 0.99, y1 - 0.05, L.iron], [r1 * 0.96, y1 + 0.05, L.iron], [(r0 + r1) / 2, (y0 + y1) / 2 + 0.05, L.machine], [r0 * 1.02, y0 + 0.03, L.iron, 0, 0.8], [r0, y0 - 0.1, L.rust, 0, 0.5], [r0, y0 - 1.1, L.rust, 0, 0.3]].reverse(), { sides: 48 });
      for (let k = 0; k < teeth; k++) {
        const a = (k / teeth) * T, c = Math.cos(a), s = Math.sin(a);
        m.at(0, 0, 0, [c, 0, s], [0, 1, 0], [-s, 0, c]);
        const w = (r1 - r0) * 0.95;
        // A curved ploughing blade across the ring
        m.sheet(8, 2, (u, v) => {
          const x = r1 - 0.12 - u * w, y = y1 + (y0 - y1) * u, t = Math.sin(Math.min(1, u * 1.1 + 0.05) * 3.0);
          return [x, y + v * (0.12 + big * t), lean * u * u * 1.6 + v * v * lean * 0.55 * t];
        }, L.iron, { su: w, sv: big });
        m.sheet(8, 2, (q, v) => {
          const u = 1 - q, x = r1 - 0.12 - u * w, y = y1 + (y0 - y1) * u, t = Math.sin(Math.min(1, u * 1.1 + 0.05) * 3.0);
          return [x, y + v * (0.12 + big * t), lean * u * u * 1.6 + v * v * lean * 0.55 * t - 0.09 * (1 - v)];
        }, L.iron, { su: w, sv: big });
        // Fangs as long as a leg, hooked in toward the middle
        m.at(0, 0, 0);
        { const f = a + 0.5 * (T / teeth), rr = r1 - 0.45; m.horn([Math.cos(f) * rr, y1 - 0.25, Math.sin(f) * rr], [-Math.cos(f) * 0.15, 1, -Math.sin(f) * 0.15], [-Math.cos(f) * 1.0, -0.15, -Math.sin(f) * 1.0], big * 2.6, big * 0.36, L.bone, { sides: 8, steps: 8 }); m.lathe([[big * 0.62, -0.1, L.iron], [big * 0.55, 0.12, L.iron], [big * 0.36, 0.2, L.iron]], { sides: 8, cx: Math.cos(f) * rr, cy: y1 - 0.2, cz: Math.sin(f) * rr }); }
        // Teeth on the ring between the blades
        for (let q = 0; q < 3; q++) {
          const b = a + ((q + 1) / 4) * (T / teeth), t = r() * 0.6 + 0.2, rr = r1 - t * (r1 - r0);
          m.at(0, 0, 0);
          m.horn([Math.cos(b) * rr, y1 + (y0 - y1) * t, Math.sin(b) * rr], [-Math.cos(b) * 0.4 - Math.sin(b) * lean, 1.1, -Math.sin(b) * 0.4 + Math.cos(b) * lean], [0, 0, 0], big * 0.95, big * 0.2, r() < 0.45 ? L.bone : L.iron, { sides: 5, steps: 3 });
        }
        if (r() < 0.6) {
          const rr = r0 + r() * (r1 - r0);
          m.at(0, 0, 0);
          const yy = y0 + ((rr - r0) / (r1 - r0)) * (y1 - y0);
          m.lathe([[0.5, -0.1, L.mince, 0, 0.6], [0.4, 0.12, L.mince], [0.14, 0.24, L.mince], [0, 0.24, L.mince]], { sides: 7, cx: Math.cos(a + 0.2) * rr, cy: yy, cz: Math.sin(a + 0.2) * rr });
        }
      }
    });
    ring("ring0", R * 0.66, R, -0.75, -0.15, 13, 0.9, 0.55);
    ring("ring1", R * 0.4, R * 0.65, -2.1, -1.0, 10, -0.8, 0.62);
    ring("ring2", R * 0.17, R * 0.39, -3.7, -2.4, 7, 0.6, 0.6);
    make("throat", (m) => {
      m.pal = 1;
      m.lathe([[R * 0.99, -4.4, L.brick, 0.25], [R * 0.6, -5.2, L.brick, 0.8], [R * 0.2, -6, L.brick, 1], [0, -6.1, L.brick, 1]].reverse(), { sides: 32, glow: 1 });
      m.lathe([[R * 0.94, -2.5, L.brick, 0.1], [R * 0.99, -4.4, L.brick, 0.25]].reverse(), { sides: 32 });
    });
    // The worm that feeds it, hanging from the roof
    make("worm", (m) => {
      const H = 13, core = Math.min(0.7, R * 0.1), wide = Math.min(1.75, R * 0.27), turns = 5.5, N = 110;
      m.tube([[0, -3.6, 0], [0, -2.6, 0], [0, 4, 0], [0, H, 0]], (t) => core * Math.min(1, 0.15 + t * 7), L.iron, { sides: 14 });
      const id = [];
      for (let k = 0; k <= N; k++) {
        const t = k / N, a = t * turns * T, y = -3.2 + t * (H + 1), w = wide * Math.min(1, 0.35 + t * 2.6), c = Math.cos(a), s = Math.sin(a);
        const slope = 0.42, row = [];
        for (const [r, up, ny, ao] of [[core * 0.9, 0.09, 1, 0.5], [w * 0.92, 0.07, 1, 1], [w, 0, 0.1, 1], [w * 0.92, -0.07, -1, 0.8], [core * 0.9, -0.09, -1, 0.35]]) {
          const l = Math.hypot(1, slope);
          row.push(m.v(c * r, y + up, s * r, (ny * s * slope) / l + (up ? 0 : c), ny / l, (-ny * c * slope) / l + (up ? 0 : s), a * r * 0.6, r, L.iron, ao));
        }
        id.push(row);
      }
      for (let k = 0; k < N; k++) for (let q = 0; q < 4; q++) m.quad(id[k][q], id[k + 1][q], id[k + 1][q + 1], id[k][q + 1]);
    });
  }

  // ---- weapons: the grip at 0, pointing along +x, up is +y ----
  const grip = (m, layer = L.hide) => m.tube([[-0.02, 0.05, 0], [-0.05, -0.06, 0], [-0.09, -0.17, 0]], 0.034, layer, { sides: 7, cap: true });
  make("cleaver", (m) => {
    m.tube([[-0.22, 0, 0], [0.05, 0.005, 0], [0.26, 0, 0]], 0.03, L.hide, { sides: 8, cap: true });
    m.lathe([[0.045, 0, L.iron], [0.045, 0.05, L.iron]], { sides: 8, cx: -0.24, cy: -0.02 });
    // Blade: heavy, notched, sharpened along the bottom
    const top = (x) => 0.13 + 0.05 * Math.sin(x * 3), bottom = (x) => -0.2 - 0.09 * Math.sin((x - 0.25) * 4) - 0.02 * Math.abs(Math.sin(x * 24)) ;
    for (const s of [1, -1]) m.sheet(12, 3, (u, v) => { const q = s > 0 ? u : 1 - u, x = 0.24 + q * 0.62; return [x, bottom(x) + (top(x) - bottom(x)) * v, s * 0.022 * Math.min(1, v * 3)]; }, (u, v) => (v < 0.4 ? L.iron : L.rust), { su: 0.6, sv: 0.4 });
    m.box(0.55, 0.15, 0, 0.62, 0.05, 0.05, L.iron, { bevel: 0.012 });
    for (const x of [0.36, 0.5, 0.64]) m.lathe([[0.018, -0.03, L.rust], [0.018, 0.03, L.rust]], { sides: 6, cx: x, cy: 0.05 });
  });
  make("nailgun", (m) => {
    grip(m);
    m.box(0.14, 0.12, 0, 0.42, 0.17, 0.13, L.iron, { bevel: 0.03 });
    m.box(0.02, 0.23, 0, 0.2, 0.08, 0.09, L.rust, { bevel: 0.02 });
    m.tube([[0.3, 0.14, 0], [0.66, 0.14, 0]], 0.032, L.iron, { sides: 8, cap: true });
    m.tube([[0.3, 0.08, 0], [0.55, 0.08, 0]], 0.022, L.copper, { sides: 7, cap: true });
    m.tube([[0.58, 0.14, 0], [0.66, 0.14, 0]], 0.05, L.rust, { sides: 8, cap: true });
    m.at(0.16, 0.0, 0, [1, 0, 0], [0, 0, 1], [0, -1, 0]);
    m.lathe([[0, -0.07, L.copper], [0.14, -0.06, L.copper], [0.15, 0, L.rust], [0.14, 0.06, L.copper], [0, 0.07, L.copper]], { sides: 14 });
    m.at(0, 0, 0);
    m.tube([[-0.05, 0.16, 0.05], [-0.2, 0.1, 0.1], [-0.12, 0.0, 0.09], [0.06, -0.02, 0.06]], 0.018, L.hide, { sides: 5 });
  });
  make("scatter", (m) => {
    grip(m);
    m.box(0.08, 0.1, 0, 0.3, 0.16, 0.15, L.rust, { bevel: 0.03 });
    for (const [y, z] of [[0.15, 0.045], [0.15, -0.045], [0.07, 0.045], [0.07, -0.045]]) m.tube([[0.2, y, z], [0.62, y, z], [0.68, y * 1.05, z * 1.35]], (t) => 0.04 + (t > 0.9 ? 0.018 : 0), L.iron, { sides: 9, cap: true });
    for (const x of [0.32, 0.52]) m.box(x, 0.11, 0, 0.05, 0.2, 0.21, L.copper, { bevel: 0.02 });
    m.box(0.4, 0.01, 0, 0.2, 0.05, 0.1, L.hide, { bevel: 0.02 });
  });
  make("lance", (m) => {
    grip(m);
    m.box(0.02, 0.1, 0, 0.5, 0.15, 0.14, L.iron, { bevel: 0.03 });
    m.tube([[0.2, 0.12, 0], [1.25, 0.12, 0]], 0.028, L.iron, { sides: 7, cap: true });
    m.pal = 4;
    for (let k = 0; k < 6; k++) m.lathe([[0.03, -0.02, L.copper], [0.075 - k * 0.005, -0.012, L.copper], [0.075 - k * 0.005, 0.012, L.copper], [0.03, 0.02, L.copper]], { sides: 10, cx: 0 });
    for (let k = 0; k < 6; k++) { m.at(0.36 + k * 0.13, 0.12, 0, [0, 1, 0], [1, 0, 0], [0, 0, -1]); m.lathe([[0.03, -0.022, L.copper], [0.08 - k * 0.006, -0.014, L.copper], [0.08 - k * 0.006, 0.014, L.copper], [0.03, 0.022, L.copper]], { sides: 10 }); }
    m.at(0, 0, 0);
    m.box(0.02, 0.2, 0, 0.24, 0.05, 0.05, L.tile, { glow: 0.9, bevel: 0.015 });
    m.pal = 0;
    m.horn([1.24, 0.12, 0], [1, 0, 0], [0, 0, 0], 0.3, 0.03, L.iron, { sides: 4, steps: 2 });
  });
  make("mortar", (m) => {
    grip(m);
    m.tube([[-0.12, 0.14, 0], [-0.1, 0.14, 0], [0.42, 0.2, 0], [0.5, 0.21, 0]], (t) => 0.105 + (t > 0.85 ? 0.035 : 0) + (t < 0.1 ? -0.02 : 0), L.iron, { sides: 14, cap: true });
    for (const t of [0.02, 0.24]) m.tube([[t, 0.153 + t * 0.1, 0], [t + 0.05, 0.158 + t * 0.1, 0]], 0.125, L.rust, { sides: 14, cap: true });
    m.pal = 1;
    m.lathe([[0.07, 0, L.brick, 1], [0, 0.01, L.brick, 1]], { sides: 8, cx: 0.1, cy: 0.3, glow: 0.8 });
    m.pal = 0;
    m.box(0.12, 0.03, 0, 0.2, 0.08, 0.08, L.copper, { bevel: 0.02 });
  });
  make("ammo", (m) => {
    m.box(0, 0.14, 0, 0.44, 0.28, 0.28, L.rust, { bevel: 0.03 });
    m.box(0, 0.29, 0, 0.47, 0.05, 0.31, L.iron, { bevel: 0.015 });
    m.pal = 0;
    m.box(0, 0.16, 0.145, 0.2, 0.05, 0.015, L.tile, { glow: 0.9, bevel: 0.004 });
    m.box(0, 0.16, -0.145, 0.2, 0.05, 0.015, L.tile, { glow: 0.9, bevel: 0.004 });
    for (let k = 0; k < 4; k++) m.tube([[-0.14 + k * 0.09, 0.3, 0], [-0.14 + k * 0.09, 0.42, 0]], (t) => 0.026 * (1 - t * 0.8), L.copper, { sides: 6 });
  });
  make("marrow", (m) => {
    // A split thigh bone, its marrow glowing
    m.tube([[-0.3, 0.12, 0], [-0.22, 0.12, 0], [-0.08, 0.1, 0], [0.08, 0.1, 0], [0.22, 0.12, 0], [0.3, 0.12, 0]], (t) => 0.06 + 0.07 * Math.abs(t * 2 - 1) ** 3, L.bone, { sides: 10, cap: true });
    m.pal = 5;
    m.tube([[-0.2, 0.17, 0], [0, 0.155, 0], [0.2, 0.17, 0]], 0.035, L.membrane, { sides: 6, glow: 1 });
  });
  make("splice", (m) => {
    // A jar with something growing in it
    m.lathe([[0.17, 0, L.iron], [0.18, 0.07, L.iron], [0.14, 0.09, L.iron]], { sides: 12 });
    m.lathe([[0.14, 0.42, L.iron], [0.17, 0.44, L.iron], [0.15, 0.52, L.rust], [0, 0.54, L.rust]], { sides: 12 });
    m.pal = 6;
    m.lathe([[0.13, 0.08, L.membrane, 1], [0.15, 0.25, L.membrane, 1], [0.13, 0.43, L.membrane, 1]], { sides: 12, glow: 0.55 });
    m.pal = 0;
    for (let k = 0; k < 4; k++) { const a = (k / 4) * T; m.box(Math.cos(a) * 0.16, 0.26, Math.sin(a) * 0.16, 0.025, 0.36, 0.025, L.iron, { bevel: 0.006 }); }
  });
  make("switch", (m) => {
    m.box(0, 0.45, 0, 0.42, 0.9, 0.34, L.iron, { bevel: 0.05, low: 0.6 });
    m.box(0, 0.93, 0, 0.5, 0.08, 0.42, L.rust, { bevel: 0.02 });
    m.tube([[0, 0.95, 0], [0.16, 1.28, 0]], 0.028, L.iron, { sides: 7 });
    m.pal = 3;
    m.lathe([[0, -0.07, L.tile, 1], [0.065, -0.03, L.tile, 1], [0.065, 0.03, L.tile, 1], [0, 0.07, L.tile, 1]], { sides: 9, cx: 0.17, cy: 1.32, glow: 0.8 });
  });
  // Loose meat, three kinds, and a bare bone
  for (let q = 0; q < 3; q++) make("gib" + q, (m, r) => {
    const s = 7 + q * 13;
    m.sheet(10, 7, (u, v) => {
      const a = -u * T, e = (v - 0.5) * 3.1, R = 0.5 * (1 + 0.5 * noise(Math.cos(a) * 1.5 + s, v * 3, Math.sin(a) * 1.5));
      return [Math.cos(a) * Math.cos(e) * R * (1.5 - q * 0.3), Math.sin(e) * R * 0.8, Math.sin(a) * Math.cos(e) * R];
    }, [L.muscle, L.mince, L.flesh][q], { su: 1, sv: 0.8 });
    if (q !== 1) m.tube([[-0.5, 0.05, 0.1], [0, 0.12, 0.02], [0.85, 0.05, -0.05]], (t) => 0.1 + 0.05 * Math.abs(2 * t - 1), L.bone, { sides: 6, cap: true });
  });
  make("bonebit", (m) => m.tube([[-0.5, 0, 0], [-0.4, 0.02, 0], [0, 0.05, 0], [0.4, 0.02, 0], [0.5, 0, 0]], (t) => 0.09 + 0.09 * Math.abs(2 * t - 1) ** 4, L.bone, { sides: 6, cap: true }));
  return out;
}
