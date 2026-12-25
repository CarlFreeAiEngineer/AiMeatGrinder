// A small mesh builder: plain arrays, no three.js, so a worker can use it.
// Every vertex has a place, a normal, a texture place in metres, and four bytes:
// material layer, daylight (how open it lies, 0 dark to 255), glow (0 none), and which glow colour.

/** The materials, in the order they are stacked in the texture. */
export const LAYERS = ["iron", "rust", "flesh", "membrane", "bone", "tread", "brick", "tile", "copper", "machine", "slab", "mince", "muscle", "hide", "chitin"];
export const L = Object.fromEntries(LAYERS.map((n, i) => [n, i]));

/** A number from 0 to 1 that depends only on what is given. */
export function hash(a, b = 0, c = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647 ^ 0x5bd1e995)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Numbers one after another, the same every time for one seed. */
export function dice(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fade = (t) => t * t * (3 - 2 * t);
export function noise(x, y, z) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const u = fade(x - X), v = fade(y - Y), w = fade(z - Z);
  let r = 0;
  for (let k = 0; k < 2; k++) {
    const a = hash(X, Y, Z + k), b = hash(X + 1, Y, Z + k), c = hash(X, Y + 1, Z + k), d = hash(X + 1, Y + 1, Z + k);
    const p = a + (b - a) * u, q = c + (d - c) * u;
    r += (p + (q - p) * v) * (k ? w : 1 - w);
  }
  return r * 2 - 1;
}

