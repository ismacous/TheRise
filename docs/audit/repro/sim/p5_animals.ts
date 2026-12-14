import { createNewGame } from '../../../../src/sim/simulation';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
const start = new Map(w.animals.map(a => [a.id, [a.x, a.y]]));
for (let i = 0; i < 6000; i++) sim.tick(0.1); // 10 minutes
function inGridNear(id: number, x: number, y: number, r: number) {
  let f = false; w.nodeGrid.query(x, y, r, n => { if (n.id === id) f = true; }); return f;
}
let moved = 0, lostFromQuery = 0;
for (const a of w.animals) {
  const s = start.get(a.id); if (!s) continue;
  const d = Math.hypot(a.x - s[0], a.y - s[1]);
  if (d > 16) { moved++; if (!inGridNear(a.id, a.x, a.y, 4)) lostFromQuery++; }
}
console.log('animals', w.animals.length, 'moved >16 tiles from their spawn:', moved, '; invisible to a radius-4 query at their real position:', lostFromQuery);
// killing one that moved: does it leave the grid?
const a = w.animals.find(a => { const s = start.get(a.id)!; return s && Math.floor(a.x/8) !== Math.floor(s[0]/8); })!;
const s = start.get(a.id)!;
w.killNode(a.id);
console.log('killed animal', a.id, 'still in nodeGrid at spawn cell:', inGridNear(a.id, s[0], s[1], 1), '; alive flag', a.alive);
