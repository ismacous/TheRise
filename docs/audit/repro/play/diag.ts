import { createNewGame } from '../../../../src/sim/simulation';
import { DAY_SECONDS } from '../../../../src/sim/world';
import { BUILDINGS } from '../../../../src/data/buildings';
import { decide } from './bot';
const seed = process.argv[2] ?? 'the-rise';
const day = Number(process.argv[3] ?? 3.5);
const cx0 = Number(process.argv[4] ?? 0), cy0 = Number(process.argv[5] ?? 0);
const sim = createNewGame({ seed });
const w = sim.world;
let dec = 0;
for (let i = 0; i < (day * DAY_SECONDS) / 0.1; i++) { sim.tick(0.1); if ((dec -= 0.1) <= 0) { dec = 10; decide(sim); } }
const pf = w.pathfinder as any;
const orig = pf.find.bind(pf);
const stats: Record<string, any> = {};
const examples: string[] = [];
pf.find = (sx: number, sy: number, gx: number, gy: number, r = 0) => {
  const before = pf.searches;
  const res = orig(sx, sy, gx, gy, r);
  if (pf.searches === before) return res;
  const v = w.villagers.find((q) => Math.floor(q.x) === Math.floor(sx) && Math.floor(q.y) === Math.floor(sy) && Math.abs(q.targetX - gx) < 1.01 && Math.abs(q.targetY - gy) < 1.01) ?? w.villagers.find((q) => Math.floor(q.x) === Math.floor(sx) && Math.floor(q.y) === Math.floor(sy));
  const k = v ? `${v.task.kind}/${v.task.phase}/${v.state}` : '?';
  const s = (stats[k] ??= { n: 0, exp: 0, capped: 0, fail: 0, goalBlocked: 0, partial: 0 });
  s.n++; s.exp += pf.lastExpanded; if (pf.lastExpanded > pf.maxNodes) s.capped++;
  if (!res) s.fail++;
  const gb = !w.map.walkable(Math.floor(gx), Math.floor(gy));
  if (gb) s.goalBlocked++;
  if (res && res.length && res[res.length - 1] !== w.map.idx(Math.floor(gx), Math.floor(gy))) s.partial++;
  if (pf.lastExpanded > pf.maxNodes && examples.length < 15) {
    const occ = w.map.occupancy[w.map.idx(Math.floor(gx), Math.floor(gy))];
    const bb = occ !== -1 ? w.buildings.get(occ) : null;
    const blk = w.map.blocker[w.map.idx(Math.floor(gx), Math.floor(gy))];
    examples.push(`v${v?.id} ${k} ${v?.profession} from ${sx.toFixed(1)},${sy.toFixed(1)} to ${gx.toFixed(1)},${gy.toFixed(1)} r=${r} goalWalkable=${!gb} occ=${bb ? bb.def : occ} blocker=${blk !== -1 ? w.nodes.get(blk)?.kind ?? 'ghost:' + blk : '-'} dist=${Math.hypot(gx - sx, gy - sy).toFixed(0)} target=${v?.task.targetId ?? v?.task.toId} ${(v && w.buildings.get(v.task.targetId ?? v.task.toId ?? -1)?.def) ?? ''}`);
  }
  return res;
};
const N = 600;
const t0 = performance.now();
for (let i = 0; i < N; i++) sim.tick(0.1);
const t1 = performance.now();
console.log('pop', w.villagers.length, 'ms/tick', ((t1 - t0) / N).toFixed(2));
for (const [k, s] of Object.entries(stats).sort((a: any, b: any) => b[1].exp - a[1].exp)) console.log(k, JSON.stringify(s), 'avgExp', (s.exp / s.n).toFixed(0));
console.log(examples.join('\n'));
function ascii(cx: number, cy: number, R = 14) {
  const lines: string[] = [];
  for (let y = Math.floor(cy) - R; y <= Math.floor(cy) + R; y++) {
    let l = '';
    for (let x = Math.floor(cx) - R; x <= Math.floor(cx) + R; x++) {
      if (!w.map.inBounds(x, y)) { l += ' '; continue; }
      const i = w.map.idx(x, y);
      const vil = w.villagers.some((v) => Math.floor(v.x) === x && Math.floor(v.y) === y);
      const occ = w.map.occupancy[i];
      const blk = w.map.blocker[i];
      let c = w.map.walkable(x, y) ? '.' : '#';
      if (occ !== -1) c = (BUILDINGS[w.buildings.get(occ)?.def ?? 'well']?.name ?? 'B')[0].toUpperCase();
      else if (blk !== -1) { const n = w.nodes.get(blk); c = n ? (n.kind === 'tree' ? (n.growth < 0.95 ? 't' : 'T') : n.kind[0]) : 'G'; }
      else if (w.map.terrain[i] === 5) c = '~';
      if (vil) c = '@';
      l += c;
    }
    lines.push(l);
  }
  return lines.join('\n');
}
if (cx0) console.log(ascii(cx0, cy0, 16));
for (const b of w.buildingList) {
  if (!['fisher_hut', 'fishing_pier', 'gatherer_hut'].includes(b.def) || b.state !== 'active') continue;
  const R = (BUILDINGS as any)[b.def].gather.radius;
  let brute = 0, grid = 0;
  for (const n of w.nodes.values()) if ((n.kind === 'fish_shoal' || n.kind === 'berry_bush') && n.alive && n.amount > 0 && Math.hypot(n.x - b.cx, n.y - b.cy) <= R) brute++;
  w.nodeGrid.query(b.cx, b.cy, R, (n) => { if ((n.kind === 'fish_shoal' || n.kind === 'berry_bush') && n.alive && n.amount > 0 && Math.hypot(n.x - b.cx, n.y - b.cy) <= R) grid++; });
  console.log(`${b.def}#${b.id} at ${b.cx},${b.cy} stall=${b.stall} nodes in radius brute=${brute} grid=${grid} workers=${b.workers.length}`);
}
let saplings = 0, ghost = 0;
for (let i = 0; i < w.map.blocker.length; i++) { const b = w.map.blocker[i]; if (b !== -1) { const n = w.nodes.get(b); if (!n) ghost++; else if (n.kind === 'tree' && n.growth < 0.95) saplings++; } }
console.log('saplings', saplings, 'ghost blockers', ghost);
console.log(w.buildingList.filter(b=>b.def==='forester_hut').map(b=>`forester ${b.cx},${b.cy}`).join(' '));
let planted = 0, plantedAdjBuilding = 0, pristine = 0;
for (const n of w.nodes.values()) {
  if (n.kind !== 'tree') continue;
  if (n.id >= 1_000_000) {
    planted++;
    let adj = false;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) if (w.map.occupancy[w.map.idx(n.x + dx, n.y + dy)] !== -1) adj = true;
    if (adj) plantedAdjBuilding++;
  } else pristine++;
}
console.log('trees planted by foresters:', planted, ' of which touching a building:', plantedAdjBuilding, ' pristine trees left:', pristine);
let sealed = 0;
for (const b of w.buildingList) if (!w.hasAccess(b.x, b.y, b.w, b.h)) sealed++;
console.log('buildings with no walkable tile around them (hasAccess=false):', sealed, '/', w.buildingList.length);
// reachability from hall entrance
const hall = w.buildingList.find((b) => b.def === 'town_hall')!;
const e = w.entranceOf(hall);
const seen = new Uint8Array(w.map.width * w.map.height);
const q = [w.map.idx(Math.floor(e.x), Math.floor(e.y))]; seen[q[0]] = 1;
while (q.length) { const c = q.pop()!; const x = c % w.map.width, y = (c / w.map.width) | 0; for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) { const nx = x + dx, ny = y + dy; if (!w.map.walkable(nx, ny)) continue; const k = w.map.idx(nx, ny); if (seen[k]) continue; seen[k] = 1; q.push(k); } }
let unreachB = 0; const ub: string[] = [];
for (const b of w.buildingList) { const en = w.entranceOf(b); if (!seen[w.map.idx(Math.floor(en.x), Math.floor(en.y))]) { unreachB++; ub.push(b.def); } }
let unreachV = 0; for (const v of w.villagers) if (!seen[w.map.idx(Math.floor(v.x), Math.floor(v.y))]) unreachV++;
console.log('buildings whose door is cut off from the town hall:', unreachB, ub.join(','), '| villagers cut off:', unreachV, '/', w.villagers.length);
