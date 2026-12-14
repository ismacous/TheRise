import type { Connectivity } from './connectivity';
import type { TileMap } from './tilemap';
import { TERRAIN } from './types';

/**
 * Binary min-heap of tile indices keyed by f-score.
 *
 * The key travels with the entry. It used to live in an array indexed by
 * tile, so pushing a tile again with a better score rewrote the key of the
 * stale entry still sitting in the heap, which then sat out of order and was
 * popped late: the search came out of the cheapest end of a heap that no
 * longer had one.
 */
export class MinHeap {
  private items: Int32Array;
  private keys: Float64Array;
  private n = 0;

  constructor(capacity: number) {
    this.items = new Int32Array(Math.max(16, capacity));
    this.keys = new Float64Array(Math.max(16, capacity));
  }

  clear(): void {
    this.n = 0;
  }

  get size(): number {
    return this.n;
  }

  push(node: number, key: number): void {
    if (this.n === this.items.length) this.grow();
    const items = this.items;
    const keys = this.keys;
    let i = this.n++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      items[i] = items[p];
      keys[i] = keys[p];
      i = p;
    }
    items[i] = node;
    keys[i] = key;
  }

  pop(): number {
    const items = this.items;
    const keys = this.keys;
    const top = items[0];
    const n = --this.n;
    if (n > 0) {
      const node = items[n];
      const key = keys[n];
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        if (l >= n) break;
        const r = l + 1;
        const m = r < n && keys[r] < keys[l] ? r : l;
        if (keys[m] >= key) break;
        items[i] = items[m];
        keys[i] = keys[m];
        i = m;
      }
      items[i] = node;
      keys[i] = key;
    }
    return top;
  }

  private grow(): void {
    const items = new Int32Array(this.items.length * 2);
    const keys = new Float64Array(this.keys.length * 2);
    items.set(this.items);
    keys.set(this.keys);
    this.items = items;
    this.keys = keys;
  }
}

const SQRT2 = Math.SQRT2;
const WATER = TERRAIN.WATER;

/** Same test as `TileMap.walkable`, on an index already known to be on the map. */
function open8(terrain: Uint8Array, blocker: Int32Array, i: number): boolean {
  return terrain[i] !== WATER && blocker[i] === -1;
}
/** Neighbour offsets: four straight steps, then four diagonals. */
const OX = [1, -1, 0, 0, 1, 1, -1, -1];
const OY = [0, 0, 1, -1, 1, -1, 1, -1];
/** Seconds-worth of ticks a target that could not be reached is left alone. */
const REFUSED_TICKS = 20;
/** Side of the square a refusal covers around the start, in tiles. */
const REFUSED_CELL = 8;

/**
 * Grid A* with road-aware costs. Buffers are allocated once and reused, so a
 * search costs no garbage even with hundreds of villagers.
 *
 * Three guards keep a village of four hundred from spending its frame here:
 *
 * - a target in another connected component (a shoal out in the lake, a house
 *   walled in by trees) is refused at once, see `Connectivity`;
 * - a target the search could not reach is not searched for again from the
 *   same neighbourhood for a couple of seconds;
 * - the per-tick allowance is counted in explored nodes, not in searches: one
 *   search across the map costs what three hundred short hops do.
 */
export class PathFinder {
  private map: TileMap;
  private conn: Connectivity | null;
  private gScore: Float32Array;
  private cameFrom: Int32Array;
  private stamp: Int32Array;
  private closed: Uint8Array;
  private open: MinHeap;
  private ok = new Uint8Array(8);
  private run = 0;
  private tick = 0;
  /** Start neighbourhood × goal tile → tick until which it is not retried. */
  private refused = new Map<number, number>();
  private cellCols: number;
  /** Soft cap on expanded nodes so one bad request cannot stall a frame. */
  maxNodes = 9000;

