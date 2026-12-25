// Puts a fighter into AI Meat Grinder and tells you how it does. Needs Node 22 or later, or Deno.
//
//   node fighter.mjs stray brain.js                       write the default creature's brain there, to start from
//   node fighter.mjs check brain.js                       is the code accepted?
//   node fighter.mjs practise brain.js [body] [minutes]   lives and dies against 49 Strays on this computer, fast
//   node fighter.mjs fight brain.js [body] [name]         the real arena; stays until you stop it
//
// While `fight` runs, saving brain.js swaps the new code into the living creature, and it drops in again
// after each death. Type a line to send it as an order. Everything it hears is added to fights.jsonl.

import { access, appendFile, mkdir, readFile, watch, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const HOME = process.env.GRINDER ?? (await readFile("grinder-address.txt", "utf8").catch(() => "")).trim();
const [what, file = "brain.js", body = "wretch", last] = process.argv.slice(2);
if (!["stray", "check", "practise", "practice", "fight"].includes(what) || !HOME) {
  console.log("Usage: node fighter.mjs stray|check|practise|fight brain.js [hound|brute|stalker|crawler|wretch] [name or minutes]");
  if (!HOME) console.log("First put the arena's address, ending in /, into grinder-address.txt or the variable GRINDER.");
  process.exit(1);
}
const base = HOME.endsWith("/") ? HOME : HOME + "/";
const code = () => readFile(file, "utf8");

/** The game's own rules, fetched from the arena, so practice is the same game. */
async function rules() {
  const folder = "grinder-rules";
  await writeFile(await mkdir(folder, { recursive: true }).then(() => join(folder, "package.json")), '{ "type": "module" }');
  const wanted = ["minds.js", "world.js", "brain/stray.js", "names.js"], had = new Set();
  while (wanted.length) {
    const name = wanted.pop();
    if (had.has(name)) continue;
    had.add(name);
    const answer = await fetch(base + name);
    if (!answer.ok) throw new Error(`${base + name} answered ${answer.status}`);
    const text = await answer.text();
    await mkdir(dirname(join(folder, name)), { recursive: true });
    await writeFile(join(folder, name), text);
    for (const [, path] of text.matchAll(/^(?:import|export)[^"'\n]*?["'](\.[^"']+)["']/gm)) wanted.push(new URL(path, "http://x/" + name).pathname.slice(1));
  }
  const load = (name) => import(pathToFileURL(join(process.cwd(), folder, name)).href);
  return { ...(await load("minds.js")), ...(await load("world.js")), ...(await load("tables.js")), ...(await load("brain/stray.js")) };
}

if (what === "stray") {
  if (await access(file).then(() => true, () => false)) {
    console.log(`${file} already exists; give another name.`);
    process.exit(1);
  }
  await writeFile(file, (await rules()).STRAY);
  console.log(`The Stray's brain is in ${file}.`);
  process.exit(0);
}

if (what === "check" || what.startsWith("practi")) {
  const game = await rules();
  let mine;
  try {
    mine = game.program(await code());
  } catch (error) {
    console.log(`Refused${error.line ? `, line ${error.line}` : ""}: ${error.message}`);
    process.exit(1);
  }
  console.log("The code is accepted.");
  if (what === "check") process.exit(0);

  const stray = game.program(game.STRAY), bodies = Object.keys(game.BODIES), seed = Math.floor(Math.random() * 1e9);
  const world = game.createWorld(seed), minds = new Map(), lives = [];
  let next = 0, me = null, used = 0, turns = 0, late = 0, broke = null;
  const add = (own) => {
    const creature = game.spawn(world, { name: own ? "You" : "Stray " + ++next, owner: own ? "you" : "", body: own ? body : bodies[next % bodies.length], stray: !own });
    minds.set(creature.id, game.mind(world, creature, own ? mine : stray, {}));
    if (own) me = creature.id;
  };
  for (let tick = 0; tick < Number(last ?? 10) * 60 * game.RATE && !broke; tick++) {
    if (tick % 4 === 0 && minds.size < 50) add(me === null && minds.size > 20);
    game.step(world);
    if (world.tick % 2 === 0) {
      game.publish(world);
      world.events.length = 0;
      game.snapshot(world);
      game.think(world, [...minds.values()]);
      const mind = minds.get(me);
      if (mind) (used += mind.used, turns++, mind.paused && late++, mind.error && (broke = mind.error));
    }
    for (const { creature, by, how } of world.deaths.splice(0)) {
      minds.delete(creature.id);
      if (creature.id !== me) continue;
      me = null;
      const life = { seconds: Math.round((world.tick - creature.born) / game.RATE), kills: creature.kills, how, by: world.creatures.get(by)?.body ?? "nobody" };
      lives.push(life);
      console.log(`Lived ${life.seconds} s, ${life.kills} kills, died by ${how} (${life.by})`);
    }
  }
  if (broke) console.log("Your brain broke:", broke);
  const total = (key) => lives.reduce((sum, life) => sum + life[key], 0);
  if (lives.length) console.log(`${lives.length} lives: ${(total("seconds") / lives.length).toFixed(0)} s and ${(total("kills") / lives.length).toFixed(2)} kills on average. A Stray averages about 74 s and 0.8 kills.`);
  console.log(`Steps: ${Math.round(used / Math.max(1, turns))} a turn on average, ${late} of ${turns} turns unfinished.`);
  process.exit(broke ? 1 : 0);
}

// The real arena. The name this computer plays under is kept, so a dropped line finds its creature again.
const guest = (await readFile("grinder-guest.txt", "utf8").catch(() => "")).trim() || randomBytes(16).toString("hex");
await writeFile("grinder-guest.txt", guest);
const name = last ?? "Nameless";
let line, alive = null, wait = 500, brainTexts = "";
const say = (message) => line?.readyState === 1 && line.send(JSON.stringify(message));
const enter = async () => say({ t: "enter", name, body, code: (brainTexts = await code()) });
const keep = (entry) => appendFile("fights.jsonl", JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");

function connect() {
  line = new WebSocket(base.replace(/^http/, "ws") + "endlessmind/play?guest=" + guest);
  line.onopen = () => (wait = 500);
  line.onerror = () => {};
  line.onclose = () => setTimeout(connect, (wait = Math.min(wait * 2, 15000)));
  line.onmessage = async ({ data }) => {
    if (data === "pong") return;
    const m = JSON.parse(data);
    if (m.t === "hello") {
      alive = m.you;
      console.log(alive === null ? `In the arena with ${m.creatures.length} creatures.` : "Your creature is still alive.");
      if (alive === null) await enter();
      else if ((await code()) !== brainTexts) say({ t: "swap", code: (brainTexts = await code()) });
    } else if (m.t === "refused") {
      console.log(`Refused${m.line ? `, line ${m.line}` : ""}: ${m.why}`);
      if (alive === null && !m.line) setTimeout(enter, 3000);
    } else if (m.t === "mine") {
      if (alive === null) console.log("Your creature is in.");
      alive = m.id;
      for (const text of m.log ?? []) console.log("  log:", text);
      if (m.error) console.log(`BROKEN BRAIN${m.error.line ? `, line ${m.error.line}` : ""}: ${m.error.why}. Fix ${file} and save it.`);
      if (m.log?.length || m.error) await keep(m);
    } else if (m.t === "dead") {
      alive = null;
      console.log(`DEAD by ${m.how}${m.byName ? ` (${m.byName})` : ""}: ${m.kills} kills, ${Math.round(m.ticks / 20)} s.`);
      await keep(m);
      setTimeout(enter, 3000);
    } else if (m.t === "e" && alive !== null) {
      for (const event of m.list) {
        if (event.id !== alive && event.by !== alive) continue;
        if (event.e === "hit" || event.e === "limb" || event.e === "die") await keep(event);
        if (event.e === "die" && event.by === alive) console.log(`KILL: ${event.id} by ${event.how}`);
        if (event.e === "limb" && event.id === alive) console.log(`You lost: ${event.part}`);
      }
    }
  };
}
connect();
setInterval(() => line?.readyState === 1 && line.send("ping"), 15000);
createInterface({ input: process.stdin }).on("line", (text) => text.trim() && say({ t: "order", text: text.trim().slice(0, 120) }));
let soon;
for await (const _ of watch(file)) {
  clearTimeout(soon);
  soon = setTimeout(async () => {
    const fresh = await code();
    if (!fresh.trim() || fresh === brainTexts) return;
    if (alive === null) return enter();
    console.log("Brain surgery: two seconds frozen.");
    say({ t: "swap", code: (brainTexts = fresh) });
  }, 200);
}
