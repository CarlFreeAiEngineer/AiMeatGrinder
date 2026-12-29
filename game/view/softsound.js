// The gentle view's sounds, under the same names as the harsh ones: squeaks, boinks, pops, slide whistles
// and a music box. Worked out from waves like the rest; nothing is loaded.
const TAU = Math.PI * 2, rnd = Math.random, white = () => rnd() * 2 - 1;

/** A voice whose pitch may wander: call it once a sample with the pitch wanted now. */
const voice = (rate) => { let p = 0; return (f, shape = 0) => { p += f / rate; const s = Math.sin(TAU * p); return shape ? Math.tanh(s * (1 + shape * 4)) * 0.8 : s; }; };
const fall = (t, k) => (t < 0 ? 0 : Math.exp(-t * k)), swell = (t, a) => Math.min(1, Math.max(0, t) / a);
/** The squeak of a rubber toy: a reedy note that jumps up and sags, a little hoarse. */
const squeak = (rate, f, len, { bend = 0.5, back = 0.35 } = {}) => {
  const v = voice(rate), w = voice(rate);
  return (t) => { if (t < 0 || t > len) return 0; const u = t / len, q = f * (1 + bend * Math.sin(Math.min(1, u * 1.7) * 1.57) - back * u * u) * (1 + 0.012 * Math.sin(TAU * 38 * t)); return (v(q, 0.35) * 0.7 + w(q * 2.01) * 0.3 + white() * 0.05) * swell(t, 0.008) * Math.min(1, (1 - u) * 6); };
};
/** A spring let go: boink. */
const boink = (rate, f, { wob = 0.32, speed = 17, die = 7 } = {}) => { const v = voice(rate), w = voice(rate); return (t) => { if (t < 0) return 0; const q = f * (1 + 0.9 * fall(t, 28)) * (1 + wob * Math.sin(TAU * speed * t) * fall(t, die * 0.6)); return (v(q, 0.12) + w(q * 2.76) * 0.25 * fall(t, 16)) * fall(t, die) * swell(t, 0.002); }; };
/** A bubble: a short note rushing upward. */
const pop = (rate, f) => { const v = voice(rate); return (t) => (t < 0 || t > 0.09 ? 0 : v(f * (1 + t * 16)) * fall(t, 34) * swell(t, 0.002)); };
const bell = (f) => (t) => (t < 0 ? 0 : (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 3.01 * t) * fall(t, 6) + 0.14 * Math.sin(TAU * f * 5.4 * t) * fall(t, 14)) * fall(t, 3.6) * swell(t, 0.002));
/** A lip-blown raspberry. */
const raspberry = (rate, f, len) => { const v = voice(rate); let y = 0; return (t) => { if (t < 0 || t > len) return 0; const u = t / len, flap = 0.5 + 0.5 * Math.sin(TAU * (26 - 8 * u) * t); y += (white() - y) * 0.25; return (v(f * (1 - 0.35 * u) * (1 + 0.1 * flap), 0.9) * (0.35 + 0.65 * flap) + y * flap * 0.8) * swell(t, 0.01) * Math.min(1, (1 - u) * 5); }; };
/** A quack: a buzzing reed through a small open beak. */
const quack = (rate, f, len) => { let p = 0, a = 0, b = 0; const w = 2 * Math.sin((Math.PI * 1350) / rate); return (t) => { if (t < 0 || t > len) return 0; const u = t / len; p += (f * (1.12 - 0.35 * u)) / rate; const x = ((p % 1) * 2 - 1) * (0.75 + 0.25 * Math.sin(TAU * 52 * t)); a += w * b, b += w * (x - a - 0.28 * b); return Math.tanh((b * 0.8 + a * 0.35 + x * 0.12) * 1.1) * swell(t, 0.008) * Math.min(1, (1 - u) * 5) * 0.8; }; };
const slide = (rate, f0, f1, len) => { const v = voice(rate); return (t) => { if (t < 0 || t > len) return 0; const u = t / len; return (v(f0 * (f1 / f0) ** u * (1 + 0.018 * Math.sin(TAU * 6.5 * t))) + white() * 0.05) * swell(t, 0.03) * Math.min(1, (1 - u) * 8); }; };

