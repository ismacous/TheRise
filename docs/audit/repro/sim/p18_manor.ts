import { createNewGame } from '../../../../src/sim/simulation';
import { happinessTarget, createVillager } from '../../../../src/sim/villagers';
import { housingCapacity } from '../../../../src/sim/levels';
import { findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
w.research.completed.add('r_burgher_manors' as any); w.treasury = 1000;
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
const s = findSpot(w, 'manor', hall.cx + 12, hall.cy, 2)!;
const m = w.place('manor', s[0], s[1], 0, true)!;
const v = createVillager(w, m.cx, m.cy + 3, 10);
v.homeId = m.id; v.satiety = 80;
for (const lvl of [1, 3]) {
  m.level = lvl;
  m.residents = [];
  for (let i = 0; i < housingCapacity(m); i++) m.residents.push(i === 0 ? v.id : -1 - i);
  console.log(`manor level ${lvl}: capacity ${housingCapacity(m)}, full house -> resident target happiness ${happinessTarget(w, v).toFixed(1)}`);
}
