import { describe, it, expect } from 'vitest';
import { createNewGame } from '../src/sim/simulation';
import { MinHeap } from '../src/sim/pathfinding';
import { computeModifiers } from '../src/sim/modifiers';
import { workerSlots } from '../src/sim/levels';
import { updateNature } from '../src/sim/nature';
import { siteCost } from '../src/sim/build';
import type { GoodId } from '../src/data/goods';
import type { ResearchId } from '../src/data/research';
import {
  STUCK_LIMIT,
  createVillager,
  findHarvestNode,
  harvestStandPoint,
} from '../src/sim/villagers';
import { TERRAIN, type Building, type ResourceNode } from '../src/sim/types';
import type { World } from '../src/sim/world';

// ── Helpers ────────────────────────────────────────────────────────────────

let fakeId = 5_000_000;

/** Plants a full-grown tree through the proper API, so every index sees it. */
function wallTile(w: World, x: number, y: number): ResourceNode {
  const n: ResourceNode = {
    id: fakeId++,
    kind: 'tree',
    x,
    y,
    amount: 1,
    maxAmount: 1,
    variant: 0,
    growth: 1,
    alive: true,
    claimedBy: 0,
  };
  w.addNode(n);
  return n;
}

/** A clear, building-free square of open ground some way from the start. */
function openSquare(w: World, half: number, minDist = 14): [number, number] {
  const sx = Math.floor(w.startX);
  const sy = Math.floor(w.startY);
  for (let r = minDist; r < 70; r++) {
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i++) {
        if (Math.abs(i) !== r && Math.abs(j) !== r) continue;
        const cx = sx + i;
        const cy = sy + j;
        let ok = true;
        for (let y = cy - half - 1; y <= cy + half + 1 && ok; y++) {
          for (let x = cx - half - 1; x <= cx + half + 1 && ok; x++) {
            if (!w.map.inBounds(x, y) || !w.map.walkable(x, y)) ok = false;
            else if (w.map.occupancy[w.map.idx(x, y)] !== -1) ok = false;
          }
        }
        if (ok) return [cx, cy];
      }
    }
  }
  throw new Error('no open ground');
}

/** Rings (cx, cy) with trees at Chebyshev distance `r`. */
function ring(w: World, cx: number, cy: number, r: number): ResourceNode[] {
  const out: ResourceNode[] = [];
  for (let j = -r; j <= r; j++) {
    for (let i = -r; i <= r; i++) {
      if (Math.abs(i) !== r && Math.abs(j) !== r) continue;
      out.push(wallTile(w, cx + i, cy + j));
    }
  }
  return out;
}

/** Independent flood fill: tiles reachable on foot from (x, y). */
function reachable(w: World, x: number, y: number): Uint8Array {
  const seen = new Uint8Array(w.map.width * w.map.height);
  if (!w.map.walkable(x, y)) return seen;
  const stack = [w.map.idx(x, y)];
  seen[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const tx = i % w.map.width;
    const ty = (i / w.map.width) | 0;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = tx + dx;
      const ny = ty + dy;
      if (!w.map.walkable(nx, ny)) continue;
      const k = w.map.idx(nx, ny);
      if (seen[k]) continue;
      seen[k] = 1;
      stack.push(k);
    }
  }
  return seen;
}

function townHall(w: World): Building {
  return w.buildingList.find((b) => b.def === 'town_hall')!;
}

function grantAll(w: World, ...ids: ResearchId[]): void {
  for (const id of ids) w.research.completed.add(id);
  w.modifiers = computeModifiers(w.research.completed);
}

function staff(w: World, b: Building): void {
  while (b.workers.length < workerSlots(b) && w.assignWorker(b.id)) {
    /* fill every slot */
  }
}

// ── SIM-m13 ────────────────────────────────────────────────────────────────

describe('A* open list', () => {
  it('pops the cheapest entry even after a node is pushed again with a better key', () => {
    const heap = new MinHeap(16);
    heap.push(5, 10);
    heap.push(3, 8);
    heap.push(7, 9);
    // Node 5 found again by a shorter route: the stale entry must not borrow
    // the new key while sitting where the old one put it.
    heap.push(5, 1);
    const order: number[] = [];
    while (heap.size > 0) order.push(heap.pop());
    expect(order[0]).toBe(5);
    expect(order.slice(1, 3)).toEqual([3, 7]);
  });
});

// ── JEU-M8 ─────────────────────────────────────────────────────────────────

