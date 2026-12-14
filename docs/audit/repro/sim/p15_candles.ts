import { createNewGame } from '../../../../src/sim/simulation';
import { researchSpeed } from '../../../../src/sim/research';
import { happinessTarget } from '../../../../src/sim/villagers';
import { findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
let s = findSpot(w, 'university', hall.cx + 10, hall.cy, 2)!;
const u = w.place('university', s[0], s[1], 0, true)!;
w.assignWorker(u.id); w.assignWorker(u.id);
u.inv.candles = 1;
const r0 = researchSpeed(w);
for (let i = 0; i < 12000; i++) sim.tick(0.1); // 20 minutes
console.log('one candle: after 20 min candles =', u.inv.candles, '; research speed', r0.toFixed(2), '->', researchSpeed(w).toFixed(2), '(x1.35 forever)');
// Happiness from services follows where the villager stands, not where they live.
w.research.completed.add('r_marketplace' as any);
s = findSpot(w, 'market', hall.cx - 8, hall.cy, 2)!;
const m = w.place('market', s[0], s[1], 0, true)!;
w.assignWorker(m.id); w.assignWorker(m.id);
w.rebuildServiceFields();
const v = w.villagers.find(v => v.homeId && v.workId === 0)!;
const home = w.buildings.get(v.homeId)!;
v.x = m.cx + 1; v.y = m.cy + 1; const near = happinessTarget(w, v);
v.x = m.cx + 60; v.y = m.cy; const far = happinessTarget(w, v);
console.log(`same villager, same home (${home.def} at ${Math.hypot(home.cx - m.cx, home.cy - m.cy).toFixed(0)} tiles from the market): target happiness standing at the market = ${near.toFixed(1)}, standing 60 tiles away = ${far.toFixed(1)}`);
