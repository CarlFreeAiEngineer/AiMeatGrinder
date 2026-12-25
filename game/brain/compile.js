// Turns the tree of a brain's code into instructions for the machine in vm.js.
import { BrainError, parse } from "./parse.js";
import { OP } from "./ops.js";
import { anyKey } from "./values.js";
import { GLOBALS, MATH1, MATH2, MATH_CONSTANTS } from "./lib.js";

/** @typedef {import("./parse.js").Node} Node */

const MAX_REGISTERS = 4000;
const MISSING = new Set(
  ("Date Symbol Promise Proxy Reflect RegExp Function eval WeakMap WeakSet WeakRef BigInt Intl globalThis window self document " +
    "setTimeout setInterval clearTimeout clearInterval queueMicrotask requestAnimationFrame performance fetch require process Deno " +
    "Uint8Array Int8Array Uint16Array Int16Array Uint32Array Int32Array Float32Array Float64Array ArrayBuffer Atomics WebAssembly").split(" "),
);

/** A variable. */
class Binding {
  /** @param {string} name @param {string} kind @param {Node} fn */
  constructor(name, kind, fn) {
    this.name = name;
    this.kind = kind;
    this.fn = fn;
    this.reg = -1;
    /** True if it lives in a cell, because an inner function uses it too. */
    this.boxed = false;
    /** Its number, if it is at the top level. */
    this.global = -1;
    /** False until the walk has passed its declaration. */
    this.ready = kind === "var" || kind === "param" || kind === "fn";
    /** Its value, if that is known before running. @type {{ v: any } | null} */
    this.known = null;
  }
}

class Scope {
  /** @param {Node} fn @param {Scope | null} up */
  constructor(fn, up) {
    this.fn = fn;
    this.up = up;
    /** @type {Map<string, Binding>} */
    this.names = new Map();
  }
  /** @param {string} name @param {string} kind @param {number} line */
  declare(name, kind, line) {
    const old = this.names.get(name);
    if (old) {
      if (old.kind === "var" && kind === "fn" || old.kind === "fn" && kind === "fn" || old.kind === "self" || old.kind === "param" && kind === "fn") {
        old.kind = kind;
        old.ready = true;
        return old;
      }
      throw new BrainError(`${name} is declared twice.`, line);
    }
    const b = new Binding(name, kind, this.fn);
    this.names.set(name, b);
    return b;
  }
}

/** What one function needs to run. */
export class FnInfo {
  /** @param {string} name */
  constructor(name) {
    /** How it is called: 0 is code of the brain; the built-ins in lib.js have other numbers. */
    this.t = 0;
    this.name = name;
    this.entry = 0;
    this.params = 0;
    /** The number of parameters it says it has (`length`). */
    this.length = 0;
    this.registers = 0;
    this.rest = false;
    /** The register for `arguments`, or -1. */
    this.args = -1;
    this.isClass = false;
    this.arrow = false;
    /** Which variables of the function around it to hold: a register, or ~ the number of one that function holds. @type {number[]} */
    this.holds = [];
    /** Where to go when something is thrown between two places. @type {{ from: number, to: number, target: number, reg: number }[]} */
    this.handlers = [];
  }
}

/** A brain ready to run. Any number of brains can run the same one. */
export class Program {
  constructor() {
    /** @type {Int32Array} */ this.code = new Int32Array(0);
    /** The line of each instruction. @type {Int32Array} */ this.lines = new Int32Array(0);
    /** @type {any[]} */ this.constants = [];
    /** @type {FnInfo[]} */ this.infos = [];
    /** Names of properties in object literals and patterns. @type {string[][]} */ this.literals = [];
    this.globals = 0;
    /** Names that are neither the brain's nor built in: the host's calls. @type {{ name: string, line: number, careful?: boolean }[]} */ this.free = [];
    this.main = 0;
    /** The global that holds the function `turn`. */ this.turn = 0;
    /** What the code calls, for messages. @type {Map<number, string>} */ this.callees = new Map();
  }
}

// ---- first walk: which name means which variable, and what is known beforehand

/** @param {Node} pat @param {(id: Node) => void} f */
function eachName(pat, f) {
  if (pat.t === "Id") f(pat);
  else if (pat.t === "PArr") { for (const e of pat.els) if (e) eachName(e.target, f); }
  else if (pat.t === "PObj") {
    for (const q of pat.props) eachName(q.target, f);
    if (pat.rest) eachName(pat.rest, f);
  }
}

class Resolver {
  constructor() {
    this.globals = 0;
    /** @type {Map<string, { name: string, line: number, index: number, careful?: boolean }>} */
    this.free = new Map();
    /** @type {Scope} */
    this.scope = /** @type {any} */ (null);
  }

  /** @param {Node} main */
  run(main) {
    const s = this.scope = new Scope(main, null);
    for (const v of main.vars) s.declare(v, "var", 1);
    this.hoist(main.body, s);
    for (const b of s.names.values()) b.global = this.globals++;
    main.scope = s;
    this.list(main.body);
    return s;
  }

  /** Declares what a list of statements declares. @param {Node[]} body @param {Scope} s */
  hoist(body, s) {
    for (const x of body) {
      if (x.t === "Var" && x.kind !== "var") {
        for (const d of x.decls) eachName(d.target, (id) => s.declare(id.name, x.kind, id.line));
      } else if (x.t === "FnDecl") s.declare(x.fn.name, "fn", x.line);
      else if (x.t === "ClassDecl") s.declare(x.cls.name, "class", x.line);
    }
  }

  /** @template T @param {Node} node @param {() => T} f @returns {T} */
  inside(node, f) {
    const s = new Scope(this.scope.fn, this.scope);
    node.scope = s;
    this.scope = s;
    const r = f();
    this.scope = /** @type {Scope} */ (s.up);
    return r;
  }

  /** @param {string} name */
  find(name) {
    /** @type {Scope | null} */ let s = this.scope;
    for (; s; s = s.up) {
      const b = s.names.get(name);
      if (b) return this.used(b);
    }
    return null;
  }
  /** @param {Binding} b */
  used(b) {
    if (b.global < 0 && (b.fn !== this.scope.fn || !b.ready)) b.boxed = true;
    return b;
  }
  /** The scope of the nearest function that has its own `this`. */
  thisScope() {
    /** @type {Scope} */ let s = this.scope;
    while (s.up && (s.fn.arrow || s.fn.scope !== s)) s = s.up;
    return s;
  }
  /** `this` or `arguments`. @param {string} name @returns {Binding | null} */
  special(name) {
    const s = this.thisScope();
    if (s.fn.t === "Main") return null;
    const b = s.fn[name] ??= new Binding(name, "param", s.fn);
    return this.used(b);
  }
  /** Something of the class around this method. @param {string} name @param {number} line */
  ofClass(name, line) {
    const fn = this.thisScope().fn;
    if (!fn.kind) throw new BrainError("super can only be used inside a method of a class.", line);
    return /** @type {Binding} */ (this.find(name === "%home" ? (fn.isStatic ? "%class" : "%proto") : name));
  }

  /** @param {(Node | null)[]} nodes */
  list(nodes) {
    let changes = false;
    for (const n of nodes) if (n && this.walk(n)) changes = true;
    return changes;
  }

