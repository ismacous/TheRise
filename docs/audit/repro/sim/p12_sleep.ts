import { createNewGame } from '../../../../src/sim/simulation';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
// advance to the start of the night (dayFraction 0.9)
while (!(w.time.dayFraction > 0.9)) sim.tick(0.1);
let samples = 0, sleeping = 0, homed = 0; const segs: number[] = [];
const sleepStart = new Map<number, number>();
for (let i = 0; i < 2160; i++) { // 0.3 day = the whole night
  sim.tick(0.1);
  for (const v of w.villagers) {
    if (v.profession === 'child') continue;
    samples++; if (v.homeId) homed++;
    if (v.state === 'sleeping') { sleeping++; if (!sleepStart.has(v.id)) sleepStart.set(v.id, i); }
    else if (sleepStart.has(v.id)) { segs.push((i - sleepStart.get(v.id)!) / 10); sleepStart.delete(v.id); }
  }
}
console.log('share of adult-ticks asleep during the night:', (100 * sleeping / samples).toFixed(1) + '%', '; homed share', (100*homed/samples).toFixed(0)+'%');
console.log('sleep stretches (s):', segs.slice(0, 12).map(s => s.toFixed(1)).join(', '));
