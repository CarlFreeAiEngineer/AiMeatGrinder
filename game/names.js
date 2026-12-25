// Names for Strays, made from two halves so that fifty at once are seldom alike.

import { pick } from "./random.js";

const FIRST = ["Gristle", "Sump", "Tin", "Rust", "Candle", "Mudlark", "Hinge", "Tallow", "Soot", "Bile", "Splint", "Gutter", "Ash", "Cog", "Rind", "Thimble", "Marl", "Clinker", "Scab", "Dross", "Offcut", "Grommet", "Suet", "Knuckle", "Vinegar", "Lint", "Cinder", "Pickle", "Spindle", "Dregs"];
const LAST = ["Widow", "Jack", "Annie", "Mother", "Boy", "Uncle", "Priest", "Bride", "Tooth", "Hands", "Walker", "Orphan", "Clerk", "Dancer", "Eater", "Saint", "Lodger", "Butcher", "Whistler", "Twin", "Nurse", "Sleeper", "Collector", "Guest"];

/** @param {() => number} rand */
export const strayName = (rand) => `${pick(rand, FIRST)} ${pick(rand, LAST)}`;