  /** @param {Node} fn */
  fn(fn) {
    const s = new Scope(fn, this.scope);
    fn.scope = s;
    this.scope = s;
    if (fn.self) fn.selfB = s.declare(fn.name, "self", fn.line), fn.selfB.ready = true;
    for (const q of fn.params) {
      eachName(q.target, (id) => {
        s.declare(id.name, "param", id.line);
      });
    }
    for (const v of fn.vars) {
      const old = s.names.get(v);
      if (!old || old.kind === "self") s.declare(v, "var", fn.line).kind = "var";
    }
    this.hoist(fn.body, s);
    if (fn.selfB && fn.selfB.kind !== "self") fn.selfB = null;
    for (const q of fn.params) {
      if (q.def) this.walk(q.def);
      this.walk(q.target);
    }
    if (fn.kind === "base" || fn.kind === "derived") fn.initB = fn.cls.init ? this.find("%init") : null;
    if (fn.initB) this.special("this");
    if (fn.fields) {
      this.special("this");
      for (const f of fn.fields) this.walk(f.value);
    }
    this.list(fn.body);
    if (fn.value) this.walk(fn.value);
    this.scope = /** @type {Scope} */ (s.up);
  }

  /** Walks one node. Returns true if running it may change a variable. @param {Node} n @returns {boolean} */
  walk(n) {
    const changes = this.visit(n);
    n.changes = changes;
    return changes;
  }
  /** @param {Node} n @returns {boolean} */
  visit(n) {
    switch (n.t) {
      case "Lit":
        n.known = { v: n.v };
        return false;
      case "Id": {
        const b = this.find(n.name) ?? (n.name === "arguments" ? this.special("arguments") : null);
        n.b = b;
        if (b) n.known = b.known;
        else if (Object.hasOwn(GLOBALS, n.name)) n.known = { v: GLOBALS[n.name] };
        else {
          let f = this.free.get(n.name);
          if (!f) this.free.set(n.name, f = { name: n.name, line: n.line, index: this.free.size });
          n.free = f.index;
          if (n.careful) f.careful = true;
          if (MISSING.has(n.name) && !n.careful) throw new BrainError(`${n.name} is not available to a brain.`, n.line);
        }
        return false;
      }
      case "This":
        n.b = this.special("this");
        return false;
      case "Tpl": return this.list(n.parts);
      case "Arr": return this.list(n.els);
      case "Spread": return this.walk(n.x);
      case "Obj": {
        let c = false;
        for (const q of n.props) {
          if (q.computed && this.walk(q.computed)) c = true;
          if (this.walk(q.spread ?? q.value)) c = true;
        }
        return c;
      }
      case "Fn":
        this.fn(n);
        return false;
      case "Class": return this.inside(n, () => {
        const s = this.scope;
        const c = n.parent ? this.walk(n.parent) : false;
        n.nameB = n.name ? s.declare(n.name, "const", n.line) : null;
        n.classB = s.declare("%class", "const", n.line);
        n.protoB = s.declare("%proto", "const", n.line);
        n.parentB = n.parent ? s.declare("%parent", "const", n.line) : null;
        n.initB = n.init ? s.declare("%init", "const", n.line) : null;
        n.ctor.cls = n;
        this.fn(n.ctor);
        for (const m of n.methods) this.fn(m.fn);
        if (n.init) this.fn(n.init);
        if (n.statics) this.fn(n.statics);
        return c;
      });
      case "Super": {
        const fn = this.thisScope().fn;
        if (fn.kind !== "derived") throw new BrainError("super(...) can only be used in the constructor of a class that extends another.", n.line);
        n.parentB = this.ofClass("%parent", n.line);
        n.initB = fn.cls.init ? this.ofClass("%init", n.line) : null;
        n.b = this.special("this");
        return this.list(n.args);
      }
      case "SuperMem":
        n.home = this.ofClass("%home", n.line);
        n.b = this.special("this");
        return false;
      case "Un": {
        if (n.op === "typeof" && n.x.t === "Id") n.x.careful = true;
        const c = this.walk(n.x);
        if (n.x.known && isPlain(n.x.known.v)) {
          const v = n.x.known.v;
          if (n.op === "-" && typeof v === "number") n.known = { v: -v };
          else if (n.op === "!") n.known = { v: !v };
        }
        return c;
      }
      case "Upd":
        this.walk(n.target);
        return true;
      case "Bin": {
        const c = this.walk(n.l), d = this.walk(n.r);
        if (n.l.known && n.r.known) {
          const a = n.l.known.v, b = n.r.known.v;
          if (typeof a === "number" && typeof b === "number") {
            if (n.op === "+") n.known = { v: a + b };
            else if (n.op === "-") n.known = { v: a - b };
            else if (n.op === "*") n.known = { v: a * b };
            else if (n.op === "/") n.known = { v: a / b };
          }
        }
        return c || d;
      }
      case "Log": {
        const c = this.walk(n.l);
        return this.walk(n.r) || c;
      }
      case "Cond": return this.list([n.test, n.yes, n.no]);
      case "Asg":
        this.walk(n.target);
        this.walk(n.value);
        return true;
      case "Seq": return this.list(n.list);
      case "Chain": return this.walk(n.x);
      case "Mem": {
        const c = this.list([n.obj, n.key]);
        if (n.name && n.obj.t === "Id" && !n.obj.b && n.obj.name === "Math" && Object.hasOwn(MATH_CONSTANTS, n.name)) {
          n.known = { v: MATH_CONSTANTS[n.name] };
        }
        return c;
      }
      case "Call": case "New": {
        const c = this.walk(n.callee);
        return this.list(n.args) || c;
      }
      case "PArr":
        for (const e of n.els) if (e) this.walk(e.target), e.def && this.walk(e.def);
        return true;
      case "PObj":
        for (const q of n.props) q.computed && this.walk(q.computed), this.walk(q.target), q.def && this.walk(q.def);
        if (n.rest) this.walk(n.rest);
        return true;

      case "Var":
        for (const d of n.decls) {
          if (d.init) this.walk(d.init);
          eachName(d.target, (id) => {
            this.lexical(id.name).ready = true;
          });
          this.walk(d.target);
          if (n.kind === "const" && d.target.t === "Id" && d.init?.known) d.target.b.known = d.init.known;
        }
        return true;
      case "FnDecl":
        n.b = this.find(n.fn.name);
        this.fn(n.fn);
        return false;
      case "ClassDecl": {
        this.walk(n.cls);
        const b = this.lexical(n.cls.name);
        b.ready = true;
        n.b = b;
        return false;
      }
      case "Expr": case "Throw": return this.walk(n.x);
      case "Ret": return n.x ? this.walk(n.x) : false;
      case "If":
        for (const a of n.arms) this.walk(a.test), this.walk(a.body);
        if (n.last) this.walk(n.last);
        return true;
      case "While": case "Do": this.walk(n.test), this.walk(n.body); return true;
      case "Block": return this.inside(n, () => {
        this.hoist(n.body, this.scope);
        return this.list(n.body);
      });
      case "For": return this.inside(n, () => {
        if (n.init?.t === "Var") this.hoist([n.init], this.scope);
        return this.list([n.init, n.test, n.step, n.body]);
      });
      case "Each":
        this.walk(n.x);
        return this.inside(n, () => {
          if (n.init.t === "Var") {
            this.hoist([n.init], this.scope);
            for (const b of this.scope.names.values()) b.ready = true;
            this.walk(n.init.decls[0].target);
          } else this.walk(n.init);
          return this.walk(n.body);
        });
      case "Switch":
        this.walk(n.x);
        return this.inside(n, () => {
          for (const c of n.cases) this.hoist(c.body, this.scope);
          for (const c of n.cases) if (c.test) this.walk(c.test);
          for (const c of n.cases) this.list(c.body);
          return true;
        });
      case "Try":
        this.walk(n.body);
        if (n.handler) {
          this.inside(n, () => {
            if (n.param) {
              eachName(n.param, (id) => {
                this.scope.declare(id.name, "let", id.line).ready = true;
              });
              this.walk(n.param);
            }
            this.walk(n.handler);
          });
        }
        if (n.last) this.walk(n.last);
        return true;
      case "Label": return this.walk(n.body);
      case "Brk": case "Cont": return false;
    }
    throw new BrainError("This is not supported.", n.line);
  }
  /** A name declared here, without counting as a use. @param {string} name @returns {Binding} */
  lexical(name) {
    /** @type {Scope | null} */ let s = this.scope;
    while (s && !s.names.has(name)) s = s.up;
    return /** @type {Binding} */ (/** @type {Scope} */ (s).names.get(name));
  }
}

