// How a brain's values are kept. Numbers, strings, booleans, null and undefined are the host's own. Everything else is
// a `V`, which has no link to any host object, so a brain cannot reach one: names are only ever looked up in shapes and Maps.

// Kinds of V.
export const OBJ = 0, ARR = 1, FN = 2, MAP = 3, SET = 4, ITER = 5;
// Things that live in registers but that a brain never sees.
export const CELL = 20, WALK = 21, LOOP = 22;

const MAX_SLOTS = 32; // an object with more properties than this is kept as a Map
export const MAX_DEPTH = 100; // how deeply data may be nested when it is copied, shared or written as JSON

/**
 * The names of an object's properties, in order, and where each one's value is. Objects made alike have the same shape,
 * so an instruction that remembers a shape finds the property without looking it up. A shape also fixes the prototype.
 */
export class Shape {
  /** @param {Tree} tree @param {V | null} proto @param {string[]} keys @param {boolean} dict */
  constructor(tree, proto, keys, dict) {
    this.tree = tree;
    this.proto = proto;
    this.keys = keys;
    /** True if the names and values are in a Map in the object itself (`x`). */
    this.dict = dict;
    /** @type {Map<string, number>} */
    this.at = new Map();
    for (let i = 0; i < keys.length; i++) this.at.set(keys[i], i);
    /** @type {Map<string, Shape>} */
    this.next = new Map();
  }

  /** The shape with one more property, or null if the object should become a Map. @param {string} key @returns {Shape | null} */
  with(key) {
    const known = this.next.get(key);
    if (known) return known;
    if (this.keys.length >= MAX_SLOTS || this.tree.count >= this.tree.max || digitFirst(key)) return null;
    this.tree.count++;
    const s = new Shape(this.tree, this.proto, [...this.keys, key], false);
    this.next.set(key, s);
    return s;
  }
}

/** All the shapes of one brain, or of everything that is shared. */
export class Tree {
  /** @param {number} max */
  constructor(max) {
    this.max = max;
    this.count = 0;
    /** @type {Map<V | null, Shape>} */
    this.roots = new Map();
    /** @type {Map<V | null, Shape>} */
    this.dicts = new Map();
  }
  /** The shape of an empty object. @param {V | null} proto @returns {Shape} */
  root(proto) {
    return find(this, this.roots, proto, false);
  }
  /** The shape of an object kept as a Map. @param {V | null} proto @returns {Shape} */
  dict(proto) {
    return find(this, this.dicts, proto, true);
  }
}
/** @param {Tree} tree @param {Map<V | null, Shape>} map @param {V | null} proto @param {boolean} dict */
function find(tree, map, proto, dict) {
  // A brain's own prototypes carry their shapes themselves, so that both can be forgotten together.
  if (proto && !proto.ro) {
    const pair = proto.d ??= { root: null, dict: null };
    const which = dict ? "dict" : "root";
    return pair[which] ??= new Shape(tree, proto, [], dict);
  }
  let s = map.get(proto);
  if (!s) map.set(proto, s = new Shape(tree, proto, [], dict));
  return s;
}

const SHARED = new Tree(4000);
/** The shape of everything that is not a plain object. */
export const NO_SHAPE = new Shape(new Tree(0), null, [], false);
/** What an instruction remembers before it has seen any object. */
export const NEVER = new Shape(new Tree(0), null, [], false);
/** @type {any[]} */
export const EMPTY = [];

export class V {
  /** @param {number} k @param {Shape} shape @param {any[]} s @param {any} x */
  constructor(k, shape, s, x) {
    /** Kind. */
    this.k = k;
    this.shape = shape;
    /** Object: the values of its properties. Array: its items. Function: the variables it holds on to. */
    this.s = s;
    /** Object kept as a Map: that Map. Map, Set: the host's own. Function: what to run. Iterator: a Walk. */
    this.x = x;
    /** Function: an object with its properties. Shared: the token of its share(). Prototype: its shapes. @type {any} */
    this.d = null;
    /** 0 may be changed, 1 frozen by the brain, 2 shared between brains. */
    this.ro = 0;
    /** The last memory count that saw this; for a shared value, its size. */
    this.m = 0;
  }
}

/** A variable that some inner function also uses. */
export class Cell {
  /** @param {any} v */
  constructor(v) {
    this.k = CELL;
    this.v = v;
    this.m = 0;
  }
}

/** Marks a variable that has not been given its value yet. */
export const UNSET = new V(99, NO_SHAPE, EMPTY, null);

/** A host array that V8 keeps in its general form, so that all lists look alike to the machine. @returns {any[]} */
export function list() {
  /** @type {any[]} */
  const a = [undefined];
  a.pop();
  return a;
}
/** @param {number} n @param {any} v @returns {any[]} */
export const filled = (n, v) => {
  const a = new Array(n);
  return a.fill(v === undefined || typeof v === "number" ? null : v).fill(v);
};

// ---- names and keys

/** @param {string} s */
export function digitFirst(s) {
  const c = s.charCodeAt(0);
  return (c >= 48 && c <= 57) || c <= 2;
}

// Whole numbers have a hash that anyone can work out, so a brain could choose keys that all collide and make the host
// crawl. Mixing them with a number it cannot know prevents that. The order things come out in does not depend on it.
const SECRET = (Math.random() * 0x100000000) | 0;

