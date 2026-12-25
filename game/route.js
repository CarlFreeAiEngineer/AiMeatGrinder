// Finding the way. For each tile someone wants to go to, one spread over the whole map gives every
// other tile its next step there. The answer is kept until the map changes, and there are only so many
// tiles, so fifty brains asking all the time cost no more than each tile once.

import { DRAIN, SIZE, STEP_UP, TILE } from "./map.js";

const N = SIZE * SIZE;
const NONE = 255;
const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];
const POINTS = 8; // the most points one answer holds
/** What a tile costs to cross, in tiles of plain floor; tiles not here cannot be crossed. @type {Record<string, number>} */
const COSTS = { ".": 1, "D": 1.5, "L": 1.5, "C": 3, "S": 3.5, "F": 3, "~": 7, "^": 9 };

/**
 * A way finder for the map everyone sees.
 * @param {import("./map.js").GameMap} map @param {import("./map.js").Mover[]} movers
 */
export function wayFinder(map, movers) {
  const { tiles, floor } = map;
  const high = Float32Array.from(floor);
  for (const link of map.links) if (link.kind === "lift") for (const i of movers[link.mover].tiles) high[i] = link.high;
  const cost = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const base = COSTS[tiles[i]] ?? 0;
    if (!base) continue;
    const from = Math.hypot(((i % SIZE) + 0.5) * TILE - DRAIN.x, (Math.floor(i / SIZE) + 0.5) * TILE - DRAIN.y);
    const tight = tiles[i - 1] === "#" || tiles[i + 1] === "#" || tiles[i - SIZE] === "#" || tiles[i + SIZE] === "#";
    cost[i] = base + Math.max(0, 10 - from) * 0.8 + (tight ? 0.4 : 0);
  }
  /** @type {Map<number, Uint8Array>} */
  const fields = new Map();
  const far = new Float32Array(N);
  const heap = new Int32Array(N * 8);
  const keys = new Float32Array(N * 8);

  /** Whether one can walk from tile `a` to the tile beside it `b`. @param {number} a @param {number} b */
  const walks = (a, b) => cost[a] > 0 && cost[b] > 0 && floor[b] - high[a] <= STEP_UP;

  /** Every tile's next step toward `goal`, as a direction 0 to 7. @param {number} goal */
  function spread(goal) {
    const next = new Uint8Array(N).fill(NONE);
    far.fill(Infinity);
    far[goal] = 0;
    let size = 1;
    heap[0] = goal;
    keys[0] = 0;
    while (size) {
      const at = heap[0];
      const key = keys[0];
      const last = heap[--size];
      const lastKey = keys[size];
      let hole = 0;
      for (let child = 1; child < size; child = hole * 2 + 1) {
        if (child + 1 < size && keys[child + 1] < keys[child]) child++;
        if (keys[child] >= lastKey) break;
        heap[hole] = heap[child];
        keys[hole] = keys[child];
        hole = child;
      }
      heap[hole] = last;
      keys[hole] = lastKey;
      if (key > far[at]) continue;
      for (let d = 0; d < 8; d++) {
        // `from` steps in direction `d` and arrives at `at`.
        const from = at - DX[d] - DY[d] * SIZE;
        if (!walks(from, at)) continue;
        let long = 1;
        if (d & 1) {
          const a = from + DX[d];
          const b = from + DY[d] * SIZE;
          if (tiles[from] === "L" || !walks(from, a) || !walks(from, b) || !walks(a, at) || !walks(b, at)) continue;
          if (cost[a] > 2.5 && tiles[a] !== "." || cost[b] > 2.5 && tiles[b] !== ".") continue;
          long = 1.42;
        }
        const drop = floor[from] - floor[at];
        const climb = floor[at] - floor[from] > STEP_UP ? 2 : 0;
        const total = key + cost[at] * long + climb + (drop > 4 ? 12 : 0);
        if (total >= far[from] - 1e-4) continue;
        far[from] = total;
        next[from] = d;
        let i = size++;
        while (i) {
          const up = (i - 1) >> 1;
          if (keys[up] <= total) break;
          heap[i] = heap[up];
          keys[i] = keys[up];
          i = up;
        }
        heap[i] = from;
        keys[i] = total;
      }
    }
    return next;
  }

  /** The open tile nearest a place, or -1. @param {number} x @param {number} y */
  function openTile(x, y) {
    const tx = Math.min(SIZE - 1, Math.max(0, Math.floor(x / TILE)));
    const ty = Math.min(SIZE - 1, Math.max(0, Math.floor(y / TILE)));
    if (cost[ty * SIZE + tx]) return ty * SIZE + tx;
    let best = -1;
    let least = Infinity;
    for (let j = Math.max(0, ty - 3); j <= Math.min(SIZE - 1, ty + 3); j++) {
      for (let i = Math.max(0, tx - 3); i <= Math.min(SIZE - 1, tx + 3); i++) {
        const away = Math.hypot((i + 0.5) * TILE - x, (j + 0.5) * TILE - y);
        if (cost[j * SIZE + i] && away < least) (least = away), (best = j * SIZE + i);
      }
    }
    return best;
  }

  /**
   * The next points on the way from one place to another: the next tile, then each place the way bends.
   * Empty when there is no way.
   * @param {number} x @param {number} y @param {number} toX @param {number} toY
   */
  return function route(x, y, toX, toY) {
    let at = openTile(x, y);
    const goal = openTile(toX, toY);
    /** @type {{ x: number, y: number }[]} */
    const points = [];
    if (at < 0 || goal < 0) return points;
    let next = fields.get(goal);
    if (!next) fields.set(goal, (next = spread(goal)));
    let before = -1;
    for (let k = 0; k < 60 && at !== goal; k++) {
      const d = next[at];
      if (d === NONE) return points;
      if (d !== before && k > 1) points.push(middle(at));
      if (points.length >= POINTS) return points;
      at += DX[d] + DY[d] * SIZE;
      if (k === 0) points.push(middle(at));
      before = d;
    }
    points.push(at === goal && cost[Math.floor(toY / TILE) * SIZE + Math.floor(toX / TILE)] ? { x: toX, y: toY } : middle(at));
    return points;
  };
}

/** @param {number} i */
const middle = (i) => ({ x: ((i % SIZE) + 0.5) * TILE, y: (Math.floor(i / SIZE) + 0.5) * TILE });