  /** Diagnostics for the perf overlay. */
  lastExpanded = 0;
  searches = 0;
  /** True when the last request was refused because the goal cannot be reached. */
  lastUnreachable = false;
  /** Requests refused by component or by the refusal cache, for diagnostics. */
  rejected = 0;
  /**
   * Nodes the pathfinder may still explore this tick. A village of four
   * hundred people asks for hundreds of paths a second; spreading them over a
   * few ticks is invisible in play (villagers keep walking straight
   * meanwhile) and keeps the frame budget predictable. A search may overdraw
   * it; the debt is paid back from the next ticks' allowance.
   */
  budget = 0;
  budgetPerTick = 4000;
  /** Requests refused this tick, for diagnostics. */
  deferred = 0;

  constructor(map: TileMap, conn: Connectivity | null = null) {
    this.map = map;
    this.conn = conn;
    const n = map.width * map.height;
    this.gScore = new Float32Array(n);
    this.cameFrom = new Int32Array(n);
    this.stamp = new Int32Array(n).fill(-1);
    this.closed = new Uint8Array(n);
    this.open = new MinHeap(1024);
    this.cellCols = Math.ceil(map.width / REFUSED_CELL);
  }

  private heuristic(ax: number, ay: number, bx: number, by: number): number {
    const dx = Math.abs(ax - bx);
    const dy = Math.abs(ay - by);
    // Octile distance, slightly weighted to bias toward straight-ish routes.
    return (dx + dy) + (SQRT2 - 2) * Math.min(dx, dy);
  }

  /** Called once per simulation tick to replenish the search allowance. */
  beginTick(): void {
    this.tick++;
    this.budget = Math.min(this.budgetPerTick, this.budget + this.budgetPerTick);
    if (this.refused.size > 4096) {
      for (const [k, until] of this.refused) if (until <= this.tick) this.refused.delete(k);
    }
  }

