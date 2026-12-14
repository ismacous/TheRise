import { createNewGame } from '../../../../src/sim/simulation';
import { totalGood, findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
// Two shack sites, nothing produces logs in this village.
for (let k = 0; k < 2; k++) { const s = findSpot(w, 'shack', hall.cx + 14, hall.cy + 10 * k, 4)!; w.place('shack', s[0], s[1]); }
const t0 = totalGood(w, 'logs');
console.log('logs at start', t0);
const hungered = new Set<number>();
const transitions: string[] = [];
for (let i = 0; i < 1800; i++) {
  for (const v of w.villagers) {
    if (v.task.kind === 'haul' && v.task.phase === 1 && v.carrying === 'logs' && !hungered.has(v.id)) {
      hungered.add(v.id); if (process.env.HUNGER) v.satiety = 20;
      transitions.push(`t=${(i/10).toFixed(1)} v${v.id} gets hungry while carrying ${v.carryAmount} logs`);
    }
  }
  sim.tick(0.1);
}
const t1 = totalGood(w, 'logs');
console.log(transitions.slice(0, 5).join('\n'));
console.log('logs at end', t1, 'lost =', t0.total - t1.total);
