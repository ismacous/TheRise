import { createNewGame } from '../../../../src/sim/simulation';
import { totalGood, findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
for (let k = 0; k < 2; k++) { const s = findSpot(w, 'shack', hall.cx + 14, hall.cy + 10 * k, 4)!; w.place('shack', s[0], s[1]); }
const gs = findSpot(w, 'gatherer_hut', hall.cx - 10, hall.cy, 4)!;
const hut = w.place('gatherer_hut', gs[0], gs[1], 0, true)!;
const t0 = totalGood(w, 'logs');
let done = false;
for (let i = 0; i < 1800; i++) {
  if (!done) {
    const v = w.villagers.find(v => v.task.kind === 'haul' && v.task.phase === 1 && v.carrying === 'logs');
    if (v) {
      const others = w.villagers.filter(o => o !== v && o.workId === 0);
      for (const o of others) o.workId = -42;
      const got = w.assignWorker(hut.id);
      for (const o of others) o.workId = 0;
      console.log(`t=${(i/10).toFixed(1)} assignWorker -> v${got?.id} (was carrying ${v.carryAmount} logs) task now=${v.task.kind} carrying=${v.carrying}`);
      done = true;
      var watched = v;
    }
  }
  sim.tick(0.1);
  // @ts-ignore
  if (watched && i % 50 === 0) console.log(`  t=${(i/10).toFixed(1)} v${watched.id} task=${watched.task.kind} carrying=${watched.carrying}x${watched.carryAmount}`);
}
const t1 = totalGood(w, 'logs');
console.log('start', t0, '\nend', t1, 'lost =', t0.total - t1.total);
