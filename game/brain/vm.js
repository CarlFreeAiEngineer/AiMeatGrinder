// The sealed box a brain runs in: a machine that runs the instructions compile.js writes, one step at a time.
//
//   compile(source) -> Program                       throws BrainError { message, line }
//   new Brain(program, { calls, memory, seed })      calls: { name: { cost, fn(args) -> value } }
//   brain.turn(args, steps) -> { done, used, error }
//   brain.memory() -> plain JSON
//   share(data) -> a read-only value for many brains
//
// How it stays sealed: a brain's values are numbers, texts, booleans and `V`s (values.js). Names are only ever looked up
// in shapes, Maps and the tables of lib.js, never on a host object. Every instruction costs a step, and one that does
// more work costs more; what an instruction costs beyond the allowance is owed, and paid before the next one runs.
import { BrainError } from "./parse.js";
import { compile, Program } from "./compile.js";
import * as L from "./lib.js";
import * as T from "./values.js";
import { Cell, EMPTY, list, NEVER, NO_SHAPE, share, UNSET, V, Walk } from "./values.js";

export { BrainError, compile, Program, share };

const { OBJ, ARR, FN, MAP, SET, ITER } = T;

export const MEMORY_LIMIT = 1 << 20;
/** The most a brain may leave in `memory`, as JSON. */
export const KEEP_LIMIT = 64 * 1024;
const MAX_FRAMES = 2000, MAX_REGISTERS = 60000, MAX_SPREAD = 20000;
const THROW_COST = 50;

/** What is thrown inside the host when the brain has thrown something; that is in `thrown`. */
const THROWN = { what: "a brain threw something" };
/** What is thrown inside the host when the brain has to end; why is in `fatal`. */
const FATAL = { what: "a brain broke a limit" };
const TOO_BIG = { what: "too much data" };

/** A function that is running. */
class Frame {
  constructor() {
    this.pc = 0;
    this.base = 0;
    /** Where the caller wants the result: a register, counted from the very first. */
    this.dst = 0;
    /** @type {any[]} the cells the function holds */
    this.held = EMPTY;
    /** @type {any} */ this.fn = null;
    /** @type {any} */ this.self = undefined;
    /** 0 an ordinary call, 1 `new`, 2 `super(...)`. */
    this.making = 0;
    this.registers = 0;
  }
}

/** A built-in that is busy calling a function of the brain, once for each item. */
class Loop {
  /** @param {string} name @param {V | null} source @param {any[]} items @param {any} f */
  constructor(name, source, items, f) {
    this.k = T.LOOP;
    this.m = 0;
    this.name = name;
    this.source = source;
    this.items = items;
    this.f = f;
    /** @type {any} */ this.self = undefined;
    this.length = items.length;
    this.at = 0;
    this.started = false;
    /** @type {any[]} */ this.out = list();
    /** @type {any} */ this.result = undefined;
    /** @type {any} */ this.now = undefined;
    /** @type {Walk | null} */ this.walk = null;
    // For sort: a merge sort that goes from `items` to `out` and back.
    this.width = 1, this.i = 0, this.mid = 0, this.j = 0, this.end = 0, this.k2 = 0, this.missing = 0;
    /** @type {any[] | null} */ this.keys = null;
  }
}
/** A frame for a Loop. */
const LOOP_REGISTERS = 9;

/** @typedef {{ cost: number, fn: (args: any[]) => any }} Call something the host lets a brain do */

export class Brain {
  /**
   * @param {Program} program
   * @param {{ calls?: Record<string, Call>, memory?: any, seed?: number, limit?: number }} [options] limit: bytes of memory, about 1 MB if not given
   */
  constructor(program, { calls = {}, memory = {}, seed = 1, limit = MEMORY_LIMIT } = {}) {
    this.program = program;
    this.limit = limit;
    this.seed = seed | 0;
    /** @type {BrainError | null} */ this.error = null;
    /** Steps an instruction costs beyond its one. */ this.debt = 0;
    /** Steps still to be paid from the next turns. */ this.owed = 0;
    /** Bytes in use at the last count, and all made since. */ this.used = 0;
    /** When to count again. */ this.trip = limit;
    this.count = 0;
    /** @type {any} */ this.thrown = undefined;
    /** An error made by the machine that has no line yet. @type {V | null} */ this.fresh = null;
    this.throwLine = 0;
    this.fatal = "";
    this.busy = false;
    this.paused = false;
    /** 0 not started, 1 running the top level, 2 between turns, 3 in a turn. */ this.phase = 0;
    this.turns = 0;
    this.room = 0;
    this.tree = new T.Tree(1000);
    /** Registers of all running functions. @type {any[]} */ this.r = list();
    for (let i = 0; i < 256; i++) this.r.push(undefined);
    /** Registers above the top frame that hold arguments. */ this.argTop = 0;
    /** @type {Frame[]} */ this.frames = [new Frame()];
    this.fp = 0;
    /** @type {any[]} */ this.globals = T.filled(program.globals, UNSET);
    const n = program.code.length >> 2;
    // What each instruction that names a property remembers: the shape it saw last, and where the value was.
    /** @type {import("./values.js").Shape[]} */ this.seen = new Array(n).fill(NEVER);
    this.where = new Int32Array(n);
    /** For a method found in the prototype: that object, and its shape then. @type {(V | null)[]} */ this.holder = new Array(n).fill(null);
    /** @type {import("./values.js").Shape[]} */ this.holderShape = new Array(n).fill(NEVER);
    /** @type {any[]} */ this.args = EMPTY;
    /** @type {(V | null)[]} */
    this.host = program.free.map((f) => {
      if (!Object.hasOwn(calls, f.name)) return null;
      return new V(FN, NO_SHAPE, EMPTY, { t: L.HOST, name: f.name, cost: calls[f.name].cost ?? 0, fn: calls[f.name].fn });
    });
    this.logCall = Object.hasOwn(calls, "log") ? calls.log : null;
    /** What went wrong in the machine itself, if anything ever does. @type {any} */ this.bug = null;
    const kept = memory && typeof memory === "object" && !Array.isArray(memory) ? memory : {};
    /** @type {V} */ this.kept = this.obj(null);
    try {
      for (const k of Object.keys(kept)) if (k !== "__proto__") this.setOwn(this.kept, k, this.fromPlain(kept[k], 1));
    } catch (e) {
      if (e !== FATAL) throw e;
      this.kill(this.fatal, 1);
    }
    this.debt = 0;
  }

  // ---- for the host

  /**
   * Runs one turn, or goes on with the one that was paused. The brain's `turn` gets `args` and then its memory.
   * @param {any[]} args plain data, or values from share(); not used if a turn is still going on (`done` was false)
   * @param {number} steps
   * @returns {{ done: boolean, used: number, error: BrainError | null }}
   */
  turn(args, steps) {
    if (this.error) return { done: true, used: 0, error: this.error };
    if (this.busy) throw new Error("This brain is already running.");
    let left = steps - this.owed;
    this.owed = 0;
    this.busy = true;
    try {
      if (this.phase === 0) {
        this.start(new V(FN, NO_SHAPE, EMPTY, this.program.infos[this.program.main]), EMPTY);
        this.phase = 1;
        this.args = args.map((a) => this.fromPlain(a, 0));
      }
      if (this.phase === 1) {
        left = this.run(left);
        if (!this.paused) this.phase = 2;
      }
      if (this.phase === 2 && !this.error) {
        const f = this.globals[this.program.turn];
        if (!(f instanceof V) || f.k !== FN) this.kill("turn is not a function.", 1);
        else {
          if (this.turns) this.args = args.map((a) => this.fromPlain(a, 0));
          this.debt = 0;
          this.start(f, [...this.args, this.kept]);
          this.phase = 3;
        }
      }
      if (this.phase === 3 && !this.error) {
        left = this.run(left);
        if (!this.paused) {
          this.phase = 2;
          this.args = EMPTY;
          if (this.turns++ % 10 === 0) left -= this.checkKept();
        }
      }
    } catch (e) {
      // Anything but FATAL is a mistake in the machine or in the host. It ends this brain and not the game.
      if (e !== FATAL) this.bug = e;
      this.kill(e === FATAL ? this.fatal : "Something went wrong inside the machine.", this.lineAt(this.frames[this.fp].pc - 4));
    } finally {
      this.busy = false;
    }
    left -= this.debt;
    this.debt = 0;
    if (left < 0) this.owed = -left, left = 0;
    return { done: this.error !== null || this.phase === 2, used: Math.max(0, steps - left), error: this.error };
  }

  /** What the brain has in `memory` now. If it is more than 64 KB of JSON, the names that still fit. @returns {Record<string, any>} */
  memory() {
    /** @type {Record<string, any>} */ const out = {};
    let room = KEEP_LIMIT - 2;
    for (const k of T.namesOf(this.kept)) {
      if (k === "__proto__") continue;
      this.room = room - JSON.stringify(k).length - 2;
      try {
        const v = this.plain(T.own(this.kept, k), 1, true);
        if (v === undefined || this.room < 0) continue;
        out[k] = v;
        room = this.room;
      } catch (e) {
        if (e !== TOO_BIG) throw e;
      }
    }
    return out;
  }

  // ---- limits and errors

  /** Counts memory before it is used. @param {number} bytes */
  alloc(bytes) {
    this.used += bytes;
    if (this.used > this.trip) this.recount(bytes);
  }

  /** Finds out how much of what was made is still in use, and ends the brain if that is too much. @param {number} bytes just asked for */
  recount(bytes) {
    const live = bytes < this.limit ? this.reach() + bytes : bytes;
    if (!(live <= this.limit)) {
      this.fatal = `The brain used more than its ${Math.round(this.limit / 1024)} KB of memory.`;
      throw FATAL;
    }
    this.used = live;
    this.trip = Math.max(this.limit, live + this.limit / 4);
  }

