import { createNewGame } from '../../../../src/sim/simulation';
import { updateNature } from '../../../../src/sim/nature';
const sim = createNewGame({ seed: 'perf' });
const w = sim.world;
console.log('nodes', w.nodes.size);
const t = performance.now();
for (let i = 0; i < 1000; i++) updateNature(w, 0.1);
console.log('updateNature ms/tick', ((performance.now() - t) / 1000).toFixed(3));
