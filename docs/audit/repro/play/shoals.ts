import { createNewGame } from '../../../../src/sim/simulation';
import { harvestStandPoint } from '../../../../src/sim/villagers';
import { computeModifiers } from '../../../../src/sim/modifiers';
import { workerSlots } from '../../../../src/sim/levels';
for (const seed of ['the-rise', 'vallee-1', 'vallee-2', 'vallee-3']) {
  const sim = createNewGame({ seed });
  const w = sim.world;
  let total = 0, off = 0;
  for (const n of w.nodes.values()) {
    if (n.kind !== 'fish_shoal') continue;
    total++;
    const s = harvestStandPoint(w, n);
    if (!w.map.walkable(Math.floor(s.x), Math.floor(s.y))) off++;
  }
  console.log(`${seed}: ${off}/${total} bancs de poissons à plus de 3 cases d'une rive (point de pêche dans l'eau)`);
}
// Fisher hut whose nearest shoal is off-shore: does it ever fish?
const sim = createNewGame({ seed: 'vallee-3' });
const w = sim.world;
w.research.completed.add('r_fishing'); w.modifiers = computeModifiers(w.research.completed);
let best: any = null;
for (let y = 2; y < w.map.height - 4 && !best; y++) for (let x = 2; x < w.map.width - 4 && !best; x++) {
  if (!w.canPlace('fisher_hut', x, y).ok) continue;
  const cx = x + 1, cy = y + 1;
  let nearest: any = null, nd = 1e9;
  for (const n of w.nodes.values()) if (n.kind === 'fish_shoal') { const d = Math.hypot(n.x - cx, n.y - cy); if (d < nd) { nd = d; nearest = n; } }
  if (nearest && nd < 10) { const s = harvestStandPoint(w, nearest); if (!w.map.walkable(Math.floor(s.x), Math.floor(s.y))) best = [x, y]; }
}
if (best) {
  const b = w.place('fisher_hut', best[0], best[1], 0, true)!;
  while (b.workers.length < workerSlots(b) && w.assignWorker(b.id)) {}
  const pf = w.pathfinder as any; const s0 = pf.searches;
  const t0 = performance.now();
  let fish = 0, exp = 0; const of = pf.find.bind(pf); pf.find = (...a: any[]) => { const r = of(...a); exp += pf.lastExpanded; return r; };
  for (let i = 0; i < 6000; i++) { sim.tick(0.1); fish += b.output.tally.fish ?? 0; b.output.tally.fish = 0; }
  const tasks = b.workers.map((id: number) => { const v = w.villagerById.get(id)!; return `${v.task.kind}/${v.task.phase}/${v.state}`; });
  console.log(`cabane de pêcheur à ${best} (vallee-3) : après 10 min, poisson pêché=${fish}, ouvriers=${tasks}, nœuds A* explorés=${exp} stall=${b.stall} ; A* lancés ${pf.searches - s0}, ${((performance.now() - t0) / 6000).toFixed(2)} ms/tick`);
}