  /**
   * Returns a compact array of tile indices from start to goal (inclusive of
   * goal, exclusive of start), or null when unreachable.
   *
   * `goalRadius` lets a caller path "next to" a blocked tile such as a tree.
   */
  find(sx: number, sy: number, gx: number, gy: number, goalRadius = 0): Int32Array | null {
    this.lastUnreachable = false;
    this.lastExpanded = 0;
    if (this.budget <= 0) {
      this.deferred++;
      return null;
    }
    const map = this.map;
    sx = Math.floor(sx);
    sy = Math.floor(sy);
    gx = Math.floor(gx);
    gy = Math.floor(gy);
    if (!map.inBounds(sx, sy) || !map.inBounds(gx, gy)) return null;

    const start = map.idx(sx, sy);
    const goal = map.idx(gx, gy);
    if (start === goal) return new Int32Array(0);

    // Another component: no path exists, and finding that out by search would
    // cost the whole node allowance.
    const conn = this.conn;
    const from = conn ? conn.componentOf(start) : 0;
    if (conn && from !== 0) {
      if (!conn.reachesNear(from, gx, gy, goalRadius)) {
        this.lastUnreachable = true;
        this.rejected++;
        return null;
      }
    }
    const refusedKey =
      goal * this.cellCols * this.cellCols +
      Math.floor(sy / REFUSED_CELL) * this.cellCols +
      Math.floor(sx / REFUSED_CELL);
    const until = this.refused.get(refusedKey);
    if (until !== undefined) {
      if (until > this.tick) {
        this.rejected++;
        return null;
      }
      this.refused.delete(refusedKey);
    }

    this.run++;
    this.searches++;
    const run = this.run;
    const { gScore, cameFrom, stamp, closed, open } = this;
    open.clear();

    stamp[start] = run;
    gScore[start] = 0;
    cameFrom[start] = -1;
    closed[start] = 0;
    open.push(start, this.heuristic(sx, sy, gx, gy));

    const W = map.width;
    const H = map.height;
    const terrain = map.terrain;
    const blocker = map.blocker;
    let expanded = 0;
    let bestNode = -1;
    let bestH = Infinity;

    while (open.size > 0) {
      const current = open.pop();
      if (closed[current] === 1 && stamp[current] === run) continue;
      closed[current] = 1;
      stamp[current] = run;
      expanded++;

      const cx = current % W;
      const cy = (current / W) | 0;
      const h = this.heuristic(cx, cy, gx, gy);
      if (h < bestH) {
        bestH = h;
        bestNode = current;
      }

      if (current === goal || (goalRadius > 0 && h <= goalRadius)) {
        this.finish(expanded);
        return this.reconstruct(current, start);
      }
      if (expanded > this.maxNodes) break;

      // Which of the eight neighbours can be stepped onto. A diagonal needs
      // both straight tiles beside it open: no cutting corners between two
      // blocked tiles. Read straight from the map arrays: this loop runs a
      // few million times a minute in a large village.
      const east = cx + 1 < W && terrain[current + 1] !== WATER && blocker[current + 1] === -1;
      const west = cx > 0 && terrain[current - 1] !== WATER && blocker[current - 1] === -1;
      const south = cy + 1 < H && terrain[current + W] !== WATER && blocker[current + W] === -1;
      const north = cy > 0 && terrain[current - W] !== WATER && blocker[current - W] === -1;
      const ok = this.ok;
      ok[0] = east ? 1 : 0;
      ok[1] = west ? 1 : 0;
      ok[2] = south ? 1 : 0;
      ok[3] = north ? 1 : 0;
      ok[4] = east && south && open8(terrain, blocker, current + W + 1) ? 1 : 0;
      ok[5] = east && north && open8(terrain, blocker, current - W + 1) ? 1 : 0;
      ok[6] = west && south && open8(terrain, blocker, current + W - 1) ? 1 : 0;
      ok[7] = west && north && open8(terrain, blocker, current - W - 1) ? 1 : 0;
      const g = gScore[current];

      for (let d = 0; d < 8; d++) {
        if (ok[d] === 0) continue;
        const nx = cx + OX[d];
        const ny = cy + OY[d];
        const n = ny * W + nx;
        if (stamp[n] === run && closed[n] === 1) continue;
        const step = (d < 4 ? 1 : SQRT2) * map.moveCost(nx, ny);
        const tentative = g + step;
        if (stamp[n] === run && tentative >= gScore[n]) continue;

        stamp[n] = run;
        closed[n] = 0;
        gScore[n] = tentative;
        cameFrom[n] = current;
        open.push(n, tentative + this.heuristic(nx, ny, gx, gy) * 1.02);
      }
    }

    this.finish(expanded);
    // The goal was not reached: do not ask again from here for a while.
    this.refused.set(refusedKey, this.tick + REFUSED_TICKS);
    // Every tile the components promised was explored and none was the goal:
    // the labels are out of date (something wrote the map behind their back).
    if (open.size === 0 && conn && from !== 0) conn.invalidate();
    // Partial path: walking most of the way beats standing still.
    if (bestNode !== -1 && bestNode !== start && bestH < 1e9) {
      return this.reconstruct(bestNode, start);
    }
    return null;
  }

  private finish(expanded: number): void {
    this.lastExpanded = expanded;
    this.budget -= expanded + 1;
  }

  private reconstruct(goal: number, start: number): Int32Array {
    const out: number[] = [];
    let cur = goal;
    let guard = 0;
    while (cur !== start && cur !== -1 && guard++ < 100000) {
      out.push(cur);
      cur = this.cameFrom[cur];
    }
    out.reverse();
    return Int32Array.from(out);
  }

  /** Cheap line-of-walk test used to skip A* for short, clear hops. */
  straightWalkable(ax: number, ay: number, bx: number, by: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 1.4);
    if (steps === 0) return true;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = Math.floor(ax + dx * t);
      const y = Math.floor(ay + dy * t);
      if (!this.map.walkable(x, y)) return false;
    }
    return true;
  }
}
