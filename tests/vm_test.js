// Tests of the sealed box (game/brain/). Run with: deno test -A tests/vm_test.js
import { Brain, BrainError, compile, share } from "../game/brain/vm.js";
import { NAMES } from "../game/brain/ops.js";

/** @param {unknown} ok @param {string} [message] */
function assert(ok, message = "expected something else") {
  if (!ok) throw new Error(message);
}
/** @param {unknown} got @param {unknown} want @param {string} [where] */
function same(got, want, where = "") {
  const a = show(got), b = show(want);
  if (a !== b) throw new Error(`${where}\n  got  ${a}\n  want ${b}`);
}
/** @param {any} v @returns {string} */
function show(v) {
  if (Array.isArray(v)) return "[" + Array.from(v, show).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).map((k) => JSON.stringify(k) + ":" + show(v[k])).join(",") + "}";
  return typeof v === "string" ? JSON.stringify(v) : Object.is(v, -0) ? "-0" : String(v);
}

/** Stands for `me` and `world`. */
const NOTHING = [null, null];

/** Runs `body` as a function in the box. @param {string} body @param {{ steps?: number[], limit?: number, memory?: any, seed?: number }} [options] */
function box(body, { steps = [1e8], limit, memory, seed } = {}) {
  /** @type {any} */ let out;
  /** @type {any[]} */ const logs = [];
  const program = compile(`function turn() { out((() => {${body}\n})()); }`);
  const brain = new Brain(program, {
    limit,
    memory,
    seed,
    calls: { out: { cost: 0, fn: ([v]) => (out = v, undefined) }, log: { cost: 0, fn: ([v]) => void logs.push(v) } },
  });
  let used = 0, turns = 0;
  /** @type {any} */ let r;
  do {
    r = brain.turn(NOTHING, steps[Math.min(turns++, steps.length - 1)]);
    used += r.used;
  } while (!r.done && turns < 1e6);
  if (brain.bug) throw brain.bug;
  return { out, used, turns, logs, error: r.error, brain };
}
/** Runs `body` and gives what it returns. @param {string} body */
function value(body) {
  const r = box(body);
  if (r.error) throw new Error(`line ${r.error.line}: ${r.error.message}\n${body}`);
  return r.out;
}
/** Runs code that must end the brain. @param {string} body @param {string | RegExp} message @param {number} [line] */
function dies(body, message, line) {
  const { error } = box(body);
  assert(error, `should have failed: ${body.slice(0, 200)}`);
  const e = /** @type {BrainError} */ (error);
  assert(typeof message === "string" ? e.message.includes(message) : message.test(e.message), `${body.slice(0, 200)}\n  failed with: ${e.message}`);
  if (line !== undefined) same(e.line, line, `line of: ${body.slice(0, 200)}`);
}
/** Code that must be refused. @param {string} code @param {string} message @param {number} [line] */
function refused(code, message, line) {
  try {
    compile(code);
  } catch (e) {
    if (!(e instanceof BrainError)) throw new Error(`not a BrainError: ${e}`);
    assert(e.message.includes(message), `${code.slice(0, 100)}\n  refused with: ${e.message}`);
    if (line !== undefined) same(e.line, line, code.slice(0, 100));
    return;
  }
  throw new Error(`should have been refused: ${code.slice(0, 100)}`);
}

// ---- the language, compared with the host's own JavaScript

