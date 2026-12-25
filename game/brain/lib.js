// What is built in to the language of brains: Math, JSON, lists, texts, Map, Set and so on.
// Every built-in gets the machine, and pays for its work with `vm.debt` (steps) and `vm.alloc` (memory).
import * as T from "./values.js";
import { EMPTY, list, V, Walk } from "./values.js";

/** @typedef {import("./vm.js").Brain} Brain */
/** @typedef {(vm: Brain, self: any, r: any[], at: number, n: number) => any} Native  arguments are in r[at] to r[at + n - 1] */

// How a function is called (`t` of what it runs). 0 is code of the brain.
export const NATIVE = 1, CALLER = 2, HOST = 3, BOUND = 4, DO_CALL = 5, DO_APPLY = 6;

const tree = new T.Tree(2000);

/** @param {any} x */
function builtin(x) {
  const v = new V(T.FN, T.NO_SHAPE, EMPTY, x);
  v.ro = 2;
  return v;
}
/** What `this` must be for a built-in: a kind of V, or one of these. */
export const ANY = -1, A_TEXT = 100, A_NUMBER = 101, A_TRUTH = 102, SOMETHING = 103;
/** @param {string} name @param {Native} fn @param {Native | null} [make] what `new` does @param {number} [on] what `this` must be */
const native = (name, fn, make = null, on = ANY) => builtin({ t: NATIVE, name, fn, make, on, error: null });

/** @param {Record<string, Native | V | number | string>} props @param {V | null} [proto] */
function space(props, proto = null) {
  const o = new V(T.OBJ, tree.root(proto), list(), null);
  for (const [k, v] of Object.entries(props)) T.put(o, k, typeof v === "function" ? native(k, v) : v);
  o.ro = 2;
  return o;
}
/** @param {V} f @param {Record<string, Native | V | number | string>} props */
function statics(f, props) {
  f.d = space(props);
  return f;
}
/** @param {number} on what they are methods of @param {Record<string, Native | V>} props @returns {Map<string, V>} */
const methods = (on, props) => new Map(Object.entries(props).map(([k, v]) => [k, v instanceof V ? v : native(k, v, null, on)]));

/** A whole number from an argument. @param {Brain} vm @param {any} v @param {number} other if it is missing */
function int(vm, v, other) {
  if (v === undefined) return other;
  const n = Math.trunc(vm.num(v));
  return n !== n ? 0 : n;
}
/** A place in something of length `len`, where negative counts from the end. @param {Brain} vm @param {any} v @param {number} other @param {number} len */
function place(vm, v, other, len) {
  const n = int(vm, v, other);
  return n < 0 ? Math.max(0, len + n) : Math.min(n, len);
}

// ---- Math

/** Those with an instruction of their own; see `math1` and `math2` in vm.js. */
export const MATH1 = ["floor", "abs", "sqrt", "round", "ceil", "sin", "cos", "sign", "trunc", "tan", "atan", "exp", "log"];
export const MATH2 = ["max", "min", "atan2", "hypot", "pow"];
/** @type {Record<string, number>} */
export const MATH_CONSTANTS = {
  PI: Math.PI, E: Math.E, LN2: Math.LN2, LN10: Math.LN10, LOG2E: Math.LOG2E, LOG10E: Math.LOG10E, SQRT2: Math.SQRT2, SQRT1_2: Math.SQRT1_2,
};
/** @type {Record<string, any>} */
const math = { ...MATH_CONSTANTS };
for (const name of ["acos", "acosh", "asin", "asinh", "atanh", "cbrt", "clz32", "cosh", "expm1", "fround", "log10", "log1p", "log2", "sinh", "tanh", ...MATH1]) {
  const f = /** @type {(x: number) => number} */ (/** @type {any} */ (Math)[name]);
  math[name] = /** @type {Native} */ ((vm, _, r, at, n) => f(n ? vm.num(r[at]) : NaN));
}
for (const name of ["atan2", "imul", "pow"]) {
  const f = /** @type {(x: number, y: number) => number} */ (/** @type {any} */ (Math)[name]);
  math[name] = /** @type {Native} */ ((vm, _, r, at, n) => f(n ? vm.num(r[at]) : NaN, n > 1 ? vm.num(r[at + 1]) : NaN));
}
/** @type {Native} */
math.max = (vm, _, r, at, n) => {
  let m = -Infinity;
  vm.debt += n >> 2;
  for (let i = 0; i < n; i++) m = Math.max(m, vm.num(r[at + i]));
  return m;
};
/** @type {Native} */
math.min = (vm, _, r, at, n) => {
  let m = Infinity;
  vm.debt += n >> 2;
  for (let i = 0; i < n; i++) m = Math.min(m, vm.num(r[at + i]));
  return m;
};
/** @type {Native} */
math.hypot = (vm, _, r, at, n) => {
  if (n === 2) return Math.hypot(vm.num(r[at]), vm.num(r[at + 1]));
  vm.debt += n >> 2;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += vm.num(r[at + i]) ** 2;
  return Math.sqrt(sum);
};
/** @type {Native} */
math.random = (vm) => vm.random();

