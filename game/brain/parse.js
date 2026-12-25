// Turns the text of a brain into a tree. No part of the text is ever run by the host.
// The language is a subset of JavaScript; see specs/BRAIN.md.

/** A mistake in a brain's code, or the end of a running brain, with the brain's own line number. */
export class BrainError extends Error {
  /** @param {string} message @param {number} line */
  constructor(message, line) {
    super(message);
    this.name = "BrainError";
    /** @type {number} */
    this.line = line;
  }
}

export const MAX_SOURCE = 200 * 1024;
const MAX_NESTING = 200; // brackets, blocks and functions inside each other
const MAX_CHAIN = 400; // a + b + c + ..., a.b.c.d..., else if ... else if ...

// Kinds of token.
const EOF = 0, NAME = 1, KEYWORD = 2, NUMBER = 3, STRING = 4, TEMPLATE = 5, PUNCT = 6, PRIVATE = 7;

const KEYWORDS = new Set(
  ("var let const function return if else for while do break continue switch case default throw try catch finally " +
    "new delete typeof instanceof in void this null true false class extends super import export yield await async " +
    "with debugger enum").split(" "),
);
// These are ordinary names wherever a name is expected.
const SOFT = new Set(["let", "async", "await", "yield"]);

const PUNCTS = [
  ">>>=", "...", "===", "!==", "**=", "<<=", ">>=", ">>>", "&&=", "||=", "??=", "=>", "==", "!=", "<=", ">=", "&&",
  "||", "??", "?.", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<", ">>", "**", "{", "}", "(", ")",
  "[", "]", ";", ",", "<", ">", "+", "-", "*", "/", "%", "&", "|", "^", "!", "~", "?", ":", "=", ".",
];
/** @type {Map<string, string[]>} */
const BY_FIRST = new Map();
for (const p of PUNCTS) {
  const list = BY_FIRST.get(p[0]);
  if (list) list.push(p);
  else BY_FIRST.set(p[0], [p]);
}

const BINARY = new Map(Object.entries({
  "??": 1, "||": 2, "&&": 3, "|": 4, "^": 5, "&": 6, "==": 7, "!=": 7, "===": 7, "!==": 7, "<": 8, ">": 8, "<=": 8,
  ">=": 8, "instanceof": 8, "in": 8, "<<": 9, ">>": 9, ">>>": 9, "+": 10, "-": 10, "*": 11, "/": 11, "%": 11, "**": 12,
}));
const ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%=", "**=", "<<=", ">>=", ">>>=", "&=", "|=", "^=", "&&=", "||=", "??="]);

const isDigit = (/** @type {number} */ c) => c >= 48 && c <= 57;
const isStart = (/** @type {number} */ c) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 36 || c === 95;
const ID_START = /^\p{ID_Start}$/u, ID_PART = /^[\p{ID_Continue}\u200c\u200d]$/u;