const SNIPPETS = `
return [1 + 2 * 3 - 4 / 8, 7 % 3, -7 % 3, 2 ** 10, (-2) ** 3, 2 ** 3 ** 2, 1 / 0, -1 / 0, 0 / 0, 0.1 + 0.2];
---
return [5 & 3, 5 | 3, 5 ^ 3, ~5, 1 << 31, -1 >> 1, -1 >>> 28, 1 << 33, "7" * "6", "7" - 2, "7" + 2, +"x", -"3", 2 ** -1];
---
return [1 < 2, 2 <= 2, "a" < "b", "10" < "9", "10" < 9, null >= 0, undefined < 1, NaN <= NaN, !(NaN > 1), [2] > 1, "b" >= "a"];
---
return [1 == "1", null == undefined, null == 0, "" == 0, true == 1, "1" === 1, NaN == NaN, [1] == 1, "a" != "b", undefined !== null, [1,2] == "1,2"];
---
return [typeof 1, typeof "", typeof undefined, typeof null, typeof {}, typeof [], typeof (() => 1), typeof true, typeof nothing, typeof Math, typeof Map];
---
return [0 || "a", 1 || "b", 0 && 1, 2 && 3, null ?? 4, 0 ?? 5, undefined ?? null, !0, !!"x", void 0];
---
let a = 1, b = null, c = 0, d = "x"; a ||= 5; b ??= 6; c ||= 7; d &&= 8; let e; e ??= a + b; return [a, b, c, d, e];
---
let i = 5; const r = [i++, i, ++i, i--, --i, i]; let s = "5"; s++; r.push(s); let u = "7"; r.push(u++, u); return r;
---
let x = 3; x += 4; x -= 1; x *= 5; x /= 2; x %= 8; x **= 2; x <<= 1; x >>= 1; x >>>= 1; x &= 29; x |= 2; x ^= 7; return x;
---
let a = 1; const r = a + (a = 5) + a; let b = 2; b += (b = 10, 3); let c = [1, 2, 3], i = 0; c[i] = i = 2; return [r, b, c, i];
---
let i = 0; const a = [0, 0, 0, 0]; a[i++] = i++; a[i++] += 10; a[i] = a[i++] + i; return [a, i];
---
let x = 5; x = x++; let y = 5; y = y++ + ++y; let z = 1; z = (z = 4) || z; let w = 0; w = w || (w = 3, w + 1); return [x, y, z, w];
---
let o = { v: 1 }; const f = (a, b, c) => [a, b, c]; let n = 1; return f(n, n = 2, n++).concat(f(o.v, o.v = 9, o.v), n);
---
let t = 0; for (let i = 0; i < 10; i++) { if (i === 3) continue; if (i === 8) break; t += i; } return t;
---
let t = 0, i = 0; while (true) { i++; if (i % 2) continue; t += i; if (i > 20) break; } do { t++; } while (t < 0); return [t, i];
---
let n = 0; outer: for (let i = 0; i < 5; i++) { for (let j = 0; j < 5; j++) { if (j === 3) continue outer; if (i === 3) break outer; n += i * j + 1; } } return n;
---
let r = []; a: { r.push(1); if (r.length) break a; r.push(2); } b: for (const x of [1, 2]) c: for (const y of [1, 2]) { if (y > 1) continue b; r.push([x, y]); } return r;
---
const r = []; for (const x of [1, 2, 3]) r.push(x * 2); for (const c of "añ😀") r.push(c); for (const k in { a: 1, b: 2 }) r.push(k); for (const i in ["p", "q"]) r.push(i); return r;
---
const r = []; for (const [k, v] of new Map([["a", 1], ["b", 2]])) r.push(k + v); for (const v of new Set([3, 3, 4])) r.push(v); for (const [i, v] of ["x", "y"].entries()) r.push(i + v); return r;
---
const r = []; for (const { a, b: [c = 9] = [] } of [{ a: 1, b: [2] }, { a: 3 }, { a: 4, b: [] }]) r.push([a, c]); let q; for (q of [5, 6]); r.push(q); const o = {}; for (o.p of [7, 8]); r.push(o.p); return r;
---
const f = []; for (let i = 0; i < 3; i++) f.push(() => i); for (const j of [7, 8]) f.push(() => j); for (var k = 0; k < 2; k++) f.push(() => k); return f.map((g) => g());
---
const f = []; for (let i = 0; i < 3; i++) { const g = () => i; f.push(() => i++); f[f.length - 1](); f.push(g); } return f.map((g) => g());
---
const r = []; for (let i = 0, n = 3; i < n; i++) { let x; r.push(x); x = i; r.push(x); } return r;
---
const pick = (v) => { switch (v) { case 1: return "one"; case "a": case 2: v = "two"; break; case 3: { const v = 5; return v; } default: v = "none"; case 9: v += "!"; } return v; }; return [1, "a", 2, 3, 4, 9, "1"].map(pick);
---
const r = []; for (let i = 0; i < 5; i++) { switch (i) { case 1: continue; case 3: break; default: r.push(i); } r.push("x"); } switch (1) { default: r.push("d"); } switch (2) {} return r;
---
let s = 0; for (const x of [1, 2, 3, 4]) { switch (x) { case 1: let y = 10; s += y; break; case 2: { let y = 20; s += y; } } } return s;
---
const [a, , b = 5, ...c] = [1, 2, undefined, 4, 5]; const { x, y: { z = 3, ...w } = {}, ...v } = { x: 1, y: { q: 2, e: 3 }, m: 4, n: 5 }; return [a, b, c, x, z, w, v];
---
let a = 1, b = 2; [a, b] = [b, a]; const o = {}; [o.x, o["y"]] = "hi"; ({ a, b: o.z } = { a: 7, b: 8 }); let c, d; [c, [d = 4] = []] = [3]; const t = [1, 2, 3]; [t[0], t[2]] = [t[2], t[0]]; return [a, b, o, c, d, t];
---
const [[a, b], { c: [d] }] = [[1, 2], { c: [3] }]; const [m, n] = new Set([5, 6]); const { length } = "abc"; const { [("k" + 1)]: k } = { k1: 9 }; const { 0: z, "p q": pq } = { 0: "zero", "p q": 2 }; return [a, b, d, m, n, length, k, z, pq];
---
function f(a, b = a + 1, { c = 3, d } = {}, [e] = [5], ...rest) { return [a, b, c, d, e, rest]; } return [f(1), f(1, undefined, { d: 4 }, [6], 7, 8), f(1, null, {}), f.length];
---
function f(a = () => b, b = 2) { b++; return a(); } function g(x) { arguments; return arguments.length + arguments[0]; } function h() { return (() => arguments[1])(); } return [f(), g(5, 6), h(1, 2)];
---
const fact = (n) => n <= 1 ? 1 : n * fact(n - 1); const fib = function self(n) { return n < 2 ? n : self(n - 1) + self(n - 2); }; return [fact(10), fib(12), even(7)]; function even(n) { return n === 0 ? true : odd(n - 1); } function odd(n) { return n === 0 ? false : even(n - 1); }
---
const counter = () => { let n = 0; return { up: () => ++n, down() { return --n; }, get: () => n }; }; const a = counter(), b = counter(); a.up(); a.up(); b.down(); return [a.get(), b.get(), a.down()];
---
var x = 1; { var x = 2; let y = x; { let y = 3; x += y; } x += y; } function g() { return x; var x = 5; } return [x, g()];
---
const o = { n: 2, f() { return this.n; }, g: function () { return [1, 2].map((v) => v * this.n); }, h: () => typeof this }; const f = o.f; let r; try { f(); } catch (e) { r = "threw"; } return [o.f(), o.g(), o["f"](), (0, o.f) === f, f.call({ n: 5 }), f.apply({ n: 6 }, []), f.bind({ n: 7 })(), r];
---
const add = (a, b, c) => [a, b, c]; const b = add.bind(null, 1).bind(null, 2); return [b(3), b.call(9, 4), Math.max.apply(null, [1, 5, 2]), add.call(null, 1, 2), add(...[1, 2], ...[3]), [].concat.apply([], [[1], [2, 3]])];
---
const o = { a: 1, "b c": 2, 3: "x", ["d" + 1]: 4, a: 5, f() { return 1; } }; delete o["b c"]; const p = { ...o, a: 0, z: { ...null, ...undefined, ..."hi", ...[7] } }; delete p.f; return [Object.keys(p), p, "a" in p, "q" in p, o.hasOwnProperty("d1"), Object.hasOwn(o, "zz")];
---
const o = {}; o.b = 1; o[2] = 2; o.a = 3; o[1] = 4; o["01"] = 5; o[-1] = 6; o[1.5] = 7; const k = Object.keys(o); delete o.b; o.b = 9; return [k, Object.keys(o), Object.values(o), Object.entries(o), JSON.stringify(o)];
---
const o = {}; for (let i = 0; i < 100; i++) o["k" + i] = i; let s = 0; for (const k in o) s += o[k]; for (let i = 0; i < 100; i += 2) delete o["k" + i]; return [s, Object.keys(o).length, o.k1, o.k2, o.k99, Object.keys(o).slice(0, 3)];
---
const o = { a: { b: null, f() { return { c: 5 }; } } }; return [o?.a?.b?.c, o.a?.f().c, o.x?.y.z.w, o.a.g?.(), o.a.f?.().c, o?.["a"]?.b, (o.x)?.[1], o.a?.["f"]?.().c, null?.x, o.x?.f(1, 2).y];
---
class A { n = 1; #p = 4; static made = 0; static make() { A.made++; return new A(2); } constructor(m = 5) { this.m = m; } sum() { return this.n + this.m + this.#p; } get2 = () => this.n * 2; } const a = A.make(); const g = a.get2; return [a.sum(), new A().sum(), A.made, g(), a instanceof A, a.constructor === A, A.name, typeof A];
---
class A { constructor(x) { this.x = x; this.t = this.kind(); } kind() { return "A"; } hi() { return "hi " + this.x; } static s() { return "S"; } } class B extends A { y = 2; constructor(x) { super(x + 1); this.z = this.y + this.x; } kind() { return "B" + super.kind(); } hi() { const f = () => super.hi() + "!"; return f(); } static s() { return super.s() + "B"; } } class C extends B {} const c = new C(5); return [c.hi(), c.t, c.z, B.s(), C.s(), c instanceof A, c instanceof C, new A(1) instanceof B, Object.keys(c)];
---
class Oops extends Error { constructor(m, code) { super(m); this.code = code; } } const r = []; try { throw new Oops("bad", 7); } catch (e) { r.push(e.message, e.code, e instanceof Oops, e instanceof Error, e instanceof TypeError); } try { null.x; } catch ({ name }) { r.push(name); } try { undefinedThing(); } catch (e) { r.push(e.name, e instanceof ReferenceError); } return r;
---
function P(x) { this.x = x; } P.prototype.get = function () { return this.x; }; P.make = (x) => new P(x); function Q() { return { own: 1 }; } const p = P.make(4); return [p.get(), p instanceof P, new Q().own, Object.keys(p), new P(3).x];
---
const make = (B) => class extends B { v() { return super.v() + 1; } }; class Z { v() { return 1; } } return new (make(make(Z)))().v();
---
const r = []; const f = (n) => { try { r.push("t" + n); if (n === 1) return "ret"; if (n === 2) throw new Error("e"); r.push("end"); } catch (e) { r.push("c" + e.message); return "caught"; } finally { r.push("f"); } return "after"; }; return [f(0), f(1), f(2), r];
---
const r = []; for (let i = 0; i < 4; i++) { try { if (i === 1) continue; if (i === 3) break; r.push(i); } finally { r.push("f" + i); } } const g = () => { try { return 1; } finally { return 2; } }; const h = () => { for (const x of [1, 2]) { try { return x; } finally { continue; } } return "out"; }; return [r, g(), h()];
---
const r = []; try { try { throw 1; } finally { r.push("a"); } } catch (e) { r.push(e); } try { try { throw 2; } catch (e) { throw e + 1; } finally { r.push("b"); } } catch (e) { r.push(e); } const f = () => { try { try { return "x"; } finally { r.push("in"); } } finally { r.push("out"); } }; r.push(f()); return r;
---
const f = (n) => { if (n === 0) throw new Error("deep"); return f(n - 1) + 1; }; let r; try { f(50); } catch (e) { r = e.message; } let c = 0; const g = () => { c++; g(); }; try { g(); } catch (e) { r += e instanceof RangeError; } return [r, c > 100];
---
let n = 0; const o = { v: 5 }; o.v += 2; o["v"] *= 2; o.v++; ++o.v; o.w ??= 3; o.w ||= 4; o.w &&= 5; const a = [1]; a[0]--; a[1] ??= 7; const key = () => { n++; return "v"; }; o[key()] += 1; o[key()]++; return [o, a, n];
---
return [[3, 1, 2].sort(), [10, 9, 1].sort(), [3, 1, 2].sort((a, b) => b - a), ["b", undefined, "a"].sort(), [1, 2, 3, 4, 5, 6, 7].sort((a, b) => a % 3 - b % 3), [true, false].sort(), [[2], [1]].sort(), [].sort(), [5, 25, 100].toSorted((a, b) => a > b ? 1 : -1)];
---
const a = []; for (let i = 0; i < 50; i++) a.push({ k: (i * 7919) % 13, i }); a.sort((x, y) => x.k - y.k); return a.map((x) => x.k * 100 + x.i);
---
const a = [1, 2, 3, 4, 5]; return [a.map((x, i, all) => x * i + all.length), a.filter((x) => x % 2), a.reduce((s, x) => s + x), a.reduce((s, x, i) => s + x * i, 10), a.reduceRight((s, x) => s + "-" + x), a.some((x) => x > 4), a.every((x) => x > 1), a.find((x) => x > 2), a.findIndex((x) => x > 2), a.findLast((x) => x < 4), a.findLastIndex((x) => x < 4), a.find((x) => x > 9), a.findIndex((x) => x > 9), a.flatMap((x) => x % 2 ? [x, x] : [])];
---
const r = []; [1, 2].forEach(function (x) { r.push(x + this.y); }, { y: 5 }); new Map([["a", 1]]).forEach((v, k, m) => r.push(v, k, m.size)); new Set([8]).forEach((v, k) => r.push(v, k)); return [r, ["1", "2", "3"].map(Number), ["1", "2", "3"].map(parseInt), [0, 1, ""].filter(Boolean), [1, 2].map(String), [[1, 2], [3]].map((x) => x.length)];
---
const a = [1, 2, 3]; const r = [a.push(4, 5), a.pop(), a.shift(), a.unshift(9, 8), a.length, a.splice(1, 2, "x", "y", "z"), a.slice(-2), a.slice(1, 3), a.indexOf("y"), a.includes(NaN), [NaN].includes(NaN), a.concat([1], 2, [[3]]), a.join("-"), a.reverse(), [1, [2, [3, [4]]]].flat(), [1, [2, [3, [4]]]].flat(Infinity), a.at(-1), a.at(9)]; return [r, a];
---
const a = new Array(3).fill(0); a[5] = 1; const b = Array.from({ length: 3 }, (_, i) => i * i); const c = Array(2).fill().map((_, i) => i); a.length = 2; return [a, b, c, Array.of(7), Array.from("abc"), Array.from(new Set([1, 1, 2]), (x) => x + 1), Array.isArray([]), Array.isArray({}), Array.from({ length: 2, 0: "a", 1: "b" }), [1, 2, 3].fill(9, 1, 2), [3, 4].lastIndexOf(4), [..."ab", ...[1]], [1, 2, 3].with(1, 5), [1, 2, 3].toReversed(), [1, 2, 3].toSpliced(0, 1)];
---
const s = "Hello, World"; return [s.length, s[1], s.charAt(4), s.charCodeAt(0), s.at(-1), s.indexOf("o"), s.indexOf("o", 5), s.lastIndexOf("o"), s.lastIndexOf("o", 5), s.includes("World"), s.startsWith("Hell"), s.startsWith("World", 7), s.endsWith("ld"), s.slice(-5, -1), s.slice(3), s.substring(5, 2), s.substr(-3, 2), s.toUpperCase(), s.toLowerCase(), s.split(", "), s.split(""), s.split("l", 2), s.split(), "a,b,".split(","), s.replace("l", "L"), s.replaceAll("l", "[$&]"), "x".padStart(3, "ab"), "x".padEnd(4), "ab".repeat(3), "  t ".trim() + "|", "  t ".trimStart(), "  t ".trimEnd(), "a".concat("b", 1), s[99], "abc".codePointAt(1)];
---
return ["aaa".replaceAll("a", "$$"), "abc".replace("b", "$\`|$'"), "abc".replaceAll("", "-"), "a.b.c".split("."), "".split(","), "".split(""), "abc".lastIndexOf(""), "aXbX".lastIndexOf("X", 2), "abab".lastIndexOf("ab", 1), String(null), String([1, [2, 3]]), String({}), "" + undefined, \`\${1}\${"b"}\${[1, 2]}\`, \`line
two\`, "\\x41\\u0042\\u{43}\\n\\t\\\\", 'it\\'s'];
---
return [Math.floor(-1.5), Math.round(2.5), Math.round(-0.4), Math.max(1, "3", 2), Math.max(), Math.min(4, 2), Math.min(NaN, 1), Math.abs(-3), Math.sign(-2), Math.sqrt(2), Math.hypot(3, 4), Math.hypot(1, 2, 2), Math.atan2(1, 2), Math.PI, Math.cbrt(27), Math.trunc(-4.7), Math.pow(2, 5), Math.sin(1), Math.cos(1), Math.tan(1), Math.exp(1), Math.log(10), Math.log2(8), Math.clz32(1), Math.imul(3, 4), Math.fround(0.1), Math.ceil(1.2), Math.abs("5"), Math.floor(), Math["floor"](1.5), Math.E * 2];
---
const { floor, max } = Math; const m = Math.min; const { PI: pi } = Math; return [floor(2.7), max(1, 2, 3), m(4, 5), pi, [1.5, 2.5].map(Math.floor), [4, 9].map(Math.sqrt), Math.max(...[1, 9, 3]), Math.max(...[], 1, ...[2])];
---
return [(3.14159).toFixed(2), (255).toString(16), (0.5).toString(2), (1234.5678).toPrecision(6), Number("12.5"), Number(""), Number("abc"), Number(null), Number([5]), Number(true), parseInt("42px"), parseInt("ff", 16), parseFloat("3.5e2x"), isNaN("x"), isFinite("5"), Number.isInteger(5.0), Number.isNaN("x"), Number.MAX_SAFE_INTEGER, Number.EPSILON, 1e21, 1e-7, 0xff, 0b101, 0o17, 1_000, .5, 5., (25).toString(36), Boolean(""), Boolean([])];
---
const o = { a: 1, b: [1, 2, { c: null }], d: "x\\"\\n", e: undefined, f: () => 1, g: NaN, h: true }; return [JSON.stringify(o), JSON.stringify(o, null, 2), JSON.stringify([undefined, () => 1]), JSON.stringify("a"), JSON.stringify(undefined), JSON.parse('{"a":[1,2,{"b":null}],"c":"d"}'), JSON.parse(JSON.stringify(o)), JSON.stringify([], null, 1), JSON.stringify({ a: {} }, null, "--")];
---
const m = new Map(); const k = {}; m.set("a", 1).set(k, 2).set(NaN, 3).set(1, "n").set("1", "s").set(1.5, "f").set(-0, "z").set(true, "t").set(null, 0); const r = [m.size, m.get("a"), m.get(k), m.get(NaN), m.get(1), m.get("1"), m.get(1.5), m.get(0), m.get(true), m.get({}), m.has(null), m.delete("a"), m.delete("a"), [...m.keys()].length, [...m.values()], Array.from(m.entries()).map((e) => typeof e[0])]; m.clear(); r.push(m.size, [...m]); return r;
---
const s = new Set([3, 1, 3]); s.add("1").add(1).add(2.5); const it = s.values(); const r = [s.size, s.has(3), s.has("3"), s.delete(3), [...s], it.next(), [...it], new Set("hello").size, new Map(Object.entries({ x: 1 })).get("x"), Object.fromEntries(new Map([["p", 1], ["q", 2]]))]; return r;
---
const m = new Map([[1, "a"], [2, "b"], [3, "c"]]); const r = []; for (const [k] of m) { r.push(k); if (k === 1) { m.delete(2); m.set(9, "z"); } } const a = [1, 2]; for (const x of a) if (a.length < 6) a.push(x * 10); return [r, a];
---
const a = Object.assign({ x: 1 }, { y: 2 }, null, { x: 3 }); const f = Object.freeze({ q: 1 }); let threw = false; try { f.q = 2; } catch { threw = true; } const p = Object.create({ inherited: 5 }); p.own = 1; const n = Object.create(null); n.k = 1; return [a, f.q, threw, Object.isFrozen(f), p.inherited, Object.keys(p), n, "inherited" in p, Object.is(NaN, NaN), Object.is(0, -0)];
---
const a = { x: [1, { y: 2 }], m: new Map([["k", [1]]]) }; const b = structuredClone(a); b.x[1].y = 9; b.m.get("k").push(2); return [a.x[1].y, b.x[1].y, a.m.get("k").length, b.m.get("k").length];
---
let s = ""; for (let i = 0; i < 300; i++) s += i; let t = s; for (let i = 0; i < 5; i++) t = t + t; return [s.length, t.length, t.slice(5000, 5020), t.indexOf("299300"), t.lastIndexOf("299012"), s === t.slice(0, s.length)];
---
if (true) function_(); let n = 0; function function_() { } if (n) n = 1; else if (n === 0) n = 2; else n = 3; if (n === 2) { n = 4 } return n
---
const a = 1
const b = 2
let c = a
+ b
let d = c
;[c, d] = [d, c + 1]
const f = () => { return
5 }
return [c, d, f()]
---
const o = { if: 1, class: 2, new: 3, let: 4, of: 5, get: 6, set: 7, static: 8, async: 9 }; const { if: i, of } = o; let get = o.get, set = o.set, as = 1; return [o.class, o.new, i, of, get, set, as, o.async];
---
const cube = (x) => ({ v: x ** 3 }); const curry = (a) => (b) => (c) => a + b + c; const late = () => later; const later = 3; return [cube(2).v, curry(1)(2)(3), late(), (() => { })(), ((a, b) => a + b)(1, 2), (function () { return typeof this; }).call(undefined)];
---
const q = [[0, 0]], seen = new Set(["0,0"]); let far = 0; const W = 12, H = 9; const wall = (x, y) => (x * 7 + y * 3) % 5 === 0 && (x || y); while (q.length) { const [x, y, d = 0] = q.shift(); far = Math.max(far, d); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy, k = nx + "," + ny; if (nx < 0 || ny < 0 || nx >= W || ny >= H || seen.has(k) || wall(nx, ny)) continue; seen.add(k); q.push([nx, ny, d + 1]); } } return [seen.size, far];
---
class Heap { items = []; push(x) { const a = this.items; a.push(x); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p] <= a[i]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } } pop() { const a = this.items, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1] < a[c]) c++; if (a[i] <= a[c]) break; [a[i], a[c]] = [a[c], a[i]]; i = c; } } return top; } } const h = new Heap(); for (let i = 0; i < 40; i++) h.push((i * 37) % 41); const r = []; while (h.items.length) r.push(h.pop()); return r;
---
const words = "the cat and the dog and the bird".split(" "); const n = {}; for (const w of words) n[w] = (n[w] || 0) + 1; return Object.entries(n).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)).map(([w, c]) => \`\${w}:\${c}\`).join(" ");
---
let log = []; const o = { get a() { return 1; } } ? 1 : 2; return o;
`.split("\n---\n").filter((s) => !s.includes("get a()"));

