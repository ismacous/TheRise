import { deserialize } from '../../../../src/sim/save';
import { readFileSync } from 'fs';
// A fresh process = the app being reopened: module-level counters start over.
const sim = deserialize(JSON.parse(readFileSync('audit-out/sim/out/save.json', 'utf8')));
const w = sim.world;
const before = new Map([...w.nodes].filter(([id]) => id >= 1_000_000).map(([id, n]) => [id, n]));
console.log('natural nodes loaded:', before.size);
for (let i = 0; i < 300; i++) sim.tick(0.1);
let overwritten = 0, ghost = 0;
for (const [id, n] of before) { const now = w.nodes.get(id); if (now && now !== n) overwritten++; }
for (let i = 0; i < w.map.blocker.length; i++) {
  const id = w.map.blocker[i]; if (id < 1_000_000) continue;
  const n = w.nodes.get(id);
  if (!n || Math.floor(n.x) + Math.floor(n.y) * w.map.width !== i) ghost++;
}
console.log('saved nodes silently replaced by a new node with the same id:', overwritten, '; tiles blocked by an id that now points elsewhere:', ghost);
