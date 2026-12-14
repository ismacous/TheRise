import { createNewGame } from '../../../../src/sim/simulation';
import { updateVillager } from '../../../../src/sim/behaviour';
import { BUILDINGS } from '../../../../src/data/buildings';
import { findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
w.research.completed.add('r_marketplace' as any);
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
const s = findSpot(w, 'market', hall.cx + 16, hall.cy, 2)!;
const m = w.place('market', s[0], s[1], 0, true)!;
m.inv.bread = 20;
const v = w.villagers.find(v => v.profession !== 'child')!;
const food = w.buildingList.filter(b => b.state === 'active' && (BUILDINGS[b.def].storage?.global || BUILDINGS[b.def].service?.kind === 'market'));
let differ = 0, total = 0, ex = '';
for (let dx = -20; dx <= 20; dx += 2) for (let dy = -20; dy <= 20; dy += 2) {
  const x = m.cx + dx, y = m.cy + dy;
  if (!w.map.walkable(Math.floor(x), Math.floor(y))) continue;
  v.x = x; v.y = y; v.satiety = 20; v.task = { kind: 'none' }; v.taskCooldown = 0;
  updateVillager(w, v, 0.1);
  const picked = v.task.targetId;
  let best = -1, bd = Infinity;
  for (const b of food) {
    const isM = BUILDINGS[b.def].service?.kind === 'market';
    const d = ((b.cx - x) ** 2 + (b.cy - y) ** 2) * (isM ? 0.35 : 1.8);
    if (d < bd) { bd = d; best = b.id; }
  }
  total++;
  if (picked !== best) { differ++; if (!ex) ex = `villager at market+(${dx},${dy}): picks ${w.buildings.get(picked!)?.def}, intended ${w.buildings.get(best)?.def}`; }
}
console.log(`positions where the larder chosen differs from the documented intent: ${differ}/${total}`);
console.log(ex);
