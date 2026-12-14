import { createNewGame } from '../../../../src/sim/simulation';
import { findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
const put = (d: any, dx: number, dy: number) => { const s = findSpot(w, d, hall.cx + dx, hall.cy + dy, 2)!; const b = w.place(d, s[0], s[1], 0, true)!; w.assignWorker(b.id); return b; };
put('woodcutter_camp', 16, 0); put('gatherer_hut', -14, 4); put('gatherer_hut', 0, 14);
const store = w.buildingList.find(b => b.def === 'storehouse')!; w.assignWorker(store.id);
for (let k = 0; k < 3; k++) { const s = findSpot(w, 'shack', hall.cx - 10, hall.cy - 12 + 5 * k, 2)!; w.place('shack', s[0], s[1]); }
const prev = new Map<number, string>();
let preempted = 0, units = 0;
for (let i = 0; i < 18000; i++) {
  sim.tick(0.1);
  for (const v of w.villagers) {
    const p = prev.get(v.id);
    if (p === 'haul' && (v.task.kind === 'eat' || v.task.kind === 'douse') && v.carrying) { preempted++; units += v.carryAmount; }
    prev.set(v.id, v.task.kind);
  }
}
console.log(`30 min of an ordinary opening: ${preempted} deliveries interrupted mid-carry by hunger (${units.toFixed(0)} units left on someone's back / later overwritten)`);