describe('connected components', () => {
  it('refuses a search into a walled pocket without exploring the map', () => {
    const sim = createNewGame({ seed: 'pocket' });
    const w = sim.world;
    const [cx, cy] = openSquare(w, 3);
    const walls = ring(w, cx, cy, 3);
    const hall = townHall(w);
    const from = w.entranceOf(hall);
    const pf = w.pathfinder;
    pf.beginTick();
    const res = pf.find(from.x, from.y, cx + 0.5, cy + 0.5, 1.5);
    expect(res).toBeNull();
    expect(pf.lastExpanded).toBeLessThan(10);

    // Fell one tree of the wall: the pocket joins the village again.
    w.killNode(walls[1].id);
    pf.beginTick();
    const open = pf.find(from.x, from.y, cx + 0.5, cy + 0.5, 1.5);
    expect(open).not.toBeNull();
    const last = open![open!.length - 1];
    expect(Math.hypot((last % w.map.width) - cx, Math.floor(last / w.map.width) - cy)).toBeLessThan(2.2);
  });

  it('sees a pocket closed by a sapling planted after the map was labelled', () => {
    const sim = createNewGame({ seed: 'pocket-2' });
    const w = sim.world;
    const [cx, cy] = openSquare(w, 3);
    const walls = ring(w, cx, cy, 3);
    // Reopen, label, then close again: the split must be noticed.
    w.killNode(walls[5].id);
    const hall = townHall(w);
    const from = w.entranceOf(hall);
    w.pathfinder.beginTick();
    expect(w.pathfinder.find(from.x, from.y, cx + 0.5, cy + 0.5, 1.5)).not.toBeNull();
    wallTile(w, walls[5].x, walls[5].y);
    w.pathfinder.beginTick();
    expect(w.pathfinder.find(from.x, from.y, cx + 0.5, cy + 0.5, 1.5)).toBeNull();
    expect(w.pathfinder.lastExpanded).toBeLessThan(10);
  });

  it('charges the tick budget by explored nodes, not by searches', () => {
    const sim = createNewGame({ seed: 'budget' });
    const w = sim.world;
    const pf = w.pathfinder;
    const hall = townHall(w);
    const from = w.entranceOf(hall);
    const [gx, gy] = openSquare(w, 1, 30);
    pf.beginTick();
    const before = pf.budget;
    pf.find(from.x, from.y, gx + 0.5, gy + 0.5, 1.5);
    expect(pf.lastExpanded).toBeGreaterThan(20);
    expect(before - pf.budget).toBeGreaterThanOrEqual(pf.lastExpanded);
  });

  it('remembers a target it could not reach instead of searching again at once', () => {
    const sim = createNewGame({ seed: 'budget' });
    const w = sim.world;
    const pf = w.pathfinder;
    const hall = townHall(w);
    const from = w.entranceOf(hall);
    const [gx, gy] = openSquare(w, 1, 30);
    pf.maxNodes = 25;
    pf.beginTick();
    pf.find(from.x, from.y, gx + 0.5, gy + 0.5, 1.5);
    const searches = pf.searches;
    pf.beginTick();
    pf.find(from.x, from.y, gx + 0.5, gy + 0.5, 1.5);
    expect(pf.searches).toBe(searches);
  });
});

// ── JEU-M9 ─────────────────────────────────────────────────────────────────

describe('placement access', () => {
  it('refuses a building whose door opens into a pocket cut off from the town hall', () => {
    const sim = createNewGame({ seed: 'enclave' });
    const w = sim.world;
    const [cx, cy] = openSquare(w, 3);
    // A well is 1x1 or 2x2: a ring at distance 3 leaves free tiles around it,
    // but none of them lead anywhere.
    ring(w, cx, cy, 3);
    const check = w.canPlace('well', cx, cy);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/accès|hôtel de ville/i);
    expect(w.hasAccess(cx, cy, 1, 1)).toBe(false);
  });

  it('still accepts an ordinary spot in the open', () => {
    const sim = createNewGame({ seed: 'enclave' });
    const w = sim.world;
    const [cx, cy] = openSquare(w, 3);
    expect(w.canPlace('well', cx, cy).ok).toBe(true);
  });
});

// ── JEU-C1 ─────────────────────────────────────────────────────────────────

