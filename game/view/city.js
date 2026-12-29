// Builds the place from the map: walls, floors, ceilings, lamps and all the dressing. No three.js here;
// this runs in a worker. In the display x goes right, y is UP and z goes down the map.
import { dice, hash, L, Mesh, noise } from "./mesh.js";
import { softDress } from "./soft.js";

export const TILE = 2;
export const CHUNK = 8; // tiles along a side of one drawn piece

/** Glow colours, by number, as linear light. The bytes in the mesh name one of these. */
export const GLOWS = [
  [1.0, 0.52, 0.16], // 0 amber lamp
  [1.0, 0.27, 0.05], // 1 furnace
  [0.36, 1.0, 0.12], // 2 acid
  [1.0, 0.07, 0.05], // 3 blood red
  [0.35, 0.8, 1.0], //  4 cold
  [1.0, 0.74, 0.42], // 5 tallow
  [0.1, 0.9, 0.75], //  6 teal
  [1.0, 0.9, 0.75], //  7 white hot
];

/** What each glow throws on the walls: paler than the lamp itself looks, so that colours survive. */
export const THROWS = [[1, 0.66, 0.34], [1, 0.47, 0.17], [0.5, 0.95, 0.3], [1, 0.4, 0.3], [0.55, 0.82, 1], [1, 0.8, 0.55], [0.35, 0.85, 0.8], [1, 0.9, 0.76]];

const THEMES = {
  iron: { low: [L.iron, L.machine, L.rust], up: [L.machine, L.iron, L.iron], trim: L.rust, floor: [L.tread, L.iron, L.slab], ceil: L.machine, lamps: [0, 6, 0], power: 1, fog: 0.8 },
  flesh: { low: [L.flesh, L.flesh, L.membrane], up: [L.flesh, L.membrane, L.flesh], trim: L.bone, floor: [L.membrane, L.mince, L.membrane], ceil: L.flesh, lamps: [5, 6, 5, 3], power: 1.15, fog: 0.8, soft: 1 },
  furnace: { low: [L.brick, L.brick, L.iron], up: [L.brick, L.brick, L.machine], trim: L.iron, floor: [L.slab, L.tread, L.slab], ceil: L.brick, lamps: [1, 0, 7], power: 1.25, fog: 1.1 },
  acid: { low: [L.copper, L.tile, L.copper], up: [L.copper, L.machine, L.copper], trim: L.iron, floor: [L.slab, L.tread, L.copper], ceil: L.machine, lamps: [7, 6, 2], power: 0.8, fog: 1.3 },
  bone: { low: [L.bone, L.bone, L.slab], up: [L.bone, L.slab, L.bone], trim: L.bone, floor: [L.slab, L.bone, L.slab], ceil: L.slab, lamps: [5, 5, 6], power: 1, fog: 0.8 },
  cold: { low: [L.tile, L.tile, L.iron], up: [L.tile, L.machine, L.tile], trim: L.iron, floor: [L.tile, L.slab, L.slab], ceil: L.machine, lamps: [4, 7, 4], power: 1, fog: 1.2 },
  drain: { low: [L.rust, L.iron, L.machine], up: [L.machine, L.iron, L.rust], trim: L.iron, floor: [L.tread, L.tread, L.iron], ceil: L.machine, lamps: [7, 1, 6], power: 1.15, fog: 0.4 },
};
const NEAREST = [[/meat|flesh|gut|organ|womb|muscle|skin/, "flesh"], [/fire|furnace|forge|oven|heat|slag|smelt/, "furnace"], [/acid|bile|chem|sump|toxic|vat/, "acid"],
  [/bone|ossuary|skull|teeth|crypt/, "bone"], [/cold|ice|freez|frost|steril|lab/, "cold"], [/drain|grind|centre|center|hopper/, "drain"]];
export function themeOf(word) {
  const w = String(word ?? "iron").toLowerCase();
  return THEMES[w] ? w : (NEAREST.find(([r]) => r.test(w)) ?? [0, "iron"])[1];
}

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** What the builder and the page both need to know about the tiles. */
export function survey(map) {
  const { w, h, tiles, floor } = map, n = w * h;
  const wall = new Uint8Array(n), theme = new Array(n).fill("iron"), area = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) wall[i] = tiles[i] === "#" ? 1 : 0;
  (map.areas ?? []).forEach((a, k) => {
    const t = themeOf(a.theme);
    for (let y = Math.max(0, a.y); y < Math.min(h, a.y + a.h); y++) for (let x = Math.max(0, a.x); x < Math.min(w, a.x + a.w); x++) theme[y * w + x] = t, area[y * w + x] = k;
  });
  // How far each tile lies from a wall, in tiles.
  const deep = new Int16Array(n).fill(-1);
  let edge = [];
  for (let i = 0; i < n; i++) if (wall[i]) deep[i] = 0, edge.push(i);
  while (edge.length) {
    const next = [];
    for (const i of edge) {
      const x = i % w, y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, j = Y * w + X;
        if (X >= 0 && Y >= 0 && X < w && Y < h && deep[j] < 0) deep[j] = deep[i] + 1, next.push(j);
      }
    }
    edge = next;
  }
  const ceil = new Float32Array(n);
  const lifts = new Map();
  for (const k of map.links ?? []) if (k.kind === "lift" && k.high !== undefined) lifts.set(k.mover, k.high);
  let top = 0, low = 0;
  for (let i = 0; i < n; i++) {
    const x = i % w, y = (i / w) | 0;
    let m = -99;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const X = x + dx, Y = y + dy, j = Y * w + X;
      if (X >= 0 && Y >= 0 && X < w && Y < h && !wall[j]) m = Math.max(m, floor[j] ?? 0);
    }
    if (m < -50) m = 0;
    ceil[i] = Math.round((m + 6 + [0, 0, 1, 2.5, 4, 6, 8][Math.min(6, deep[i])]) * 2) / 2;
    if (!wall[i]) top = Math.max(top, ceil[i]), low = Math.min(low, floor[i] ?? 0);
  }
  // The Grinder: the middle of its tiles, and how wide it is.
  let gx = 0, gz = 0, g = 0, gf = 1e9;
  for (let i = 0; i < n; i++) if (tiles[i] === "G") gx += (i % w) + 0.5, gz += ((i / w) | 0) + 0.5, g++;
  let grinder = null;
  if (g) {
    gx /= g, gz /= g;
    let R = 0;
    for (let i = 0; i < n; i++) if (tiles[i] === "G") R = Math.max(R, Math.hypot((i % w) + 0.5 - gx, ((i / w) | 0) + 0.5 - gz));
    for (let i = 0; i < n; i++) if (tiles[i] !== "G" && !wall[i] && Math.hypot((i % w) + 0.5 - gx, ((i / w) | 0) + 0.5 - gz) < R + 2) gf = Math.min(gf, floor[i]);
    // The round mouth reaches the tiles' outer edges.
    grinder = { x: gx * TILE, z: gz * TILE, R: Math.sqrt(g / Math.PI) * TILE * 1.02, floor: gf > 1e8 ? 0 : gf };
  }
  return { w, h, tiles, floor, wall, theme, area, deep, ceil, top, low, grinder };
}

/**
 * @param {any} map what `hello` sent
 * @param {{ rich: number }} options `rich` 0 to 2: how much dressing
 */