/** @param {(name: string, count: number, seconds: number, build: () => (t: number) => number, gain: number) => void} many */
export function softBank(many, rate) {
  const some = (a, b) => a + rnd() * (b - a);
  many("slap", 5, 0.45, () => boink(rate, some(210, 430)), 0.55); // a pillow lands
  many("crunch", 5, 0.5, () => { const b = boink(rate, some(130, 220), { wob: 0.45, speed: 13, die: 6 }), s = squeak(rate, some(700, 1050), 0.16); return (t) => b(t) + s(t - 0.03) * 0.8; }, 0.7);
  many("tear", 3, 0.75, () => { const s = squeak(rate, some(420, 600), 0.42, { bend: 1.3, back: 0 }), p = pop(rate, some(300, 420)), b = boink(rate, some(300, 380)); return (t) => s(t) * (0.7 + 0.3 * Math.sin(TAU * 24 * t)) + p(t - 0.43) * 2 + b(t - 0.46) * 0.6; }, 0.7); // stretched, then off
  many("splat", 4, 0.95, () => { const w = slide(rate, some(1100, 1400), 260, 0.5), r = raspberry(rate, some(105, 150), 0.38); return (t) => w(t) * 0.7 + r(t - 0.5); }, 0.75); // down it goes
  many("nailgun", 4, 0.26, () => { const l = Array.from({ length: 3 }, (_, k) => [k * 0.055 + rnd() * 0.02, pop(rate, some(420, 900))]); return (t) => l.reduce((v, [at, p]) => v + p(t - at), 0); }, 0.45); // bubbles
  many("scatter", 3, 0.7, () => { const h = raspberry(rate, some(300, 380), 0.3), p = pop(rate, 220); return (t) => p(t) * 2 + white() * fall(t, 60) * 0.8 + h(t - 0.05) * 0.6 + (t > 0.05 ? white() * fall(t - 0.05, 9) * 0.12 : 0); }, 0.75); // a party popper
  many("lance", 3, 0.6, () => { const s = slide(rate, some(260, 330), some(900, 1200), 0.3), b = boink(rate, some(330, 460), { speed: 22 }); return (t) => s(t) * 0.8 + b(t - 0.3); }, 0.6); // bwoop
  many("mortar", 3, 0.4, () => { const v = voice(rate), s = squeak(rate, some(900, 1200), 0.12); return (t) => v(90 + 420 * fall(t, 26)) * fall(t, 13) * swell(t, 0.002) * 1.3 + s(t - 0.1) * 0.4; }, 0.7); // thoomp
  many("blast", 3, 1.5, () => { const w = [0, 4, 7, 12, 16].map((n, k) => [0.1 + k * 0.07, bell(784 * 2 ** (n / 12))]), b = boink(rate, 90, { wob: 0.5, speed: 9, die: 4 }); let y = 0; return (t) => { y += (white() - y) * 0.09; return y * 3 * fall(t, 9) + b(t) * 0.9 + w.reduce((v, [at, f]) => v + f(t - at) * 0.35, 0); }; }, 0.8); // pie, and a flourish
  many("spit", 4, 0.4, () => { const q = quack(rate, some(330, 400), 0.26); return (t) => q(t); }, 0.6); // QUACK
  many("crush", 3, 1.2, () => { const b = boink(rate, some(72, 95), { wob: 0.6, speed: 8.5, die: 3.2 }), s = squeak(rate, some(330, 420), 0.3, { bend: -0.3 }); let y = 0; return (t) => { y += (white() - y) * 0.06; return b(t) * 1.2 + y * 3 * fall(t, 14) + s(t - 0.06) * 0.5; }; }, 0.85); // BOINNNG
  many("door", 3, 0.6, () => { const up = rnd() < 0.5, a = some(300, 380), b = some(620, 800); return slide(rate, up ? a : b, up ? b : a, 0.42); }, 0.3);
  many("fire", 3, 1.3, () => { const l = Array.from({ length: 16 }, (_, k) => [k * 0.07 + rnd() * 0.04, pop(rate, 350 + k * 45 + rnd() * 200), 0.5 + rnd() * 0.5]), s = slide(rate, 300, 1500, 0.9); return (t) => l.reduce((v, [at, p, g]) => v + p(t - at) * g, 0) + s(t) * 0.16; }, 0.5); // a fountain of petals
  many("grind", 2, 2.1, () => { const l = Array.from({ length: 9 }, (_, k) => [k * 0.17, boink(rate, 520 * 0.86 ** k, { die: 11 })]), s = slide(rate, 1300, 160, 1.6), r = raspberry(rate, 95, 0.4); return (t) => l.reduce((v, [at, f]) => v + f(t - at) * 0.7, 0) + s(t) * 0.35 + r(t - 1.65); }, 0.85); // round and round, and gone
  many("drill", 2, 1.4, () => { const v = voice(rate), scale = [0, 2, 4, 7, 9, 12]; return (t) => v(330 * 2 ** (scale[Math.min(5, Math.floor(t * 5.5))] / 12) * (1 + 0.02 * Math.sin(TAU * 7 * t)), 0.8) * swell(t, 0.02) * Math.min(1, (1.3 - Math.min(1.3, t)) * 6) * (0.75 + 0.25 * Math.sin(TAU * 11 * t)); }, 0.35); // a kazoo at the doctor's
  many("step", 5, 0.1, () => squeak(rate, some(620, 900), 0.075, { bend: 0.6 }), 0.4);
  many("cry_hound", 4, 0.45, () => { const a = squeak(rate, some(1200, 1500), 0.13), b = squeak(rate, some(1300, 1700), 0.19); return (t) => a(t) + b(t - 0.17); }, 0.6);
  many("cry_brute", 4, 0.75, () => { const f = some(170, 215), a = voice(rate), b = voice(rate), honk = (t, len, k) => (t < 0 || t > len ? 0 : (a(f * k, 1) + b(f * k * 1.503, 0.9) * 0.6) * swell(t, 0.012) * Math.min(1, (len - t) * 22)); return (t) => (t < 0.3 ? honk(t, 0.2, 1) : honk(t - 0.3, 0.34, 0.8 - 0.1 * (t - 0.3))); }, 0.75); // honk honk
  many("cry_stalker", 4, 0.95, () => { const m = some(900, 1150), a = slide(rate, m * 0.45, m, 0.4), b = slide(rate, m, m * 0.36, 0.5); return (t) => a(t) + b(t - 0.4); }, 0.55); // wheee-ooo
  many("cry_crawler", 4, 0.75, () => { const l = [0, 0.2, 0.38].map((at, k) => [at, quack(rate, some(480, 620) * (1 + 0.1 * k), 0.15)]); return (t) => l.reduce((v, [at, q]) => v + q(t - at), 0); }, 0.5); // three ducklings, one after another
  many("cry_wretch", 4, 0.9, () => { const v = voice(rate), f = some(240, 300); let a = 0, b = 0; const w = 2 * Math.sin((Math.PI * 720) / rate); return (t) => { const u = Math.min(1, t / 0.8), x = v(f * (1 + 0.45 * Math.sin(u * 3.14) - 0.25 * u) * (1 + 0.02 * Math.sin(TAU * 9 * t)), 1.2) * swell(t, 0.05) * Math.min(1, (1 - u) * 5); a += w * b; b += w * (x - a - b / 3); return b * 0.8 + x * 0.35; }; }, 0.65); // the "maaa" of a tipped-over bear
}

