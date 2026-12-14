import { createNewGame } from '../../../../src/sim/simulation';
import { totalGood, findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
const A = w.buildingList.find(b => b.def === 'storehouse')!;
const s = findSpot(w, 'storehouse', hall.cx - 14, hall.cy, 2)!;
const B = w.place('storehouse', s[0], s[1], 0, true)!; // an empty second depot, 300 places
w.refreshStockCache();
console.log('A inv', A.inv, 'B inv', B.inv);
const before = { logs: totalGood(w, 'logs').total, berries: totalGood(w, 'berries').total, bread: totalGood(w, 'bread').total };
w.finishDemolish(A.id); // what the builders call once the last beam is down
w.refreshStockCache();
const after = { logs: totalGood(w, 'logs').total, berries: totalGood(w, 'berries').total, bread: totalGood(w, 'bread').total };
console.log('before', before, '\nafter ', after, '\nB inv now', B.inv, ' B free', w.capacityOf(B) - w.usedOf(B));
