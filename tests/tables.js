// The tables of specs/WORLD.md, made from the game's own numbers. world_test.js checks that the page
// holds them; after changing game/tables.js, run `deno run -A tests/tables.js` to bring the page up to date.

import { BODIES, WEAPONS } from "../game/tables.js";

/** @param {string[]} head @param {(string | number)[][]} rows */
function table(head, rows) {
  const all = [head, ...rows.map((row) => row.map(String))];
  const wide = head.map((_, i) => Math.max(...all.map((row) => row[i].length)));
  const line = (/** @type {string[]} */ row) => "| " + row.map((cell, i) => cell.padEnd(wide[i])).join(" | ") + " |";
  return [line(head), "| " + wide.map((n) => "-".repeat(n)).join(" | ") + " |", ...all.slice(1).map(line)].join("\n");
}
/** @param {number} ticks */
const seconds = (ticks) => Math.round((ticks / 20) * 100) / 100;
/** @param {import("../game/tables.js").Attack} a */
const reach = (a) => (a.reach !== undefined ? a.reach : a.range);

export const tables = [
  table(
    ["Body", "Radius", "Height", "Speed", "Turn", "Head", "Body", "Each arm", "Each leg", "Legs", "Run cost", "Pull felt"],
    Object.entries(BODIES).map(([name, b]) => [name, b.radius, b.height, b.speed, b.turn, b.head, b.body, b.arm || "-", b.leg, b.legs, b.move, b.grip]),
  ),
  table(
    ["Body", "Call", "Name", "Damage", "Every", "Wind-up", "Reach", "Half arc", "Push", "Energy"],
    Object.entries(BODIES).flatMap(([name, b]) =>
      /** @type {const} */ (["main", "off", "bite"]).map((slot) => {
        const a = b[slot];
        return [name, slot, a.how, a.dmg, seconds(a.cool), seconds(a.wind), reach(a) ?? "", a.arc ?? "-", a.knock, a.energy];
      })
    ),
  ),
  table(
    ["Weapon", "Damage", "Every", "Wind-up", "Reach", "Spread", "Push", "Energy", "Full"],
    Object.entries(WEAPONS).map(([name, a]) => [name, a.pellets ? `${a.pellets} x ${a.dmg}` : a.dmg, seconds(a.cool), seconds(a.wind), reach(a) ?? "", a.spread ?? "-", a.knock, a.energy, a.ammo ?? "-"]),
  ),
];

/** The page with these tables in place of the ones it has. @param {string} page */
export function fill(page) {
  for (const made of tables) {
    const key = made.split("|").slice(1, 4).map((cell) => cell.trim()).join();
    page = page.replace(/(^\|.*\n)+/gm, (old) => (old.split("|").slice(1, 4).map((cell) => cell.trim()).join() === key ? made + "\n" : old));
  }
  return page;
}

if (import.meta.main) {
  const file = new URL("../specs/WORLD.md", import.meta.url);
  await Deno.writeTextFile(file, fill(await Deno.readTextFile(file)));
}
