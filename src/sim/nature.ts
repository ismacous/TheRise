import { clamp } from '../core/util';
import { BUILDINGS } from '../data/buildings';
import { canCloseSafely } from './connectivity';
import { RELIEF } from '../data/relief';
import { TERRAIN, type ResourceNode } from './types';
import type { World } from './world';

/**
 * The growth pass visits one slice of the map's nodes per tick, each with ten
 * ticks' worth of growth. Walking all twenty thousand trees every tick to find
 * the few dozen saplings was a fifth of a small village's tick.
 */
const NATURE_SLICES = 10;
const natureCursor = new WeakMap<World, Iterator<ResourceNode>>();

/**
 * The next slice of nodes due for growth. The walk wraps around without a
 * pause, so every node is visited once every `NATURE_SLICES` ticks on average
 * and receives exactly the growth it would have had tick by tick.
 */
function* natureSlice(world: World): Generator<ResourceNode> {
  let left = Math.ceil(world.nodes.size / NATURE_SLICES);
  let it = natureCursor.get(world);
  let wrapped = false;
  while (left > 0) {
    if (!it) {
      it = world.nodes.values();
      natureCursor.set(world, it);
    }
    const next = it.next();
    if (next.done) {
      it = undefined;
      if (wrapped) return;
      wrapped = true;
      continue;
    }
    left--;
    yield next.value;
  }
}

/** Trees, bushes and herds. Everything that regrows on its own. */
export function updateNature(world: World, tickDt: number): void {
  const growth = world.growthFactor();

  // Saplings become harvestable trees.
  const dt = tickDt * NATURE_SLICES;
  for (const n of natureSlice(world)) {
    if (n.kind === 'tree' && n.growth < 1) {
      n.growth = Math.min(1, n.growth + dt * 0.006 * growth);
    } else if (n.kind === 'berry_bush') {
      if (n.growth < 1) {
        // Stripped bare: nothing to pick until it has rested.
        n.growth = Math.min(1, n.growth + (dt * growth) / RELIEF.berryRegrowDelay);
        if (n.growth >= 1) world.nodeChanges.push({ x: n.x, y: n.y });
      } else if (n.amount < n.maxAmount) {
        n.amount = Math.min(n.maxAmount, n.amount + dt * 0.35 * growth);
      }
    }
  }

  updateForesters(world, tickDt, growth);
  updateHerds(world, tickDt);
}

/**
 * A berry bush picked clean. It used to be removed from the map, and nothing
 * ever put one back: the woods around a gatherer's hut emptied one bush every
 * six minutes. Now it rests for `RELIEF.berryRegrowDelay` (its `growth` runs
 * from 0 back to 1 meanwhile, and `amount` stays at 0 so nobody comes to pick
 * it), then fills up again.
 */
export function exhaustBush(world: World, n: ResourceNode): void {
  n.amount = 0;
  n.growth = 0;
  n.claimedBy = 0;
  world.nodeChanges.push({ x: n.x, y: n.y });
}

function updateForesters(world: World, dt: number, growth: number): void {
  for (const b of world.buildingList) {
    if (b.def !== 'forester_hut' || b.state !== 'active' || !b.enabled) continue;
    if (b.workers.length === 0) {
      b.stall = 'Sans forestier';
      continue;
    }
    b.stall = null;
    b.efficiency = 1;
    // One sapling roughly every four seconds per worker, faster in spring.
    b.work += dt * b.workers.length * growth;
    const interval = 4;
    while (b.work >= interval) {
      b.work -= interval;
      plantSapling(world, b.cx, b.cy, 15);
    }
  }
}

/** Free tiles a sapling leaves around any building and any doorway. */
const PLANT_CLEARANCE = 2;
/**
 * Most blocked tiles allowed among the 24 around a sapling: a planted wood
 * stays one you can walk through.
 */
const PLANT_MAX_CROWD = 10;
/** Wear above which a patch of grass counts as somebody's daily route. */
const PLANT_MAX_WEAR = 0.2;

function plantSapling(world: World, cx: number, cy: number, radius: number): void {
  for (let attempt = 0; attempt < 14; attempt++) {
    const a = world.rng.range(0, Math.PI * 2);
    const r = Math.sqrt(world.rng.next()) * radius;
    const x = Math.floor(cx + Math.cos(a) * r);
    const y = Math.floor(cy + Math.sin(a) * r);
    if (!world.map.inBounds(x, y)) continue;
    const i = world.map.idx(x, y);
    const t = world.map.terrain[i];
    if (t === TERRAIN.WATER || t === TERRAIN.ROCK || t === TERRAIN.SAND) continue;
    if (world.map.occupancy[i] !== -1 || world.map.blocker[i] !== -1) continue;
    if (world.map.road[i] !== 0) continue;
    if (!canPlantAt(world, x, y)) continue;
    const node: ResourceNode = {
      id: world.allocNaturalId(),
      kind: 'tree',
      x,
      y,
      amount: 1,
      maxAmount: 1,
      variant: world.rng.int(0, 3),
      growth: 0.08,
      alive: true,
      claimedBy: 0,
    };
    world.addNode(node);
    return;
  }
}