export class Mesh {
  constructor(room = 4096) {
    this.n = 0;
    this.f = new Float32Array(room * 8);
    this.b = new Uint8Array(room * 4);
    this.i = [];
    this.m = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
    this.pal = 0;
  }
  /** Where the pieces that follow go: a corner and three directions. */
  at(ox, oy, oz, X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1]) {
    this.m = [...X, ...Y, ...Z, ox, oy, oz];
    return this;
  }
  v(x, y, z, nx, ny, nz, u, v, layer, ao = 1, glow = 0) {
    if ((this.n + 1) * 8 > this.f.length) {
      const f = new Float32Array(this.f.length * 2), b = new Uint8Array(this.b.length * 2);
      f.set(this.f), b.set(this.b), (this.f = f), (this.b = b);
    }
    const m = this.m, o = this.n * 8, f = this.f, q = this.n * 4, b = this.b;
    f[o] = m[0] * x + m[3] * y + m[6] * z + m[9];
    f[o + 1] = m[1] * x + m[4] * y + m[7] * z + m[10];
    f[o + 2] = m[2] * x + m[5] * y + m[8] * z + m[11];
    f[o + 3] = m[0] * nx + m[3] * ny + m[6] * nz;
    f[o + 4] = m[1] * nx + m[4] * ny + m[7] * nz;
    f[o + 5] = m[2] * nx + m[5] * ny + m[8] * nz;
    f[o + 6] = u, f[o + 7] = v;
    b[q] = layer, b[q + 1] = Math.max(0, Math.min(255, ao * 255)), b[q + 2] = Math.max(0, Math.min(255, glow * 255)), b[q + 3] = this.pal;
    return this.n++;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }

  /** A shape drawn as [out, up, layer] points, pulled along x. Points run from the bottom up. */
  profile(pts, x0, x1, { cols = 1, ao0 = 1, ao1 = 1, uoff = 0, glow = 0, hard = 0.7, roof = true } = {}) {
    let run = 0;
    const H = pts[pts.length - 1][1];
    for (let k = 0; k + 1 < pts.length; k++) {
      const [z0, y0, layer = L.iron, g = glow] = pts[k], [z1, y1] = pts[k + 1];
      const dy = y1 - y0, dz = z1 - z0, len = Math.hypot(dy, dz);
      if (len < 1e-4) continue;
      const ny = -dz / len, nz = dy / len;
      const rows = [];
      const far = Math.max(...pts.map((p) => p[0]));
      for (const [y, z, r] of [[y0, z0, run], [y1, z1, run + len]]) {
        const row = [];
        const low = Math.min(1, hard + 0.3 * Math.min(1, y / 0.8)) * (roof ? Math.min(1, 0.6 + 0.4 * Math.min(1, (H - y) / 1.2)) * (1 - Math.min(0.45, (far - z) * 1.6)) : 1);
        for (let c = 0; c <= cols; c++) {
          const t = c / cols, x = x0 + (x1 - x0) * t;
          const side = Math.min(1, ao0 + t * cols * 0.9) * Math.min(1, ao1 + (1 - t) * cols * 0.9);
          row.push(this.v(x, y, z, 0, ny, nz, x + uoff, -r, layer, low * side, g));
        }
        rows.push(row);
      }
      for (let c = 0; c < cols; c++) this.quad(rows[0][c], rows[0][c + 1], rows[1][c + 1], rows[1][c]);
      run += len;
    }
  }

  /** A box with its edges cut, shaded as if rounded. */
  box(cx, cy, cz, sx, sy, sz, layer, { bevel = 0.03, ao = 1, glow = 0, turn = 0, low = 1 } = {}) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2, e = Math.min(bevel, hx * 0.9, hy * 0.9, hz * 0.9);
    const ids = {};
    const cs = Math.cos(turn), sn = Math.sin(turn);
    const put = (x, y, z, nx, ny, nz, u, v) =>
      this.v(cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs, nx * cs + nz * sn, ny, -nx * sn + nz * cs, u + cx + cz, v - cy, layer, ao * (y < 0 ? low : 1), glow);
    for (const sX of [-1, 1]) for (const sY of [-1, 1]) for (const sZ of [-1, 1]) {
      const k = `${sX}${sY}${sZ}`;
      ids["x" + k] = put(sX * hx, sY * (hy - e), sZ * (hz - e), sX, 0, 0, -sX * sZ * hz, -sY * hy);
      ids["y" + k] = put(sX * (hx - e), sY * hy, sZ * (hz - e), 0, sY, 0, sX * hx, sZ * hz);
      ids["z" + k] = put(sX * (hx - e), sY * (hy - e), sZ * hz, 0, 0, sZ, sX * sZ * hx, -sY * hy);
    }
    const Q = (a, b, c, d, flip) => flip ? this.quad(ids[d], ids[c], ids[b], ids[a]) : this.quad(ids[a], ids[b], ids[c], ids[d]);
    for (const s of [-1, 1]) {
      Q(`x${s}-1-1`, `x${s}1-1`, `x${s}11`, `x${s}-11`, s < 0);
      Q(`y-1${s}-1`, `y-1${s}1`, `y1${s}1`, `y1${s}-1`, s < 0);
      Q(`z-1-1${s}`, `z1-1${s}`, `z11${s}`, `z-11${s}`, s < 0);
      for (const t of [-1, 1]) {
        Q(`x${s}${t}-1`, `y${s}${t}-1`, `y${s}${t}1`, `x${s}${t}1`, s * t < 0);
        Q(`y-1${s}${t}`, `z-1${s}${t}`, `z1${s}${t}`, `y1${s}${t}`, s * t < 0);
        Q(`z${t}-1${s}`, `x${t}-1${s}`, `x${t}1${s}`, `z${t}1${s}`, s * t < 0);
        for (const r of [-1, 1]) {
          const k = `${s}${t}${r}`;
          s * t * r > 0 ? this.tri(ids["x" + k], ids["y" + k], ids["z" + k]) : this.tri(ids["x" + k], ids["z" + k], ids["y" + k]);
        }
      }
    }
  }

  /** A tube through points [x, y, z]; r a number or a function of 0..1. */
  tube(pts, r, layer, { sides = 8, ao = 1, glow = 0, cap = false, squash = 1, uv = 1, aoAt = null } = {}) {
    const R = typeof r === "function" ? r : () => r;
    let px = 0, py = 0, pz = 0, first = true, along = 0;
    const rings = [], n = pts.length;
    let ux = 0, uy = 0, uz = 0;
    for (let k = 0; k < n; k++) {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(n - 1, k + 1)], p = pts[k];
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl, ty /= tl, tz /= tl;
      if (first) {
        if (Math.abs(ty) < 0.9) ux = 0, uy = 1, uz = 0;
        else ux = 1, uy = 0, uz = 0;
        first = false;
      } else along += Math.hypot(p[0] - px, p[1] - py, p[2] - pz);
      const d = ux * tx + uy * ty + uz * tz;
      ux -= d * tx, uy -= d * ty, uz -= d * tz;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul, uy /= ul, uz /= ul;
      const wx = ty * uz - tz * uy, wy = tz * ux - tx * uz, wz = tx * uy - ty * ux;
      const t = k / (n - 1), rad = R(t), ring = [], dr = (R(Math.min(1, t + 0.02)) - R(Math.max(0, t - 0.02))) / (0.04 * Math.max(tl, 0.001) * (n - 1) / 2 + 1e-5);
      const A = ao * (aoAt ? aoAt(t) : 1);
      for (let s = 0; s <= sides; s++) {
        const q = (s / sides) * Math.PI * 2, c = Math.cos(q), e = Math.sin(q) * squash;
        const nx = ux * c + wx * e, ny = uy * c + wy * e, nz = uz * c + wz * e;
        const lx = nx - tx * dr, ly = ny - ty * dr, lz = nz - tz * dr, ll = Math.hypot(lx, ly, lz) || 1;
        ring.push(this.v(p[0] + nx * rad, p[1] + ny * rad, p[2] + nz * rad, lx / ll, ly / ll, lz / ll, (s / sides) * Math.max(0.25, Math.round(rad * 6.28 * 4) / 4) * uv, along * uv, layer, A, glow));
      }
      rings.push(ring);
      px = p[0], py = p[1], pz = p[2];
    }
    for (let k = 0; k + 1 < n; k++) for (let s = 0; s < sides; s++) this.quad(rings[k][s], rings[k][s + 1], rings[k + 1][s + 1], rings[k + 1][s]);
    if (cap) {
      for (const end of [0, n - 1]) {
        const p = pts[end], q = pts[end ? n - 2 : 1];
        const d = [p[0] - q[0], p[1] - q[1], p[2] - q[2]], l = Math.hypot(...d) || 1;
        const c = this.v(p[0], p[1], p[2], d[0] / l, d[1] / l, d[2] / l, 0, 0, layer, ao, glow);
        const rim = rings[end].map((id) => {
          const o = id * 8, m = this.m;
          const id2 = this.v(0, 0, 0, d[0] / l, d[1] / l, d[2] / l, this.f[o + 6], this.f[o + 7] + 0.1, layer, ao, glow);
          this.f.copyWithin(id2 * 8, o, o + 3);
          return id2;
        });
        for (let s = 0; s < sides; s++) end ? this.tri(c, rim[s], rim[s + 1]) : this.tri(c, rim[s + 1], rim[s]);
      }
    }
  }

  /** A shape [radius, up, layer] turned around the up line. */
  lathe(pts, { sides = 16, ao = 1, cx = 0, cy = 0, cz = 0, glow = 0, arc = Math.PI * 2, wobble = null } = {}) {
    let run = 0;
    for (let k = 0; k + 1 < pts.length; k++) {
      const [r0, y0, layer = L.iron, g = glow, a0 = 1] = pts[k], [r1, y1, , , a1 = 1] = pts[k + 1];
      const dr = r1 - r0, dy = y1 - y0, len = Math.hypot(dr, dy) || 1e-4, nr = dy / len, ny = -dr / len;
      const rows = [[r0, y0, run, a0], [r1, y1, run + len, a1]].map(([r, y, t, a]) => {
        const row = [];
        for (let s = 0; s <= sides; s++) {
          const q = (s / sides) * arc, c = Math.cos(q), e = Math.sin(q), w = wobble ? wobble(q, y) : 1;
          row.push(this.v(cx + c * r * w, cy + y, cz + e * r * w, c * nr, ny, e * nr, (q * Math.max(r0, r1, 0.2)), -t, layer, ao * a, g));
        }
        return row;
      });
      for (let s = 0; s < sides; s++) this.quad(rows[0][s + 1], rows[0][s], rows[1][s], rows[1][s + 1]);
      run += len;
    }
  }

  /** A curved, tapering spike: horn, tooth, hook or claw. */
  horn(from, dir, bend, len, r, layer, { sides = 6, steps = 6, ao = 1, flat = 1, tip = 0.04 } = {}) {
    const pts = [];
    const dl = Math.hypot(...dir) || 1;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      pts.push([0, 1, 2].map((a) => from[a] + (dir[a] / dl) * len * t + bend[a] * t * t * len));
    }
    this.tube(pts, (t) => r * (1 - t) ** 0.8 + r * tip, layer, { sides, ao, squash: flat, aoAt: (t) => 0.55 + 0.45 * Math.min(1, t * 3) });
  }

  /** A sheet of nu by nv squares; f(u, v) gives [x, y, z]. Normals come from the shape. */
  sheet(nu, nv, f, layer, { su = 1, sv = 1, ao = null, glow = 0, uoff = 0, voff = 0 } = {}) {
    const P = [];
    for (let j = -1; j <= nv + 1; j++) for (let i = -1; i <= nu + 1; i++) P.push(f(i / nu, j / nv));
    const W = nu + 3, at = (i, j) => P[(j + 1) * W + i + 1];
    const base = this.n;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const p = at(i, j), a = at(i + 1, j), b = at(i - 1, j), c = at(i, j + 1), d = at(i, j - 1);
      const x1 = a[0] - b[0], y1 = a[1] - b[1], z1 = a[2] - b[2], x2 = c[0] - d[0], y2 = c[1] - d[1], z2 = c[2] - d[2];
      let nx = y1 * z2 - z1 * y2, ny = z1 * x2 - x1 * z2, nz = x1 * y2 - y1 * x2;
      const l = Math.hypot(nx, ny, nz) || 1;
      this.v(p[0], p[1], p[2], nx / l, ny / l, nz / l, uoff + (i / nu) * su, voff - (j / nv) * sv, typeof layer === "function" ? layer(i / nu, j / nv) : layer, ao ? ao(i / nu, j / nv, p) : 1, glow);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i;
      this.quad(a, a + 1, a + nu + 2, a + nu + 1);
    }
  }

  /** The finished arrays, ready to hand from a worker to the page. */
  done() {
    return { f: this.f.slice(0, this.n * 8), b: this.b.slice(0, this.n * 4), i: this.n > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i) };
  }
}