/** An eight-bar waltz for music box, over soft plucked bass; it closes on itself. */
export function softTune(blank, rate) {
  const beat = 60 / 132, bars = 8, secs = beat * 3 * bars, hz = (n) => 440 * 2 ** ((n - 69) / 12);
  // [beat, note], beats counted from the start
  const song = [[0, 79], [1, 76], [2, 84], [3, 83], [4.5, 81], [5, 79], [6, 77], [7, 81], [8, 86], [9, 84], [11, 79], [12, 81], [13, 77], [14, 74], [15, 79], [16, 76], [17, 72], [18, 74], [18.5, 76], [19, 77], [20, 71], [21, 72], [22, 79], [23, 84]];
  const roots = [48, 52, 53, 48, 50, 48, 55, 48], minor = new Set([1, 4]), notes = song.map(([b, n]) => [b * beat, hz(n), 0.5, 2.6]);
  roots.forEach((r, k) => { notes.push([k * 3 * beat, hz(r), 0.55, 4]); for (const q of [1, 2]) for (const n of [12 + (minor.has(k) ? 3 : 4), 19]) notes.push([(k * 3 + q) * beat, hz(r + n), 0.13, 7]); });
  // A note still ringing at the end is heard again at the start, so the loop has no seam
  const b = blank(secs), d = b.getChannelData(0), n = d.length;
  for (const [at, f, g, k] of notes) {
    const from = Math.round(at * rate), long = Math.round(Math.min(2, 5 / k) * rate), a = (TAU * f) / rate;
    for (let i = 0; i < long; i++) { const t = i / rate; d[(from + i) % n] += (Math.sin(a * i) + 0.3 * Math.sin(a * 4 * i) * Math.exp(-t * 9)) * Math.exp(-t * k) * g * Math.min(1, t * 400) * Math.min(1, ((long - i) / rate) * 8); }
  }
  let top = 0.001; for (const v of d) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < n; i++) d[i] *= 0.5 / top;
  return b;
}
