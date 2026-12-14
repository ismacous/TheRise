import { BUILDINGS } from '../data/buildings';
import { PRIORITY_RANK, STAFFING, defaultPriority, type WorkPriority } from '../data/staffing';
import { workerSlots } from './levels';
import { canWork } from './villagers';
import type { Building, Villager } from './types';
import type { World } from './world';

/**
 * Automatic staffing, with the player's hand on top.
 *
 * Every few seconds (and right after a building is finished) the free adults
 * go to the buildings that have open slots, highest priority first. When
 * there are not enough hands, a slot of higher priority takes a worker from a
 * building of strictly lower priority — never one the player assigned by
 * hand, which is pinned. A few adults are kept free for building and
 * carrying, except for the top priority (food, by default) which may use
 * them too.
 *
 * The pass costs one walk of the villagers and one of the buildings, plus a
 * nearest-adult search per slot filled; it runs every `STAFFING.interval`
 * seconds, not every tick.
 */

export function priorityOf(b: Building): WorkPriority {
  return b.priority ?? defaultPriority(BUILDINGS[b.def]);
}

/** Changes a building's priority. "None" sends its automatic workers home. */
export function setPriority(world: World, b: Building, p: WorkPriority): void {
  if (p === defaultPriority(BUILDINGS[b.def])) delete b.priority;
  else b.priority = p;
  if (p !== 'none') return;
  for (const id of [...b.workers]) {
    if (b.pinned?.includes(id)) continue;
    world.unassignWorker(b.id, id, false);
  }
}

/** Slots the automaton is allowed to fill on this building. */
export function openSlots(b: Building): number {
  const slots = workerSlots(b);
  return Math.min(slots, b.staffCap ?? slots);
}

/** Reopens every slot the player had closed. */
export function reopenSlots(b: Building): void {
  b.staffCap = undefined;
}

function staffable(b: Building): boolean {
  return b.state === 'active' && b.enabled && b.demolish === null && workerSlots(b) > 0;
}

interface Vacancy {
  b: Building;
  rank: number;
  want: number;
}

export function updateStaffing(world: World): void {
  const free: Villager[] = [];
  let adults = 0;
  for (const v of world.villagers) {
    if (v.profession === 'child' || !canWork(v)) continue;
    adults++;
    if (v.workId === 0) free.push(v);
  }

  const vacancies: Vacancy[] = [];
  for (const b of world.buildingList) {
    if (!staffable(b)) continue;
    const rank = PRIORITY_RANK[priorityOf(b)];
    if (rank <= 0) continue;
    const want = openSlots(b) - b.workers.length;
    if (want > 0) vacancies.push({ b, rank, want });
  }
  if (vacancies.length === 0) return;
  // Highest priority first; within a tier, the emptiest building first so a
  // shortage is shared out instead of filling one workshop and starving the
  // next.
  vacancies.sort(
    (a, z) =>
      z.rank - a.rank ||
      a.b.workers.length / workerSlots(a.b) - z.b.workers.length / workerSlots(z.b) ||
      a.b.id - z.b.id,
  );
  const topRank = PRIORITY_RANK.high;
  const reserve = Math.max(STAFFING.reserveMin, Math.round(adults * STAFFING.reserveShare));
  let moves = 0;

  // Round-robin within the order: one slot per building per lap.
  let progress = true;
  while (progress) {
    progress = false;
    for (const vac of vacancies) {
      if (vac.want <= 0) continue;
      const keep = vac.rank >= topRank ? 0 : reserve;
      let v: Villager | null = null;
      if (free.length > keep) {
        v = takeNearest(free, vac.b);
      } else if (moves < STAFFING.maxMovesPerPass) {
        v = poach(world, vac);
        if (v) moves++;
      }
      if (!v) {
        vac.want = 0;
        continue;
      }
      world.hire(vac.b, v);
      vac.want--;
      progress = true;
    }
  }
}

/** Removes and returns the free adult closest to `b`, idle ones first. */
function takeNearest(free: Villager[], b: Building): Villager | null {
  let best = -1;
  let bestScore = Infinity;
  for (let i = 0; i < free.length; i++) {
    const v = free[i];
    // Somebody halfway through carrying planks to a site is better left to it.
    const busy = v.carrying || v.task.kind === 'build' ? 2500 : 0;
    const score = (v.x - b.cx) ** 2 + (v.y - b.cy) ** 2 + busy;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  if (best === -1) return null;
  const [v] = free.splice(best, 1);
  return v;
}

/**
 * Takes the nearest unpinned worker from a building of strictly lower
 * priority, lowest priority first. Returns them already off the old payroll.
 */
function poach(world: World, vac: Vacancy): Villager | null {
  let donor: Building | null = null;
  let donorRank = vac.rank;
  let pick: Villager | null = null;
  let pickD = Infinity;
  for (const b of world.buildingList) {
    if (b.workers.length === 0 || b === vac.b) continue;
    const rank = PRIORITY_RANK[priorityOf(b)];
    if (rank >= vac.rank || rank > donorRank) continue;
    for (const id of b.workers) {
      if (b.pinned?.includes(id)) continue;
      const v = world.villagerById.get(id);
      if (!v) continue;
      const d = (v.x - vac.b.cx) ** 2 + (v.y - vac.b.cy) ** 2;
      if (rank < donorRank || d < pickD) {
        donor = b;
        donorRank = rank;
        pick = v;
        pickD = d;
      }
    }
  }
  if (!donor || !pick) return null;
  world.unassignWorker(donor.id, pick.id, false);
  return pick;
}
