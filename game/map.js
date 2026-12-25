// Makes one district of the machine from a seed. The bones are always the same, so that it is a place
// and not noise: the Drain in the middle, two long halls beside it, a passage of crushers above and
// below, four halls in the corners, and a vault behind a machine at each corner of the Drain. The seed
// decides which hall is which, and where the doors, cover, chutes and item spots are. Anyone can work the
// seed out from the map they are sent, so nothing hidden is decided here: this file only lists where a
// trap could be and how fast each machine may run, and world.js chooses with its secret.
//
//      corner | passage | corner
//      -------+---------+-------
//      long   |  Drain  |  long        48 x 48 tiles of 2 m
//      -------+---------+-------
//      corner | passage | corner
//
// Everything is drawn in the frame of the top left (or the left, or the top), and turned over for the
// other corners and sides.

import { pick, seeded, shuffled } from "./random.js";

export const SIZE = 48; // tiles along each side
export const TILE = 2; // metres along each side of a tile
export const STEP_UP = 0.6; // how high a creature can step, in metres
export const DRAIN = { x: 48, y: 48, radius: 4 }; // the Grinder's middle and its radius, in metres

/**
 * @typedef {{ kind: "door" | "lift" | "crusher" | "saw" | "vent" | "drain", tiles: number[], v: number }} Mover
 * @typedef {{ name: string, theme: string, x: number, y: number, w: number, h: number }} Area
 * @typedef {{ kind: "lift", mover: number, low: number, high: number } | { kind: "switch", item: number, movers: number[] }} Link
 * @typedef {{ w: number, h: number, tiles: string, floor: number[], links: Link[], areas: Area[], chutes: { x: number, y: number }[] }} GameMap
 * What everyone is told. The rest of a district is for the rules only:
 * @typedef {{ open: number[], bridges: number[][] }} Hideouts tiles that could hide a trapdoor or spikes, and stretches of bridge that could be false
 * @typedef {{ x: number, y: number, kinds: string[], every: number }} Pad where an item lies; `every` is how many ticks until the next
 * @typedef {{ least: number, most: number }} Pace how long a machine's round may take, in ticks
 * @typedef {{ map: GameMap, movers: Mover[], paces: Pace[], hideouts: Hideouts, pads: Pad[], switches: { x: number, y: number, movers: number[] }[] }} District
 */

/** How high each kind of hall lies, and what it may be called. @type {Record<string, { level: number, names: string[] }>} */
const HALLS = {
  furnace: { level: 1, names: ["The Kiln Rows", "Cinder Hall", "The Slag Ovens"] },
  flesh: { level: 0, names: ["The Trimming Floor", "The Rendering", "Hook Hall"] },
  bone: { level: -2, names: ["The Bone Sump", "The Tailings", "Marrow Pit"] },
  cold: { level: 1.5, names: ["The Cold Store", "Frost Shelves", "The Hanging Stock"] },
  acid: { level: -1, names: ["The Pickling Canals", "The Green Locks", "Brine Works"] },
  iron: { level: 0, names: ["The Gantries", "Rivet Hall", "The High Rails"] },
};

const WALL = "#";
const OPEN = ".";

