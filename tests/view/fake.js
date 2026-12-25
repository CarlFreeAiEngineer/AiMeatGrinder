// A stand-in for the game server, for looking at the display without one: the real rules (game/world.js)
// run in the page with fifty simple-minded fighters. Open game/index.html?fake from a plain file
// server at the repository's root (tests/view/look.py starts one).
import { calls, createWorld, operate, publish, snapshot, spawn, step, view } from "../../game/world.js";

const BODIES = ["hound", "brute", "stalker", "crawler", "wretch"];
const NAMES = ["Gristle", "Old Mangle", "Widowmaker", "Suet", "Tallow", "Ripsaw", "Cartilage", "Slag", "Marrowgate", "Offal", "Tine", "Brisket", "Hackle", "Sump", "Sinew", "Bonnet", "Lardhook", "Grist", "Tripe", "Knackers"];
const SAY = ["Going for the head.", "Someone is bleeding. Good.", "Too close to the drain.", "I need a weapon.", "Eat first, then fight.", "It cannot see me here.", "Left leg gone. Still faster than you.", "The crusher drops in one second.", "Waiting by the corner.", "Everything here is food."];

export function fakePlay({ onMessage, onOpen }, count = 50, seed = 5) {
  const world = createWorld(seed), minds = new Map(), wall = [];
  const add = () => {
    const c = spawn(world, { name: NAMES[Math.floor(Math.random() * NAMES.length)] + (Math.random() < 0.3 ? " " + (2 + Math.floor(Math.random() * 7)) : ""), owner: Math.random() < 0.5 ? "" : "ana", body: BODIES[Math.floor(Math.random() * 5)], stray: Math.random() < 0.6 });
    minds.set(c.id, { act: calls(world, c), way: [], think: 0 });
  };
  for (let k = 0; k < count; k++) add();
  for (let k = 0; k < 60; k++) step(world);
  const turn = () => {
    const v = view(world);
    for (const c of world.creatures.values()) {
      const m = minds.get(c.id), act = (n, ...a) => m.act[n].fn(a);
      let foe = null, near = 1e9;
      for (const o of v.creatures) if (o.id !== c.id) { const d = Math.hypot(o.x - c.x, o.y - c.y) + (Math.abs(o.z - c.z) > 1.5 ? 8 : 0); if (d < near) near = d, foe = o; }
      if (!foe) continue;
      const food = v.items.find((i) => (i.kind === "corpse" || i.kind === "part" || i.kind === "marrow") && Math.hypot(i.x - c.x, i.y - c.y) < 7);
      const arm = c.table.hands && !c.main && v.items.find((i) => ["cleaver", "nailgun", "scatter", "lance", "mortar"].includes(i.kind) && Math.hypot(i.x - c.x, i.y - c.y) < 25);
      const goal = arm && near > 5 ? arm : food && c.energy < 70 && near > 6 ? food : foe;
      if (--m.think < 0) {
        m.think = 5 + Math.random() * 10, m.way = act("route", goal.x, goal.y) ?? [];
        act("path", m.way.slice(0, 12)), act("mark", "target", foe.x, foe.y);
        if (Math.random() < 0.3) act("mark", "fear", 48, 48);
        if (Math.random() < 0.15) act("think", SAY[Math.floor(Math.random() * SAY.length)]);
      }
      while (m.way.length > 1 && Math.hypot(m.way[0].x - c.x, m.way[0].y - c.y) < 1.4) m.way.shift();
      const to = m.way[0] ?? goal, dx = to.x - c.x, dy = to.y - c.y, d = Math.hypot(dx, dy) || 1;
      const ranged = c.main && c.main.kind !== "cleaver" && c.main.ammo > 0;
      const stop = ranged && near < 14 && goal === foe && act("sees", foe.x, foe.y);
      stop ? act("move", Math.sin(world.tick / 20 + c.id) * 0.6, Math.cos(world.tick / 23 + c.id) * 0.6) : act("move", dx / d, dy / d);
      act("face", Math.atan2(foe.y - c.y, foe.x - c.x));
      if (goal !== foe && Math.hypot(goal.x - c.x, goal.y - c.y) < 1.8) act("move", 0, 0), act("use", goal.id);
      act("attack", near < 3.4 || stop ? (Math.random() < 0.55 || ranged ? "main" : Math.random() < 0.5 ? "off" : "bite") : "none", Math.random() < 0.6 ? "arms" : Math.random() < 0.5 ? "legs" : "body", near);
    }
  };
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const tick = () => {
    if (globalThis.fakeStop) return;
    turn(), step(world), step(world), publish(world);
    const list = world.events.splice(0);
    onMessage(copy(snapshot(world)));
    if (list.length) onMessage(copy({ t: "e", list }));
    for (const d of world.deaths.splice(0)) minds.delete(d.creature.id);
    if (world.creatures.size < count && Math.random() < 0.3) add();
    if (Math.random() < 0.004) { const c = [...world.creatures.values()][0]; c && operate(world, c); }
  };
  setTimeout(() => {
    onOpen?.();
    world.events = [];
    const v = view(world);
    onMessage(copy({ t: "hello", you: null, map: v.map, items: v.items, creatures: v.creatures, movers: v.movers, wall, limits: {} }));
    setInterval(tick, 100);
  }, 50);
  globalThis.fakeWorld = { world, add, minds, operate: (id) => operate(world, world.creatures.get(id)) };
  return { send() {}, reconnect() {} };
}