export function buildCity(map, { rich = 2 } = {}) {
  const S = survey(map), { w, h, tiles, floor, wall, theme, deep, ceil, grinder } = S;
  const CW = Math.ceil(w / CHUNK), CH = Math.ceil(h / CHUNK);
  const chunks = Array.from({ length: CW * CH }, () => new Mesh(2048));
  // What differs between the harsh view and the gentle one stands beside each chunk in two shapes, and one of them is shown
  const twins = new Map(chunks.map((m) => [m, { hard: new Mesh(256), soft: new Mesh(256) }]));
  let odd = 0;
  /** Draw one decoration both ways. The gentle one gets places in the world, and a dice of its own so that the harsh view stays as it was. */
  function dress(M, hard, soft) {
    const { hard: h, soft: s } = twins.get(M), m = M.m;
    h.m = m, hard(h), s.at(0, 0, 0), soft(s, dice(++odd * 41 + 11), (x, y, z) => [m[0] * x + m[3] * y + m[6] * z + m[9], m[1] * x + m[4] * y + m[7] * z + m[10], m[2] * x + m[5] * y + m[8] * z + m[11]]);
  }
  const acid = new Mesh(256);
  const lamps = [], emitters = [], fans = [], hung = [];
  const open = (x, y) => x >= 0 && y >= 0 && x < w && y < h && !wall[y * w + x];
  const fl = (x, y) => floor[y * w + x] ?? 0;
  const chunk = (x, y) => chunks[((y / CHUNK) | 0) * CW + ((x / CHUNK) | 0)];

  const floorAt = (i) => tiles[i] === "~" ? floor[i] - 0.35 : floor[i];

  /** How open to the light a place on the floor is, from the walls and steps around it. */
  function openness(px, pz, y, tx, ty) {
    let a = 1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const X = tx + dx, Y = ty + dy;
      const solid = !open(X, Y) || floorAt(Y * w + X) > y + 0.3;
      if (!solid) continue;
      const x0 = X * TILE, z0 = Y * TILE;
      const ex = Math.max(x0 - px, 0, px - x0 - TILE), ez = Math.max(z0 - pz, 0, pz - z0 - TILE);
      const d = Math.hypot(ex, ez), tall = open(X, Y) ? Math.min(1, (floorAt(Y * w + X) - y) / 1.5) : 1;
      a *= 1 - 0.52 * tall * Math.exp(-d / 0.42);
    }
    return a;
  }

  // ---- floors, steps and ceilings ----
  const STOPS = [0, 0.13, 0.5, 0.87, 1];
  for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
    const i = ty * w + tx;
    if (wall[i]) continue;
    const M = chunk(tx, ty), T = THEMES[theme[i]], c = tiles[i], y = floorAt(i), x0 = tx * TILE, z0 = ty * TILE;
    const r = dice(i * 7 + 3);
    M.at(0, 0, 0);
    // Floor
    if (c !== "G" && c !== "L") {
      const patch = noise(tx * 0.23 + 9, ty * 0.23, 4);
      let layer = T.floor[patch > 0.28 ? 1 : patch < -0.32 ? 2 : 0];
      if (c === "S" || c === "C" || c === "D" || c === "F") layer = L.tread;
      const soft = T.soft && c === "." ? 0.07 : 0;
      const id = [];
      for (const v of STOPS) for (const u of STOPS) {
        const px = x0 + u * TILE, pz = z0 + v * TILE;
        const bump = soft ? soft * noise(px * 0.9, 0, pz * 0.9) * (u > 0 && u < 1 && v > 0 && v < 1 ? 1 : 0) : 0;
        id.push(M.v(px, y + bump, pz, 0, 1, 0, px, pz, c === "~" ? L.slab : layer, openness(px, pz, y, tx, ty)));
      }
      for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) M.quad(id[b * 5 + a], id[b * 5 + a + 5], id[b * 5 + a + 6], id[b * 5 + a + 1]);
      if (c === "~") {
        const at = [[0, 0], [0, 1], [1, 1], [1, 0]].map(([a, b]) => acid.v(x0 + a * TILE, floor[i] - 0.1, z0 + b * TILE, 0, 1, 0, x0 + a * TILE, z0 + b * TILE, 0, 1, 1));
        acid.quad(...at);
        if (r() < 0.5) emitters.push({ kind: "bubble", x: x0 + 1, y: floor[i], z: z0 + 1 });
      }
    }
    // Sides down to lower neighbours, and up to higher ceilings
    for (let d = 0; d < 4; d++) {
      const [dx, dz] = DIRS[d], X = tx + dx, Y = ty + dz;
      if (!open(X, Y)) continue;
      const j = Y * w + X, there = tiles[j] === "G" ? floor[i] - 3 : floorAt(j);
      const ox = x0 + 1 + dx - dz * -1 * 0, oz = z0 + 1 + dz;
      const ex = dz, ez = -dx; // along the edge
      if (there < y - 0.02 && c !== "L" && tiles[j] !== "G") {
        M.at(ox - ex, there, oz - ez, [ex, 0, ez], [0, 1, 0], [dx, 0, dz]);
        const H = y - there;
        if (H > 0.25) {
          const trim = c === "~" ? L.copper : L.iron;
          const pts = H > 1.2
            ? [[0.0, 0, T.low[0]], [0.0, H - 0.34, L.rust], [0.07, H - 0.28, trim], [0.07, H - 0.05, trim], [0.03, H + 0.012, trim], [-0.16, H + 0.012, trim]]
            : [[0.0, 0, T.low[0]], [0.0, H - 0.16, trim], [0.045, H - 0.13, trim], [0.045, H - 0.03, trim], [0.02, H + 0.012, trim], [-0.14, H + 0.012, trim]];
          M.profile(pts, 0, TILE, { cols: 2, uoff: tx * TILE * 1 + ty * TILE, hard: 0.6, roof: false });
          if (H > 1.2 && r() < 0.5) for (let k = 0; k < 4; k++) M.box(0.35 + k * 0.45, H * 0.5, 0.03, 0.05, H * 0.8, 0.08, L.rust);
        } else M.profile([[0, 0, L.iron], [0, H, L.iron]], 0, TILE, {});
      }
      if (ceil[j] > ceil[i] + 0.1) {
        M.at(ox - ex, ceil[i], oz - ez, [ex, 0, ez], [0, 1, 0], [dx, 0, dz]);
        const H = ceil[j] - ceil[i];
        M.profile([[-0.25, -0.25, L.iron], [0.0, -0.25, T.trim], [0.12, -0.15, T.trim], [0.12, 0.12, T.trim], [0.02, 0.2, T.up[0]], [0.02, H, T.up[0]]], 0, TILE, { cols: 1, uoff: tx * 2 + ty * 2 });
      }
    }
    // Ceiling
    const yc = ceil[i];
    const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => {
      let ao = 0.8;
      for (const [ax, ay] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) if (!open(tx + a + ax, ty + b + ay)) ao -= 0.15;
      return M.at(0, 0, 0).v(x0 + a * TILE, yc, z0 + b * TILE, 0, -1, 0, x0 + a * TILE, z0 + b * TILE, T.ceil, ao);
    });
    M.quad(...q);
    dressCeiling(M, T, theme[i], tx, ty, i, yc, r);
    if (c === "D") doorway(M, tx, ty, i);
    if (c === "C") {
      // The shaft the crusher comes out of
      M.at(x0 + 1, yc, z0 + 1);
      for (const [a, b] of [[-0.92, 0], [0.92, 0], [0, -0.92], [0, 0.92]]) M.box(a, -0.25, b, a ? 0.16 : 2, 0.5, b ? 0.16 : 2, L.rust);
      stripes(M, x0, y + 0.012, z0, tx, ty, "C");
    }
    if (c === "F") {
      M.at(x0 + 1, y, z0 + 1);
      M.lathe([[0.86, 0.0, L.iron], [0.82, 0.07, L.iron], [0.62, 0.09, L.rust], [0.58, 0.02, L.iron], [0.5, -0.1, L.iron, 0]], { sides: 20 });
      M.pal = 1;
      M.lathe([[0.6, 0.012, L.brick, 1], [0.01, 0.012, L.brick, 1]], { sides: 16, glow: 0.5 });
      M.pal = 0;
      for (let k = -2; k <= 2; k++) M.box(k * 0.2, 0.05, 0, 0.07, 0.07, 1.16 * Math.sqrt(1 - (k * k) / 8), L.rust, { bevel: 0.02 });
      M.box(0, 0.07, 0, 1.1, 0.06, 0.08, L.iron, { bevel: 0.02 });
    }
  }

  function stripes(M, x0, y, z0, tx, ty, kind) {
    M.at(0, 0, 0);
    // Worn iron edge around the danger tiles
    for (const [dx, dz] of DIRS) if (tiles[(ty + dz) * w + tx + dx] !== kind && open(tx + dx, ty + dz)) {
      M.box(x0 + 1 + dx * 0.9, y, z0 + 1 + dz * 0.9, dx ? 0.18 : 2, 0.05, dz ? 0.18 : 2, L.rust, { bevel: 0.02 });
    }
  }

  function doorway(M, tx, ty, i) {
    const across = !open(tx - 1, ty) || !open(tx + 1, ty) ? 0 : 1; // 0: walls left and right
    const y = floor[i], top = 3.4, H = ceil[i] - y;
    const X = across ? [0, 0, -1] : [1, 0, 0], Z = across ? [1, 0, 0] : [0, 0, 1];
    M.at(tx * 2 + 1, y, ty * 2 + 1, X, [0, 1, 0], Z);
    M.box(0, (top + H) / 2, 0, 2, H - top, 1.5, L.iron, { bevel: 0.08 });
    M.box(0, top + 0.14, 0, 2, 0.4, 1.9, L.rust, { bevel: 0.09 });
    for (const s of [-1, 1]) {
      if (across ? open(tx, ty - s) : open(tx + s, ty)) continue;
      M.box(s * 0.93, top / 2, 0.86, 0.3, top, 0.26, L.rust, { bevel: 0.06, low: 0.5 });
      M.box(s * 0.93, top / 2, -0.86, 0.3, top, 0.26, L.rust, { bevel: 0.06, low: 0.5 });
    }
    {
      for (const z of [0.98, -0.98]) {
        M.box(0, top + 0.16, z, 0.7, 0.1, 0.06, L.iron, { glow: 0.9 });
        for (const e of [-0.62, 0.62]) M.lathe([[0.06, 0, L.iron], [0.05, 0.05, L.iron], [0, 0.07, L.iron]], { sides: 6, cx: e, cy: top + 0.34, cz: z * 0.95 });
      }
    }
  }

  // ---- ceilings ----
  function dressCeiling(M, T, name, tx, ty, i, yc, r) {
    const x = tx * 2 + 1, z = ty * 2 + 1, tall = yc - floor[i];
    const same = (dx, dz) => open(tx + dx, ty + dz) && Math.abs(ceil[(ty + dz) * w + tx + dx] - yc) < 0.1;
    M.at(0, 0, 0);
    if (T.soft) {
      if (hash(tx, ty, 5) < 0.45 && tiles[i] !== "C") {
        // Hanging sinews and drops of flesh
        const n = 1 + (r() * 3 | 0);
        for (let k = 0; k < n; k++) {
          const px = x + r() * 1.6 - 0.8, pz = z + r() * 1.6 - 0.8, len = 0.5 + r() * Math.min(2.4, tall - 4), fat = 0.05 + r() * 0.13;
          dress(M, (H) => H.tube([[px, yc + 0.1, pz], [px + 0.04, yc - len * 0.35, pz], [px - 0.03, yc - len * 0.75, pz + 0.05], [px, yc - len, pz]], (t) => fat * (1.8 - 1.7 * t + 0.9 * Math.max(0, t - 0.7) * 3.3 * (1 - t) * 3) + 0.01, r() < 0.5 ? L.flesh : L.membrane, { sides: 7 }), (S, d) => softDress.bobble(S, px, yc, pz, len, d));
        }
      }
    } else {
      if (tx % 2 === 0 && (same(1, 0) || same(-1, 0))) {
        M.box(x, yc - 0.16, z, 0.24, 0.32, 2, L.iron, { bevel: 0.04, ao: 0.8 });
        M.box(x, yc - 0.34, z, 0.44, 0.07, 2, L.rust, { bevel: 0.02, ao: 0.9 });
      }
      if (ty % 4 === 1 && same(1, 0)) {
        const q = 0.13 + hash(ty, 3) * 0.12;
        M.tube([[x - 1, yc - 0.62, z], [x + 1, yc - 0.62, z]], q, hash(ty, 9) < 0.5 ? L.rust : L.iron, { sides: 10, ao: 0.9 });
        if (tx % 3 === 0) M.tube([[x - 0.09, yc - 0.62, z], [x + 0.09, yc - 0.62, z]], q * 1.35, L.iron, { sides: 10, cap: true });
        if (tx % 2) M.box(x, yc - 0.3, z, 0.05, 0.6, 0.05, L.iron, { bevel: 0.01 });
      }
    }
    if (grinder && Math.hypot(x - grinder.x, z - grinder.z) < grinder.R + 7) return;
    if (rich < 1 || tiles[i] === "C" || tiles[i] === "D" || tiles[i] === "L" || tiles[i] === "G") return;
    // Chains with hooks, and what hangs on them
    const chance = { iron: 0.07, flesh: 0.06, furnace: 0.06, acid: 0.05, bone: 0.05, cold: 0.13, drain: 0.1 }[name];
    if (hash(tx, ty, 77) < chance && tall > 5) {
      const px = x + r() - 0.5, pz = z + r() - 0.5, bottom = floor[i] + 2.7 + r() * 1.2;
      const what = r();
      dress(M, (H) => {
        chain(H, px, pz, yc, bottom);
        if (what < 0.4) meatOnHook(H, px, bottom, pz, r);
        else if (what < 0.62) cage(H, px, bottom - 0.1, pz, r);
        else hook(H, px, bottom, pz);
      }, (S, d) => { softDress.string(S, px, pz, yc, bottom), softDress[what < 0.4 ? "cloud" : what < 0.62 ? "basket" : "charm"](S, px, bottom, pz, d); });
      hung.push([px, bottom, pz]);
    }
    if (hash(tx, ty, 31) < 0.16 && rich > 1) {
      // Slack cables
      const a = r() * 6.3, len = 2 + r() * 3, sag = 0.4 + r() * 0.9;
      const ex = Math.cos(a) * len, ez = Math.sin(a) * len;
      if (open(Math.floor((x + ex) / 2), Math.floor((z + ez) / 2)) && open(Math.floor((x + ex / 2) / 2), Math.floor((z + ez / 2) / 2))) {
        const yb = ceil[Math.floor((z + ez) / 2) * w + Math.floor((x + ex) / 2)], lowest = Math.min(yc, yb);
        for (let k = 0; k < 3; k++) {
          const pts = [];
          for (let s = 0; s <= 8; s++) {
            const t = s / 8;
            pts.push([x + ex * t + k * 0.06, yc + (yb - yc) * t - (sag + k * 0.16) * 4 * t * (1 - t) - (t > 0 && t < 1 ? Math.max(0, Math.min(yc, yb) - lowest) : 0), z + ez * t + k * 0.05]);
          }
          M.tube(pts, 0.022, L.iron, { sides: 4 });
        }
      }
    }
  }

  function chain(M, x, z, top, bottom) {
    const step = 0.15, n = Math.min(60, Math.floor((top - bottom) / step));
    for (let k = 0; k < n; k++) {
      const y = top - k * step - 0.07;
      k % 2 ? M.box(x, y, z, 0.075, 0.17, 0.022, L.iron, { bevel: 0.01 }) : M.box(x, y, z, 0.022, 0.17, 0.075, L.rust, { bevel: 0.01 });
    }
  }
  function hook(M, x, y, z) {
    const pts = [];
    for (let k = 0; k <= 10; k++) {
      const a = (k / 10) * 4.2 - 0.4;
      pts.push([x + Math.cos(a) * 0.13 - 0.13 * (k === 0 ? 0.2 : 0), y - 0.28 - Math.sin(a) * 0.14, z]);
    }
    M.tube([[x, y + 0.05, z], [x + 0.02, y - 0.12, z], ...pts], (t) => 0.026 * (1 - t * 0.7), L.iron, { sides: 6 });
  }
  function meatOnHook(M, x, y, z, r) {
    hook(M, x, y, z);
    const len = 1 + r() * 0.7, fat = 0.24 + r() * 0.14, a = r() * 6, s = r() * 99;
    M.sheet(12, 12, (u, v) => {
      const q = u * Math.PI * 2, t = Math.max(0, Math.min(1, v));
      const R = fat * Math.pow(Math.sin(Math.min(1, t * 0.93 + 0.05) * Math.PI), 0.6) * (0.8 + 0.5 * t) * (1 + 0.35 * noise(Math.cos(q) * 1.6 + s, t * 5, Math.sin(q) * 1.6));
      return [x + Math.cos(-q + a) * R * 1.25, y - 0.3 - len + t * len, z + Math.sin(-q + a) * R * 0.8];
    }, (u, v) => L.flesh, { su: 1.6, sv: 1.4 });
    // Ribs breaking through
    for (let k = 0; k < 5; k++) {
      const yy = y - 0.55 - k * 0.13, pts = [];
      for (let q = 0; q <= 6; q++) {
        const b = a + 0.4 + (q / 6) * 2.1;
        pts.push([x + Math.cos(b) * fat * 1.12, yy - q * 0.02, z + Math.sin(b) * fat * 0.95]);
      }
      M.tube(pts, 0.022, L.bone, { sides: 5 });
    }
    emitters.push({ kind: "drip", x, y: y - 0.3 - len, z });
  }
  function cage(M, x, y, z, r) {
    const R = 0.42, H = 1.15;
    for (const yy of [0, -H * 0.5, -H]) M.lathe([[R, yy - 0.02, L.rust], [R + 0.03, yy, L.rust], [R, yy + 0.02, L.rust], [R - 0.03, yy, L.rust], [R, yy - 0.02, L.rust]], { sides: 12, cx: x, cy: y, cz: z });
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * 6.283;
      M.tube([[x, y + 0.28, z], [x + Math.cos(a) * R * 0.7, y + 0.18, z + Math.sin(a) * R * 0.7], [x + Math.cos(a) * R, y, z + Math.sin(a) * R], [x + Math.cos(a) * R, y - H, z + Math.sin(a) * R]], 0.016, L.iron, { sides: 4 });
    }
    M.lathe([[R, -H, L.rust], [0, -H - 0.04, L.rust]], { sides: 12, cx: x, cy: y, cz: z });
    for (let k = 0; k < 9; k++) bone(M, x + (r() - 0.5) * 0.5, y - H + 0.06 + r() * 0.14, z + (r() - 0.5) * 0.5, r, 0.25);
  }
  function bone(M, x, y, z, r, len, layer = L.bone) {
    const a = r() * 6.3, e = (r() - 0.5) * 0.9, dx = Math.cos(a) * len * 0.5, dz = Math.sin(a) * len * 0.5, dy = e * len * 0.4;
    M.tube([[x - dx, y - dy, z - dz], [x - dx * 0.8, y - dy * 0.8, z - dz * 0.8], [x, y + 0.02, z], [x + dx * 0.8, y + dy * 0.8, z + dz * 0.8], [x + dx, y + dy, z + dz]],
      (t) => len * (0.055 + 0.07 * Math.pow(Math.abs(t - 0.5) * 2, 4)), layer, { sides: 6, cap: true, ao: 0.85 });
  }

  // ---- walls ----
  for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
    const i = ty * w + tx;
    if (wall[i]) continue;
    const M = chunk(tx, ty), name = theme[i], T = THEMES[name];
    for (let d = 0; d < 4; d++) {
      const [dx, dz] = DIRS[d]; // toward the wall
      if (open(tx + dx, ty + dz)) continue;
      const nx = -dx, nz = -dz, ex = nz, ez = -nx; // out of the wall, and along it
      const y = tiles[i] === "G" && grinder ? grinder.floor - 0.4 : floorAt(i), H = ceil[i] - y;
      const cx = tx * 2 + 1 + dx, cz = ty * 2 + 1 + dz;
      M.at(cx - ex, y, cz - ez, [ex, 0, ez], [0, 1, 0], [nx, 0, nz]);
      const leftOpen = open(tx - ex, ty - ez), rightOpen = open(tx + ex, ty + ez);
      const along = ex ? tx * ex : ty * ez; // counts up along the wall
      const line = ex ? ty * 2 + (dz > 0 ? 1 : 0) : 1000 + tx * 2 + (dx > 0 ? 1 : 0);
      const r = dice(i * 13 + d * 101);
      const o = { ao0: leftOpen ? 1 : 0.45, ao1: rightOpen ? 1 : 0.45, uoff: along * 2 };
      if (T.soft) fleshWall(M, T, H, tx, ty, ex, ez, nx, nz, cx, cz, y, along, line, r, o);
      else if (name === "bone") boneWall(M, T, H, along, line, r, o);
      else ironWall(M, T, name, H, along, line, r, o, tiles[i] === "D");
    }
  }

  function ironWall(M, T, name, H, along, line, r, o, plain) {
    const kind = hash(Math.floor(along / 2), line, 1), pick = Math.floor(kind * 2.999), low = T.low[pick], up = T.up[Math.floor(hash(Math.floor(along / 3), line, 2) * 2.999)];
    const cols = 2;
    const mid = 3.0;
    const pts = [[0.2, 0, T.trim], [0.2, 0.42, T.trim], [0.13, 0.5, T.trim], [0.05, 0.52, low], [0.05, mid - 0.25, low], [0.05, mid - 0.2, T.trim], [0.17, mid - 0.1, T.trim], [0.17, mid + 0.14, T.trim], [0.05, mid + 0.24, up]];
    let y = mid + 0.24;
    while (y + 3.4 < H - 0.4) {
      y += 2.7;
      pts.push([0.05, y, T.trim], [0.13, y + 0.08, T.trim], [0.13, y + 0.26, T.trim], [0.03, y + 0.34, up]);
      y += 0.34;
    }
    pts.push([0.05, H - 0.3, T.trim], [0.24, H - 0.12, T.trim], [0.24, H, T.trim]);
    M.profile(pts, 0, TILE, { cols, ...o });
    if (plain) return;
    // Upright beams every second tile
    if (((along % 2) + 2) % 2 === 0) {
      const deepB = 0.26;
      M.box(0.0, H / 2, 0.05, 0.12, H, deepB * 1.6, L.iron, { bevel: 0.02, low: 0.6 });
      M.box(0.0, H / 2, deepB, 0.36, H, 0.06, T.trim, { bevel: 0.02, low: 0.6 });
      M.box(0, 0.14, 0.2, 0.5, 0.28, 0.4, L.iron, { bevel: 0.05, low: 0.5 });
      for (const yy of [0.8, 1.6, 2.4]) for (const s of [-0.12, 0.12]) rivet(M, s, yy, deepB + 0.03, 0.026);
    }
    const f = r();
    if (rich < 1) return;
    if (f < 0.2) {
      // A bundle of upright pipes
      let x = 0.45;
      const n = 2 + (r() * 3 | 0);
      for (let k = 0; k < n && x < 1.75; k++) {
        const q = 0.05 + r() * 0.09;
        x += q;
        M.tube([[x, 0, 0.12 + q], [x, H * 0.5, 0.12 + q], [x, H, 0.12 + q]], q, r() < 0.5 ? T.trim : r() < 0.5 ? L.copper : L.iron, { sides: 9 });
        for (let yy = 0.7 + r(); yy < H; yy += 2.2) M.tube([[x, yy - 0.05, 0.12 + q], [x, yy + 0.05, 0.12 + q]], q * 1.4, L.iron, { sides: 9, cap: true });
        x += q + 0.05;
      }
    } else if (f < 0.32 && name !== "cold") {
      // A grille with light behind it
      const g = T.lamps[r() * 3 | 0], y0 = 0.75 + r() * 0.5, hh = 1.05;
      M.pal = g;
      M.box(1, y0 + hh / 2, 0.06, 1.1, hh, 0.04, L.brick, { glow: 0.42 });
      M.pal = 0;
      for (let k = 0; k <= 6; k++) M.box(1, y0 + (k / 6) * hh, 0.13, 1.2, 0.06, 0.12, L.iron, { bevel: 0.015 });
      for (const s of [-0.6, 0.6]) M.box(1 + s, y0 + hh / 2, 0.13, 0.1, hh + 0.14, 0.16, T.trim, { bevel: 0.02 });
      const m = M.m;
      lamps.push({ x: m[9] + m[0] + m[6] * 0.55, y: m[10] + y0 + hh / 2, z: m[11] + m[2] + m[8] * 0.55, c: g, p: 1.6, small: true });
    } else if (f < 0.42) {
      // A big wheel, half sunk in the wall
      const R = 0.5 + r() * 0.35, yy = 1.55, m = M.m;
      fans.push({ kind: "gear", x: m[9] + m[0] + m[6] * 0.17, y: m[10] + yy, z: m[11] + m[2] + m[8] * 0.17, nx: m[6], nz: m[8], R, speed: (r() < 0.5 ? -1 : 1) * (0.2 + r() * 0.7) });
    } else if (f < 0.5 && H > 5.5) {
      const m = M.m, R = 0.85, yy = 4.55;
      M.lathe([[R + 0.16, -0.06, T.trim], [R + 0.16, 0.0, T.trim]], { sides: 4 });
      fans.push({ kind: "fan", x: m[9] + m[0] + m[6] * 0.16, y: m[10] + yy, z: m[11] + m[2] + m[8] * 0.16, nx: m[6], nz: m[8], R, speed: 2.5 + r() * 2, glow: T.lamps[0] });
      lamps.push({ x: m[9] + m[0] + m[6] * 0.7, y: m[10] + yy, z: m[11] + m[2] + m[8] * 0.7, c: T.lamps[0], p: 2.2, small: true });
    } else if (f < 0.64) {
      // Hooks on a rail
      dress(M, (H) => { H.tube([[0, 2.35, 0.22], [2, 2.35, 0.22]], 0.035, L.iron, { sides: 6 });
      for (let k = 0; k < 4; k++) if (r() < 0.75) {
        const x = 0.3 + k * 0.45;
        H.horn([x, 2.35, 0.24], [0, -1, 0.1], [0, 0.55, 0.75], 0.34, 0.025, L.iron, { sides: 5, steps: 7 });
        if (r() < 0.45) H.tube([[x, 2.12, 0.33], [x + 0.03, 1.9, 0.3], [x, 1.5 - r() * 0.4, 0.27]], (t) => 0.03 + 0.09 * Math.sin(t * 2.7), L.flesh, { sides: 7 });
      } }, (S, d, at) => softDress.bunting(S, at, d));
    } else if (f < 0.8) {
      // A buckled extra plate
      const pw = 0.9 + r() * 0.7, ph = 0.8 + r(), px = 1 + (r() - 0.5) * 0.3, py = 1 + r() * 0.7;
      M.box(px, py, 0.1, pw, ph, 0.07, r() < 0.5 ? L.rust : low, { bevel: 0.03 });
      for (const a of [-1, 1]) for (const b of [-1, 1]) rivet(M, px + a * (pw / 2 - 0.09), py + b * (ph / 2 - 0.09), 0.14, 0.035);
    }
    if (o.ao0 === 1 && r() < 0.35) {
      // Pipe running along
      const yy = 3.45 + hash(line, 4) * 0.5;
      M.tube([[0, yy, 0.24], [2, yy, 0.24]], 0.09, L.copper, { sides: 8 });
      M.tube([[0.95, yy, 0.24], [1.05, yy, 0.24]], 0.13, L.iron, { sides: 8, cap: true });
    }
  }
  function rivet(M, x, y, z, q) {
    const c = M.v(x, y, z + q * 0.6, 0, 0, 1, x, -y, L.iron), rim = [];
    for (let k = 0; k <= 6; k++) {
      const a = (k / 6) * 6.283;
      rim.push(M.v(x + Math.cos(a) * q, y + Math.sin(a) * q, z - 0.01, Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0.4, x + Math.cos(a) * q, -y - Math.sin(a) * q, L.iron, 0.8));
    }
    for (let k = 0; k < 6; k++) M.tri(c, rim[k], rim[k + 1]);
  }

  function fleshWall(M, T, H, tx, ty, ex, ez, nx, nz, cx, cz, y, along, line, r, o) {
    const pick = T.low[Math.floor(hash(Math.floor(along / 3), line, 1) * 2.999)];
    const rows = Math.max(6, Math.round(H * 1.6));
    M.sheet(6, rows, (u, v) => {
      const Y = v * H, wx = cx - ex + ex * u * 2, wz = cz - ez + ez * u * 2;
      const b = 0.16 + 0.2 * noise(wx * 0.75, Y * 0.55 + 7, wz * 0.75) + 0.1 * noise(wx * 1.9, Y * 1.3, wz * 1.9) + 0.35 * Math.max(0, 1 - Y / 0.5) ** 2 + 0.6 * Math.max(0, 1 - (H - Y) / 1.4) ** 2;
      return [u * 2, Y, Math.max(0.0, b)];
    }, pick, {
      su: 2, sv: H, uoff: along * 2,
      ao: (u, v, p) => (0.45 + 1.5 * p[2]) * Math.min(1, o.ao0 + u * 1.4) * Math.min(1, o.ao1 + (1 - u) * 1.4) * (0.55 + 0.45 * Math.min(1, (v * H) / 0.9)),
    });
    if (((along % 2) + 2) % 2 === 0) {
      // A rib that carries the roof
      const lean = 0.7 + hash(along, line, 8) * 0.5, pts = [];
      for (let k = 0; k <= 9; k++) {
        const t = k / 9;
        pts.push([Math.sin(t * 5 + along) * 0.05, t * (H + 0.1) - 0.1, 0.2 + 0.16 * Math.sin(t * 3.14) + lean * t ** 4]);
      }
      dress(M, (Q) => Q.tube(pts, (t) => 0.17 - 0.07 * t + 0.05 * Math.max(0, 1 - t * 9), L.bone, { sides: 9, aoAt: (t) => 0.6 + 0.4 * Math.min(1, t * 6) }), (S, d, at) => softDress.rock(S, pts.map((p) => at(...p)), 0.14, d));
    }
    if (rich > 0) for (let k = 0; k < 2; k++) if (r() < 0.5) {
      // Cords and vessels grown along the wall
      const x0 = r() * 2, x1 = r() * 2, y0 = r() * 1.2, y1 = 2 + r() * (H - 2.4), fat = 0.03 + r() * 0.05, pts = [];
      for (let q = 0; q <= 8; q++) {
        const t = q / 8;
        pts.push([x0 + (x1 - x0) * t + Math.sin(t * 9 + k) * 0.12, y0 + (y1 - y0) * t, (q === 0 || q === 8 ? 0.05 : 0.36) + 0.08 * Math.sin(t * 7)]);
      }
      dress(M, (H) => H.tube(pts, fat, r() < 0.4 ? L.membrane : L.muscle, { sides: 6 }), (S, d, at) => softDress.vine(S, pts.map((p) => at(...p)), at(0, 0, 1).map((v, i) => v - at(0, 0, 0)[i]), d));
    }
    if (rich > 0 && r() < 0.13) {
      // A boil that glows from inside
      const x = 0.6 + r() * 0.8, yy = 1 + r() * 1.4, q = 0.2 + r() * 0.2, m = M.m;
      M.pal = r() < 0.5 ? 3 : 5;
      M.sheet(10, 6, (u, v) => {
        const a = u * 6.283, e = (1 - v) * 1.7;
        return [x + Math.cos(a) * Math.sin(e) * q, yy + Math.sin(a) * Math.sin(e) * q * 1.1, 0.26 + Math.cos(e) * q];
      }, L.membrane, { su: 1, sv: 0.5, glow: 0.28 });
      lamps.push({ x: m[9] + m[0] * x + m[6] * 0.9, y: m[10] + yy, z: m[11] + m[2] * x + m[8] * 0.9, c: M.pal, p: 1.1, small: true });
      M.pal = 0;
    }
  }

  function boneWall(M, T, H, along, line, r, o) {
    const low = T.low[Math.floor(hash(Math.floor(along / 3), line, 1) * 2.999)];
    const pts = [[0.24, 0, L.slab], [0.24, 0.3, L.slab], [0.1, 0.42, low], [0.04, 1.6, low], [0.06, 2.9, L.slab], [0.24, 3.05, L.slab], [0.24, 3.25, L.slab], [0.05, 3.4, L.bone], [0.03, H - 0.8, L.bone], [0.3, H - 0.3, L.slab], [0.5, H, L.slab]];
    M.profile(pts, 0, TILE, { cols: 2, ...o });
    if (((along % 2) + 2) % 2 === 0) {
      // A pillar of backbones
      dress(M, (Q) => { for (let y = 0.15; y < H; y += 0.3) {
        Q.lathe([[0.15, -0.13, L.bone, 0, 0.5], [0.2, -0.08, L.bone], [0.15, 0, L.bone, 0, 0.8], [0.2, 0.09, L.bone], [0.13, 0.14, L.bone, 0, 0.5]], { sides: 9, cx: 0, cy: y, cz: 0.16 });
        Q.horn([0, y, 0.3], [0, 0.35, 1], [0, 0.3, 0], 0.22, 0.05, L.bone, { sides: 5, steps: 3 });
        if (y < 3) for (const s of [-1, 1]) Q.horn([s * 0.12, y, 0.2], [s, 0.1, 0.4], [0, 0.4, 0.1], 0.3, 0.045, L.bone, { sides: 5, steps: 4 });
      } }, (S, d, at) => { const n = Math.round(H / 0.42); softDress.rock(S, Array.from({ length: n + 1 }, (_, k) => at(0, (k / n) * H, 0.16)), 0.15, d), softDress.climber(S, at, H, d); });
    } else if (rich > 0 && r() < 0.6) {
      // Great ribs set in the wall
      dress(M, (Q) => { for (let k = 0; k < 3; k++) {
        const x = 0.3 + k * 0.6;
        Q.tube(Array.from({ length: 8 }, (_, q) => [x + Math.sin(q) * 0.02, 0.4 + q * 0.36, 0.1 + 0.3 * Math.sin((q / 7) * 3.14)]), (t) => 0.075 - 0.03 * t, L.bone, { sides: 7 });
      } }, (S, d, at) => softDress.tulips(S, at, d));
    }
  }

  // ---- posts on the corners that stick out ----
  for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) {
    const a = [[-1, -1], [0, -1], [0, 0], [-1, 0]].map(([dx, dy]) => (open(x + dx, y + dy) ? 0 : 1)), n = a[0] + a[1] + a[2] + a[3];
    if (!(n === 1 || (n === 2 && a[0] === a[2]))) continue;
    const near = [[-1, -1], [0, -1], [0, 0], [-1, 0]].map(([dx, dy]) => (y + dy) * w + x + dx).filter((i) => !wall[i]);
    const y0 = Math.min(...near.map((i) => (tiles[i] === "G" && grinder ? grinder.floor - 0.4 : floorAt(i)))), y1 = Math.max(...near.map((i) => ceil[i])), H = y1 - y0;
    const M = chunk(Math.min(x, w - 1), Math.min(y, h - 1)).at(x * 2, y0, y * 2), name = theme[near[0]];
    if (THEMES[name].soft) {
      M.lathe(Array.from({ length: 12 }, (_, k) => { const t = k / 11; return [0.36 + 0.3 * (2 * t - 1) ** 4, t * H, L.flesh]; }), { sides: 14, wobble: (q, yy) => 1 + 0.25 * noise(Math.cos(q) * 1.5 + x, yy, Math.sin(q) * 1.5 + y) });
      for (let k = 0; k < 3; k++) M.tube(Array.from({ length: 9 }, (_, q) => { const e = k * 2.1 + q * 0.32; return [Math.cos(e) * 0.42, (q / 8) * H, Math.sin(e) * 0.42]; }), 0.05, k ? L.muscle : L.bone, { sides: 6 });
    } else if (name === "bone") {
      M.lathe([[0.5, 0, L.slab], [0.5, 0.35, L.slab], [0.34, 0.5, L.bone], [0.32, H * 0.5, L.bone], [0.34, H - 0.6, L.slab], [0.55, H - 0.2, L.slab], [0.55, H, L.slab]], { sides: 12 });
    } else {
      const trim = THEMES[name].trim;
      M.box(0, H / 2, 0, 0.56, H, 0.56, L.iron, { bevel: 0.07, low: 0.6 });
      M.box(0, 0.3, 0, 0.72, 0.6, 0.72, trim, { bevel: 0.07, low: 0.5 });
      for (let yy = 3; yy < H; yy += 3) M.box(0, yy, 0, 0.68, 0.26, 0.68, trim, { bevel: 0.05 });
    }
  }

  // ---- clutter on the floor, close to the walls ----
  for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
    const i = ty * w + tx;
    if (wall[i] || tiles[i] !== "." || deep[i] > 2) continue;
    const r = dice(i * 31 + 5), name = theme[i], M = chunk(tx, ty).at(0, 0, 0), y = floor[i];
    const side = DIRS.find(([dx, dz]) => !open(tx + dx, ty + dz));
    if (!side) continue;
    const px = tx * 2 + 1 + side[0] * 0.72, pz = ty * 2 + 1 + side[1] * 0.72;
    const p = r();
    const bones = name === "bone" ? 0.75 : name === "flesh" || name === "drain" ? 0.3 : 0.13;
    if (p < bones) {
      const n = (4 + r() * 9) * (rich > 1 ? 1 : 0.5);
      const wide = side[0] ? 0.6 : 1.2, far = side[1] ? 0.6 : 1.2;
      dress(M, (H) => { for (let k = 0; k < n; k++) {
        const q = r();
        bone(H, px + (r() - 0.5) * 1.1 * (side[0] ? 0.5 : 1), y + 0.04 + r() * 0.16 * (1 - q), pz + (r() - 0.5) * 1.1 * (side[1] ? 0.5 : 1), r, 0.2 + r() * 0.35);
      }
      if (r() < 0.6) beastSkull(H, px + (r() - 0.5) * 0.4, y + 0.14, pz + (r() - 0.5) * 0.4, r() * 6.3, 0.8 + r() * 0.5); },
      (S, d) => { softDress.toys(S, px, y, pz, wide, far, Math.min(6, n * 0.6), d); if (d() < 0.5) softDress.duck(S, px, y, pz, d() * 6.3, 0.9 + d() * 0.5); });
    } else if (p < bones + 0.1 && name !== "bone") {
      // Lumps of meat swept to the side
      dress(M, (H) => { for (let k = 0; k < 4; k++) lump(H, px + (r() - 0.5) * 0.7, y, pz + (r() - 0.5) * 0.7, 0.1 + r() * 0.2, r, r() < 0.5 ? L.mince : L.flesh); }, (S, d) => { for (let k = 0; k < 3; k++) softDress.toadstool(S, px + (d() - 0.5) * 0.8, y, pz + (d() - 0.5) * 0.8, 0.13 + d() * 0.14, d); });
    } else if (p < bones + 0.17 && (name === "iron" || name === "acid" || name === "furnace" || name === "cold")) {
      // A drum
      const R = 0.3, H = 0.95, layer = [L.rust, L.iron, L.copper][r() * 3 | 0];
      M.lathe([[R, 0, layer, 0, 0.5], [R, 0.3, layer], [R + 0.025, 0.32, layer], [R, 0.35, layer], [R, 0.62, layer], [R + 0.025, 0.64, layer], [R, 0.67, layer], [R, H, layer], [R - 0.04, H, L.iron], [R - 0.04, H - 0.05, L.iron, 0, 0.6], [0, H - 0.05, L.iron]], { sides: 14, cx: px, cy: y, cz: pz });
    }
  }
  function lump(M, x, y, z, q, r, layer) {
    const s = r() * 50;
    M.sheet(9, 5, (u, v) => {
      const a = -u * 6.283, e = v * 1.6, R = q * (1 + 0.45 * noise(Math.cos(a) * 1.4 + s, v * 2, Math.sin(a) * 1.4));
      return [x + Math.cos(a) * Math.cos(e) * R * 1.3, y - 0.02 + Math.sin(e) * R * 0.75, z + Math.sin(a) * Math.cos(e) * R * 1.3];
    }, layer, { su: q * 5, sv: q * 2, ao: (u, v) => 0.5 + 0.5 * v });
  }
  /** The skull of some animal: long, horned, never a person's. */
  function beastSkull(M, x, y, z, a, s) {
    const c = Math.cos(a) * s, e = Math.sin(a) * s;
    M.at(x, y, z, [c, 0, e], [0, s, 0], [-e, 0, c]);
    M.tube([[-0.2, 0.02, 0], [-0.12, 0.05, 0], [0, 0.04, 0], [0.12, 0.0, 0], [0.26, -0.03, 0], [0.34, -0.05, 0]], (t) => 0.05 + 0.1 * Math.sin(Math.min(1, t * 1.5 + 0.18) * 3.0) * (1 - t * 0.55), L.bone, { sides: 9, cap: true });
    for (const k of [-1, 1]) {
      M.horn([-0.1, 0.1, k * 0.08], [-0.4, 0.5, k], [0.5, 0.5, 0], 0.32, 0.035, L.bone, { sides: 6, steps: 7 });
      M.lathe([[0.04, 0, L.mince, 0, 0.1], [0, 0.005, L.mince, 0, 0.1]], { sides: 7, cx: 0.03, cy: 0.095, cz: k * 0.065 });
      for (let q = 0; q < 5; q++) M.horn([0.12 + q * 0.045, -0.06, k * 0.05], [0, -1, 0], [0.2, 0, 0], 0.07, 0.013, L.bone, { sides: 4, steps: 2 });
    }
    M.at(0, 0, 0);
  }

  // ---- lamps ----
  const free = (x, y, z, d) => lamps.every((l) => l.small || (l.x - x) ** 2 + (l.z - z) ** 2 > d * d);
  const order = [];
  for (let i = 0; i < w * h; i++) if (!wall[i] && !"GDC".includes(tiles[i])) order.push(i);
  order.sort((a, b) => Math.min(4, deep[b]) - Math.min(4, deep[a]) || hash(a, 1) - hash(b, 1));
  for (const i of order) {
    const tx = i % w, ty = (i / w) | 0, x = tx * 2 + 1, z = ty * 2 + 1, y = floor[i], T = THEMES[theme[i]], tall = ceil[i] - y;
    const M = chunk(tx, ty), c = T.lamps[Math.floor(hash(tx, ty, 21) * 2.999)];
    if (grinder && Math.hypot(x - grinder.x, z - grinder.z) < grinder.R + 1) continue;
    if (deep[i] >= 3) {
      if (!free(x, y, z, 10.5)) continue;
      const ly = Math.min(ceil[i] - 1.1, y + 5.8);
      M.at(x, ly, z);
      if (T.soft) {
        M.tube([[0, ceil[i] - ly, 0], [0.05, 0.6, 0], [0, 0.35, 0]], (t) => 0.13 - 0.06 * t, L.flesh, { sides: 8 });
        M.pal = c;
        M.lathe([[0, -0.34, L.membrane, 0.6], [0.2, -0.24, L.membrane, 0.6], [0.3, 0, L.membrane, 0.6], [0.2, 0.28, L.membrane, 0.4], [0.06, 0.4, L.membrane, 0]], { sides: 12, glow: 0.8 });
        M.pal = 0;
      } else {
        M.at(0, 0, 0), dress(M, (H) => chain(H, x, z, ceil[i], ly + 0.35), (S) => softDress.string(S, x, z, ceil[i], ly + 0.35)), M.at(x, ly, z);
        M.lathe([[0.5, -0.06, L.rust], [0.52, -0.02, L.rust], [0.3, 0.2, L.rust], [0.12, 0.32, L.iron], [0.1, 0.45, L.iron], [0, 0.46, L.iron]], { sides: 14 });
        M.pal = c;
        M.lathe([[0, -0.24, L.tile, 1], [0.13, -0.17, L.tile, 1], [0.17, -0.02, L.tile, 1], [0.1, 0.12, L.tile, 1]], { sides: 10, glow: 1 });
        M.lathe([[0.17, -0.02, L.tile, 0.6], [0.46, -0.05, L.tile, 0.25]], { sides: 14, glow: 0.5 });
        M.pal = 0;
        for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; M.tube([[Math.cos(a) * 0.5, -0.05, Math.sin(a) * 0.5], [Math.cos(a) * 0.26, -0.27, Math.sin(a) * 0.26], [0, -0.33, 0]], 0.012, L.iron, { sides: 4 }); }
      }
      lamps.push({ x, y: ly - 0.45, z, c, p: 11 * T.power });
      if (r2(i) < 0.35) emitters.push({ kind: "steam", x: x + 3, y, z: z + 2 });
    } else if (deep[i] === 1) {
      const side = DIRS.find(([dx, dz]) => !open(tx + dx, ty + dz));
      if (!side || !free(x, y, z, 7.5)) continue;
      const lx = x + side[0] * 0.62, lz = z + side[1] * 0.62, ly = y + 3.35;
      M.at(lx, ly, lz, [side[1], 0, -side[0]], [0, 1, 0], [-side[0], 0, -side[1]]);
      if (T.soft) {
        M.tube([[0, 0.6, -0.4], [0, 0.45, -0.1], [0, 0.2, 0]], (t) => 0.1 - 0.04 * t, L.muscle, { sides: 7 });
        M.pal = c;
        M.lathe([[0, -0.22, L.membrane, 0.8], [0.14, -0.14, L.membrane, 0.8], [0.18, 0, L.membrane, 0.7], [0.11, 0.16, L.membrane, 0.4], [0.04, 0.24, L.membrane, 0]], { sides: 10, glow: 0.9 });
      } else {
        M.box(0, 0.22, -0.18, 0.2, 0.12, 0.46, L.iron, { bevel: 0.03 });
        M.box(0, 0.12, -0.36, 0.34, 0.5, 0.08, L.rust, { bevel: 0.03 });
        M.lathe([[0.17, 0.08, L.iron], [0.15, 0.2, L.iron], [0, 0.22, L.iron]], { sides: 10 });
        M.pal = c;
        M.lathe([[0, -0.2, L.tile, 1], [0.09, -0.14, L.tile, 1], [0.11, 0, L.tile, 1], [0.1, 0.1, L.tile, 1]], { sides: 9, glow: 1 });
        M.pal = 0;
        for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.283; M.tube([[Math.cos(a) * 0.16, 0.1, Math.sin(a) * 0.16], [Math.cos(a) * 0.16, -0.14, Math.sin(a) * 0.16], [0, -0.27, 0]], 0.011, L.iron, { sides: 4 }); }
      }
      M.pal = 0;
      lamps.push({ x: lx - side[0] * 0.25, y: ly - 0.1, z: lz - side[1] * 0.25, c, p: 6.5 * T.power });
    }
    if (deep[i] <= 2 && r2(i + 9) < 0.02) emitters.push({ kind: "steam", x, y, z });
  }
  function r2(i) { return hash(i, 55); }

  // ---- the pit's still parts ----
  if (grinder) {
    const { x, z, R, floor: gy } = grinder;
    const M = chunk(Math.floor(x / 2), Math.floor(z / 2)).at(0, 0, 0);
    // Fill between the round mouth and the square tiles
    for (let i = 0; i < w * h; i++) {
      if (tiles[i] !== "G") continue;
      const tx = i % w, ty = (i / w) | 0, N = 6, id = [];
      for (let b = 0; b <= N; b++) for (let a = 0; a <= N; a++) {
        let px = tx * 2 + (a / N) * 2, pz = ty * 2 + (b / N) * 2;
        const d = Math.hypot(px - x, pz - z), k = d < R + 0.1 ? (R + 0.1) / Math.max(d, 0.01) : 1;
        id.push([px, pz, d, k]);
      }
      for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) {
        const q = [id[b * (N + 1) + a], id[(b + 1) * (N + 1) + a], id[(b + 1) * (N + 1) + a + 1], id[b * (N + 1) + a + 1]];
        if (q.every((p) => p[2] < R + 0.1)) continue;
        M.quad(...q.map(([px, pz, d, k]) => { const X = x + (px - x) * k, Z = z + (pz - z) * k; return M.v(X, gy, Z, 0, 1, 0, X, Z, L.tread, Math.min(1, 0.6 + (d * k - R) * 0.4)); }));
      }
    }
    // The lip: heavy iron, bolted down
    M.lathe([[R + 1.1, gy + 0.0, L.rust], [R + 1.05, gy + 0.1, L.iron], [R + 0.35, gy + 0.16, L.iron], [R + 0.1, gy + 0.1, L.iron], [R + 0.0, gy - 0.12, L.rust, 0, 0.8], [R - 0.05, gy - 1.2, L.rust, 0, 0.5], [R * 0.93, gy - 2.6, L.rust, 0, 0.35]], { sides: 56, cx: x, cz: z });
    const n = Math.round(R * 6);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283;
      M.lathe([[0.1, 0, L.rust], [0.1, 0.05, L.iron], [0.06, 0.09, L.iron], [0, 0.09, L.iron]], { sides: 6, cx: x + Math.cos(a) * (R + 0.72), cy: gy + 0.12, cz: z + Math.sin(a) * (R + 0.72) });
    }
    lamps.push({ x, y: gy - 1.2, z, c: 1, p: 26, pit: true });
    for (let k = 0; k < 4; k++) lamps.push({ x: x + Math.cos(k * 1.571 + 0.785) * R, y: gy + 6.5, z: z + Math.sin(k * 1.571 + 0.785) * R, c: k % 2 ? 6 : 4, p: 5 });
    emitters.push({ kind: "pit", x, y: gy - 1.5, z, R });
  }

  // The bake wants the glowing floors as lights too.
  const pools = [];
  for (let i = 0; i < w * h; i++) if (tiles[i] === "~") pools.push(i);
  return {
    chunks: chunks.map((m, k) => { const t = twins.get(m); return m.n ? { ...m.done(), cx: k % CW, cy: (k / CW) | 0, hard: t.hard.n ? t.hard.done() : null, soft: t.soft.n ? t.soft.done() : null } : null; }).filter(Boolean),
    acid: acid.done(), lamps, emitters, fans, pools,
    survey: { ceil: S.ceil, deep: S.deep, top: S.top, low: S.low, grinder, theme: S.theme, area: S.area },
  };
}