  /** Counts everything the brain can still reach, in bytes. */
  reach() {
    const mark = ++this.count, r = this.r;
    const top = this.frames[this.fp];
    const end = Math.max(top.base + top.registers, this.argTop);
    for (let i = end; i < r.length; i++) r[i] = undefined;
    let bytes = 0, seen = 0;
    /** @type {any[]} */ const todo = [];
    /** @type {Set<any>} */ const free = new Set(), shared = new Set();
    for (const a of this.args) if (a instanceof V && a.ro === 2) a.d?.collect(free);
    /** @param {any[]} s @param {number} n */
    const all = (s, n) => {
      seen += n;
      for (let i = 0; i < n; i++) {
        const v = s[i];
        if (typeof v === "string") bytes += T.sizeOfText(v);
        else if (typeof v === "object" && v !== null) todo.push(v);
      }
    };
    all(r, Math.min(end, r.length));
    bytes += end * 8;
    all(this.globals, this.globals.length);
    all([this.kept, this.thrown, ...this.args], this.args.length + 2);
    for (let i = 1; i <= this.fp; i++) all([this.frames[i].fn, this.frames[i].self], 2);
    while (todo.length) {
      const o = todo.pop();
      if (o instanceof V) {
        if (o.ro === 2) {
          if (o.m && !free.has(o.d) && !shared.has(o)) {
            shared.add(o);
            bytes += o.m;
          }
          continue;
        }
        if (o.m === mark) continue;
        o.m = mark;
        if (o.shape.proto) todo.push(o.shape.proto);
        switch (o.k) {
          case OBJ:
            bytes += T.SIZE_OBJ;
            if (!o.shape.dict) bytes += o.s.length * T.SIZE_SLOT;
            else {
              bytes += o.x.size * T.SIZE_ENTRY;
              seen += o.x.size;
              for (const [k, v] of o.x) {
                if (typeof k === "string") bytes += T.sizeOfText(k);
                if (typeof v === "string") bytes += T.sizeOfText(v);
                else if (typeof v === "object" && v !== null) todo.push(v);
              }
            }
            break;
          case ARR: bytes += T.SIZE_ARR + o.s.length * T.SIZE_SLOT; break;
          case FN:
            bytes += T.SIZE_FN + o.s.length * 8;
            if (o.d) todo.push(o.d);
            break;
          case MAP: case SET:
            bytes += T.SIZE_OBJ + o.x.size * T.SIZE_ENTRY;
            seen += o.x.size;
            for (const [k, v] of o.k === MAP ? o.x : o.x.entries()) {
              if (typeof k === "string") bytes += T.sizeOfText(k);
              else if (typeof k === "object" && k !== null) todo.push(k);
              if (o.k === SET) continue;
              if (typeof v === "string") bytes += T.sizeOfText(v);
              else if (typeof v === "object" && v !== null) todo.push(v);
            }
            break;
          case ITER:
            bytes += T.SIZE_OBJ;
            todo.push(o.x);
            break;
        }
        all(o.s, o.s.length);
        continue;
      }
      if (o.m === mark) continue;
      o.m = mark;
      if (o instanceof Cell) {
        bytes += 32;
        const v = o.v;
        if (typeof v === "string") bytes += T.sizeOfText(v);
        else if (typeof v === "object" && v !== null) todo.push(v);
      } else if (o instanceof Walk) {
        bytes += 64;
        if (o.source) todo.push(o.source);
        else if (typeof o.host === "string") bytes += T.sizeOfText(o.host);
      } else if (o instanceof Loop) {
        bytes += 200 + (o.items.length + o.out.length) * T.SIZE_SLOT;
        all(o.items, o.items.length);
        all(o.out, o.out.length);
        if (o.keys) bytes += o.keys.length * T.SIZE_SLOT, all(o.keys, o.keys.length);
        all([o.source, o.f, o.self, o.result, o.now, o.walk], 6);
      }
    }
    this.debt += seen >> 3;
    return bytes;
  }

  /** Makes an error of the brain's own, to be thrown by the host: `throw vm.fail(...)`. @param {string} kind @param {string} message */
  fail(kind, message) {
    this.thrown = this.fresh = this.newError(kind, message);
    return THROWN;
  }
  /** @param {string} kind @param {string} message @returns {V} */
  newError(kind, message) {
    const e = this.obj(L.ERRORS[kind]);
    this.setOwn(e, "message", message);
    return e;
  }
  /** What `new Error(...)` makes. @param {string} kind @param {string} message */
  makeError(kind, message) {
    const e = this.newError(kind, message);
    this.setOwn(e, "line", this.lineAt(this.frames[this.fp].pc - 4));
    return e;
  }
  /** @param {V} o */
  readOnly(o) {
    return this.fail("TypeError", o.ro === 2 ? "this is read-only, because every brain sees the same one; copy it first, as in [...list] or { ...thing }" : "this is frozen and cannot be changed");
  }
  /** @param {any} v */
  isError(v) {
    if (!(v instanceof V) || v.k !== OBJ) return false;
    for (let p = v.shape.proto; p; p = p.shape.proto) if (p === L.ERRORS.Error) return true;
    return false;
  }

  /** The line of the code an instruction came from; for a built-in, of what called it. @param {number} pc */
  lineAt(pc) {
    const lines = this.program.lines;
    let line = lines[pc >> 2] || 0;
    for (let i = this.fp - 1; !line && i > 0; i--) line = lines[(this.frames[i].pc - 4) >> 2] || 0;
    return line || 1;
  }

  /** Ends the brain. Only its memory is kept, for the next one. @param {string} message @param {number} line */
  kill(message, line) {
    this.error = new BrainError(message, line);
    this.r = [], this.globals = [], this.frames = [new Frame()], this.fp = 0;
    this.seen = [], this.holder = [], this.holderShape = [];
    this.args = EMPTY;
    this.thrown = this.fresh = null;
  }

  /**
   * Finds who catches what was thrown and points its frame there. If nobody does, ends the brain.
   * @param {any} v @param {number} pc of the instruction after the one that threw
   */
  unwind(v, pc) {
    const line = this.lineAt(pc - 4);
    if (this.fresh) {
      this.setOwn(this.fresh, "line", line);
      this.fresh = null;
    }
    for (; this.fp > 0; pc = this.frames[this.fp].pc) {
      const f = this.frames[this.fp], at = pc - 4;
      const handlers = f.fn ? f.fn.x.handlers : EMPTY;
      for (let i = 0; i < handlers.length; i++) {
        const h = handlers[i];
        if (at >= h.from && at < h.to) {
          this.debt += i >> 3;
          this.r[f.base + h.reg] = v;
          f.pc = h.target;
          this.throwLine ||= line;
          return;
        }
      }
      this.debt += 1 + (handlers.length >> 3);
      this.fp--;
    }
    let message, at = this.throwLine || line;
    if (this.isError(v)) {
      const own = T.own(v, "line"), text = this.get(v, "message");
      if (typeof own === "number") at = own;
      message = this.str(text) || this.str(this.get(v, "name"));
    } else message = "Thrown: " + this.str(v);
    this.kill(message.slice(0, 500), at);
  }

  /** Ends the brain if its memory is over 64 KB. Returns what the check costs. */
  checkKept() {
    this.room = KEEP_LIMIT;
    let why = "";
    try {
      this.plain(this.kept, 0, true);
      if (this.room < 0) why = "memory holds more than 64 KB (as JSON).";
    } catch (e) {
      if (e !== TOO_BIG) throw e;
      why = this.room < 0 ? "memory holds more than 64 KB (as JSON)." : "memory is nested too deeply, or in a circle, to be kept.";
    }
    if (why) this.kill(why, 1);
    return (KEEP_LIMIT - Math.max(0, this.room)) >> 6;
  }

  // ---- between the brain's data and the host's

  /** @param {any} d plain data @param {number} depth @returns {any} */
  fromPlain(d, depth) {
    if (typeof d === "number" || typeof d === "boolean" || d === null || d === undefined) return d;
    if (typeof d === "string") {
      if (d.length > 16) this.alloc(T.sizeOfText(d));
      return d;
    }
    if (typeof d !== "object") return undefined;
    if (d instanceof V) {
      if (d.ro !== 2) throw new TypeError("Only shared values can be given to a brain.");
      return d;
    }
    if (depth > T.MAX_DEPTH) throw this.fail("RangeError", "this data is nested too deeply");
    this.debt++;
    if (Array.isArray(d)) {
      this.alloc(T.SIZE_ARR + d.length * T.SIZE_SLOT);
      const s = list();
      for (let i = 0; i < d.length; i++) s.push(this.fromPlain(d[i], depth + 1));
      return new V(ARR, NO_SHAPE, s, null);
    }
    const o = this.obj(null);
    for (const k of Object.keys(d)) this.setOwn(o, k, this.fromPlain(d[k], depth + 1));
    return o;
  }

  /** The other way. Uses up `room`. @param {any} v @param {number} depth @param {boolean} json only what JSON can hold @returns {any} */
  plain(v, depth, json) {
    if (typeof v === "number") {
      this.room -= json ? String(v).length + 1 : 4;
      return json && v - v !== 0 ? null : v;
    }
    if (typeof v === "string") {
      this.room -= v.length + 3;
      if (this.room < 0) throw TOO_BIG;
      if (json) this.room -= JSON.stringify(v).length - v.length - 2;
      return v;
    }
    this.room -= 6;
    if (!(v instanceof V)) return v;
    if (v.k === FN) return undefined;
    if (depth > T.MAX_DEPTH || this.room < 0) throw TOO_BIG;
    if (v.k === ARR) {
      const out = [];
      for (const x of v.s) out.push(this.plain(x, depth + 1, json) ?? null);
      return out;
    }
    /** @type {Record<string, any>} */ const out = {};
    if (v.k !== OBJ) return out;
    for (const k of T.namesOf(v)) {
      this.room -= k.length + 4;
      const x = this.plain(T.own(v, k), depth + 1, json);
      if (x !== undefined && k !== "__proto__") out[k] = x;
    }
    return out;
  }

  /** Lets the host do something for the brain. @param {any} call @param {any[]} args of the brain @returns {any} */
  ask(call, args) {
    this.debt += call.cost ?? 0;
    this.room = KEEP_LIMIT;
    let given;
    try {
      given = args.map((a) => this.plain(a, 0, false));
      if (this.room < 0) throw TOO_BIG;
    } catch (e) {
      if (e !== TOO_BIG) throw e;
      throw this.fail("RangeError", "this is too much to give to a call");
    }
    this.debt += (KEEP_LIMIT - this.room) >> 6;
    const f = call.fn;
    let got;
    try {
      got = f(given);
    } catch (e) {
      throw this.fail("Error", `${call.name ?? "log"}: ${e instanceof Error ? e.message : e}`);
    }
    const debt = this.debt;
    got = this.fromPlain(got, 0);
    this.debt = debt;
    return got;
  }
  /** @param {string} text */
  say(text) {
    if (this.logCall) this.ask(this.logCall, [text.length > 2000 ? text.slice(0, 2000) : text]);
  }

