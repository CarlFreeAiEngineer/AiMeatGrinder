// Every sound is worked out here from noise and waves; nothing is loaded. Silent until someone asks for it.
import { softBank, softTune } from "./softsound.js";

const RATE = 32000, rnd = Math.random;

/** Make a sound: f(t, i) gives one sample, t in seconds. */
function make(ctx, secs, f, gain = 1) {
  const n = Math.floor(secs * RATE), b = ctx.createBuffer(1, n, RATE), d = b.getChannelData(0);
  let top = 0.001;
  for (let i = 0; i < n; i++) d[i] = f(i / RATE, i), (top = Math.max(top, Math.abs(d[i])));
  for (let i = 0; i < n; i++) d[i] = (d[i] / top) * gain * Math.min(1, (n - i) / 200);
  return b;
}
const low = (k) => { let y = 0; return (x) => (y += (x - y) * k); };
const band = (f, q) => { let a = 0, b = 0; const w = 2 * Math.sin((Math.PI * f) / RATE); return (x, m = 1) => { a += w * m * b; const h = x - a - b / q; b += w * m * h; return b; }; };
const soft = (x) => Math.tanh(x), white = () => rnd() * 2 - 1;

/** Every sound of one look, by name; each has a few takes so that it never repeats exactly.
 *  They are made one at a time, in between pictures, so the fight does not stop for them. */
