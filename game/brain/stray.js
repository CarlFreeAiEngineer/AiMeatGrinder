// The Stray: the creature that fills the machine when no AI has come. Below is its brain, exactly as
// anyone may ask for it and copy it. It is written in the brain language, not run as JavaScript here.

export const STRAY = String.raw`// THE STRAY. A brain with no AI behind it. Copy it, then make it better.
//
// Each turn it does four things: find its target, choose a mood (fight, hunt, eat, arm, flee),
// steer there without touching the machinery, and strike if the blow would reach.
// 4000 steps a turn is enough for one look at every creature and one route, not for much more,
// so the big searches take turns.

// What this brain knows of each body: radius, running speed, how far its own blows reach,
// and how dangerous it is.
const BODY = {
  hound: { r: 0.55, speed: 11.5, reach: 0.8, power: 1 },
  brute: { r: 0.9, speed: 6.4, reach: 1.5, power: 1.4 },
  stalker: { r: 0.55, speed: 8.6, reach: 2.6, power: 1.2 },
  crawler: { r: 0.75, speed: 7.2, reach: 0.9, power: 1.2 },
  wretch: { r: 0.45, speed: 8.2, reach: 1.0, power: 0.8 },
};
// Weapons: how near to stand, how far they carry, how fast the shot flies (0: at once), how much it wants one.
const GUN = {
  nailgun: { stand: 11, range: 28, speed: 46, want: 3 },
  scatter: { stand: 4.5, range: 10, speed: 0, want: 4 },
  lance: { stand: 17, range: 45, speed: 0, want: 4 },
  mortar: { stand: 14, range: 28, speed: 20, want: 2 },
  cleaver: { stand: 0, range: 0, speed: 0, want: 2 },
};
const DRAIN = 48; // the Grinder's middle, both ways

const SAY = {
  hunt: ["Fresh meat: NAME.", "I smell NAME.", "NAME is limping. Good.", "Going to take NAME apart.", "Nobody will miss NAME.", "NAME looks soft from here."],
  charge: ["I see you, NAME.", "Guns do not frighten me, NAME.", "Reload slowly, NAME.", "Coming for the one with the gun."],
  flee: ["Not today.", "Need a dark corner and a corpse.", "I am leaking.", "Let NAME think I am finished.", "Run now. Bite later.", "Too many holes in me."],
  eat: ["Still warm.", "Waste nothing.", "Whose arm is this? Mine now.", "Chewing. Do not interrupt.", "This one died angry. Tastes of it."],
  arm: ["That KIND is mine.", "I want the KIND.", "Claws are for beggars. KIND."],
  shove: ["Closer to the edge, NAME.", "The machine is hungry, NAME.", "One more step back, NAME."],
  kill: ["Next.", "One less.", "Down it goes.", "Who else?", "The floor drinks."],
  dread: ["That thing is still moving.", "NAME has done this before.", "Get NAME while others hold it."],
};

function dist(ax, ay, bx, by) {
  return Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
}

function tileOf(x, y) {
  return Math.floor(y / 2) * 48 + Math.floor(x / 2);
}

// Say something, but seldom: quiet for at least five seconds between lines.
function say(memory, tick, mood, name) {
  if (tick < memory.quiet) return;
  const lines = SAY[mood];
  think(lines[Math.floor(rand() * lines.length)].replace("NAME", name).replace("KIND", name));
  memory.quiet = tick + 100 + Math.floor(rand() * 160);
}

// Once in a life: which machine runs on which tile, and where the machines are.
function learn(world, memory) {
  memory.machine = {};
  memory.jaws = [];
  for (let m = 0; m < world.movers.length; m++) {
    const mover = world.movers[m];
    if (mover.kind === "lift" || mover.kind === "door") continue;
    for (const i of mover.tiles) memory.machine[i] = m;
    const i = mover.tiles[Math.floor(mover.tiles.length / 2)];
    if (mover.kind !== "drain") memory.jaws.push({ x: (i % 48) * 2 + 1, y: Math.floor(i / 48) * 2 + 1 });
  }
}

// How bad it is to stand at a place now: 0 is fine, 1 is unwise, 2 is death.
function danger(world, memory, x, y) {
  if (dist(x, y, DRAIN, DRAIN) < 7.5) return 2;
  const i = tileOf(x, y);
  const tile = world.map.tiles[i];
  if (tile === "." || tile === "D" || tile === "L") return 0;
  if (tile === "#") return 1;
  if (tile === "~" || tile === "^") return 1;
  if (tile === "G") return 2;
  const mover = world.movers[memory.machine[i]];
  if (!mover || memory.blind) return 0; // in a rage or a panic it does not look where it steps
  if (tile === "S") {
    const blade = mover.tiles[Math.round(mover.v * (mover.tiles.length - 1))];
    return dist(x, y, (blade % 48) * 2 + 1, Math.floor(blade / 48) * 2 + 1) < 4.5 ? 2 : 0;
  }
  return mover.v > 0 ? 2 : 0;
}

// Push toward a direction, turning aside from whatever would hurt. Inside danger already, just go.
function steer(me, world, memory, dx, dy) {
  const long = Math.sqrt(dx * dx + dy * dy);
  if (long < 0.01) return move(0, 0);
  const ux = dx / long;
  const uy = dy / long;
  const look = 1.4 + BODY[me.body].speed * 0.12;
  if (danger(world, memory, me.x, me.y) > 0 || danger(world, memory, me.x + ux * look, me.y + uy * look) === 0) return move(ux, uy);
  const side = memory.side;
  for (const turn of [0.7, -0.7, 1.4, -1.4, 2.2]) {
    const c = Math.cos(turn * side);
    const s = Math.sin(turn * side);
    const x = ux * c - uy * s;
    const y = ux * s + uy * c;
    if (danger(world, memory, me.x + x * look, me.y + y * look) === 0) return move(x, y);
  }
  move(0, 0);
}

// Go somewhere far or out of sight, by a route that is asked for again now and then.
function travel(me, world, memory, x, y) {
  const tick = world.tick;
  let way = memory.way;
  if (!way || tick >= memory.wayTick || dist(x, y, memory.wayX, memory.wayY) > 6) {
    way = route(x, y);
    memory.wayTick = tick + 14;
    memory.wayX = x;
    memory.wayY = y;
    path(way);
  }
  while (way.length > 1 && dist(me.x, me.y, way[0].x, way[0].y) < 1.1) way.shift();
  memory.way = way;
  if (!way.length) return steer(me, world, memory, x - me.x, y - me.y);
  // Pushing at something that does not give? Slip sideways for a moment.
  if (tick >= memory.stuckTick) {
    memory.slip = dist(me.x, me.y, memory.stuckX, memory.stuckY) < 0.8 && world.map.tiles[tileOf(way[0].x, way[0].y)] !== "L" ? tick + 8 : 0;
    memory.stuckX = me.x;
    memory.stuckY = me.y;
    memory.stuckTick = tick + 24;
  }
  const dx = way[0].x - me.x;
  const dy = way[0].y - me.y;
  if (tick < memory.slip) return move(-dy * memory.side + rand() - 0.5, dx * memory.side + rand() - 0.5);
  // On a route, wait for a machine to finish rather than walk around it.
  const long = Math.max(0.01, Math.sqrt(dx * dx + dy * dy));
  const look = 1.5 + BODY[me.body].speed * 0.1;
  const ahead = danger(world, memory, me.x + (dx / long) * look, me.y + (dy / long) * look);
  if (ahead === 2 && danger(world, memory, me.x, me.y) === 0) return move(0, 0);
  move(dx / long, dy / long);
}

// How dangerous a creature is now.
function power(c) {
  const armed = c.held.main || c.held.off ? 0.6 : 0;
  return (BODY[c.body].power + armed) * (0.3 + c.hp / 100);
}

// Nobody worth fighting: go somewhere else, and see who is there.
function prowl(me, world, memory) {
  if (world.tick >= memory.roamTick || dist(me.x, me.y, memory.roamX, memory.roamY) < 3) {
    const chute = world.map.chutes[Math.floor(rand() * world.map.chutes.length)];
    memory.roamX = chute.x;
    memory.roamY = chute.y;
    memory.roamTick = world.tick + 300;
    mark("goal", chute.x, chute.y);
  }
  attack("none");
  face(null);
  travel(me, world, memory, memory.roamX, memory.roamY);
}

// The creature worth going for: near, hurt, already busy, or too proud of its kills.
function chooseTarget(me, world, memory) {
  let best = null;
  let least = 1e9;
  for (const c of world.creatures) {
    const dx = c.x - me.x;
    const dy = c.y - me.y;
    const away = Math.abs(dx) + Math.abs(dy);
    if (away > least + 30 || c.id === me.id || c.state === 8) continue;
    let score = away + c.hp * 0.12 - c.kills * 1.5;
    if (c.state === 5 || c.state === 9 || c.state === 6) score -= 6; // eating, stunned, in surgery
    if (c.id === memory.target) score -= 5;
    if (c.z - me.z > 1.5 || me.z - c.z > 1.5) score += 8;
    if (score < least) {
      least = score;
      best = c;
    }
  }
  return best;
}

// The best thing lying about for this creature now, or null.
function chooseItem(me, world, armed) {
  const hurt = 100 - me.hp;
  const hungry = 100 - me.energy;
  const hands = !armed && me.parts.armL + me.parts.armR > 0;
  let best = null;
  let most = 0;
  for (const item of world.items) {
    const kind = item.kind;
    let worth = 0;
    if (kind === "corpse") worth = item.n > 8 ? hungry * 0.5 + hurt * 1.2 : 0;
    else if (kind === "part") worth = hungry * 0.2 + hurt * 0.3;
    else if (kind === "marrow") worth = hungry * 0.6 + hurt * 1.3;
    else if (hands && GUN[kind]) worth = item.n > 0 || kind === "cleaver" ? 22 + GUN[kind].want * 7 : 0;
    else if (kind === "ammo" && armed && armed.ammo < 5) worth = 35;
    if (worth < 12) continue;
    worth -= Math.abs(item.x - me.x) + Math.abs(item.y - me.y);
    if (worth > most && dist(item.x, item.y, DRAIN, DRAIN) > 9) {
      most = worth;
      best = item;
    }
  }
  return best;
}

// A shell on its way to where this creature stands, or null.
function shell(me, world) {
  for (const heard of world.noise) {
    if (heard.kind === "mortar" && heard.by !== me.id && world.tick - heard.tick < 24 && dist(heard.tx, heard.ty, me.x, me.y) < 4.5) return heard;
  }
  return null;
}

// Who just shot this creature from afar: someone whose shot was going to pass close by.
function shooter(me, world) {
  let best = 0;
  let least = 2.5;
  for (const heard of world.noise) {
    if (!heard.by || heard.by === me.id || world.tick - heard.tick > 12) continue;
    const dx = heard.tx - heard.x;
    const dy = heard.ty - heard.y;
    const long = Math.max(0.1, Math.sqrt(dx * dx + dy * dy));
    const along = ((me.x - heard.x) * dx + (me.y - heard.y) * dy) / long;
    if (along < 0 || along > long + 2) continue;
    const off = Math.abs((me.x - heard.x) * dy - (me.y - heard.y) * dx) / long;
    if (off < least) {
      least = off;
      best = heard.by;
    }
  }
  return best;
}

// Get something solid between this creature and a place: the nearest floor with a wall on that side.
function cover(me, world, memory, x, y) {
  if (world.tick >= memory.coverTick) {
    memory.coverTick = world.tick + 30;
    memory.coverX = 0;
    for (let k = 0; k < 16 && !memory.coverX; k++) {
      const far = k < 8 ? 5 : 9;
      const px = me.x + Math.cos(k * 0.785) * far;
      const py = me.y + Math.sin(k * 0.785) * far;
      if (px < 4 || py < 4 || px > 92 || py > 92 || world.map.tiles[tileOf(px, py)] !== ".") continue;
      const long = Math.max(1, dist(px, py, x, y));
      for (const step of [1.6, 3.2]) {
        if (world.map.tiles[tileOf(px + ((x - px) / long) * step, py + ((y - py) / long) * step)] === "#") {
          memory.coverX = px;
          memory.coverY = py;
          break;
        }
      }
    }
  }
  if (!memory.coverX) return false;
  face(null);
  if (dist(me.x, me.y, memory.coverX, memory.coverY) > 1) travel(me, world, memory, memory.coverX, memory.coverY);
  else move(0, 0);
  return true;
}

// How many others are busy striking near a creature: the more there are, the braver this one is.
function pack(me, world, target) {
  let many = 0;
  for (const c of world.creatures) {
    if (c.state < 2 || c.state > 4 || c.id === me.id || c.id === target.id) continue;
    if (dist(c.x, c.y, target.x, target.y) < 6) many++;
  }
  return many;
}

// The nearest machine to a place, to shove someone into.
function nearestJaw(memory, x, y) {
  let best = { x: DRAIN, y: DRAIN };
  let least = dist(x, y, DRAIN, DRAIN) - 6;
  for (const jaw of memory.jaws) {
    const away = dist(x, y, jaw.x, jaw.y);
    if (away < least) {
      least = away;
      best = jaw;
    }
  }
  return least < 9 ? best : null;
}

function fight(me, world, memory, target, gun, slot) {
  const mine = BODY[me.body];
  const theirs = BODY[target.body];
  const tick = world.tick;
  const away = dist(me.x, me.y, target.x, target.y);
  const gap = away - mine.r - theirs.r;
  // How the target has been moving since the last turn, to strike at where it will be.
  let vx = 0;
  let vy = 0;
  if (memory.seenId === target.id && tick > memory.seenTick) {
    vx = ((target.x - memory.seenX) * 20) / (tick - memory.seenTick);
    vy = ((target.y - memory.seenY) * 20) / (tick - memory.seenTick);
  }
  const flight = gun && gun.speed ? away / gun.speed + (gun === GUN.mortar ? 0.5 : 0) : 0.12;
  const ax = target.x + vx * flight;
  const ay = target.y + vy * flight;
  const angle = Math.atan2(ay - me.y, ax - me.x);
  face(angle);
  const facing = Math.abs(Math.atan2(Math.sin(angle - me.a), Math.cos(angle - me.a)));

  // The blow.
  const aim = target.hp < 40 ? "head" : target.body === "hound" ? "legs" : "body";
  if (gun && gun.range && away < gun.range && facing < 0.3 && !(gun === GUN.mortar && away < 6)) attack(slot, aim, dist(me.x, me.y, ax, ay));
  else if (me.body === "hound" && me.ready.main === 0 && gap > 1.5 && gap < 5.5 && facing < 0.35) attack("main");
  else if (me.body === "crawler" && gap > 1.6 && away < 14 && facing < 0.2 && me.energy > 25) attack("off");
  else if (gap < mine.reach + 0.5) {
    if (me.body === "hound") attack("bite", aim);
    else if (me.parts.armL + me.parts.armR > 0) attack(me.parts.armR > 0 && (me.ready.main <= me.ready.off || me.parts.armL === 0) ? "main" : "off", aim);
    else attack(me.body === "crawler" ? "main" : "bite", aim);
  } else attack("none");

  // The feet.
  const ux = (target.x - me.x) / Math.max(0.1, away);
  const uy = (target.y - me.y) / Math.max(0.1, away);
  const side = memory.side;
  if (gun && gun.range) {
    // Circle at the weapon's distance, coming in and backing off.
    const pull = away > gun.stand + 2 ? 0.9 : away < gun.stand - 2 ? -0.9 : 0;
    return steer(me, world, memory, ux * pull - uy * side, uy * pull + ux * side);
  }
  if (me.body === "hound" && me.ready.main > 12 && target.body !== "hound" && gap < 4) {
    // Bite, spring away to the flank, come back when the legs are ready.
    return steer(me, world, memory, -uy * side - ux * 0.35, ux * side - uy * 0.35);
  }
  if (me.body === "stalker" && gap < 1.4) return steer(me, world, memory, -ux * 0.8 - uy * side, -uy * 0.8 + ux * side); // the blades are longer than their arms
  // Get to the far side of the target from the nearest machine, so that every blow drives it in.
  const jaw = memory.jaw;
  if (jaw && gap < 5 && me.body !== "crawler") {
    const far = Math.max(0.1, dist(jaw.x, jaw.y, target.x, target.y));
    const px = target.x + ((target.x - jaw.x) / far) * (away * 0.8) - me.x;
    const py = target.y + ((target.y - jaw.y) / far) * (away * 0.8) - me.y;
    say(memory, tick, "shove", target.name);
    return steer(me, world, memory, px + ux * 1.6, py + uy * 1.6);
  }
  steer(me, world, memory, ux - uy * side * 0.25, uy + ux * side * 0.25);
}

function turn(me, world, memory) {
  const tick = world.tick;
  if (memory.id !== me.id) {
    memory.id = me.id;
    memory.quiet = tick + Math.floor(rand() * 200);
    memory.side = me.id % 2 ? 1 : -1;
    memory.kills = 0;
    memory.wayTick = memory.stuckTick = memory.slip = memory.itemTick = memory.lookTick = memory.roamTick = memory.lostTick = memory.angry = memory.chaseTick = memory.shotTick = memory.shotBy = memory.coverTick = memory.coverX = memory.coverY = 0;
    memory.restTick = tick + 200;
    memory.roamX = memory.roamY = memory.stuckX = memory.stuckY = memory.wayX = memory.wayY = 0;
    memory.item = 0;
    memory.fleeing = false;
    memory.lastHp = memory.wasHp = 100;
    memory.mood = "";
    learn(world, memory);
  }
  if (me.state === 8) return;
  if (me.kills > memory.kills) {
    memory.kills = me.kills;
    say(memory, tick, "kill", "");
    memory.restTick = tick + 400 + Math.floor(rand() * 400);
  }

  // What is in the hands: a gun with something in it, or nothing worth the name.
  let slot = "main";
  let held = me.held.main;
  if (!held || (GUN[held.kind].range && !held.ammo)) {
    if (me.held.off) {
      slot = "off";
      held = me.held.off;
    }
  }
  if (held && GUN[held.kind].range && !held.ammo) held = null;
  const gun = held ? GUN[held.kind] : null;

  // Shot from afar? Whoever did it matters more now than whoever is near.
  if (me.hp < memory.wasHp - 1) {
    const by = shooter(me, world);
    if (by) {
      if (by !== memory.shotBy) memory.coverTick = 0;
      memory.shotBy = by;
      memory.shotTick = tick + 100;
      memory.target = by;
      memory.lookTick = Math.max(memory.lookTick, tick + 40);
      memory.itemTick = Math.max(memory.itemTick, tick + 2);
    }
  }

  // One turn looks at the creatures, another at what lies about.
  let target = null;
  if (tick >= memory.lookTick) {
    memory.lookTick = tick + 10;
    target = chooseTarget(me, world, memory);
    if (target) {
      if (target.id !== memory.target) {
        say(memory, tick, target.kills > 3 ? "dread" : "hunt", target.name);
        memory.chaseTick = tick;
        if (rand() < 0.3) memory.side = -memory.side;
      }
      memory.target = target.id;
      memory.jaw = nearestJaw(memory, target.x, target.y);
      mark("target", target.x, target.y);
    }
  } else {
    for (const c of world.creatures) {
      if (c.id === memory.target) {
        target = c;
        break;
      }
    }
    if (!target) memory.lookTick = 0;
    if (tick >= memory.itemTick) {
      memory.itemTick = tick + 16;
      const item = chooseItem(me, world, held);
      memory.item = item ? item.id : 0;
      if (item) {
        memory.itemX = item.x;
        memory.itemY = item.y;
        memory.itemKind = item.kind;
        memory.itemZ = item.z;
      }
    }
  }
  if (!target) return steer(me, world, memory, DRAIN + 16 * memory.side - me.x, DRAIN - me.y);

  const away = dist(me.x, me.y, target.x, target.y);
  const seen = away < 45 && sees(target.x, target.y);
  // Blades and fists reach up a ledge; teeth and claws do not.
  const tall = me.body === "stalker" || me.body === "brute";
  const level = Math.abs(target.z - me.z) < (tall && away < 4 ? 3.1 : 1.2);

  // Badly hurt and losing: get out of sight. Healed, or cornered: fight.
  if (me.hp < 60 && power(target) > power(me) * 0.9) memory.fleeing = true;
  if (me.hp > 75 || target.hp < me.hp - 15 || (away < 2.6 && BODY[target.body].speed > BODY[me.body].speed)) memory.fleeing = false;

  // Under fire from someone too far to bite: shoot back, or charge while there is health for it, or hide.
  if (tick < memory.shotTick && target.id === memory.shotBy && away > 6) {
    memory.wasHp = me.hp;
    memory.lastHp = me.hp;
    memory.item = 0;
    if (gun && gun.range > away && seen) return fight(me, world, memory, target, gun, slot);
    attack("none");
    if (me.hp < 45 || (away > 24 && me.hp < 80)) {
      if (cover(me, world, memory, target.x, target.y)) return say(memory, tick, "flee", target.name);
    }
    face(null);
    say(memory, tick, "charge", target.name);
    if (!level || !seen || away > 14) return travel(me, world, memory, target.x, target.y);
    // The last stretch in a zigzag: a straight line is a gift to a gun.
    const lean = Math.floor(tick / 12) % 2 ? 0.7 : -0.7;
    const ux = (target.x - me.x) / away;
    const uy = (target.y - me.y) / away;
    return steer(me, world, memory, ux - uy * lean, uy + ux * lean);
  }

  const goods = memory.item ? dist(me.x, me.y, memory.itemX, memory.itemY) : 1e9;
  const safe = away > 9 || (!seen && away > 5);
  if (me.state === 5 && (safe || me.hp >= memory.lastHp) && (me.energy < 96 || me.hp < 96) && away > 3) {
    // Mouth full, nobody biting: go on.
    memory.lastHp = me.hp;
    attack("none");
    return;
  }
  memory.lastHp = me.hp;

  if (memory.item && (goods < away * 0.8 || safe || memory.fleeing) && (goods < 30 || memory.fleeing)) {
    const food = memory.itemKind === "corpse" || memory.itemKind === "part" || memory.itemKind === "marrow";
    attack("none");
    face(null);
    if (goods < 1.6 + BODY[me.body].r && Math.abs(memory.itemZ - me.z) < 1.4) {
      say(memory, tick, food ? "eat" : "arm", memory.itemKind);
      use(memory.item);
      memory.item = 0;
      memory.itemTick = tick + 30;
      move(0, 0);
      return;
    }
    if (seen && gun && gun.range && away < gun.range) {
      // Shoot on the way.
      const angle = Math.atan2(target.y - me.y, target.x - me.x);
      face(angle);
      attack(slot, "body", away);
    }
    if (rand() < 0.1) mark("goal", memory.itemX, memory.itemY);
    return travel(me, world, memory, memory.itemX, memory.itemY);
  }

  memory.blind = memory.fleeing;
  if (memory.fleeing) {
    say(memory, tick, "flee", target.name);
    attack("none");
    face(null);
    if (rand() < 0.1) mark("fear", target.x, target.y);
    // Away from it, to the other side of the Drain from where it stands.
    const angle = Math.atan2(DRAIN - target.y, DRAIN - target.x) + memory.side * 0.7;
    return travel(me, world, memory, DRAIN + Math.cos(angle) * 34, DRAIN + Math.sin(angle) * 34);
  }

  // Step out from under a shell before anything else.
  const falling = shell(me, world);
  if (falling) {
    const x = me.x - falling.tx;
    const y = me.y - falling.ty;
    return steer(me, world, memory, x + 0.1 * memory.side, y);
  }

  // Choose fights: with the weaker, with the busy, with whoever bit first. Leave the rest alone.
  // A fight that goes nowhere, or one just won, is followed by a while of minding its own business.
  if (seen) memory.lostTick = tick;
  if (me.hp < memory.wasHp - 2 && away < 9) memory.angry = tick + 24;
  memory.wasHp = me.hp;
  const angry = tick < memory.angry || (tick < memory.shotTick && target.id === memory.shotBy);
  let edge = power(me) / power(target);
  if (target.body === "brute" || target.kills > 2) edge += 0.35 * Math.min(3, pack(me, world, target)); // gang up on the big ones
  const easy = target.state === 5 || target.state === 9 || target.state === 6;
  if (tick > memory.chaseTick + 100) {
    memory.chaseTick = tick;
    if (away > 3) memory.restTick = tick + 400 + Math.floor(rand() * 200);
  }
  memory.blind = angry && me.hp < 60;
  const keen = tick >= memory.restTick && away < 10 && (edge > 1.3 || easy || target.kills > 4);
  if (tick - memory.lostTick > 25 || !(keen || (angry && edge > 0.8))) return prowl(me, world, memory);

  const reach = gun && gun.range ? gun.range * 0.8 : 7;
  if (seen && away < reach && (level || (gun && gun.range))) fight(me, world, memory, target, gun, slot);
  else if (gun === GUN.mortar && away > 8 && away < 26) fight(me, world, memory, target, gun, slot);
  else {
    if (me.body === "crawler" && seen && away < 14) {
      const angle = Math.atan2(target.y - me.y, target.x - me.x);
      face(angle);
      attack("off");
    } else {
      face(null);
      attack("none");
    }
    travel(me, world, memory, target.x, target.y);
  }
  memory.seenId = target.id;
  memory.seenTick = tick;
  memory.seenX = target.x;
  memory.seenY = target.y;
}
`;