describe('fishermen', () => {
  it('never sends a fisherman to a shoal with nowhere on land to cast from', () => {
    const sim = createNewGame({ seed: 'vallee-3' });
    const w = sim.world;
    for (const n of w.nodes.values()) {
      if (n.kind !== 'fish_shoal') continue;
      const s = harvestStandPoint(w, n);
      if (!w.map.walkable(Math.floor(s.x), Math.floor(s.y))) continue;
      expect(w.map.terrain[w.map.idx(Math.floor(s.x), Math.floor(s.y))]).not.toBe(TERRAIN.WATER);
    }
    // Every hut on this shore: whatever the hut picks must be fishable from land.
    grantAll(w, 'r_fishing');
    let huts = 0;
    for (let y = 2; y < w.map.height - 4 && huts < 25; y += 3) {
      for (let x = 2; x < w.map.width - 4 && huts < 25; x += 3) {
        if (!w.canPlace('fisher_hut', x, y).ok) continue;
        const b = w.place('fisher_hut', x, y, 0, true);
        if (!b) continue;
        huts++;
        const v = createVillager(w, b.cx, b.cy, 10);
        const n = findHarvestNode(w, b, v);
        if (n) {
          const s = harvestStandPoint(w, n);
          expect(w.map.walkable(Math.floor(s.x), Math.floor(s.y))).toBe(true);
        }
      }
    }
    expect(huts).toBeGreaterThan(3);
  });

  it('keeps a hut beside an offshore shoal fishing, without flooding the pathfinder', () => {
    const sim = createNewGame({ seed: 'vallee-3' });
    const w = sim.world;
    grantAll(w, 'r_fishing');
    // The audit's spot: the nearest shoal sits more than three tiles out.
    let spot: [number, number] | null = null;
    for (let y = 2; y < w.map.height - 4 && !spot; y++) {
      for (let x = 2; x < w.map.width - 4 && !spot; x++) {
        if (!w.canPlace('fisher_hut', x, y).ok) continue;
        let nearest: ResourceNode | null = null;
        let nd = 1e9;
        for (const n of w.nodes.values()) {
          if (n.kind !== 'fish_shoal') continue;
          const d = Math.hypot(n.x - (x + 1), n.y - (y + 1));
          if (d < nd) {
            nd = d;
            nearest = n;
          }
        }
        if (!nearest || nd >= 10) continue;
        let shore = false;
        for (let j = -3; j <= 3 && !shore; j++) {
          for (let i = -3; i <= 3 && !shore; i++) {
            if (w.map.walkable(Math.floor(nearest.x) + i, Math.floor(nearest.y) + j)) shore = true;
          }
        }
        if (!shore) spot = [x, y];
      }
    }
    expect(spot).not.toBeNull();
    const b = w.place('fisher_hut', spot![0], spot![1], 0, true)!;
    staff(w, b);
    const pf = w.pathfinder;
    const find = pf.find.bind(pf);
    let explored = 0;
    pf.find = (...a: Parameters<typeof find>) => {
      const r = find(...a);
      explored += pf.lastExpanded;
      return r;
    };
    let fish = 0;
    for (let i = 0; i < 6000; i++) {
      sim.tick(0.1);
      fish += b.output.tally.fish ?? 0;
      b.output.tally.fish = 0;
    }
    // Ten minutes of two fishermen this far from the larder: a hut on an
    // ordinary bank lands about fifty. It used to land nine.
    expect(fish).toBeGreaterThan(30);
    expect(explored).toBeLessThan(400_000);
  }, 60000);

  it('does not walk straight back to the node it just gave up on', () => {
    const sim = createNewGame({ seed: 'woods' });
    const w = sim.world;
    const hall = townHall(w);
    let camp: Building | null = null;
    for (let r = 6; r < 30 && !camp; r++) {
      for (let a = 0; a < 16 && !camp; a++) {
        const x = Math.round(hall.cx + Math.cos((a / 16) * Math.PI * 2) * r);
        const y = Math.round(hall.cy + Math.sin((a / 16) * Math.PI * 2) * r);
        if (w.canPlace('woodcutter_camp', x, y).ok) camp = w.place('woodcutter_camp', x, y, 0, true);
      }
    }
    expect(camp).not.toBeNull();
    staff(w, camp!);
    const v = w.villagerById.get(camp!.workers[0])!;
    let guard = 0;
    while (!(v.task.kind === 'harvest' && v.task.nodeId) && guard++ < 400) sim.tick(0.1);
    const failed = v.task.nodeId!;
    expect(failed).toBeTruthy();
    v.stuckTimer = STUCK_LIMIT + 1;
    sim.tick(0.1);
    guard = 0;
    while (!(v.task.kind === 'harvest' && v.task.nodeId) && guard++ < 400) sim.tick(0.1);
    expect(v.task.nodeId).toBeTruthy();
    expect(v.task.nodeId).not.toBe(failed);
  });
});

// ── JEU-C2 ─────────────────────────────────────────────────────────────────

