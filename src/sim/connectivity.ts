import type { TileMap } from './tilemap';
import { TERRAIN } from './types';

/**
 * Which tiles can reach which, on foot.
 *
 * Every walkable tile carries the label of its connected component (four-way
 * adjacency: A* never cuts a corner between two blocked tiles, so a diagonal
 * step never joins what the four neighbours do not). A path request between
 * two components is then refused in constant time instead of exploring the
 * pathfinder's whole node allowance — which is what a fisherman casting at a
 * shoal in the middle of a lake, or a villager whose house the foresters had
 * walled in, used to cost the village fourteen times a tick.
 *
 * Walkability only changes when a tree or a rock appears or goes (buildings
 * are walked through), so the labelling follows `World.addNode` and
 * `World.killNode`:
 *
 * - a tile that opens up joins its neighbours' labels, through a union-find
 *   over labels, so felling a whole forest never triggers a relabel;
 * - a tile that closes either cannot split anything (its open neighbours stay
 *   linked through the ring around it, see `canCloseSafely`), or marks the
 *   labelling dirty and the next query relabels the map — one flood fill of
 *   forty thousand tiles, well under a millisecond, and rare since foresters
 *   no longer plant anywhere that could split a component.
 */
export class Connectivity {
  private map: TileMap;
  /** Raw label per tile, 0 when not walkable. Resolve through `root`. */
  private label: Int32Array;
  /** Union-find parent per label; index 0 is unused. */
  private parent: number[] = [0];
  private dirty = true;
  private stack: Int32Array;
  /**
   * Bumped by every relabel. Anything cached against components (a fishing
   * spot, a refused target) compares against it.
   */
  version = 0;
  /** Bumped by every tile that opens up, for caches of "nowhere to stand". */
  openings = 0;

  constructor(map: TileMap) {
    this.map = map;
    this.label = new Int32Array(map.width * map.height);
    this.stack = new Int32Array(map.width * map.height);
  }

  /** Forces a full relabel on next use; for code that writes the map raw. */
  invalidate(): void {
    this.dirty = true;
  }

  /** Component of tile (x, y), 0 when the tile is not walkable. */
  componentAt(x: number, y: number): number {
    if (!this.map.inBounds(x, y)) return 0;
    return this.componentOf(this.map.idx(x, y));
  }

  componentOf(i: number): number {
    if (this.dirty) this.relabel();
    const l = this.label[i];
    return l === 0 ? 0 : this.root(l);
  }

  /**
   * True when some tile within `radius` (octile distance, as the pathfinder
   * measures it) of (gx, gy) shares `comp`. A search that may stop "next to"
   * a blocked goal can succeed through any of them.
   */
  reachesNear(comp: number, gx: number, gy: number, radius: number): boolean {
    if (comp === 0) return true;
    const r = Math.ceil(radius);
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i++) {
        const dx = Math.abs(i);
        const dy = Math.abs(j);
        if (dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy) > radius + 1e-6) continue;
        if (this.componentAt(gx + i, gy + j) === comp) return true;
      }
    }
    return false;
  }

  /** A blocker was removed from tile i: it may join several components. */
  opened(i: number): void {
    this.openings++;
    if (this.dirty) return;
    const map = this.map;
    if (!map.walkable(i % map.width, (i / map.width) | 0)) return;
    if (this.label[i] !== 0) return;
    const x = i % map.width;
    const y = (i / map.width) | 0;
    let mine = 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d];
      const ny = y + DY[d];
      if (!map.inBounds(nx, ny)) continue;
      const l = this.label[map.idx(nx, ny)];
      if (l === 0) continue;
      const r = this.root(l);
      if (mine === 0) mine = r;
      else if (r !== mine) {
        // Join the two: the smaller label wins so the result never depends on
        // which neighbour was looked at first.
        const lo = Math.min(r, mine);
        const hi = Math.max(r, mine);
        this.parent[hi] = lo;
        mine = lo;
      }
    }
    if (mine === 0) {
      mine = this.parent.length;
      this.parent.push(mine);
    }
    this.label[i] = mine;
  }

  /** A blocker was put on tile i. */
  closed(i: number): void {
    if (this.dirty) return;
    const x = i % this.map.width;
    const y = (i / this.map.width) | 0;
    if (this.label[i] === 0) return;
    const safe = canCloseSafely(this.map, x, y);
    this.label[i] = 0;
    if (!safe) this.dirty = true;
  }

  private root(l: number): number {
    const parent = this.parent;
    let r = l;
    while (parent[r] !== r) r = parent[r];
    // Path compression keeps later lookups flat.
    while (parent[l] !== r) {
      const next = parent[l];
      parent[l] = r;
      l = next;
    }
    return r;
  }

  private relabel(): void {
    this.dirty = false;
    this.version++;
    const map = this.map;
    const W = map.width;
    const H = map.height;
    const terrain = map.terrain;
    const blocker = map.blocker;
    const label = this.label;
    label.fill(0);
    this.parent = [0];
    const stack = this.stack;
    const open = (k: number) => terrain[k] !== TERRAIN.WATER && blocker[k] === -1;
    for (let start = 0; start < label.length; start++) {
      if (label[start] !== 0 || !open(start)) continue;
      const id = this.parent.length;
      this.parent.push(id);
      label[start] = id;
      let top = 0;
      stack[top++] = start;
      while (top > 0) {
        const cur = stack[--top];
        const cx = cur % W;
        if (cx + 1 < W && label[cur + 1] === 0 && open(cur + 1)) {
          label[cur + 1] = id;
          stack[top++] = cur + 1;
        }
        if (cx > 0 && label[cur - 1] === 0 && open(cur - 1)) {
          label[cur - 1] = id;
          stack[top++] = cur - 1;
        }
        if (cur + W < W * H && label[cur + W] === 0 && open(cur + W)) {
          label[cur + W] = id;
          stack[top++] = cur + W;
        }
        if (cur >= W && label[cur - W] === 0 && open(cur - W)) {
          label[cur - W] = id;
          stack[top++] = cur - W;
        }
      }
    }
  }
}

const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];
/** The eight tiles around a tile, walked in a ring: E, SE, S, SW, W, NW, N, NE. */
const RING_X = [1, 1, 0, -1, -1, -1, 0, 1];
const RING_Y = [0, 1, 1, 1, 0, -1, -1, -1];

/**
 * True when blocking (x, y) cannot cut any two tiles apart: every open
 * neighbour of the tile stays linked to the others by a walk around the eight
 * tiles that surround it. Conservative — a longer detour might exist — which is
 * exactly what a forester planting a sapling wants. The tile itself is not
 * looked at, so the question can be asked before or after it is filled.
 */
export function canCloseSafely(map: TileMap, x: number, y: number): boolean {
  // Count runs of open orthogonal neighbours joined through the ring. Walking
  // the ring, an orthogonal neighbour starts a new group unless the previous
  // orthogonal one is reachable through the corner between them.
  const open: boolean[] = [];
  for (let k = 0; k < 8; k++) open.push(map.walkable(x + RING_X[k], y + RING_Y[k]));
  let orthOpen = 0;
  let links = 0;
  for (let k = 0; k < 8; k += 2) {
    if (!open[k]) continue;
    orthOpen++;
    const corner = (k + 1) % 8;
    const next = (k + 2) % 8;
    if (open[corner] && open[next]) links++;
  }
  if (orthOpen <= 1) return true;
  // All four open and all four corners open forms a cycle: four links for four
  // tiles, still one group.
  return orthOpen - Math.min(links, orthOpen - 1) <= 1;
}
