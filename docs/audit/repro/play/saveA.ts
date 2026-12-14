import { writeFileSync } from 'node:fs';
import { createNewGame, computeStats } from '../../../../src/sim/simulation';
import { serialize } from '../../../../src/sim/save';
import { DAY_SECONDS } from '../../../../src/sim/world';
import { decide } from './bot';
const seed = process.argv[2] ?? 'vallee-3';
const days = Number(process.argv[3] ?? 3);
const sim = createNewGame({ seed });
let dec = 0;
for (let i = 0; i < (days * DAY_SECONDS) / 0.1; i++) { sim.tick(0.1); if ((dec -= 0.1) <= 0) { dec = 10; decide(sim); } }
const w = sim.world;
computeStats(w);
const data = serialize(sim, { seed });
writeFileSync(process.argv[4], JSON.stringify(data));
let natural = 0; for (const n of w.nodes.values()) if (n.id >= 1_000_000) natural++;
console.log('saved day', w.time.day, 'pop', w.stats.population, 'natural nodes (ids >= 1e6):', natural, 'max natural id', Math.max(0, ...[...w.nodes.keys()].filter((k) => k >= 1e6)));
