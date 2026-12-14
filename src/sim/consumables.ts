import { BUILDINGS } from '../data/buildings';
import { DAY_SECONDS } from './clock';
import type { Building } from './types';
import type { World } from './world';

/**
 * Supplies a building burns while it works: the scholars' candles, the
 * chapel's. The rates and the bonus live in the building's `burns` entry.
 *
 * Nothing used to burn them. One candle delivered to the university bought
 * ×1.35 study speed for the rest of the game, and the chapel took deliveries
 * it did nothing with.
 */

/** Fractions of a unit burnt but not yet taken off the shelf. */
const burnt = new WeakMap<Building, number>();

/** Multiplier on the building's effect: its `boost` while some is left. */
export function supplyBoost(b: Building): number {
  const burns = BUILDINGS[b.def].burns;
  if (!burns || (b.inv[burns.good] ?? 0) <= 0) return 1;
  return burns.boost;
}

/** Is the building doing the work its supply is burnt for? */
function burning(world: World, b: Building): boolean {
  if (b.state !== 'active' || !b.enabled || b.workers.length === 0) return false;
  // Scholars only read by candlelight while there is something to study.
  if (BUILDINGS[b.def].service?.kind === 'research') return world.research.active !== null;
  return true;
}

/** Burns `dt` seconds' worth of supplies. Cheap enough to call once a second. */
export function updateConsumables(world: World, dt: number): void {
  for (const b of world.buildingList) {
    const burns = BUILDINGS[b.def].burns;
    if (!burns) continue;
    const have = b.inv[burns.good] ?? 0;
    if (have <= 0 || !burning(world, b)) continue;
    const due = (burnt.get(b) ?? 0) + (burns.perWorkerPerDay * b.workers.length * dt) / DAY_SECONDS;
    const whole = Math.min(have, Math.floor(due));
    burnt.set(b, due - whole);
    if (whole <= 0) continue;
    const left = have - whole;
    if (left > 0) b.inv[burns.good] = left;
    else delete b.inv[burns.good];
  }
}
