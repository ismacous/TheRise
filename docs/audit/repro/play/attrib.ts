import type { Simulation } from '../../../../src/sim/simulation';
import { BUILDINGS } from '../../../../src/data/buildings';
/** Runs `n` ticks with A* instrumented and returns a text report. */
export function attribute(sim: Simulation, n = 300): string {
  const w = sim.world;
  const pf = w.pathfinder as any;
  const orig = pf.find;
  const stats: Record<string, any> = {};
  const examples: string[] = [];
  pf.find = function (sx: number, sy: number, gx: number, gy: number, r = 0) {
    const before = pf.searches;
    const res = orig.call(pf, sx, sy, gx, gy, r);
    if (pf.searches === before) return res;
    const v = w.villagers.find((q) => Math.floor(q.x) === Math.floor(sx) && Math.floor(q.y) === Math.floor(sy) && Math.abs(q.targetX - gx) < 1.01 && Math.abs(q.targetY - gy) < 1.01) ?? w.villagers.find((q) => Math.floor(q.x) === Math.floor(sx) && Math.floor(q.y) === Math.floor(sy));
    const k = v ? `${v.task.kind}/${v.task.phase}/${v.state}` : '?';
    const s = (stats[k] ??= { n: 0, exp: 0, capped: 0, nul: 0 });
    s.n++; s.exp += pf.lastExpanded; if (pf.lastExpanded > pf.maxNodes) s.capped++; if (!res) s.nul++;
    if (pf.lastExpanded > pf.maxNodes && examples.length < 8) {
      const t = v ? w.buildings.get(v.task.targetId ?? v.task.toId ?? -1) : null;
      examples.push(`   v${v?.id} ${k} ${v?.profession} sat=${v?.satiety.toFixed(0)} (${sx.toFixed(0)},${sy.toFixed(0)})->(${gx.toFixed(0)},${gy.toFixed(0)}) d=${Math.hypot(gx - sx, gy - sy).toFixed(0)} cible=${t ? t.def : '-'} terrain_cible=${w.map.terrain[w.map.idx(Math.floor(gx), Math.floor(gy))]}`);
    }
    return res;
  };
  const t0 = performance.now();
  for (let i = 0; i < n; i++) sim.tick(0.1);
  const ms = (performance.now() - t0) / n;
  pf.find = orig;
  const lines = Object.entries(stats).sort((a: any, b: any) => b[1].exp - a[1].exp).slice(0, 6).map(([k, s]: any) => `   ${k}: ${s.n} recherches, ${(s.exp / s.n).toFixed(0)} nœuds en moyenne, ${s.capped} au plafond, ${s.nul} sans chemin`);
  return `  [attribution ${n} ticks, ${ms.toFixed(1)} ms/tick]\n${lines.join('\n')}\n${examples.join('\n')}`;
}
