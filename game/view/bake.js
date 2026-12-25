// Works out how the lamps light the place, once, as a box of light: one value per metre, with the
// direction it mostly comes from. Everything drawn (walls, creatures, blood, fog) reads this box.
// No three.js here; this runs in a worker.
import { THROWS } from "./city.js";

const half = (() => {
  const f = new Float32Array(1), u = new Uint32Array(f.buffer);
  return (v) => {
    f[0] = v < 0 ? 0 : v > 60000 ? 60000 : v;
    const x = u[0], e = ((x >> 23) & 255) - 112;
    if (e <= 0) return e < -9 ? 0 : (((x & 0x7fffff) | 0x800000) >> (14 - e));
    return (e << 10) | ((x >> 13) & 0x3ff);
  };
})();

export function bakeLight(map, survey, lamps, pools) {
  const { w, h, tiles, floor } = map, { ceil, top, low, grinder, theme } = survey;
  const y0 = Math.min(low, grinder ? grinder.floor - 4 : 0) - 1, y1 = top + 1;
  const NX = w * 2, NZ = h * 2, NY = Math.min(28, Math.ceil(y1 - y0)), sy = (y1 - y0) / NY, N = NX * NY * NZ;
  const solid = new Uint8Array(N);
  const at = (x, y, z) => (z * NY + y) * NX + x;
  const wall = new Uint8Array(w * h);
  const f2 = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) wall[i] = tiles[i] === "#" ? 1 : 0, f2[i] = tiles[i] === "G" ? (grinder.floor - 3) : floor[i];
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    const i = (z >> 1) * w + (x >> 1);
    for (let y = 0; y < NY; y++) {
      const Y = y0 + (y + 0.5) * sy;
      solid[at(x, y, z)] = wall[i] || Y < f2[i] - 0.1 || Y > ceil[i] + 0.1 ? 1 : 0;
    }
  }
  const R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N), DX = new Float32Array(N), DY = new Float32Array(N), DZ = new Float32Array(N), DW = new Float32Array(N);

  const clear = (ax, ay, az, bx, by, bz) => {
    const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz), n = Math.ceil(d / 0.6);
    for (let k = 1; k < n; k++) {
      const t = k / n, X = (ax + dx * t) * 0.5, Z = (az + dz * t) * 0.5, i = (Z | 0) * w + (X | 0), Y = ay + dy * t;
      if (wall[i] || Y < f2[i] - 0.05 || Y > ceil[i]) return 0;
    }
    return 1;
  };
  const shine = (l, col, power, reach, soft) => {
    const xa = Math.max(0, Math.floor((l.x - reach))), xb = Math.min(NX - 1, Math.ceil(l.x + reach)), za = Math.max(0, Math.floor(l.z - reach)), zb = Math.min(NZ - 1, Math.ceil(l.z + reach));
    const ya = Math.max(0, Math.floor((l.y - reach - y0) / sy)), yb = Math.min(NY - 1, Math.ceil((l.y + reach - y0) / sy));
    for (let z = za; z <= zb; z++) for (let x = xa; x <= xb; x++) for (let y = ya; y <= yb; y++) {
      const q = at(x, y, z);
      if (solid[q]) continue;
      const X = x + 0.5, Y = y0 + (y + 0.5) * sy, Z = z + 0.5;
      const dx = l.x - X, dy = l.y - Y, dz = l.z - Z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > reach * reach) continue;
      let v = 1;
      if (d2 > 1.4) v = soft ? (clear(X, Y, Z, l.x + 0.4, l.y, l.z + 0.3) + clear(X, Y, Z, l.x - 0.4, l.y, l.z - 0.3)) / 2 : clear(X, Y, Z, l.x, l.y, l.z);
      if (!v) continue;
      const e = 1 - (d2 / (reach * reach)) ** 2, p = (v * power * e * e) / (1 + d2 * 0.55), d = Math.sqrt(d2) + 1e-3;
      R[q] += col[0] * p, G[q] += col[1] * p, B[q] += col[2] * p;
      const lum = p * (col[0] * 0.4 + col[1] * 0.5 + col[2] * 0.2);
      DX[q] += (dx / d) * lum, DY[q] += (dy / d) * lum, DZ[q] += (dz / d) * lum, DW[q] += lum;
    }
  };
  for (const l of lamps) shine(l, THROWS[l.c], l.p, l.small ? 6 : l.pit ? 17 : 15, !l.small);
  for (const i of pools) shine({ x: (i % w) * 2 + 1, y: floor[i] + 0.5, z: ((i / w) | 0) * 2 + 1 }, THROWS[2], 0.85, 4.5, false);

  // Light that has bounced: spread it from cell to cell, a little lost at every step.
  let ir = new Float32Array(N), ig = new Float32Array(N), ib = new Float32Array(N);
  const go = [1, -1, NX, -NX, NX * NY, -NX * NY];
  let nr = new Float32Array(N), ng = new Float32Array(N), nb = new Float32Array(N);
  for (let k = 0; k < 9; k++) {
    for (let z = 1; z < NZ - 1; z++) for (let y = 1; y < NY - 1; y++) {
      let q = at(1, y, z);
      for (let x = 1; x < NX - 1; x++, q++) {
        if (solid[q]) continue;
        let r = 0, g = 0, b = 0;
        for (let s = 0; s < 6; s++) {
          const o = q + go[s];
          if (solid[o]) r += ir[q] * 0.55, g += ig[q] * 0.5, b += ib[q] * 0.48;
          else r += ir[o], g += ig[o], b += ib[o];
        }
        nr[q] = (r / 6) * 0.97 + R[q] * 0.075, ng[q] = (g / 6) * 0.97 + G[q] * 0.075, nb[q] = (b / 6) * 0.97 + B[q] * 0.075;
      }
    }
    let t = ir; ir = nr, nr = t, t = ig, ig = ng, ng = t, t = ib, ib = nb, nb = t;
  }
  const light = new Uint16Array(N * 4), dir = new Uint8Array(N * 4);
  const FOG = { iron: 0.8, flesh: 1.15, furnace: 1.1, acid: 1.3, bone: 0.8, cold: 1.25, drain: 1.15 };
  // The haze of a place never quite goes black.
  const DIM = { iron: [0.05, 0.06, 0.075], flesh: [0.09, 0.03, 0.035], furnace: [0.09, 0.04, 0.02], acid: [0.035, 0.075, 0.03], bone: [0.075, 0.06, 0.045], cold: [0.04, 0.065, 0.09], drain: [0.08, 0.04, 0.03] };
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    const i = (z >> 1) * w + (x >> 1), dim = DIM[theme[i]] ?? DIM.iron, fog = FOG[theme[i]] ?? 1;
    for (let y = 0; y < NY; y++) {
      const q = at(x, y, z);
      if (solid[q]) continue;
      R[q] += ir[q] + dim[0], G[q] += ig[q] + dim[1], B[q] += ib[q] + dim[2];
      const up = y0 + (y + 0.5) * sy - f2[i], l = DW[q] + (ir[q] + ig[q] + ib[q]) * 0.4 + 0.06;
      DX[q] /= l, DY[q] /= l, DZ[q] /= l;
      DW[q] = fog * (0.45 + 0.9 * Math.exp(-Math.max(0, up) / 1.6));
    }
  }
  // Let light run a little into the walls, so that smoothing between cells never drags in black.
  const known = new Uint8Array(N);
  for (let q = 0; q < N; q++) known[q] = solid[q] ? 0 : 1;
  for (let pass = 0; pass < 2; pass++) {
    const add = [];
    for (let z = 1; z < NZ - 1; z++) for (let y = 1; y < NY - 1; y++) for (let x = 1; x < NX - 1; x++) {
      const q = at(x, y, z);
      if (known[q]) continue;
      let r = 0, g = 0, b = 0, X = 0, Y = 0, Z = 0, n = 0;
      for (let s = 0; s < 6; s++) { const o = q + go[s]; if (known[o]) r += R[o], g += G[o], b += B[o], X += DX[o], Y += DY[o], Z += DZ[o], n++; }
      if (n) add.push(q, r / n, g / n, b / n, X / n, Y / n, Z / n);
    }
    for (let k = 0; k < add.length; k += 7) { const q = add[k]; R[q] = add[k + 1], G[q] = add[k + 2], B[q] = add[k + 3], DX[q] = add[k + 4], DY[q] = add[k + 5], DZ[q] = add[k + 6], known[q] = 1, DW[q] = 0; }
  }
  for (let q = 0; q < N; q++) {
    light[q * 4] = half(R[q]), light[q * 4 + 1] = half(G[q]), light[q * 4 + 2] = half(B[q]), light[q * 4 + 3] = half(DW[q]);
    dir[q * 4] = DX[q] * 127 + 128, dir[q * 4 + 1] = DY[q] * 127 + 128, dir[q * 4 + 2] = DZ[q] * 127 + 128, dir[q * 4 + 3] = solid[q] ? 0 : 255;
  }
  return { light, dir, size: [NX, NY, NZ], y0, y1 };
}