// ---- texts

/** A copy of a text that does not keep the bigger text it was cut from alive in the host. @param {string} s */
const fresh = (s) => (" " + s).slice(1);

/** A piece of a text. @param {Brain} vm @param {string} s @param {number} a @param {number} b */
function cut(vm, s, a, b) {
  const r = s.slice(a, b);
  if (r.length < 2) return r;
  vm.debt += r.length >> 5;
  vm.alloc(T.sizeOfText(r));
  return r.length >= 13 && s.length > 4 * r.length + 64 ? fresh(r) : r;
}

/** A text without the spaces around it. @param {Brain} vm @param {string} s @param {string} t */
function trimmed(vm, s, t) {
  vm.debt += s.length >> 5;
  if (t.length === s.length) return s;
  vm.alloc(T.sizeOfText(t));
  return t.length >= 13 && s.length > 4 * t.length + 64 ? fresh(t) : t;
}

/** Counts a new text. @param {Brain} vm @param {string} s */
function made(vm, s) {
  if (s.length > 1) {
    vm.debt += s.length >> 4;
    vm.alloc(T.sizeOfText(s));
  }
  return s;
}

/**
 * Finds one text in another. The host's own search can take time in proportion to both lengths multiplied, so a long
 * thing to look for is searched for in another way (Knuth, Morris and Pratt's).
 * @param {Brain} vm @param {string} s @param {string} what @param {number} from @param {number} [until] if given, finds the last that starts no later
 */
function find(vm, s, what, from, until = -1) {
  if (what.length <= 32) {
    if (until >= 0) {
      vm.debt += s.length >> 1;
      return s.lastIndexOf(what, until);
    }
    const i = s.indexOf(what, from);
    vm.debt += (i < 0 ? Math.max(0, s.length - from) : i - from) * (what.length < 4 ? 1 : 4) >> 5;
    return i;
  }
  if (what.length > s.length - from) return -1;
  const m = what.length;
  const back = new Int32Array(m);
  for (let i = 1, k = 0; i < m; i++) {
    while (k > 0 && what.charCodeAt(i) !== what.charCodeAt(k)) k = back[k - 1];
    if (what.charCodeAt(i) === what.charCodeAt(k)) k++;
    back[i] = k;
  }
  let i = from, last = -1;
  for (let k = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    while (k > 0 && c !== what.charCodeAt(k)) k = back[k - 1];
    if (c === what.charCodeAt(k)) k++;
    if (k < m) continue;
    if (until < 0) break;
    if (i - m + 1 > until) break;
    last = i - m + 1;
    k = back[k - 1];
  }
  vm.debt += (m + i - from) >> 1;
  return until >= 0 ? last : i < s.length ? i - m + 1 : -1;
}

/** @param {Brain} vm @param {any} v @param {string} what */
function plainText(vm, v, what) {
  if (v instanceof V && v.k === T.FN) throw vm.fail("TypeError", `${what} with a function is not supported`);
  return vm.str(v);
}

