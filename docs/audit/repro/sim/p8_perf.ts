import { createNewGame } from '../../../../src/sim/simulation';
import { createVillager } from '../../../../src/sim/villagers';
import { findSpot } from './common';
function bench(sites: number) {
  const sim = createNewGame({ seed: 'perf' });
  const w = sim.world;
  w.treasury = 1e6;
  const hall = w.buildingList.find(b => b.def === 'town_hall')!;
  for (let i = 0; i < 400; i++) createVillager(w, hall.cx + (i % 20) - 10, hall.cy + Math.floor(i / 20) - 10, 10);
  for (const v of w.villagers) v.satiety = 100;
  w.addToStock('bread', 150);
  let placed = 0;
  for (let k = 0; k < sites * 3 && placed < sites; k++) {
    const a = (k / sites) * Math.PI * 2, r = 12 + (k % 5) * 6;
    const s = findSpot(w, 'shack', hall.cx + Math.cos(a) * r, hall.cy + Math.sin(a) * r, 0);
    if (s && w.place('shack', s[0], s[1])) placed++;
  }
  // No logs anywhere: the sites can never be served, builders just keep asking.
  for (const b of w.buildingList) delete b.inv.logs;
  w.refreshStockCache();
  for (let i = 0; i < 100; i++) sim.tick(0.1);
  const t = performance.now();
  for (let i = 0; i < 600; i++) { for (const v of w.villagers) v.satiety = 100; sim.tick(0.1); }
  return { sites: placed, msPerTick: ((performance.now() - t) / 600).toFixed(3) };
}
console.log(bench(0)); console.log(bench(30)); console.log(bench(80));
