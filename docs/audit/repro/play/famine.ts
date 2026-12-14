import { createNewGame } from '../../../../src/sim/simulation';
import { createVillager } from '../../../../src/sim/villagers';
for (const hungry of [false, true]) {
  const sim = createNewGame({ seed: 'vallee-1' });
  const w = sim.world;
  for (let i = 0; i < 110; i++) createVillager(w, w.startX + (Math.random() - 0.5) * 10, w.startY + (Math.random() - 0.5) * 10, 10);
  for (let i = 0; i < 600; i++) sim.tick(0.1);
  if (hungry) {
    for (const b of w.buildingList) for (const g of ['berries', 'bread', 'fish', 'meat', 'eggs', 'smoked_fish'] as const) delete b.inv[g];
    w.refreshStockCache();
    for (const v of w.villagers) v.satiety = 20;
  }
  const pf = w.pathfinder as any;
  const s0 = pf.searches, d0 = pf.deferred;
  const targets = new Map<number, string>();
  let retargets = 0;
  const t0 = performance.now();
  for (let i = 0; i < 600; i++) {
    sim.tick(0.1);
    for (const v of w.villagers) { const k = `${v.targetX.toFixed(1)},${v.targetY.toFixed(1)}`; if (targets.get(v.id) !== k) { retargets++; targets.set(v.id, k); } }
    if (hungry) for (const v of w.villagers) v.satiety = Math.min(v.satiety, 20); // keep them hungry, nobody dies in 60 s
  }
  const ms = (performance.now() - t0) / 600;
  const tasks: Record<string, number> = {};
  for (const v of w.villagers) tasks[v.task.kind] = (tasks[v.task.kind] ?? 0) + 1;
  console.log(`${hungry ? 'FAMINE ' : 'nourris'} pop=${w.villagers.length} tick=${ms.toFixed(2)}ms A*/tick=${((pf.searches - s0) / 600).toFixed(1)} différés/tick=${((pf.deferred - d0) / 600).toFixed(1)} changements de cible/villageois/s=${(retargets / w.villagers.length / 60).toFixed(2)} tâches=${JSON.stringify(tasks)}`);
}