Deno.test("the language gives what JavaScript gives", () => {
  for (const s of SNIPPETS) {
    /** @type {any} */ let want;
    want = new Function(`"use strict"; return (() => {${s}\n})();`)();
    // What crosses to the host is plain data: no functions, and undefined in lists is null.
    same(JSON.parse(JSON.stringify([value(s)])), JSON.parse(JSON.stringify([want])), s.trim());
  }
});

Deno.test("a turn can be paused after any step, with the same result and the same count", () => {
  for (const s of SNIPPETS) {
    const whole = box(s);
    if (whole.error) throw whole.error;
    const want = show(whole.out);
    const every = Math.max(1, Math.floor(whole.used / 400));
    for (let n = 1; n <= whole.used; n += every) {
      const r = box(s, { steps: [n, 1e8] });
      if (r.error) throw r.error;
      if (show(r.out) !== want || r.used !== whole.used) throw new Error(`paused after ${n}: ${show(r.out)} used ${r.used}, not ${whole.used}\n${s}`);
    }
    for (const n of [1, 2, 3, 7]) {
      const r = box(s, { steps: [n] });
      if (show(r.out) !== want || r.used !== whole.used) throw new Error(`in turns of ${n}: used ${r.used}, not ${whole.used}\n${s}`);
    }
  }
});

