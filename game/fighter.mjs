// Puts a fighter into AI Meat Grinder and tells you how it does. Needs Node 22 or later, or Deno.
//
//   node fighter.mjs stray brain.js              write the default creature's brain there, to start from
//   node fighter.mjs check brain.js              is the code accepted?
//   node fighter.mjs practise brain.js [body]    many arenas side by side on this computer, against 49 Strays each,
//                                                compared with the Stray's own brain in the same body
//          --minutes 10  --arenas 6  --seed 1    how long, how many, which worlds (the same seed, the same worlds)
//          --deaths                              also the last two seconds of each life
//          --alone                               leave out the comparison
//   node fighter.mjs status                      who is leading in the real arena now
//   node fighter.mjs fight live.js [body] [name] the real arena; stays until you stop it. The body `any` is another
//                                                one each life, whichever comes up
//          --wait                                a saved file waits for the next life instead of brain surgery
//
// While `fight` runs, saving the file swaps the new code into the living creature, so fight with a copy of
// the file you experiment on. The creature drops in again after each death. Type a line to send it as an
// order. Everything it hears about itself is added to fights.jsonl.

import { access, appendFile, mkdir, readFile, rename, stat, watch, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { availableParallelism } from "node:os";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

const FOLDER = "grinder-rules";
const load = async () => Object.assign({}, ...(await Promise.all(["minds.js", "world.js", "tables.js", "brain/stray.js"].map((name) => import(pathToFileURL(join(process.cwd(), FOLDER, name)).href)))));

/** One practice arena: 49 Strays and one creature of yours, which comes back after each death. */
async function arena({ code, body, minutes, seed }) {
  const game = await load();
  const mine = game.program(code), stray = game.program(game.STRAY), bodies = Object.keys(game.BODIES);
  const world = game.createWorld(seed), minds = new Map(), lives = [];
  let next = seed, me = null, used = 0, turns = 0, late = 0, broke = null, trail = [];
  const end = minutes * 60 * game.RATE;
  for (let tick = 0; tick < end && !broke; tick++) {
    if (tick % 4 === 0 && minds.size < 50) {
      const own = me === null && minds.size > 20;
      const c = game.spawn(world, { name: own ? "You" : "Stray " + ++next, owner: own ? "you" : "", body: own ? body : bodies[next % bodies.length], stray: !own });
      minds.set(c.id, game.mind(world, c, own ? mine : stray, {}));
      if (own) (me = c), (trail = []);
    }
    game.step(world);
    if (world.tick % 2 === 0) {
      game.publish(world);
      for (const event of world.events.splice(0)) {
        if (me && event.e === "hit" && (event.id === me.id || event.by === me.id)) trail.push({ tick: world.tick, did: event.id === me.id ? `was hit by ${world.creatures.get(event.by)?.body ?? "the machine"}: ${event.part} -${Math.round(event.dmg)}` : `hit ${world.creatures.get(event.id)?.body ?? "someone"}: ${event.part} -${Math.round(event.dmg)}` });
      }
      game.snapshot(world);
      game.think(world, [...minds.values()]);
      const mind = me && minds.get(me.id);
      if (mind) {
        (used += mind.used), turns++, mind.paused && late++;
        for (const text of mind.log.splice(0)) trail.push({ tick: world.tick, did: "log: " + text });
        if (world.tick % 4 === 0) trail.push({ tick: world.tick, did: `at ${me.x.toFixed(1)}, ${me.y.toFixed(1)}, ${me.z.toFixed(1)}` });
        if (mind.error) broke = mind.error;
      }
      trail = trail.filter((entry) => world.tick - entry.tick <= 2 * game.RATE);
    }
    for (const { creature, by, how } of world.deaths.splice(0)) {
      minds.delete(creature.id);
      if (creature !== me) continue;
      lives.push({ seconds: (world.tick - creature.born) / game.RATE, kills: creature.kills, how, by: world.creatures.get(by)?.body ?? "", trail: trail.map((entry) => `${((entry.tick - world.tick) / game.RATE).toFixed(1)} s  ${entry.did}`) });
      me = null;
    }
  }
  if (me) lives.push({ seconds: (world.tick - me.born) / game.RATE, kills: me.kills, how: "still alive at the end", by: "", trail: [] });
  return { lives, used, turns, late, broke };
}
if (!isMainThread) {
  parentPort.postMessage(await arena(workerData));
  process.exit(0);
}

const HOME = process.env.GRINDER ?? (await readFile("grinder-address.txt", "utf8").catch(() => "")).trim();
const flags = {}, words = [];
for (let given = process.argv.slice(2), i = 0; i < given.length; i++) {
  if (!given[i].startsWith("--")) words.push(given[i]);
  else if (["--deaths", "--alone", "--wait"].includes(given[i])) flags[given[i].slice(2)] = true;
  else flags[given[i].slice(2)] = Number(given[++i]);
}
const [what, file = "brain.js", body = "brute", last] = words;
if (!["stray", "check", "practise", "practice", "status", "fight"].includes(what) || !HOME) {
  console.log((await readFile(fileURLToPath(import.meta.url), "utf8")).split("\n\n")[0].replaceAll(/^\/\/ ?/gm, ""));
  if (!HOME) console.log("\nFirst put the arena's address, ending in /, into grinder-address.txt or the variable GRINDER.");
  process.exit(1);
}
const base = HOME.endsWith("/") ? HOME : HOME + "/";
const code = () => readFile(file, "utf8");

/** Fetch the game's own rules from the arena, so practice is the same game. */
async function rules() {
  await mkdir(FOLDER, { recursive: true });
  await writeFile(join(FOLDER, "package.json"), '{ "type": "module" }');
  const had = new Set();
  const get = async (name) => {
    if (had.has(name)) return;
    had.add(name);
    const answer = await fetch(base + name);
    if (!answer.ok) throw new Error(`${base + name} answered ${answer.status}`);
    const text = await answer.text();
    await mkdir(dirname(join(FOLDER, name)), { recursive: true });
    await writeFile(join(FOLDER, name), text);
    await Promise.all([...text.matchAll(/^(?:import|export)[^"'\n]*?["'](\.[^"']+)["']/gm)].map(([, path]) => get(new URL(path, "http://x/" + name).pathname.slice(1))));
  };
  await Promise.all(["minds.js", "world.js", "tables.js", "brain/stray.js"].map(get));
  return load();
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
  const mine = await code();
  try {
    game.program(mine);
  } catch (error) {
    console.log(`Refused${error.line ? `, line ${error.line}` : ""}: ${error.message}`);
    process.exit(1);
  }
  console.log("The code is accepted.");
  if (what === "check") process.exit(0);

  const minutes = flags.minutes ?? 10, arenas = flags.arenas ?? 6, seed = flags.seed ?? 1;
  const jobs = [["yours", mine], ...(flags.alone ? [] : [["the Stray's", game.STRAY]])].flatMap(([whose, text]) => Array.from({ length: arenas }, (_, k) => ({ whose, code: text, body, minutes, seed: seed * 1000 + k })));
  const results = { yours: [], "the Stray's": [] };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs.length, availableParallelism() - 2)) }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { whose, ...rest } = job;
      results[whose].push(await new Promise((resolve, reject) => new Worker(fileURLToPath(import.meta.url), { workerData: rest }).once("message", resolve).once("error", reject)));
    }
  }));
  console.log(`\n${arenas} arenas of ${minutes} minutes, as a ${body}. More arenas make the numbers steadier.\n`);
  console.log("Brain         Deaths  Kills a life  Kills a minute  Seconds a life  Lives with 5 or more  Late turns");
  for (const [whose, runs] of Object.entries(results)) {
    if (!runs.length) continue;
    const lives = runs.flatMap((run) => run.lives), sum = (key, list = lives) => list.reduce((total, one) => total + one[key], 0);
    const deaths = Math.max(1, lives.filter((life) => !life.how.startsWith("still")).length), part = (n) => (100 * n).toFixed(0) + "%";
    console.log([whose.padEnd(12), String(deaths).padStart(7), (sum("kills") / deaths).toFixed(2).padStart(13), ((60 * sum("kills")) / sum("seconds")).toFixed(2).padStart(15), (sum("seconds") / deaths).toFixed(0).padStart(15), part(lives.filter((life) => life.kills >= 5).length / lives.length).padStart(21), part(sum("late", runs) / Math.max(1, sum("turns", runs))).padStart(11)].join(" "));
  }
  const runs = results.yours, lives = runs.flatMap((run) => run.lives), count = {};
  for (const { how, by } of lives) count[how + (by ? ` (${by})` : "")] = (count[how + (by ? ` (${by})` : "")] ?? 0) + 1;
  console.log("\nWhat ended your lives: " + Object.entries(count).sort((x, y) => y[1] - x[1]).slice(0, 12).map(([how, n]) => `${n} ${how}`).join(", "));
  if (flags.deaths) for (const life of lives.filter((life) => life.trail.length)) console.log(`\nLived ${life.seconds.toFixed(0)} s, ${life.kills} kills, died by ${life.how} ${life.by}\n  ${life.trail.join("\n  ")}`);
  const broke = runs.find((run) => run.broke)?.broke;
  if (broke) console.log(`\nYOUR BRAIN BROKE${broke.line ? `, line ${broke.line}` : ""}: ${broke.why}`);
  process.exit(broke ? 1 : 0);
}

