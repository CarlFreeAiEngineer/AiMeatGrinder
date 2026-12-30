// Names for Strays, made from two halves so that fifty at once are seldom alike.

import { pick } from "./random.js";

const FIRST = ["Gristle", "Sump", "Tin", "Rust", "Candle", "Mudlark", "Hinge", "Tallow", "Soot", "Bile", "Splint", "Gutter", "Ash", "Cog", "Rind", "Thimble", "Marl", "Clinker", "Scab", "Dross", "Offcut", "Grommet", "Suet", "Knuckle", "Vinegar", "Lint", "Cinder", "Brine", "Spindle", "Dregs"];
const LAST = ["Widow", "Jack", "Annie", "Mother", "Boy", "Uncle", "Priest", "Bride", "Tooth", "Hands", "Walker", "Orphan", "Clerk", "Dancer", "Eater", "Saint", "Lodger", "Butcher", "Whistler", "Twin", "Nurse", "Sleeper", "Collector", "Guest"];

// Names for people who play, cheerful ones, so that nobody takes them for a Stray. They may choose another.
const MOOD = ["Brave", "Sleepy", "Sudden", "Polite", "Mighty", "Wobbly", "Lucky", "Grumpy", "Dapper", "Fearless", "Humble", "Jolly", "Nimble", "Stubborn", "Dizzy", "Gallant", "Peckish", "Rowdy", "Velvet", "Zesty"];
const FOOD = ["Biscuit", "Pickle", "Noodle", "Waffle", "Muffin", "Turnip", "Pretzel", "Dumpling", "Radish", "Crumpet", "Pancake", "Olive", "Walnut", "Pudding", "Mango", "Parsnip", "Bagel", "Truffle", "Nugget", "Sprout"];

/** @param {() => number} rand */
export const personName = (rand) => `${pick(rand, MOOD)} ${pick(rand, FOOD)}`;

/** @param {() => number} rand */
export const strayName = (rand) => `${pick(rand, FIRST)} ${pick(rand, LAST)}`;
