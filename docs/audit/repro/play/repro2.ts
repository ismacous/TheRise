// (a) wild animals vs the spatial grid, (b) berry bushes dying for good.
import { createNewGame } from '../../../../src/sim/simulation';
import { DAY_SECONDS } from '../../../../src/sim/world';
import { BUILDINGS } from '../../../../src/data/buildings';
import { findHarvestNode } from '../../../../src/sim/villagers';
import { gatherRadius, workerSlots } from '../../../../src/sim/levels';
import { computeModifiers } from '../../../../src/sim/modifiers';
import { findSpot } from './bot';

const sim = createNewGame({ seed: 'vallee-1' });
const w = sim.world;
const cell = 8;
function gridStats() {
  const grid = (w.nodeGrid as any).cells as Map<number, any[]>;
  let inGrid = 0, deadInGrid = 0, wrongCell = 0;
  const cols = (w.nodeGrid as any).cols;
  for (const [k, arr] of grid) for (const n of arr) {
    if (n.kind !== 'wild_animal') continue;
    inGrid++;
    if (!n.alive) deadInGrid++;
    else if (k !== Math.floor(n.y / cell) * cols + Math.floor(n.x / cell)) wrongCell++;
  }
  return { animals: w.animals.length, inGrid, deadInGrid, wrongCell };
}
// A hunter camp, staffed, to see how many animals in range it cannot see.
w.research.completed.add('r_hunting');
w.modifiers = computeModifiers(w.research.completed);
w.treasury = 1000;
const spot = findSpot(w, 'hunter_camp', { node: 'wild_animal', min: 3, r: 22 });
const camp = spot ? w.place('hunter_camp', spot[0], spot[1], 0, true)! : null;
if (camp) while (camp.workers.length < workerSlots(camp) && w.assignWorker(camp.id)) {}
const R = camp ? gatherRadius(camp) : 0;
for (let h = 0; h <= 8; h++) {
  if (h > 0) for (let i = 0; i < 3600; i++) sim.tick(0.1); // 6 min of play
  let truly = 0, seen = 0;
  if (camp) {
    for (const a of w.animals) if (a.alive && Math.hypot(a.x - camp.cx, a.y - camp.cy) <= R) truly++;
    w.nodeGrid.query(camp.cx, camp.cy, R, (n) => {
      if (n.kind === 'wild_animal' && n.alive && Math.hypot(n.x - camp.cx, n.y - camp.cy) <= R) seen++;
    });
  }
  console.log(`[a] t=${(h * 6).toString().padStart(2)}min`, JSON.stringify(gridStats()), `| camp radius ${R}: animals really in range=${truly}, visible through the grid=${seen}, camp stall=${camp?.stall}`);
}

// (b) berry bushes: count alive bushes near a staffed gatherer hut over time.
{
  const sim2 = createNewGame({ seed: 'the-rise' });
  const w2 = sim2.world;
  const s = findSpot(w2, 'gatherer_hut', { node: 'berry_bush', min: 8, r: 13 })!;
  const hut = w2.place('gatherer_hut', s[0], s[1], 0, true)!;
  while (hut.workers.length < workerSlots(hut) && w2.assignWorker(hut.id)) {}
  const bushes = () => { let n = 0, amt = 0; w2.nodeGrid.query(hut.cx, hut.cy, 13, (b) => { if (b.kind === 'berry_bush' && b.alive && Math.hypot(b.x - hut.cx, b.y - hut.cy) <= 13) { n++; amt += b.amount; } }); return [n, Math.round(amt)]; };
  for (let h = 0; h <= 12; h++) {
    if (h > 0) for (let i = 0; i < 1800; i++) sim2.tick(0.1);
    const [n, amt] = bushes();
    console.log(`[b] t=${(h * 3).toString().padStart(2)}min bushes alive in range=${n} berries on them=${amt} stall=${hut.stall} output=${hut.output.measured}`);
  }
}
