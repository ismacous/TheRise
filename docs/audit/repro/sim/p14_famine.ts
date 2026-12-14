import { createNewGame, computeStats } from '../../../../src/sim/simulation';
import { GOODS } from '../../../../src/data/goods';
import { findSpot } from './common';
function run(startSatiety: number) {
  const sim = createNewGame({ seed: 'famine' });
  const w = sim.world;
  const hall = w.buildingList.find(b => b.def === 'town_hall')!;
  const huts = [];
  for (let k = 0; k < 2; k++) {
    const s = findSpot(w, 'gatherer_hut', hall.cx + 10, hall.cy + 8 * k - 4, 2)!;
    const hut = w.place('gatherer_hut', s[0], s[1], 0, true)!;
    w.assignWorker(hut.id); w.assignWorker(hut.id); huts.push(hut);
  }
  // The larder has just run dry; the camps hold a few berries nobody has fetched yet.
  for (const b of w.buildingList) for (const g of Object.keys(b.inv)) if (GOODS[g as keyof typeof GOODS].nutrition > 0 && !huts.includes(b)) delete b.inv[g as keyof typeof b.inv];
  huts[0].inv.berries = 10;
  for (const v of w.villagers) v.satiety = startSatiety;
  w.refreshStockCache();
  let picked = 0;
  const deaths: string[] = []; w.emitter.on('villagerDied', ({ cause }) => deaths.push(cause));
  for (let i = 0; i < 9000; i++) {
    const before = huts.reduce((s, h) => s + (h.output.tally.berries ?? 0), 0);
    sim.tick(0.1);
    const after = huts.reduce((s, h) => s + (h.output.tally.berries ?? 0), 0);
    if (after > before) picked += after - before;
  }
  computeStats(w);
  console.log(`start satiety ${startSatiety}: berries picked in 15 min = ${picked}; pop ${w.stats.population}; departures/deaths ${deaths.length} (${[...new Set(deaths)].join(',')}); food in depots ${w.totalFood()} ; berries stranded in huts ${huts.map(h => h.inv.berries ?? 0)}`);
}
run(60);
run(31);