Deno.test("random programs give what JavaScript gives", () => {
  let seed = 12345;
  const rnd = (/** @type {number} */ n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return (seed >> 8) % n;
  };
  const one = (/** @type {string[]} */ ...list) => list[rnd(list.length)];
  /** @param {number} d @returns {string} */
  const ex = (d) => {
    if (d <= 0) return one("a", "b", "c", "o.p", "o.q", "l[0]", "l[1]", "l.length", "1", "2", "7", "'x'", "null", "undefined", "true", "g", "'3'");
    const e = () => ex(d - 1 - rnd(2));
    switch (rnd(22)) {
      case 0: case 1: case 2: return `(${e()} ${one("+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>", ">>>")} ${e()})`;
      case 3: case 4: return `(${e()} ${one("<", "<=", ">", ">=", "===", "!==", "==", "!=")} ${e()})`;
      case 5: return `(${e()} ${one("&&", "||")} ${e()})`;
      case 6: return `(${e()} ?? ${e()})`;
      case 7: return `(${e()} ? ${e()} : ${e()})`;
      case 8: return `(${one("a", "b", "c", "o.p", "l[1]", "g")} ${one("=", "+=", "-=", "*=", "|=", "||=", "&&=", "??=")} ${e()})`;
      case 9: return `(${one("a", "b", "o.q", "l[0]", "g")}${one("++", "--")})`;
      case 10: return `(${one("++", "--")}${one("a", "c", "o.p", "g")})`;
      case 11: return `(${one("!", "-", "+", "~", "typeof ")}${e()})`;
      case 12: return `f(${e()}, ${e()})`;
      case 13: return `[${e()}, ${e()}].join("")`;
      case 14: return `{ x: ${e()}, y: ${e()} }.x`.replace(/^/, "(").replace(/$/, ")");
      case 15: return `((x, y = ${e()}) => ${one("x + y", "a = x", "[x, y][1]", "(g = y, x)")})(${e()})`;
      case 16: return `[${e()}, ${e()}, ${e()}].map((x, i) => ${one("x + i", "i + a", "(b = i, x)")})[${rnd(3)}]`;
      case 17: return "`${" + e() + "}-${" + e() + "}`";
      case 18: return `(${e()}, ${e()})`;
      case 19: return `(([a, b] = [b, ${e()}]), ${e()})`;
      case 20: return `[...[${e()}], ${e()}].length`;
      default: return `(() => { try { return ${e()}; } finally { a = ${e()}; } })()`;
    }
  };
  let label = 0;
  /** @param {number} d @returns {string} */
  const st = (d) => {
    const s = () => st(d - 1);
    switch (d <= 0 ? rnd(3) : rnd(11)) {
      case 0: case 1: return `${ex(3)};`.replace(/^/, "void ");
      case 2: return `${one("a", "b", "c", "o.p", "g")} = ${ex(3)};`;
      case 3: return `if (${ex(2)}) { ${s()} } else { ${s()} }`;
      case 4: return `for (let i = 0; i < ${1 + rnd(4)}; i++) { ${s()} ${one("", "if (i === 1) continue;", "if (a) break;", "fs.push(() => i);")} ${s()} }`;
      case 5: return `{ let a = ${one("1", "b", "'q'")}; ${s()} b = a; }`;
      case 6: return `try { ${s()} ${one("", "throw a;", "null.x;")} ${s()} } catch (e) { c = typeof e; ${s()} } finally { ${s()} }`;
      case 7: return `switch (${ex(1)}) { case 1: ${s()} case ${ex(1)}: ${s()} break; default: ${s()} }`;
      case 8: return `for (const v of [${ex(1)}, ${ex(1)}]) { c = v; ${s()} }`;
      case 9: {
        const w = `w${label++}`;
        return `${w}: { ${s()} if (${ex(1)}) break ${w}; ${s()} }`;
      }
      default: return `${s()} ${s()}`;
    }
  };
  
  for (let i = 0; i < 4000; i++) {
    const code = `let a = 1, b = 2, c = "s"; let g = 5; const o = { p: 3, q: "4" }, l = [5, 6], fs = []; const f = (x, y) => { g = x; return y; }; const see = () => g;
${st(3)} ${st(3)}
return [a, b, c, g, o, l, see(), fs.map((k) => k())].map(String).concat(JSON.stringify([a, b, c, o, l]));`;
    // Objects turned into text by themselves, and functions, are allowed to differ; everything else is not.
    const want = new Function(`"use strict"; ${code}`)();
    same(value(code), want, code);
    if (i % 10) continue;
    const whole = box(code), parts = box(code, { steps: [1 + i % 7] });
    same([parts.out, parts.used], [whole.out, whole.used], code);
  }
});