/** @param {any} v */
const isPlain = (v) => typeof v === "number" || typeof v === "string" || typeof v === "boolean" || v === null || v === undefined;

// ---- second walk: writing the instructions

/** The number of one way out of a finally block. @typedef {{ way: string, target: Control | null }} Exit */
/** Something break, continue and return have to know about: a loop, a switch, a labelled block, or a try with finally. */
class Control {
  /** @param {string} kind @param {string[]} labels */
  constructor(kind, labels) {
    this.kind = kind;
    this.labels = labels;
    /** @type {number[]} */ this.breaks = [];
    /** @type {number[]} */ this.continues = [];
    // For finally: the registers that say how the block was left and with what value.
    this.how = -1;
    this.value = -1;
    /** @type {Exit[]} */ this.exits = [];
  }
}

/** @type {Record<string, number>} */
const BINOPS = {
  "+": OP.ADD, "-": OP.SUB, "*": OP.MUL, "/": OP.DIV, "%": OP.MOD, "**": OP.POW, "&": OP.BAND, "|": OP.BOR, "^": OP.BXOR,
  "<<": OP.SHL, ">>": OP.SHR, ">>>": OP.USHR, "===": OP.EQ, "!==": OP.NE, "==": OP.LEQ, "!=": OP.LNE, "<": OP.LT, "<=": OP.LE,
  ">": OP.GT, ">=": OP.GE, "in": OP.IN, "instanceof": OP.INSTOF,
};
/** Compare and jump: if so, if not so. @type {Record<string, [number, number]>} */
const JUMPS = {
  "===": [OP.JEQ, OP.JNE], "!==": [OP.JNE, OP.JEQ], "<": [OP.JLT, OP.JNLT], "<=": [OP.JLE, OP.JNLE], ">": [OP.JGT, OP.JNGT],
  ">=": [OP.JGE, OP.JNGE],
};
const UNOPS = /** @type {Record<string, number>} */ ({ "-": OP.NEG, "+": OP.POS, "~": OP.BNOT, "!": OP.NOT, "typeof": OP.TYPEOF });

/** What is shared by all functions of one program while it is written. */
class Writer {
  constructor() {
    this.program = new Program();
    /** @type {number[]} */ this.code = [];
    /** @type {number[]} */ this.lines = [];
    /** @type {Map<any, number>} */ this.known = new Map();
    // The built-ins that call the brain's functions run on these: for 1 to 4 arguments, a call, then HOFNEXT.
    for (let n = 1; n <= 4; n++) {
      const at = this.code.length;
      this.code.push(OP.CALLT, 1, 2 + n * 65536, 0, OP.HOFNEXT, 0, 0, at);
      this.lines.push(0, 0);
    }
  }
  /** @param {any} v @returns {number} */
  constant(v) {
    const key = v === 0 && 1 / v < 0 ? "\u0002-0" : anyKey(v);
    let i = this.known.get(key);
    if (i === undefined) {
      i = this.program.constants.length;
      this.program.constants.push(v);
      this.known.set(key, i);
    }
    return i;
  }
}

class Fn {
  /** @param {Writer} w @param {Node} node @param {Fn | null} up */
  constructor(w, node, up) {
    this.w = w;
    this.node = node;
    this.up = up;
    this.info = new FnInfo(node.name);
    /** @type {number[]} */ this.code = [];
    /** @type {number[]} */ this.lines = [];
    this.line = node.line;
    /** The first register not in use. */ this.top = 0;
    /** @type {Map<Binding, number>} */ this.held = new Map();
    /** @type {Control[]} */ this.controls = [];
    /** @type {string[]} */ this.labels = [];
    /** Where ?. jumps to, when its left side is missing. @type {number[]} */ this.skips = [];
    /** @type {Map<number, string>} */ this.callees = new Map();
  }

  /** @param {number} op @param {number} [a] @param {number} [b] @param {number} [c] @returns {number} */
  emit(op, a = 0, b = 0, c = 0) {
    this.code.push(op, a, b, c);
    this.lines.push(this.line);
    return this.lines.length - 1;
  }
  here() {
    return this.lines.length;
  }
  /** Points jumps at a place (here, if not given). @param {number | number[]} jumps @param {number} [to] */
  land(jumps, to = this.here()) {
    for (const j of typeof jumps === "number" ? [jumps] : jumps) this.code[j * 4 + 3] = to * 4;
  }
  alloc(n = 1) {
    const r = this.top;
    this.top += n;
    if (this.top > this.info.registers) {
      if (this.top > MAX_REGISTERS) throw new BrainError("This function is too big; split it into smaller ones.", this.line);
      this.info.registers = this.top;
    }
    return r;
  }
  /** @param {any} v */
  k(v) {
    return ~this.w.constant(v);
  }

  // ---- variables

  /** The number under which this function holds a variable of a function around it. @param {Binding} b @returns {number} */
  hold(b) {
    let i = this.held.get(b);
    if (i === undefined) {
      const up = /** @type {Fn} */ (this.up);
      this.info.holds.push(b.fn === up.node ? b.reg : ~up.hold(b));
      i = this.info.holds.length - 1;
      this.held.set(b, i);
    }
    return i;
  }
  /** @param {Binding} b @param {number} dst */
  load(b, dst) {
    if (b.global >= 0) this.emit(OP.LOADG, dst, b.global, this.w.constant(b.name));
    else if (b.fn !== this.node) this.emit(OP.LOADU, dst, this.hold(b), this.w.constant(b.name));
    else if (b.boxed) this.emit(OP.LOADC, dst, b.reg, this.w.constant(b.name));
    else if (b.reg !== dst) this.emit(OP.MOVE, dst, 0, b.reg);
  }
  /** @param {Binding} b @param {number} src register or constant @param {boolean} first true for its declaration */
  store(b, src, first) {
    if (!first && (b.kind === "const" || b.kind === "self")) throw new BrainError(`${b.name} is a constant and cannot be changed.`, this.line);
    if (b.global >= 0) this.emit(OP.STOREG, src, b.global);
    else if (b.fn !== this.node) this.emit(OP.STOREU, src, this.hold(b));
    else if (b.boxed) this.emit(OP.STOREC, src, b.reg);
    else if (b.reg !== src) this.emit(OP.MOVE, b.reg, 0, src);
  }
  /** The register of a plain variable of this function, or -1. @param {Node} n */
  plain(n) {
    const b = n.t === "Id" || n.t === "This" ? n.b : null;
    return b && !b.known && b.global < 0 && b.fn === this.node && !b.boxed ? b.reg : -1;
  }
  /** Gives the variables of a scope their registers. @param {Scope} s */
  enter(s) {
    for (const b of s.names.values()) {
      if (b.global >= 0 || b.reg >= 0 && b.fn === this.node && b.kind === "param") continue;
      b.reg = this.alloc();
      if (b.boxed) this.emit(OP.NEWCELL, b.reg);
    }
  }
  /** Makes the functions declared in a list of statements. @param {Node[]} body */
  functions(body) {
    for (const x of body) {
      if (x.t !== "FnDecl") continue;
      const r = this.alloc();
      this.closure(x.fn, r);
      this.store(x.b, r, true);
      this.top = r;
    }
  }