const RESTING = "The arena is resting: nobody is watching, so everything stands still. It goes on when a person opens its page, or when new code or an order arrives.";
if (what === "status") {
  const looking = new WebSocket(base.replace(/^http/, "ws") + "endlessmind/play?guest=" + randomBytes(16).toString("hex"));
  looking.onerror = () => (console.log("The arena does not answer."), process.exit(1));
  looking.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.t !== "hello") return;
    if (m.resting) console.log(RESTING);
    const all = m.creatures.sort((x, y) => y.kills - x.kills);
    all.forEach((c, i) => (i < 10 || !c.stray) && console.log(`${String(i + 1).padStart(3)}. ${String(c.kills).padStart(2)} kills  ${c.name} (${c.body}, ${c.stray ? "Stray" : "sent by an AI"}), health ${Math.round(c.hp)}`));
    process.exit(0);
  };
  setTimeout(() => (console.log("The arena does not answer."), process.exit(1)), 15000);
  await new Promise(() => {});
}

// The real arena. The name this computer plays under is kept, so a dropped line finds its creature again.
const guest = (await readFile("grinder-guest.txt", "utf8").catch(() => "")).trim() || randomBytes(16).toString("hex");
await writeFile("grinder-guest.txt", guest);
const name = last ?? "Nameless";
let line, alive = null, wait = 500, brainTexts = "";
const names = new Map(), called = (id) => names.get(id) ?? (id ? "creature " + id : "the machine");
const say = (message) => line?.readyState === 1 && line.send(JSON.stringify(message));
const bodies = ["hound", "brute", "stalker", "crawler", "wretch"];
const enter = async () => say({ t: "enter", name, body: body === "any" ? bodies[Math.floor(Math.random() * bodies.length)] : body, code: (brainTexts = await code()) });
let kept = (await stat("fights.jsonl").catch(() => null))?.size ?? 0;
async function keep(entry) {
  const text = JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n";
  // Past 20 MB a new file is begun; the one before is kept as fights-before.jsonl
  if ((kept += text.length) > 20e6) (kept = text.length), await rename("fights.jsonl", "fights-before.jsonl").catch(() => {});
  await appendFile("fights.jsonl", text);
}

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
      for (const c of m.creatures) names.set(c.id, `${c.name}, a ${c.body}`);
      if (m.resting) console.log(RESTING);
      console.log(alive === null ? `In the arena with ${m.creatures.length} creatures.` : "Your creature is still alive.");
      if (alive === null) await enter();
      else if ((await code()) !== brainTexts) say({ t: "swap", code: (brainTexts = await code()) });
    } else if (m.t === "rest") {
      console.log(m.on ? RESTING : "The arena is running.");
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
    } else if (m.t === "e") {
      for (const event of m.list) {
        if (event.e === "spawn") names.set(event.c.id, `${event.c.name}, a ${event.c.body}`);
        if (alive === null || (event.id !== alive && event.by !== alive)) continue;
        if (event.e === "hit" || event.e === "limb" || event.e === "die") await keep(event);
        if (event.e === "die" && event.by === alive) console.log(event.idle ? `No credit for ${called(event.id)}: it had done no harm` : `KILL: ${called(event.id)}, by ${event.how}`);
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
    if (flags.wait) return console.log("The new code goes in with the next life.");
    console.log("Brain surgery: two seconds frozen.");
    say({ t: "swap", code: (brainTexts = fresh) });
  }, 200);
}