// ---- counting

Deno.test("the same program, inputs and seed give the same result and count", () => {
  const s = "const a = []; for (let i = 0; i < 500; i++) a.push(Math.random()); a.sort((x, y) => x - y); const o = {}; for (const x of a) o[Math.floor(x * 1e6)] = x; return JSON.stringify(o);";
  const a = box(s, { seed: 7 }), b = box(s, { seed: 7 }), c = box(s, { seed: 8 });
  same(a.out, b.out);
  same(a.used, b.used);
  assert(a.out !== c.out);
});

Deno.test("a turn never uses more than its steps, and costly work is paid for later", () => {
  const p = compile("function turn() { const s = 'ab'.repeat(100000); let n = 0; for (let i = 0; i < 100; i++) n += s.length; }");
  const b = new Brain(p);
  let turns = 0, r;
  do {
    r = b.turn(NOTHING, 1000);
    assert(r.used <= 1000, `used ${r.used}`);
    turns++;
  } while (!r.done);
  assert(turns >= 12, `${turns} turns`);
  same(r.error, null);
});

Deno.test("an endless loop only pauses", () => {
  for (const s of ["for (;;);", "while (true) { try { null.x; } catch {} }", "const f = () => { try { f(); } finally { f(); } }; f();", "[1, 2].map(() => { for (;;); });"]) {
    const b = new Brain(compile(`function turn() { ${s} }`));
    for (let i = 0; i < 50; i++) same(b.turn(NOTHING, 4000), { done: false, used: 4000, error: null }, s);
  }
});

Deno.test("top-level code runs once, first, and can be paused too", () => {
  const p = compile("let n = 0; const t = []; for (let i = 0; i < 100; i++) t.push(i); function turn(a, b, memory) { memory.seen = [a, b.x, t.length, ++n]; }");
  const b = new Brain(p);
  let r = b.turn(["first", { x: 1 }], 50), turns = 1;
  while (!r.done) r = b.turn(NOTHING, 50), turns++;
  assert(turns > 3);
  same(b.memory(), { seen: ["first", 1, 100, 1] });
  same(b.turn(["second", { x: 2 }], 1000).done, true);
  same(b.memory(), { seen: ["second", 2, 100, 2] });
});

// ---- what the host gives

Deno.test("calls get plain values, cost steps and give values back", () => {
  /** @type {any[]} */ const got = [];
  const calls = {
    path: { cost: 100, fn: (/** @type {any[]} */ a) => (got.push(a), [{ x: 1, y: [2] }]) },
    bad: { cost: 1, fn: () => { throw new Error("no such thing"); } },
  };
  const p = compile("function turn(me, w, memory) { const r = path([{ x: 1, f: () => 1 }], undefined, 'a', NaN); r[0].x++; r.push(1); memory.r = r; try { bad(); } catch (e) { memory.e = e.message; } }");
  const b = new Brain(p, { calls });
  const r = b.turn(NOTHING, 5000);
  same(r.error, null);
  assert(r.used > 100 && r.used < 300, `used ${r.used}`);
  same(got, [[[{ x: 1 }], undefined, "a", NaN]]);
  same(b.memory(), { r: [{ x: 2, y: [2] }, 1], e: "bad: no such thing" });
});

Deno.test("console.log goes to log", () => {
  same(box("console.log('a', 1, [1, { b: 2 }], null, new Map([[1, 2]]), new Error('x')); log('plain');").logs, ['a 1 [1,{"b":2}] null Map [[1,2]] Error: x', "plain"]);
});

Deno.test("shared values are not copied and cannot be changed", () => {
  const map = share({ tiles: "##..", floor: [0, 1, 2] });
  const world = share({ tick: 5, map, creatures: [{ id: 1, x: 2 }, { id: 2, x: 1 }] });
  const ways = ["w.tick = 1", "w.extra = 1", "delete w.tick", "w.creatures.push(1)", "w.creatures.sort((a, b) => a.x - b.x)", "w.creatures[0].x++", "w.map.floor[0] = 9",
    "w.map.floor.length = 0", "Object.assign(w, { a: 1 })", "w.creatures.reverse()", "w.creatures.splice(0, 1)", "w.map.floor.fill(1)", "[w.tick] = [3]", "w[5] = 1", "w.creatures[9] = 1",
    "w.creatures.pop()", "w.creatures.shift()", "w.creatures.unshift(1)", "w.creatures.sort()"];
  for (const s of ways) {
    const r = new Brain(compile(`function turn(me, w) { ${s}; }`)).turn([{}, world], 1000);
    assert(r.error?.message.includes("read-only"), `${s}: ${r.error?.message}`);
  }
  const p = compile("function turn(me, w, memory) { me.x = 1; const near = [...w.creatures].sort((a, b) => a.x - b.x)[0]; memory.v = [near.id, w.map.tiles[2], w.map.floor.at(-1), { ...near, x: 7 }, w.map === w.map, JSON.stringify(w.map)]; }");
  const a = new Brain(p), b = new Brain(p);
  for (const brain of [a, b]) {
    same(brain.turn([{ x: 0 }, world], 1000).error, null);
    same(brain.memory().v, [2, ".", 2, { id: 2, x: 7 }, true, '{"tiles":"##..","floor":[0,1,2]}']);
  }
});

// ---- memory

Deno.test("memory lasts, passes to the next brain, and is plain", () => {
  const p = compile("function turn(me, world, memory) { memory.n = (memory.n ?? 0) + 1; memory.f = () => 1; memory.m = new Map(); memory.bad = NaN; memory.none = undefined; }");
  const a = new Brain(p, { memory: { old: [1, { x: "y" }] } });
  for (let i = 0; i < 5; i++) same(a.turn(NOTHING, 1000).error, null);
  same(a.memory(), { old: [1, { x: "y" }], n: 5, m: {}, bad: null });
  const b = new Brain(p, { memory: a.memory() });
  b.turn(NOTHING, 1000);
  same(b.memory().n, 6);
  same(new Brain(compile("function turn(a, b, memory) { memory.x = 1; null.y; }"), { memory: { keep: 1 } }).memory(), { keep: 1 });
});

Deno.test("memory is readable at any time, even after an error or when it is too big or in a circle", () => {
  const b = new Brain(compile("function turn(a, b, memory) { memory.x = 1; memory.me = memory; memory.big = 'x'.repeat(70000); memory.y = 2; for (;;); }"));
  b.turn(NOTHING, 20000);
  same(b.memory(), { x: 1, y: 2 });
  const c = new Brain(compile("function turn(a, b, memory) { memory.x = 1; null.y; }"));
  assert(c.turn(NOTHING, 100).error);
  same(c.memory(), { x: 1 });
});

Deno.test("too much left in memory ends the brain", () => {
  const big = new Brain(compile("function turn(a, b, memory) { memory.big = 'x'.repeat(70000); }")).turn(NOTHING, 1e6);
  assert(big.error?.message.includes("64 KB"));
  const many = new Brain(compile("function turn(a, b, memory) { let l = [1]; for (let i = 0; i < 30; i++) l = [l, l]; memory.l = l; }")).turn(NOTHING, 1e6);
  assert(many.error?.message.includes("64 KB"));
  const round = new Brain(compile("function turn(a, b, memory) { memory.me = memory; }")).turn(NOTHING, 1e6);
  assert(round.error?.message.includes("circle"));
});

