import { createNewGame } from '../../../../src/sim/simulation';
import { findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
w.research.completed.add('r_marketplace' as any);
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
const s = findSpot(w, 'market', hall.cx + 20, hall.cy + 6, 2)!;
const m = w.place('market', s[0], s[1], 0, true)!;
let victim = 0;
for (let i = 0; i < 400 && !victim; i++) {
  sim.tick(0.1);
  const j = w.haulJobs.find(j => j.toId === m.id && j.claimedBy !== 0);
  if (j) {
    const v = w.villagerById.get(j.claimedBy)!;
    v.satiety = 20; victim = v.id;
    console.log(`t=${(i/10).toFixed(1)} v${v.id} claimed job ${j.id} (${j.amount} ${j.good} -> market) and gets hungry`);
    // Meanwhile the player hires them at the market itself.
    sim.tick(0.1);
    for (const o of w.villagers) if (o !== v && o.workId === 0) o.workId = -42;
    w.assignWorker(m.id);
    for (const o of w.villagers) if (o.workId === -42) o.workId = 0;
    console.log(`  assigned to the market: workId=${v.workId}, task=${v.task.kind}`);
  }
}
for (let i = 0; i < 3000; i++) sim.tick(0.1);
const stale = w.haulJobs.filter(j => j.claimedBy === victim);
const v = w.villagerById.get(victim)!;
console.log(`after 5 min: jobs still claimed by v${victim}:`, stale.map(j => `${j.amount} ${j.good} ${j.fromId}->${j.toId}`), '; v task', v?.task.kind);
console.log('market inv', m.inv);