/** Cuts the text into tokens, and pairs up the brackets. @param {string} src */
function tokenize(src) {
  /** @type {number[]} */ const type = [];
  /** @type {any[]} */ const val = [];
  /** @type {number[]} */ const line = [];
  /** @type {boolean[]} */ const nl = [];
  /** @type {number[]} */ const match = []; // for an opening bracket, where its partner is
  /** @type {{ c: string, at: number }[]} */ const open = [];
  let i = 0, ln = 1, fresh = false;
  const n = src.length;

  /** @param {string} message @returns {never} */
  const fail = (message) => {
    throw new BrainError(message, ln);
  };
  /** @param {number} t @param {any} v @param {number} [at] */
  const add = (t, v, at = ln) => {
    type.push(t), val.push(v), line.push(at), nl.push(fresh), match.push(0);
    fresh = false;
  };

  /** One escape after a backslash; `i` is at the character after it. */
  const escape = () => {
    const c = src[i++];
    switch (c) {
      case "n": return "\n";
      case "t": return "\t";
      case "r": return "\r";
      case "b": return "\b";
      case "f": return "\f";
      case "v": return "\v";
      case "0":
        if (!isDigit(src.charCodeAt(i))) return "\0";
        return fail("Octal escapes in text are not supported.");
      case "\r":
        if (src[i] === "\n") i++;
        ln++;
        return "";
      case "\n": case "\u2028": case "\u2029":
        ln++;
        return "";
      case "x": {
        const h = src.slice(i, i + 2);
        if (!/^[0-9a-fA-F]{2}$/.test(h)) fail("A \\x escape needs two hexadecimal digits.");
        i += 2;
        return String.fromCharCode(parseInt(h, 16));
      }
      case "u": {
        if (src[i] === "{") {
          const end = src.indexOf("}", i);
          const h = end < 0 || end > i + 10 ? "" : src.slice(i + 1, end);
          const code = parseInt(h, 16);
          if (!/^[0-9a-fA-F]+$/.test(h) || code > 0x10ffff) fail("This \\u{...} escape is not a character.");
          i = end + 1;
          return String.fromCodePoint(code);
        }
        const h = src.slice(i, i + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(h)) fail("A \\u escape needs four hexadecimal digits.");
        i += 4;
        return String.fromCharCode(parseInt(h, 16));
      }
      case undefined: return fail("The text ends in the middle of a string.");
      default: return c;
    }
  };

  /** A piece of a template string, up to `${` or the closing backquote. */
  const template = (/** @type {boolean} */ first) => {
    const at = ln;
    let out = "", from = i;
    for (;;) {
      if (i >= n) {
        ln = at;
        fail("This template string is never closed with a backquote.");
      }
      const c = src[i];
      if (c === "`" || (c === "$" && src[i + 1] === "{")) {
        out += src.slice(from, i);
        i += c === "`" ? 1 : 2;
        add(TEMPLATE, { text: out.replace(/\r\n?/g, "\n"), first, last: c === "`" }, at);
        if (c !== "`") open.push({ c: "${", at: type.length - 1 });
        return;
      }
      if (c === "\\") {
        out += src.slice(from, i);
        i++;
        out += escape();
        from = i;
      } else {
        if (c === "\n") ln++;
        i++;
      }
    }
  };

  if (src.startsWith("#!")) while (i < n && src[i] !== "\n") i++;
  while (i < n) {
    const c = src.charCodeAt(i);
    if (c === 10) {
      ln++, i++, fresh = true;
      continue;
    }
    if (c === 32 || c === 9 || c === 13 || c === 11 || c === 12 || c === 160 || c === 0xfeff) {
      i++;
      continue;
    }
    if (c === 47 && src[i + 1] === "/") {
      while (i < n && src.charCodeAt(i) !== 10) i++;
      continue;
    }
    if (c === 47 && src[i + 1] === "*") {
      const at = ln;
      i += 2;
      while (i < n && !(src.charCodeAt(i) === 42 && src[i + 1] === "/")) {
        if (src.charCodeAt(i) === 10) ln++, fresh = true;
        i++;
      }
      if (i >= n) {
        ln = at;
        fail("This comment is never closed with */.");
      }
      i += 2;
      continue;
    }
    if (isStart(c) || c > 127 || c === 35) {
      const from = i;
      if (c === 35) i++;
      for (;;) {
        const d = src.charCodeAt(i);
        if (isStart(d) || (isDigit(d) && i > from + (c === 35 ? 1 : 0))) {
          i++;
          continue;
        }
        if (d > 127) {
          const ch = String.fromCodePoint(/** @type {number} */ (src.codePointAt(i)));
          if (/\s/.test(ch) && i > from) break;
          if ((i === from ? ID_START : ID_PART).test(ch)) {
            i += ch.length;
            continue;
          }
          if (/\s/.test(ch)) i++;
          else fail(`The character ${ch} cannot be used here.`);
        }
        break;
      }
      const word = src.slice(from, i);
      if (/^\s$/.test(word)) continue;
      if (c === 35) {
        if (word.length < 2) fail("The character # cannot be used here.");
        add(PRIVATE, word);
      } else if (src[i] === "\\") fail("Escapes in names are not supported.");
      else add(KEYWORDS.has(word) ? KEYWORD : NAME, word);
      continue;
    }
    if (isDigit(c) || (c === 46 && isDigit(src.charCodeAt(i + 1)))) {
      const rest = src.slice(i, i + 400);
      const m = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*)?(?:\.[\d_]*)?(?:[eE][+-]?\d+)?)/.exec(rest);
      const text = m ? m[0] : "";
      i += text.length;
      const next = src.charCodeAt(i);
      if (next === 110) fail("Big integers (like 10n) are not supported.");
      if (isStart(next) || isDigit(next) || text.length >= 400) fail("This number is not written correctly.");
      if (/^0\d/.test(text)) fail("A number cannot start with 0 followed by more digits.");
      add(NUMBER, Number(text.replaceAll("_", "")));
      continue;
    }
    if (c === 34 || c === 39) {
      let out = "";
      let from = ++i;
      for (;;) {
        const d = src.charCodeAt(i);
        if (i >= n || d === 10) fail("This text is never closed with a matching quote.");
        if (d === c) break;
        if (d === 92) {
          out += src.slice(from, i);
          i++;
          out += escape();
          from = i;
        } else i++;
      }
      out += src.slice(from, i++);
      add(STRING, out);
      continue;
    }
    if (c === 96) {
      i++;
      template(true);
      continue;
    }
    const p = BY_FIRST.get(src[i])?.find((x) => src.startsWith(x, i));
    if (!p) fail(`The character ${src[i]} cannot be used here.`);
    const punct = /** @type {string} */ (p);
    if (punct === "}" && open.length && open[open.length - 1].c === "${") {
      open.pop();
      i++;
      template(false);
      continue;
    }
    if (punct === "?." && isDigit(src.charCodeAt(i + 2))) {
      add(PUNCT, "?");
      i++;
      continue;
    }
    add(PUNCT, punct);
    i += punct.length;
    if (punct === "(" || punct === "[" || punct === "{") open.push({ c: punct, at: type.length - 1 });
    else if (punct === ")" || punct === "]" || punct === "}") {
      const o = open.pop();
      if (!o) fail(`There is a ${punct} here with nothing for it to close.`);
      else if (o.c !== (punct === ")" ? "(" : punct === "]" ? "[" : "{")) {
        fail(`There is a ${punct} here, but the ${o.c} on line ${line[o.at]} is still open.`);
      } else match[o.at] = type.length - 1;
    }
  }
  const o = open.pop();
  if (o) {
    ln = line[o.at];
    fail(`The ${o.c} on this line is never closed.`);
  }
  fresh = true;
  add(EOF, "the end of the code");
  return { type, val, line, nl, match };
}