Deno.test("using too much memory ends the brain, however it is done", () => {
  const ways = [
    "const a = []; for (;;) a.push(1);", "const a = []; for (;;) a.push([]);", "const a = []; for (;;) a.push({ x: 1 });", "let s = 'x'; for (;;) s += s;", "let s = ''; for (;;) s += 'abc';",
    "'x'.repeat(1e9);", "'x'.repeat(2 ** 30);", "'x'.padStart(1e9);", "new Array(1e9);", "new Array(4294967295);", "Array(1e7).fill(0);", "const a = []; a[1e9] = 1;", "const a = []; a.length = 1e8;",
    "const o = {}; for (let i = 0; ; i++) o[i] = i;", "const o = {}; for (let i = 0; ; i++) o['k' + i] = i;", "const m = new Map(); for (let i = 0; ; i++) m.set(i, i);", "const m = new Set(); for (let i = 0; ; i++) m.add('a' + i);",
    "let l = null; for (;;) l = { l };", "let f = () => 1; for (;;) { const g = f; f = () => g; }", "Array.from({ length: 1e9 });", "Array.from({ length: 1e9 }, () => 1);", "let a = [1, 2, 3]; for (;;) a = a.concat(a);",
    "let a = [1]; for (;;) a = [...a, ...a];", "let a = [1]; for (;;) a.push(...a);", "let s = 'ab'; for (;;) s = s.replaceAll('a', s);", "const a = []; for (;;) a.push('x'.repeat(1000) + a.length);",
    "let a = [1, 2]; for (;;) a = a.flatMap((x) => [x, x]);", "let s = 'a,b'; for (;;) s = [s, s].join();", "let a = ['x'.repeat(1000)]; for (;;) { a = [a, a]; String(a); }", "let o = {}; for (;;) o = structuredClone({ a: o, b: o });".replace("structuredClone(", "JSON.parse(JSON.stringify(").replace("});", "}));"),
    "let s = 'x'; for (;;) s = `${s}${s}`;", "const a = []; for (let i = 0; ; i++) a.push(class { x = i });", "let p = {}; for (;;) p = Object.create(p);", "const f = (...a) => f(...a, 1); try { f(); } catch {} const k = []; for (;;) k.push(k.slice());",
    "let b = () => 1; const l = []; for (;;) l.push(b.bind(null, 1, 2, 3));", "'a'.repeat(400000).split('');", "const a = Array(30000).fill(1); a.map(() => 'x'.repeat(100) + Math.random());",
  ];
  for (const s of ways) {
    const started = performance.now();
    const { error } = box(s, { steps: [4000] });
    const ms = performance.now() - started;
    assert(error && /memory|nested too deeply/.test(error.message), `${s}: ${error?.message}`);
    assert(ms < 3000, `${s} took ${ms} ms`);
  }
});

Deno.test("throwing things away is free", () => {
  same(box("let n = 0; for (let i = 0; i < 30000; i++) { const o = { a: [1, 2, i], s: 'number ' + i }; n += o.a.length; } return n;").out, 90000);
  same(box("let s; for (let i = 0; i < 200; i++) s = 'x'.repeat(100000); return s.length;").out, 100000);
});

Deno.test("old shared worlds count as memory; the present one does not", () => {
  const world = (/** @type {number} */ t) => share({ t, list: Array.from({ length: 3000 }, (_, i) => ({ id: i, x: i })) });
  const keep = new Brain(compile("const old = []; function turn(me, w) { old.push(w); }"));
  /** @type {any} */ let r;
  for (let i = 0; i < 30 && !r?.error; i++) {
    r = keep.turn([{}, world(i)], 4000);
    if (!r.error) r = keep.turn([{}, world(i)], 4000);
  }
  // The count is only made when the brain itself has made something, so make it do that.
  const both = new Brain(compile("const old = []; function turn(me, w) { old.push(w); let s = []; for (let i = 0; i < 40; i++) s = Array(1000).fill(i); }"));
  for (let i = 0; i < 60 && !r?.error; i++) r = both.turn([{}, world(i)], 1e5);
  assert(r.error?.message.includes("memory"), "kept 60 old worlds");
  const fine = new Brain(compile("function turn(me, w) { let s; for (let i = 0; i < 100; i++) s = Array(1000).fill(i); }"));
  for (let i = 0; i < 20; i++) same(fine.turn([{}, world(i)], 1e5).error, null);
});

Deno.test("the host's own memory stays small when small pieces are kept of big texts", () => {
  const gc = /** @type {any} */ (globalThis).gc;
  const before = Deno.memoryUsage().heapUsed;
  /** @type {Brain[]} */ const keep = [];
  for (const s of [
    "k.push(('x'.repeat(90000) + k.length).slice(100, 120));", "k.push((' '.repeat(90000) + 'thirteen chars here').trim());", "k.push(('y'.repeat(90000) + ',something longer than that').split(',')[1]);",
    "k.push(('z'.repeat(90000) + 'some more text').replace('z'.repeat(90000), 'short text '));",
  ]) {
    const b = new Brain(compile(`const k = []; function turn() { for (let i = 0; i < 1000; i++) { ${s} } }`));
    const r = b.turn(NOTHING, 1e9);
    same(r.error, null, s);
    keep.push(b);
  }
  gc?.();
  const used = Deno.memoryUsage().heapUsed - before;
  assert(used < 150e6, `${Math.round(used / 1e6)} MB for ${keep.length} brains`);
});

// ---- mistakes

Deno.test("mistakes while running have the right line and plain words", () => {
  dies("\n\nnull.x;", "Cannot read x of null", 3);
  dies("const o = {};\no.a.b = 1;", "Cannot set b of undefined", 2);
  dies("const o = {};\no.go();", "o.go is not a function", 2);
  dies("let f;\n\nf();", "f is not a function", 3);
  dies("throw new Error('mine');", "mine", 1);
  dies("const e = new Error('made here');\n\nthrow e;", "made here", 1);
  dies("throw 'text';", "Thrown: text");
  dies("const f = (n) => {\n  if (n) return f(n - 1);\n  return n.x.y;\n};\nf(3);", "Cannot read y of undefined", 3);
  dies("[1, 2].map((x) => {\n  return x.a.b;\n});", "Cannot read b of undefined", 2);
  dies("[3, 1].sort(\n5);", "sort needs a function", 1);
  dies("nothing;", "nothing is not defined");
  dies("x; const x = 1;", "x is used before it has its value");
  dies("class A {}\nA();", "is a class; use new", 2);
  dies("for (const x of { a: 1 });", "cannot be looped over");
  dies("(1).toFixed(1000);", "");
  dies("try {\n  null.a;\n} finally {\n  log(1);\n}", "Cannot read a of null", 2);
  dies("[].reduce((a, b) => a);", "empty list");
  dies("'abc'.x = 1;", "Cannot set x of a text");
  dies("JSON.parse('{a');", "not JSON");
  dies("const a = {}; a.a = a; JSON.stringify(a);", "circle");
  dies("new (() => 1)();", "cannot be used with new");
  dies("const { a } = null;", "Cannot read a of null");
  dies("const [a] = undefined;", "Cannot take undefined apart");
  dies("1 in 5;", "right side of in");
});

Deno.test("after an error the brain stays dead", () => {
  const b = new Brain(compile("function turn() { null.x; }"));
  const first = b.turn(NOTHING, 100);
  assert(first.done && first.error);
  same(b.turn(NOTHING, 100), { done: true, used: 0, error: first.error });
});