  // ---- expressions

  /** Puts a value in a register: a plain variable's own, or a new one. `later` is what runs before it is used. @param {Node} n @param {Node | null} [later] */
  reg(n, later = null) {
    const r = this.plain(n);
    if (r >= 0 && !later?.changes) return r;
    const t = this.alloc();
    this.ex(n, t);
    return t;
  }
  /** A register or a constant. @param {Node} n @param {Node | null} [later] */
  rk(n, later = null) {
    return n.known ? this.k(n.known.v) : this.reg(n, later);
  }

  /** May this value be built straight in the variable it is assigned to? @param {Node} n @returns {boolean} */
  direct(n) {
    if (n.t === "Cond") return this.direct(n.yes) && this.direct(n.no);
    return n.t !== "Log" && n.t !== "Upd" && n.t !== "Asg" && n.t !== "Seq" && n.t !== "Class";
  }

  /** Runs an expression and puts its value in `dst`. @param {Node} n @param {number} dst */
  ex(n, dst) {
    const top = this.top;
    const line = this.line;
    this.line = n.line;
    if (n.known) this.emit(OP.MOVE, dst, 0, this.k(n.known.v));
    else this.write(n, dst);
    this.top = top;
    this.line = line;
  }
  /** @param {Node} n @param {number} dst */
  write(n, dst) {
    switch (n.t) {
      case "Id":
        if (n.b) this.load(n.b, dst);
        else this.emit(OP.LOADF, dst, n.free, n.careful ? 1 : 0);
        return;
      case "This":
        if (n.b) this.load(n.b, dst);
        else this.emit(OP.MOVE, dst, 0, this.k(undefined));
        return;
      case "Tpl": return this.template(n, dst);
      case "Arr": {
        const simple = n.els.length <= 32 && n.els.every((/** @type {Node} */ e) => e.t !== "Spread");
        if (simple) this.listOf(n.els, dst);
        else {
          const t = this.alloc();
          this.listOf(n.els, t);
          this.emit(OP.MOVE, dst, 0, t);
        }
        return;
      }
      case "Obj": return this.object(n, dst);
      case "Fn": return this.closure(n, dst);
      case "Class": return this.cls(n, dst);
      case "Super": {
        const f = this.alloc(2);
        this.load(n.parentB, f);
        this.load(n.b, f + 1);
        this.call(OP.SUPER, OP.SUPERV, f, f, n);
        if (n.initB) {
          this.load(n.initB, f);
          this.load(n.b, f + 1);
          this.emit(OP.CALLT, f, f);
        }
        return this.load(n.b, dst);
      }
      case "SuperMem": {
        const h = this.alloc();
        this.load(n.home, h);
        this.emit(OP.GETSUPER, dst, h, this.w.constant(n.name));
        return;
      }
      case "Un": {
        if (n.op === "void") {
          this.effect(n.x);
          this.emit(OP.MOVE, dst, 0, this.k(undefined));
        } else if (n.op === "delete") {
          const m = n.x.t === "Chain" ? n.x.x : n.x;
          if (m.t !== "Mem" || n.x.t === "Chain") throw new BrainError("Only a property can be deleted, as in delete thing.name.", n.line);
          const o = this.reg(m.obj, m.key);
          this.emit(OP.DELP, dst, o, m.key ? this.rk(m.key) : this.k(m.name));
        } else this.emit(UNOPS[n.op], dst, this.reg(n.x));
        return;
      }
      case "Upd": return this.update(n, dst);
      case "Bin": {
        const l = this.reg(n.l, n.r);
        const r = n.op === "in" || n.op === "instanceof" ? this.reg(n.r) : this.rk(n.r);
        this.line = n.line;
        this.emit(BINOPS[n.op], dst, l, r);
        return;
      }
      case "Log": {
        this.ex(n.l, dst);
        let j;
        if (n.op === "&&") j = this.emit(OP.JF, dst);
        else if (n.op === "||") j = this.emit(OP.JT, dst);
        else {
          const no = this.emit(OP.JNULL, dst);
          j = this.emit(OP.JMP);
          this.land(no);
        }
        this.ex(n.r, dst);
        this.land(j);
        return;
      }
      case "Cond": {
        /** @type {number[]} */ const no = [];
        this.test(n.test, false, no);
        this.ex(n.yes, dst);
        const end = this.emit(OP.JMP);
        this.land(no);
        this.ex(n.no, dst);
        this.land(end);
        return;
      }
      case "Asg": return this.assign(n, dst);
      case "Seq":
        for (let i = 0; i < n.list.length - 1; i++) this.effect(n.list[i]);
        return this.ex(n.list[n.list.length - 1], dst);
      case "Chain": {
        const outer = this.skips;
        this.skips = [];
        const t = this.alloc();
        this.ex(n.x, t);
        this.emit(OP.MOVE, dst, 0, t);
        const end = this.emit(OP.JMP);
        this.land(this.skips);
        this.emit(OP.MOVE, dst, 0, this.k(undefined));
        this.land(end);
        this.skips = outer;
        return;
      }
      case "Mem": {
        const o = this.reg(n.obj, n.key);
        if (n.opt) this.skips.push(this.emit(OP.JNULL, o));
        this.member(n, dst, o);
        return;
      }
      case "Call": return this.callNode(n, dst);
      case "New": {
        const f = this.alloc(2);
        this.ex(n.callee, f);
        this.call(OP.NEW, OP.NEWV, dst, f, n);
        return;
      }
    }
    throw new BrainError("This is not supported here.", n.line);
  }

  /** @param {Node} n @param {number} dst @param {number} o the register of the object */
  member(n, dst, o) {
    if (n.key) {
      const key = this.rk(n.key);
      this.line = n.line;
      this.emit(OP.GETI, dst, o, key);
    } else if (n.name === "length") this.emit(OP.GETLEN, dst, o, this.w.constant("length"));
    else this.emit(OP.GETP, dst, o, this.w.constant(n.name));
  }

  /** @param {Node} n @param {number} dst */
  template(n, dst) {
    /** @type {Node[]} */ const all = [];
    n.texts.forEach((/** @type {string} */ text, /** @type {number} */ i) => {
      if (text) all.push({ t: "Lit", line: n.line, v: text, known: { v: text } });
      if (i < n.parts.length) all.push(n.parts[i]);
    });
    if (!all.length) return void this.emit(OP.MOVE, dst, 0, this.k(""));
    const first = this.top;
    let i = 0;
    do {
      for (; i < all.length && this.top - first < 60; i++) {
        const r = this.alloc();
        this.ex(all[i], r);
      }
      this.line = n.line;
      this.emit(OP.TPL, i < all.length ? first : dst, first, this.top - first);
      this.top = first + 1;
    } while (i < all.length);
  }

