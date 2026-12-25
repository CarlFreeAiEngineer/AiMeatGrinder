// The machine's instructions. Each is four whole numbers: the instruction, then A, B and C. An operand is a register of
// the running function, or, where marked RK, a register or (if negative) ~index of a constant.
// vm.js uses the numbers directly, because the host is much faster when it sees plain numbers there; tests/vm_test.js
// checks that both agree.

export const NAMES = [
  "MOVE", // A = C(RK)
  "LOADG", // A = global B, named by constant C
  "STOREG", // global B = A(RK)
  "LOADU", // A = held variable B of this function, named C
  "STOREU", // held variable B = A(RK)
  "LOADC", // A = the variable in the cell in register B, named C
  "STOREC", // the variable in the cell in B = A(RK)
  "NEWCELL", // A = a new cell without a value
  "BOX", // A = a new cell holding A
  "COPYCELL", // A = a new cell holding the same value
  "LOADF", // A = the call given by the host, number B; C is 1 if a missing one is just undefined
  "LOADTHIS", // A = this
  "LOADSELF", // A = the running function
  "UNDEF", // registers A to A+B-1 = undefined
  "ADD", "SUB", "MUL", "DIV", "MOD", "POW", "BAND", "BOR", "BXOR", "SHL", "SHR", "USHR", // A = B op C(RK)
  "EQ", "NE", "LEQ", "LNE", "LT", "LE", "GT", "GE", // A = B op C(RK), a boolean; LEQ and LNE are == and !=
  "IN", "INSTOF", // A = B op C
  "NEG", "POS", "BNOT", "NOT", "TYPEOF", // A = op B
  "INC", // A = B as a number, plus the plain number C
  "GETP", // A = B.name C
  "SETP", // A.name B = C(RK)
  "GETLEN", // A = B.length
  "GETI", // A = B[C(RK)]
  "SETI", // A[B(RK)] = C(RK)
  "DELP", // A = delete B[C(RK)]
  "ARR", // A = a list of the C registers from B
  "APPEND", // add the C registers from B to the list A
  "SPREADTO", // add everything in B to the list A
  "OBJ", // A = an object with the names in literal C and values from register B on
  "SPREADOBJ", // copy the properties of B into A
  "TPL", // A = the C registers from B, joined as text
  "NEWFN", // A = a function made from info B
  "CLASS", // A = a class made from info B with parent C (or -1)
  "GETSUPER", // A = the method named C of the parent of the object in B
  "CALL", // A = call; B is F + 65536 * number of arguments; function in F, arguments from F+2
  "CALLT", // the same, with `this` in F+1
  "CALLM", // the same: calls the method named C of the object in F+1
  "CALLV", // A = call the function in B, `this` in B+1, with the list in B+2
  "NEW", "NEWV", // like CALL and CALLV, for new
  "SUPER", "SUPERV", // like CALLT and CALLV, for super(...)
  "RET", // return A(RK)
  "RETU", // return undefined
  "THROW", // throw A
  "RETHROW", // throw A again, keeping the line of the first throw
  "WALK", // A = something that walks over B, for NEXT
  "KEYS", // A = a list of the names in B, for for-in
  "LIST", // A = B if it is a list, else a list of the first C things in it (all if C is -1)
  "REST", // A = the list B from C on
  "OBJREST", // A = a copy of the object B without the names in literal C
  "MATH1", // A = Math function B of register C
  "MATH2", // A = Math function (B >> 16) of register (B & 65535) and C(RK)
  "HOFNEXT", // go on with the built-in that is calling the brain's function (map, sort...); jump to C to call it
  // Jumps: the target is C.
  "NEXT", // if the walk B has more, A = the next thing and jump
  "JMP", "JT", "JF", "JNULL", "JNUNDEF", // always; if A is true, false, null or undefined, not undefined
  "JEQ", "JNE", "JLT", "JNLT", "JLE", "JNLE", "JGT", "JNGT", "JGE", "JNGE", // if A op B(RK)
];

/** The number of each instruction. @type {Record<string, number>} */
export const OP = Object.fromEntries(NAMES.map((n, i) => [n, i]));