Deno.test("code that is not in the language is refused with its line", () => {
  const f = (/** @type {string} */ s) => `function turn() {\n${s}\n}`;
  refused(f("let a = /x/g;"), "Regular expressions", 2);
  refused(f("async function f() {}"), "async", 2);
  refused(f("const f = async () => 1;"), "async", 2);
  refused(f("await x;"), "await", 2);
  refused(f("function* g() {}"), "Generator", 2);
  refused(f("const o = { get a() { return 1; } };"), "Getters", 2);
  refused(f("class A { set a(v) {} }"), "Getters", 2);
  refused(f("import x from 'y';"), "import", 2);
  refused("export function turn() {}", "export", 1);
  refused(f("return 10n;"), "Big integers", 2);
  refused(f("x`a`;"), "Tagged", 2);
  refused(f("new Date();"), "Date is not available", 2);
  refused(f("eval('1');"), "eval is not available", 2);
  refused(f("const a = 1; a = 2;"), "a is a constant", 2);
  refused(f("let a; let a;"), "declared twice", 2);
  refused(f("Math = 1;"), "built in", 2);
  refused(f("let a = 1 +;"), "Did not expect", 2);
  refused(f("if (x {"), "never closed", 2);
  refused(f("if (x] {"), "is still open", 2);
  refused("function turn() {\n  if (1) {\n}", "never closed", 1);
  refused(f("let s = 'abc;"), "never closed", 2);
  refused(f("return `abc ${1"), "", undefined);
  refused(f("break;"), "break", 2);
  refused(f("a b;"), "Expected the end", 2);
  refused(f("let @ = 1;"), "cannot be used here", 2);
  refused("const x = 1;", "no function turn");
  refused("", "no function turn");
  refused("x".repeat(300000), "200 KB");
  refused(f("super.x();"), "super", 2);
  refused(f("1 = 2;"), "cannot be assigned", 2);
  try {
    compile(f("moove(1, 2);"), { calls: ["move"] });
    throw new Error("not refused");
  } catch (e) {
    assert(e instanceof BrainError && e.message === "moove is not defined." && e.line === 2, String(e));
  }
  compile(f("if (typeof route !== 'undefined') route(1); move(1);"), { calls: ["move"] });
});

// ---- trying to get out, and to bring the host down

Deno.test("nothing of the host can be reached", () => {
  const roots = ["{}", "[]", "''", "(1)", "true", "(() => 2)", "Math", "JSON", "Object", "Array", "Error", "new Error('x')", "new Map()", "new Set()", "[].values()", "Math.max", "[].map", "''.at", "out", "log", "console", "console.log", "(class { m() {} })", "(function () {})", "(() => 2).bind()"];
  const names = ["constructor", "__proto__", "prototype", "__defineGetter__", "__lookupGetter__", "caller", "callee", "arguments", "valueOf", "toString", "k", "shape", "s", "x", "d", "ro", "m", "fn", "host", "tree", "next", "t"];
  // Follow every such name three deep. Whatever comes out must be a value of the box, never something of the host.
  const code = `const names = ${JSON.stringify(names)}; const found = [];
    const look = (v, path, depth) => { if (v === undefined || v === null) return; const t = typeof v;
      if (t === "function") { let r; try { r = v("return 1"); } catch (e) { r = undefined; } if (r === 1) found.push(path); try { r = new v("return 1"); if (typeof r === "function" && r() === 1) found.push("new " + path); } catch (e) {} }
      if (depth) for (const n of names) look(v[n], path + "." + n, depth - 1); };
    [${roots.join(", ")}].forEach((v, i) => look(v, "root" + i, 3)); return found.filter((f) => !f.endsWith("valueOf"));`;
  same(value(code.replaceAll('"return 1"', '"return 1"')), []);
  same(value("return [({}).constructor, ({}).__proto__, [].constructor, ''.constructor, (1).constructor, (() => 1).constructor, Math.constructor, Math.max.constructor, log.constructor].map((x) => x === undefined);"), Array(9).fill(true));
  for (const s of ["({}).constructor.constructor('return this')();", "[].map.constructor('return this')();", "log.constructor('return Deno')();", "''.sub.constructor('x')", "(() => {}).constructor('x')()"]) dies(s, /Cannot read|not a function|has no/);
  for (const w of ["globalThis", "window", "self", "Deno", "process", "require", "fetch", "Function", "Reflect", "Proxy", "Symbol", "setTimeout", "WebAssembly"]) refused(`function turn() { ${w}; }`, "not available");
});

Deno.test("names like __proto__ are ordinary, and never reach the host's objects", () => {
  same(value("const o = {}; o.__proto__ = { hacked: 1 }; o['constructor'] = 5; return [o.hacked === undefined, o.constructor, Object.keys(o), ({}).hacked === undefined];"), [true, 5, ["__proto__", "constructor"], true]);
  /** @type {any} */ let got;
  const calls = { give: { cost: 0, fn: (/** @type {any[]} */ [v]) => void (got = v) } };
  const b = new Brain(compile(`function turn(a, b, memory) { const evil = JSON.parse('{"__proto__":{"hacked":1},"constructor":{"prototype":{"hacked":1}},"a":1}'); evil["__proto__"] = { hacked: 2 }; give(evil); memory.evil = evil; memory["__proto__"] = { hacked: 3 }; }`), { calls });
  same(b.turn(NOTHING, 1e5).error?.message, undefined);
  for (const v of [got, b.memory(), b.memory().evil]) {
    assert(Object.getPrototypeOf(v) === Object.prototype, "the prototype was changed");
    assert(v.hacked === undefined);
  }
  assert(/** @type {any} */ ({}).hacked === undefined);
  const c = new Brain(compile("function turn(a, b, memory) { memory.ok = [memory.x.hacked === undefined, a.hacked === undefined]; }"), { memory: JSON.parse('{"x":{"__proto__":{"hacked":1}}}') });
  same(c.turn([JSON.parse('{"__proto__":{"hacked":1}}'), null], 1e5).error, null);
  same(c.memory().ok, [true, true]);
});

Deno.test("built-in things cannot be changed, so brains cannot reach each other", () => {
  for (const s of ["Math.max = 1", "Math.x = 1", "Object.keys = 1", "Array.x = 1", "[].map.x = 1", "console.log = 1", "Object.assign(Math, { a: 1 })", "delete Math.max", "log.x = 1", "Error.prototype.message = 'x'", "Error.prototype.x = 1", "JSON.parse = 1", "Map.x = 1"]) dies(`${s};`, /read-only|Cannot/);
});

Deno.test("calls inside builtins, bound calls and odd callbacks are safe", () => {
  same(value("return [[1, 2].map(Math.max), [[1, 2]].map(JSON.stringify.bind(null)).length, 0, ['a'].map(''.concat.call.bind(''.concat, 'x')), [1].map([].push.bind([])), Reflecty()]; function Reflecty() { return Math.max.call.call(Math.max, null, 1, 2); }"), [[NaN, NaN], 1, [1, 3], ["xa", 0].slice(0, 1).map(() => "xa0a").map(() => "xa0a"), [1 + 2], 2].map((v, i) => i === 3 ? new Function("return ['a'].map(''.concat.call.bind(''.concat, 'x'))")() : i === 2 ? 0 : v));
  dies("const f = Math.max.call; f();", "not a function");
  dies("let f = () => 1; for (let i = 0; i < 500; i++) f = f.call.bind(f); f();", "");
  dies("[].push.call(5, 1);", "");
  dies("''.slice.call(null);", "");
  dies("new Map().get.call({}, 1);", "");
  dies("[].map.call({}, () => 1);", "");
  dies("[].map.call(undefined, () => 1);", "");
  dies("new Map().forEach.call([], () => 1);", "");
  dies("[].values().next.call({});", "");
  dies("(() => 1).bind.call(5);", "");
  dies("[].values.call('abc');", "");
});