  /** Makes a list in `dst`, a register nothing in it reads. @param {Node[]} els @param {number} dst */
  listOf(els, dst) {
    const first = this.top;
    let made = false;
    const flush = () => {
      const n = this.top - first;
      if (!made) this.emit(OP.ARR, dst, first, n);
      else if (n) this.emit(OP.APPEND, dst, first, n);
      made = true;
      this.top = first;
    };
    for (const e of els) {
      if (e.t === "Spread") {
        flush();
        this.emit(OP.SPREADTO, dst, this.reg(e.x));
        this.top = first;
      } else {
        const r = this.alloc();
        this.ex(e, r);
        if (this.top - first >= 32) flush();
      }
    }
    if (!made || this.top > first) flush();
  }

  /** @param {Node} n @param {number} dst */
  object(n, dst) {
    /** @type {string[]} */ const names = [];
    const props = n.props;
    let i = 0;
    const start = this.top;
    for (; i < props.length && names.length < 30; i++) {
      const q = props[i];
      if (q.spread || q.computed || names.includes(q.key)) break;
      const r = this.alloc();
      this.ex(q.value, r);
      names.push(q.key);
    }
    const whole = i === props.length;
    this.line = n.line;
    const o = whole ? dst : start;
    if (o === start && this.top === start) this.alloc();
    this.emit(OP.OBJ, o, start, this.literal(names));
    if (whole) return;
    this.top = start + 1;
    for (; i < props.length; i++) {
      const q = props[i];
      this.line = q.line;
      if (q.spread) this.emit(OP.SPREADOBJ, o, this.reg(q.spread));
      else if (q.computed) {
        const key = this.rk(q.computed, q.value);
        this.emit(OP.SETI, o, key, this.rk(q.value));
      } else this.emit(OP.SETP, o, this.w.constant(q.key), this.rk(q.value));
      this.top = start + 1;
    }
    this.emit(OP.MOVE, dst, 0, o);
  }
  /** @param {string[]} names */
  literal(names) {
    this.w.program.literals.push(names);
    return this.w.program.literals.length - 1;
  }

  /** The arguments (from f + 2) and the call. @param {number} op @param {number} opList @param {number} dst @param {number} f @param {Node} n @param {number} [name] */
  call(op, opList, dst, f, n, name = 0) {
    if (n.args.some((/** @type {Node} */ a) => a.t === "Spread")) {
      this.listOf(n.args, this.alloc());
      this.line = n.line;
      this.emit(opList, dst, f);
    } else {
      for (const a of n.args) {
        const r = this.alloc();
        this.ex(a, r);
      }
      this.line = n.line;
      this.emit(op, dst, f + n.args.length * 65536, name);
    }
    if (n.callee) this.callees.set(this.here() - 1, describe(n.callee));
  }

  /** @param {Node} n @param {number} dst */
  callNode(n, dst) {
    const callee = n.callee;
    const spread = n.args.some((/** @type {Node} */ a) => a.t === "Spread");
    if (callee.t === "Mem" && callee.obj.t === "Id" && callee.obj.name === "Math" && !callee.obj.b && callee.name && !spread && !n.opt) {
      const one = MATH1.indexOf(callee.name), two = MATH2.indexOf(callee.name);
      if (one >= 0 && n.args.length === 1) {
        const x = this.reg(n.args[0]);
        this.line = n.line;
        return void this.emit(OP.MATH1, dst, one, x);
      }
      if (two >= 0 && n.args.length === 2) {
        const x = this.reg(n.args[0], n.args[1]);
        const y = this.rk(n.args[1]);
        this.line = n.line;
        return void this.emit(OP.MATH2, dst, two * 65536 + x, y);
      }
    }
    const f = this.alloc(2);
    if (callee.t === "Mem") {
      this.ex(callee.obj, f + 1);
      if (callee.opt) this.skips.push(this.emit(OP.JNULL, f + 1));
      if (callee.name && !n.opt && !spread) return this.call(OP.CALLM, 0, dst, f, n, this.w.constant(callee.name));
      const top = this.top;
      this.line = callee.line;
      if (callee.name) this.emit(OP.GETP, f, f + 1, this.w.constant(callee.name));
      else this.member(callee, f, f + 1);
      this.top = top;
    } else if (callee.t === "SuperMem") {
      this.ex(callee, f);
      this.load(callee.b, f + 1);
    } else {
      this.ex(callee, f);
      if (spread) this.emit(OP.MOVE, f + 1, 0, this.k(undefined));
    }
    if (n.opt) this.skips.push(this.emit(OP.JNULL, f));
    this.call(callee.t === "Mem" || callee.t === "SuperMem" ? OP.CALLT : OP.CALL, OP.CALLV, dst, f, n);
  }

  /** @param {Node} fn @param {number} dst */
  closure(fn, dst) {
    this.emit(OP.NEWFN, dst, new Fn(this.w, fn, this).function());
  }

  /** @param {Node} n @param {number} dst */
  cls(n, dst) {
    let parent = -1;
    this.enter(n.scope);
    if (n.parent) {
      parent = this.alloc();
      this.ex(n.parent, parent);
      this.store(n.parentB, parent, true);
    }
    const c = this.alloc(), proto = this.alloc(), t = this.alloc();
    this.emit(OP.CLASS, c, new Fn(this.w, n.ctor, this).function(), parent);
    this.emit(OP.GETP, proto, c, this.w.constant("prototype"));
    this.store(n.classB, c, true);
    this.store(n.protoB, proto, true);
    if (n.nameB) this.store(n.nameB, c, true);
    if (n.init) {
      this.closure(n.init, t);
      this.store(n.initB, t, true);
    }
    for (const m of n.methods) {
      this.line = m.fn.line;
      this.closure(m.fn, t);
      this.emit(OP.SETP, m.isStatic ? c : proto, this.w.constant(m.key), t);
    }
    if (n.statics) {
      const f = this.alloc(2);
      this.closure(n.statics, f);
      this.emit(OP.MOVE, f + 1, 0, c);
      this.emit(OP.CALLT, f, f);
    }
    this.emit(OP.MOVE, dst, 0, c);
  }

  /** Runs an expression for what it does. @param {Node} n */
  effect(n) {
    const top = this.top, line = this.line;
    this.line = n.line;
    if (n.t === "Upd") this.update(n, -1);
    else if (n.t === "Asg") this.assign(n, -1);
    else if (n.t === "Seq") { for (const x of n.list) this.effect(x); }
    else if (n.t === "Log" && n.op !== "??") {
      /** @type {number[]} */ const end = [];
      this.test(n.l, n.op === "||", end);
      this.effect(n.r);
      this.land(end);
    } else if (n.t === "Cond") {
      /** @type {number[]} */ const no = [];
      this.test(n.test, false, no);
      this.effect(n.yes);
      const end = this.emit(OP.JMP);
      this.land(no);
      this.effect(n.no);
      this.land(end);
    } else this.ex(n, this.alloc());
    this.top = top;
    this.line = line;
  }

