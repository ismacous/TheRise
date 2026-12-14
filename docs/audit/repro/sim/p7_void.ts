import { createNewGame } from '../../../../src/sim/simulation';
import { totalGood, findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
const s = findSpot(w, 'woodcutter_camp', hall.cx + 12, hall.cy, 2)!;
const camp = w.place('woodcutter_camp', s[0], s[1], 0, true)!;
w.assignWorker(camp.id); w.assignWorker(camp.id);
camp.inv.logs = 30;
// The player sorts both depots to keep food only (a "granary quarter").
for (const d of w.buildingList.filter(b => b.def === 'town_hall' || b.def === 'storehouse')) w.setSorting(d, ['bread', 'berries']);
const t0 = totalGood(w, 'logs');
let minTotal = t0.total;
let produced = 0;
const origTally = camp.output;
for (let i = 0; i < 3000; i++) {
  const before = camp.output.tally.logs ?? 0;
  sim.tick(0.1);
  const after = camp.output.tally.logs ?? 0;
  if (after > before) produced += after - before;
  minTotal = Math.min(minTotal, totalGood(w, 'logs').total);
}
const t1 = totalGood(w, 'logs');
console.log('logs total start', t0.total, 'end', t1.total, '; produced by the camp meanwhile', produced, '; => destroyed', t0.total + produced - t1.total);
console.log('camp inv', camp.inv, 'stall', camp.stall);
