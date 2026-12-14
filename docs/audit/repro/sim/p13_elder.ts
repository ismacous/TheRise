import { createNewGame } from '../../../../src/sim/simulation';
import { createVillager } from '../../../../src/sim/villagers';
import { findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
const s = findSpot(w, 'gatherer_hut', hall.cx + 12, hall.cy, 2)!;
const hut = w.place('gatherer_hut', s[0], s[1], 0, true)!;
const elder = createVillager(w, hut.cx + 1.5, hut.cy + 1.5, 39);
elder.satiety = 100;
for (let attempt = 1; attempt <= 3; attempt++) {
  const got = w.assignWorker(hut.id);
  for (let i = 0; i < 30; i++) { elder.x = hut.cx + 1.5; elder.y = hut.cy + 1.5; sim.tick(0.1); }
  console.log(`click ${attempt}: assigned ${got === elder ? 'the elder' : 'v' + got?.id}; workers after 3 s = ${hut.workers.length}`);
}