/**
 * The forester's rules. Three huts used to plant seven hundred trees in a day
 * and a half, a third of them against a wall: storehouses ended up in sealed
 * clearings and their porters walled in with them.
 */
function canPlantAt(world: World, x: number, y: number): boolean {
  const map = world.map;
  // Nobody's daily route, even before it has worn into a trail.
  if (world.desirePaths.wearAt(map.idx(x, y)) >= PLANT_MAX_WEAR) return false;
  // Never close a passage: every open neighbour must still reach the others.
  if (!canCloseSafely(map, x, y)) return false;
  // Keep clear of buildings and their doors, and do not thicken a wood past
  // the point where people can no longer get through it.
  const reach = PLANT_CLEARANCE + 1;
  let crowd = 0;
  let seen = -1;
  for (let j = -reach; j <= reach; j++) {
    for (let i = -reach; i <= reach; i++) {
      const tx = x + i;
      const ty = y + j;
      if (!map.inBounds(tx, ty)) continue;
      const k = map.idx(tx, ty);
      const near = Math.max(Math.abs(i), Math.abs(j));
      if (near <= 2 && (i !== 0 || j !== 0) && !map.walkable(tx, ty)) crowd++;
      const occ = map.occupancy[k];
      if (occ === -1) continue;
      if (near <= PLANT_CLEARANCE) return false;
      // One tile further out: the building is fine, but its door may not be.
      if (occ === seen) continue;
      seen = occ;
      const b = world.buildings.get(occ);
      if (!b) continue;
      const door = world.entranceOf(b);
      const ddx = Math.abs(Math.floor(door.x) - x);
      const ddy = Math.abs(Math.floor(door.y) - y);
      if (Math.max(ddx, ddy) <= PLANT_CLEARANCE) return false;
    }
  }
  return crowd <= PLANT_MAX_CROWD;
}

function updateHerds(world: World, dt: number): void {
  const alive: ResourceNode[] = [];
  for (const a of world.animals) {
    if (!a.alive) continue;
    alive.push(a);
    a.wanderTimer = (a.wanderTimer ?? 0) - dt;
    if (a.wanderTimer <= 0) {
      a.wanderTimer = world.rng.range(3, 11);
      const ang = world.rng.range(0, Math.PI * 2);
      const speed = world.rng.range(0.25, 0.75);
      a.vx = Math.cos(ang) * speed;
      a.vy = Math.sin(ang) * speed;
    }
    const nx = a.x + (a.vx ?? 0) * dt;
    const ny = a.y + (a.vy ?? 0) * dt;
    if (world.map.walkable(Math.floor(nx), Math.floor(ny))) {
      const ox = a.x;
      const oy = a.y;
      a.x = nx;
      a.y = ny;
      world.nodeGrid.move(a, ox, oy);
    } else {
      a.vx = -(a.vx ?? 0);
      a.vy = -(a.vy ?? 0);
    }
  }
  world.animals = alive;

  // Repopulate the woods so hunting is renewable but never free.
  const target = Math.round((world.map.width * world.map.height) / 950);
  if (alive.length < target && world.rng.chance(dt * 0.25 * world.growthFactor())) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const x = world.rng.int(3, world.map.width - 4);
      const y = world.rng.int(3, world.map.height - 4);
      if (world.map.terrain[world.map.idx(x, y)] !== TERRAIN.FOREST) continue;
      if (!world.map.walkable(x, y)) continue;
      const node: ResourceNode = {
        id: world.allocNaturalId(),
        kind: 'wild_animal',
        x,
        y,
        amount: 1,
        maxAmount: 1,
        variant: world.rng.int(0, 1),
        growth: 1,
        alive: true,
        claimedBy: 0,
        vx: 0,
        vy: 0,
        wanderTimer: world.rng.range(0, 5),
      };
      world.nodes.set(node.id, node);
      world.animals.push(node);
      world.nodeGrid.insert(node);
      break;
    }
  }
}

/** Livestock breeds inside pastures and is culled by the recipe. */
export function updateLivestock(world: World, dt: number): void {
  for (const b of world.buildingList) {
    const def = BUILDINGS[b.def];
    if (!def.livestock || b.state !== 'active') continue;
    const cap = def.livestock.capacity;
    const fed = (b.inv.wheat ?? 0) > 0 ? 1 : 0.35;
    b.herd = clamp(b.herd + dt * 0.02 * fed * (1 - b.herd / cap), 0.5, cap);
  }
}