/** The key for the name of a property, in an object kept as a Map. @param {string} s @returns {string | number} */
export function nameKey(s) {
  if (!digitFirst(s)) return s;
  if (s.length <= 10) {
    const n = Number(s);
    if (n === (n | 0) && String(n) === s) return n ^ SECRET;
  }
  return "\u0001" + s;
}
/** The same for a whole number from 0 up. @param {number} n */
export const wholeKey = (n) => n ^ SECRET;
/** @param {string | number} k @returns {string} */
export function keyName(k) {
  if (typeof k === "number") return String(k ^ SECRET);
  return k.charCodeAt(0) === 1 ? k.slice(1) : k;
}
/** The key for any value, in a brain's Map or Set. @param {any} v */
export function anyKey(v) {
  if (typeof v === "number") return v === (v | 0) ? v ^ SECRET : "\u0002" + v;
  if (typeof v === "string" && digitFirst(v)) return "\u0001" + v;
  return v;
}
/** @param {any} k */
export function keyAny(k) {
  if (typeof k === "number") return k ^ SECRET;
  if (typeof k === "string") {
    const c = k.charCodeAt(0);
    if (c === 1) return k.slice(1);
    if (c === 2) return Number(k.slice(1));
  }
  return k;
}

/** The names of an object's own properties, in JavaScript's order. @param {V} o @returns {string[]} */
export function namesOf(o) {
  if (!o.shape.dict) return o.shape.keys;
  const whole = [], rest = [];
  for (const k of o.x.keys()) {
    if (typeof k === "number") whole.push(k ^ SECRET);
    else rest.push(keyName(k));
  }
  whole.sort((a, b) => a - b);
  return [...whole.map(String), ...rest];
}
/** The value of an own property, or undefined. @param {V} o @param {string} name */
export function own(o, name) {
  if (o.shape.dict) return o.x.get(nameKey(name));
  const i = o.shape.at.get(name);
  return i === undefined ? undefined : o.s[i];
}
/** @param {V} o @param {string} name */
export function hasOwn(o, name) {
  return o.shape.dict ? o.x.has(nameKey(name)) : o.shape.at.has(name);
}
/** Turns an object into one kept as a Map. @param {V} o */
export function toDict(o) {
  const map = new Map();
  const keys = o.shape.keys;
  for (let i = 0; i < keys.length; i++) map.set(nameKey(keys[i]), o.s[i]);
  o.shape = o.shape.tree.dict(o.shape.proto);
  o.s = EMPTY;
  o.x = map;
}
/** Sets an own property, with no checks and no counting. @param {V} o @param {string} name @param {any} v @returns {boolean} true if it is new */
export function put(o, name, v) {
  if (!o.shape.dict) {
    const i = o.shape.at.get(name);
    if (i !== undefined) {
      o.s[i] = v;
      return false;
    }
    const next = o.shape.with(name);
    if (next) {
      o.shape = next;
      o.s.push(v);
      return true;
    }
    toDict(o);
  }
  const before = o.x.size;
  o.x.set(nameKey(name), v);
  return o.x.size !== before;
}

// ---- how much memory things are taken to use, in bytes

export const SIZE_OBJ = 80, SIZE_ARR = 64, SIZE_SLOT = 16, SIZE_ENTRY = 56, SIZE_FN = 80;

/** @param {string} s */
export const sizeOfText = (s) => 16 + 2 * s.length;

// ---- sharing

/** Marks everything made by one call of share(), and the shares nested in it. */
class Token {
  constructor() {
    /** @type {Token[]} */
    this.inner = [];
  }
  /** @param {Set<Token>} into */
  collect(into) {
    if (into.has(this)) return;
    into.add(this);
    for (const t of this.inner) t.collect(into);
  }
}

/**
 * Turns plain data into a read-only value that any number of brains can be given without copying. Values that are
 * already shared may be inside it, and are used as they are.
 * @param {any} data
 * @returns {any}
 */
export function share(data) {
  if (data instanceof V) return data;
  return shareIn(data, new Token(), 0);
}
/** @param {any} d @param {Token} token @param {number} depth @returns {any} */
function shareIn(d, token, depth) {
  if (typeof d !== "object" || d === null) {
    return typeof d === "function" || typeof d === "symbol" || typeof d === "bigint" ? undefined : d;
  }
  if (d instanceof V) {
    if (d.ro !== 2) throw new TypeError("Only shared values can be inside a shared value.");
    if (d.d && !token.inner.includes(d.d)) token.inner.push(d.d);
    return d;
  }
  if (depth > MAX_DEPTH) throw new RangeError("This data is nested too deeply to share.");
  /** @type {V} */ let v;
  let size = 0;
  const s = list();
  if (Array.isArray(d)) {
    size = SIZE_ARR + d.length * SIZE_SLOT;
    for (let i = 0; i < d.length; i++) {
      const x = d[i];
      if (typeof x === "number") s.push(x);
      else {
        const y = shareIn(x, token, depth + 1);
        size += sizeInside(y);
        s.push(y);
      }
    }
    v = new V(ARR, NO_SHAPE, s, null);
  } else {
    v = new V(OBJ, SHARED.root(null), s, null);
    const keys = Object.keys(d);
    size = SIZE_OBJ + keys.length * SIZE_SLOT;
    for (const key of keys) {
      const y = shareIn(d[key], token, depth + 1);
      size += sizeInside(y);
      put(v, key, y);
    }
  }
  v.d = token;
  v.ro = 2;
  v.m = size;
  return v;
}
/** @param {any} v */
const sizeInside = (v) => typeof v === "string" ? sizeOfText(v) : v instanceof V ? v.m : 0;

// ---- walking over things

export const ITEMS = 0, INDEXES = 1, PAIRS = 2, LETTERS = 3, HOST_KEY = 4, HOST_VALUE = 5, HOST_PAIR = 6;

/** Walks over a list, a text, a Map or a Set, for loops and iterators. */
export class Walk {
  /** @param {number} how @param {V | null} source @param {any} host its items, its text, or the host's own iterator */
  constructor(how, source, host) {
    this.k = WALK;
    this.how = how;
    this.source = source;
    this.host = host;
    this.at = 0;
    this.m = 0;
  }
}
