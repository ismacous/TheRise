import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { createNewGame } from '../../../../src/sim/simulation';
import { computeModifiers } from '../../../../src/sim/modifiers';
import { ALL_RESEARCH_IDS } from '../../../../src/data/research';
import { upgradeTargetOf } from '../../../../src/sim/levels';

it('scierie à l\'intérieur des terres', () => {
  const res: Record<string, number> = {};
  for (let s = 0; s < 6; s++) {
    const sim = createNewGame({ seed: 'saw-' + s });
    const w = sim.world;
    w.research.completed = new Set(ALL_RESEARCH_IDS);
    w.modifiers = computeModifiers(w.research.completed);
    w.treasury = 100000;
    for (const g of ['planks', 'stone', 'iron_ingot'] as const) w.addToStock(g, 200);
    w.refreshStockCache();
    let placed = 0;
    for (let r = 6; r < 60 && placed < 8; r += 3) for (let a = 0; a < 16 && placed < 8; a++) {
      const x = Math.round(w.startX + Math.cos(a / 16 * 6.283) * r), y = Math.round(w.startY + Math.sin(a / 16 * 6.283) * r);
      if (!w.canPlace('sawmill', x, y).ok) continue;
      const b = w.place('sawmill', x, y, 0, true); if (!b) continue;
      placed++;
      const reason = w.canUpgrade(b).reason || 'ok';
      const inPlace = upgradeTargetOf({ ...b, def: 'sawmill' } as any, 3);
      res[reason + (inPlace?.toDef ? '' : ' [niveau sur place]')] = (res[reason] ?? 0) + 1;
    }
  }
  appendFileSync('audit-out/data/upgrade-output.md', `\n## Scierie → scierie hydraulique (48 scieries posées)\n${JSON.stringify(res)}\n`);
});
