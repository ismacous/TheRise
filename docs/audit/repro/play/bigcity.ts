// A staffed ~400-soul city, headless, to measure the cost of a tick in realistic conditions.
import { createNewGame, computeStats } from '../../../../src/sim/simulation';
import { ALL_RESEARCH_IDS } from '../../../../src/data/research';
import { computeModifiers } from '../../../../src/sim/modifiers';
import { createVillager } from '../../../../src/sim/villagers';
import { workerSlots, housingCapacity } from '../../../../src/sim/levels';
import { DAY_SECONDS } from '../../../../src/sim/world';
import type { BuildingId } from '../../../../src/data/buildings';
import { findSpot } from './bot';

const seed = process.argv[2] ?? 'the-rise';
const foresters = process.argv[3] === 'forest';
const target = Number(process.argv[4] ?? 400);
const sim = createNewGame({ seed });
const w = sim.world;
for (const id of ALL_RESEARCH_IDS) w.research.completed.add(id);
w.modifiers = computeModifiers(w.research.completed);
w.treasury = 1e6;
w.taxRate = 0.5;
const put = (def: BuildingId, opts: any = {}) => {
  const s = findSpot(w, def, opts);
  if (!s) return null;
  return w.place(def, s[0], s[1], 0, true);
};
const plan: Array<[BuildingId, number, any?]> = [
  ['storehouse', 6], ['warehouse', 3], ['granary', 2],
  ['woodcutter_camp', 4, { node: 'tree', min: 40, r: 15, minR: 18 }],
  ['sawmill', 3], ['quarry', 2], ['fisher_hut', 6, { node: 'fish_shoal', min: 2, r: 12 }],
  ['gatherer_hut', 3, { node: 'berry_bush', min: 5, r: 13 }], ['hunter_camp', 2, { node: 'wild_animal', min: 1, r: 22 }], ['butcher', 1],
  ['wheat_field', 8], ['chicken_coop', 3], ['sheep_pasture', 2], ['weaver', 2], ['tailor', 1], ['charcoal_burner', 3],
  ['bakery', 3], ['smokehouse', 2], ['market', 3], ['chapel', 2], ['tavern', 1], ['brewery', 1], ['university', 1],
  ['well', 8], ['carpenter', 1], ['coal_mine', 1], ['smelter', 1], ['blacksmith', 1], ['trade_post', 1], ['healer_hut', 1], ['firewatch', 1],
];
for (const [def, n, opts] of plan) for (let i = 0; i < n; i++) put(def, opts ?? {});
// mills inside fields
for (let i = 0; i < 3; i++) put('windmill');
if (foresters) for (let i = 0; i < 4; i++) put('forester_hut');
let beds = 0;
while (beds < target + 20) {
  const b = put('house');
  if (!b) break;
  beds += housingCapacity(b);
}
const base = w.villagers.length;
for (let i = base; i < target; i++) createVillager(w, w.startX + (Math.random() - 0.5) * 20, w.startY + (Math.random() - 0.5) * 20, 8 + Math.random() * 14);
w.addToStock('bread', 1500);
w.addToStock('smoked_fish', 800);
w.refreshStockCache();
// Staff 75 % of adults.
const adults = w.villagers.filter((v) => v.profession !== 'child').length;
let employed = 0;
for (const b of w.buildingList) {
  if (b.def === 'town_hall') continue;
  while (employed < adults * 0.75 && b.workers.length < workerSlots(b) && w.assignWorker(b.id)) employed++;
}
computeStats(w);
console.log(`${seed} ${foresters ? 'avec' : 'sans'} forestiers: ${w.buildingList.length} bâtiments, ${w.villagers.length} habitants, ${employed} employés, ${beds} lits`);
const times: number[] = [];
const pf = w.pathfinder as any;
for (let h = 0; h < Number(process.env.H ?? 8); h++) {
  const t0 = performance.now();
  const s0 = pf.searches;
  let worst = 0;
  for (let i = 0; i < 900; i++) {
    const a = performance.now();
    sim.tick(0.1);
    worst = Math.max(worst, performance.now() - a);
  }
  const ms = (performance.now() - t0) / 900;
  times.push(ms);
  computeStats(w);
  let planted = 0;
  for (const n of w.nodes.values()) if (n.kind === 'tree' && n.id >= 1_000_000) planted++;
  console.log(`  +${((h + 1) * 90 / 60).toFixed(1)} min: pop ${w.stats.population} tick moyen ${ms.toFixed(2)} ms (pire ${worst.toFixed(1)} ms), A* ${(((pf.searches - s0) / 900)).toFixed(1)}/tick, différés ${pf.deferred}, arbres plantés ${planted}, faim ${w.stats.foodDays.toFixed(1)} j`);
}
import { attribute } from './attrib';
console.log(attribute(sim, 600));