/**
 * A node of the tree. `t` says what it is; the rest depends on that.
 * @typedef {any} Node
 */

/** @param {string} src @returns {Node} the whole program, as a function */
export function parse(src) {
  if (typeof src !== "string") throw new BrainError("The code must be text.", 1);
  if (src.length > MAX_SOURCE) throw new BrainError("The code is longer than 200 KB.", 1);
  const { type, val, line, nl, match } = tokenize(src);
  let p = 0, depth = 0;
  /** @type {Node} */ let fn = null; // the function being read
  /** What `break` and `continue` may name. @type {{ name: string, loop: boolean }[]} */ let labels = [];
  let loops = 0, breakable = 0;
  let noIn = false; // inside the head of a for, where `in` is not an operator

  /** @param {string} message @param {number} [at] @returns {never} */
  const fail = (message, at = line[p]) => {
    throw new BrainError(message, at);
  };
  const show = () => type[p] === EOF ? "the end of the code" : type[p] === STRING ? "this text" : type[p] === TEMPLATE ? val[p].first ? "this template string" : '"}"' : `"${val[p]}"`;
  /** @param {string} v */
  const is = (v) => (type[p] === PUNCT || type[p] === KEYWORD) && val[p] === v;
  /** @param {number} at @param {string} v */
  const isAt = (at, v) => (type[at] === PUNCT || type[at] === KEYWORD) && val[at] === v;
  /** @param {string} v */
  const eat = (v) => is(v) ? (p++, true) : false;
  /** @param {string} v @param {string} [where] */
  const need = (v, where = "") => {
    if (!eat(v)) fail(`Expected "${v}"${where} but found ${show()}.`);
  };
  const semicolon = () => {
    if (eat(";") || is("}") || type[p] === EOF || nl[p]) return;
    fail(`Expected the end of the statement but found ${show()}.`);
  };
  /** @template T @param {() => T} f @returns {T} */
  const deeper = (f) => {
    if (++depth > MAX_NESTING) fail("The code is nested too deeply here.");
    const r = f();
    depth--;
    return r;
  };
  /** @param {Node} node @param {Node} inner */
  const chained = (node, inner) => {
    node.chain = (inner.chain || 0) + 1;
    if (node.chain > MAX_CHAIN) fail("This expression is too long; split it into parts.");
    return node;
  };

  const isName = (at = p) => type[at] === NAME || (type[at] === KEYWORD && SOFT.has(val[at]));
  const name = (what = "a name") => {
    if (!isName()) {
      fail(type[p] === KEYWORD ? `"${val[p]}" is a reserved word and cannot be ${what}.` : `Expected ${what} but found ${show()}.`);
    }
    return /** @type {string} */ (val[p++]);
  };
  const id = () => {
    const at = line[p];
    return { t: "Id", line: at, name: name() };
  };

  // ---- patterns: what can stand left of = or be a parameter

  /** Does a pattern start here, for an assignment? True if the partner of this bracket is followed by one of `after`. */
  const patternAhead = (/** @type {string[]} */ ...after) => {
    if (!is("[") && !is("{")) return false;
    const next = match[p] + 1;
    return (type[next] === PUNCT && after.includes(val[next])) || (after.includes("of") && type[next] === NAME && val[next] === "of") ||
      (after.includes("of") && isAt(next, "in"));
  };

  /** @param {string | null} declare "var", "let", "const", "param", or null for an assignment */
  const target = (declare) => {
    if (is("[") || is("{")) {
      if (declare || patternAhead(",", "]", "}", "=", ")", "of")) return pattern(declare);
    }
    if (declare) {
      const x = id();
      if (declare === "var") fn.vars.add(x.name);
      return x;
    }
    const x = unaryOrPostfix();
    if (x.t !== "Id" && x.t !== "Mem") fail("This cannot be assigned to.", x.line);
    return x;
  };
  /** @param {string | null} declare @returns {Node} */
  const pattern = (declare) => deeper(() => {
    const at = line[p];
    const withDefault = () => {
      const what = target(declare);
      return { target: what, def: eat("=") ? assign() : null, rest: false };
    };
    if (eat("[")) {
      /** @type {Node[]} */ const els = [];
      while (!is("]")) {
        if (is(",")) {
          p++;
          els.push(null);
          continue;
        }
        if (eat("...")) {
          els.push({ target: target(declare), def: null, rest: true });
          if (!is("]")) fail("A ...rest must come last.");
          break;
        }
        els.push(withDefault());
        if (!is("]")) need(",", " in this list");
      }
      need("]");
      return { t: "PArr", line: at, els };
    }
    need("{");
    /** @type {Node[]} */ const props = [];
    let rest = null;
    while (!is("}")) {
      if (eat("...")) {
        rest = target(declare);
        if (!is("}")) fail("A ...rest must come last.");
        break;
      }
      const l = line[p], plain = isName();
      const { key, computed } = propertyName();
      if (eat(":")) props.push({ key, computed, ...withDefault() });
      else {
        if (!plain || computed) fail(`Expected ":" but found ${show()}.`);
        if (declare === "var") fn.vars.add(key);
        props.push({ key, computed: null, target: { t: "Id", line: l, name: key }, def: eat("=") ? assign() : null });
      }
      if (!is("}")) need(",", " in this pattern");
    }
    need("}");
    if (rest && props.some((q) => q.computed)) fail("A pattern cannot have both [computed] names and ...rest.", at);
    return { t: "PObj", line: at, props, rest };
  });

  /** The name of a property in an object, a pattern or a class. @returns {{ key: any, computed: Node }} */
  const propertyName = () => {
    if (eat("[")) {
      const computed = assign();
      need("]");
      return { key: null, computed };
    }
    const t = type[p];
    if (t === NAME || t === KEYWORD || t === STRING) return { key: val[p++], computed: null };
    if (t === NUMBER) return { key: String(val[p++]), computed: null };
    return fail(`Expected the name of a property but found ${show()}.`);
  };

  // ---- functions and classes

  /**
   * Reads parameters (at the opening bracket) and a body.
   * @param {{ line: number, name: string, arrow?: boolean, kind?: string, isStatic?: boolean, self?: boolean }} head
   */
  const functionRest = (head) => deeper(() => {
    const node = {
      t: "Fn", line: head.line, name: head.name, arrow: !!head.arrow, kind: head.kind ?? "", isStatic: !!head.isStatic,
      params: /** @type {Node[]} */ ([]), body: /** @type {Node[]} */ ([]), value: /** @type {Node} */ (null), vars: new Set(), self: !!head.self,
    };
    const outer = { fn, labels, loops, breakable, noIn };
    fn = node, labels = [], loops = 0, breakable = 0, noIn = false;
    if (head.arrow && isName()) node.params.push({ target: id(), def: null, rest: false });
    else {
      need("(");
      while (!is(")")) {
        const rest = eat("...");
        const what = target("param");
        node.params.push({ target: what, def: !rest && eat("=") ? assign() : null, rest });
        if (rest && !is(")")) fail("A ...rest must come last.");
        if (!is(")")) need(",", " between parameters");
      }
      need(")");
    }
    if (node.params.length > 200) fail("A function can have at most 200 parameters.");
    if (head.arrow) need("=>");
    if (head.arrow && !is("{")) node.value = assign();
    else {
      need("{", " to start the function");
      while (!is("}")) node.body.push(statement());
      p++;
    }
    fn = outer.fn, labels = outer.labels, loops = outer.loops, breakable = outer.breakable, noIn = outer.noIn;
    return node;
  });

  /** At `function`. @param {boolean} declared */
  const functionNode = (declared) => {
    const at = line[p++];
    if (is("*")) fail("Generator functions (function*) are not supported.");
    const nm = declared || isName() ? name("the name of a function") : "";
    return functionRest({ line: at, name: nm, self: !declared && nm !== "" });
  };

  /** At `class`. @param {boolean} declared */
  const classNode = (declared) => deeper(() => {
    const at = line[p++];
    const nm = declared || isName() ? name("the name of a class") : "";
    const parent = eat("extends") ? unaryOrPostfix() : null;
    need("{", " to start the class");
    /** @type {Node} */ let ctor = null;
    /** @type {Node[]} */ const methods = [];
    /** @type {Record<"own" | "statics", Node>} */ const inits = { own: null, statics: null };
    while (!is("}")) {
      if (eat(";")) continue;
      const l = line[p];
      let isStatic = false;
      const nextIsName = () => !(type[p + 1] === PUNCT && ["(", "=", ";", "}"].includes(val[p + 1])) && !nl[p + 1];
      if (type[p] === NAME && val[p] === "static" && nextIsName()) isStatic = true, p++;
      if (is("{")) fail("static { } blocks are not supported.");
      if (type[p] === NAME && (val[p] === "get" || val[p] === "set") && nextIsName()) fail("Getters and setters are not supported; use ordinary methods.");
      if (is("async") && nextIsName()) fail("async is not supported.");
      if (is("*")) fail("Generator functions are not supported.");
      let key;
      if (type[p] === PRIVATE) key = val[p++];
      else {
        const got = propertyName();
        if (got.computed) fail("[Computed] names in a class are not supported.", l);
        key = got.key;
      }
      if (is("(")) {
        if (key === "constructor" && !isStatic) {
          if (ctor) fail("A class can have only one constructor.", l);
          ctor = functionRest({ line: l, name: nm, kind: parent ? "derived" : "base" });
        } else methods.push({ key, isStatic, fn: functionRest({ line: l, name: key, kind: "method", isStatic }) });
        continue;
      }
      const which = isStatic ? "statics" : "own";
      const init = inits[which] ??= {
        t: "Fn", line: l, name: nm, arrow: false, kind: "init", isStatic, params: [], body: [], value: null, vars: new Set(), fields: [],
      };
      const outer = fn;
      fn = init;
      const value = eat("=") ? assign() : { t: "Lit", line: l, v: undefined };
      if (value.t === "Fn" || value.t === "Class") value.name ||= key;
      fn = outer;
      init.fields.push({ key, value, line: l });
      semicolon();
    }
    p++;
    if (!ctor) {
      const args = { t: "Id", line: at, name: "args" };
      ctor = {
        t: "Fn", line: at, name: nm, arrow: false, kind: parent ? "derived" : "base", isStatic: false, params: [], body: [], value: null, vars: new Set(),
      };
      if (parent) {
        ctor.params.push({ target: args, def: null, rest: true });
        ctor.body.push({ t: "Expr", line: at, x: { t: "Super", line: at, args: [{ t: "Spread", line: at, x: { ...args } }] } });
      }
    }
    return { t: "Class", line: at, name: nm, parent, ctor, methods, init: inits.own, statics: inits.statics };
  });

  // ---- expressions

  /** @returns {Node} */
  const expression = () => {
    const first = assign();
    if (!is(",")) return first;
    const list = [first];
    while (eat(",")) list.push(assign());
    return { t: "Seq", line: first.line, list };
  };

  /** @returns {Node} */
  const assign = () => deeper(() => {
    const at = line[p];
    if (type[p] === KEYWORD) {
      if (is("async") && !nl[p + 1] && (isAt(p + 1, "function") || isName(p + 1) || (isAt(p + 1, "(") && isAt(match[p + 1] + 1, "=>")))) {
        fail("async functions are not supported.");
      }
      if (is("await") && !nl[p + 1] && (isName(p + 1) || isAt(p + 1, "new"))) fail("await is not supported.");
      if (is("yield") && !nl[p + 1] && (isName(p + 1) || type[p + 1] === NUMBER)) fail("yield is not supported.");
    }
    if ((isName() && isAt(p + 1, "=>")) || (is("(") && isAt(match[p] + 1, "=>"))) return functionRest({ line: at, name: "", arrow: true });
    if (patternAhead("=")) {
      const target = pattern(null);
      need("=");
      return { t: "Asg", line: at, op: "=", target, value: assign() };
    }
    const left = conditional();
    if (type[p] !== PUNCT || !ASSIGN.has(val[p])) return left;
    if (left.t !== "Id" && left.t !== "Mem") fail("The left side of this assignment cannot be assigned to.", at);
    const op = val[p++];
    const value = assign();
    if ((value.t === "Fn" || value.t === "Class") && left.t === "Id") value.name ||= left.name;
    return { t: "Asg", line: at, op, target: left, value };
  });

  /** @returns {Node} */
  const conditional = () => {
    const test = binary(0);
    if (!is("?")) return test;
    p++;
    const was = noIn;
    noIn = false;
    const yes = assign();
    noIn = was;
    need(":", " in this ? : choice");
    return { t: "Cond", line: test.line, test, yes, no: assign() };
  };

  /** @param {number} min @returns {Node} */
  const binary = (min) => {
    if (type[p] === PRIVATE) fail("#name in object is not supported.");
    const first = p;
    let left = unaryOrPostfix();
    for (;;) {
      const op = val[p];
      const strength = type[p] === PUNCT || type[p] === KEYWORD ? BINARY.get(op) : undefined;
      if (!strength || strength <= min || (noIn && op === "in")) return left;
      if (op === "**" && (left.t === "Un" || left.neg) && !isAt(first, "(")) {
        fail("Put brackets around the left side of ** when it starts with an operator.");
      }
      const at = line[p++];
      const right = op === "**" ? deeper(() => binary(strength - 1)) : deeper(() => binary(strength));
      const logical = op === "&&" || op === "||" || op === "??";
      const node = { t: logical ? "Log" : "Bin", line: at, op, l: left, r: right };
      left = chained(node, left);
    }
  };

  /** @returns {Node} */
  const unaryOrPostfix = () => {
    const at = line[p];
    if (type[p] === PUNCT || type[p] === KEYWORD) {
      const op = val[p];
      if (op === "!" || op === "-" || op === "+" || op === "~" || op === "typeof" || op === "void" || op === "delete") {
        p++;
        const x = deeper(unaryOrPostfix);
        if (op === "-" && x.t === "Lit" && typeof x.v === "number") return { t: "Lit", line: at, v: -x.v, neg: true };
        if (op === "delete" && x.t !== "Mem" && x.t !== "Chain") fail("Only a property can be deleted, as in delete thing.name.", at);
        return { t: "Un", line: at, op, x };
      }
      if (op === "++" || op === "--") {
        p++;
        const x = deeper(unaryOrPostfix);
        if (x.t !== "Id" && x.t !== "Mem") fail(`${op} needs a variable or a property.`, at);
        return { t: "Upd", line: at, op, prefix: true, target: x };
      }
    }
    const x = postfix(primary());
    if ((is("++") || is("--")) && !nl[p]) {
      if (x.t !== "Id" && x.t !== "Mem") fail(`${val[p]} needs a variable or a property.`, at);
      return { t: "Upd", line: at, op: val[p++], prefix: false, target: x };
    }
    return x;
  };

  const callArgs = () => {
    /** @type {Node[]} */ const args = [];
    need("(");
    const was = noIn;
    noIn = false;
    while (!is(")")) {
      const at = line[p];
      if (eat("...")) args.push({ t: "Spread", line: at, x: assign() });
      else args.push(assign());
      if (!is(")")) need(",", " between arguments");
    }
    noIn = was;
    p++;
    if (args.length > 200) fail("A call can have at most 200 arguments; use a list.");
    return args;
  };

  /** Everything that can follow a value: .name, [key], (args), ?. @param {Node} x @param {boolean} [noCall] @returns {Node} */
  const postfix = (x, noCall = false) => {
    let optional = false;
    for (;;) {
      const at = line[p];
      let opt = false;
      if (is("?.")) {
        if (noCall) fail("?. cannot be used in new.");
        p++;
        opt = optional = true;
        if (type[p] === TEMPLATE && val[p].first) fail("Tagged template strings are not supported.");
        if (!is("(") && !is("[")) {
          x = chained(member(x, true, at), x);
          continue;
        }
      }
      if (is("(")) {
        if (noCall) return x;
        x = chained({ t: "Call", line: at, callee: x, args: callArgs(), opt }, x);
      } else if (is("[")) {
        p++;
        const was = noIn;
        noIn = false;
        const key = expression();
        noIn = was;
        need("]");
        const fixed = key.t === "Lit" && typeof key.v === "string" && !isDigit(key.v.charCodeAt(0));
        x = chained({ t: "Mem", line: at, obj: x, name: fixed ? key.v : null, key: fixed ? null : key, opt }, x);
      } else if (is(".")) {
        p++;
        x = chained(member(x, false, at), x);
      } else if (type[p] === TEMPLATE && val[p].first) return fail("Tagged template strings are not supported.");
      else return optional ? { t: "Chain", line: x.line, x } : x;
    }
  };
  /** @param {Node} obj @param {boolean} opt @param {number} at */
  const member = (obj, opt, at) => {
    if (type[p] !== NAME && type[p] !== KEYWORD && type[p] !== PRIVATE) fail(`Expected the name of a property but found ${show()}.`);
    return { t: "Mem", line: at, obj, name: val[p++], key: null, opt };
  };

  /** @returns {Node} */
  const primary = () => {
    const at = line[p];
    switch (type[p]) {
      case NUMBER: case STRING: return { t: "Lit", line: at, v: val[p++] };
      case NAME: return id();
      case TEMPLATE: {
        const texts = [val[p].text];
        /** @type {Node[]} */ const parts = [];
        const was = noIn;
        noIn = false;
        while (!val[p].last) {
          p++;
          parts.push(expression());
          if (type[p] !== TEMPLATE || val[p].first) fail(`Expected "}" to end the \${...} but found ${show()}.`);
          texts.push(val[p].text);
        }
        noIn = was;
        p++;
        return { t: "Tpl", line: at, texts, parts };
      }
      case PRIVATE: return fail("A #name can only follow a dot, as in this.#name.");
      case EOF: return fail("The code ends too early here.");
    }
    switch (val[p]) {
      case "(": {
        p++;
        const was = noIn;
        noIn = false;
        const x = expression();
        noIn = was;
        need(")");
        // Brackets end an a?.b chain and are never the target of a pattern.
        return x;
      }
      case "[": {
        p++;
        const was = noIn;
        noIn = false;
        /** @type {Node[]} */ const els = [];
        while (!is("]")) {
          const l = line[p];
          if (is(",")) {
            p++;
            els.push({ t: "Lit", line: l, v: undefined });
            continue;
          }
          if (eat("...")) els.push({ t: "Spread", line: l, x: assign() });
          else els.push(assign());
          if (!is("]")) need(",", " in this list");
        }
        noIn = was;
        p++;
        return { t: "Arr", line: at, els };
      }
      case "{": return object();
      case "function": return functionNode(false);
      case "class": return classNode(false);
      case "this": return p++, { t: "This", line: at };
      case "null": return p++, { t: "Lit", line: at, v: null };
      case "true": return p++, { t: "Lit", line: at, v: true };
      case "false": return p++, { t: "Lit", line: at, v: false };
      case "new": {
        p++;
        if (is(".")) fail("new.target is not supported.");
        const callee = is("new") ? deeper(primary) : postfix(primary(), true);
        return { t: "New", line: at, callee, args: is("(") ? callArgs() : [] };
      }
      case "super":
        p++;
        if (is("(")) return { t: "Super", line: at, args: callArgs() };
        if (eat(".")) {
          if (type[p] !== NAME && type[p] !== KEYWORD) fail(`Expected the name of a method but found ${show()}.`);
          return { t: "SuperMem", line: at, name: val[p++] };
        }
        return fail("super can only be used as super(...) or super.name.");
      case "/": case "/=": return fail("Regular expressions are not supported; use string methods such as includes, indexOf and split.");
      case "import": return fail("import is not supported; a brain is one file.");
      case "async": case "let": case "await": case "yield": return id();
    }
    return fail(`Did not expect ${show()} here.`);
  };

  const object = () => {
    const at = line[p++];
    const was = noIn;
    noIn = false;
    /** @type {Node[]} */ const props = [];
    while (!is("}")) {
      const l = line[p];
      if (eat("...")) props.push({ spread: assign(), line: l });
      else {
        const plain = isName();
        const word = type[p] === NAME || type[p] === KEYWORD ? val[p] : "";
        const ends = type[p + 1] === PUNCT && ["(", ":", ",", "}", "="].includes(val[p + 1]);
        if ((word === "get" || word === "set") && !ends) fail("Getters and setters are not supported; use ordinary methods.");
        if (word === "async" && !ends) fail("async is not supported.");
        if (is("*")) fail("Generator functions are not supported.");
        const { key, computed } = propertyName();
        if (is("(")) props.push({ key, computed, value: functionRest({ line: l, name: key ?? "" }), line: l });
        else if (eat(":")) {
          const value = assign();
          if (value.t === "Fn" || value.t === "Class") value.name ||= key ?? "";
          props.push({ key, computed, value, line: l });
        } else {
          if (!plain || computed) fail(`Expected ":" but found ${show()}.`);
          if (is("=")) fail(`Expected "," or "}" but found "=". Use ":" to give a property a value.`);
          props.push({ key, computed: null, value: { t: "Id", line: l, name: key }, line: l });
        }
      }
      if (!is("}")) need(",", " between properties");
    }
    noIn = was;
    p++;
    return { t: "Obj", line: at, props };
  };

  // ---- statements

  /** `var`, `let` or `const` and what follows, without the semicolon. @param {boolean} inFor */
  const declaration = (inFor) => {
    const at = line[p];
    const kind = val[p++];
    /** @type {Node[]} */ const decls = [];
    do {
      const l = line[p];
      const what = target(kind);
      const bare = inFor && (is("in") || (type[p] === NAME && val[p] === "of"));
      const init = eat("=") ? assign() : null;
      if (!init && !bare && (kind === "const" || what.t !== "Id")) fail(`This ${kind} needs a value.`, l);
      if (init && what.t === "Id" && (init.t === "Fn" || init.t === "Class")) init.name ||= what.name;
      decls.push({ target: what, init, line: l });
    } while (eat(","));
    return { t: "Var", line: at, kind, decls };
  };

  const block = () => {
    const at = line[p];
    need("{");
    /** @type {Node[]} */ const body = [];
    while (!is("}")) body.push(statement());
    p++;
    return { t: "Block", line: at, body };
  };
  /** The body of a loop, or a branch of an if. */
  const branch = () => {
    if (is("const") || is("class") || is("function") || (is("let") && isName(p + 1))) fail("Put { } around this declaration.");
    return statement();
  };
  const loopBody = () => {
    loops++, breakable++;
    const body = branch();
    loops--, breakable--;
    return body;
  };

  /** @returns {Node} */
  const statement = () => deeper(statementInner);
  /** @returns {Node} */
  const statementInner = () => {
    const at = line[p];
    if (type[p] === KEYWORD) {
      switch (val[p]) {
        case "let":
          if (!isName(p + 1) && !isAt(p + 1, "[") && !isAt(p + 1, "{")) break;
          // falls through
        case "var": case "const": {
          const d = declaration(false);
          semicolon();
          return d;
        }
        case "function": return { t: "FnDecl", line: at, fn: functionNode(true) };
        case "class": return { t: "ClassDecl", line: at, cls: classNode(true) };
        case "if": {
          // A long else-if ladder is read as a list, so that it does not count as nesting.
          /** @type {Node[]} */ const arms = [];
          let last = null;
          for (;;) {
            p++;
            need("(");
            const test = expression();
            need(")");
            arms.push({ test, body: branch() });
            if (!eat("else")) break;
            if (!is("if")) {
              last = branch();
              break;
            }
          }
          return { t: "If", line: at, arms, last };
        }
        case "while": {
          p++;
          need("(");
          const test = expression();
          need(")");
          return { t: "While", line: at, test, body: loopBody() };
        }
        case "do": {
          p++;
          const body = loopBody();
          if (!eat("while")) fail(`Expected "while" after the body of do but found ${show()}.`);
          need("(");
          const test = expression();
          need(")");
          eat(";");
          return { t: "Do", line: at, test, body };
        }
        case "for": return forLoop();
        case "return": {
          if (!fn.kind && fn.t === "Main") fail("return can only be used inside a function.");
          p++;
          const x = is(";") || is("}") || type[p] === EOF || nl[p] ? null : expression();
          semicolon();
          return { t: "Ret", line: at, x };
        }
        case "break": case "continue": {
          const word = val[p++];
          /** @type {string | null} */ let label = null;
          if (isName() && !nl[p]) {
            label = name();
            const found = labels.find((l) => l.name === label);
            if (!found) fail(`There is no label ${label} around this ${word}.`, at);
            else if (word === "continue" && !found.loop) fail(`The label ${label} is not on a loop.`, at);
          } else if (word === "break" ? !breakable : !loops) {
            fail(word === "break" ? "break can only be used inside a loop or a switch." : "continue can only be used inside a loop.", at);
          }
          semicolon();
          return { t: word === "break" ? "Brk" : "Cont", line: at, label };
        }
        case "throw": {
          p++;
          if (nl[p]) fail("throw needs a value on the same line.", at);
          const x = expression();
          semicolon();
          return { t: "Throw", line: at, x };
        }
        case "try": {
          p++;
          const body = block();
          let param = null, handler = null, last = null;
          if (eat("catch")) {
            if (eat("(")) {
              param = target("let");
              need(")");
            }
            handler = block();
          }
          if (eat("finally")) last = block();
          if (!handler && !last) fail("try needs a catch or a finally.", at);
          return { t: "Try", line: at, body, param, handler, last };
        }
        case "switch": {
          p++;
          need("(");
          const x = expression();
          need(")");
          need("{");
          /** @type {Node[]} */ const cases = [];
          breakable++;
          let hasDefault = false;
          while (!is("}")) {
            const l = line[p];
            let test = null;
            if (eat("case")) test = expression();
            else if (!eat("default")) fail(`Expected "case" or "default" but found ${show()}.`);
            else if (hasDefault) fail("A switch can have only one default.", l);
            else hasDefault = true;
            need(":");
            /** @type {Node[]} */ const body = [];
            while (!is("case") && !is("default") && !is("}")) body.push(statement());
            cases.push({ test, body, line: l });
          }
          breakable--;
          p++;
          return { t: "Switch", line: at, x, cases };
        }
        case "export": return fail("export is not supported; just define function turn(me, world, memory).");
        case "import": return fail("import is not supported; a brain is one file.");
        case "with": return fail("with is not supported.");
        case "debugger":
          p++;
          semicolon();
          return { t: "Block", line: at, body: [] };
        case "async":
          if (isAt(p + 1, "function")) fail("async functions are not supported.");
      }
    } else if (is("{")) return block();
    else if (eat(";")) return { t: "Block", line: at, body: [] };
    if (isName() && isAt(p + 1, ":")) {
      const label = name();
      p++;
      if (labels.some((l) => l.name === label)) fail(`The label ${label} is already used around here.`, at);
      labels.push({ name: label, loop: is("for") || is("while") || is("do") });
      const body = branch();
      labels.pop();
      return { t: "Label", line: at, label, body };
    }
    const x = expression();
    semicolon();
    return { t: "Expr", line: at, x };
  };

  const forLoop = () => {
    const at = line[p++];
    if (is("await")) fail("for await is not supported.");
    need("(");
    /** @type {Node} */ let init = null;
    noIn = true;
    if (is("var") || is("const") || (is("let") && (isName(p + 1) || isAt(p + 1, "[") || isAt(p + 1, "{")))) init = declaration(true);
    else if (patternAhead("of")) init = pattern(null);
    else if (!is(";")) init = expression();
    noIn = false;
    const of = type[p] === NAME && val[p] === "of";
    if (of || is("in")) {
      p++;
      if (init.t === "Var" ? init.decls.length !== 1 || init.decls[0].init : !["Id", "Mem", "PArr", "PObj"].includes(init.t)) {
        fail("The left side of this loop must be one variable without a value.", at);
      }
      const x = of ? assign() : expression();
      need(")");
      return { t: "Each", line: at, of, init, x, body: loopBody() };
    }
    need(";", " in this for loop");
    const test = is(";") ? null : expression();
    need(";", " in this for loop");
    const step = is(")") ? null : expression();
    need(")");
    return { t: "For", line: at, init, test, step, body: loopBody() };
  };

  /** @type {Node} */
  const main = { t: "Main", line: 1, name: "", arrow: false, kind: "", isStatic: false, params: [], body: [], value: null, vars: new Set() };
  fn = main;
  while (type[p] !== EOF) main.body.push(statement());
  return main;
}