describe('foresters', () => {
  it('plant around the village, never against it, and never wall anyone in', () => {
    const sim = createNewGame({ seed: 'the-rise' });
    const w = sim.world;
    grantAll(w, 'r_forestry');
    w.treasury = 1e5;
    const hall = townHall(w);
    // A camp right beside the village, so the planting circle covers it.
    let camp: Building | null = null;
    for (let r = 5; r < 20 && !camp; r++) {
      for (let a = 0; a < 16 && !camp; a++) {
        const x = Math.round(hall.cx + Math.cos((a / 16) * Math.PI * 2) * r);
        const y = Math.round(hall.cy + Math.sin((a / 16) * Math.PI * 2) * r);
        if (w.canPlace('woodcutter_camp', x, y).ok) camp = w.place('woodcutter_camp', x, y, 0, true);
      }
    }
    expect(camp).not.toBeNull();
    let hut: Building | null = null;
    for (let r = 2; r < 12 && !hut; r++) {
      for (let a = 0; a < 16 && !hut; a++) {
        const x = Math.round(camp!.cx + Math.cos((a / 16) * Math.PI * 2) * r);
        const y = Math.round(camp!.cy + Math.sin((a / 16) * Math.PI * 2) * r);
        if (w.canPlace('forester_hut', x, y).ok) hut = w.place('forester_hut', x, y, 0, true);
      }
    }
    expect(hut).not.toBeNull();
    staff(w, hut!);
    expect(hut!.workers.length).toBeGreaterThan(0);

    const doors = new Map<number, { x: number; y: number }>();
    for (const b of w.buildingList) doors.set(b.id, w.entranceOf(b));
    const hallDoor = doors.get(hall.id)!;
    const before = reachable(w, Math.floor(hallDoor.x), Math.floor(hallDoor.y));
    const reachableBefore = w.buildingList.filter((b) => {
      const d = doors.get(b.id)!;
      return before[w.map.idx(Math.floor(d.x), Math.floor(d.y))] === 1;
    });
    const ids = new Set(w.nodes.keys());

    // A long working season in one go: five hundred saplings' worth of work.
    hut!.work = 4 * 500;
    updateNature(w, 0);

    const planted = [...w.nodes.values()].filter((n) => !ids.has(n.id) && n.kind === 'tree');
    // Still a forester: well over a hundred saplings around a busy village.
    expect(planted.length).toBeGreaterThan(100);
    for (const n of planted) {
      const i = w.map.idx(n.x, n.y);
      expect(w.map.road[i]).toBe(0);
      for (let j = -2; j <= 2; j++) {
        for (let k = -2; k <= 2; k++) {
          expect(w.map.occupancy[w.map.idx(n.x + k, n.y + j)]).toBe(-1);
        }
      }
      for (const d of doors.values()) {
        const far = Math.max(Math.abs(Math.floor(d.x) - n.x), Math.abs(Math.floor(d.y) - n.y));
        expect(far).toBeGreaterThan(2);
      }
    }

    // Nobody who could walk to the town hall before is cut off now.
    const after = reachable(w, Math.floor(hallDoor.x), Math.floor(hallDoor.y));
    for (const b of reachableBefore) {
      const d = doors.get(b.id)!;
      expect(after[w.map.idx(Math.floor(d.x), Math.floor(d.y))]).toBe(1);
    }

    // The planted circle stays a wood you can walk through.
    let land = 0;
    let blocked = 0;
    for (let y = Math.floor(hut!.cy) - 15; y <= hut!.cy + 15; y++) {
      for (let x = Math.floor(hut!.cx) - 15; x <= hut!.cx + 15; x++) {
        if ((x - hut!.cx) ** 2 + (y - hut!.cy) ** 2 > 225 || !w.map.inBounds(x, y)) continue;
        if (w.map.terrain[w.map.idx(x, y)] === TERRAIN.WATER) continue;
        land++;
        if (!w.map.walkable(x, y)) blocked++;
      }
    }
    expect(blocked / land).toBeLessThan(0.5);
  });
});

// ── SIM-M9 ─────────────────────────────────────────────────────────────────