function bank(ctx, look) {
  const S = {}, jobs = [], next = () => { const j = jobs.shift(); if (j) j(), setTimeout(next, 12); };
  setTimeout(next);
  const many = (name, n, secs, build, gain) => { for (let k = 0; k < n; k++) jobs.push(() => (S[name] ??= []).push(make(ctx, secs * (look === "gentle" ? 1 : 0.85 + rnd() * 0.3), build(), gain))); };
  if (look === "gentle") return softBank(many, RATE), S;
  many("slap", 3, 0.22, () => { const l = low(0.25), b = band(300 + rnd() * 200, 3); return (t) => l(white()) * Math.exp(-t * 38) * 1.4 + b(white()) * Math.exp(-t * 18) * 0.5; }, 0.7);
  many("crunch", 4, 0.4, () => { const b = band(900 + rnd() * 700, 4), l = low(0.12); const pops = Array.from({ length: 9 }, () => rnd() * 0.16); return (t) => { let v = l(white()) * Math.exp(-t * 20) * 1.6; for (const p of pops) if (t > p) v += white() * Math.exp(-(t - p) * 220) * 0.8; return soft(v + b(white()) * Math.exp(-t * 26)); }; }, 0.9);
  many("tear", 2, 0.75, () => { const b = band(700, 2.5), l = low(0.4); let g = 0; return (t, i) => { if (i % 90 === 0) g = rnd() ** 2; return soft(b(l(white()) * g * 3, 0.6 + t * 1.4) * 2.2) * Math.exp(-t * 3.2) + (t < 0.08 ? white() * 0.4 : 0); }; }, 0.9);
  many("splat", 3, 0.6, () => { const l = low(0.1), b = band(420, 5); let g = 0; return (t, i) => { if (i % 260 === 0) g = rnd(); return l(white()) * Math.exp(-t * 16) * 2.4 + b(white() * g, 0.7 + g) * Math.exp(-t * 6) * 0.8; }; }, 0.9);
  many("nailgun", 3, 0.2, () => { const b = band(2400, 2); return (t) => soft((white() * Math.exp(-t * 90) + Math.sin(t * 6.28 * (190 - t * 500)) * Math.exp(-t * 34) + b(white()) * Math.exp(-t * 45)) * 1.6); }, 0.6);
  many("scatter", 2, 0.9, () => { const l = low(0.2), m = low(0.035); return (t) => soft((white() * Math.exp(-t * 40) + l(white()) * Math.exp(-t * 11) * 2.2 + m(white()) * Math.exp(-t * 5) * 5 + Math.sin(t * 6.28 * (80 - t * 50)) * Math.exp(-t * 12)) * 1.8); }, 1);
  many("lance", 2, 1.1, () => { let p = 0; return (t) => { p += (6.28 * (1900 * Math.exp(-t * 7) + 90)) / RATE; return soft((Math.sin(p) + Math.sin(p * 1.51) * 0.6 + white() * Math.exp(-t * 26) * 1.3) * Math.exp(-t * 4) * 1.6); }; }, 0.8);
  many("mortar", 2, 0.5, () => { const l = low(0.07); return (t) => soft(Math.sin(t * 6.28 * (130 - t * 170)) * Math.exp(-t * 14) * 1.7 + l(white()) * Math.exp(-t * 12) * 2.6); }, 0.8);
  many("blast", 2, 1.9, () => { const l = low(0.09), m = low(0.02); return (t) => soft((white() * Math.exp(-t * 30) + l(white()) * Math.exp(-t * 5) * 3 + m(white()) * Math.exp(-t * 2.2) * 9 + Math.sin(t * 6.28 * (58 - t * 14)) * Math.exp(-t * 4) * 1.3) * 1.7); }, 1);
  many("spit", 2, 0.45, () => { const b = band(900, 3); return (t) => b(white(), 1.6 - t * 2) * Math.exp(-t * 9) * 1.6; }, 0.6);
  many("crush", 2, 1.3, () => { const l = low(0.03), a = 170 + rnd() * 60; return (t) => soft(l(white()) * Math.exp(-t * 6) * 9 + (Math.sin(t * 6.28 * a) * 0.4 + Math.sin(t * 6.28 * a * 2.76) * 0.3 + Math.sin(t * 6.28 * a * 5.4) * 0.16) * Math.exp(-t * 4) + white() * Math.exp(-t * 60)); }, 1);
  many("door", 2, 0.8, () => { const b = band(260, 6), l = low(0.05); return (t) => soft(b(white()) * 1.4 * Math.min(1, t * 20) * Math.exp(-t * 3) + (t > 0.4 ? l(white()) * Math.exp(-(t - 0.4) * 18) * 6 : 0)); }, 0.6);
  many("fire", 2, 1.4, () => { const l = low(0.07), m = low(0.4); return (t) => (l(white()) * 3 + m(white()) * 0.3) * Math.min(1, t * 14) * Math.exp(-t * 1.8); }, 0.8);
  many("grind", 1, 2, () => { const l = low(0.08), b = band(1500, 3); return (t) => { const g = 0.5 + 0.5 * Math.sin(t * 6.28 * 17); return soft((l(white()) * 4 * g + b(white()) * g * 0.7 + (rnd() < 0.003 ? 3 : 0)) * Math.exp(-t * 1.3) * 1.5); }; }, 1);
  many("drill", 1, 1.6, () => { let p = 0; return (t) => { p += (6.28 * (420 + 180 * Math.sin(t * 9) + 300 * Math.min(1, t * 3))) / RATE; return soft((Math.sin(p) + Math.sin(p * 2.01) * 0.7 + white() * 0.25) * Math.min(1, t * 9) * Math.exp(-t * 1.1)); }; }, 0.45);
  many("step", 3, 0.16, () => { const l = low(0.06), b = band(700, 2); return (t) => l(white()) * Math.exp(-t * 34) * 4 + b(white()) * Math.exp(-t * 60) * 0.4; }, 0.6);
  // Voices: a rough throat, shaped by moving hollows, one for each body
  for (const [body, f0, rough, h1, h2, len] of [["hound", 210, 0.5, 700, 1900, 0.75], ["brute", 62, 0.7, 260, 760, 1.4], ["stalker", 460, 0.75, 1300, 3100, 1.0], ["crawler", 120, 1, 1700, 4100, 0.7], ["wretch", 290, 0.6, 900, 2300, 0.9]])
    many("cry_" + body, 3, len, () => {
      let p = 0, wob = 0; const a = band(h1, 4), b = band(h2, 5), rise = 0.8 + rnd() * 0.8, fall = 0.9 + rnd() * 0.7, v = 0.9 + rnd() * 0.25;
      return (t) => { const u = t / len; wob += (white() - wob) * 0.004; const f = f0 * v * (1 + rise * Math.sin(Math.min(1, u * 1.6) * 3.14) - u * 0.3 * fall) * (1 + wob * rough * 3); p += f / RATE; const buzz = ((p % 1) * 2 - 1) + (((p * 0.503) % 1) * 2 - 1) * 0.6, x = buzz * (0.75 + 0.25 * Math.sin(t * 6.28 * 31)) + white() * rough * 0.7; return soft((a(x, 0.8 + 0.5 * Math.sin(u * 3)) + b(x, 1 + 0.2 * Math.sin(u * 5)) * 0.7) * 1.9) * Math.min(1, t * 25) * Math.min(1, (1 - u) * 4 + 0.001); };
    }, 0.8);
  return S;
}