  // ---- making things

  /** @param {V | null} proto @returns {V} */
  obj(proto) {
    this.alloc(T.SIZE_OBJ);
    return new V(OBJ, this.tree.root(proto), list(), null);
  }
  /** @param {any[]} s @param {boolean} [counted] true if its items are already counted @returns {V} */
  arr(s, counted = false) {
    this.debt += s.length >> 4;
    this.alloc(T.SIZE_ARR + (counted ? 0 : s.length * T.SIZE_SLOT));
    return new V(ARR, NO_SHAPE, s, null);
  }
  /** @param {string[]} names */
  textList(names) {
    const s = list();
    for (const n of names) s.push(n);
    return this.arr(s);
  }
  /** @param {any} a @param {any} b */
  pair(a, b) {
    const s = list();
    s.push(a, b);
    return this.arr(s);
  }
  /** @param {number} how @param {V} source @param {any} host */
  iterator(how, source, host) {
    this.alloc(T.SIZE_OBJ);
    return new V(ITER, NO_SHAPE, EMPTY, new Walk(how, source, host));
  }
  /** A deep copy. @param {any} v @param {Map<V, V>} done @param {number} depth @returns {any} */
  clone(v, done, depth) {
    if (!(v instanceof V)) return v;
    if (v.k === FN || v.k === ITER) throw this.fail("TypeError", "a function cannot be cloned");
    const old = done.get(v);
    if (old) return old;
    if (depth > T.MAX_DEPTH) throw this.fail("RangeError", "this data is nested too deeply to clone");
    this.debt += 2;
    if (v.k === ARR) {
      const o = this.arr(list());
      done.set(v, o);
      this.alloc(v.s.length * T.SIZE_SLOT);
      this.debt += v.s.length >> 2;
      for (const x of v.s) o.s.push(this.clone(x, done, depth + 1));
      return o;
    }
    if (v.k === OBJ) {
      const o = this.obj(this.isError(v) ? v.shape.proto : null);
      done.set(v, o);
      for (const k of T.namesOf(v)) this.setOwn(o, k, this.clone(T.own(v, k), done, depth + 1));
      return o;
    }
    this.alloc(T.SIZE_OBJ + v.x.size * T.SIZE_ENTRY);
    this.debt += v.x.size;
    const o = new V(v.k, NO_SHAPE, EMPTY, v.k === MAP ? new Map() : new Set());
    done.set(v, o);
    if (v.k === MAP) for (const [k, x] of v.x) o.x.set(T.anyKey(this.clone(T.keyAny(k), done, depth + 1)), this.clone(x, done, depth + 1));
    else for (const k of v.x) o.x.add(T.anyKey(this.clone(T.keyAny(k), done, depth + 1)));
    return o;
  }
  /** The next number by chance, from 0 up to 1. */
  random() {
    let t = this.seed = (this.seed + 0x6D2B79F5) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // ---- turning one kind of value into another

  /** @param {any} v @returns {string} */
  str(v) {
    if (typeof v === "string") return v;
    if (!(v instanceof V)) return String(v);
    switch (v.k) {
      case ARR: return this.join(v, ",", 0);
      case FN: return `function ${v.x.name}() { ... }`;
      case MAP: return "[object Map]";
      case SET: return "[object Set]";
      case OBJ: if (this.isError(v)) {
        const name = this.plainStr(this.get(v, "name")), message = this.plainStr(this.get(v, "message"));
        return message ? this.cat(name + ": ", message) : name;
      }
    }
    return "[object Object]";
  }
  /** @param {any} v */
  plainStr(v) {
    return v instanceof V ? "[object Object]" : String(v);
  }
  /** @param {V} o a list @param {string} by @param {number} depth @returns {string} */
  join(o, by, depth) {
    if (depth > T.MAX_DEPTH) throw this.fail("RangeError", "this list is nested too deeply, or in a circle, to be made into text");
    const s = o.s;
    let out = "";
    for (let i = 0; i < s.length; i++) {
      const v = s[i];
      const t = v === null || v === undefined ? "" : v instanceof V && v.k === ARR ? this.join(v, ",", depth + 1) : this.str(v);
      this.debt += 1 + ((t.length + by.length) >> 4);
      this.alloc(2 * (t.length + by.length));
      out += i ? by + t : t;
    }
    return this.flat(out);
  }
  /** @param {any} v @returns {number} */
  num(v) {
    if (typeof v === "number") return v;
    if (typeof v === "string") {
      this.debt += v.length >> 3;
      return Number(v);
    }
    return v instanceof V ? this.num(this.str(v)) : Number(v);
  }
  /** The name of a property. @param {any} v @returns {string} */
  name(v) {
    const s = this.str(v);
    if (s.length > 32) this.debt += s.length >> 4;
    return s;
  }
  /** Joins two texts, and counts the new one. @param {string} a @param {string} b @returns {string} */
  cat(a, b) {
    const n = a.length + b.length;
    this.debt += n >> 5;
    this.alloc(16 + 2 * n);
    const r = a + b;
    // The host joins texts lazily, as a tree of pieces. Now and then that tree is made into one text, so that it never
    // takes much more memory than the text itself, or much time to walk.
    return n >= 1024 && (Math.max(a.length, b.length) >> 10) !== (n >> 10) ? this.flat(r) : r;
  }
  /** The same text in one piece. @param {string} s */
  flat(s) {
    return s.length < 13 ? s : (" " + s).slice(1);
  }

  // ---- properties

  /** The value of a named property of anything. @param {any} o @param {string} name @returns {any} */
  get(o, name) {
    if (o instanceof V) {
      switch (o.k) {
        case OBJ: {
          /** @type {V | null} */ let p = o;
          do {
            if (p.shape.dict) {
              const k = T.nameKey(name), v = p.x.get(k);
              if (v !== undefined || p.x.has(k)) return v;
            } else {
              const i = p.shape.at.get(name);
              if (i !== undefined) return p.s[i];
            }
            this.debt++;
            p = p.shape.proto;
          } while (p);
          return undefined;
        }
        case ARR:
          if (name === "length") return o.s.length;
          if (T.digitFirst(name)) return o.s[listPlace(name)];
          return L.LIST.get(name);
        case FN: {
          if (name === "prototype" && o.x.t === 0) return this.protoOf(o);
          if (o.d) {
            const v = this.get(o.d, name);
            if (v !== undefined) return v;
          }
          if (name === "name") return o.x.name;
          if (name === "length") return o.x.length ?? 0;
          return L.FUNCTION.get(name);
        }
        case MAP: return name === "size" ? o.x.size : L.MAPS.get(name);
        case SET: return name === "size" ? o.x.size : L.SETS.get(name);
        case ITER: return L.ITERATORS.get(name);
      }
      return undefined;
    }
    if (typeof o === "string") {
      if (name === "length") return o.length;
      return T.digitFirst(name) ? o[listPlace(name)] : L.TEXT.get(name);
    }
    if (typeof o === "number") return L.NUMBER.get(name);
    if (typeof o === "boolean") return L.TRUTH.get(name);
    throw this.fail("TypeError", `Cannot read ${short(name)} of ${o}`);
  }
  /** GETP when what it remembers does not help. @param {any} o @param {string} name @param {number} i the instruction */
  getp(o, name, i) {
    if (o instanceof V && o.k === OBJ && !o.shape.dict) {
      const at = o.shape.at.get(name);
      if (at !== undefined) {
        this.seen[i] = o.shape;
        this.where[i] = at;
        return o.s[at];
      }
    }
    return this.get(o, name);
  }
  /** CALLM: finds a method. @param {any} o @param {string} name @param {number} i the instruction */
  method(o, name, i) {
    if (!(o instanceof V) || o.k !== OBJ) return this.get(o, name);
    if (!o.shape.dict) {
      const at = o.shape.at.get(name);
      if (at !== undefined) {
        this.seen[i] = o.shape;
        this.holder[i] = null;
        this.where[i] = at;
        return o.s[at];
      }
      const p = o.shape.proto;
      if (p && !p.shape.dict) {
        const at = p.shape.at.get(name);
        if (at !== undefined) {
          this.seen[i] = o.shape;
          this.holder[i] = p;
          this.holderShape[i] = p.shape;
          this.where[i] = at;
          return p.s[at];
        }
      }
    }
    return this.get(o, name) ?? L.OBJECT.get(name);
  }
  /** The value of o[key]. @param {any} o @param {any} key @returns {any} */
  index(o, key) {
    if (typeof key === "number") {
      if (typeof o === "string") return o[key];
      if (o instanceof V) {
        if (o.k === ARR) return key >= 0 && key < o.s.length ? o.s[key] : undefined;
        if (o.k === OBJ && key >= 0 && key === (key | 0)) {
          const k = T.wholeKey(key);
          /** @type {V | null} */ let p = o;
          for (; p; p = p.shape.proto) {
            this.debt++;
            if (!p.shape.dict) continue;
            const v = p.x.get(k);
            if (v !== undefined || p.x.has(k)) return v;
          }
          return undefined;
        }
      }
    }
    if (o === null || o === undefined) throw this.fail("TypeError", `Cannot read ${short(this.plainStr(key))} of ${o}`);
    return this.get(o, this.name(key));
  }

  /** Sets an own property of a plain object of the brain. @param {V} o @param {string} name @param {any} v */
  setOwn(o, name, v) {
    if (T.put(o, name, v)) this.alloc(o.shape.dict ? T.SIZE_ENTRY + T.sizeOfText(name) : T.SIZE_SLOT);
  }
  /** Sets a named property of anything. @param {any} o @param {string} name @param {any} v */
  set(o, name, v) {
    if (!(o instanceof V)) throw this.fail("TypeError", `Cannot set ${short(name)} of ${typeof o === "string" ? "a text" : typeof o === "number" ? "a number" : o}`);
    if (o.ro) throw this.readOnly(o);
    if (o.k === OBJ) return this.setOwn(o, name, v);
    if (o.k === ARR) {
      if (name === "length") return this.setLength(o, v);
      if (T.digitFirst(name)) {
        const i = listPlace(name);
        if (i >= 0) return this.setItem(o, i, v);
      }
      throw this.fail("TypeError", `A list cannot have a property named ${short(name)}`);
    }
    if (o.k === FN && o.x.t === 0) return this.setOwn(o.d ??= this.obj(null), name, v);
    throw this.fail("TypeError", `Cannot set ${short(name)} of this`);
  }
  /** SETP when what it remembers does not help. @param {any} o @param {string} name @param {any} v @param {number} i the instruction */
  setp(o, name, v, i) {
    if (o instanceof V && o.k === OBJ && !o.ro && !o.shape.dict) {
      const at = o.shape.at.get(name);
      if (at !== undefined) {
        this.seen[i] = o.shape;
        this.where[i] = at;
        o.s[at] = v;
        return;
      }
    }
    this.set(o, name, v);
  }
  /** Sets o[key]. @param {any} o @param {any} key @param {any} v */
  setIndex(o, key, v) {
    if (typeof key === "number" && o instanceof V && key >= 0) {
      if (o.k === ARR && key === Math.floor(key)) return this.setItem(o, key, v);
      if (o.k === OBJ && key === (key | 0)) {
        if (o.ro) throw this.readOnly(o);
        if (!o.shape.dict) T.toDict(o);
        const before = o.x.size;
        o.x.set(T.wholeKey(key), v);
        if (o.x.size !== before) this.alloc(T.SIZE_ENTRY);
        return;
      }
    }
    if (o === null || o === undefined) throw this.fail("TypeError", `Cannot set ${short(this.plainStr(key))} of ${o}`);
    this.set(o, this.name(key), v);
  }
  /** @param {V} o @param {number} i @param {any} v */
  setItem(o, i, v) {
    if (o.ro) throw this.readOnly(o);
    const s = o.s;
    if (i >= s.length) {
      const more = i + 1 - s.length;
      this.alloc(more * T.SIZE_SLOT);
      this.debt += more >> 3;
      while (s.length < i) s.push(undefined);
      s.push(v);
    } else s[i] = v;
  }
  /** @param {V} o @param {any} v */
  setLength(o, v) {
    const n = this.num(v), s = o.s;
    if (!(n >= 0) || n !== Math.floor(n)) throw this.fail("RangeError", "The length of a list must be a whole number");
    if (n > s.length) {
      this.setItem(o, n - 1, undefined);
    } else s.length = n;
  }
  /** @param {any} o @param {any} key */
  remove(o, key) {
    if (!(o instanceof V)) throw this.fail("TypeError", `Cannot delete a property of ${this.plainStr(o)}`);
    if (o.ro) throw this.readOnly(o);
    const name = this.name(key);
    if (o.k === ARR) throw this.fail("TypeError", "Items of a list cannot be deleted; use splice");
    const p = o.k === FN ? o.d : o;
    if (!p || p.k !== OBJ || !T.hasOwn(p, name)) return true;
    if (!p.shape.dict) T.toDict(p);
    p.x.delete(T.nameKey(name));
    return true;
  }
  /** @param {any} o @param {any} key @returns {boolean} */
  hasOwn(o, key) {
    if (o === null || o === undefined) throw this.fail("TypeError", `${o} has no properties`);
    const name = this.name(key);
    if (typeof o === "string" || o instanceof V && o.k === ARR) {
      const i = listPlace(name);
      return name === "length" || i >= 0 && i < (typeof o === "string" ? o : o.s).length;
    }
    if (!(o instanceof V)) return false;
    if (o.k === FN) return !!o.d && T.hasOwn(o.d, name);
    return o.k === OBJ && T.hasOwn(o, name);
  }
  /** key in o. @param {any} key @param {any} o @returns {boolean} */
  has(key, o) {
    if (!(o instanceof V)) throw this.fail("TypeError", "The right side of in must be an object");
    if (o.k !== OBJ) return this.hasOwn(o, key);
    const name = this.name(key);
    /** @type {V | null} */ let p = o;
    for (; p; p = p.shape.proto, this.debt++) if (T.hasOwn(p, name)) return true;
    return false;
  }
  /** The names of the own properties of anything. @param {any} v @returns {string[]} */
  namesIn(v) {
    if (typeof v === "string" || v instanceof V && v.k === ARR) {
      const n = (typeof v === "string" ? v : v.s).length, s = [];
      this.alloc(n * T.SIZE_SLOT);
      this.debt += n >> 1;
      for (let i = 0; i < n; i++) s.push(String(i));
      return s;
    }
    if (!(v instanceof V)) return [];
    const o = v.k === FN ? v.d : v;
    if (!o || o.k !== OBJ) return [];
    if (o.shape.dict) this.debt += o.x.size;
    return T.namesOf(o);
  }
  /** Copies the properties of something into an object. @param {V} to @param {any} from @param {string[] | null} without */
  copyInto(to, from, without) {
    if (to.ro) throw this.readOnly(to);
    if (from === null || from === undefined) return;
    const names = this.namesIn(from);
    this.debt += names.length >> 1;
    for (const k of names) if (!without || !without.includes(k)) this.set(to, k, this.get(from, k));
  }
  /** The item at a place of a pair. @param {any} e @param {number} i */
  at(e, i) {
    if (!(e instanceof V)) throw this.fail("TypeError", "Expected a list of pairs, as in [[key, value], ...]");
    return this.index(e, i);
  }

  // ---- comparing and adding

  /** @param {any} l @param {any} r @returns {any} */
  add(l, r) {
    if (l instanceof V) l = this.str(l);
    if (r instanceof V) r = this.str(r);
    return typeof l === "string" || typeof r === "string" ? this.cat(this.str(l), this.str(r)) : Number(l) + Number(r);
  }
  /** Less than, or undefined if they cannot be compared. @param {any} l @param {any} r @returns {number} below 0, 0 or above 0, or NaN */
  order(l, r) {
    if (l instanceof V) l = this.str(l);
    if (r instanceof V) r = this.str(r);
    if (typeof l === "string" && typeof r === "string") {
      this.debt += Math.min(l.length, r.length) >> 5;
      return l < r ? -1 : l > r ? 1 : 0;
    }
    l = this.num(l), r = this.num(r);
    return l < r ? -1 : l > r ? 1 : l === r ? 0 : NaN;
  }
  /** == @param {any} l @param {any} r @returns {boolean} */
  loose(l, r) {
    if (l === null || l === undefined) return r === null || r === undefined;
    if (r === null || r === undefined) return false;
    if (typeof l === "string") this.debt += l.length >> 6;
    if (typeof l === typeof r) return l === r;
    if (l instanceof V) l = this.str(l);
    if (r instanceof V) r = this.str(r);
    return typeof l === typeof r ? l === r : this.num(l) === this.num(r);
  }
  /** @param {any} v @param {any} f @returns {boolean} */
  isA(v, f) {
    if (!(f instanceof V) || f.k !== FN) throw this.fail("TypeError", "The right side of instanceof must be a class");
    if (!(v instanceof V)) return false;
    const x = f.x;
    if (x.t === L.NATIVE && !x.error) {
      switch (x.name) {
        case "Object": return true;
        case "Array": return v.k === ARR;
        case "Map": return v.k === MAP;
        case "Set": return v.k === SET;
      }
      return false;
    }
    const proto = x.error ? L.ERRORS[x.error] : x.t === 0 ? this.protoOf(f) : null;
    for (let p = v.shape.proto; p; p = p.shape.proto, this.debt++) if (p === proto) return true;
    return false;
  }

  // ---- walking over things

  /** @param {any} v @returns {Walk} */
  walk(v) {
    this.alloc(64);
    if (typeof v === "string") return new Walk(T.LETTERS, null, v);
    if (v instanceof V) {
      if (v.k === ARR) return new Walk(T.ITEMS, v, v.s);
      if (v.k === MAP) return new Walk(T.HOST_PAIR, v, v.x.entries());
      if (v.k === SET) return new Walk(T.HOST_KEY, v, v.x.values());
      if (v.k === ITER) return v.x;
    }
    throw this.fail("TypeError", `${v instanceof V ? "This object" : this.plainStr(v)} cannot be looped over with of or spread; use Object.keys, Object.values or Object.entries for an object`);
  }
  /** The next thing, or UNSET at the end. @param {Walk} w @returns {any} */
  next(w) {
    switch (w.how) {
      case T.ITEMS: return w.at < w.host.length ? w.host[w.at++] : UNSET;
      case T.INDEXES: return w.at < w.host.length ? w.at++ : UNSET;
      case T.PAIRS: return w.at < w.host.length ? this.pair(w.at, w.host[w.at++]) : UNSET;
      case T.LETTERS: {
        if (w.at >= w.host.length) return UNSET;
        const c = String.fromCodePoint(w.host.codePointAt(w.at));
        w.at += c.length;
        return c;
      }
    }
    const got = w.host.next();
    if (got.done) return UNSET;
    if (w.how === T.HOST_KEY) return T.keyAny(got.value);
    if (w.how === T.HOST_VALUE) return got.value;
    const k = T.keyAny(got.value[0]);
    return this.pair(k, w.source?.k === SET ? k : got.value[1]);
  }
  /** Everything in something that can be looped over, as a new host list. @param {any} v @param {number} [max] @returns {any[]} */
  items(v, max = Infinity) {
    if (v instanceof V && v.k === ARR) {
      this.debt += v.s.length >> 4;
      return v.s.slice();
    }
    const w = this.walk(v), out = list();
    while (out.length < max) {
      const x = this.next(w);
      if (x === UNSET) break;
      this.debt++;
      this.alloc(T.SIZE_SLOT);
      out.push(x);
    }
    return out;
  }

  // ---- calling

  /** @param {V} f a function of the brain @returns {V} */
  protoOf(f) {
    f.d ??= this.obj(null);
    let p = T.own(f.d, "prototype");
    if (!(p instanceof V) || p.k !== OBJ) {
      p = this.obj(null);
      if (!f.x.arrow) this.setOwn(p, "constructor", f);
      this.setOwn(f.d, "prototype", p);
    }
    return p;
  }
  /** @param {number} info @param {number} base @param {any[]} held @returns {V} */
  closure(info, base, held) {
    const x = this.program.infos[info], n = x.holds.length;
    this.alloc(T.SIZE_FN + n * 8);
    const cells = n ? new Array(n) : EMPTY;
    for (let i = 0; i < n; i++) cells[i] = x.holds[i] >= 0 ? this.r[base + x.holds[i]] : held[~x.holds[i]];
    return new V(FN, NO_SHAPE, cells, x);
  }
  /** @param {V} c the class, just made @param {any} parent undefined if there is none */
  finishClass(c, parent) {
    let above = null, statics = null;
    if (parent !== undefined) {
      const x = parent instanceof V && parent.k === FN ? parent.x : null;
      if (!x || !(x.error || x.t === 0 && !x.arrow)) throw this.fail("TypeError", "A class can only extend another class of the brain, or Error");
      above = x.error ? L.ERRORS[x.error] : this.protoOf(/** @type {V} */ (parent));
      statics = /** @type {V} */ (parent).d;
    }
    const proto = this.obj(above);
    c.d = this.obj(statics);
    this.setOwn(c.d, "prototype", proto);
    this.setOwn(proto, "constructor", c);
  }

  /** Makes sure there are registers up to `top`. @param {number} top */
  grow(top) {
    if (top > MAX_REGISTERS) throw this.fail("RangeError", "Too many functions calling each other (endless recursion?)");
    while (this.r.length < top) this.r.push(undefined);
  }

  /**
   * Starts a function of the brain.
   * @param {V} f @param {number} at the register of f; `this` and the arguments follow it
   * @param {number} n how many arguments @param {number} dst @param {number} making see Frame
   */
  push(f, at, n, dst, making) {
    const x = f.x, r = this.r, base = at + 2;
    const top = base + x.registers;
    if (this.fp >= MAX_FRAMES) throw this.fail("RangeError", "Too many functions calling each other (endless recursion?)");
    if (top > r.length) this.grow(top);
    if (x.rest || x.args >= 0) this.gather(x, base, n);
    for (let i = n; i < x.params; i++) if (i < x.params - 1 || !x.rest) r[base + i] = undefined;
    const i = ++this.fp;
    const fr = i < this.frames.length ? this.frames[i] : (this.frames[i] = new Frame());
    fr.pc = x.entry;
    fr.base = base;
    fr.dst = dst;
    fr.held = f.s;
    fr.fn = f;
    fr.self = r[at + 1];
    fr.making = making;
    fr.registers = x.registers;
    this.argTop = 0;
  }
  /** Makes the lists for ...rest and `arguments`. @param {import("./compile.js").FnInfo} x @param {number} base @param {number} n */
  gather(x, base, n) {
    const r = this.r, from = x.params - 1;
    const all = x.args >= 0 ? this.arr(r.slice(base, base + n)) : null;
    if (x.rest) r[base + from] = this.arr(n > from ? r.slice(base + from, base + n) : list());
    if (all) r[base + x.args] = all;
  }
  /** Starts a turn. @param {V} f @param {any[]} args */
  start(f, args) {
    this.grow(args.length + 2);
    this.r[0] = f;
    this.r[1] = undefined;
    for (let i = 0; i < args.length; i++) this.r[i + 2] = args[i];
    this.fp = 0;
    this.throwLine = 0;
    this.argTop = args.length + 2;
    if (f.x.t !== 0 || f.x.isClass) throw this.fatalError("turn must be an ordinary function.");
    this.push(f, 0, args.length, 0, 0);
  }
  /** @param {string} message */
  fatalError(message) {
    this.fatal = message;
    return FATAL;
  }

  /** @param {number} pc of the call @param {string} [what] @returns {any} */
  notFunction(pc, what = "is not a function") {
    const name = this.program.callees.get(pc) ?? "this";
    return this.fail("TypeError", `${name.startsWith(".") ? name.slice(1) : name} ${what}`);
  }

  /**
   * Calls anything: puts the result in `dst`, or starts a frame. The caller has saved its place in its own frame.
   * @param {number} at the register of the function; `this` and the arguments follow it @param {number} n @param {number} dst
   */
  call(at, n, dst) {
    const r = this.r;
    for (let turns = 0; turns < 100; turns++) {
      const f = r[at];
      if (!(f instanceof V) || f.k !== FN) throw this.notFunction(this.frames[this.fp].pc - 4);
      const x = f.x;
      switch (x.t) {
        case 0:
          if (x.isClass) throw this.notFunction(this.frames[this.fp].pc - 4, "is a class; use new");
          return this.push(f, at, n, dst, 0);
        case L.NATIVE:
          this.debt++;
          if (x.on !== L.ANY) this.checkSelf(x, at + 1);
          r[dst] = x.fn(this, r[at + 1], r, at + 2, n);
          return;
        case L.CALLER:
          if (x.on !== L.ANY) this.checkSelf(x, at + 1);
          return this.startLoop(x, at, n, dst);
        case L.HOST:
          r[dst] = this.ask(x, r.slice(at + 2, at + 2 + n));
          return;
        case L.BOUND: {
          const add = f.s.length - 2;
          this.debt += add + n;
          this.grow(at + 2 + n + add);
          this.argTop = Math.max(this.argTop, at + 2 + n + add);
          for (let i = n - 1; i >= 0; i--) r[at + 2 + add + i] = r[at + 2 + i];
          for (let i = 0; i < add; i++) r[at + 2 + i] = f.s[i + 2];
          r[at] = f.s[0];
          r[at + 1] = f.s[1];
          n += add;
          break;
        }
        case L.DO_CALL:
          this.debt += n;
          r[at] = r[at + 1];
          r[at + 1] = n ? r[at + 2] : undefined;
          for (let i = 1; i < n; i++) r[at + 1 + i] = r[at + 2 + i];
          n = Math.max(0, n - 1);
          break;
        case L.DO_APPLY: {
          const args = n > 1 ? r[at + 3] : undefined;
          r[at] = r[at + 1];
          r[at + 1] = n ? r[at + 2] : undefined;
          n = args === undefined || args === null ? 0 : this.spread(at, args);
          break;
        }
      }
    }
    throw this.fail("RangeError", "Too many calls inside each other");
  }
  /** Makes sure a method of a built-in thing is called on such a thing. @param {any} x @param {number} at the register of `this` */
  checkSelf(x, at) {
    const v = this.r[at], on = x.on;
    if (v instanceof V ? v.k === on || on === L.SOMETHING : typeof v === "string" ? on === L.A_TEXT : typeof v === "number" ? on === L.A_NUMBER : typeof v === "boolean" && on === L.A_TRUTH) return;
    if (v !== null && v !== undefined && (on === L.A_TEXT || on === L.SOMETHING)) {
      if (on === L.A_TEXT) this.r[at] = this.str(v);
      return;
    }
    throw this.fail("TypeError", `${x.name} cannot be used on ${v instanceof V ? "this" : typeof v === "string" ? "a text" : String(v)}`);
  }
  /** Puts the items of a list where the arguments go. @param {number} at @param {any} args @returns {number} how many */
  spread(at, args) {
    const s = args instanceof V && args.k === ARR ? args.s : this.items(args);
    if (s.length > MAX_SPREAD) throw this.fail("RangeError", `Too many arguments (more than ${MAX_SPREAD})`);
    this.debt += s.length >> 3;
    this.grow(at + 2 + s.length);
    for (let i = 0; i < s.length; i++) this.r[at + 2 + i] = s[i];
    this.argTop = at + 2 + s.length;
    return s.length;
  }
  /** new. @param {number} at @param {number} n @param {number} dst */
  make(at, n, dst) {
    const r = this.r, f = r[at];
    const x = f instanceof V && f.k === FN ? f.x : null;
    if (x?.t === 0 && !x.arrow) {
      r[at + 1] = this.obj(this.protoOf(f));
      return this.push(f, at, n, dst, 1);
    }
    if (x?.t !== L.NATIVE || !x.make) throw this.notFunction(this.frames[this.fp].pc - 4, "cannot be used with new");
    this.debt += 2;
    r[dst] = x.make(this, undefined, r, at + 2, n);
  }
  /** super(...). @param {number} at @param {number} n @param {number} dst */
  above(at, n, dst) {
    const f = this.r[at], self = this.r[at + 1];
    if (f.x.t === 0) return this.push(f, at, n, dst, 2);
    this.setOwn(self, "message", n && this.r[at + 2] !== undefined ? this.str(this.r[at + 2]) : "");
    // The line that counts is the one with `new`.
    let i = this.fp;
    while (i > 1 && this.frames[i].making) i--;
    this.setOwn(self, "line", this.lineAt(this.frames[i].pc - 4));
  }

  // ---- built-ins that call functions of the brain

  /** @param {any} x @param {number} at @param {number} n @param {number} dst */
  startLoop(x, at, n, dst) {
    const r = this.r, name = x.name;
    let source = r[at + 1], f = n ? r[at + 2] : undefined, self = n > 1 ? r[at + 3] : undefined;
    /** @type {any[]} */ let items;
    if (name === "from") {
      const from = f;
      f = self;
      self = undefined;
      source = null;
      if (from instanceof V && from.k === OBJ) {
        const len = Math.max(0, Math.floor(this.num(this.get(from, "length"))) || 0);
        this.alloc(len * T.SIZE_SLOT);
        this.debt += len >> 4;
        items = T.filled(len, undefined);
        if (T.namesOf(from).length > 1) for (let i = 0; i < len; i++) items[i] = this.index(from, i);
      } else items = this.items(from);
      if (f === undefined) {
        r[dst] = this.arr(items);
        return;
      }
    } else if (name === "each") items = EMPTY;
    else if (name === "sort" || name === "toSorted") {
      if (name === "sort" && source.ro) throw this.readOnly(source);
      items = list();
      this.alloc(source.s.length * 2 * T.SIZE_SLOT);
      this.debt += source.s.length >> 2;
      for (const v of source.s) if (v !== undefined) items.push(v);
    } else items = source.s;
    const sorts = name === "sort" || name === "toSorted";
    if (!(f instanceof V && f.k === FN) && !(sorts && f === undefined)) throw this.fail("TypeError", `${name === "each" ? "forEach" : name} needs a function`);

    const loop = new Loop(name, source, items, f);
    this.alloc(200);
    loop.self = self;
    if (name === "each") loop.walk = new Walk(T.HOST_PAIR, source, source.x.entries());
    else if (name === "reduce" || name === "reduceRight") {
      const right = name === "reduceRight";
      if (right) loop.at = loop.length - 1;
      if (n > 1) loop.result = self;
      else {
        if (!loop.length) throw this.fail("TypeError", `${name} of an empty list needs a first value`);
        loop.result = items[loop.at];
        loop.at += right ? -1 : 1;
      }
      loop.self = undefined;
    } else if (name === "findLast" || name === "findLastIndex") loop.at = loop.length - 1;
    else if (sorts) {
      loop.missing = source.s.length - items.length;
      loop.out = T.filled(items.length, null);
      loop.mid = Math.min(1, items.length);
      loop.j = loop.mid;
      loop.end = Math.min(2, items.length);
      if (f === undefined) {
        loop.keys = list();
        for (const v of items) {
          const s = this.str(v);
          this.debt++;
          this.alloc(T.SIZE_SLOT + (typeof v === "string" ? 0 : T.sizeOfText(s)));
          loop.keys.push(s);
        }
        // With no function, sort numbers of items by their texts.
        loop.items = items.map((_, i) => i);
        loop.source = source;
        loop.now = this.arr(items);
      }
    }

    const base = at + 2;
    if (this.fp >= MAX_FRAMES) throw this.fail("RangeError", "Too many functions calling each other (endless recursion?)");
    this.grow(base + LOOP_REGISTERS);
    for (let i = 0; i < LOOP_REGISTERS; i++) r[base + i] = undefined;
    r[base] = loop;
    const i = ++this.fp;
    const fr = i < this.frames.length ? this.frames[i] : (this.frames[i] = new Frame());
    fr.pc = 8 * (x.args - 1) + 4; // see Writer in compile.js
    fr.base = base;
    fr.dst = dst;
    fr.held = EMPTY;
    fr.fn = null;
    fr.self = undefined;
    fr.making = 0;
    fr.registers = LOOP_REGISTERS;
    this.argTop = 0;
  }

  /**
   * Goes on with a Loop: takes in what the brain's function gave, and sets up the next call.
   * @param {Loop} h @param {number} base @returns {number} 0 finished, 1 make the call, 2 not finished but no call yet
   */
  loopNext(h, base) {
    const r = this.r;
    const got = r[base + 1];
    const first = !h.started;
    h.started = true;
    if (h.name === "sort" || h.name === "toSorted") return this.sortNext(h, base, first ? NaN : this.num(got), first);
    let i = h.at;
    if (h.walk) {
      const e = this.next(h.walk);
      if (e === UNSET) return h.result = undefined, 0;
      r[base + 4] = e.s[1], r[base + 5] = e.s[0], r[base + 6] = h.source;
      r[base + 2] = h.f, r[base + 3] = h.self;
      return 1;
    }
    let step = 1;
    switch (h.name) {
      case "reduce": case "reduceRight": {
        if (!first) h.result = got;
        const right = h.name === "reduceRight";
        while (right && i >= h.items.length) i--;
        if (right ? i < 0 : i >= h.length || i >= h.items.length) return 0;
        r[base + 2] = h.f, r[base + 3] = undefined;
        r[base + 4] = h.result, r[base + 5] = h.items[i], r[base + 6] = i, r[base + 7] = h.source;
        h.at = right ? i - 1 : i + 1;
        return 1;
      }
      case "map": case "from":
        if (!first) {
          this.alloc(T.SIZE_SLOT);
          h.out.push(got);
        }
        break;
      case "filter":
        if (!first && got) {
          this.alloc(T.SIZE_SLOT);
          h.out.push(h.now);
        }
        break;
      case "flatMap":
        if (!first) {
          if (got instanceof V && got.k === ARR) {
            this.alloc(got.s.length * T.SIZE_SLOT);
            this.debt += got.s.length >> 3;
            for (const v of got.s) h.out.push(v);
          } else {
            this.alloc(T.SIZE_SLOT);
            h.out.push(got);
          }
        }
        break;
      case "some": if (!first && got) return h.result = true, 0; break;
      case "every": if (!first && !got) return h.result = false, 0; break;
      case "find": case "findLast": if (!first && got) return h.result = h.now, 0; break;
      case "findIndex": if (!first && got) return h.result = i - 1, 0; break;
      case "findLastIndex": if (!first && got) return h.result = i + 1, 0; break;
    }
    if (h.name === "findLast" || h.name === "findLastIndex") step = -1;
    const finds = h.name.startsWith("find");
    if (step < 0 ? i < 0 : i >= h.length || (!finds && i >= h.items.length)) {
      switch (h.name) {
        case "map": case "from": case "filter": case "flatMap": h.result = this.arr(h.out, true); break;
        case "some": h.result = false; break;
        case "every": h.result = true; break;
        case "findIndex": case "findLastIndex": h.result = -1; break;
        default: h.result = undefined;
      }
      return 0;
    }
    h.now = h.items[i];
    h.at = i + step;
    r[base + 2] = h.f, r[base + 3] = h.self;
    r[base + 4] = h.now, r[base + 5] = i, r[base + 6] = h.name === "from" ? undefined : h.source;
    return 1;
  }

  /** @param {Loop} h @param {number} base @param {number} c what the comparison gave @param {boolean} first */
  sortNext(h, base, c, first) {
    const n = h.items.length, r = this.r;
    let have = !first && !h.keys, room = 300;
    while (h.width < n) {
      const a = h.items, b = h.out;
      while (h.i < h.mid && h.j < h.end) {
        if (!have) {
          if (!h.keys) {
            r[base + 2] = h.f, r[base + 3] = undefined;
            r[base + 4] = a[h.i], r[base + 5] = a[h.j];
            return 1;
          }
          this.debt++;
          if (--room < 0) return 2;
          c = this.order(h.keys[a[h.i]], h.keys[a[h.j]]);
        }
        have = false;
        b[h.k2++] = c > 0 ? a[h.j++] : a[h.i++];
      }
      this.debt += (h.mid - h.i + h.end - h.j) >> 3;
      while (h.i < h.mid) b[h.k2++] = a[h.i++];
      while (h.j < h.end) b[h.k2++] = a[h.j++];
      let from = h.end;
      if (from >= n) {
        h.items = b, h.out = a;
        h.width *= 2;
        from = 0;
      }
      h.i = h.k2 = from;
      h.j = h.mid = Math.min(n, from + h.width);
      h.end = Math.min(n, from + 2 * h.width);
      if (h.keys && --room < 0) return 2;
    }
    let sorted = h.items;
    if (h.keys) {
      sorted = list();
      for (const i of h.items) sorted.push(h.now.s[i]);
    }
    this.debt += n >> 3;
    for (let i = 0; i < h.missing; i++) sorted.push(undefined);
    if (h.name === "toSorted") h.result = this.arr(sorted);
    else {
      const o = /** @type {V} */ (h.source), s = o.s;
      if (o.ro) throw this.readOnly(o);
      for (let i = 0; i < sorted.length; i++) {
        if (i < s.length) s[i] = sorted[i];
        else this.alloc(T.SIZE_SLOT), s.push(sorted[i]);
      }
      h.result = o;
    }
    return 0;
  }

  // ---- running

  /**
   * Runs until the steps are used up (then `paused` is true) or the first frame returns, or the brain dies.
   * @param {number} left steps @returns {number} steps left; below 0 is owed
   */
  run(left) {
    const program = this.program, code = program.code, K = program.constants, R = this.r, F = this.frames, G = this.globals;
    const seen = this.seen, where = this.where, holder = this.holder, holderShape = this.holderShape;
    this.paused = false;
    let fr = F[this.fp], pc = fr.pc, base = fr.base, held = fr.held;
    for (;;) {
      try {
        for (;;) {
          if (left <= 0) {
            fr.pc = pc;
            this.paused = true;
            return left;
          }
          left--;
          const op = code[pc], a = code[pc + 1], b = code[pc + 2], c = code[pc + 3];
          pc += 4;
          switch (op) {
            case 0 /* MOVE */: R[base + a] = c >= 0 ? R[base + c] : K[~c]; continue;
            case 1 /* LOADG */: {
              const v = G[b];
              if (v === UNSET) throw this.early(K[c]);
              R[base + a] = v;
              continue;
            }
            case 2 /* STOREG */: G[b] = a >= 0 ? R[base + a] : K[~a]; continue;
            case 3 /* LOADU */: {
              const v = held[b].v;
              if (v === UNSET) throw this.early(K[c]);
              R[base + a] = v;
              continue;
            }
            case 4 /* STOREU */: held[b].v = a >= 0 ? R[base + a] : K[~a]; continue;
            case 5 /* LOADC */: {
              const v = R[base + b].v;
              if (v === UNSET) throw this.early(K[c]);
              R[base + a] = v;
              continue;
            }
            case 6 /* STOREC */: R[base + b].v = a >= 0 ? R[base + a] : K[~a]; continue;
            case 7 /* NEWCELL */:
              this.alloc(32);
              R[base + a] = new Cell(UNSET);
              break;
            case 8 /* BOX */:
              this.alloc(32);
              R[base + a] = new Cell(R[base + a]);
              break;
            case 9 /* COPYCELL */:
              this.alloc(32);
              R[base + a] = new Cell(R[base + a].v);
              break;
            case 10 /* LOADF */: {
              const v = this.host[b];
              if (v === null && !c) throw this.fail("ReferenceError", `${program.free[b].name} is not defined`);
              R[base + a] = v ?? undefined;
              continue;
            }
            case 11 /* LOADTHIS */: R[base + a] = fr.self; continue;
            case 12 /* LOADSELF */: R[base + a] = fr.fn; continue;
            case 13 /* UNDEF */:
              for (let i = 0; i < b; i++) R[base + a + i] = undefined;
              left -= b >> 3;
              continue;

            case 14 /* ADD */: {
              const l = R[base + b], r = c >= 0 ? R[base + c] : K[~c];
              if (typeof l === "number" && typeof r === "number") {
                R[base + a] = l + r;
                continue;
              }
              R[base + a] = this.add(l, r);
              break;
            }
            case 15 /* SUB */: {
              const l = R[base + b], r = c >= 0 ? R[base + c] : K[~c];
              if (typeof l === "number" && typeof r === "number") {
                R[base + a] = l - r;
                continue;
              }
              R[base + a] = this.num(l) - this.num(r);
              break;
            }
            case 16 /* MUL */: {
              const l = R[base + b], r = c >= 0 ? R[base + c] : K[~c];
              if (typeof l === "number" && typeof r === "number") {
                R[base + a] = l * r;
                continue;
              }
              R[base + a] = this.num(l) * this.num(r);
              break;
            }
            case 17 /* DIV */: {
              const l = R[base + b], r = c >= 0 ? R[base + c] : K[~c];
              if (typeof l === "number" && typeof r === "number") {
                R[base + a] = l / r;
                continue;
              }
              R[base + a] = this.num(l) / this.num(r);
              break;
            }
            case 18 /* MOD */: {
              const l = R[base + b], r = c >= 0 ? R[base + c] : K[~c];
              if (typeof l === "number" && typeof r === "number") {
                R[base + a] = l % r;
                continue;
              }
              R[base + a] = this.num(l) % this.num(r);
              break;
            }
            case 19 /* POW */: R[base + a] = this.num(R[base + b]) ** this.num(c >= 0 ? R[base + c] : K[~c]); break;
            case 20 /* BAND */: {
              const l = R[base + b], r = c >= 0 ? R[base + c] : K[~c];
              if (typeof l === "number" && typeof r === "number") {
                R[base + a] = l & r;
                continue;
              }
              R[base + a] = this.num(l) & this.num(r);
              break;
            }
            case 21 /* BOR */: {
              const l = R[base + b], r = c >= 0 ? R[base + c] : K[~c];
              if (typeof l === "number" && typeof r === "number") {
                R[base + a] = l | r;
                continue;
              }
              R[base + a] = this.num(l) | this.num(r);
              break;
            }
            case 22 /* BXOR */: {
              const l = R[base + b], r = c >= 0 ? R[base + c] : K[~c];
              if (typeof l === "number" && typeof r === "number") {
                R[base + a] = l ^ r;
                continue;
              }
              R[base + a] = this.num(l) ^ this.num(r);
              break;
            }
            case 23 /* SHL */: R[base + a] = this.num(R[base + b]) << this.num(c >= 0 ? R[base + c] : K[~c]); break;
            case 24 /* SHR */: R[base + a] = this.num(R[base + b]) >> this.num(c >= 0 ? R[base + c] : K[~c]); break;
            case 25 /* USHR */: R[base + a] = this.num(R[base + b]) >>> this.num(c >= 0 ? R[base + c] : K[~c]); break;

            case 26 /* EQ */: {
              const l = R[base + b];
              if (typeof l === "string") left -= l.length >> 6;
              R[base + a] = l === (c >= 0 ? R[base + c] : K[~c]);
              continue;
            }
            case 27 /* NE */: {
              const l = R[base + b];
              if (typeof l === "string") left -= l.length >> 6;
              R[base + a] = l !== (c >= 0 ? R[base + c] : K[~c]);
              continue;
            }
            case 28 /* LEQ */: R[base + a] = this.loose(R[base + b], c >= 0 ? R[base + c] : K[~c]); break;
            case 29 /* LNE */: R[base + a] = !this.loose(R[base + b], c >= 0 ? R[base + c] : K[~c]); break;
            case 30 /* LT */: R[base + a] = this.order(R[base + b], c >= 0 ? R[base + c] : K[~c]) < 0; break;
            case 31 /* LE */: R[base + a] = this.order(R[base + b], c >= 0 ? R[base + c] : K[~c]) <= 0; break;
            case 32 /* GT */: R[base + a] = this.order(R[base + b], c >= 0 ? R[base + c] : K[~c]) > 0; break;
            case 33 /* GE */: R[base + a] = this.order(R[base + b], c >= 0 ? R[base + c] : K[~c]) >= 0; break;
            case 34 /* IN */: R[base + a] = this.has(R[base + b], R[base + c]); break;
            case 35 /* INSTOF */: R[base + a] = this.isA(R[base + b], R[base + c]); break;
            case 36 /* NEG */: R[base + a] = -this.num(R[base + b]); break;
            case 37 /* POS */: R[base + a] = this.num(R[base + b]); break;
            case 38 /* BNOT */: R[base + a] = ~this.num(R[base + b]); break;
            case 39 /* NOT */: R[base + a] = !R[base + b]; continue;
            case 40 /* TYPEOF */: {
              const v = R[base + b];
              R[base + a] = v instanceof V ? (v.k === FN ? "function" : "object") : typeof v;
              continue;
            }
            case 41 /* INC */: {
              const v = R[base + b];
              if (typeof v === "number") {
                R[base + a] = v + c;
                continue;
              }
              R[base + a] = this.num(v) + c;
              break;
            }

            case 42 /* GETP */: {
              const o = R[base + b];
              if (typeof o === "object" && o !== null && o.shape === seen[(pc >> 2) - 1]) {
                R[base + a] = o.s[where[(pc >> 2) - 1]];
                continue;
              }
              R[base + a] = this.getp(o, K[c], (pc >> 2) - 1);
              break;
            }
            case 43 /* SETP */: {
              const o = R[base + a], v = c >= 0 ? R[base + c] : K[~c];
              if (typeof o === "object" && o !== null && o.shape === seen[(pc >> 2) - 1] && o.ro === 0) {
                o.s[where[(pc >> 2) - 1]] = v;
                continue;
              }
              this.setp(o, K[b], v, (pc >> 2) - 1);
              break;
            }
            case 44 /* GETLEN */: {
              const o = R[base + b];
              if (typeof o === "object" && o !== null && o.k === ARR) R[base + a] = o.s.length;
              else if (typeof o === "string") R[base + a] = o.length;
              else R[base + a] = this.get(o, "length");
              break;
            }
            case 45 /* GETI */: {
              const o = R[base + b], key = c >= 0 ? R[base + c] : K[~c];
              if (typeof key === "number" && typeof o === "object" && o !== null && o.k === ARR && key >= 0 && key < o.s.length) {
                R[base + a] = o.s[key];
                continue;
              }
              R[base + a] = this.index(o, key);
              break;
            }
            case 46 /* SETI */: {
              const o = R[base + a], key = b >= 0 ? R[base + b] : K[~b], v = c >= 0 ? R[base + c] : K[~c];
              if (typeof key === "number" && typeof o === "object" && o !== null && o.k === ARR && o.ro === 0 && key >= 0 && key < o.s.length && key === Math.floor(key)) {
                o.s[key] = v;
                continue;
              }
              this.setIndex(o, key, v);
              break;
            }
            case 47 /* DELP */: R[base + a] = this.remove(R[base + b], c >= 0 ? R[base + c] : K[~c]); break;

            case 48 /* ARR */: {
              left -= c >> 3;
              this.alloc(T.SIZE_ARR + c * T.SIZE_SLOT);
              R[base + a] = new V(ARR, NO_SHAPE, c ? R.slice(base + b, base + b + c) : list(), null);
              break;
            }
            case 49 /* APPEND */: {
              left -= c >> 3;
              this.alloc(c * T.SIZE_SLOT);
              const s = R[base + a].s;
              for (let i = 0; i < c; i++) s.push(R[base + b + i]);
              break;
            }
            case 50 /* SPREADTO */: {
              const add = this.items(R[base + b]), s = R[base + a].s;
              this.alloc(add.length * T.SIZE_SLOT);
              for (let i = 0; i < add.length; i++) s.push(add[i]);
              left -= add.length >> 3;
              break;
            }
            case 51 /* OBJ */: {
              const names = program.literals[c], n = names.length;
              left -= n >> 3;
              let shape = seen[(pc >> 2) - 1];
              if (shape === NEVER) shape = seen[(pc >> 2) - 1] = this.shapeOf(names);
              if (shape === NO_SHAPE) {
                // These names do not fit in a shape.
                const o = this.obj(null);
                for (let i = 0; i < n; i++) this.setOwn(o, names[i], R[base + b + i]);
                R[base + a] = o;
                break;
              }
              this.alloc(T.SIZE_OBJ + n * T.SIZE_SLOT);
              R[base + a] = new V(OBJ, shape, n ? R.slice(base + b, base + b + n) : list(), null);
              break;
            }
            case 52 /* SPREADOBJ */:
              this.copyInto(R[base + a], R[base + b], null);
              break;
            case 53 /* TPL */: {
              let s = "";
              for (let i = 0; i < c; i++) {
                const t = this.str(R[base + b + i]);
                s = i ? this.cat(s, t) : t;
              }
              R[base + a] = s;
              left -= c >> 1;
              break;
            }
            case 54 /* NEWFN */: R[base + a] = this.closure(b, base, held); break;
            case 55 /* CLASS */: {
              const parent = c >= 0 ? R[base + c] ?? null : undefined;
              const f = this.closure(b, base, held);
              this.finishClass(f, parent);
              R[base + a] = f;
              break;
            }
            case 56 /* GETSUPER */: {
              const home = R[base + b];
              const up = (home.k === FN ? home.d : home).shape.proto;
              R[base + a] = up ? this.get(up, K[c]) : undefined;
              break;
            }

            case 59 /* CALLM */: {
              const n = b >>> 16, f = base + (b & 65535), i = (pc >> 2) - 1;
              const o = R[f + 1];
              let fn;
              if (typeof o === "object" && o !== null && o.shape === seen[i]) {
                const h = holder[i];
                if (h === null) fn = o.s[where[i]];
                else if (h.shape === holderShape[i]) fn = h.s[where[i]];
                else fn = this.method(o, K[c], i);
              } else fn = this.method(o, K[c], i);
              R[f] = fn;
              fr.pc = pc;
              if (typeof fn === "object" && fn !== null && fn.k === FN && fn.x.t === 0 && !fn.x.isClass) this.push(fn, f, n, base + a, 0);
              else this.call(f, n, base + a);
              break;
            }
            case 57 /* CALL */: {
              const f = base + (b & 65535), fn = R[f];
              R[f + 1] = undefined;
              fr.pc = pc;
              if (typeof fn === "object" && fn !== null && fn.k === FN && fn.x.t === 0 && !fn.x.isClass) this.push(fn, f, b >>> 16, base + a, 0);
              else this.call(f, b >>> 16, base + a);
              break;
            }
            case 58 /* CALLT */:
              fr.pc = pc;
              this.call(base + (b & 65535), b >>> 16, base + a);
              break;
            case 60 /* CALLV */:
              fr.pc = pc;
              this.call(base + b, this.spread(base + b, R[base + b + 2]), base + a);
              this.argTop = 0;
              break;
            case 61 /* NEW */:
              fr.pc = pc;
              this.make(base + (b & 65535), b >>> 16, base + a);
              break;
            case 62 /* NEWV */:
              fr.pc = pc;
              this.make(base + b, this.spread(base + b, R[base + b + 2]), base + a);
              this.argTop = 0;
              break;
            case 63 /* SUPER */:
              fr.pc = pc;
              this.above(base + (b & 65535), b >>> 16, base + a);
              break;
            case 64 /* SUPERV */:
              fr.pc = pc;
              this.above(base + b, this.spread(base + b, R[base + b + 2]), base + a);
              this.argTop = 0;
              break;

            case 65 /* RET */: case 66 /* RETU */: {
              let v = op === 66 /* RETU */ ? undefined : a >= 0 ? R[base + a] : K[~a];
              if (fr.making !== 0) v = fr.making === 2 ? undefined : v instanceof V ? v : fr.self;
              const dst = fr.dst;
              if (--this.fp === 0) return left;
              fr = F[this.fp];
              pc = fr.pc, base = fr.base, held = fr.held;
              R[dst] = v;
              continue;
            }
            case 67 /* THROW */:
              this.throwLine = 0;
              this.thrown = R[base + a];
              left -= 10;
              this.unwind(this.thrown, pc);
              if (this.error) return left;
              fr = F[this.fp];
              pc = fr.pc, base = fr.base, held = fr.held;
              break;
            case 68 /* RETHROW */:
              this.thrown = R[base + a];
              this.unwind(this.thrown, pc);
              if (this.error) return left;
              fr = F[this.fp];
              pc = fr.pc, base = fr.base, held = fr.held;
              break;

            case 69 /* WALK */: R[base + a] = this.walk(R[base + b]); break;
            case 70 /* KEYS */: {
              const v = R[base + b];
              const names = v === null || v === undefined ? [] : this.namesIn(v);
              R[base + a] = this.textList(names);
              break;
            }
            case 71 /* LIST */: {
              const v = R[base + b];
              if (v === null || v === undefined) throw this.fail("TypeError", `Cannot take ${v} apart`);
              if (c === -2 || v instanceof V && v.k === ARR) R[base + a] = v;
              else R[base + a] = this.arr(this.items(v, c < 0 ? Infinity : c), true);
              break;
            }
            case 72 /* REST */:
              R[base + a] = this.arr(R[base + b].s.slice(c));
              break;
            case 73 /* OBJREST */: {
              const o = this.obj(null);
              this.copyInto(o, R[base + b], program.literals[c]);
              left -= this.debt, this.debt = 0;
              R[base + a] = o;
              break;
            }
            case 74 /* MATH1 */: {
              const v = R[base + c];
              if (typeof v === "number") {
                R[base + a] = math1(b, v);
                continue;
              }
              R[base + a] = math1(b, this.num(v));
              break;
            }
            case 75 /* MATH2 */: {
              const l = R[base + (b & 65535)], r = c >= 0 ? R[base + c] : K[~c];
              R[base + a] = math2(b >> 16, typeof l === "number" ? l : this.num(l), typeof r === "number" ? r : this.num(r));
              break;
            }
            case 76 /* HOFNEXT */: {
              fr.pc = pc;
              const h = R[base];
              const go = this.loopNext(h, base);
              if (go === 1) pc = c;
              else if (go === 2) pc -= 4;
              else if (go === 0) {
                const dst = fr.dst;
                this.fp--;
                fr = F[this.fp];
                pc = fr.pc, base = fr.base, held = fr.held;
                R[dst] = h.result;
              }
              break;
            }

            case 77 /* NEXT */: {
              const w = R[base + b];
              if (w.how === T.ITEMS) {
                if (w.at < w.host.length) R[base + a] = w.host[w.at++], pc = c;
                continue;
              }
              const v = this.next(w);
              if (v !== UNSET) R[base + a] = v, pc = c;
              break;
            }
            case 78 /* JMP */: pc = c; continue;
            case 79 /* JT */: if (R[base + a]) pc = c; continue;
            case 80 /* JF */: if (!R[base + a]) pc = c; continue;
            case 81 /* JNULL */: {
              const v = R[base + a];
              if (v === null || v === undefined) pc = c;
              continue;
            }
            case 82 /* JNUNDEF */: if (R[base + a] !== undefined) pc = c; continue;
            case 83 /* JEQ */: {
              const l = R[base + a];
              if (typeof l === "string") left -= l.length >> 6;
              if (l === (b >= 0 ? R[base + b] : K[~b])) pc = c;
              continue;
            }
            case 84 /* JNE */: {
              const l = R[base + a];
              if (typeof l === "string") left -= l.length >> 6;
              if (l !== (b >= 0 ? R[base + b] : K[~b])) pc = c;
              continue;
            }
            case 85 /* JLT */: {
              const l = R[base + a], r = b >= 0 ? R[base + b] : K[~b];
              if (typeof l === "number" && typeof r === "number") {
                if (l < r) pc = c;
                continue;
              }
              if (this.order(l, r) < 0) pc = c;
              break;
            }
            case 86 /* JNLT */: {
              const l = R[base + a], r = b >= 0 ? R[base + b] : K[~b];
              if (typeof l === "number" && typeof r === "number") {
                if (!(l < r)) pc = c;
                continue;
              }
              if (!(this.order(l, r) < 0)) pc = c;
              break;
            }
            case 87 /* JLE */: {
              const l = R[base + a], r = b >= 0 ? R[base + b] : K[~b];
              if (typeof l === "number" && typeof r === "number") {
                if (l <= r) pc = c;
                continue;
              }
              if (this.order(l, r) <= 0) pc = c;
              break;
            }
            case 88 /* JNLE */: {
              const l = R[base + a], r = b >= 0 ? R[base + b] : K[~b];
              if (typeof l === "number" && typeof r === "number") {
                if (!(l <= r)) pc = c;
                continue;
              }
              if (!(this.order(l, r) <= 0)) pc = c;
              break;
            }
            case 89 /* JGT */: {
              const l = R[base + a], r = b >= 0 ? R[base + b] : K[~b];
              if (typeof l === "number" && typeof r === "number") {
                if (l > r) pc = c;
                continue;
              }
              if (this.order(l, r) > 0) pc = c;
              break;
            }
            case 90 /* JNGT */: {
              const l = R[base + a], r = b >= 0 ? R[base + b] : K[~b];
              if (typeof l === "number" && typeof r === "number") {
                if (!(l > r)) pc = c;
                continue;
              }
              if (!(this.order(l, r) > 0)) pc = c;
              break;
            }
            case 91 /* JGE */: {
              const l = R[base + a], r = b >= 0 ? R[base + b] : K[~b];
              if (typeof l === "number" && typeof r === "number") {
                if (l >= r) pc = c;
                continue;
              }
              if (this.order(l, r) >= 0) pc = c;
              break;
            }
            case 92 /* JNGE */: {
              const l = R[base + a], r = b >= 0 ? R[base + b] : K[~b];
              if (typeof l === "number" && typeof r === "number") {
                if (!(l >= r)) pc = c;
                continue;
              }
              if (!(this.order(l, r) >= 0)) pc = c;
              break;
            }
          }
          // After anything that may have cost more than one step, or started a function.
          left -= this.debt, this.debt = 0;
          const now = F[this.fp];
          if (now !== fr) {
            fr = now;
            pc = fr.pc, base = fr.base, held = fr.held;
          }
        }
      } catch (e) {
        fr.pc = pc;
        left -= THROW_COST;
        this.argTop = 0;
        if (e === FATAL) throw e;
        if (e !== THROWN) {
          // A host function refused what it was given, as in (1).toFixed(1000).
          if (!(e instanceof RangeError)) throw e;
          this.fail("RangeError", e.message);
        }
        this.throwLine = 0;
        this.unwind(this.thrown, pc);
        left -= this.debt, this.debt = 0;
        if (this.error) return left;
        fr = F[this.fp];
        pc = fr.pc, base = fr.base, held = fr.held;
      }
    }
  }
  /** @param {string} name */
  early(name) {
    return this.fail("ReferenceError", `${name.startsWith("%") ? "The class" : name} is used before it has its value`);
  }
  /** The shape of an object literal, or NO_SHAPE if it must be a Map. @param {string[]} names */
  shapeOf(names) {
    let s = this.tree.root(null);
    for (const n of names) {
      const next = s.with(n);
      if (!next) return NO_SHAPE;
      s = next;
    }
    return s;
  }
}

/** A place in a list from a name such as "12", or -1. @param {string} name */
function listPlace(name) {
  const n = Number(name);
  return n >= 0 && n === Math.floor(n) && String(n) === name ? n : -1;
}
/** @param {string} name */
const short = (name) => name.length > 40 ? name.slice(0, 40) + "..." : name;

/** The functions in L.MATH1, by number. @param {number} f @param {number} x @returns {number} */
function math1(f, x) {
  switch (f) {
    case 0: return Math.floor(x);
    case 1: return Math.abs(x);
    case 2: return Math.sqrt(x);
    case 3: return Math.round(x);
    case 4: return Math.ceil(x);
    case 5: return Math.sin(x);
    case 6: return Math.cos(x);
    case 7: return Math.sign(x);
    case 8: return Math.trunc(x);
    case 9: return Math.tan(x);
    case 10: return Math.atan(x);
    case 11: return Math.exp(x);
    default: return Math.log(x);
  }
}
/** The functions in L.MATH2, by number. @param {number} f @param {number} x @param {number} y @returns {number} */
function math2(f, x, y) {
  switch (f) {
    case 0: return Math.max(x, y);
    case 1: return Math.min(x, y);
    case 2: return Math.atan2(x, y);
    case 3: return Math.hypot(x, y);
    default: return x ** y;
  }
}