/** Make the district for a seed. The same seed always makes the same one. @param {number} seed @returns {District} */
export function makeDistrict(seed) {
  const rand = seeded(seed ^ 0x51ab);
  const n = SIZE * SIZE;
  const tiles = new Array(n).fill(WALL);
  /** @type {number[]} */
  const floor = new Array(n).fill(0);
  const kept = new Uint8Array(n); // ways in and out, which furniture must leave open
  /** @type {Mover[]} */
  const movers = [];
  /** @type {Pace[]} */
  const paces = [];
  /** @type {Link[]} */
  const links = [];
  /** @type {Area[]} */
  const areas = [];
  /** @type {number[][]} */
  const bridges = [];
  /** @type {Pad[]} */
  const pads = [];
  /** @type {District["switches"]} */
  const switches = [];

  /** @param {Mover["kind"]} kind @param {number[]} at @param {number} least in ticks @param {number} [most] */
  function mover(kind, at, least, most = least) {
    movers.push({ kind, tiles: at, v: 0 });
    paces.push({ least, most });
    return movers.length - 1;
  }

  /** Drawing tools that turn left into right or top into bottom. @param {boolean} flipX @param {boolean} flipY */
  function frame(flipX, flipY) {
    /** @param {number} x @param {number} y */
    const at = (x, y) => (flipY ? SIZE - 1 - y : y) * SIZE + (flipX ? SIZE - 1 - x : x);
    /** @param {number} x @param {number} y @param {number} w @param {number} h @returns {number[]} */
    const box = (x, y, w, h) => {
      const out = [];
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) out.push(at(i, j));
      return out;
    };
    /** Open floor, whatever was there. @param {number} x @param {number} y @param {number} w @param {number} h @param {number} level */
    const carve = (x, y, w, h, level) => {
      for (const i of box(x, y, w, h)) (tiles[i] = OPEN), (floor[i] = level);
    };
    /** Furniture: put down only where no way in or out needs the floor. Gives the tiles it took.
     * @param {string} tile @param {number} x @param {number} y @param {number} w @param {number} h @param {number} [level] */
    const put = (tile, x, y, w, h, level) => {
      const took = box(x, y, w, h).filter((i) => !kept[i] && tiles[i] === OPEN);
      for (const i of took) (tiles[i] = tile), level !== undefined && (floor[i] = level);
      return took;
    };
    /**
     * A way between two halls, `wide` tiles across, stepping from one level to the other. It runs from
     * tile `from` to tile `to` (both in the wall between the halls) and steps on into the halls if the
     * wall is too thin for the climb. `across` is its first tile the other way.
     * @param {"x" | "y"} axis @param {number} from @param {number} to @param {number} across @param {number} wide
     * @param {number} before the level of the hall before `from` @param {number} after @param {"door" | "crusher" | "none"} guard
     */
    const way = (axis, from, to, across, wide, before, after, guard) => {
      const climbs = Math.max(0, Math.round(Math.abs(after - before) / 0.5) - 1);
      const extra = Math.max(0, climbs - (to - from + 1));
      const start = from - Math.ceil(extra / 2);
      const end = to + Math.floor(extra / 2);
      for (let p = start - 1; p <= end + 1; p++) {
        const step = Math.min(climbs + 1, Math.max(0, p - start + 1));
        const level = p > end || before === after ? after : before + (Math.sign(after - before) * step) / 2;
        const strip = axis === "x" ? box(p, across, 1, wide) : box(across, p, wide, 1);
        for (const i of strip) (tiles[i] = OPEN), (floor[i] = p < start ? before : level), (kept[i] = 1);
      }
      if (guard === "none") return;
      const middle = Math.floor((from + to) / 2);
      const strip = axis === "x" ? box(middle, across, 1, wide) : box(across, middle, wide, 1);
      for (const i of strip) tiles[i] = guard === "door" ? "D" : "C";
      guard === "door" ? mover(guard, strip, 1) : mover(guard, strip, 70, 110);
    };
    /** @param {string} name @param {string} theme @param {number} x @param {number} y @param {number} w @param {number} h */
    const area = (name, theme, x, y, w, h) => {
      areas.push({ name, theme, x: flipX ? SIZE - x - w : x, y: flipY ? SIZE - y - h : y, w, h });
    };
    /** The middle of a tile, in metres. @param {number} x @param {number} y */
    const spot = (x, y) => ({ x: ((flipX ? SIZE - 1 - x : x) + 0.5) * TILE, y: ((flipY ? SIZE - 1 - y : y) + 0.5) * TILE });
    return { at, box, carve, put, way, area, spot };
  }

  const sides = shuffled(rand, ["acid", "iron"]);
  const corners = shuffled(rand, ["furnace", "flesh", "bone", "cold"]);
  /** @param {string} theme */
  const level = (theme) => HALLS[theme].level;

  // The halls, empty.
  const middle = frame(false, false);
  middle.carve(16, 16, 16, 16, 0);
  middle.area("The Drain", "drain", 16, 16, 16, 16);
  /** @type {[boolean, boolean][]} */
  const quarters = [[false, false], [true, false], [false, true], [true, true]];
  sides.forEach((theme, side) => {
    const f = frame(side === 1, false);
    f.carve(2, 15, 11, 18, level(theme));
    f.area(pick(rand, HALLS[theme].names), theme, 2, 15, 11, 18);
  });
  corners.forEach((theme, corner) => {
    const f = frame(...quarters[corner]);
    f.carve(2, 2, 11, 11, level(theme));
    f.area(pick(rand, HALLS[theme].names), theme, 2, 2, 11, 11);
  });

  // The two passages: a pair of long corridors joined by two short ones, with crushers in the short ones.
  /** @type {number[][]} */
  const passageCrushers = [[], []];
  [false, true].forEach((below, which) => {
    const f = frame(false, below);
    f.area(below ? "The Gullet" : "The Throat", below ? "furnace" : "flesh", 16, 2, 16, 11);
    f.carve(16, 4, 16, 3, 0);
    f.carve(17, 9, 14, 2, 0);
    for (const x of [19, 27]) {
      f.carve(x, 7, 2, 6, 0);
      const strip = f.box(x, 7, 2, 2);
      for (const i of strip) tiles[i] = "C";
      passageCrushers[which].push(mover("crusher", strip, 80, 110));
    }
    f.carve(22, 7, 4, 2, 0); // the booth between the corridors, open to both
    const saw = f.box(18, 9, 12, 1);
    for (const i of saw) if (tiles[i] === OPEN) tiles[i] = "S";
    mover("saw", saw, 90, 130);
    switches.push({ ...f.spot(below ? 25 : 22, 7), movers: passageCrushers[which] });
  });

  // The ways between them.
  corners.forEach((theme, corner) => {
    const f = frame(...quarters[corner]);
    const side = sides[corner % 2];
    f.way("x", 13, 15, 4, 3, level(theme), 0, pick(rand, ["door", "none", "none"]));
    f.way("y", 13, 14, 4, 3, level(theme), level(side), pick(rand, ["none", "door", "crusher"]));
    f.way("y", 13, 14, 10, 2, level(theme), level(side), pick(rand, ["none", "none", "crusher"]));
    if (corner < 2) f.way("y", 13, 15, 19, 2, 0, 0, "door");
    else f.way("y", 13, 15, 19, 2, 0, 0, "none");
    f.way("x", 13, 15, 18, 2, level(side), 0, corner === 0 || corner === 3 ? "crusher" : "none");
    // The vault at this corner of the Drain, behind a machine.
    f.carve(14, 14, 2, 2, 0);
    f.carve(15, 16, 1, 1, 0);
    const mouth = f.at(15, 16);
    tiles[mouth] = corner % 3 === 0 ? "C" : "D";
    corner % 3 === 0 ? mover("crusher", [mouth], 64, 90) : mover("door", [mouth], 1);
    pads.push({ ...f.spot(14, 14), kinds: ["splice", "marrow"], every: 1200 });
    pads.push({ ...f.spot(15, 14), kinds: ["lance", "mortar"], every: 900 });
  });

  // The Drain: the turning hole, the slope around it, cover, and two balconies reached by lifts.
  for (const i of middle.box(21, 21, 6, 6)) floor[i] = -0.5;
  const hole = middle.box(22, 22, 4, 4);
  for (const i of hole) (tiles[i] = "G"), (floor[i] = -1);
  const drain = mover("drain", hole, 900);
  const posts = rand() < 0.5;
  for (const [flipX, flipY] of quarters) {
    const f = frame(flipX, flipY);
    if (posts) f.put(WALL, 19, 20, 1, 1), f.put(WALL, 21, 18, 1, 1);
    else f.put(WALL, 18, 21, 1, 2), f.put(WALL, 19, 20, 1, 1);
  }
  for (const flip of [false, true]) {
    const f = frame(flip, flip);
    f.put(OPEN, 22, 16, 4, 2, 2);
    const strip = f.put("L", 26, 16, 1, 2, 0);
    links.push({ kind: "lift", mover: mover("lift", strip, 1), low: 0, high: 2 });
    pads.push({ ...f.spot(23, 16), kinds: ["nailgun", "scatter"], every: 500 });
  }
  switches.push({ ...middle.spot(16, 23), movers: [drain] });

  // The long halls.
  sides.forEach((theme, side) => {
    const f = frame(side === 1, rand() < 0.5);
    if (theme === "acid") {
      const base = level(theme);
      f.put("~", 7, 15, 2, 18, base - 0.5);
      f.put("~", 2, 23, 5, 2, base - 0.5);
      // Three broad bridges and two narrow ones. Any single plank row may be false.
      for (const y of [17, 23, 29]) f.carve(7, y, 2, 2, base);
      for (const y of [20, 26]) f.carve(7, y, 2, 1, base);
      for (const y of [17, 18, 20, 23, 24, 26, 29, 30]) bridges.push(f.box(7, y, 2, 1));
      f.put(WALL, 10, 22, 2, 2);
      f.put(WALL, 4, 19, 1, 2);
      f.put(WALL, 4, 27, 1, 2);
      pads.push({ ...f.spot(2, 26), kinds: ["marrow", "ammo"], every: 600 });
      pads.push({ ...f.spot(11, 25), kinds: ["scatter", "cleaver"], every: 400 });
    } else {
      // A gantry along the outer wall and one arm of it across the hall, 3 m up, with a stair from each
      // side and a lift. A saw runs along the wall, and long arms below reach whoever keeps to the edge.
      f.put(OPEN, 2, 15, 2, 18, 3);
      f.put(OPEN, 2, 22, 7, 2, 3);
      for (let k = 0; k < 5; k++) f.put(OPEN, 4, 17 + k, 2, 1, 0.5 + k * 0.5), f.put(OPEN, 4, 28 - k, 2, 1, 0.5 + k * 0.5);
      const strip = f.put("L", 4, 30, 2, 1, 0);
      links.push({ kind: "lift", mover: mover("lift", strip, 1), low: 0, high: 3 });
      mover("saw", f.put("S", 2, 15, 1, 18), 130, 170);
      for (const [x, y] of [[8, 18], [10, 21], [8, 28], [11, 26]]) f.put(WALL, x, y, 1, pick(rand, [1, 2]));
      const saw = f.put("S", 10, 23, 1, 3);
      if (saw.length > 1) mover("saw", saw, 60, 80);
      // Nothing up there feeds a gun: what does lies on the floor.
      pads.push({ ...f.spot(8, 22), kinds: ["splice", "cleaver"], every: 900 });
      pads.push({ ...f.spot(11, 17), kinds: ["lance", "nailgun", "ammo"], every: 500 });
      pads.push({ ...f.spot(8, 30), kinds: ["mortar", "ammo"], every: 700 });
      pads.push({ ...f.spot(7, 25), kinds: ["cleaver", "ammo"], every: 400 });
    }
  });

  // The corner halls.
  corners.forEach((theme, corner) => {
    const f = frame(...quarters[corner]);
    if (theme === "furnace") {
      for (const [x, y] of [[7, 8], [3, 8]]) f.put(WALL, x, y, 2, 2);
      const banks = [f.put("F", 9, 3, 2, 1), f.put("F", 8, 7, 2, 1), f.put("F", 5, 8, 2, 2), f.put("F", 9, 9, 1, 2)].filter((bank) => bank.length);
      const vents = banks.map((bank) => mover("vent", bank, 100, 125));
      switches.push({ ...f.spot(2, 5), movers: vents });
      pads.push({ ...f.spot(6, 11), kinds: ["mortar", "scatter"], every: 500 });
    } else if (theme === "flesh") {
      for (const y of [3, 8]) mover("saw", f.put("S", 2, y, 11, 1), 90, 130);
      for (const [x, y] of [[5, 6], [9, 10], [3, 10], [9, 6]]) f.put(WALL, x, y, 1, 1);
      const press = f.put("C", 7, 5, 1, 2);
      if (press.length) mover("crusher", press, 70, 95);
      pads.push({ ...f.spot(2, 11), kinds: ["cleaver"], every: 300 });
      pads.push({ ...f.spot(11, 11), kinds: ["cleaver", "marrow"], every: 500 });
    } else if (theme === "bone") {
      const base = level(theme);
      f.put(OPEN, 5, 5, 6, 6, base - 0.5);
      f.put(OPEN, 6, 6, 4, 4, base - 1);
      f.put(OPEN, 2, 9, 2, 2, base + 0.5);
      f.put(OPEN, 2, 10, 1, 1, base + 1);
      f.put(WALL, 7, 7, 1, 2);
      f.put(WALL, 10, 3, 1, 1);
      f.put(WALL, 4, 8, 1, 1);
      pads.push({ ...f.spot(8, 8), kinds: ["marrow", "splice"], every: 700 });
      pads.push({ ...f.spot(2, 3), kinds: ["nailgun", "ammo"], every: 400 });
    } else {
      for (const [x, y, w, h] of [[3, 7, 4, 1], [9, 7, 3, 1], [7, 10, 2, 1], [8, 2, 1, 2], [2, 10, 1, 1]]) f.put(WALL, x, y, w, h);
      pads.push({ ...f.spot(10, 8), kinds: ["nailgun", "lance"], every: 400 });
      pads.push({ ...f.spot(3, 3), kinds: ["ammo"], every: 300 });
      pads.push({ ...f.spot(11, 11), kinds: ["marrow", "ammo"], every: 600 });
    }
  });

  // Anything the machinery cut off becomes wall, so that every open tile can be reached from every other.
  const main = connected(tiles, floor, links, movers, 24 + 18 * SIZE);
  for (let i = 0; i < n; i++) if (tiles[i] !== WALL && tiles[i] !== "G" && !main[i]) tiles[i] = WALL;

  // Chutes: plain floor, spread over every area and away from the Drain's pull.
  /** @type {{ x: number, y: number }[]} */
  const chutes = [];
  for (const { theme, x, y, w, h } of areas) {
    let left = theme === "drain" ? 0 : 2;
    for (let tries = 0; tries < 200 && left; tries++) {
      const tx = x + Math.floor(rand() * w);
      const ty = y + Math.floor(rand() * h);
      const i = ty * SIZE + tx;
      const spot = { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE };
      const plain = [i, i - 1, i + 1, i - SIZE, i + SIZE].every((j) => tiles[j] === OPEN) ;
      if (!plain || chutes.some((other) => Math.hypot(other.x - spot.x, other.y - spot.y) < 9)) continue;
      chutes.push(spot);
      left--;
    }
  }

  // A trap may hide under any plain tile with open, level floor all round it, so that there is always a
  // way past it and never a way to know: that is most of the floor there is to walk on.
  const taken = new Set([...chutes, ...pads, ...switches].map((p) => Math.floor(p.y / TILE) * SIZE + Math.floor(p.x / TILE)));
  /** @type {number[]} */
  const open = [];
  for (let i = SIZE; i < n - SIZE; i++) {
    const x = ((i % SIZE) + 0.5) * TILE;
    const y = (Math.floor(i / SIZE) + 0.5) * TILE;
    if (tiles[i] !== OPEN || taken.has(i) || Math.hypot(x - DRAIN.x, y - DRAIN.y) < 14) continue;
    const round = [-SIZE - 1, -SIZE, -SIZE + 1, -1, 1, SIZE - 1, SIZE, SIZE + 1];
    if (round.every((d) => tiles[i + d] === OPEN && Math.abs(floor[i + d] - floor[i]) <= 0.5)) open.push(i);
  }

  const plain = (/** @type {{ x: number, y: number }} */ p) => tiles[Math.floor(p.y / TILE) * SIZE + Math.floor(p.x / TILE)] === OPEN;
  return {
    map: { w: SIZE, h: SIZE, tiles: tiles.join(""), floor, links, areas, chutes },
    movers,
    paces,
    hideouts: { open, bridges },
    pads: pads.filter(plain),
    switches: switches.filter(plain),
  };
}

/**
 * The tiles that can be reached from `start` and from which `start` can be reached, on foot and by lift.
 * The Drain and shut machines do not count as ways, except that doors, crushers, saws and vents let one pass.
 * @param {ArrayLike<string>} tiles @param {number[]} floor @param {Link[]} links @param {Mover[]} movers @param {number} start
 */
export function connected(tiles, floor, links, movers, start) {
  const high = [...floor];
  for (const link of links) if (link.kind === "lift") for (const i of movers[link.mover].tiles) high[i] = link.high;
  /** @param {boolean} back */
  const spread = (back) => {
    const seen = new Uint8Array(tiles.length);
    seen[start] = 1;
    const queue = [start];
    for (const at of queue) {
      for (const to of [at - 1, at + 1, at - SIZE, at + SIZE]) {
        if (seen[to] || tiles[to] === WALL || tiles[to] === "G" || tiles[to] === undefined) continue;
        const [a, b] = back ? [to, at] : [at, to];
        if (floor[b] - high[a] > STEP_UP) continue;
        seen[to] = 1;
        queue.push(to);
      }
    }
    return seen;
  };
  const out = spread(false);
  const back = spread(true);
  return out.map((yes, i) => yes & back[i]);
}