  /** Jumps if the truth of `n` is `want`; adds the jumps to `out`. @param {Node} n @param {boolean} want @param {number[]} out */
  test(n, want, out) {
    const top = this.top, line = this.line;
    this.line = n.line;
    if (n.known && isPlain(n.known.v)) {
      if (!!n.known.v === want) out.push(this.emit(OP.JMP));
    } else if (n.t === "Un" && n.op === "!") this.test(n.x, !want, out);
    else if (n.t === "Log" && n.op !== "??") {
      const stops = n.op === "||"; // the left side decides alone if it is this
      if (stops === want) this.test(n.l, want, out), this.test(n.r, want, out);
      else {
        /** @type {number[]} */ const skip = [];
        this.test(n.l, stops, skip);
        this.test(n.r, want, out);
        this.land(skip);
      }
    } else if (n.t === "Bin" && JUMPS[n.op]) {
      const l = this.reg(n.l, n.r), r = this.rk(n.r);
      this.line = n.line;
      out.push(this.emit(JUMPS[n.op][want ? 0 : 1], l, r));
    } else {
      const r = this.reg(n);
      this.line = n.line;
      out.push(this.emit(want ? OP.JT : OP.JF, r));
    }
    this.top = top;
    this.line = line;
  }

  /** ++ and --. @param {Node} n @param {number} dst -1 if the value is not used */
  update(n, dst) {
    const by = n.op === "++" ? 1 : -1, g = n.target;
    const v = this.plain(g);
    if (v >= 0) {
      this.checkChange(g.b);
      if (dst >= 0 && !n.prefix) this.emit(OP.POS, dst, v);
      this.emit(OP.INC, v, v, by);
      if (dst >= 0 && n.prefix) this.emit(OP.MOVE, dst, 0, v);
      return;
    }
    const t = this.alloc(), place = this.place(g, null);
    place.load(t);
    if (dst >= 0 && !n.prefix) {
      const next = this.alloc();
      this.emit(OP.POS, t, t);
      this.emit(OP.INC, next, t, by);
      place.store(next);
    } else {
      this.emit(OP.INC, t, t, by);
      place.store(t);
    }
    if (dst >= 0) this.emit(OP.MOVE, dst, 0, t);
  }
  /** @param {Binding | null} b */
  checkChange(b) {
    if (b && (b.kind === "const" || b.kind === "self")) throw new BrainError(`${b.name} is a constant and cannot be changed.`, this.line);
  }

  /** Something that can be read and then written, with its object and key worked out once. @param {Node} g @param {Node | null} later */
  place(g, later) {
    if (g.t === "Id") {
      const b = g.b;
      if (!b) throw new BrainError(g.known ? `${g.name} is built in and cannot be changed.` : `${g.name} is not defined.`, g.line);
      this.checkChange(b);
      return { load: (/** @type {number} */ r) => this.load(b, r), store: (/** @type {number} */ r) => this.store(b, r, false) };
    }
    if (g.opt) throw new BrainError("?. cannot be used on the left side of an assignment.", g.line);
    const both = later?.changes || g.key?.changes ? { changes: true } : null;
    const o = this.reg(g.obj, both);
    if (g.key) {
      const key = this.rk(g.key, later);
      return { load: (/** @type {number} */ r) => void this.emit(OP.GETI, r, o, key), store: (/** @type {number} */ r) => void this.emit(OP.SETI, o, key, r) };
    }
    const name = this.w.constant(g.name);
    return { load: (/** @type {number} */ r) => void this.emit(OP.GETP, r, o, name), store: (/** @type {number} */ r) => void this.emit(OP.SETP, o, name, r) };
  }

  /** @param {Node} n @param {number} dst -1 if the value is not used */
  assign(n, dst) {
    const g = n.target, line = n.line;
    if (g.t === "PArr" || g.t === "PObj") {
      const t = this.alloc();
      this.ex(n.value, t);
      this.bind(g, t, false);
      if (dst >= 0) this.emit(OP.MOVE, dst, 0, t);
      return;
    }
    const v = this.plain(g);
    if (n.op === "=") {
      if (v >= 0) {
        this.checkChange(g.b);
        if (this.direct(n.value)) this.ex(n.value, v);
        else {
          const t = this.alloc();
          this.ex(n.value, t);
          this.emit(OP.MOVE, v, 0, t);
        }
        if (dst >= 0) this.emit(OP.MOVE, dst, 0, v);
        return;
      }
      const place = this.place(g, n.value);
      const r = this.rk(n.value);
      this.line = line;
      place.store(r);
      if (dst >= 0) this.emit(OP.MOVE, dst, 0, r);
      return;
    }
    const place = this.place(g, n.value);
    if (n.op === "&&=" || n.op === "||=" || n.op === "??=") {
      const t = this.alloc();
      place.load(t);
      /** @type {number[]} */ const end = [];
      if (n.op === "??=") {
        const go = this.emit(OP.JNULL, t);
        end.push(this.emit(OP.JMP));
        this.land(go);
      } else end.push(this.emit(n.op === "&&=" ? OP.JF : OP.JT, t));
      this.ex(n.value, t);
      place.store(t);
      this.land(end);
      if (dst >= 0) this.emit(OP.MOVE, dst, 0, t);
      return;
    }
    const op = BINOPS[n.op.slice(0, -1)];
    if (v >= 0) {
      let l = v;
      if (n.value.changes) {
        l = this.alloc();
        this.emit(OP.MOVE, l, 0, v);
      }
      const r = this.rk(n.value);
      this.line = line;
      this.emit(op, v, l, r);
      if (dst >= 0) this.emit(OP.MOVE, dst, 0, v);
      return;
    }
    const t = this.alloc();
    place.load(t);
    const r = this.rk(n.value);
    this.line = line;
    this.emit(op, t, t, r);
    place.store(t);
    if (dst >= 0) this.emit(OP.MOVE, dst, 0, t);
  }

  /** Gives a pattern, a variable or a property the value in a register. @param {Node} g @param {number} r @param {boolean} first */
  bind(g, r, first) {
    const top = this.top;
    if (g.t === "Id") {
      if (!g.b) this.place(g, null);
      this.store(g.b, r, first);
    } else if (g.t === "Mem") this.place(g, null).store(r);
    else if (g.t === "PArr") {
      const from = this.alloc();
      const last = g.els[g.els.length - 1];
      this.emit(OP.LIST, from, r, last?.rest ? -1 : g.els.length);
      g.els.forEach((/** @type {Node} */ e, /** @type {number} */ i) => {
        if (!e) return;
        this.part(e, first, (v) => void (e.rest ? this.emit(OP.REST, v, from, i) : this.emit(OP.GETI, v, from, this.k(i))));
      });
    } else {
      if (!g.props.length) this.emit(OP.LIST, this.alloc(), r, -2);
      for (const q of g.props) {
        this.part(q, first, (v) => {
          if (q.computed) this.emit(OP.GETI, v, r, this.rk(q.computed));
          else this.emit(OP.GETP, v, r, this.w.constant(q.key));
        });
      }
      if (g.rest) {
        this.part({ target: g.rest, def: null }, first, (v) => void this.emit(OP.OBJREST, v, r, this.literal(g.props.map((/** @type {Node} */ q) => q.key))));
      }
    }
    this.top = top;
  }
  /** @param {Node} e @param {boolean} first @param {(v: number) => void} get */
  part(e, first, get) {
    const top = this.top;
    const straight = first && e.target.t === "Id" ? this.plain(e.target) : -1;
    const v = straight >= 0 ? straight : this.alloc();
    get(v);
    if (e.def) {
      const skip = this.emit(OP.JNUNDEF, v);
      this.ex(e.def, v);
      this.land(skip);
    }
    if (straight < 0) this.bind(e.target, v, first);
    this.top = top;
  }

  // ---- statements

