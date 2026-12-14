import { createNewGame } from '../../../../src/sim/simulation';
import { igniteBuilding } from '../../../../src/sim/events';
import { findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
const s = findSpot(w, 'gatherer_hut', hall.cx + 8, hall.cy + 4, 2)!;
const hut = w.place('gatherer_hut', s[0], s[1], 0, true)!;
w.assignWorker(hut.id); w.assignWorker(hut.id);
for (let i = 0; i < 50; i++) sim.tick(0.1);
console.log('before fire: workers', hut.workers.length, 'state', hut.state);
igniteBuilding(w, hut);
let out = -1;
for (let i = 0; i < 3000; i++) { sim.tick(0.1); if (out < 0 && hut.state === 'active') out = i / 10; }
console.log('fire out after', out, 's; state', hut.state, '; workers now', hut.workers.length, '; stall', hut.stall);
