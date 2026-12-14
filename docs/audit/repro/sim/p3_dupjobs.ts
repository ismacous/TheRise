import { createNewGame } from '../../../../src/sim/simulation';
import { findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
// A woodcutters' camp far from the depots, staffed, its shed pre-filled.
const s = findSpot(w, 'woodcutter_camp', hall.cx + 25, hall.cy, 2)!;
const camp = w.place('woodcutter_camp', s[0], s[1], 0, true)!;
w.assignWorker(camp.id); w.assignWorker(camp.id);
camp.inv.logs = 20;
let maxDup = 0, sample = '';
let emptyArrivals = 0;
const prev = new Map<number, string>();
for (let i = 0; i < 1200; i++) {
  sim.tick(0.1);
  const mine = w.haulJobs.filter(j => j.fromId === camp.id && j.good === 'logs');
  if (mine.length > maxDup) { maxDup = mine.length; sample = `t=${(i/10).toFixed(1)} ` + JSON.stringify(mine.map(j => ({ id: j.id, amount: j.amount, claimedBy: j.claimedBy, toId: j.toId }))); }
  for (const v of w.villagers) {
    const key = `${v.task.kind}:${v.task.fromId}:${v.task.phase}`;
    const p = prev.get(v.id);
    // a hauler that was walking to the camp and dropped the task without loading
    if (p === `haul:${camp.id}:0` && v.task.kind === 'none' && !v.carrying) emptyArrivals++;
    prev.set(v.id, key);
  }
}
console.log('max simultaneous board jobs camp->depot for logs:', maxDup);
console.log(sample);
console.log('trips to the camp abandoned with nothing to load:', emptyArrivals);