  /** @param {Node[]} body */
  statements(body) {
    for (const x of body) this.statement(x);
  }
  /** Runs `f` with the variables of a scope. @param {Scope | undefined} s @param {() => void} f */
  within(s, f) {
    const top = this.top;
    if (s) this.enter(s);
    f();
    this.top = top;
  }

  /** @param {Node} n */
  statement(n) {
    this.line = n.line;
    const labels = this.labels;
    if (n.t !== "Label") this.labels = [];
    switch (n.t) {
      case "Expr": return this.effect(n.x);
      case "Var":
        for (const d of n.decls) {
          this.line = d.line;
          const top = this.top;
          if (d.target.t !== "Id") {
            const t = this.reg(d.init);
            this.bind(d.target, t, true);
          } else {
            const b = d.target.b;
            if (!d.init) { if (n.kind !== "var") this.store(b, this.k(undefined), true); }
            else {
              const v = b.known ? -1 : this.plain(d.target);
              if (v >= 0 && (n.kind !== "var" || this.direct(d.init))) this.ex(d.init, v);
              else if (!b.known || b.boxed || b.global >= 0) this.store(b, this.rk(d.init), true);
            }
          }
          this.top = top;
        }
        return;
      case "FnDecl": return;
      case "ClassDecl": {
        const t = this.alloc();
        this.ex(n.cls, t);
        this.store(n.b, t, true);
        this.top = t;
        return;
      }
      case "Block": return this.within(n.scope, () => {
        this.functions(n.body);
        this.statements(n.body);
      });
      case "If": {
        /** @type {number[]} */ const end = [];
        n.arms.forEach((/** @type {Node} */ a, /** @type {number} */ i) => {
          /** @type {number[]} */ const no = [];
          this.test(a.test, false, no);
          this.statement(a.body);
          if (n.last || i < n.arms.length - 1) end.push(this.emit(OP.JMP));
          this.land(no);
        });
        if (n.last) this.statement(n.last);
        return this.land(end);
      }
      case "While": case "Do": {
        const c = this.control("loop", labels);
        const start = n.t === "While" ? this.emit(OP.JMP) : -1;
        const body = this.here();
        this.statement(n.body);
        this.land(c.continues);
        if (start >= 0) this.land(start);
        /** @type {number[]} */ const again = [];
        this.test(n.test, true, again);
        this.land(again, body);
        return this.leave(c);
      }
      case "For": return this.within(n.scope, () => {
        if (n.init) n.init.t === "Var" ? this.statement(n.init) : this.effect(n.init);
        const c = this.control("loop", labels);
        const start = n.test ? this.emit(OP.JMP) : -1;
        const body = this.here();
        this.statement(n.body);
        this.land(c.continues);
        // Each time round has its own variables, for the functions made inside.
        for (const b of n.scope.names.values()) if (b.boxed) this.emit(OP.COPYCELL, b.reg);
        if (n.step) this.effect(n.step);
        if (start >= 0) this.land(start);
        /** @type {number[]} */ const again = [];
        if (n.test) this.test(n.test, true, again);
        else again.push(this.emit(OP.JMP));
        this.land(again, body);
        this.leave(c);
      });
      case "Each": {
        const top = this.top;
        const walk = this.alloc(), v = this.alloc();
        this.ex(n.x, v);
        this.line = n.line;
        if (!n.of) this.emit(OP.KEYS, v, v);
        this.emit(OP.WALK, walk, v);
        const c = this.control("loop", labels);
        const start = this.emit(OP.JMP);
        const body = this.here();
        let into = v;
        this.within(n.scope, () => {
          const target = n.init.t === "Var" ? n.init.decls[0].target : n.init;
          const r = n.init.t === "Var" ? this.plain(target) : -1;
          if (r >= 0) into = r;
          else this.bind(target, v, n.init.t === "Var");
          this.statement(n.body);
        });
        this.land(c.continues);
        this.land(start);
        this.line = n.line;
        this.land(this.emit(OP.NEXT, into, walk), body);
        this.leave(c);
        this.top = top;
        return;
      }
      case "Ret": {
        const c = this.controls.findLast((x) => x.kind === "finally");
        if (c) {
          if (n.x) this.ex(n.x, c.value);
          else this.emit(OP.MOVE, c.value, 0, this.k(undefined));
          return this.exit("return", null, c.value, this.controls.length);
        }
        const top = this.top;
        if (n.x) this.emit(OP.RET, this.rk(n.x));
        else this.emit(OP.RETU);
        this.top = top;
        return;
      }
      case "Brk": case "Cont": {
        const way = n.t === "Brk" ? "break" : "continue";
        const to = this.controls.findLast((c) =>
          c.kind !== "finally" && (n.label ? c.labels.includes(n.label) : way === "break" ? c.kind !== "label" : c.kind === "loop")
        );
        if (!to) throw new BrainError(`There is nothing to ${way} here.`, n.line);
        return this.exit(way, to, -1, this.controls.length);
      }
      case "Throw": {
        const top = this.top;
        const r = this.reg(n.x);
        this.line = n.line;
        this.emit(OP.THROW, r);
        this.top = top;
        return;
      }
      case "Label":
        if (n.body.t === "For" || n.body.t === "Each" || n.body.t === "While" || n.body.t === "Do" || n.body.t === "Label") {
          this.labels = [...labels, n.label];
          this.statement(n.body);
        } else {
          const c = this.control("label", [...labels, n.label]);
          this.labels = [];
          this.statement(n.body);
          this.leave(c);
        }
        this.labels = [];
        return;
      case "Switch": {
        const top = this.top;
        const x = this.alloc();
        this.ex(n.x, x);
        this.within(n.scope, () => {
          for (const b of n.scope.names.values()) if (!b.boxed) this.emit(OP.UNDEF, b.reg, 1);
          for (const c of n.cases) this.functions(c.body);
          const jumps = n.cases.map((/** @type {Node} */ c) => {
            if (!c.test) return -1;
            const t = this.top;
            this.line = c.line;
            const j = this.emit(OP.JEQ, x, this.rk(c.test));
            this.top = t;
            return j;
          });
          const other = this.emit(OP.JMP);
          const c = this.control("switch", labels);
          n.cases.forEach((/** @type {Node} */ k, /** @type {number} */ i) => {
            this.land(k.test ? jumps[i] : other);
            this.statements(k.body);
          });
          if (n.cases.every((/** @type {Node} */ k) => k.test)) this.land(other);
          this.leave(c);
        });
        this.top = top;
        return;
      }
      case "Try": return this.tryNode(n);
    }
    throw new BrainError("This is not supported here.", n.line);
  }

  /** @param {string} kind @param {string[]} labels */
  control(kind, labels) {
    const c = new Control(kind, labels);
    this.controls.push(c);
    return c;
  }
  /** @param {Control} c */
  leave(c) {
    this.controls.pop();
    this.land(c.breaks);
  }

  /**
   * Leaves a loop, a switch or the function, by way of every finally block in between.
   * @param {string} way @param {Control | null} to @param {number} value @param {number} level how many controls are still around
   */
  exit(way, to, value, level) {
    for (let i = level - 1; i >= 0; i--) {
      const c = this.controls[i];
      if (c === to) {
        (way === "break" ? c.breaks : c.continues).push(this.emit(OP.JMP));
        return;
      }
      if (c.kind !== "finally") continue;
      let n = c.exits.findIndex((e) => e.way === way && e.target === to);
      if (n < 0) n = c.exits.push({ way, target: to }) - 1;
      if (way === "return" && value !== c.value) this.emit(OP.MOVE, c.value, 0, value);
      this.emit(OP.MOVE, c.how, 0, this.k(n + 2));
      c.breaks.push(this.emit(OP.JMP));
      return;
    }
    this.emit(OP.RET, value);
  }

