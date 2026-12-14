import { createNewGame } from '../../../../src/sim/simulation';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
console.log('treasury', w.treasury);
const counts: Record<string, number> = {};
for (const b of w.buildingList) counts[b.def + ':' + b.state] = (counts[b.def + ':' + b.state] ?? 0) + 1;
console.log(counts);
