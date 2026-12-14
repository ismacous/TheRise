import { readFileSync } from 'node:fs';
import { deserialize } from '../../../../src/sim/save';
import { computeStats } from '../../../../src/sim/simulation';
const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const sim = deserialize(data);
const w = sim.world;
const initial = new Map<number, { kind: string; x: number; y: number }>();
for (const n of w.nodes.values()) if (n.id >= 1_000_000) initial.set(n.id, { kind: n.kind, x: n.x, y: n.y });
console.log('loaded natural nodes', initial.size);
let overwritten = 0;
const origAdd = w.addNode.bind(w);
(w as any).addNode = (n: any) => { if (w.nodes.has(n.id)) overwritten++; origAdd(n); };
const origSet = w.nodes.set.bind(w.nodes);
let mapOverwrites = 0;
(w.nodes as any).set = (k: number, v: any) => { if (w.nodes.has(k) && w.nodes.get(k) !== v) mapOverwrites++; return origSet(k, v); };
for (let i = 0; i < 7200; i++) sim.tick(0.1);
// Invariants
let ghostBlockers = 0, mismatchedBlockers = 0;
for (let i = 0; i < w.map.blocker.length; i++) {
  const id = w.map.blocker[i];
  if (id === -1) continue;
  const n = w.nodes.get(id);
  if (!n) ghostBlockers++;
  else if (w.map.idx(Math.floor(n.x), Math.floor(n.y)) !== i) mismatchedBlockers++;
}
let gridOrphans = 0;
const cells = (w.nodeGrid as any).cells as Map<number, any[]>;
for (const arr of cells.values()) for (const n of arr) if (n.alive && w.nodes.get(n.id) !== n) gridOrphans++;
computeStats(w);
console.log('after 1 day in a fresh process: node id collisions (addNode on an existing id)=', overwritten, ' map overwrites=', mapOverwrites, ' blockers with no node=', ghostBlockers, ' blockers whose node sits elsewhere=', mismatchedBlockers, ' grid entries not in w.nodes=', gridOrphans, ' pop', w.stats.population);