  /** @param {Node} n */
  tryNode(n) {
    const top = this.top;
    /** @type {Control | null} */ let c = null;
    if (n.last) {
      c = this.control("finally", []);
      c.how = this.alloc();
      c.value = this.alloc();
    }
    const from = this.here();
    this.statement(n.body);
    if (n.handler) {
      const to = this.here();
      const end = this.emit(OP.JMP);
      const r = this.alloc();
      this.info.handlers.push({ from, to, target: this.here(), reg: r });
      this.within(n.scope, () => {
        if (n.param) this.bind(n.param, r, true);
        this.statement(n.handler);
      });
      this.land(end);
    }
    if (c) {
      this.emit(OP.MOVE, c.how, 0, this.k(0));
      const go = this.emit(OP.JMP);
      this.info.handlers.push({ from, to: this.here(), target: this.here(), reg: c.value });
      this.emit(OP.MOVE, c.how, 0, this.k(1));
      this.land(go);
      this.leave(c);
      this.statement(n.last);
      this.line = n.line;
      const skip = this.emit(OP.JNE, c.how, this.k(1));
      this.emit(OP.RETHROW, c.value);
      this.land(skip);
      for (let i = 0; i < c.exits.length; i++) {
        const no = this.emit(OP.JNE, c.how, this.k(i + 2));
        this.exit(c.exits[i].way, c.exits[i].target, c.value, this.controls.length);
        this.land(no);
      }
    }
    this.top = top;
  }

  // ---- a whole function

  /** Writes the function and returns the number of its info. */
  function() {
    const n = this.node, info = this.info, s = /** @type {Scope} */ (n.scope);
    const main = n.t === "Main";
    info.params = n.params.length;
    const plain = n.params.findIndex((/** @type {Node} */ q) => q.def || q.rest);
    info.length = plain < 0 ? n.params.length : plain;
    info.rest = n.params.some((/** @type {Node} */ q) => q.rest);
    info.arrow = n.arrow || n.kind === "method" || n.kind === "init";
    info.isClass = n.kind === "base" || n.kind === "derived";
    this.alloc(n.params.length);
    n.params.forEach((/** @type {Node} */ q, /** @type {number} */ i) => {
      if (q.target.t !== "Id") return;
      q.target.b.reg = i;
      if (q.target.b.boxed) this.emit(OP.BOX, i);
    });
    for (const [what, b] of [["this", n.this], ["self", n.selfB], ["arguments", n.arguments]]) {
      if (!b) continue;
      b.reg = this.alloc();
      if (what === "arguments") info.args = b.reg;
      else this.emit(what === "this" ? OP.LOADTHIS : OP.LOADSELF, b.reg);
      if (b.boxed) this.emit(OP.BOX, b.reg);
    }
    if (!main) {
      const vars = [...s.names.values()].filter((b) => b.kind === "var" && b.reg < 0);
      if (vars.length) {
        const first = this.alloc(vars.length);
        this.emit(OP.UNDEF, first, vars.length);
        vars.forEach((b, i) => {
          b.reg = first + i;
          if (b.boxed) this.emit(OP.BOX, b.reg);
        });
      }
      for (const b of s.names.values()) {
        if (b.reg >= 0) continue;
        b.reg = this.alloc();
        if (b.boxed) this.emit(OP.NEWCELL, b.reg);
        else if (b.kind === "param") this.emit(OP.UNDEF, b.reg, 1);
      }
    } else for (const b of s.names.values()) if (b.kind === "var") this.store(b, this.k(undefined), true);
    n.params.forEach((/** @type {Node} */ q, /** @type {number} */ i) => {
      this.line = q.target.line;
      if (q.target.t === "Id" && q.def) {
        const b = q.target.b;
        const r = b.boxed ? this.alloc() : i;
        if (b.boxed) this.load(b, r);
        const skip = this.emit(OP.JNUNDEF, r);
        this.ex(q.def, r);
        if (b.boxed) this.store(b, r, true);
        this.land(skip);
      } else if (q.target.t !== "Id") {
        if (q.def) {
          const skip = this.emit(OP.JNUNDEF, i);
          this.ex(q.def, i);
          this.land(skip);
        }
        this.bind(q.target, i, true);
      }
    });
    this.line = n.line;
    if (n.initB && n.kind === "base") {
      const f = this.alloc(2);
      this.load(n.initB, f);
      this.load(n.this, f + 1);
      this.emit(OP.CALLT, f, f);
      this.top = f;
    }
    for (const f of n.fields ?? []) {
      const top = this.top;
      this.line = f.line;
      const self = this.reg({ t: "This", line: f.line, b: n.this });
      this.emit(OP.SETP, self, this.w.constant(f.key), this.rk(f.value));
      this.top = top;
    }
    this.functions(n.body);
    this.statements(n.body);
    if (n.value) this.emit(OP.RET, this.rk(n.value));
    else this.emit(OP.RETU);

    // Put it after what has been written, and make its places absolute.
    const w = this.w, at = w.lines.length;
    for (let i = 0; i < this.code.length; i += 4) {
      const op = this.code[i];
      w.code.push(op, this.code[i + 1], this.code[i + 2], op >= OP.NEXT ? this.code[i + 3] + at * 4 : this.code[i + 3]);
    }
    for (const l of this.lines) w.lines.push(l);
    for (const h of info.handlers) h.from = (h.from + at) * 4, h.to = (h.to + at) * 4, h.target = (h.target + at) * 4;
    for (const [i, text] of this.callees) w.program.callees.set((i + at) * 4, text);
    info.entry = at * 4;
    w.program.infos.push(info);
    return w.program.infos.length - 1;
  }
}

/** The words for a callee in a message. @param {Node} n */
function describe(n) {
  if (n.t === "Id") return n.name;
  if (n.t === "Mem" && n.name) return n.obj.t === "Id" ? `${n.obj.name}.${n.name}` : n.obj.t === "This" ? `this.${n.name}` : `.${n.name}`;
  return "this";
}

/**
 * Turns the text of a brain into a program. Throws a BrainError with the line if something is wrong with it.
 * @param {string} source
 * @param {{ calls?: Iterable<string> }} [options] with the names of the host's calls, a name that is nothing is refused here
 *   and not only when the brain gets to it
 * @returns {Program}
 */
export function compile(source, options = {}) {
  try {
    const main = parse(source);
    const resolver = new Resolver();
    const scope = resolver.run(main);
    const w = new Writer();
    const p = w.program;
    const turn = scope.names.get("turn");
    if (!turn) throw new BrainError("There is no function turn(me, world, memory) in this code.", 1);
    p.turn = turn.global;
    p.globals = resolver.globals;
    p.free = [...resolver.free.values()];
    if (options.calls) {
      const calls = new Set(options.calls);
      for (const f of p.free) if (!calls.has(f.name) && !f.careful) throw new BrainError(`${f.name} is not defined.`, f.line);
    }
    p.main = new Fn(w, main, null).function();
    p.code = Int32Array.from(w.code);
    p.lines = Int32Array.from(w.lines);
    return p;
  } catch (e) {
    if (e instanceof BrainError) throw e;
    if (e instanceof RangeError) throw new BrainError("The code is nested too deeply.", 1);
    throw e;
  }
}
