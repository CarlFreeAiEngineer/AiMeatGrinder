// Turns a body described as soft blobs along bones into one smooth skin, ready to bend.
// No three.js here; this runs in a worker.
import { noise } from "./mesh.js";

const N = 16; // numbers kept per blob

export class Clay {
  constructor() {
    this.bones = []; // { name, parent, at }
    this.blobs = []; // [ax ay az bx by bz ra rb k flesh alt part bone cut squashZ shape]
    this.bits = []; // hard pieces with their own skin: teeth, horns, claws, eyes, stumps
    this.paint = null; // (x, y, z, part, flesh, alt) => [flesh, alt] where the cloth has a pattern, or null
    this.lump = [0.012, 4]; // how knobbly, and how fine
  }
  bone(name, parent, at) { this.bones.push({ name, parent: parent === null ? -1 : this.idx(parent), at }); return this; }
  idx(name) {
    const i = this.bones.findIndex((b) => b.name === name);
    if (i < 0) throw new Error("No bone " + name);
    return i;
  }
  /** A tapered capsule from a to b. */
  cap(bone, a, b, ra, rb, { k = 0.04, flesh = 0, alt = 0, part = 0, cut = 0 } = {}) {
    this.blobs.push([...a, ...b, ra, rb, k, flesh, alt, part, this.idx(bone), cut, 1, 0]);
    return this;
  }
  /** An egg shape. */
  egg(bone, c, r, { k = 0.04, flesh = 0, alt = 0, part = 0, cut = 0, turn = 0 } = {}) {
    this.blobs.push([...c, ...r, 0, turn, k, flesh, alt, part, this.idx(bone), cut, 1, 1]);
    return this;
  }
  /** A stretch of limb: a core, and bellies of muscle lying around it. */
  limb(bone, a, b, r0, r1, { bellies = 4, bulge = 0.62, k = 0.025, turn = 0, lean = 0.42, ...o } = {}) {
    this.cap(bone, a, b, r0 * 0.72, r1 * 0.85, { k: k * 1.5, ...o });
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(...d), t = d.map((v) => v / len);
    let u = Math.abs(t[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0];
    const dt = u[0] * t[0] + u[1] * t[1] + u[2] * t[2];
    u = u.map((v, i) => v - t[i] * dt);
    const ul = Math.hypot(...u); u = u.map((v) => v / ul);
    const w = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    for (let q = 0; q < bellies; q++) {
      const an = turn + (q / bellies) * 6.283, c = Math.cos(an), s = Math.sin(an), up = 0.06 + 0.12 * (q % 2), dn = up + lean + 0.14 * ((q * 7) % 3) / 2;
      const P = (f, off) => [0, 1, 2].map((i) => a[i] + d[i] * f + (u[i] * c + w[i] * s) * off);
      const at = (f) => r0 + (r1 - r0) * f;
      this.cap(bone, P(up, at(up) * bulge), P(dn, at(dn) * bulge * 0.95), at(up) * 0.5, at(dn) * 0.42, { k, ...o });
    }
    return this;
  }
  /** Teeth, horns, claws, spikes. kind: 1 bone, 2 iron, 5 flesh. */
  horn(bone, from, dir, bend, len, r, { part = 0, kind = 1, sides = 6, steps = 5, flat = 1, group = 0 } = {}) {
    this.bits.push({ t: "horn", bone: this.idx(bone), from, dir, bend, len, r, part, kind, sides, steps, flat, group });
    return this;
  }
  /** A ball: an eye or a boil. kind 3 glows. */
  ball(bone, at, r, { part = 0, kind = 3, squash = 1, group = 0 } = {}) { this.bits.push({ t: "ball", bone: this.idx(bone), at, r, part, kind, squash, group }); return this; }
  /** A tube along points, stiff; `round` closes its ends like a balloon's. */
  rod(bone, pts, r, { part = 0, kind = 2, sides = 6, r1 = r, group = 0, round = 0 } = {}) { this.bits.push({ t: "rod", bone: this.idx(bone), pts, r, r1, part, kind, sides, group, round }); return this; }
  /** Where a part tears off: meat and splintered bone on both sides. */
  tear(part, inner, outer, at, dir, r) { this.bits.push({ t: "tear", part, bone: this.idx(inner), other: this.idx(outer), at, dir, r }); return this; }
}

function prepare(clay) {
  const n = clay.blobs.length, P = new Float32Array(n * N);
  clay.blobs.forEach((b, i) => P.set(b, i * N));
  return { P, n };
}

/** Distance to one blob. */
function one(P, o, x, y, z) {
  if (P[o + 15] === 1) {
    let dx = x - P[o], dy = y - P[o + 1];
    const dz = z - P[o + 2], t = P[o + 7];
    if (t) { const c = Math.cos(t), s = Math.sin(t), q = dx * c + dy * s; dy = -dx * s + dy * c, dx = q; }
    const a = P[o + 3], b = P[o + 4], c = P[o + 5];
    const k0 = Math.sqrt((dx / a) ** 2 + (dy / b) ** 2 + (dz / c) ** 2);
    const k1 = Math.sqrt((dx / (a * a)) ** 2 + (dy / (b * b)) ** 2 + (dz / (c * c)) ** 2);
    return k1 < 1e-6 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1;
  }
  const bx = P[o + 3] - P[o], by = P[o + 4] - P[o + 1], bz = P[o + 5] - P[o + 2], px = x - P[o], py = y - P[o + 1], pz = z - P[o + 2];
  const L = bx * bx + by * by + bz * bz;
  let t = L > 1e-9 ? (px * bx + py * by + pz * bz) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - bx * t, dy = py - by * t, dz = pz - bz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (P[o + 6] + (P[o + 7] - P[o + 6]) * t);
}

/**
 * @param {Clay} clay
 * @param {number} cell how fine the skin is, in metres
 */
export function skin(clay, cell, bitScale = 1) {
  const { P, n } = prepare(clay);
  const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (let i = 0; i < n; i++) {
    const o = i * N;
    if (P[o + 13]) continue;
    const egg = P[o + 15] === 1;
    for (let a = 0; a < 3; a++) {
      const r = egg ? Math.max(P[o + 3], P[o + 4], P[o + 5]) : Math.max(P[o + 6], P[o + 7]);
      lo[a] = Math.min(lo[a], P[o + a] - r, egg ? 9 : P[o + 3 + a] - r), hi[a] = Math.max(hi[a], P[o + a] + r, egg ? -9 : P[o + 3 + a] + r);
    }
  }
  const pad = cell * 3 + 0.03;
  const nx = Math.ceil((hi[0] - lo[0] + pad * 2) / cell / 8) * 8, ny = Math.ceil((hi[1] - lo[1] + pad * 2) / cell / 8) * 8, nz = Math.ceil((hi[2] - lo[2] + pad * 2) / cell / 8) * 8;
  const ox = lo[0] - pad, oy = lo[1] - pad, oz = lo[2] - pad;
  const W = nx + 1, H = ny + 1, V = new Float32Array(W * H * (nz + 1)).fill(1);
  const [amp, fine] = clay.lump;
  const list = new Int32Array(n);
  let m = 0;
  const field = (x, y, z) => {
    let d = 1;
    for (let q = 0; q < m; q++) {
      const o = list[q], e = one(P, o, x, y, z), k = P[o + 8];
      if (P[o + 13]) {
        const h = Math.max(0, k - Math.abs(-e - d)) / k;
        d = Math.max(-e, d) + h * h * k * 0.25;
      } else {
        const h = Math.max(0, k - Math.abs(e - d)) / k;
        d = Math.min(e, d) - h * h * k * 0.25;
      }
    }
    if (d < 0.2) d += amp * noise(x * fine * 2.2 + 5, y * fine * 2.2, z * fine * 2.2 + 9) + amp * 0.45 * noise(x * fine * 5.1, y * fine * 5.1 + 3, z * fine * 5.1);
    return d;
  };
  const gather = (x, y, z, r) => {
    m = 0;
    for (let i = 0; i < n; i++) if (one(P, i * N, x, y, z) < r + P[i * N + 8]) list[m++] = i * N;
  };
  // Which blobs matter in each block of 8 cells
  const blocks = [], rad = cell * 4 * 1.7321;
  for (let bz = 0; bz < nz; bz += 8) for (let by = 0; by < ny; by += 8) for (let bx = 0; bx < nx; bx += 8) {
    const cx = ox + (bx + 4) * cell, cy = oy + (by + 4) * cell, cz = oz + (bz + 4) * cell;
    gather(cx, cy, cz, rad * 1.25 + 0.06);
    if (!m) continue;
    const d = field(cx, cy, cz);
    if (Math.abs(d) > rad * 1.5 + 0.09) { if (d < 0) fill(bx, by, bz, -1); continue; }
    blocks.push([bx, by, bz, list.slice(0, m)]);
    for (let z = 0; z <= 8; z++) for (let y = 0; y <= 8; y++) {
      let i = ((bz + z) * H + by + y) * W + bx;
      for (let x = 0; x <= 8; x++, i++) V[i] = field(ox + (bx + x) * cell, oy + (by + y) * cell, oz + (bz + z) * cell);
    }
  }
  function fill(bx, by, bz, v) { for (let z = 1; z < 8; z++) for (let y = 1; y < 8; y++) for (let x = 1; x < 8; x++) V[((bz + z) * H + by + y) * W + bx + x] = v; }

  // Surface nets: one point in every cell the skin passes through
  const cellId = new Int32Array(W * H * (nz + 1)).fill(-1);
  const pos = [], nor = [], ao = [], wei = [], ind = [], aux = [], idx = [];
  const nb = clay.bones.length, bw = new Float32Array(nb), S = clay.soft ?? 0.03;
  const put = (x, y, z) => {
    const e = Math.max(0.006, cell * 0.35);
    let gx = field(x + e, y, z) - field(x - e, y, z), gy = field(x, y + e, z) - field(x, y - e, z), gz = field(x, y, z + e) - field(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l, gy /= l, gz /= l;
    // Slide onto the true surface
    const off = Math.max(-cell, Math.min(cell, field(x, y, z)));
    x -= gx * off, y -= gy * off, z -= gz * off;
    let a = 1;
    for (const s of [0.025, 0.06, 0.13]) a -= Math.max(0, s - field(x + gx * s, y + gy * s, z + gz * s)) / s * 0.36;
    bw.fill(0);
    let tw = 0, fl = 0, al = 0, best = 9, part = 0;
    for (let q = 0; q < m; q++) {
      const o = list[q], d = one(P, o, x, y, z);
      if (P[o + 13]) { if (d < 0.03 && d > -0.03) fl += 0; continue; }
      const w = Math.exp(-Math.max(0, d) / S);
      if (d < best) best = d, part = P[o + 11];
      bw[P[o + 12]] += w, tw += w, fl += w * P[o + 9], al += w * P[o + 10];
    }
    tw ||= 1;
    const dye = clay.paint?.(x, y, z, part, fl / tw, al / tw); if (dye) fl = dye[0] * tw, al = dye[1] * tw;
    const top = [];
    for (let b = 0; b < nb; b++) if (bw[b] > 0) top.push([bw[b], b]);
    top.sort((p, q) => q[0] - p[0]);
    top.length = Math.min(4, top.length);
    const s = top.reduce((v, t) => v + t[0], 0) || 1;
    let left = 255;
    for (let q = 0; q < 4; q++) {
      const v = q < top.length ? Math.round((top[q][0] / s) * 255) : 0;
      wei.push(v), left -= v, ind.push(q < top.length ? top[q][1] : 0);
    }
    wei[wei.length - 4] += left;
    pos.push(x, y, z), nor.push(gx * 127, gy * 127, gz * 127), ao.push(Math.max(0.08, a));
    aux.push(Math.min(255, (fl / tw) * 255), Math.min(255, (al / tw) * 255), part, 0);
    return pos.length / 3 - 1;
  };
  for (const [bx, by, bz, keep] of blocks) {
    list.set(keep), (m = keep.length);
    for (let z = bz; z < bz + 8; z++) for (let y = by; y < by + 8; y++) for (let x = bx; x < bx + 8; x++) {
      const i = (z * H + y) * W + x;
      let mask = 0, sx = 0, sy = 0, sz = 0, c = 0;
      const g = [V[i], V[i + 1], V[i + W], V[i + W + 1], V[i + W * H], V[i + W * H + 1], V[i + W * H + W], V[i + W * H + W + 1]];
      for (let q = 0; q < 8; q++) if (g[q] < 0) mask |= 1 << q;
      if (mask === 0 || mask === 255) continue;
      for (const [a, b] of EDGES) {
        if ((g[a] < 0) === (g[b] < 0)) continue;
        const t = g[a] / (g[a] - g[b]);
        sx += (a & 1) + ((b & 1) - (a & 1)) * t, sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t, sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t, c++;
      }
      cellId[i] = put(ox + (x + sx / c) * cell, oy + (y + sy / c) * cell, oz + (z + sz / c) * cell);
    }
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? idx.push(a, b, c, a, c, d) : idx.push(a, c, b, a, d, c); };
  const sy1 = W, sz1 = W * H;
  for (const [bx, by, bz] of blocks) for (let z = bz; z < bz + 8; z++) for (let y = by; y < by + 8; y++) for (let x = bx; x < bx + 8; x++) {
    const i = (z * H + y) * W + x;
    if (cellId[i] < 0) continue;
    const v = V[i] < 0;
    if (y && z && v !== V[i + 1] < 0) quad(cellId[i], cellId[i - sy1], cellId[i - sy1 - sz1], cellId[i - sz1], v);
    if (x && z && v !== V[i + sy1] < 0) quad(cellId[i], cellId[i - sz1], cellId[i - sz1 - 1], cellId[i - 1], v);
    if (x && y && v !== V[i + sz1] < 0) quad(cellId[i], cellId[i - 1], cellId[i - 1 - sy1], cellId[i - sy1], v);
  }

  // ---- hard pieces ----
  const vert = (p, q, bone, part, kind, a, group = 0) => {
    pos.push(...p), nor.push(q[0] * 127, q[1] * 127, q[2] * 127), ao.push(a), wei.push(255, 0, 0, 0), ind.push(bone, 0, 0, 0), aux.push(kind === 5 ? 255 : 0, group * 16, part, kind);
    return pos.length / 3 - 1;
  };
  const tube = (pts, R, sides, bone, part, kind, flat, group, dark = true) => {
    let u = null, prev = null;
    for (let k = 0; k < pts.length; k++) {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
      let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const l = Math.hypot(...t) || 1; t = t.map((v) => v / l);
      u ??= Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const d = u[0] * t[0] + u[1] * t[1] + u[2] * t[2];
      u = u.map((v, i) => v - t[i] * d);
      const ul = Math.hypot(...u) || 1; u = u.map((v) => v / ul);
      const w = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
      const f = k / (pts.length - 1), r = R(f), ring = [];
      for (let s = 0; s < sides; s++) {
        const an = (s / sides) * 6.283, c = Math.cos(an), e = Math.sin(an);
        const q = [0, 1, 2].map((i) => u[i] * c + w[i] * e);
        ring.push(vert([0, 1, 2].map((i) => pts[k][i] + (u[i] * c + w[i] * e * flat) * r), q, bone, part, kind, dark ? 0.35 + 0.65 * Math.min(1, f * 3) : 0.9, group));
      }
      if (prev) for (let s = 0; s < sides; s++) { const s2 = (s + 1) % sides; idx.push(prev[s], prev[s2], ring[s2], prev[s], ring[s2], ring[s]); }
      prev = ring;
    }
    const tip = vert(pts[pts.length - 1], [0, 1, 0], bone, part, kind, 1, group);
    for (let s = 0; s < sides; s++) idx.push(prev[s], prev[(s + 1) % sides], tip);
  };
  const ball = (at, r, bone, part, kind, squash, group, rough = 0) => {
    const A = 9, B = 6, id = [];
    for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) {
      const a = (i / A) * 6.283, e = (j / B - 0.5) * 3.1416, q = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)];
      const R = r * (1 + rough * noise(q[0] * 2 + at[0] * 9, q[1] * 2, q[2] * 2 + at[2] * 9));
      id.push(vert([at[0] + q[0] * R * squash, at[1] + q[1] * R, at[2] + q[2] * R], q, bone, part, kind, rough ? 0.8 : 1, group));
    }
    for (let j = 0; j < B; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i; idx.push(id[a], id[a + A + 1], id[a + A + 2], id[a], id[a + A + 2], id[a + 1]); }
  };
  for (const b of clay.bits) {
    if (b.t === "horn") {
      const steps = Math.max(2, Math.round(b.steps * bitScale)), sides = Math.max(3, Math.round(b.sides * bitScale));
      if (bitScale < 0.5 && b.len < 0.07) continue;
      const dl = Math.hypot(...b.dir), pts = [];
      for (let k = 0; k <= steps; k++) { const t = k / steps; pts.push([0, 1, 2].map((a) => b.from[a] + (b.dir[a] / dl) * b.len * t + b.bend[a] * t * t * b.len)); }
      tube(pts, (t) => b.r * ((1 - t) ** 0.75 + 0.03), sides, b.bone, b.part, b.kind, b.flat, b.group);
    } else if (b.t === "ball") ball(b.at, b.r, b.bone, b.part, b.kind, b.squash, b.group);
    else if (b.t === "rod") tube(b.pts, (t) => (b.r + (b.r1 - b.r) * t) * (b.round ? Math.sqrt(1 - Math.abs(2 * t - 1) ** 5 * 0.97) : 1), b.sides, b.bone, b.part, b.kind, 1, b.group, false);
    else if (b.t === "tear") {
      for (const [id, bone, s] of [[16 + b.part, b.bone, 1], [32 + b.part, b.other, -1]]) {
        const d = b.dir.map((v) => v * s);
        ball(b.at.map((v, i) => v - d[i] * b.r * 0.35), b.r * 1.02, bone, id, 4, 1, 0, 0.5);
        tube([0, 0.4, 0.75, 1].map((t) => b.at.map((v, i) => v - d[i] * b.r * 0.5 + d[i] * b.r * 1.75 * t)), (t) => b.r * (0.3 - 0.12 * t + (t > 0.9 ? -0.08 : 0)), 6, bone, id, 1, 1, 0);
        for (let q = 0; q < 5; q++) {
          const a = q * 1.26 + b.part, e = [Math.cos(a), Math.sin(a * 1.7) * 0.5, Math.sin(a)];
          const from = b.at.map((v, i) => v + e[i] * b.r * 0.65 - d[i] * b.r * 0.1);
          tube([0, 0.5, 1].map((t) => from.map((v, i) => v + (d[i] * 0.9 + e[i] * 0.35) * b.r * (0.6 + 0.5 * (q % 3)) * t - (i === 1 ? t * t * b.r * 0.5 : 0))), (t) => b.r * 0.16 * (1 - t * 0.8), 4, bone, id, 5, 1, 0);
        }
      }
    }
  }
  const count = pos.length / 3, na = new Int8Array(count * 4);
  for (let i = 0; i < count; i++) na[i * 4] = nor[i * 3], na[i * 4 + 1] = nor[i * 3 + 1], na[i * 4 + 2] = nor[i * 3 + 2], na[i * 4 + 3] = ao[i] * 127;
  return { pos: new Float32Array(pos), nor: na, wei: new Uint8Array(wei), ind: new Uint8Array(ind), aux: new Uint8Array(aux), idx: count > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) };
}
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