Deno.test("deep recursion ends in an error the brain can catch", () => {
  same(value("let n = 0; const f = () => { n++; f(); }; try { f(); } catch (e) { return [e.name, n > 500]; }"), ["RangeError", true]);
  same(value("const f = (a) => [1].map(() => f(a)); try { f(1); } catch (e) { return e.name; }"), "RangeError");
  same(value("const f = () => [2, 1].sort(f); try { f(); } catch (e) { return e.name; }"), "RangeError");
  same(value("let a = []; for (let i = 0; i < 5000; i++) a = [a]; const r = []; for (const f of [() => String(a), () => JSON.stringify(a), () => a.flat(Infinity), () => structuredClone(a), () => a == 1, () => a + 1, () => a < 1, () => +a, () => ({})[a], () => log(a)]) try { f(); r.push(0); } catch (e) { r.push(1); } return r;"), [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  same(value("const a = []; a.push(a); try { return String(a); } catch (e) { return e.name; }"), "RangeError");
  const f = "function turn() { const f = (...a) => f(...a, ...a, 1); f(); }";
  assert(new Brain(compile(f)).turn(NOTHING, 1e8).error);
});

Deno.test("deeply nested or odd code cannot bring the compiler down", () => {
  const n = 60000;
  const shapes = ["(".repeat(n), "[".repeat(n), "{".repeat(n), "(".repeat(n) + "1" + ")".repeat(n), "[".repeat(n) + "]".repeat(n), "{".repeat(n) + "}".repeat(n), "!".repeat(n) + "1", "- ".repeat(n) + "1", "a" + ".b".repeat(n), "a" + "[0]".repeat(n), "a" + "()".repeat(n), "1" + "+1".repeat(n), "1" + "**1".repeat(n), "1" + "?1:1".repeat(n),
    "a=".repeat(n) + "1", "()=>".repeat(n) + "1", "function f(){".repeat(10000) + "}".repeat(10000), "if(1)".repeat(n / 2) + ";", "if(1);else ".repeat(15000) + ";", "`${".repeat(n), "`${".repeat(20000) + "1" + "}`".repeat(20000), "new ".repeat(n / 2) + "a", "typeof ".repeat(20000) + "1", "a?.".repeat(n) + "b", "x:".repeat(n) + ";", "for(;;)".repeat(20000) + ";", "[".repeat(20000) + "a" + "]=".repeat(20000) + "1",
    "class A extends ".repeat(10000) + "B {}", "1,".repeat(n) + "1", "...".repeat(n), "a" + "||b".repeat(n), "/*", "`", "'", "\\", "\u0000", "\ud800", "#", "a\\u0062", "do ".repeat(n), "try{".repeat(n / 2), "switch(1){case ".repeat(10000), "{a:".repeat(n), "({a:".repeat(30000), "async ".repeat(30000), "let ".repeat(n), "0x", "1e", "1e999", "08", "1__0", "\"\\u{110000}\"", "\"\\u{", "?.", "?.5"];
  for (const s of shapes) {
    const started = performance.now();
    try {
      compile(`function turn() {} ${s}`);
    } catch (e) {
      if (!(e instanceof BrainError)) throw new Error(`${s.slice(0, 30)}: ${e}`);
      assert(e.line >= 1 && e.message.length < 300);
    }
    const ms = performance.now() - started;
    assert(ms < 1000, `${s.slice(0, 30)} took ${ms} ms`);
  }
  // Cuts and changes in ordinary code: always a BrainError or a program.
  const code = SNIPPETS.map((s) => `function f() {${s}\n}`).join("\n") + "\nfunction turn() {}";
  for (let i = 0; i < 1500; i++) {
    const a = (i * 7919) % code.length, b = (i * 104729) % code.length;
    const s = i % 3 === 0 ? code.slice(0, a) : i % 3 === 1 ? code.slice(0, a) + code.slice(a + 1 + i % 5) : code.slice(0, a) + code.slice(b, b + 9) + code.slice(a);
    try {
      compile(s);
    } catch (e) {
      if (!(e instanceof BrainError)) throw new Error(`${e instanceof Error ? e.stack : e}\n${s.slice(Math.max(0, a - 80), a + 80)}`);
    }
  }
});

Deno.test("no single turn holds up the host, whatever the brain does", () => {
  const big = "const s = 'a'.repeat(200000), t = 'a'.repeat(100000) + 'b', l = Array(25000).fill(0).map((_, i) => (i * 7919) % 25013);";
  const ways = [
    "s.indexOf(t);", "s.lastIndexOf('b' + s.slice(9));", "s.includes('a'.repeat(31) + 'b');", "s.lastIndexOf('b' + 'a'.repeat(31));", "s.replaceAll('a', 'b');", "s.split('a'.repeat(50));", "s.replaceAll('a'.repeat(40), 'c');", "s === ('a' + s).slice(1);",
    "s < t;", "s == ('a' + s).slice(1);", "l.sort();", "l.toSorted((a, b) => a - b);", "l.join();", "l.indexOf(-1);", "l.includes(s);", "l.reverse();", "l.concat(l).length;", "l.slice().length;", "l.shift(); l.push(1);", "l.unshift(l.pop());", "[...l].length;",
    "Math.max(...l.slice(0, 15000));", "JSON.stringify(l);", "JSON.parse(JSON.stringify(l));", "JSON.parse('[' + '[],'.repeat(9000) + '1]');", "s.toUpperCase();", "s.trim();", "Number(s);", "parseInt(s);", "+('1'.repeat(200000));", "({})[s];", "new Set(l).size;",
    "new Map(l.slice(0, 8000).map((x) => [x, x])).size;", "l.flat();", "structuredClone(l);", "Object.keys(l).length;", "Object.assign({}, l.slice(0, 5000));", "s.slice(0, 50000).split('').length;", "for (const c of s);", "s.localeCompare(t);", "new Map([[s, 1]]).get(('a' + s).slice(1));", "try { null.x; } catch {}",
    "let q = s; q += 'x'; q.charCodeAt(5);", "let q = 'x' + s; q = q.slice(1);", "`${s}`.length;", "l.fill(1);", "l.splice(5, 1, 2);", "const o = {}; for (let i = 0; i < 40; i++) o['z' + i] = 1; ({ ...o });", "Array.from({ length: 25000 }).length;",
  ];
  /** @type {string[]} */ const slow = [];
  for (const s of ways) {
    const b = new Brain(compile(`${big} function turn() { for (;;) { ${s} } }`), { limit: 6 << 20 });
    let r = b.turn(NOTHING, 1e7), most = 0;
    const started = performance.now();
    for (let i = 0; i < 200; i++) {
      const t = performance.now();
      r = b.turn(NOTHING, 4000);
      most = Math.max(most, performance.now() - t);
      if (r.error) throw new Error(`${s}: ${r.error.message}`);
    }
    const mean = (performance.now() - started) / 200;
    if (mean > 1 || most > 60) slow.push(`${s} mean ${mean.toFixed(2)} ms, most ${most.toFixed(1)} ms`);
  }
  same(slow, []);
});

// ---- the machine itself

Deno.test("the numbers in vm.js are those of ops.js", async () => {
  const text = await Deno.readTextFile(new URL("../game/brain/vm.js", import.meta.url));
  const found = [...text.matchAll(/case (\d+) \/\* ([A-Z0-9]+) \*\//g)].map((m) => [Number(m[1]), m[2]]);
  same(found.length, NAMES.length);
  for (const [n, name] of found) same(NAMES[/** @type {number} */ (n)], name);
  assert(!/\beval\(|new Function|[^a-zA-Z.]Function\(/.test(text));
});

Deno.test("it is fast enough for 50 brains", () => {
  const b = new Brain(compile(`
    const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    function turn(me, world, memory) {
      let best = null, d = Infinity;
      for (let k = 0; k < 1000; k++) {
        for (const c of world.creatures) { if (c.id === me.id || c.hp <= 0) continue; const e = near(me, c); if (e < d) { d = e; best = c; } }
        for (let i = 0; i < world.map.floor.length; i++) if (world.map.floor[i] > d + k) memory.high = i;
        memory.target = best.id;
      }
    }`));
  const world = share({ creatures: Array.from({ length: 50 }, (_, i) => ({ id: i, x: i * 3.5, y: i % 7, hp: 100 - i })), map: { floor: Array.from({ length: 200 }, (_, i) => i % 5) } });
  let used = 0;
  const run = (/** @type {number} */ n) => {
    const started = performance.now();
    used = 0;
    for (let i = 0; i < n; i++) {
      const r = b.turn([{ id: 0, x: 1, y: 1 }, world], 4000);
      if (r.error) throw r.error;
      used += r.used;
    }
    return used / (performance.now() - started) / 1000;
  };
  run(500);
  const speed = run(5000);
  console.log(`      ${speed.toFixed(0)} million steps a second`);
  assert(speed > 15, `${speed} million steps a second`);
});