/** @param {Brain} vm @param {string} s @param {string} what @param {string} by @param {boolean} all */
function replace(vm, s, what, by, all) {
  const special = by.includes("$");
  let out = "", from = 0, look = 0;
  while (look <= s.length) {
    const i = find(vm, s, what, look);
    if (i < 0) break;
    let put = by;
    if (special) {
      put = by.replace(/\$([$&`'])/g, (_, c) => c === "$" ? "$" : c === "&" ? what : c === "`" ? s.slice(0, i) : s.slice(i + what.length));
    }
    vm.debt += 2 + (put.length >> 4);
    vm.alloc(2 * (put.length + i - from));
    out += s.slice(from, i) + put;
    from = i + what.length;
    look = from + (what.length ? 0 : 1);
    if (!all) break;
  }
  if (!from && !look) return s;
  return vm.flat(made(vm, out + s.slice(from)));
}

/** Texts in an order that is the same on every machine: by letter first, small before capital. @param {string} a @param {string} b */
function compareTexts(a, b) {
  const x = a.toLowerCase(), y = b.toLowerCase();
  if (x !== y) return x < y ? -1 : 1;
  return a === b ? 0 : a > b ? -1 : 1;
}

/** @param {Brain} vm @param {any} self @param {any[]} r @param {number} at @param {number} n @param {boolean} start */
function pad(vm, self, r, at, n, start) {
  const len = int(vm, r[at], 0), fill = n > 1 && r[at + 1] !== undefined ? vm.str(r[at + 1]) : " ";
  if (len <= self.length || !fill) return self;
  vm.alloc(2 * len);
  vm.debt += len >> 4;
  return vm.flat(start ? self.padStart(len, fill) : self.padEnd(len, fill));
}

export const TEXT = methods(A_TEXT, {
  charAt: (vm, s, r, at, n) => s.charAt(n ? int(vm, r[at], 0) : 0),
  charCodeAt: (vm, s, r, at, n) => s.charCodeAt(n ? int(vm, r[at], 0) : 0),
  codePointAt: (vm, s, r, at, n) => s.codePointAt(n ? int(vm, r[at], 0) : 0),
  at(vm, s, r, at, n) {
    const i = n ? int(vm, r[at], 0) : 0;
    return s[i < 0 ? s.length + i : i];
  },
  indexOf: (vm, s, r, at, n) => find(vm, s, vm.str(n ? r[at] : undefined), n > 1 ? Math.min(s.length, Math.max(0, int(vm, r[at + 1], 0))) : 0),
  lastIndexOf(vm, s, r, at, n) {
    const what = vm.str(n ? r[at] : undefined);
    return find(vm, s, what, 0, Math.min(s.length, Math.max(0, n > 1 ? int(vm, r[at + 1], Infinity) : Infinity)));
  },
  includes: (vm, s, r, at, n) => find(vm, s, vm.str(n ? r[at] : undefined), n > 1 ? Math.min(s.length, Math.max(0, int(vm, r[at + 1], 0))) : 0) >= 0,
  startsWith(vm, s, r, at, n) {
    const what = vm.str(n ? r[at] : undefined);
    vm.debt += what.length >> 5;
    return s.startsWith(what, n > 1 ? int(vm, r[at + 1], 0) : 0);
  },
  endsWith(vm, s, r, at, n) {
    const what = vm.str(n ? r[at] : undefined);
    vm.debt += what.length >> 5;
    return s.endsWith(what, n > 1 ? int(vm, r[at + 1], s.length) : s.length);
  },
  slice: (vm, s, r, at, n) => cut(vm, s, n ? place(vm, r[at], 0, s.length) : 0, n > 1 ? place(vm, r[at + 1], s.length, s.length) : s.length),
  substring(vm, s, r, at, n) {
    const a = Math.min(s.length, Math.max(0, n ? int(vm, r[at], 0) : 0));
    const b = Math.min(s.length, Math.max(0, n > 1 ? int(vm, r[at + 1], s.length) : s.length));
    return cut(vm, s, Math.min(a, b), Math.max(a, b));
  },
  substr(vm, s, r, at, n) {
    const a = n ? place(vm, r[at], 0, s.length) : 0;
    return cut(vm, s, a, Math.max(a, Math.min(s.length, a + (n > 1 ? int(vm, r[at + 1], s.length) : s.length))));
  },
  toUpperCase: (vm, s) => made(vm, s.toUpperCase()),
  toLowerCase: (vm, s) => made(vm, s.toLowerCase()),
  trim: (vm, s) => trimmed(vm, s, s.trim()),
  trimStart: (vm, s) => trimmed(vm, s, s.trimStart()),
  trimEnd: (vm, s) => trimmed(vm, s, s.trimEnd()),
  padStart: (vm, s, r, at, n) => pad(vm, s, r, at, n, true),
  padEnd: (vm, s, r, at, n) => pad(vm, s, r, at, n, false),
  repeat(vm, s, r, at, n) {
    const times = n ? int(vm, r[at], 0) : 0;
    if (times < 0 || times === Infinity) throw vm.fail("RangeError", "repeat needs a number of times from 0 up");
    if (!s || !times) return "";
    vm.alloc(16 + 2 * s.length * times);
    vm.debt += s.length * times >> 4;
    return vm.flat(s.repeat(times));
  },
  split(vm, s, r, at, n) {
    const out = list();
    const max = n > 1 && r[at + 1] !== undefined ? int(vm, r[at + 1], 0) >>> 0 : Infinity;
    if (!n || r[at] === undefined) {
      if (max) out.push(s);
      return vm.arr(out);
    }
    const by = plainText(vm, r[at], "split");
    if (by === "") {
      const len = Math.min(max, s.length);
      vm.alloc(len * T.SIZE_SLOT);
      vm.debt += len >> 2;
      for (let i = 0; i < len; i++) out.push(s[i]);
      return vm.arr(out, true);
    }
    let from = 0;
    while (out.length < max) {
      const i = find(vm, s, by, from);
      vm.alloc(T.SIZE_SLOT);
      vm.debt++;
      if (i < 0) {
        out.push(cut(vm, s, from, s.length));
        break;
      }
      out.push(cut(vm, s, from, i));
      from = i + by.length;
    }
    return vm.arr(out, true);
  },
  concat(vm, s, r, at, n) {
    for (let i = 0; i < n; i++) s = vm.cat(s, vm.str(r[at + i]));
    return s;
  },
  replace: (vm, s, r, at, n) => replace(vm, s, vm.str(n ? r[at] : undefined), plainText(vm, n > 1 ? r[at + 1] : undefined, "replace"), false),
  replaceAll: (vm, s, r, at, n) => replace(vm, s, vm.str(n ? r[at] : undefined), plainText(vm, n > 1 ? r[at + 1] : undefined, "replaceAll"), true),
  localeCompare(vm, s, r, at, n) {
    const other = vm.str(n ? r[at] : undefined);
    vm.debt += s.length + other.length >> 3;
    return compareTexts(s, other);
  },
  toString: /** @type {Native} */ ((_, s) => s),
  valueOf: /** @type {Native} */ ((_, s) => s),
});

export const NUMBER = methods(A_NUMBER, {
  toFixed: (vm, x, r, at, n) => (vm.debt += 4, made(vm, x.toFixed(n ? int(vm, r[at], 0) : 0))),
  toPrecision: (vm, x, r, at, n) => made(vm, n && r[at] !== undefined ? x.toPrecision(int(vm, r[at], 0)) : String(x)),
  toString: /** @type {Native} */ ((vm, x, r, at, n) => (vm.debt += n ? 40 : 4, made(vm, n && r[at] !== undefined ? x.toString(int(vm, r[at], 10)) : String(x)))),
  toLocaleString: /** @type {Native} */ ((vm, x) => made(vm, String(x))),
  valueOf: /** @type {Native} */ ((_, x) => x),
});
export const TRUTH = methods(A_TRUTH, { toString: /** @type {Native} */ ((_, x) => String(x)), valueOf: /** @type {Native} */ ((_, x) => x) });

// ---- lists

/** The items of a list that is about to be changed. @param {Brain} vm @param {V} o @returns {any[]} */
function change(vm, o) {
  if (o.ro) throw vm.readOnly(o);
  return o.s;
}
/** What looking through `n` items for `v` costs. @param {Brain} vm @param {number} n @param {any} v */
function looking(vm, n, v) {
  vm.debt += typeof v === "string" && v.length > 32 ? n * (1 + (v.length >> 5)) : n >> 3;
}
/** @param {Brain} vm @param {any[]} from @param {any[]} into @param {number} depth */
function flatten(vm, from, into, depth) {
  vm.debt += from.length >> 2;
  if (depth < -T.MAX_DEPTH) throw vm.fail("RangeError", "the list is nested too deeply");
  for (const v of from) {
    if (v instanceof V && v.k === T.ARR && depth !== 0) {
      if (++vm.debt > 100000) throw vm.fail("RangeError", "the list has too many lists in it");
      flatten(vm, v.s, into, depth - 1);
    } else {
      vm.alloc(T.SIZE_SLOT);
      into.push(v);
    }
  }
}
/** @param {string} name @param {number} args how many arguments the brain's function gets @param {number} [on] */
const caller = (name, args, on = T.ARR) => builtin({ t: CALLER, name, args, on });

const LIST_CALLERS = Object.fromEntries(
  ["map", "filter", "forEach", "some", "every", "find", "findIndex", "findLast", "findLastIndex", "flatMap"].map((k) => [k, caller(k, 3)]),
);

/** @param {Brain} vm @param {any[]} s @param {any[]} r @param {number} at @param {number} n */
function splice(vm, s, r, at, n) {
  const from = n ? place(vm, r[at], 0, s.length) : 0;
  const gone = n === 0 ? 0 : n === 1 ? s.length - from : Math.min(s.length - from, Math.max(0, int(vm, r[at + 1], 0)));
  const add = n > 2 ? r.slice(at + 2, at + n) : EMPTY;
  vm.alloc(add.length * T.SIZE_SLOT);
  vm.debt += (s.length - from >> 4) + add.length;
  return s.splice(from, gone, ...add);
}

export const LIST = methods(T.ARR, {
  ...LIST_CALLERS,
  reduce: caller("reduce", 4),
  reduceRight: caller("reduceRight", 4),
  sort: caller("sort", 2),
  toSorted: caller("toSorted", 2),
  push(vm, o, r, at, n) {
    const s = change(vm, o);
    vm.alloc(n * T.SIZE_SLOT);
    vm.debt += n >> 2;
    for (let i = 0; i < n; i++) s.push(r[at + i]);
    return s.length;
  },
  pop: (vm, o) => change(vm, o).pop(),
  shift(vm, o) {
    const s = change(vm, o);
    vm.debt += s.length >> 5;
    return s.shift();
  },
  unshift(vm, o, r, at, n) {
    const s = change(vm, o);
    vm.alloc(n * T.SIZE_SLOT);
    vm.debt += n + (s.length >> 5);
    s.unshift(...r.slice(at, at + n));
    return s.length;
  },
  slice(vm, o, r, at, n) {
    const s = o.s;
    return vm.arr(s.slice(n ? place(vm, r[at], 0, s.length) : 0, n > 1 ? place(vm, r[at + 1], s.length, s.length) : s.length));
  },
  splice: (vm, o, r, at, n) => vm.arr(splice(vm, change(vm, o), r, at, n)),
  toSpliced(vm, o, r, at, n) {
    const out = vm.arr(o.s.slice());
    splice(vm, out.s, r, at, n);
    return out;
  },
  concat(vm, o, r, at, n) {
    let s = o.s.slice();
    vm.alloc(s.length * T.SIZE_SLOT);
    for (let i = 0; i < n; i++) {
      const v = r[at + i];
      if (v instanceof V && v.k === T.ARR) {
        vm.alloc(v.s.length * T.SIZE_SLOT);
        s = s.concat(v.s);
        vm.debt += s.length >> 4;
      } else s.push(v);
    }
    return vm.arr(s);
  },
  join(vm, o, r, at, n) {
    return vm.join(o, n && r[at] !== undefined ? vm.str(r[at]) : ",", 0);
  },
  toString: /** @type {Native} */ ((vm, o) => vm.join(o, ",", 0)),
  reverse(vm, o) {
    vm.debt += o.s.length >> 4;
    change(vm, o).reverse();
    return o;
  },
  toReversed: (vm, o) => vm.arr(o.s.slice().reverse()),
  with(vm, o, r, at, n) {
    const s = o.s.slice();
    let i = n ? int(vm, r[at], 0) : 0;
    if (i < 0) i += s.length;
    if (i < 0 || i >= s.length) throw vm.fail("RangeError", "with needs a place that is in the list");
    s[i] = n > 1 ? r[at + 1] : undefined;
    return vm.arr(s);
  },
  indexOf(vm, o, r, at, n) {
    const v = n ? r[at] : undefined, from = n > 1 ? place(vm, r[at + 1], 0, o.s.length) : 0;
    const i = o.s.indexOf(v, from);
    looking(vm, (i < 0 ? o.s.length : i) - from, v);
    return i;
  },
  lastIndexOf(vm, o, r, at, n) {
    const v = n ? r[at] : undefined;
    looking(vm, o.s.length, v);
    return n > 1 ? o.s.lastIndexOf(v, int(vm, r[at + 1], 0)) : o.s.lastIndexOf(v);
  },
  includes(vm, o, r, at, n) {
    const v = n ? r[at] : undefined;
    looking(vm, o.s.length, v);
    return o.s.includes(v, n > 1 ? int(vm, r[at + 1], 0) : 0);
  },
  fill(vm, o, r, at, n) {
    const s = change(vm, o);
    vm.debt += s.length >> 4;
    s.fill(n ? r[at] : undefined, n > 1 ? int(vm, r[at + 1], 0) : 0, n > 2 ? int(vm, r[at + 2], s.length) : s.length);
    return o;
  },
  flat(vm, o, r, at, n) {
    const out = list();
    flatten(vm, o.s, out, n ? Math.max(0, int(vm, r[at], 1)) : 1);
    return vm.arr(out, true);
  },
  at(vm, o, r, at, n) {
    const i = n ? int(vm, r[at], 0) : 0;
    return i < 0 ? o.s[o.s.length + i] : o.s[i];
  },
  keys: (vm, o) => vm.iterator(T.INDEXES, o, o.s),
  values: (vm, o) => vm.iterator(T.ITEMS, o, o.s),
  entries: (vm, o) => vm.iterator(T.PAIRS, o, o.s),
});

// ---- Map, Set and iterators

/** What a key costs to look up. @param {Brain} vm @param {any} v */
function key(vm, v) {
  if (typeof v === "string" && v.length > 32) vm.debt += v.length >> 4;
  return T.anyKey(v);
}
/** @param {Brain} vm @param {V} o @param {any} k @param {any} v */
function setEntry(vm, o, k, v) {
  const before = o.x.size;
  o.x.set(key(vm, k), v);
  if (o.x.size !== before) vm.alloc(T.SIZE_ENTRY + (typeof k === "string" ? T.sizeOfText(k) : 0));
}
/** @param {Brain} vm @param {V} o @param {any} k */
function addKey(vm, o, k) {
  const before = o.x.size;
  o.x.add(key(vm, k));
  if (o.x.size !== before) vm.alloc(T.SIZE_ENTRY + (typeof k === "string" ? T.sizeOfText(k) : 0));
}
/** @type {Record<string, Native>} */
const COMMON = {
  has: (vm, o, r, at, n) => o.x.has(key(vm, n ? r[at] : undefined)),
  delete: (vm, o, r, at, n) => o.x.delete(key(vm, n ? r[at] : undefined)),
  clear(vm, o) {
    vm.debt += o.x.size >> 3;
    o.x.clear();
  },
};
export const MAPS = methods(T.MAP, {
  ...COMMON,
  forEach: caller("each", 3, T.MAP),
  get: (vm, o, r, at, n) => o.x.get(key(vm, n ? r[at] : undefined)),
  set(vm, o, r, at, n) {
    setEntry(vm, o, n ? r[at] : undefined, n > 1 ? r[at + 1] : undefined);
    return o;
  },
  keys: (vm, o) => vm.iterator(T.HOST_KEY, o, o.x.keys()),
  values: (vm, o) => vm.iterator(T.HOST_VALUE, o, o.x.values()),
  entries: (vm, o) => vm.iterator(T.HOST_PAIR, o, o.x.entries()),
});
export const SETS = methods(T.SET, {
  ...COMMON,
  forEach: caller("each", 3, T.SET),
  add(vm, o, r, at, n) {
    addKey(vm, o, n ? r[at] : undefined);
    return o;
  },
  keys: (vm, o) => vm.iterator(T.HOST_KEY, o, o.x.values()),
  values: (vm, o) => vm.iterator(T.HOST_KEY, o, o.x.values()),
  entries: (vm, o) => vm.iterator(T.HOST_PAIR, o, o.x.entries()),
});
export const ITERATORS = methods(T.ITER, {
  next(vm, o) {
    const v = vm.next(o.x);
    const r = vm.obj(null);
    vm.setOwn(r, "value", v === T.UNSET ? undefined : v);
    vm.setOwn(r, "done", v === T.UNSET);
    return r;
  },
  toArray: (vm, o) => vm.arr(vm.items(o)),
});

// ---- objects and functions

/** @param {Brain} vm @param {any} v @param {string} what @returns {string[]} the names in anything */
function names(vm, v, what) {
  if (v === null || v === undefined) throw vm.fail("TypeError", `Object.${what} needs an object, not ${v}`);
  return vm.namesIn(v);
}
/** @type {Native} */
const hasOwnName = (vm, o, r, at, n) => vm.hasOwn(o, n ? r[at] : undefined);

export const OBJECT = methods(SOMETHING, {
  hasOwnProperty: hasOwnName,
  toString: /** @type {Native} */ ((vm, o) => vm.str(o)),
  toLocaleString: /** @type {Native} */ ((vm, o) => vm.str(o)),
  valueOf: /** @type {Native} */ ((_, o) => o),
});
export const FUNCTION = methods(T.FN, {
  call: builtin({ t: DO_CALL, name: "call" }),
  apply: builtin({ t: DO_APPLY, name: "apply" }),
  bind(vm, f, r, at, n) {
    let to = f, args = n > 1 ? r.slice(at + 1, at + n) : list(), self = n ? r[at] : undefined;
    if (f.x.t === BOUND) {
      to = f.s[0];
      self = f.s[1];
      args = [...f.s.slice(2), ...args];
    }
    if (args.length > 1000) throw vm.fail("RangeError", "bind has too many arguments");
    vm.alloc(T.SIZE_FN + args.length * T.SIZE_SLOT);
    return new V(T.FN, T.NO_SHAPE, [to, self, ...args], { t: BOUND, name: to.x.name });
  },
  toString: /** @type {Native} */ ((_, f) => `function ${f.x.name}() { ... }`),
});

/** @type {Native} */
const makeObject = (vm, _, r, at, n) => n && r[at] instanceof V ? r[at] : vm.obj(null);
const ObjectFn = statics(native("Object", makeObject, makeObject), {
  keys: (vm, _, r, at, n) => {
    const k = names(vm, n ? r[at] : undefined, "keys");
    vm.debt += k.length >> 2;
    return vm.textList(k);
  },
  values: (vm, _, r, at, n) => {
    const o = n ? r[at] : undefined, k = names(vm, o, "values"), out = list();
    vm.debt += k.length >> 1;
    for (const x of k) out.push(vm.get(o, x));
    return vm.arr(out);
  },
  entries: (vm, _, r, at, n) => {
    const o = n ? r[at] : undefined, k = names(vm, o, "entries"), out = list();
    vm.debt += k.length * 2;
    for (const x of k) out.push(vm.pair(x, vm.get(o, x)));
    return vm.arr(out);
  },
  assign: (vm, _, r, at, n) => {
    const to = n ? r[at] : undefined;
    if (!(to instanceof V)) throw vm.fail("TypeError", "Object.assign needs an object to copy into");
    for (let i = 1; i < n; i++) vm.copyInto(to, r[at + i], null);
    return to;
  },
  fromEntries: (vm, _, r, at, n) => {
    const o = vm.obj(null);
    for (const e of vm.items(n ? r[at] : undefined)) {
      vm.debt += 2;
      vm.setOwn(o, vm.name(vm.at(e, 0)), vm.at(e, 1));
    }
    return o;
  },
  freeze: (_, __, r, at, n) => {
    const o = n ? r[at] : undefined;
    if (o instanceof V && !o.ro && o.k !== T.FN) o.ro = 1;
    return o;
  },
  isFrozen: (_, __, r, at, n) => !(n && r[at] instanceof V) || r[at].ro > 0,
  create: (vm, _, r, at, n) => {
    const p = n ? r[at] : undefined;
    if (p !== null && !(p instanceof V && p.k === T.OBJ)) throw vm.fail("TypeError", "Object.create needs an object or null");
    if (p?.ro) throw vm.readOnly(p);
    return vm.obj(p);
  },
  hasOwn: (vm, _, r, at, n) => vm.hasOwn(n ? r[at] : undefined, n > 1 ? r[at + 1] : undefined),
  is: (_, __, r, at, n) => Object.is(n ? r[at] : undefined, n > 1 ? r[at + 1] : undefined),
});

/** @type {Native} */
const makeList = (vm, _, r, at, n) => {
  if (n !== 1 || typeof r[at] !== "number") return vm.arr(r.slice(at, at + n));
  const len = r[at];
  if (len < 0 || len !== Math.floor(len)) throw vm.fail("RangeError", "a list needs a whole number as its length");
  vm.alloc(T.SIZE_ARR + len * T.SIZE_SLOT);
  vm.debt += len >> 4;
  return vm.arr(T.filled(len, undefined), true);
};
const ArrayFn = statics(native("Array", makeList, makeList), {
  isArray: (_, __, r, at, n) => n > 0 && r[at] instanceof V && r[at].k === T.ARR,
  of: (vm, _, r, at, n) => vm.arr(r.slice(at, at + n)),
  from: caller("from", 2, ANY),
});

const StringFn = statics(native("String", (vm, _, r, at, n) => n ? vm.str(r[at]) : ""), {
  fromCharCode: (vm, _, r, at, n) => {
    let s = "";
    vm.debt += n >> 1;
    for (let i = 0; i < n; i++) s += String.fromCharCode(vm.num(r[at + i]));
    return made(vm, s);
  },
  fromCodePoint: (vm, _, r, at, n) => {
    let s = "";
    vm.debt += n >> 1;
    for (let i = 0; i < n; i++) s += String.fromCodePoint(vm.num(r[at + i]));
    return made(vm, s);
  },
});

const parseFloatFn = native("parseFloat", (vm, _, r, at, n) => {
  const s = vm.str(n ? r[at] : undefined);
  vm.debt += s.length >> 3;
  return parseFloat(s);
});
const parseIntFn = native("parseInt", (vm, _, r, at, n) => {
  const s = vm.str(n ? r[at] : undefined);
  vm.debt += s.length >> 3;
  return parseInt(s, n > 1 ? vm.num(r[at + 1]) : undefined);
});
const NumberFn = statics(native("Number", (vm, _, r, at, n) => n ? vm.num(r[at]) : 0), {
  isInteger: (_, __, r, at, n) => n > 0 && Number.isInteger(r[at]),
  isSafeInteger: (_, __, r, at, n) => n > 0 && Number.isSafeInteger(r[at]),
  isFinite: (_, __, r, at, n) => n > 0 && Number.isFinite(r[at]),
  isNaN: (_, __, r, at, n) => n > 0 && Number.isNaN(r[at]),
  parseFloat: parseFloatFn,
  parseInt: parseIntFn,
  EPSILON: Number.EPSILON,
  MAX_SAFE_INTEGER: Number.MAX_SAFE_INTEGER,
  MIN_SAFE_INTEGER: Number.MIN_SAFE_INTEGER,
  MAX_VALUE: Number.MAX_VALUE,
  MIN_VALUE: Number.MIN_VALUE,
  POSITIVE_INFINITY: Infinity,
  NEGATIVE_INFINITY: -Infinity,
  NaN,
});

/** @type {Native} */
const needsNew = (vm) => {
  throw vm.fail("TypeError", "Map and Set need new, as in new Map()");
};
const MapFn = native("Map", needsNew, (vm, _, r, at, n) => {
  vm.alloc(T.SIZE_OBJ);
  const o = new V(T.MAP, T.NO_SHAPE, EMPTY, new Map());
  if (n && r[at] !== undefined && r[at] !== null) {
    for (const e of vm.items(r[at])) {
      vm.debt += 2;
      setEntry(vm, o, vm.at(e, 0), vm.at(e, 1));
    }
  }
  return o;
});
const SetFn = native("Set", needsNew, (vm, _, r, at, n) => {
  vm.alloc(T.SIZE_OBJ);
  const o = new V(T.SET, T.NO_SHAPE, EMPTY, new Set());
  if (n && r[at] !== undefined && r[at] !== null) {
    for (const e of vm.items(r[at])) {
      vm.debt++;
      addKey(vm, o, e);
    }
  }
  return o;
});

// ---- errors

/** The prototype of each kind of error. @type {Record<string, V>} */
export const ERRORS = {};
/** @type {Record<string, V>} */
const errorFns = {};
for (const name of ["Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError"]) {
  /** @type {Native} */
  const make = (vm, _, r, at, n) => vm.makeError(name, n && r[at] !== undefined ? vm.str(r[at]) : "");
  const f = errorFns[name] = native(name, make, make);
  const proto = space({ name, message: "" }, name === "Error" ? null : ERRORS.Error);
  ERRORS[name] = proto;
  f.x.error = name;
  f.d = space({ prototype: proto });
}

// ---- JSON

/** @param {Brain} vm @param {any} v @param {string} indent @returns {string | undefined} */
function toJson(vm, v, indent) {
  /** @param {any} v @param {number} depth @param {string} gap @returns {string | undefined} */
  const write = (v, depth, gap) => {
    vm.debt++;
    if (typeof v === "string") {
      vm.debt += v.length >> 4;
      vm.alloc(2 * v.length);
      return JSON.stringify(v);
    }
    if (typeof v === "number") return v - v === 0 ? String(v) : "null";
    if (v === undefined) return undefined;
    if (!(v instanceof V)) return String(v);
    if (v.k === T.FN) return undefined;
    if (depth > T.MAX_DEPTH) throw vm.fail("TypeError", "this data is nested too deeply, or in a circle, to write as JSON");
    const inner = gap + indent, start = indent ? "\n" + inner : "", end = indent ? "\n" + gap : "";
    let out = "", any = false;
    /** @param {string} s */
    const add = (s) => {
      vm.alloc(2 * (s.length < 40 ? s.length : 40) + 2 * start.length + 2);
      out += (any ? "," : "") + start + s;
      any = true;
    };
    if (v.k === T.ARR) {
      for (const x of v.s) add(write(x, depth + 1, inner) ?? "null");
      return any ? "[" + out + end + "]" : "[]";
    }
    if (v.k !== T.OBJ) return "{}";
    for (const k of T.namesOf(v)) {
      const s = write(T.own(v, k), depth + 1, inner);
      if (s !== undefined) add(JSON.stringify(k) + (indent ? ": " : ":") + s);
    }
    return any ? "{" + out + end + "}" : "{}";
  };
  const s = write(v, 0, "");
  return s === undefined ? s : vm.flat(made(vm, s));
}

/** A value as people would like to read it in a log. @param {Brain} vm @param {any} v */
function show(vm, v) {
  if (!(v instanceof V) || v.k === T.FN || vm.isError(v)) return vm.str(v);
  if (v.k === T.MAP) return "Map " + toJson(vm, vm.arr(vm.items(v)), "");
  if (v.k === T.SET) return "Set " + toJson(vm, vm.arr(vm.items(v)), "");
  return toJson(vm, v, "") ?? "undefined";
}
/** @type {Native} */
const say = (vm, _, r, at, n) => {
  let s = "";
  for (let i = 0; i < n; i++) s = vm.cat(i ? s + " " : s, show(vm, r[at + i]));
  vm.say(s);
};

/** Every name that is built in. @type {Record<string, any>} */
export const GLOBALS = {
  undefined,
  NaN,
  Infinity,
  Math: space(math),
  JSON: space({
    stringify: (vm, _, r, at, n) => {
      if (n > 1 && r[at + 1] instanceof V) throw vm.fail("TypeError", "JSON.stringify with a function or a list as its second argument is not supported");
      let indent = n > 2 ? r[at + 2] : "";
      indent = typeof indent === "number" ? " ".repeat(Math.min(10, Math.max(0, indent))) : typeof indent === "string" ? indent.slice(0, 10) : "";
      return toJson(vm, n ? r[at] : undefined, indent);
    },
    parse: (vm, _, r, at, n) => {
      const s = vm.str(n ? r[at] : undefined);
      vm.debt += s.length >> 2;
      let data;
      try {
        data = JSON.parse(s);
      } catch {
        throw vm.fail("SyntaxError", "this text is not JSON");
      }
      return vm.fromPlain(data, 0);
    },
  }),
  Object: ObjectFn,
  Array: ArrayFn,
  String: StringFn,
  Number: NumberFn,
  Boolean: native("Boolean", (_, __, r, at, n) => n > 0 && !!r[at]),
  Map: MapFn,
  Set: SetFn,
  ...errorFns,
  parseInt: parseIntFn,
  parseFloat: parseFloatFn,
  isNaN: native("isNaN", (vm, _, r, at, n) => Number.isNaN(vm.num(n ? r[at] : undefined))),
  isFinite: native("isFinite", (vm, _, r, at, n) => Number.isFinite(vm.num(n ? r[at] : undefined))),
  structuredClone: native("structuredClone", (vm, _, r, at, n) => vm.clone(n ? r[at] : undefined, new Map(), 0)),
  console: space({ log: say, info: say, warn: say, error: say, debug: say }),
};