describe('building sites', () => {
  /** Times `world.villagers` is walked over during `ticks` ticks. */
  function villagerScans(sites: number, ticks: number): number {
    const sim = createNewGame({ seed: 'perf' });
    const w = sim.world;
    w.treasury = 1e6;
    const hall = townHall(w);
    for (let i = 0; i < 300; i++) createVillager(w, hall.cx + (i % 20) - 10, hall.cy + Math.floor(i / 20) - 10, 10);
    for (const v of w.villagers) v.satiety = 100;
    let placed = 0;
    for (let k = 0; k < sites * 3 && placed < sites; k++) {
      const a = (k / Math.max(1, sites)) * Math.PI * 2;
      const r = 12 + (k % 5) * 6;
      const x = Math.round(hall.cx + Math.cos(a) * r);
      const y = Math.round(hall.cy + Math.sin(a) * r);
      if (w.canPlace('shack', x, y).ok && w.place('shack', x, y)) placed++;
    }
    // No logs anywhere: the sites can never be served, builders keep asking.
    for (const b of w.buildingList) delete b.inv.logs;
    w.refreshStockCache();
    for (let i = 0; i < 20; i++) sim.tick(0.1);
    let scans = 0;
    const list = w.villagers;
    const iter = list[Symbol.iterator].bind(list);
    Object.defineProperty(list, Symbol.iterator, {
      configurable: true,
      value: () => {
        scans++;
        return iter();
      },
    });
    for (let i = 0; i < ticks; i++) {
      for (const v of list) v.satiety = 100;
      sim.tick(0.1);
    }
    return scans - ticks;
  }

  it('does not walk the whole village once per site per idle builder', () => {
    const ticks = 60;
    const none = villagerScans(0, ticks);
    const many = villagerScans(40, ticks);
    // A handful of extra passes per tick at most, whatever the number of sites.
    expect((many - none) / ticks).toBeLessThan(4);
  }, 60000);

  it('still caps a site at four builders', () => {
    const sim = createNewGame({ seed: 'crew' });
    const w = sim.world;
    w.treasury = 1e6;
    const hall = townHall(w);
    for (let i = 0; i < 30; i++) createVillager(w, hall.cx + (i % 6) - 3, hall.cy + 4, 10);
    let site: Building | null = null;
    for (let r = 6; r < 30 && !site; r++) {
      for (let a = 0; a < 16 && !site; a++) {
        const x = Math.round(hall.cx + Math.cos((a / 16) * Math.PI * 2) * r);
        const y = Math.round(hall.cy + Math.sin((a / 16) * Math.PI * 2) * r);
        if (w.canPlace('shack', x, y).ok) site = w.place('shack', x, y);
      }
    }
    expect(site).not.toBeNull();
    // Every material on the plot already: everybody wants to build.
    for (const [g, amt] of Object.entries(siteCost(site!))) site!.delivered[g as GoodId] = amt as number;
    let worst = 0;
    for (let i = 0; i < 200; i++) {
      sim.tick(0.1);
      let n = 0;
      for (const v of w.villagers) if (v.task.kind === 'build' && v.task.targetId === site!.id) n++;
      worst = Math.max(worst, n);
    }
    expect(worst).toBeLessThanOrEqual(4);
  }, 30000);
});

// ── SIM-m3 ─────────────────────────────────────────────────────────────────

describe('game in the spatial index', () => {
  it('follows the animals as they roam, and forgets them once killed', () => {
    const sim = createNewGame({ seed: 'opening' });
    const w = sim.world;
    for (let i = 0; i < 3000; i++) sim.tick(0.1);
    const near = (n: ResourceNode, r: number) => {
      let found = false;
      w.nodeGrid.query(n.x, n.y, r, (m) => {
        if (m === n) found = true;
      });
      return found;
    };
    for (const a of w.animals) {
      if (a.alive) expect(near(a, 1)).toBe(true);
    }
    const a = w.animals.find((x) => x.alive)!;
    w.killNode(a.id);
    let ghost = false;
    w.nodeGrid.query(w.map.width / 2, w.map.height / 2, w.map.width, (m) => {
      if (m === a) ghost = true;
    });
    expect(ghost).toBe(false);
  }, 30000);
});

// ── JEU-m3 ─────────────────────────────────────────────────────────────────

describe('nature', () => {
  it('spreads the growth pass over several ticks without slowing the woods', () => {
    const sim = createNewGame({ seed: 'saplings' });
    const w = sim.world;
    const saplings: ResourceNode[] = [];
    const [cx, cy] = openSquare(w, 4, 20);
    for (let j = -4; j <= 4; j += 2) {
      for (let i = -4; i <= 4; i += 2) {
        const n = wallTile(w, cx + i, cy + j);
        n.growth = 0.1;
        saplings.push(n);
      }
    }
    updateNature(w, 0.1);
    const moved = saplings.filter((n) => n.growth > 0.1).length;
    // One tick touches a slice of the map, not all of it.
    expect(moved).toBeLessThan(saplings.length / 2);
    for (let i = 0; i < 199; i++) updateNature(w, 0.1);
    const expected = 0.1 + 20 * 0.006 * w.growthFactor();
    for (const n of saplings) expect(n.growth).toBeCloseTo(expected, 1);
  });
});
