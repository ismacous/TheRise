import type { World } from '../../../../src/sim/world';
import type { GoodId } from '../../../../src/data/goods';
export function totalGood(w: World, g: GoodId): { inv: number; delivered: number; carried: number; total: number } {
  let inv = 0, delivered = 0, carried = 0;
  for (const b of w.buildingList) { inv += b.inv[g] ?? 0; delivered += b.delivered[g] ?? 0; }
  for (const v of w.villagers) if (v.carrying === g) carried += v.carryAmount;
  return { inv, delivered, carried, total: inv + delivered + carried };
}
export function findSpot(w: World, def: any, cx: number, cy: number, rmin = 6): [number, number] | null {
  for (let r = rmin; r < 40; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    if (Math.abs(i) !== r && Math.abs(j) !== r) continue;
    const x = Math.round(cx + i), y = Math.round(cy + j);
    if (w.canPlace(def, x, y).ok) return [x, y];
  }
  return null;
}