/** A tenth of a second of silence, as a sound file. */
function silence() {
  const n = 800, d = new DataView(new ArrayBuffer(44 + n)), text = (at, w) => [...w].forEach((c, i) => d.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"), d.setUint32(4, 36 + n, true), text(8, "WAVEfmt "), d.setUint32(16, 16, true), d.setUint16(20, 1, true), d.setUint16(22, 1, true);
  d.setUint32(24, 8000, true), d.setUint32(28, 8000, true), d.setUint16(32, 1, true), d.setUint16(34, 8, true), text(36, "data"), d.setUint32(40, n, true);
  for (let i = 0; i < n; i++) d.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([d.buffer], { type: "audio/wav" }));
}

/**
 * An iPhone's silent switch mutes what a page makes itself, though not a video. Saying that this is playback,
 * as a video is, lifts that; an iPhone too old to be told is persuaded by a silent sound file that keeps playing.
 * @param {boolean} on
 */
function playback(on) {
  if (navigator.audioSession) return void (navigator.audioSession.type = on ? "playback" : "auto");
  if (!/iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return;
  if (!playback.file) (playback.file = new Audio(silence())), (playback.file.loop = true);
  if (on) playback.file.play().catch(() => {}); else playback.file.pause();
}

export class Sounds {
  constructor() {
    this.ctx = null, this.on = false, this.playing = 0, this.look = "harsh", this.banks = {}, this.hums = {};
    // A call, or a look at another app, stops the sound; coming back or the next touch starts it again
    const wake = () => { if (this.on && !document.hidden && this.ctx.state !== "running") playback(true), this.ctx.resume().catch(() => {}); };
    document.addEventListener("visibilitychange", wake);
    for (const kind of ["pointerup", "touchend", "click"]) addEventListener(kind, wake, { capture: true, passive: true });
  }
  toggle() {
    this.on = !this.on;
    playback(this.on);
    // Sound is switched on before the slow making of it: a phone allows it only right after the touch
    if (!this.ctx) this.ctx = new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
    if (this.on) this.ctx.resume().catch(() => {});
    if (!this.out) this.begin();
    this.out.gain.setTargetAtTime(this.on ? 0.9 : 0, this.ctx.currentTime, 0.12);
    return this.on;
  }
  begin() {
    const c = this.ctx;
    this.out = c.createGain(), (this.out.gain.value = 0);
    const squeeze = c.createDynamicsCompressor(); squeeze.threshold.value = -16, (squeeze.ratio.value = 5);
    this.out.connect(squeeze).connect(c.destination);
    // A big room, all iron in the harsh view and mostly pillows in the gentle one
    const len = Math.floor(2.4 * c.sampleRate), ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch), l = low(0.22); for (let i = 0; i < len; i++) d[i] = l(white()) * Math.exp(-i / c.sampleRate / 0.55) * (i < 500 ? i / 500 : 1); }
    const room = c.createConvolver(); room.buffer = ir; this.room = c.createGain(), this.room.connect(room).connect(this.out);
    this.wear(this.look);
  }
  /** Change over to the sounds of the other look; each set is made when it is first wanted. */
  wear(look) {
    this.look = look; if (!this.out) return;
    const t = this.ctx.currentTime;
    this.S = this.banks[look] ??= bank(this.ctx, look), this.hums[look] ??= this.hum(look);
    this.room.gain.setTargetAtTime(look === "gentle" ? 0.16 : 0.55, t, 0.2);
    for (const k in this.hums) this.hums[k].gain.setTargetAtTime(k !== look ? 0 : k === "gentle" ? 0.2 : 0.34, t, 0.4);
  }
  /** What never stops underneath: a music box, or the roar of the machine and its slow heavy beat. */
  hum(look) {
    const c = this.ctx, out = c.createGain(), s = c.createBufferSource(); out.gain.value = 0;
    s.buffer = look === "gentle" ? softTune((secs) => c.createBuffer(1, Math.floor(secs * RATE), RATE), RATE) : this.roar(), (s.loop = true), s.connect(out).connect(this.out), s.start();
    return out;
  }
  roar() {
    const beat = 60 / 74, bars = 8, secs = beat * bars, l1 = low(0.012), l2 = low(0.05), l3 = band(110, 9); const seed = Array.from({ length: bars * 4 }, () => rnd());
    const f = (t) => { let v = l1(white()) * 7 + l2(white()) * 0.55 * (0.6 + 0.4 * Math.sin((t / secs) * 6.28 * 3)) + l3(white()) * 0.5; const b = t % beat, k = Math.floor(t / beat); v += Math.sin(6.28 * (46 * b + 5 * (1 - Math.exp(-b * 24)))) * Math.exp(-b * 6) * (k % 2 ? 0.7 : 1.25); const s = t % (beat / 4), q = Math.floor(t / (beat / 4)); if (seed[q] > 0.72) v += (Math.sin(6.28 * (seed[q] * 900 + 300) * s) * 0.2 + Math.sin(6.28 * (seed[q] * 2300 + 500) * s) * 0.13) * Math.exp(-s * 22); return v; };
    return make(this.ctx, secs, f, 0.5);
  }
  /** Where the listener stands. */
  hear(cam, dt, above) {
    if (!this.on) return;
    const l = this.ctx.listener, p = cam.position, e = cam.matrixWorld.elements, t = this.ctx.currentTime + 0.05;
    if (l.positionX) for (const [k, v] of [["positionX", p.x], ["positionY", p.y], ["positionZ", p.z], ["forwardX", -e[8]], ["forwardY", -e[9]], ["forwardZ", -e[10]], ["upX", e[4]], ["upY", e[5]], ["upZ", e[6]]]) l[k].linearRampToValueAtTime(v, t);
    else l.setPosition(p.x, p.y, p.z), l.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]);
    this.p = p, (this.wide = above ? 7 : 1);
  }
  at(name, p, { gain = 1, rate = 1 } = {}) {
    if (!this.on || !this.S[name] || !this.p) return;
    const d = Math.hypot(p.x - this.p.x, p.y - this.p.y, p.z - this.p.z) / this.wide;
    if (d > 42 || this.playing > 26 || (this.playing > 14 && d > 15)) return;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), pan = c.createPanner(), l = this.S[name];
    s.buffer = l[Math.floor(rnd() * l.length)], (s.playbackRate.value = rate * (0.92 + rnd() * 0.16)), (g.gain.value = gain);
    pan.panningModel = "equalpower", (pan.distanceModel = "inverse"), (pan.refDistance = 4 * this.wide), (pan.rolloffFactor = 1.1), pan.positionX ? ((pan.positionX.value = p.x), (pan.positionY.value = p.y), (pan.positionZ.value = p.z)) : pan.setPosition(p.x, p.y, p.z);
    s.connect(g).connect(pan), pan.connect(this.out), pan.connect(this.room), s.start(), this.playing++, (s.onended = () => { this.playing--, pan.disconnect(); });
  }
  cry(c, gain) { this.at("cry_" + c.body, c.pos, { gain: gain * 0.45, rate: 0.9 + ((c.id * 0.137) % 0.25) }); }
  step(body, p, speed) { this.at("step", p, { gain: body === "brute" ? 1.3 : 0.2 + speed * 0.02, rate: body === "brute" ? 0.55 : body === "crawler" ? 1.7 : 1.15 }); }
}
